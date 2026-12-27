import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as resolveEvent } from "@/app/api/calls/[id]/firewall/[eventId]/resolve/route";
import { POST as takeTurn } from "@/app/api/calls/[id]/turn/route";
import { POST as startCall } from "@/app/api/calls/route";
import { DELETE as eraseEverything } from "@/app/api/session/route";
import { POST as loadSamples } from "@/app/api/session/seed/route";
import { POST as speak } from "@/app/api/tasks/[id]/speak/route";
import { GET as listen } from "@/app/api/voice/[id]/route";
import { ensureSchema, getDb } from "@/db";
import { dailyUsage, spokenLines, tasks } from "@/db/schema";
import type { SpokenLine } from "@/lib/audio";
import { SESSION_COOKIE_NAME } from "@/lib/session";
import { voiceFor } from "@/lib/voice";

/** The words used to wait for the voice, 8 seconds for a greeting. Now they come first, and the voice streams after them. */

const folder = mkdtempSync(path.join(tmpdir(), "kalnahi-voice-"));
let cookie: string | undefined;
let asked: Array<{ path: string; body: Record<string, unknown> }> = [];
/** What Bulbul does when it is asked for a voice. */
let bulbul: () => Response;

vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (name === SESSION_COOKIE_NAME && cookie ? { value: cookie } : undefined) }) }));

beforeEach(async () => {
  cookie = undefined;
  asked = [];
  bulbul = () => new Response("sound", { headers: { "Content-Type": "audio/mpeg" } });
  vi.stubEnv("DATABASE_URL", `file:${path.join(folder, "test.db")}`);
  vi.stubEnv("MOCK_MODE", "false");
  vi.stubEnv("SARVAM_API_KEY", "test-key");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const { pathname } = new URL(url);
    asked.push({ path: pathname, body: typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {} });
    if (pathname.startsWith("/text-to-speech")) return bulbul();
    if (pathname === "/v2/systemone") return Response.json({ answers: {} });
    return Response.json({ choices: [{ message: { content: "Main hold par hoon." } }] });
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await ensureSchema();
  await getDb().delete(dailyUsage);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const json = (method: string, body?: unknown) =>
  new Request("http://localhost/api", { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const params = <T,>(value: T) => ({ params: Promise.resolve(value) });
const read = async <T,>(res: Response) => (await res.json()) as T;
const play = (voice: SpokenLine) => listen(json("GET"), params({ id: voice.url!.split("/").at(-1)! }));
const voicesAsked = () => asked.filter((a) => a.path.startsWith("/text-to-speech"));

async function visit() {
  cookie = undefined;
  const res = await loadSamples();
  cookie = decodeURIComponent(res.headers.get("set-cookie")!.split(";")[0]!.split("=")[1]!);
  const sessionId = cookie.split(".")[0]!;
  const [task] = await getDb().select().from(tasks).where(and(eq(tasks.sessionId, sessionId), eq(tasks.vendorName, "Swiggy")));
  return { sessionId, task: task! };
}

interface Started {
  callId: string;
  openingTurn: { originalText: string };
  voice: SpokenLine;
}
const start = async (taskId: string, body: Record<string, unknown> = { language: "en" }) => read<Started>(await startCall(json("POST", { taskId, ...body })));

describe("The words come first", () => {
  it("answers with KalNahi's greeting before anybody has asked for a voice", async () => {
    const { task } = await visit();
    const { openingTurn, voice } = await start(task.id);
    expect(openingTurn.originalText).toMatch(/^Hello, this is KalNahi/);
    expect(voice).toMatchObject({ url: expect.stringMatching(/^\/api\/voice\/vox_/), fallbackText: openingTurn.originalText, language: "en" });
    expect(voicesAsked()).toEqual([]);
  });

  it("does the same for a reply, a refusal and a recap", async () => {
    const { task } = await visit();
    const { callId } = await start(task.id);
    const reply = await read<{ voice: SpokenLine }>(await takeTurn(json("POST", { repText: "Please hold the line." }), params({ id: callId })));
    expect(reply.voice.fallbackText).toBe("Main hold par hoon.");
    const stopped = await read<{ voice: null; firewall: { eventId: string } }>(await takeTurn(json("POST", { repText: "Read me the OTP." }), params({ id: callId })));
    expect(stopped.voice).toBeNull();
    const refusal = await read<{ voice: SpokenLine }>(
      await resolveEvent(json("POST", { decision: "BLOCK_AND_DEFLECT" }), params({ id: callId, eventId: stopped.firewall.eventId }))
    );
    expect(refusal.voice.fallbackText).toMatch(/^No\. I can't share an OTP/);
    const recap = await read<SpokenLine>(await speak(json("POST", {}), params({ id: task.id })));
    expect(recap.url).toMatch(/^\/api\/voice\/vox_/);
    expect(voicesAsked()).toEqual([]);
  });

  it("leaves the reading to the browser in the demo", async () => {
    vi.stubEnv("MOCK_MODE", "true");
    const { sessionId, task } = await visit();
    expect((await start(task.id)).voice.url).toBeNull();
    expect((await read<SpokenLine>(await speak(json("POST", {}), params({ id: task.id })))).url).toBeNull();
    expect(await getDb().select().from(spokenLines).where(eq(spokenLines.sessionId, sessionId))).toEqual([]);
  });
});

describe("The voice", () => {
  it("is Bulbul's, for exactly those words", async () => {
    const { task } = await visit();
    const { voice } = await start(task.id, { language: "hi" });
    const res = await play(voice);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(await res.text()).toBe("sound");
    expect(voicesAsked()).toEqual([
      { path: "/text-to-speech/stream", body: expect.objectContaining({ text: voice.fallbackText, language_code: "hi-IN", model: "bulbul:v4-flash", output_audio_codec: "mp3", pace: voice.pace }) },
    ]);
  });

  it("reaches the browser while Bulbul is still speaking", async () => {
    let goOn = () => {};
    const rest = new Promise<void>((resolve) => (goOn = resolve));
    bulbul = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          async start(sound) {
            sound.enqueue(new TextEncoder().encode("first"));
            await rest;
            sound.enqueue(new TextEncoder().encode("last"));
            sound.close();
          },
        })
      );
    const { task } = await visit();
    const res = await play((await start(task.id)).voice);
    const reader = res.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("first");
    goOn();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("last");
  });

  it("speaks the other side's language on a call in two languages", async () => {
    const { task } = await visit();
    const { callId } = await start(task.id, { language: "hi", repLanguage: "en" });
    const turn = await read<{ voice: SpokenLine; agentTurn: { originalText: string; translatedText: string } }>(
      await takeTurn(json("POST", { repText: "Please hold the line.", repLanguage: "en" }), params({ id: callId }))
    );
    expect(turn.voice).toMatchObject({ fallbackText: turn.agentTurn.translatedText ?? turn.agentTurn.originalText });
    const { voice } = await start(task.id, { language: "hi", repLanguage: "en" });
    expect(voice.language).toBe("en");
    expect(voice.fallbackText).toMatch(/^Hello, this is KalNahi/);
  });

  it("can be heard only by the person it was made for", async () => {
    const { task } = await visit();
    const { voice } = await start(task.id);
    await visit();
    expect((await play(voice)).status).toBe(404);
    cookie = undefined;
    expect((await play(voice)).status).toBe(401);
    expect(voicesAsked()).toEqual([]);
  });

  it("keeps its address for the same words, so that hearing a recap again costs nothing", async () => {
    const { sessionId, task } = await visit();
    const recap = async (body: Record<string, unknown> = {}) => (await read<SpokenLine>(await speak(json("POST", body), params({ id: task.id })))).url;
    const first = await recap();
    expect(await recap()).toBe(first);
    expect(await recap({ text: "Something else." })).not.toBe(first);
    expect(await getDb().select().from(spokenLines).where(eq(spokenLines.sessionId, sessionId))).toHaveLength(2);
  });

  it("is a new one at another pace, in another language and for another person", async () => {
    const { sessionId } = await visit();
    const line = { text: "Namaste.", language: "hi", pace: 0.98 } as const;
    const other = (await visit()).sessionId;
    const urls = await Promise.all([
      voiceFor(sessionId, line, { isMock: false }),
      voiceFor(sessionId, { ...line, pace: 0.9 }, { isMock: false }),
      voiceFor(sessionId, { ...line, language: "mr" }, { isMock: false }),
      voiceFor(other, line, { isMock: false }),
    ]);
    expect(new Set(urls.map((v) => v.url)).size).toBe(4);
  });

  it("goes when the person erases everything", async () => {
    const { sessionId, task } = await visit();
    await start(task.id);
    await eraseEverything();
    expect(await getDb().select().from(spokenLines).where(eq(spokenLines.sessionId, sessionId))).toEqual([]);
  });
});

describe("When there is no voice to be had", () => {
  it("leaves it to the browser once the day's share is used up", async () => {
    const { task } = await visit();
    vi.stubEnv("DAILY_LIMIT_VOICES", "1");
    const { voice } = await start(task.id);
    expect((await play(voice)).status).toBe(200);
    expect((await play(voice)).status).toBe(204);
    expect(voicesAsked()).toHaveLength(1);
  });

  // Bulbul is paid by the character. 300 voices of 2,400 characters would cost ten times what 300 usual lines do.
  it("counts a long text as several voices", async () => {
    const { task } = await visit();
    const hear = async (text: string) => {
      const res = await play(await read<SpokenLine>(await speak(json("POST", { text }), params({ id: task.id }))));
      const [row] = await getDb().select().from(dailyUsage).where(eq(dailyUsage.kind, "voices"));
      return [res.status, row!.used];
    };
    expect(await hear("Namaste.")).toEqual([200, 1]);
    expect(await hear("a".repeat(2400))).toEqual([200, 11]);
  });

  it("leaves it to the browser once the credits are gone", async () => {
    const { task } = await visit();
    const { voice } = await start(task.id);
    bulbul = () => new Response("{}", { status: 402 });
    expect((await play(voice)).status).toBe(204);
  });

  it("says that it failed, so that the browser can step in", async () => {
    const { task } = await visit();
    const { voice } = await start(task.id);
    bulbul = () => new Response("{}", { status: 500 });
    expect((await play(voice)).status).toBe(502);
  });
});

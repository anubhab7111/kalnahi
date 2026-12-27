import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as resolveEvent } from "@/app/api/calls/[id]/firewall/[eventId]/resolve/route";
import { POST as endCall } from "@/app/api/calls/[id]/end/route";
import { POST as takeTurn } from "@/app/api/calls/[id]/turn/route";
import { POST as startCall } from "@/app/api/calls/route";
import { GET as health } from "@/app/api/health/route";
import { POST as intake } from "@/app/api/intake/route";
import { POST as loadSamples } from "@/app/api/session/seed/route";
import { POST as rewriteMessage } from "@/app/api/tasks/[id]/drafts/route";
import { POST as secondOpinion } from "@/app/api/tasks/[id]/second-opinion/route";
import { GET as workspace } from "@/app/api/workspace/route";
import { ensureSchema, getDb } from "@/db";
import { dailyUsage, tasks } from "@/db/schema";
import { takeFromToday } from "@/lib/dailyLimit";
import { SESSION_COOKIE_NAME } from "@/lib/session";

/**
 * The site pays for every visitor from one purse of credits. It has to last the day, and when it is empty
 * people should read what is going on. A real database and the real routes; only Sarvam itself is replaced.
 */

const folder = mkdtempSync(path.join(tmpdir(), "kalnahi-limit-"));
let cookie: string | undefined;
/** Which Sarvam services were asked, in order. Each one would have cost something. */
let paid: string[] = [];
let credits = true;

vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (name === SESSION_COOKIE_NAME && cookie ? { value: cookie } : undefined) }) }));

beforeEach(async () => {
  cookie = undefined;
  paid = [];
  credits = true;
  vi.stubEnv("DATABASE_URL", `file:${path.join(folder, "test.db")}`);
  vi.stubEnv("MOCK_MODE", "false");
  vi.stubEnv("SARVAM_API_KEY", "test-key");
  vi.stubGlobal("fetch", async (url: string) => {
    const { pathname } = new URL(url);
    paid.push(pathname);
    if (!credits) return new Response("{}", { status: 402 });
    if (pathname === "/v2/systemone") return Response.json({ answers: {} });
    return Response.json({ choices: [{ message: { content: "Ek minute hold kijiye, main check karta hoon." } }] });
  });
  // The only complaint on the way is that the credits are gone, and that is the point.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await ensureSchema();
  await getDb().delete(dailyUsage);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const json = (method: string, body?: unknown) =>
  new Request("http://localhost/api", { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const params = <T,>(value: T) => ({ params: Promise.resolve(value) });
const read = async <T,>(res: Response) => (await res.json()) as T;
interface Problem {
  error: { code: string; message: string };
}

async function visit() {
  cookie = undefined;
  const res = await loadSamples();
  cookie = decodeURIComponent(res.headers.get("set-cookie")!.split(";")[0]!.split("=")[1]!);
  const sessionId = cookie.split(".")[0]!;
  const [task] = await getDb().select().from(tasks).where(and(eq(tasks.sessionId, sessionId), eq(tasks.vendorName, "Swiggy")));
  return { sessionId, task: task! };
}

describe("A day's share for the whole site", () => {
  it("gives out as many as there are, and then no more", async () => {
    vi.stubEnv("DAILY_LIMIT_NOTES", "3");
    const given = [];
    for (let i = 0; i < 5; i++) given.push(await takeFromToday("notes"));
    expect(given).toEqual([true, true, true, false, false]);
  });

  it("counts right when many people come at once", async () => {
    vi.stubEnv("DAILY_LIMIT_NOTES", "5");
    const given = await Promise.all(Array.from({ length: 20 }, () => takeFromToday("notes")));
    expect(given.filter(Boolean)).toHaveLength(5);
  });

  it("keeps the kinds apart, so that calls can't use up the notes", async () => {
    vi.stubEnv("DAILY_LIMIT_CALLS", "1");
    expect(await takeFromToday("calls")).toBe(true);
    expect(await takeFromToday("calls")).toBe(false);
    expect(await takeFromToday("notes")).toBe(true);
  });

  it("starts again at midnight in India", async () => {
    vi.stubEnv("DAILY_LIMIT_NOTES", "1");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-27T23:59:00+05:30"));
    expect(await takeFromToday("notes")).toBe(true);
    expect(await takeFromToday("notes")).toBe(false);
    vi.setSystemTime(new Date("2026-12-28T00:01:00+05:30"));
    expect(await takeFromToday("notes")).toBe(true);
  });

  it("can switch a kind off", async () => {
    vi.stubEnv("DAILY_LIMIT_VOICES", "0");
    expect(await takeFromToday("voices")).toBe(false);
  });

  // A line may cost ₹10.50, much more than anything else here.
  it("gives the live voice twelve lines a day, unless somebody sets it differently", async () => {
    const taken = async () => (await Promise.all(Array.from({ length: 20 }, () => takeFromToday("companions")))).filter(Boolean).length;
    expect(await taken()).toBe(12);
    await getDb().delete(dailyUsage);
    vi.stubEnv("DAILY_LIMIT_COMPANIONS", "2");
    expect(await taken()).toBe(2);
  });
});

describe("Whether there is a voice to do it with", () => {
  const VOICE = { VOICE_AGENT_API_KEY: "voice-key", VOICE_AGENT_APP_ID: "kalnahi-app", ORG_ID: "org", WORKSPACE_ID: "ws" };
  const offered = async () => (await read<{ companion: boolean }>(await health())).companion;

  it("is no until all four settings are there", async () => {
    for (const name of Object.keys(VOICE)) vi.stubEnv(name, "");
    expect(await offered()).toBe(false);
    for (const [name, value] of Object.entries(VOICE)) vi.stubEnv(name, value);
    expect(await offered()).toBe(true);
    vi.stubEnv("WORKSPACE_ID", " ");
    expect(await offered()).toBe(false);
  });

  it("is yes in the demo, where the buttons answer", async () => {
    for (const name of Object.keys(VOICE)) vi.stubEnv(name, "");
    vi.stubEnv("MOCK_MODE", "true");
    expect(await offered()).toBe(true);
  });
});

describe("When the day's share is used up", () => {
  it("says so about a new note, and neither saves nor pays for anything", async () => {
    const { sessionId } = await visit();
    vi.stubEnv("DAILY_LIMIT_NOTES", "0");
    const res = await intake(json("POST", { text: "Amazon ka refund nahi aaya" }));
    expect(res.status).toBe(429);
    const { error } = await read<Problem>(res);
    expect(error.code).toBe("DAILY_LIMIT");
    expect(error.message).toMatch(/^KalNahi has read all the new notes it can for today\. Try again tomorrow\./);
    expect(paid).toEqual([]);
    expect(await getDb().select().from(tasks).where(eq(tasks.sessionId, sessionId))).toHaveLength(3);
  });

  it("says so on the home page, before anybody types a note", async () => {
    await visit();
    expect((await read<{ paused: string | null }>(await workspace())).paused).toBeNull();
    vi.stubEnv("DAILY_LIMIT_NOTES", "1");
    await takeFromToday("notes");
    const page = await read<{ paused: string | null; mockMode: boolean }>(await workspace());
    expect(page.paused).toMatch(/Try again tomorrow/);
    // Calls are still live, so the page doesn't call itself a demo.
    expect(page.mockMode).toBe(false);
  });

  it.each([
    ["a rewrite", (id: string) => rewriteMessage(json("POST", { channel: "email", language: "ta" }), params({ id }))],
    ["a second opinion", (id: string) => secondOpinion(json("POST"), params({ id }))],
  ])("says so about %s", async (_what, ask) => {
    const { task } = await visit();
    vi.stubEnv("DAILY_LIMIT_MESSAGES", "0");
    const res = await ask(task.id);
    expect(res.status).toBe(429);
    expect((await read<Problem>(res)).error.message).toMatch(/Try again tomorrow/);
    expect(paid).toEqual([]);
  });

  it("lets a call go on with the script, and says that it is one", async () => {
    const { task } = await visit();
    vi.stubEnv("DAILY_LIMIT_CALLS", "0");
    const call = await read<{ callId: string; mockMode: boolean }>(await startCall(json("POST", { taskId: task.id, language: "en" })));
    expect(call.mockMode).toBe(true);
    const turn = await read<{ status: string; mockMode: boolean; repTurn: { originalText: string } }>(
      await takeTurn(json("POST", { autoSimulateRep: true }), params({ id: call.callId }))
    );
    expect(turn).toMatchObject({ status: "SENT", mockMode: true });
    expect(turn.repTurn.originalText).toMatch(/^Thank you for calling Swiggy/);
    expect(paid.filter((p) => p === "/v2/chat/completions")).toEqual([]);
  });

  it("doesn't change the demo, which costs nothing", async () => {
    vi.stubEnv("MOCK_MODE", "true");
    for (const kind of ["NOTES", "MESSAGES", "CALLS", "VOICES", "COMPANIONS"]) vi.stubEnv(`DAILY_LIMIT_${kind}`, "0");
    const { task } = await visit();
    expect((await intake(json("POST", { text: "Amazon ka refund nahi aaya" }))).status).toBe(201);
    expect((await rewriteMessage(json("POST", { channel: "email", language: "en" }), params({ id: task.id }))).status).toBe(201);
    expect((await read<{ paused: string | null }>(await workspace())).paused).toBeNull();
  });
});

describe("What counts towards a call", () => {
  it("takes one for the start and one for each line, but nothing for refusing and for hanging up", async () => {
    const { task } = await visit();
    const used = async () => (await getDb().select().from(dailyUsage).where(eq(dailyUsage.kind, "calls")))[0]?.used ?? 0;
    const { callId } = await read<{ callId: string }>(await startCall(json("POST", { taskId: task.id, language: "en" })));
    expect(await used()).toBe(1);
    const stopped = await read<{ status: string; firewall: { eventId: string } }>(
      await takeTurn(json("POST", { repText: "Please read out the OTP." }), params({ id: callId }))
    );
    expect(stopped.status).toBe("BLOCKED");
    expect(await used()).toBe(2);
    await resolveEvent(json("POST", { decision: "BLOCK_AND_DEFLECT" }), params({ id: callId, eventId: stopped.firewall.eventId }));
    await endCall(json("POST"), params({ id: callId }));
    expect(await used()).toBe(2);
  });
});

describe("When the credits are gone", () => {
  it("finishes the call with the script, and doesn't ask Sarvam again", async () => {
    const { task } = await visit();
    const { callId } = await read<{ callId: string }>(await startCall(json("POST", { taskId: task.id, language: "en" })));
    credits = false;
    const res = await takeTurn(json("POST", { autoSimulateRep: true }), params({ id: callId }));
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ status: "SENT", mockMode: true, repTurn: { originalText: expect.stringMatching(/^Thank you for calling Swiggy/) } });
    paid = [];
    const next = await read<{ status: string; mockMode: boolean }>(await takeTurn(json("POST", { autoSimulateRep: true }), params({ id: callId })));
    expect(next).toMatchObject({ status: "CONFIRM", mockMode: true });
    expect((await endCall(json("POST"), params({ id: callId }))).status).toBe(200);
    expect(paid).toEqual([]);
  });

  // Otherwise the calls would stay scripted until midnight, although somebody had topped up.
  it("doesn't count what the script plays", async () => {
    const { task } = await visit();
    const used = async () => (await getDb().select().from(dailyUsage).where(eq(dailyUsage.kind, "calls")))[0]?.used ?? 0;
    const { callId } = await read<{ callId: string }>(await startCall(json("POST", { taskId: task.id, language: "en" })));
    credits = false;
    await takeTurn(json("POST", { autoSimulateRep: true }), params({ id: callId }));
    const before = await used();
    await takeTurn(json("POST", { autoSimulateRep: true }), params({ id: callId }));
    await startCall(json("POST", { taskId: task.id, language: "en" }));
    expect(await used()).toBe(before);
  });

  it("still stops an OTP request", async () => {
    const { task } = await visit();
    const { callId } = await read<{ callId: string }>(await startCall(json("POST", { taskId: task.id, language: "en" })));
    credits = false;
    const turn = await read<{ status: string }>(await takeTurn(json("POST", { repText: "Sir, OTP bata dijiye." }), params({ id: callId })));
    expect(turn.status).toBe("BLOCKED");
  });

  it("asks the person to type when it can't hear them any more", async () => {
    const { task } = await visit();
    const { callId } = await read<{ callId: string }>(await startCall(json("POST", { taskId: task.id, language: "en" })));
    credits = false;
    const form = new FormData();
    form.append("audio", new File([new Uint8Array(2000)], "rep.webm", { type: "audio/webm" }));
    const res = await takeTurn(new Request("http://localhost/api", { method: "POST", body: form }), params({ id: callId }));
    expect(res.status).toBe(402);
    expect((await read<Problem>(res)).error.message).toMatch(/can't hear you.*Type the line/);
  });

  it("tells visitors what still works, and nothing about settings", async () => {
    await visit();
    credits = false;
    const res = await intake(json("POST", { text: "Amazon ka refund nahi aaya" }));
    expect(res.status).toBe(402);
    const { error } = await read<Problem>(res);
    expect(error.message).toMatch(/^New notes and rewrites are paused.*The samples and their practice calls still work\.$/);
    expect(error.message).not.toMatch(/MOCK_MODE|dashboard|top up/);
    // From now on the page says it first, and calls itself what it is.
    const page = await read<{ paused: string | null; mockMode: boolean }>(await workspace());
    expect(page).toMatchObject({ paused: error.message, mockMode: true });
    expect((await read<{ mockMode: boolean }>(await health())).mockMode).toBe(true);
  });

  it("tries again after a while, because somebody may have topped up", async () => {
    await visit();
    credits = false;
    await intake(json("POST", { text: "Amazon ka refund nahi aaya" }));
    credits = true;
    expect((await read<{ paused: string | null }>(await workspace())).paused).not.toBeNull();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 16 * 60_000);
    expect(await read(await workspace())).toMatchObject({ paused: null, mockMode: false });
  });
});

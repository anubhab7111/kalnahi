import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, eq, like } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as startCompanion } from "@/app/api/tasks/[id]/companion/route";
import { POST as heardOnTheLine } from "@/app/api/tasks/[id]/companion/heard/route";
import { POST as loadSamples } from "@/app/api/session/seed/route";
import { GET as workspace } from "@/app/api/workspace/route";
import { ensureSchema, getDb } from "@/db";
import { adaptationProfiles, dailyUsage, tasks, taskSteps } from "@/db/schema";
import type { CompanionStart } from "@/lib/companion";
import { SESSION_COOKIE_NAME } from "@/lib/session";

/**
 * The line that KalNahi stays on while somebody does a step. Our server asks Sarvam for a line and keeps the key, and
 * Prism says what an answer means. A real database and the real routes; only Sarvam is replaced.
 */

const folder = mkdtempSync(path.join(tmpdir(), "kalnahi-companion-"));
let cookie: string | undefined;
interface Request_ {
  host: string;
  path: string;
  headers: Headers;
  body: Record<string, unknown>;
  givesUp: boolean;
}
let asked: Request_[] = [];
let voiceAgent: () => Response;
let scores: { done?: number; later?: number } | null;

vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (name === SESSION_COOKIE_NAME && cookie ? { value: cookie } : undefined) }) }));

const LINE = "wss://apps.sarvam.ai/api/app-runtime/orgs/org/workspaces/ws/apps/kalnahi-app/one-time-token";

beforeEach(async () => {
  cookie = undefined;
  asked = [];
  scores = {};
  voiceAgent = () => Response.json({ url: LINE, expires_at: "2026-12-27T12:00:00Z", reference_id: "ref" });
  const settings = { MOCK_MODE: "false", SARVAM_API_KEY: "test-key", VOICE_AGENT_API_KEY: "voice-key", VOICE_AGENT_APP_ID: "kalnahi-app", ORG_ID: "org", WORKSPACE_ID: "ws" };
  for (const [name, value] of Object.entries({ ...settings, DATABASE_URL: `file:${path.join(folder, "test.db")}` })) vi.stubEnv(name, value);
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const { host, pathname, search } = new URL(url);
    asked.push({ host, path: pathname + search, headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : {}, givesUp: init?.signal instanceof AbortSignal });
    if (host === "apps.sarvam.ai") return voiceAgent();
    if (pathname === "/translate") return Response.json({ translated_text: "வணக்கம், நான் KalNahi. திறக்கட்டுமா?" });
    if (pathname !== "/v2/systemone") throw new Error(`Nobody expected ${url}`);
    return scores ? Response.json({ answers: { done: { noul: scores.done }, later: { noul: scores.later } } }) : new Response("{}", { status: 500 });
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

const json = (body: unknown) => new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const params = <T,>(value: T) => ({ params: Promise.resolve(value) });
const used = async () => (await getDb().select().from(dailyUsage).where(eq(dailyUsage.kind, "companions")))[0]?.used ?? 0;
const lines = () => asked.filter((r) => r.host === "apps.sarvam.ai");

/** A first visit with the sample tasks. The hospital bill has a message that is ready to be sent. `own` makes it the person's own task. */
async function visit({ company = "Apollo", own = true } = {}) {
  cookie = undefined;
  const res = await loadSamples();
  cookie = decodeURIComponent(res.headers.get("set-cookie")!.split(";")[0]!.split("=")[1]!);
  const sessionId = cookie.split(".")[0]!;
  const [task] = await getDb().select().from(tasks).where(and(eq(tasks.sessionId, sessionId), like(tasks.vendorName, `${company} M%`))).limit(1);
  const found = task ?? (await getDb().select().from(tasks).where(and(eq(tasks.sessionId, sessionId), eq(tasks.vendorName, company))))[0]!;
  if (own) await getDb().update(tasks).set({ originalInputText: "Mummy ka bill, ek charge do baar hai. Mera number 9876543210." }).where(eq(tasks.id, found.id));
  const steps = await getDb().select().from(taskSteps).where(eq(taskSteps.taskId, found.id)).orderBy(taskSteps.stepOrder);
  return { sessionId, task: found, steps, next: steps.find((s) => s.isCompleted === 0)! };
}
const start = async (taskId: string, stepId: string, live = true) => {
  const res = await startCompanion(json({ stepId, live }), params({ id: taskId }));
  return { status: res.status, text: await res.clone().text(), body: (await res.json()) as CompanionStart & { error?: { code: string; message: string } } };
};

describe("Opening the line", () => {
  it("gives the browser an address for one conversation, and keeps the key", async () => {
    const { task, next, sessionId } = await visit();
    const { status, text, body } = await start(task.id, next.id);
    expect(status).toBe(200);
    expect(lines()).toHaveLength(1);
    expect(lines()[0]!.path).toBe("/api/app-runtime/orgs/org/workspaces/ws/apps/kalnahi-app/url?interaction_type=call");
    expect(lines()[0]!.headers.get("X-API-Key")).toBe("voice-key");
    expect(lines()[0]!.givesUp).toBe(true);
    const address = new URL(body.line!.address);
    expect(address.href.startsWith(`${LINE}?`)).toBe(true);
    expect(Object.fromEntries(address.searchParams)).toMatchObject({ user_identifier_type: "custom", input_sample_rate: "16000", output_sample_rate: "16000", interaction_type: "call" });
    expect(text).not.toMatch(/voice-key|test-key/);
    // Sarvam keeps the recording. It must not lead back to the person's tasks here.
    expect(text).not.toContain(sessionId);
  });

  it("is a different caller each time", async () => {
    const { task, next } = await visit();
    const callers = [await start(task.id, next.id), await start(task.id, next.id)].map(({ body }) => new URL(body.line!.address).searchParams.get("user_identifier"));
    expect(callers[0]).toBeTruthy();
    expect(callers[0]).not.toBe(callers[1]);
  });

  it("starts with our own words, and tells the agent the step, the company and the amount only", async () => {
    const { task, next } = await visit();
    const { body } = await start(task.id, next.id);
    const hello = body.line!.hello as { type: string; initial_language_name: string; initial_bot_message: string; agent_variables: { briefing: string } };
    expect(hello).toMatchObject({ type: "client.action.interaction_start", origin: "client", initial_language_name: "Hindi" });
    expect(hello.initial_bot_message).toBe("Namaste, main KalNahi hoon. Apollo Multispeciality Hospital ke liye aapka message taiyaar hai. Kya main use kholun?");
    expect(body.greeting.fallbackText).toBe(hello.initial_bot_message);
    expect(Object.keys(hello.agent_variables)).toEqual(["briefing"]);
    expect(hello.agent_variables.briefing).toContain("send a message to Apollo Multispeciality Hospital");
    expect(hello.agent_variables.briefing).toContain("18,450 rupees");
    expect(JSON.stringify(hello)).not.toMatch(/INV-AP-88214|9876543210|Mummy/);
    expect(body).toMatchObject({ note: null, replies: null });
  });

  it("speaks the person's language, with Mayura for the first words", async () => {
    const { task, next, sessionId } = await visit();
    await getDb().update(adaptationProfiles).set({ preferredLanguage: "ta" }).where(eq(adaptationProfiles.sessionId, sessionId));
    const { body } = await start(task.id, next.id);
    expect(body.line!.hello).toMatchObject({ initial_language_name: "Tamil", initial_bot_message: "வணக்கம், நான் KalNahi. திறக்கட்டுமா?" });
    expect((body.line!.hello.agent_variables as { briefing: string }).briefing).toContain("simple, everyday Tamil");
  });

  it("says that a sample is one", async () => {
    const { task, next } = await visit({ own: false });
    const { body } = await start(task.id, next.id);
    expect(body.line!.hello.initial_bot_message).toContain("Yeh sirf ek sample hai.");
  });

  it("takes one of the day's lines", async () => {
    const { task, next } = await visit();
    await start(task.id, next.id);
    expect(await used()).toBe(1);
  });

  it("can't be asked for over and over in one minute", async () => {
    const { task, next } = await visit();
    for (let i = 0; i < 20; i++) expect((await start(task.id, next.id, false)).status).toBe(200);
    expect((await start(task.id, next.id, false)).status).toBe(429);
  });
});

describe("When there is no live voice", () => {
  /** The buttons answer, and KalNahi's replies are there from the start. */
  const withButtons = (body: CompanionStart) => {
    expect(body.line).toBeNull();
    expect(body.greeting.fallbackText).toContain("Kya main use kholun?");
    expect(Object.keys(body.replies!)).toEqual(["opened", "done", "later"]);
    expect(body.replies!.opened.fallbackText).toContain("Aaram se padhiye");
  };

  it("costs nothing without a microphone", async () => {
    const { task, next } = await visit();
    const { body } = await start(task.id, next.id, false);
    withButtons(body);
    expect(lines()).toEqual([]);
    expect(await used()).toBe(0);
    // Bulbul reads the lines, but only those that the browser asks for.
    expect(body.greeting.url).toMatch(/^\/api\/voice\/vox_/);
  });

  it("says so when the day's lines are used up, and goes on with the buttons", async () => {
    const { task, next } = await visit();
    vi.stubEnv("DAILY_LIMIT_COMPANIONS", "0");
    const { status, body } = await start(task.id, next.id);
    expect(status).toBe(200);
    withButtons(body);
    expect(body.note).toMatch(/for today/);
    expect(lines()).toEqual([]);
  });

  it.each([402, 403, 429, 500])("goes on with the buttons when Sarvam answers %i, and the rest of the site doesn't rest", async (status) => {
    const { task, next } = await visit();
    voiceAgent = () => new Response('{"detail":"no"}', { status });
    const { body } = await start(task.id, next.id);
    withButtons(body);
    expect(body.note).toMatch(/buttons/);
    const page = (await (await workspace()).json()) as { mockMode: boolean; paused: string | null };
    expect(page).toMatchObject({ mockMode: false, paused: null });
  });

  it("follows the script in the demo, and asks nobody", async () => {
    vi.stubEnv("MOCK_MODE", "true");
    const { task, next } = await visit();
    const { body } = await start(task.id, next.id);
    withButtons(body);
    expect(body.note).toMatch(/demo/);
    expect(body.greeting.url).toBeNull();
    expect(asked).toEqual([]);
  });
});

describe("What it is for", () => {
  it("is the step that is next, and no other", async () => {
    const { task, steps, next } = await visit();
    for (const step of steps.filter((s) => s.id !== next.id)) expect((await start(task.id, step.id)).status, step.title).toBe(400);
    expect(await used()).toBe(0);
  });

  it("isn't a call", async () => {
    const { task, next } = await visit({ company: "Swiggy" });
    expect(next.stepType).toBe("make_call");
    expect((await start(task.id, next.id)).status).toBe(400);
  });

  it("isn't somebody else's task", async () => {
    const { task, next } = await visit();
    await visit();
    expect((await start(task.id, next.id)).status).toBe(404);
    cookie = undefined;
    expect((await start(task.id, next.id)).status).toBe(401);
  });
});

describe("An answer on the line", () => {
  const hear = async (taskId: string, stepId: string, said: string, before = "Bhej kar mujhe bataiye.") => {
    const res = await heardOnTheLine(json({ stepId, said, asked: before }), params({ id: taskId }));
    return { status: res.status, body: (await res.json()) as { meaning?: string } };
  };
  const question = () => asked.find((r) => r.path === "/v2/systemone")!.body as { model: string; state: string; questions: Record<string, { type: string; instructions: string }> };

  it("means what Prism is sure of", async () => {
    const { task, next } = await visit();
    scores = { done: 0.95, later: 0.1 };
    expect((await hear(task.id, next.id, "हो गया, भेज दिया।")).body).toEqual({ meaning: "done" });
    scores = { done: 0.04, later: 0.92 };
    expect((await hear(task.id, next.id, "कल भेज दूँगी।")).body).toEqual({ meaning: "later" });
    scores = { done: 0.42, later: 0.2 };
    expect((await hear(task.id, next.id, "भेज रही हूँ।")).body).toEqual({ meaning: "go_on" });
  });

  // "Haan" means nothing by itself. Asked "did you send it?", it means that the step is done.
  it("is judged with the step and with what KalNahi said before it", async () => {
    const { task, next } = await visit();
    await hear(task.id, next.id, "हाँ।", "क्या आपने भेज दिया?");
    expect(question().state).toBe("The step: send the message to Apollo Multispeciality Hospital | KalNahi said: क्या आपने भेज दिया? | The person answered: हाँ।");
    expect(question().model).toBe("sarvam-prism");
    expect(question().questions.done!.instructions).toContain("ask KalNahi to do it");
  });

  // Otherwise "I've read it" would cross out "Pay ₹864", if a plan ever has that step first.
  it("is judged with the real title when the step is about a paper", async () => {
    const { task, steps } = await visit();
    const [read, send] = steps;
    await getDb().update(taskSteps).set({ isCompleted: 0 }).where(eq(taskSteps.id, read!.id));
    await getDb().update(taskSteps).set({ isCompleted: 0 }).where(eq(taskSteps.id, send!.id));
    await hear(task.id, read!.id, "पढ़ लिया।");
    expect(question().state).toContain("The step: Find the double charge | What KalNahi keeps them company with: reading what the paper says | KalNahi said:");
  });

  it("is done for a sample once they have read it, because nobody should send it", async () => {
    const { task, next } = await visit({ own: false });
    await hear(task.id, next.id, "पढ़ लिया।");
    expect(question().state).toMatch(/^The step: read the sample message to Apollo Multispeciality Hospital \|/);
  });

  it("loses its long numbers before anybody else sees it", async () => {
    const { task, next } = await visit();
    await hear(task.id, next.id, "OTP aaya hai 482913", "Card 4111 1111 1111 1111?");
    expect(question().state).toContain("The person answered: OTP aaya hai ••••");
    expect(JSON.stringify(asked)).not.toMatch(/482913|4111/);
  });

  it("can't be a novel, or come over and over in one minute", async () => {
    const { task, next } = await visit();
    await hear(task.id, next.id, "a".repeat(5000), "b".repeat(5000));
    expect(question().state.length).toBeLessThan(1400);
    for (let i = 0; i < 19; i++) await hear(task.id, next.id, "हाँ।");
    expect((await hear(task.id, next.id, "हाँ।")).status).toBe(429);
  });

  it("means to go on when Prism doesn't answer", async () => {
    const { task, next } = await visit();
    scores = null;
    expect(await hear(task.id, next.id, "हाँ।")).toEqual({ status: 200, body: { meaning: "go_on" } });
  });

  it("doesn't count for a step that is over, or for somebody else's", async () => {
    const { task, steps, next } = await visit();
    expect((await hear(task.id, steps[0]!.id, "हो गया।")).status).toBe(400);
    await visit();
    expect((await hear(task.id, next.id, "हो गया।")).status).toBe(404);
    expect(asked).toEqual([]);
  });
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentServer } from "./fixtures/agentServer";

/**
 * KalNahi asks an agent at Sarvam to look for a company's own page. The agent has to be ours, it may learn only the
 * company's name, and whatever goes wrong with it must stay with this one feature.
 */

const folder = mkdtempSync(path.join(tmpdir(), "kalnahi-agent-"));
let sarvam: AgentServer;

/** A new server, as after a deployment: nothing is remembered from before. */
async function freshApp() {
  vi.resetModules();
  const { createLiveSarvamAdapters } = await import("@/services/sarvam/live");
  const { siteState } = await import("@/lib/dailyLimit");
  return { search: createLiveSarvamAdapters().companySearch, siteState };
}
const TATA = { company: "Tata Play", purpose: "complaint" } as const;

beforeEach(() => {
  sarvam = new AgentServer();
  vi.stubEnv("DATABASE_URL", `file:${path.join(folder, `${Math.random()}.db`)}`);
  vi.stubEnv("MOCK_MODE", "false");
  vi.stubEnv("SARVAM_API_KEY", "test-key");
  vi.stubGlobal("fetch", sarvam.fetch);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("The agent that searches", () => {
  it("is made by the app itself the first time, and may do nothing but search the web", async () => {
    const { search } = await freshApp();
    await search.start(TATA);
    expect(sarvam.agents).toHaveLength(1);
    const [agent] = sarvam.agents;
    expect(agent!.versionState).toBe("live");
    const { settings } = agent!.definition as { settings: { builtin_tools: Record<string, boolean>; limits: Record<string, number> } };
    expect(Object.entries(settings.builtin_tools).filter(([, on]) => on)).toEqual([["web_search", true]]);
    expect(settings.limits.max_turns).toBeLessThanOrEqual(8);
  });

  it("is the same one from then on, also after a deployment", async () => {
    const { search } = await freshApp();
    await search.start(TATA);
    await search.start(TATA);
    expect(sarvam.requests.filter((r) => r === "GET /v2/agents")).toHaveLength(1);
    await (await freshApp()).search.start(TATA);
    expect(sarvam.agents).toHaveLength(1);
    expect(sarvam.conversations.size).toBe(3);
  });

  it("is found among many others", async () => {
    await (await freshApp()).search.start(TATA);
    const ours = sarvam.agents.pop()!;
    for (let i = 0; i < 230; i++) sarvam.addAgent(`somebody's agent ${i}`);
    sarvam.agents.push({ ...ours, id: "ours" });
    await (await freshApp()).search.start(TATA);
    expect(sarvam.agents).toHaveLength(231);
    expect([...sarvam.conversations.values()].at(-1)!.agentId).toBe("ours");
  });

  it("isn't somebody else's with the same name", async () => {
    await (await freshApp()).search.start(TATA);
    sarvam.agents[0]!.isOwnedByMe = false;
    await (await freshApp()).search.start(TATA);
    expect(sarvam.agents).toHaveLength(2);
  });

  it("is finished if it was left half made", async () => {
    sarvam.instead = (method, path) => (method === "POST" && path.endsWith("/deploy") ? new Response("{}", { status: 500 }) : null);
    await expect((await freshApp()).search.start(TATA)).rejects.toThrow();
    sarvam.instead = () => null;
    await (await freshApp()).search.start(TATA);
    expect(sarvam.agents).toHaveLength(1);
    expect(sarvam.agents[0]!.versionState).toBe("live");
  });

  it("stays off when somebody paused it at Sarvam", async () => {
    const { search } = await freshApp();
    await search.start(TATA);
    sarvam.agents[0]!.versionState = "paused";
    await expect((await freshApp()).search.start(TATA)).rejects.toThrow();
    expect(sarvam.agents.map((a) => a.versionState)).toEqual(["paused"]);
  });

  it.each([
    ["an error", () => new Response("{}", { status: 500 })],
    ["something odd", () => Response.json({ items: [] })],
  ])("isn't made again when the list of agents comes back as %s", async (_what, list) => {
    sarvam.instead = (method, path) => (method === "GET" && path === "/v2/agents" ? list() : null);
    await expect((await freshApp()).search.start(TATA)).rejects.toThrow();
    expect(sarvam.agents).toEqual([]);
  });

  it("is looked for again after it was deleted at Sarvam", async () => {
    const { search } = await freshApp();
    await search.start(TATA);
    sarvam.agents = [];
    await expect(search.start(TATA)).rejects.toThrow();
    await search.start(TATA);
    expect(sarvam.agents).toHaveLength(1);
  });
});

describe("What the agent is told", () => {
  it("is the name and whether it's a complaint or a booking", async () => {
    const { search } = await freshApp();
    await search.start(TATA);
    await search.start({ company: "Apollo Clinic", purpose: "booking" });
    expect(sarvam.asked).toEqual(["Company: Tata Play\nThe customer has: a complaint", "Company: Apollo Clinic\nThe customer has: a booking to change"]);
  });
});

describe("What comes back", () => {
  const RESULTS = ["https://www.tataplay.com/contact-us", "https://www.consumercomplaints.in/tata-play"];

  it("is nothing until the agent has finished", async () => {
    const { search } = await freshApp();
    const ticket = await search.start(TATA);
    sarvam.answer = { status: "in_progress" };
    expect(await search.answer(ticket)).toBeNull();
  });

  it("is what it picked, next to everything its searches showed", async () => {
    const { search } = await freshApp();
    const ticket = await search.start(TATA);
    sarvam.answer = { found: true, pages: [RESULTS[0]!], results: RESULTS };
    expect(await search.answer(ticket)).toEqual({ picked: [RESULTS[0]], results: RESULTS });
  });

  it("is no page when it isn't sure, whatever else it wrote", async () => {
    const { search } = await freshApp();
    const ticket = await search.start(TATA);
    sarvam.answer = { found: false, pages: [RESULTS[1]!], results: RESULTS };
    expect(await search.answer(ticket)).toEqual({ picked: [], results: RESULTS });
  });

  it.each([
    ["it failed", { status: "failed" }],
    ["somebody stopped it", { status: "stopped" }],
    ["it waits for a decision that nobody will make", { status: "requires_action" }],
    ["a limit ended it", { skipped: "limit" }],
  ] as const)("is given up for good when %s", async (_why, answer) => {
    const { search } = await freshApp();
    const ticket = await search.start(TATA);
    sarvam.answer = answer;
    await expect(search.answer(ticket)).rejects.toMatchObject({ retryable: false });
  });

  it.each([
    ["Sarvam is busy", () => new Response("{}", { status: 503 })],
    ["there were too many questions", () => new Response("{}", { status: 429 })],
    [
      "the line is dead",
      () => {
        throw new TypeError("fetch failed");
      },
    ],
  ])("can be asked for again when %s", async (_why, broken) => {
    const { search } = await freshApp();
    const ticket = await search.start(TATA);
    sarvam.instead = broken;
    await expect(search.answer(ticket)).rejects.toMatchObject({ retryable: true });
  });

  it("is given up for good when the conversation is gone", async () => {
    const { search } = await freshApp();
    const ticket = await search.start(TATA);
    sarvam.conversations.clear();
    await expect(search.answer(ticket)).rejects.toMatchObject({ retryable: false });
  });

  it("is removed at Sarvam afterwards, and it's no trouble if it's gone already", async () => {
    const { search } = await freshApp();
    const ticket = await search.start(TATA);
    await search.forget(ticket);
    expect(sarvam.conversations.size).toBe(0);
    await search.forget(ticket);
  });
});

describe("When Sarvam says no", () => {
  const refuse = (status: number, code: string) => {
    sarvam.instead = () => Response.json({ error: { code } }, { status });
  };

  it.each([
    [402, "CHAT_BALANCE_EXHAUSTED"],
    [403, "CHAT_BALANCE_EXHAUSTED"],
  ])("%i %s: the credits are gone, so the whole site takes a rest", async (status, code) => {
    const { search, siteState } = await freshApp();
    refuse(status, code);
    await expect(search.start(TATA)).rejects.toMatchObject({ code: "SARVAM_CREDITS_EXHAUSTED" });
    expect((await siteState()).scripted).toBe(true);
  });

  it.each([
    [401, "CHAT_UNAUTHORIZED"],
    [403, "CHAT_FORBIDDEN"],
    [404, "CHAT_NOT_FOUND"],
    [429, "CHAT_QUOTA_EXCEEDED"],
    [500, "CHAT_INTERNAL"],
  ])("%i %s: only the search fails, and notes and calls go on", async (status, code) => {
    const { search, siteState } = await freshApp();
    refuse(status, code);
    await expect(search.start(TATA)).rejects.toMatchObject({ code: "SARVAM_UPSTREAM_ERROR" });
    expect((await siteState()).scripted).toBe(false);
  });
});

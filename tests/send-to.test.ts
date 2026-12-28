import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as eraseEverything } from "@/app/api/session/route";
import { POST as loadSamples } from "@/app/api/session/seed/route";
import { GET as pollSearch, POST as startSearch } from "@/app/api/tasks/[id]/contacts/route";
import { GET as reminder } from "@/app/api/tasks/[id]/reminder/route";
import { GET as openTask } from "@/app/api/tasks/[id]/route";
import type { TaskDetail } from "@/components/tasks/types";
import { ensureSchema, getDb } from "@/db";
import { companySearches, dailyUsage, taskSteps, tasks } from "@/db/schema";
import { SESSION_COOKIE_NAME } from "@/lib/session";
import { AgentServer } from "./fixtures/agentServer";

/**
 * Looking up where a message goes. The search costs credits, it belongs to the whole site, and it must learn nothing
 * about the person. A real database and the real routes; only Sarvam's agent service is replaced.
 */

const folder = mkdtempSync(path.join(tmpdir(), "kalnahi-send-"));
// One for the whole file, as the app remembers its agent for as long as the server runs.
const sarvam = new AgentServer();
let cookie: string | undefined;

vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (name === SESSION_COOKIE_NAME && cookie ? { value: cookie } : undefined) }) }));

beforeEach(async () => {
  cookie = undefined;
  sarvam.newDay();
  vi.stubEnv("DATABASE_URL", `file:${path.join(folder, "test.db")}`);
  vi.stubEnv("MOCK_MODE", "false");
  vi.stubEnv("SARVAM_API_KEY", "test-key");
  vi.stubGlobal("fetch", sarvam.fetch);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  await ensureSchema();
  await getDb().delete(dailyUsage);
  await getDb().delete(companySearches);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const request = (address = "http://localhost/api", method = "GET") => new Request(address, { method });
const params = <T,>(value: T) => ({ params: Promise.resolve(value) });
const read = async <T,>(res: Response) => (await res.json()) as T;
interface Answer {
  search?: TaskDetail["companySearch"];
  error?: { code: string; message: string };
}

/** A new visitor whose task is about this company. The rest of the task is the sample refund, which holds enough that is private. */
async function visitorWith(vendorName: string | null, category = "refund_dispute") {
  cookie = undefined;
  const res = await loadSamples();
  cookie = decodeURIComponent(res.headers.get("set-cookie")!.split(";")[0]!.split("=")[1]!);
  const sessionId = cookie.split(".")[0]!;
  const [task] = await getDb().select().from(tasks).where(and(eq(tasks.sessionId, sessionId), eq(tasks.vendorName, "Swiggy")));
  await getDb().update(tasks).set({ vendorName, category, originalInputText: "My flat number is 402, call me on 9876543210" }).where(eq(tasks.id, task!.id));
  return { id: task!.id, cookie, sessionId };
}
const start = async (id: string) => {
  const res = await startSearch(request(undefined, "POST"), params({ id }));
  return { status: res.status, ...(await read<Answer>(res)) };
};
const poll = async (id: string) => {
  const res = await pollSearch(request(), params({ id }));
  return { status: res.status, ...(await read<Answer>(res)) };
};
const detail = async (id: string) => read<TaskDetail>(await openTask(request(), params({ id })));
const at = (time: string) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(time));
};

const TATA_PAGE = "https://www.tataplay.com/contact-us";
const FOUND = { found: true, pages: [TATA_PAGE], results: [TATA_PAGE, "https://www.consumercomplaints.in/tata-play"] };

describe("Looking for a company's page", () => {
  it("starts, goes on while the agent looks, and ends with the page and the day", async () => {
    at("2026-12-27T10:00:00+05:30");
    const { id } = await visitorWith("Tata Play");
    expect((await detail(id)).companySearch).toBeNull();
    sarvam.answer = { status: "in_progress" };
    expect((await start(id)).search).toEqual({ status: "searching" });
    expect((await poll(id)).search).toEqual({ status: "searching" });
    sarvam.answer = FOUND;
    expect((await poll(id)).search).toEqual({ status: "found", pages: [TATA_PAGE], checkedOn: "2026-12-27" });
    // It's there when the task is opened again, and nothing is left at Sarvam.
    expect((await detail(id)).companySearch).toEqual({ status: "found", pages: [TATA_PAGE], checkedOn: "2026-12-27" });
    expect(sarvam.conversations.size).toBe(0);
  });

  it("tells the agent the company's name and nothing else about the person", async () => {
    const { id } = await visitorWith("  Tata   Play\n(9876543210) / Ramesh ");
    await start(id);
    expect(sarvam.asked).toEqual(["Company: Tata Play ([REDACTED_PHONE])\nThe customer has: a complaint"]);
  });

  it("asks for a page to change a booking when it isn't a complaint", async () => {
    const { id } = await visitorWith("Apollo Clinic / Dr. Kulkarni", "booking_followup");
    await start(id);
    expect(sarvam.asked).toEqual(["Company: Apollo Clinic\nThe customer has: a booking to change"]);
  });

  it("never shows a page that isn't the company's own, whatever the agent says", async () => {
    const { id } = await visitorWith("Tata Play");
    await start(id);
    const bait = "https://tataplaycustomercare.in/refund";
    sarvam.answer = { found: true, pages: [bait, "https://www.consumercomplaints.in/tata-play"], results: [bait, ...FOUND.results] };
    expect((await poll(id)).search).toMatchObject({ status: "nothing" });
  });

  it("asks once for everybody: the next person gets the answer without a new search", async () => {
    const first = await visitorWith("Tata Play");
    await start(first.id);
    sarvam.answer = FOUND;
    await poll(first.id);
    const second = await visitorWith("TATA PLAY / Billing");
    expect((await detail(second.id)).companySearch).toMatchObject({ status: "found" });
    expect((await start(second.id)).search).toMatchObject({ status: "found", pages: [TATA_PAGE] });
    expect(sarvam.asked).toHaveLength(1);
  });

  it("asks once when it's asked for three times at the same moment", async () => {
    const { id } = await visitorWith("Tata Play");
    const answers = await Promise.all([start(id), start(id), start(id)]);
    expect(answers.map((a) => a.search)).toEqual(Array(3).fill({ status: "searching" }));
    expect(sarvam.asked).toHaveLength(1);
    const share = await getDb().select().from(dailyUsage).where(eq(dailyUsage.kind, "searches"));
    expect(share.map((s) => s.used)).toEqual([1]);
  });

  it("doesn't answer a complaint with the page for bookings", async () => {
    const booking = await visitorWith("Apollo Clinic", "booking_followup");
    await start(booking.id);
    sarvam.answer = { found: true, pages: ["https://apolloclinic.com/contact"], results: ["https://apolloclinic.com/contact"] };
    expect((await poll(booking.id)).search).toMatchObject({ status: "found" });
    const complaint = await visitorWith("Apollo Clinic");
    expect((await detail(complaint.id)).companySearch).toBeNull();
    await start(complaint.id);
    expect(sarvam.asked).toHaveLength(2);
  });

  it("gives both the page when two people look for the answer at the same moment", async () => {
    const first = await visitorWith("Tata Play");
    await start(first.id);
    const second = await visitorWith("Tata Play");
    sarvam.answer = FOUND;
    // While the second one's question is on its way, the first one gets the answer, and Sarvam forgets the search.
    let between = true;
    sarvam.instead = async (_method, path) => {
      if (between && path.endsWith("/status")) {
        between = false;
        cookie = first.cookie;
        await poll(first.id);
      }
      return null;
    };
    cookie = second.cookie;
    expect((await poll(second.id)).search).toMatchObject({ status: "found", pages: [TATA_PAGE] });
    expect(sarvam.conversations.size).toBe(0);
  });

  it("keeps a page for a week and an empty answer for a day", async () => {
    at("2026-12-20T10:00:00+05:30");
    const { id } = await visitorWith("Tata Play");
    await start(id);
    sarvam.answer = FOUND;
    await poll(id);
    const other = await visitorWith("Zyntavora Dental Clinic");
    await start(other.id);
    sarvam.answer = { found: false };
    expect((await poll(other.id)).search).toEqual({ status: "nothing", checkedOn: "2026-12-20" });

    at("2026-12-21T10:01:00+05:30");
    expect((await detail(other.id)).companySearch).toBeNull();
    at("2026-12-27T09:59:00+05:30");
    cookie = (await visitorWith("Tata Play")).cookie;
    const [task] = await getDb().select().from(tasks).where(and(eq(tasks.sessionId, cookie.split(".")[0]!), eq(tasks.vendorName, "Tata Play")));
    expect((await detail(task!.id)).companySearch).toMatchObject({ status: "found" });
    at("2026-12-27T10:01:00+05:30");
    expect((await detail(task!.id)).companySearch).toBeNull();
    await start(task!.id);
    expect(sarvam.asked).toHaveLength(3);
  });

  it("isn't tied to a person, so it stays when somebody erases everything", async () => {
    const { id } = await visitorWith("Tata Play");
    await start(id);
    sarvam.answer = FOUND;
    await poll(id);
    await eraseEverything();
    const rows = await getDb().select().from(companySearches);
    expect(rows).toHaveLength(1);
    // The name could be a private person's, so it isn't kept in plain letters.
    expect(JSON.stringify({ ...rows[0], pagesJson: "" })).not.toMatch(/tata/i);
  });
});

describe("When a search doesn't work out", () => {
  it("says so, keeps nothing, and can be started again", async () => {
    const { id } = await visitorWith("Tata Play");
    await start(id);
    sarvam.answer = { status: "failed" };
    expect((await poll(id)).search).toBeNull();
    expect(sarvam.conversations.size).toBe(0);
    sarvam.answer = FOUND;
    expect((await start(id)).search).toEqual({ status: "searching" });
    expect((await poll(id)).search).toMatchObject({ status: "found" });
  });

  it("waits when Sarvam is busy for a moment", async () => {
    const { id } = await visitorWith("Tata Play");
    await start(id);
    sarvam.instead = () => new Response("{}", { status: 503 });
    expect((await poll(id)).search).toEqual({ status: "searching" });
    sarvam.instead = () => null;
    sarvam.answer = FOUND;
    expect((await poll(id)).search).toMatchObject({ status: "found" });
  });

  it("gives up after two minutes", async () => {
    at("2026-12-27T10:00:00+05:30");
    const { id } = await visitorWith("Tata Play");
    await start(id);
    sarvam.answer = { status: "in_progress" };
    at("2026-12-27T10:01:55+05:30");
    expect((await poll(id)).search).toEqual({ status: "searching" });
    at("2026-12-27T10:02:01+05:30");
    expect((await poll(id)).search).toBeNull();
    expect(sarvam.conversations.size).toBe(0);
  });

  it("starts anew when everybody left before the end", async () => {
    at("2026-12-27T10:00:00+05:30");
    const { id } = await visitorWith("Tata Play");
    await start(id);
    at("2026-12-27T10:30:00+05:30");
    expect((await start(id)).search).toEqual({ status: "searching" });
    // The question from before is removed at Sarvam, so only the new one is open.
    expect(sarvam.asked).toHaveLength(2);
    expect(sarvam.conversations.size).toBe(1);
  });

  it("lets the next person try when it couldn't even start", async () => {
    const { id } = await visitorWith("Tata Play");
    sarvam.instead = (method, path) => (method === "POST" && path === "/v1/responses" ? new Response("{}", { status: 500 }) : null);
    const answer = await start(id);
    expect(answer.status).toBe(502);
    expect(answer.error!.message).toBe("The search didn't work this time. Try again.");
    sarvam.instead = () => null;
    expect((await start(id)).search).toEqual({ status: "searching" });
  });
});

describe("What a search may cost", () => {
  it("stops at the day's share, says so, and asks nobody", async () => {
    vi.stubEnv("DAILY_LIMIT_SEARCHES", "1");
    await start((await visitorWith("Tata Play")).id);
    const { id } = await visitorWith("Croma");
    const answer = await start(id);
    expect(answer.status).toBe(429);
    expect(answer.error).toMatchObject({ code: "DAILY_LIMIT", message: expect.stringMatching(/^KalNahi has done all the web searches it can for today\. Try again tomorrow/) });
    expect(sarvam.asked).toHaveLength(1);
    // Nobody waits for a search that never started.
    expect((await detail(id)).companySearch).toBeNull();
  });

  it("can be switched off", async () => {
    vi.stubEnv("DAILY_LIMIT_SEARCHES", "0");
    expect((await start((await visitorWith("Tata Play")).id)).status).toBe(429);
    expect(sarvam.requests).toEqual([]);
  });

  it("is nothing when the credits are gone", async () => {
    const { id } = await visitorWith("Tata Play");
    sarvam.instead = () => new Response("{}", { status: 402 });
    expect((await start(id)).error).toMatchObject({ code: "SARVAM_CREDITS_EXHAUSTED", message: expect.stringMatching(/^KalNahi can't search the web right now/) });
    const before = sarvam.requests.length;
    expect((await start(id)).status).toBe(402);
    expect(sarvam.requests).toHaveLength(before);
  });

  it("is nothing in the demo, which doesn't make up a page either", async () => {
    vi.stubEnv("MOCK_MODE", "true");
    const { id } = await visitorWith("Tata Play");
    const answer = await start(id);
    expect(answer.status).toBe(409);
    expect(answer.error!.message).toMatch(/^KalNahi can't search the web right now/);
    expect(sarvam.requests).toEqual([]);
    expect((await detail(id)).companySearch).toBeNull();
  });

  it("is nothing when KalNahi knows the answer, or when there is no company", async () => {
    for (const name of ["Swiggy", null, " / "]) {
      expect((await start((await visitorWith(name)).id)).status, String(name)).toBe(400);
    }
    expect(sarvam.requests).toEqual([]);
  });
});

describe("Somebody else's task", () => {
  it("can't be searched for, polled or put in a calendar", async () => {
    const { id } = await visitorWith("Tata Play");
    await visitorWith("Croma");
    expect((await start(id)).status).toBe(404);
    expect((await poll(id)).status).toBe(404);
    expect((await reminder(request(), params({ id }))).status).toBe(404);
    cookie = undefined;
    expect((await start(id)).status).toBe(401);
    expect((await poll(id)).status).toBe(401);
    expect((await reminder(request(), params({ id }))).status).toBe(401);
    expect(sarvam.requests).toEqual([]);
  });
});

describe("The day in the calendar", () => {
  const sentAt = (id: string, completedAt: string | null) =>
    getDb()
      .update(taskSteps)
      .set({ isCompleted: completedAt ? 1 : 0, completedAt })
      .where(and(eq(taskSteps.taskId, id), eq(taskSteps.stepType, "send_draft")));

  it("is a file that any calendar opens, for the day the wait is over", async () => {
    const { id } = await visitorWith("HDFC Bank");
    await sentAt(id, "2026-12-27T09:30:00.000Z");
    const res = await reminder(request(`https://kalnahi.example/api/tasks/${id}/reminder`), params({ id }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('inline; filename="kalnahi-reminder.ics"');
    const file = (await res.text()).replace(/\r\n /g, "");
    expect(file).toContain("DTSTART;VALUE=DATE:20270126");
    expect(file).toContain("SUMMARY:Has HDFC Bank answered?");
    expect(file).toMatch(/DESCRIPTION:[^\r]*RBI Ombudsman[^\r]*cms\.rbi\.org\.in/);
    expect(file).toContain(`URL:https://kalnahi.example/tasks/${id}`);
  });

  it("isn't there before the message was sent, or when there is nowhere to go next", async () => {
    const { id } = await visitorWith("HDFC Bank");
    await sentAt(id, null);
    expect((await reminder(request(), params({ id }))).status).toBe(404);
    const booking = await visitorWith("Apollo Clinic", "booking_followup");
    await sentAt(booking.id, "2026-12-27T09:30:00.000Z");
    expect((await reminder(request(), params({ id: booking.id }))).status).toBe(404);
  });
});

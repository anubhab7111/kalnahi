import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

/**
 * A stand-in for Sarvam that takes its time like the real one, so that two versions of KalNahi can be compared without a
 * key and without credits. The waits are set by hand from what docs/DECISIONS.md measured. They are not a measurement.
 *
 *   npx tsx scripts/timing/fakeSarvam.ts 4010
 */
const WAIT_MS = { prism: 150, dictate: 1200, saaras: 700, translate: 1300, chatStart: 300, talkStart: 200, voiceStart: 800 };
/** Reading a paper doesn't always take as long, and it matters when somebody asks whether it's done. */
const DOCUMENT_JOB_MS = [2600, 3100, 3700];
const CHARS_PER_SECOND = 800;
const VOICE_BYTES_PER_SECOND = 24_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const task = (n: number, title: string, category: string, vendorName: string | null, amountInr: number | null, body: string | null) => ({
  tempKey: `t_${n}`,
  title,
  category,
  priorityScore: 80,
  stakesScore: 0.7,
  dueWords: null,
  dueBefore: false,
  dueWeekday: null,
  dueDate: null,
  vendorName,
  referenceId: null,
  amountInr,
  steps: [
    { title: "Check where it stands", descriptionPlain: "Open the app and look at the order. Note down the date and the amount that is missing.", stepType: "review_doc" },
    { title: "Send the message", descriptionPlain: "The message is ready. Read it once, then send it to the support desk.", stepType: "send_draft" },
    { title: "Keep the ticket number", descriptionPlain: "They will answer with a number. Keep it, so that you can ask again.", stepType: "confirm_outcome" },
  ],
  memorySummary: "It has been waiting for ten days, and nobody has answered yet.",
  nextAction: "Check where it stands in the app.",
  spokenScript: "This has been waiting for ten days. The message is ready to be sent.",
  draft: body && { channel: "email", subject: title, body },
});
const LETTER = "Hello,\n\nI am writing about my order, which was cancelled ten days ago. I was told that the money would be back within five to seven working days, and it has not arrived.\n\nPlease check what happened, send the full amount back to the account that I paid from, and confirm in writing by when it will be there.\n\nThank you.";

const PLANS = {
  /** The second task has no message, as in about half of the plans for typed notes (ADR-016). */
  two: { tasks: [task(1, "Get the ₹2,450 Swiggy refund", "refund_dispute", "Swiggy", 2450, LETTER), task(2, "Move the dentist to Monday", "booking_followup", "Dentist", null, null)], links: [] },
  one: { tasks: [task(1, "Ask Apollo about the double charge", "health_admin", "Apollo", 18450, LETTER)], links: [] },
};
const FACTS = {
  docType: "bill",
  vendorName: "Apollo",
  referenceId: "INV-AP-88214",
  toPay: 18450,
  paidOrClaimed: null,
  dueDate: null,
  extractedFields: { "Total to pay": "₹18,450", "Room": "₹900 a day, three days", "Pack B": "₹2,200, listed twice", "Bill date": "24 December 2026" },
  redFlags: [{ rupees: 2200, lastDay: null, problem: "Pack B is billed twice, ₹2,200 too much." }],
  whatItIs: "This is a hospital bill from Apollo for ₹18,450.",
  whatToCheck: "Ask the billing desk to take one of the two ₹2,200 charges off.",
  lostByAgreeing: null,
  ocrConfidence: 0.92,
};

interface Chat {
  model: string;
  stream?: boolean;
  messages: Array<{ role: string; content: string }>;
}

function answerTo({ model, messages }: Chat): string {
  const rules = messages[0]?.content ?? "";
  const said = messages.at(-1)?.content ?? "";
  if (rules.includes("Roleplay")) return "Namaste, main aapki request check kar raha hoon. Kripya do minute line par bane rahiye.";
  if (model === "sarvam-105b-conversations") return "Ji, main line par hoon. Aap mujhe ticket number aur refund ki pakki date bata dijiye, taaki main note kar loon.";
  if (rules.includes("You read Indian bills")) return JSON.stringify(FACTS);
  if (rules.includes("task execution planner")) return JSON.stringify(said.includes("DOCUMENT") ? PLANS.one : PLANS.two);
  if (rules.includes("outcomeSummary")) return JSON.stringify({ outcomeSummary: "They asked you to wait. KalNahi asked for a ticket number." });
  return JSON.stringify({ subject: "About my appointment", body: LETTER });
}

async function chat(body: Chat, res: ServerResponse) {
  const text = answerTo(body);
  const start = body.model === "sarvam-105b" ? WAIT_MS.chatStart : WAIT_MS.talkStart;
  if (!body.stream) {
    await sleep(start + (text.length / CHARS_PER_SECOND) * 1000);
    return json(res, { choices: [{ finish_reason: "stop", message: { content: text } }], usage: {} });
  }
  await sleep(start);
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const event = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  const startedAt = performance.now();
  for (let i = 0; i < text.length; ) {
    await sleep(10);
    const upTo = Math.min(text.length, Math.ceil(((performance.now() - startedAt) / 1000) * CHARS_PER_SECOND));
    if (upTo > i) event({ choices: [{ delta: { content: text.slice(i, upTo) }, finish_reason: null }] });
    i = Math.max(i, upTo);
  }
  event({ choices: [{ delta: {}, finish_reason: "stop" }] });
  event({ choices: [], usage: { prompt_tokens_details: { cached_tokens: 0 } } });
  res.end("data: [DONE]\n\n");
}

const json = (res: ServerResponse, body: unknown) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};
const read = async (req: IncomingMessage) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
};

/** When each document will have been read. */
const jobs = new Map<string, number>();
/** How often each service was asked. `GET /counts` tells, and starts again from zero. */
let counts: Record<string, number> = {};

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  const body = await read(req);
  if (path === "/counts") {
    json(res, counts);
    counts = {};
    return;
  }
  const kind = path.replace(/\/job\/job_\d+/, "/job");
  counts[kind] = (counts[kind] ?? 0) + 1;

  if (path === "/v2/chat/completions") return chat(JSON.parse(body) as Chat, res);
  if (path === "/v2/systemone") {
    const { questions } = JSON.parse(body) as { questions: Record<string, unknown> };
    await sleep(WAIT_MS.prism);
    const noul = (name: string) => ({ goal_alignment: 0.95, owes_something: 0.9, reason_to_write: 0.9, wants_to_write: 0.9 })[name] ?? 0.03;
    return json(res, { answers: Object.fromEntries(Object.keys(questions).map((name) => [name, { noul: noul(name), expected_level: 2, confidence: 0.9 }])) });
  }
  if (path === "/v2/dictate") {
    await sleep(WAIT_MS.dictate);
    return json(res, { transcript: "Yeh bill sahi hai kya", text: "Yeh bill sahi hai kya?", language_code: "hi-IN" });
  }
  if (path === "/speech-to-text") {
    await sleep(WAIT_MS.saaras);
    return json(res, { transcript: "Please hold the line for a moment.", language_code: "en-IN" });
  }
  if (path === "/doc-ai/v1/job/parse") {
    const id = `job_${jobs.size + 1}`;
    jobs.set(id, performance.now() + DOCUMENT_JOB_MS[(jobs.size) % DOCUMENT_JOB_MS.length]!);
    return json(res, { job_id: id });
  }
  const job = path.match(/\/job\/(job_\d+)\/(status|results)$/);
  if (job) {
    const ready = performance.now() >= (jobs.get(job[1]!) ?? 0);
    return json(res, job[2] === "status" ? { status: ready ? "completed" : "running" } : { documents: [{ pages: [{ blocks: [{ text: "APOLLO HOSPITAL. Total ₹18,450. Pack B ₹2,200. Pack B ₹2,200.", reading_order: 1 }] }] }] });
  }
  if (path === "/translate") {
    await sleep(WAIT_MS.translate);
    return json(res, { translated_text: "Vanakkam" });
  }
  if (path === "/text-to-speech/stream") {
    await sleep(WAIT_MS.voiceStart);
    res.writeHead(200, { "Content-Type": "audio/mpeg" });
    for (let sent = 0; sent < 6 * 16_000; sent += VOICE_BYTES_PER_SECOND / 20) {
      res.write(Buffer.alloc(VOICE_BYTES_PER_SECOND / 20));
      await sleep(50);
    }
    res.end();
    return;
  }
  res.writeHead(404).end();
}

const port = Number(process.argv[2] ?? 4010);
createServer((req, res) => void handle(req, res).catch(() => res.destroy())).listen(port, "127.0.0.1", () => console.log(`A stand-in for Sarvam on http://127.0.0.1:${port}`));

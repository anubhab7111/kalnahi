import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * How long people wait for KalNahi. It uses a running KalNahi as a browser does, and works with older versions too, which
 * answer in one piece. It prints times and whether the words came one after another, never a key, a note or an answer.
 *
 *   npm run timing http://localhost:3000        a local one
 *   npm run timing https://kalnahi.vercel.app   the live one, with real answers from Sarvam
 *
 * One round uses 2 notes, 4 lines of a call and 3 voices from the site's share of the day (ADR-020). `-- --rounds 3`
 * after the address does it three times. `--voice` sends silence as a voice note, which only the stand-in for Sarvam understands.
 */
const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const rounds = Number(process.argv[process.argv.indexOf("--rounds") + 1]) || 1;

let cookie = "";
const times = new Map<string, number[]>();
const note = (name: string, ms: number) => times.set(name, [...(times.get(name) ?? []), ms]);
const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

async function* chunksOf(res: Response): AsyncGenerator<Uint8Array> {
  const reader = res.body!.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) yield next.value;
}

/** Every event with the time since the request, or the whole answer as the one event `done`. */
async function ask(url: string, init: RequestInit = {}): Promise<Array<{ at: number; event: Record<string, unknown> }>> {
  const startedAt = performance.now();
  const headers = new Headers(init.headers);
  headers.set("Accept", "text/event-stream, application/json");
  if (cookie) headers.set("Cookie", cookie);
  const res = await fetch(`${base}${url}`, { ...init, headers });
  const fresh = res.headers.get("set-cookie")?.split(";")[0];
  if (fresh) cookie = fresh;
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  if (!res.headers.get("content-type")?.includes("text/event-stream")) {
    const event = { type: "done", ...((await res.json()) as object) };
    return [{ at: performance.now() - startedAt, event }];
  }
  const events: Array<{ at: number; event: Record<string, unknown> }> = [];
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of chunksOf(res)) {
    rest += decoder.decode(chunk, { stream: true });
    const at = performance.now() - startedAt;
    const parts = rest.split("\n\n");
    rest = parts.pop()!;
    for (const part of parts) events.push({ at, event: JSON.parse(part.slice(6)) as Record<string, unknown> });
  }
  const problem = events.find(({ event }) => event.type === "problem");
  if (problem) throw new Error(`${url} stopped with ${JSON.stringify((problem.event as { status: number }).status)}`);
  return events;
}
const post = (url: string, body: object) => ask(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** When something with words in it first arrives. Without events that is when everything does. */
const firstWords = (events: Awaited<ReturnType<typeof ask>>, key: RegExp) =>
  events.find(({ event }) => event.type === "done" || (event.type === "write" && key.test(String(event.key)) && event.text !== ""))!.at;
const end = (events: Awaited<ReturnType<typeof ask>>) => events.at(-1)!.at;

/** Whether the words came one after another. If Sarvam's stream fails, KalNahi still answers, but in one piece. */
const streams = new Map<string, boolean>();
function lookAtStream(name: string, events: Awaited<ReturnType<typeof ask>>, key = /./) {
  const writes = events.filter(({ event }) => event.type === "write" && key.test(String(event.key)));
  const streamed = writes.length > 3 && writes.at(-1)!.at - writes[0]!.at > 50;
  streams.set(name, streamed && streams.get(name) !== false);
}

/** A browser starts to play once it has about 32 KB (ADR-021). */
async function voice(name: string, url: string | null | undefined) {
  if (!url) return;
  const startedAt = performance.now();
  const res = await fetch(`${base}${url}`, { headers: { Cookie: cookie } });
  let bytes = 0;
  let first = 0;
  let playable = 0;
  if (res.status === 200) {
    for await (const chunk of chunksOf(res)) {
      bytes += chunk.length;
      first ||= performance.now() - startedAt;
      if (bytes >= 32 * 1024) playable ||= performance.now() - startedAt;
    }
  }
  if (first) note(`${name}: first sound arrives`, first);
  if (playable) note(`${name}: enough to start playing`, playable);
}

async function round() {
  cookie = "";
  note("First visit: the tasks are there", end(await ask("/api/workspace")));
  note("Next visit: the tasks are there", end(await ask("/api/workspace")));

  const typed = await post("/api/intake", { text: "Swiggy ka ₹2,450 refund 10 din se atka hai aur Friday shaam ka dentist appointment bhi reschedule karna hai", languageHint: "hinglish" });
  note("Typed note: first words of the plan", firstWords(typed, /title$/));
  note("Typed note: everything saved", end(typed));
  lookAtStream("the plan", typed);

  const form = new FormData();
  const bill = readFileSync(path.join(__dirname, "../../test-fixtures/01_apollo_hospital_duplicate_fee.pdf"));
  form.append("text", "Is this right?");
  form.append("languageHint", "en");
  form.append("file", new File([bill], "bill.pdf", { type: "application/pdf" }));
  if (process.argv.includes("--voice")) form.append("audio", new File([new Uint8Array(4000)], "note.webm", { type: "audio/webm" }));
  const paper = await ask("/api/intake", { method: "POST", body: form });
  note("Bill: first words about it", firstWords(paper, /^(heard|fact|paper)/));
  note("Bill: first words of the plan", firstWords(paper, /title$/));
  note("Bill: everything saved", end(paper));
  lookAtStream("the plan for a bill", paper, /^(?!heard|fact|paper)/);

  const done = typed.at(-1)!.event as { result?: { tasks: Array<{ id: string }> }; tasks?: Array<{ id: string }> };
  const taskId = (done.result ?? done).tasks![0]!.id;
  const started = await post("/api/calls", { taskId, language: "hinglish" });
  note("Call: KalNahi's greeting is there", end(started));
  const call = started.at(-1)!.event as { callId: string };
  for (let line = 1; line <= 3; line++) {
    const turn = await post(`/api/calls/${call.callId}/turn`, { autoSimulateRep: line === 1, ...(line > 1 && { repText: "Please hold the line, I am checking your request." }) });
    const name = line === 1 ? "Call, the AI plays the company" : "Call, you play the company";
    if (line === 1) {
      note(`${name}: first words of their line`, firstWords(turn, /^rep$/));
      lookAtStream("the company's line", turn);
    }
    note(`${name}: KalNahi's answer is there`, end(turn));
    const { voice: spoken } = turn.at(-1)!.event as { voice?: { url: string | null } | null };
    if (line < 3) await voice("Voice of the answer", spoken?.url);
  }
}

async function main() {
  const { mockMode } = (await ask("/api/health"))[0]!.event as { mockMode?: boolean };
  console.log(mockMode ? "Demo mode: these answers don't come from Sarvam" : "Answers from Sarvam");
  for (let i = 0; i < rounds; i++) await round();
  console.log(`${base}, ${new Date().toISOString()}, ${rounds} round${rounds > 1 ? "s" : ""}, median`);
  for (const [name, all] of times) {
    const sorted = [...all].sort((a, b) => a - b);
    const middle = (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2;
    console.log(`${name.padEnd(62)} ${seconds(middle)}${sorted.length > 1 ? `   (${seconds(sorted[0]!)} to ${seconds(sorted.at(-1)!)})` : ""}`);
  }
  for (const [name, streamed] of streams) console.log(`Came word by word, ${name}: ${streamed ? "yes" : "NO"}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

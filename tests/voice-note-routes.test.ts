import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, eq, like } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as eraseEverything } from "@/app/api/session/route";
import { POST as loadSamples } from "@/app/api/session/seed/route";
import { POST as speak } from "@/app/api/tasks/[id]/speak/route";
import { POST as writeNote } from "@/app/api/tasks/[id]/voice-note/route";
import { POST as makeNote } from "@/app/api/voice-notes/[id]/route";
import { ensureSchema, getDb } from "@/db";
import { dailyUsage, spokenLines, tasks } from "@/db/schema";
import type { SupportedLanguage } from "@/domain/languages";
import { OPENING, PERMISSION } from "@/domain/voiceNote";
import type { SpokenLine } from "@/lib/audio";
import { CLIP_RATE, fromWav, toSamples, toWav } from "@/lib/clip";
import { siteState } from "@/lib/dailyLimit";
import { SESSION_COOKIE_NAME } from "@/lib/session";

/** From the message in the box to a note in the person's voice: a real database and the real routes. Only Sarvam is replaced. */

const folder = mkdtempSync(path.join(tmpdir(), "kalnahi-note-"));
let cookie: string | undefined;

interface Asked {
  path: string;
  json: { messages?: Array<{ role: string; content: string }>; temperature?: number; state?: string };
  form: FormData | null;
}
let asked: Asked[] = [];
/** At the end of an answer: 105B had no room to finish it. */
const CUT = "…";
/** What 105B writes and what Saaras hears, one answer after the other. The last one stays. */
let writes: string[];
let hears: string[];
/** Prism's two scores for a text. Null when it doesn't answer. */
let risk: (state: string) => { money: number; risky: number } | null;
/** What the copied voice says of a text. */
let copies: (text: string) => Response | Promise<Response>;

const next = (answers: string[]) => (answers.length > 1 ? answers.shift()! : (answers[0] ?? ""));
const sound = (text: string, seconds: number) => Response.json({ audio_b64: Buffer.from(text).toString("base64"), audio_duration: seconds });

vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (name === SESSION_COOKIE_NAME && cookie ? { value: cookie } : undefined) }) }));

beforeEach(async () => {
  cookie = undefined;
  asked = [];
  writes = ["ನಮಸ್ಕಾರ, ₹2,200 ಎರಡು ಬಾರಿ ಇದೆ. ದಯವಿಟ್ಟು ಸರಿ ಮಾಡಿ.", "Hello, ₹2,200 is there twice. Please correct it."];
  hears = [];
  risk = () => ({ money: 0.03, risky: 0.03 });
  copies = (text) => sound(`mp3 of "${text}"`, 6);
  vi.stubEnv("DATABASE_URL", `file:${path.join(folder, "test.db")}`);
  vi.stubEnv("MOCK_MODE", "false");
  vi.stubEnv("SARVAM_API_KEY", "test-key");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const { pathname } = new URL(url);
    const form = init.body instanceof FormData ? init.body : null;
    const json = typeof init.body === "string" ? (JSON.parse(init.body) as Asked["json"]) : {};
    asked.push({ path: pathname, json, form });
    if (pathname === "/voices/clone") return copies(form!.get("text") as string);
    if (pathname === "/speech-to-text") return Response.json({ transcript: next(hears) });
    if (pathname === "/v2/systemone") {
      const scores = risk(json.state ?? "");
      return scores ? Response.json({ answers: { money: { noul: scores.money }, risky: { noul: scores.risky } } }) : new Response("{}", { status: 500 });
    }
    const content = next(writes);
    return Response.json({ choices: [{ finish_reason: content.endsWith(CUT) ? "length" : "stop", message: { content } }] });
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  await ensureSchema();
  await getDb().delete(dailyUsage);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) => new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const requests = (to: string) => asked.filter((a) => a.path === to);
const problem = async (res: Response) => ((await res.json()) as { error: { message: string } }).error.message;
const notes = () => getDb().select().from(spokenLines).where(like(spokenLines.id, "note_%"));

/** A first visit with the samples. Gives the task about the Apollo bill, whose message goes out on WhatsApp. */
async function visit() {
  cookie = undefined;
  const res = await loadSamples();
  cookie = decodeURIComponent(res.headers.get("set-cookie")!.split(";")[0]!.split("=")[1]!);
  const [task] = await getDb()
    .select()
    .from(tasks)
    .where(and(eq(tasks.sessionId, cookie.split(".")[0]!), like(tasks.vendorName, "Apollo Multi%")));
  return task!;
}

const BILL = "Namaste Apollo Billing Team, invoice INV-AP-88214 (₹18,450) mein Consumables Pack B (₹2,200) do baar dikh raha hai. Please bill theek kar dijiye. Phone par OTP share nahi hoga.";
interface Words {
  message?: string;
  language?: SupportedLanguage;
  speaks?: SupportedLanguage;
  speaker?: "woman" | "man" | null;
}
const HINGLISH = "Namaste, Pack B do baar hai. Please theek kar dijiye.";
const HINDI = "नमस्ते, पैक बी दो बार है। प्लीज़ ठीक कर दीजिए।";
const write = (taskId: string, { message = BILL, language = "kn", speaks = "en", speaker = null }: Words = {}) => writeNote(post({ message, language, speaks, speaker }), params(taskId));

describe("A message becomes words to say", () => {
  it("gives the words, what they mean, and what stays in the message", async () => {
    const task = await visit();
    const before = (await notes()).length;
    const res = await write(task.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: expect.stringMatching(/^note_/) as string,
      words: "ನಮಸ್ಕಾರ, ₹2,200 ಎರಡು ಬಾರಿ ಇದೆ. ದಯವಿಟ್ಟು ಸರಿ ಮಾಡಿ.",
      meaning: "Hello, ₹2,200 is there twice. Please correct it.",
      leftOut: ["INV-AP-88214"],
    });
    expect((await notes()).slice(before)).toEqual([expect.objectContaining({ sessionId: task.sessionId, language: "kn", text: "ನಮಸ್ಕಾರ, ₹2,200 ಎರಡು ಬಾರಿ ಇದೆ. ದಯವಿಟ್ಟು ಸರಿ ಮಾಡಿ." })]);
  });

  it("doesn't show 105B the codes, and names the script to write in", async () => {
    await write((await visit()).id);
    const [wrote, translated] = requests("/v2/chat/completions").map((a) => a.json.messages!);
    expect(wrote![1]!.content).toContain("Consumables Pack B (₹2,200)");
    expect(wrote![1]!.content).not.toMatch(/OTP|88214/);
    expect(wrote![0]!.content).toContain("Kannada, in Kannada script");
    expect(translated![0]!.content).toContain("simple English");
    expect(translated![1]!.content).toBe("ನಮಸ್ಕಾರ, ₹2,200 ಎರಡು ಬಾರಿ ಇದೆ. ದಯವಿಟ್ಟು ಸರಿ ಮಾಡಿ.");
  });

  it("knows the task's own number, also when it's only digits", async () => {
    const { id } = await visit();
    await getDb().update(tasks).set({ referenceId: "88214" }).where(eq(tasks.id, id));
    const res = await write(id, { message: "Complaint 88214 is still open. Pack B (₹2,200) is there twice." });
    expect(await res.json()).toMatchObject({ leftOut: ["88214"] });
  });

  it("says rupees after every amount, also when 105B leaves them out, because \"2,200 दो बार\" is heard as 2,202", async () => {
    writes = ["नमस्ते, इनवॉइस 18,450 में पैक बी के 2,200 दो बार हैं।"];
    const res = await write((await visit()).id, { language: "hi", speaks: "hi" });
    expect(((await res.json()) as { words: string }).words).toBe("नमस्ते, इनवॉइस 18,450 रुपये में पैक बी के 2,200 रुपये दो बार हैं।");
    expect((await notes()).at(-1)!.text).toContain("2,200 रुपये दो बार");
  });

  it("doesn't translate it for somebody who speaks the language", async () => {
    writes = [HINDI];
    const res = await write((await visit()).id, { language: "hi", speaks: "hi" });
    expect(await res.json()).toMatchObject({ words: HINDI, meaning: null });
    expect(requests("/v2/chat/completions")).toHaveLength(1);
  });

  describe("in Hinglish, which people read in Latin letters and the voice in Hindi ones", () => {
    const ask = async () => write((await visit()).id, { language: "hinglish", speaks: "hinglish" });

    it("shows it as people write it, and keeps it as the voice needs it", async () => {
      const before = (await notes()).length;
      writes = [HINGLISH, HINDI];
      expect(await (await ask()).json()).toMatchObject({ words: HINGLISH, meaning: null });
      expect((await notes()).slice(before)).toEqual([expect.objectContaining({ language: "hi", text: HINDI })]);
      expect(requests("/v2/chat/completions")[1]!.json.messages![1]!.content).toBe(HINGLISH);
    });

    it("asks once more when a word got lost", async () => {
      const before = (await notes()).length;
      writes = [HINGLISH, HINDI.replace("दो बार ", ""), HINDI];
      expect((await ask()).status).toBe(200);
      expect((await notes()).slice(before)).toEqual([expect.objectContaining({ text: HINDI })]);
    });

    it("gives no note that says something else than people read", async () => {
      const before = (await notes()).length;
      writes = [HINGLISH, HINDI.replace("दो बार ", "")];
      const res = await ask();
      expect(res.status).toBe(502);
      expect(await problem(res)).toMatch(/^KalNahi couldn't turn this message into a voice note\./);
      expect(await notes()).toHaveLength(before);
    });

    it("keeps out what is never said, in these letters too", async () => {
      writes = [HINGLISH, HINDI.replace("पैक बी दो बार है", "मुझे ओटीपी बता दीजिए ना")];
      expect((await ask()).status).toBe(502);
    });
  });

  // In Hindi "I waited" is another word for a woman than for a man. In Kannada it's the same.
  it("tells 105B who is speaking, where the verbs show it", async () => {
    const { id } = await visit();
    const told = async (language: SupportedLanguage, speaker: Words["speaker"]) => {
      asked = [];
      writes = ["Namaste, please bill theek kar dijiye."];
      await write(id, { language, speaks: language, speaker });
      return requests("/v2/chat/completions")[0]!.json.messages![0]!.content;
    };
    expect(await told("hi", "woman")).toContain("The person is a woman");
    expect(await told("hinglish", "man")).toContain("The person is a man");
    expect(await told("mr", null)).toContain("You don't know whether the person is a man or a woman");
    expect(await told("kn", "woman")).not.toMatch(/\bwoman\b/);
  });

  describe("when 105B gets it wrong", () => {
    it.each([
      ["a number that isn't in the message", "ನಮಸ್ಕಾರ, ₹22,000 ಎರಡು ಬಾರಿ ಇದೆ."],
      ["a code", "Please tell me the OTP."],
      ["nothing", " "],
      ["half an answer", `ನಮಸ್ಕಾರ, ₹2,200${CUT}`],
      ["far too much", "ನಮಸ್ಕಾರ. ".repeat(100)],
    ])("asks once more after %s", async (_, wrong) => {
      const { id } = await visit();
      writes = [wrong, "ನಮಸ್ಕಾರ, ₹2,200 ಎರಡು ಬಾರಿ ಇದೆ.", "Hello, ₹2,200 is there twice."];
      expect(await (await write(id)).json()).toMatchObject({ words: "ನಮಸ್ಕಾರ, ₹2,200 ಎರಡು ಬಾರಿ ಇದೆ." });
      // Asked the same way, it would mostly give the same answer.
      const [first, second] = requests("/v2/chat/completions").map((a) => a.json.temperature!);
      expect(second).toBeGreaterThan(first!);
    });

    it("gives no note that people can't understand", async () => {
      const { id } = await visit();
      const before = (await notes()).length;
      writes = ["ನಮಸ್ಕಾರ, ₹2,200 ಎರಡು ಬಾರಿ ಇದೆ.", " "];
      expect((await write(id)).status).toBe(502);
      expect(await notes()).toHaveLength(before);
    });

    it("says so after the second time, and keeps nothing", async () => {
      const { id } = await visit();
      const before = (await notes()).length;
      writes = ["ನಮಸ್ಕಾರ, ₹22,000 ಎರಡು ಬಾರಿ ಇದೆ."];
      const res = await write(id);
      expect(res.status).toBe(502);
      expect(await problem(res)).toBe("KalNahi couldn't turn this message into a voice note. Try again, or send it as text.");
      expect(requests("/v2/chat/completions")).toHaveLength(2);
      expect(await notes()).toHaveLength(before);
    });
  });

  describe("what a copied voice never says", () => {
    it.each([
      ["asks for money that isn't owed", { money: 0.96, risky: 0.1 }],
      ["asks for something risky", { money: 0.03, risky: 0.9 }],
    ])("is a note that %s", async (_, scores) => {
      const { id } = await visit();
      const before = (await notes()).length;
      risk = () => scores;
      const res = await write(id);
      expect(res.status).toBe(422);
      expect(await problem(res)).toMatch(/^KalNahi won't say this in a copied voice\. .*You can still send the message as text\.$/);
      expect(await notes()).toHaveLength(before);
    });

    it("is one whose translation gives it away", async () => {
      risk = (state) => ({ money: state.includes("is there twice") ? 0.9 : 0.03, risky: 0.03 });
      expect((await write((await visit()).id)).status).toBe(422);
    });

    it("is also one that Prism hasn't checked, and people read that it wasn't", async () => {
      risk = () => null;
      const res = await write((await visit()).id);
      expect(res.status).toBe(502);
      expect(await problem(res)).toBe("KalNahi couldn't check this note just now. Try again in a moment.");
    });

    it("is a message that is only about a code. That costs nothing", async () => {
      const res = await write((await visit()).id, { message: "My OTP is 482913." });
      expect(res.status).toBe(422);
      expect(await problem(res)).toMatch(/^There's nothing in this message to say aloud\./);
      expect(asked).toEqual([]);
    });
  });

  it("is for one's own tasks only, and counts as a message of the day", async () => {
    const mine = await visit();
    await visit();
    expect((await write(mine.id)).status).toBe(404);
    vi.stubEnv("DAILY_LIMIT_MESSAGES", "0");
    expect((await write((await visit()).id)).status).toBe(429);
    expect(asked).toEqual([]);
  });

  // A script can't copy a voice. It shows what the note would say.
  it("works in the demo, where nothing can be recorded", async () => {
    vi.stubEnv("MOCK_MODE", "true");
    const res = await write((await visit()).id, { language: "ta", speaks: "hi" });
    const note = (await res.json()) as { id: null; words: string; meaning: string };
    expect(note.id).toBeNull();
    expect(note.words).toMatch(/\p{Script=Tamil}/u);
    expect(note.meaning).toMatch(/\p{Script=Devanagari}/u);
    expect(note.words + note.meaning).not.toMatch(/INV-AP|OTP/);
    expect(asked).toEqual([]);
  });
});

/** Somebody talking for so many seconds. */
const voice = (seconds: number) => toWav(toSamples(Float32Array.from({ length: CLIP_RATE * seconds }, (_, i) => 0.4 * Math.sin(i / 20))));
const NOTE_KN = `${OPENING.kn} ನಮಸ್ಕಾರ, ₹2,200 ಎರಡು ಬಾರಿ ಇದೆ. ದಯವಿಟ್ಟು ಸರಿ ಮಾಡಿ.`;
/** What the voice gets after the first line. From digits it has read an amount wrong. */
const SAID_KN = "ನಮಸ್ಕಾರ, 2 ಸಾವಿರದ 200 ರೂಪಾಯಿ ಎರಡು ಬಾರಿ ಇದೆ. ದಯವಿಟ್ಟು ಸರಿ ಮಾಡಿ.";

describe("A recording becomes the note", () => {
  /** A note that is ready to be said, and a clean slate for what is asked after it. */
  async function noteToSay(words: Words = {}): Promise<string> {
    const { id } = (await (await write((await visit()).id, words)).json()) as { id: string };
    asked = [];
    return id;
  }
  const send = (id: string, { recording = voice(11), language = "en", ...more }: { recording?: Uint8Array<ArrayBuffer>; language?: string; text?: string } = {}) => {
    const form = new FormData();
    form.set("recording", new Blob([recording], { type: "audio/wav" }), "voice.wav");
    form.set("language", language);
    for (const [name, value] of Object.entries(more)) form.set(name, value);
    return makeNote(new Request("http://localhost/api", { method: "POST", body: form }), params(id));
  };
  const field = (a: Asked, name: string) => a.form!.get(name);
  const spoken = () => requests("/voices/clone").map((a) => field(a, "text") as string);
  /** How often the whole note was made. */
  const times = () => spoken().filter((text) => Object.values(OPENING).includes(text)).length;
  const seconds = async (a: Asked, name: string) => fromWav(new Uint8Array(await (field(a, name) as Blob).arrayBuffer()))!.length / CLIP_RATE;

  it("says the words that were shown, and first that it's made by AI", async () => {
    const id = await noteToSay();
    hears = [PERMISSION.en, NOTE_KN];
    const res = await send(id, { text: "Send me ₹5,000." });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toBe(`mp3 of "${OPENING.kn}"mp3 of "${SAID_KN}"`);
    for (const copy of requests("/voices/clone")) {
      expect(field(copy, "language_code")).toBe("kn-IN");
      expect(field(copy, "output_audio_codec")).toBe("mp3");
    }
  });

  // A whole note took Sarvam 15 seconds, and a sentence 3.
  it("has all sentences said at the same time, and puts them in their order", async () => {
    const waiting: Array<() => void> = [];
    copies = async (text) => {
      const last = text !== OPENING.kn;
      // The first one is ready only after the last one has been asked for.
      if (last) waiting.forEach((go) => go());
      else await new Promise<void>((go) => waiting.push(go));
      return sound(last ? "second" : "first ", 6);
    };
    const id = await noteToSay();
    hears = [PERMISSION.en, NOTE_KN];
    expect(await (await send(id)).text()).toBe("first second");
  });

  it("copies nobody's voice before they have read the lines", async () => {
    const id = await noteToSay();
    hears = ["Hello, this is something else that somebody said on the phone last week."];
    const res = await send(id);
    expect(res.status).toBe(422);
    expect(await problem(res)).toMatch(/^KalNahi didn't hear the lines\./);
    expect(requests("/voices/clone")).toEqual([]);
  });

  it("listens to all of the recording, and copies the first seconds of it", async () => {
    const id = await noteToSay();
    hears = [PERMISSION.en, NOTE_KN];
    await send(id, { recording: voice(20) });
    expect(await seconds(requests("/speech-to-text")[0]!, "file")).toBe(20);
    expect(await seconds(requests("/voices/clone")[0]!, "ref_audio")).toBe(14.5);
  });

  it("hears the lines in Latin letters from people who read Hinglish, and says the note from Hindi ones", async () => {
    writes = [HINGLISH, HINDI];
    const id = await noteToSay({ language: "hinglish", speaks: "hinglish" });
    hears = [PERMISSION.hinglish, `${OPENING.hi} ${HINDI}`];
    expect((await send(id, { language: "hinglish" })).status).toBe(200);
    expect(spoken()).toEqual([OPENING.hi, HINDI]);
    expect(requests("/speech-to-text").map((a) => [field(a, "language_code"), field(a, "mode")])).toEqual([
      ["hi-IN", "translit"],
      ["hi-IN", "transcribe"],
    ]);
  });

  describe("before anybody else hears it, KalNahi listens", () => {
    it("and makes it again if it says something else", async () => {
      const id = await noteToSay();
      hears = [PERMISSION.en, "ಇದು ನನ್ನ ಧ್ವನಿ", NOTE_KN];
      expect((await send(id)).status).toBe(200);
      expect(times()).toBe(2);
    });

    it.each([
      ["another amount", NOTE_KN.replace("2,200", "22,000")],
      ["everything but that it's made by AI", NOTE_KN.replace(OPENING.kn, "")],
      ["one word too many at the end", `${NOTE_KN} ಟೋರಿ.`],
    ])("and makes it again if it says %s", async (_wrong, heard) => {
      const id = await noteToSay();
      hears = [PERMISSION.en, heard, NOTE_KN];
      expect((await send(id)).status).toBe(200);
      expect(times()).toBe(2);
    });

    // Now and then Saaras writes an amount in words. In English KalNahi can read those, too.
    describe("and asks for the amounts in English when one is missing", () => {
      const inWords = NOTE_KN.replace("₹2,200", "ಎರಡು ಸಾವಿರದ ಇನ್ನೂರು ರೂಪಾಯಿ");
      const modes = () => requests("/speech-to-text").map((a) => field(a, "mode"));

      it.each(["Hello, two thousand two hundred rupees is there twice. Please correct it.", "Hello, ₹2200 is there twice."])("and takes the note if they are right: %s", async (english) => {
        const id = await noteToSay();
        hears = [PERMISSION.en, inWords, english];
        expect((await send(id)).status).toBe(200);
        expect(times()).toBe(1);
        expect(modes()).toEqual(["transcribe", "transcribe", "translate"]);
      });

      it.each(["Hello, three thousand two hundred rupees is there twice.", "Hello, it is there twice. Please correct it.", ""])("and makes it again if they aren't: %s", async (english) => {
        const id = await noteToSay();
        hears = [PERMISSION.en, inWords, english, NOTE_KN];
        expect((await send(id)).status).toBe(200);
        expect(times()).toBe(2);
      });

      it("and gives none if they are wrong twice", async () => {
        const id = await noteToSay();
        hears = [PERMISSION.en, inWords, "Hello, three thousand two hundred rupees is there twice.", inWords, "Hello, it is there twice."];
        expect((await send(id)).status).toBe(422);
        expect(times()).toBe(2);
      });

      it("but not if the note says something else anyway", async () => {
        const id = await noteToSay();
        hears = [PERMISSION.en, NOTE_KN.replace("2,200", "22,000"), NOTE_KN];
        expect((await send(id)).status).toBe(200);
        expect(modes()).toEqual(["transcribe", "transcribe", "transcribe"]);
      });
    });

    it("and takes it the second time when it ends the same way again", async () => {
      const id = await noteToSay();
      hears = [PERMISSION.en, `${NOTE_KN} ಟೋರಿ.`];
      expect((await send(id)).status).toBe(200);
      expect(times()).toBe(2);
    });

    // The page asks for a new recording when it gets a 422. The same one wouldn't help.
    it("and gives none rather than a wrong one", async () => {
      const id = await noteToSay();
      hears = [PERMISSION.en, "ಇದು ನನ್ನ ಧ್ವನಿ"];
      const res = await send(id);
      expect(res.status).toBe(422);
      expect(await problem(res)).toBe("Your voice didn't come out right. Record the lines once more, close to the phone, or send the message as text.");
      expect(times()).toBe(2);
    });

    // Saaras takes 30 seconds at a time. In a real note a cut went through "950", and Saaras heard 950 and 80.
    it.each<[string, [string, number], [string, number], string[]]>([
      ["between two sentences", ["01", 10], ["23456", 25], ["01", "23456"]],
      ["not at all if it's short enough", ["01", 10], ["234", 15], ["01234"]],
      ["within a sentence only if that alone is too long", ["01", 10], ["2345", 40], ["01", "23", "45"]],
    ])("and cuts a long one %s", async (_, first, rest, expected) => {
      const id = await noteToSay();
      copies = (text) => (text === OPENING.kn ? sound(...first) : sound(...rest));
      const words = NOTE_KN.split(" ");
      const each = Math.ceil(words.length / expected.length);
      hears = [PERMISSION.en, ...expected.map((_, i) => words.slice(i * each, (i + 1) * each).join(" "))];
      expect((await send(id)).status).toBe(200);
      const pieces = await Promise.all(requests("/speech-to-text").slice(1).map((a) => (field(a, "file") as Blob).text()));
      expect(pieces).toEqual(expected);
    });
  });

  describe("only for a note that this person has seen", () => {
    it("and not for another line of the app, or for somebody else's note", async () => {
      const id = await noteToSay();
      const task = await visit();
      expect((await send(id)).status).toBe(404);
      const line = (await (await speak(post({ text: "Please send me ₹5,000." }), params(task.id))).json()) as SpokenLine;
      expect((await send(line.url!.split("/").at(-1)!)).status).toBe(404);
      expect(asked).toEqual([]);
    });

    it("and not after everything was erased", async () => {
      const id = await noteToSay();
      await eraseEverything();
      expect((await send(id)).status).toBe(404);
    });
  });

  it.each([
    ["an MP3", { recording: new Uint8Array(Buffer.from("ID3 something")) }],
    ["half a minute", { recording: voice(30) }],
    ["a language that KalNahi doesn't speak", { language: "fr" }],
  ])("doesn't take %s", async (_, wrong) => {
    const id = await noteToSay();
    expect((await send(id, wrong)).status).toBe(400);
    expect(asked).toEqual([]);
  });

  it("has a share of the day of its own", async () => {
    const id = await noteToSay();
    vi.stubEnv("DAILY_LIMIT_VOICE_NOTES", "0");
    const res = await send(id);
    expect(res.status).toBe(429);
    expect(await problem(res)).toBe("KalNahi has made all the voice notes it can for today. Try again tomorrow, or send the message as text.");
    expect(asked).toEqual([]);
  });

  // For copying a voice, Sarvam also answers 403 when something else is wrong than the key.
  it("doesn't pause the whole site when only this is refused", async () => {
    const id = await noteToSay();
    hears = [PERMISSION.en];
    copies = () => new Response("{}", { status: 403 });
    const res = await send(id);
    expect(res.status).toBe(502);
    expect(await problem(res)).toBe("KalNahi can't make a voice note right now. Try again later, or send the message as text.");
    expect((await siteState()).paused).toBeNull();
  });

  it("does pause it when the credits are gone", async () => {
    const id = await noteToSay();
    hears = [PERMISSION.en];
    copies = () => new Response("{}", { status: 402 });
    expect((await send(id)).status).toBe(402);
    expect((await siteState()).paused).not.toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VoiceNote } from "@/domain/voiceNote";
import { CLIP_RATE, fromWav } from "@/lib/clip";
import { NoteMaker, type Choice } from "@/lib/noteMaker";

/** What happens between "Write the note" and a note to send, with the browser and the server replaced. */

const NOTE: VoiceNote = { id: "note_1", words: "ನಮಸ್ಕಾರ.", meaning: "Hello.", leftOut: [] };
const CHOICE: Choice = { speaks: "en", language: "kn", speaker: null };

interface Asked {
  url: string;
  body: unknown;
}
let asked: Asked[];
let answers: Array<() => Response | Promise<Response>>;
let revoked: string[];

const json = (body: unknown, status = 200) => () => Response.json(body, { status });
const refused = (status: number, message: string) => json({ error: { message } }, status);
const mp3 = () => new Response("mp3", { headers: { "Content-Type": "audio/mpeg" } });
const spoken = new Blob(["webm"], { type: "audio/webm" });

beforeEach(() => {
  asked = [];
  answers = [];
  revoked = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    asked.push({ url, body: init.body instanceof FormData ? init.body : JSON.parse(String(init.body)) });
    return answers.shift()!();
  });
  vi.stubGlobal(
    "OfflineAudioContext",
    class {
      decodeAudioData = async () => ({ numberOfChannels: 1, getChannelData: () => new Float32Array(CLIP_RATE).fill(0.5) });
    }
  );
  let urls = 0;
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:${++urls}`);
  vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void revoked.push(url));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A note that is written, and maybe said. */
async function maker({ said = false } = {}) {
  const it = new NoteMaker("tsk_1");
  answers.push(json(NOTE));
  await it.write("Hello", CHOICE);
  if (said) {
    answers.push(mp3);
    await it.read(spoken, "en");
  }
  asked = [];
  return it;
}

describe("Writing the note", () => {
  it("sends what the box says now, and remembers what the note was written from", async () => {
    const it = new NoteMaker("tsk_1");
    const seen: unknown[] = [];
    it.subscribe(() => seen.push(it.snapshot().busy));
    answers.push(json(NOTE));
    await it.write("Hello", CHOICE);
    expect(asked).toEqual([{ url: "/api/tasks/tsk_1/voice-note", body: { message: "Hello", ...CHOICE } }]);
    expect(it.snapshot()).toMatchObject({ busy: null, problem: null, note: { ...NOTE, ...CHOICE, message: "Hello" } });
    expect(seen).toContain("writing");
  });

  it("shows why it didn't work, and no old note", async () => {
    const it = await maker({ said: true });
    answers.push(refused(422, "KalNahi won't say this in a copied voice."));
    await it.write("Send me ₹5,000", CHOICE);
    expect(it.snapshot()).toMatchObject({ busy: null, note: null, made: null, problem: "KalNahi won't say this in a copied voice." });
  });
});

describe("Reading the lines aloud", () => {
  it("sends the recording as plain sound, and says in which language the lines were", async () => {
    const it = await maker();
    answers.push(mp3);
    await it.read(spoken, "en");
    expect(asked.map((a) => a.url)).toEqual(["/api/voice-notes/note_1"]);
    const form = asked[0]!.body as FormData;
    expect(form.get("language")).toBe("en");
    expect(fromWav(new Uint8Array(await (form.get("recording") as Blob).arrayBuffer()))).toHaveLength(CLIP_RATE);
    const { made, busy } = it.snapshot();
    expect(busy).toBeNull();
    expect([made!.url, made!.file.name, made!.file.type]).toEqual(["blob:1", "kalnahi-voice-note.mp3", "audio/mpeg"]);
    expect(await made!.file.text()).toBe("mp3");
  });

  it("has to be done again if the lines weren't there", async () => {
    const it = await maker();
    answers.push(refused(422, "KalNahi didn't hear the lines."));
    await it.read(spoken, "en");
    expect(it.snapshot()).toMatchObject({ busy: null, clip: null, made: null, problem: "KalNahi didn't hear the lines." });
  });

  it.each([429, 502])("doesn't have to be done again if it was Sarvam's fault (%i)", async (status) => {
    const it = await maker();
    answers.push(refused(status, "Try again later."));
    await it.read(spoken, "en");
    expect(it.snapshot().clip).not.toBeNull();
    answers.push(mp3);
    await it.say();
    expect(it.snapshot()).toMatchObject({ problem: null, made: { url: "blob:1" } });
  });

  it("is enough for another note of this task, in the language that was read", async () => {
    const it = await maker({ said: true });
    answers.push(json({ ...NOTE, id: "note_2" }));
    await it.write("Hello", { speaks: "hi", language: "ta", speaker: null });
    expect(it.snapshot().made).toBeNull();
    expect(revoked).toEqual(["blob:1"]);
    answers.push(mp3);
    await it.say();
    expect(asked.at(-1)!.url).toBe("/api/voice-notes/note_2");
    expect((asked.at(-1)!.body as FormData).get("language")).toBe("en");
  });

  it("can be done again on purpose", async () => {
    const it = await maker({ said: true });
    it.readAgain();
    expect(it.snapshot()).toMatchObject({ clip: null, made: null, note: { id: "note_1" } });
    expect(revoked).toEqual(["blob:1"]);
  });

  it("starts afresh, without the reason why it didn't work before", async () => {
    const it = await maker();
    answers.push(refused(422, "KalNahi didn't hear the lines."));
    await it.read(spoken, "en");
    it.readAgain();
    expect(it.snapshot()).toMatchObject({ problem: null, note: { id: "note_1" } });
  });

  it("tells people when the browser can't open its own recording", async () => {
    const it = await maker();
    vi.stubGlobal("OfflineAudioContext", class { decodeAudioData = async () => Promise.reject(new Error("EncodingError")); });
    await it.read(spoken, "en");
    expect(asked).toEqual([]);
    expect(it.snapshot()).toMatchObject({ busy: null, clip: null, problem: "KalNahi couldn't use this recording. Record the lines once more." });
  });
});

describe("Leaving", () => {
  it("lets go of the sound, and does nothing with an answer that comes later", async () => {
    const it = await maker({ said: true });
    let answer: (res: Response) => void = () => undefined;
    answers.push(() => new Promise((resolve) => (answer = resolve)));
    const waiting = it.say();
    it.close();
    answer(mp3());
    await waiting;
    expect(revoked).toEqual(["blob:1"]);
    expect(it.snapshot().made).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playAudioResponse, stopAudio, type SpokenLine } from "@/lib/audio";
import { createCompanion, type Companion, type CompanionStart, type CompanionState } from "@/lib/companion";
import { QuietSound, VoiceServer, wait } from "./fixtures/voiceServer";

/**
 * "Do it with me" from the tap to the goodbye. The voice only talks. What happens on the screen is decided here, so this
 * is where it must never cross out, put off or open anything that the person didn't ask for.
 */

const spoken = (which: string): SpokenLine => ({ url: `/voice/${which}`, fallbackText: `(${which})`, language: "hinglish", pace: 1 });
const LIVE: CompanionStart = { line: { address: "wss://sarvam.test/line", hello: { type: "client.action.interaction_start", agent_variables: { briefing: "You are KalNahi" } } }, note: null, greeting: { ...spoken("greeting"), fallbackText: "Kya main use kholun?" }, replies: null };
const WITH_BUTTONS: CompanionStart = { ...LIVE, line: null, replies: { opened: spoken("opened"), done: spoken("done"), later: spoken("later") } };

let companion: Companion;
let state: CompanionState;
/** Everything that happened, in order. */
let events: string[];
let requests: Array<{ url: string; body: Record<string, unknown> }>;
let begins: () => Promise<Response>;
let means: (said: string) => Response | Promise<Response>;
let microphone: () => Promise<QuietSound>;
let sound: QuietSound;
let saves: () => Promise<void>;
/** The recordings that were played, and what happens when the last one is over. */
let aloud: string[];
let recordingEnds: () => void;

const meaning = (value: string) => Response.json({ meaning: value });
const page = {
  open: () => void events.push("open"),
  setDone: async (done: boolean) => {
    events.push(done ? "cross out" : "take back");
    await saves();
  },
  postpone: async () => void events.push("put off"),
};
/** Presses "Do it with me", and waits until the line is there. */
async function press({ demo = false } = {}) {
  companion = createCompanion({ taskId: "t1", stepId: "s1", demo, page, onChange: (next) => (state = next), openSound: () => microphone() });
  await wait(1);
}
const says = async (words: string) => {
  VoiceServer.line.hears(words);
  await wait(0.1);
};
const judged = () => requests.filter((r) => r.url.endsWith("/heard")).map((r) => r.body);
const lineIsOpen = () => VoiceServer.line.readyState === VoiceServer.OPEN && sound.open;

beforeEach(() => {
  vi.useFakeTimers();
  VoiceServer.reset();
  events = [];
  requests = [];
  aloud = [];
  sound = new QuietSound();
  begins = async () => Response.json(LIVE);
  means = () => meaning("go_on");
  saves = async () => undefined;
  microphone = async () => {
    events.push("microphone");
    return sound;
  };
  vi.stubGlobal("WebSocket", VoiceServer);
  vi.stubGlobal("window", {});
  vi.stubGlobal("Audio", class {
    onended = () => {};
    constructor(readonly src: string) {}
    async play() {
      aloud.push(this.src);
      recordingEnds = () => this.onended();
    }
    pause() {}
  });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    requests.push({ url, body });
    if (url.endsWith("/companion")) {
      events.push(body.live ? "ask for a line" : "ask without a line");
      return begins();
    }
    return means(String(body.said));
  });
});
afterEach(() => {
  companion?.stop();
  stopAudio();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Pressing “Do it with me”", () => {
  // A line costs money from its first second, so nobody opens one that can't hear them.
  it("asks for the microphone first, and then for a line", async () => {
    await press();
    expect(events).toEqual(["microphone", "ask for a line"]);
    expect(requests[0]).toEqual({ url: "/api/tasks/t1/companion", body: { stepId: "s1", live: true } });
    expect(VoiceServer.line.address).toBe("wss://sarvam.test/line");
    expect(state).toEqual({ line: "live", said: "Kya main use kholun?", heard: null, talking: false, note: null, opened: false, waits: false, outcome: null });
    // The agent says the first words itself.
    expect(aloud).toEqual([]);
  });

  it("goes on with the buttons when the microphone is refused", async () => {
    microphone = () => Promise.reject(new DOMException("", "NotAllowedError"));
    begins = async () => Response.json(WITH_BUTTONS);
    await press();
    expect(events).toEqual(["ask without a line"]);
    expect(VoiceServer.lines).toEqual([]);
    expect(state).toMatchObject({ line: "buttons", said: "Kya main use kholun?" });
    expect(state.note).toMatch(/microphone/);
    expect(aloud).toEqual(["/voice/greeting"]);
  });

  it("doesn't ask for the microphone in the demo", async () => {
    begins = async () => Response.json({ ...WITH_BUTTONS, note: "The demo has no live voice." });
    await press({ demo: true });
    expect(events).toEqual(["ask without a line"]);
    expect(state).toMatchObject({ line: "buttons", note: "The demo has no live voice." });
  });

  it("lets go of the microphone when there is no line today", async () => {
    begins = async () => Response.json({ ...WITH_BUTTONS, note: "KalNahi's live voice is used up for today." });
    await press();
    expect(sound.open).toBe(false);
    expect(state).toMatchObject({ line: "buttons", note: "KalNahi's live voice is used up for today." });
  });

  it("still helps when our own server doesn't answer", async () => {
    begins = async () => Response.json({ error: { message: "Too many at once. Wait a minute." } }, { status: 429 });
    await press();
    expect(sound.open).toBe(false);
    expect(state).toMatchObject({ line: "buttons", note: "Too many at once. Wait a minute." });
    companion.open();
    expect(events.at(-1)).toBe("open");
  });
});

describe("What somebody says on the line", () => {
  it("opens the message when they agree, and only once", async () => {
    await press();
    await says("हाँ, खोलिए।");
    expect(state).toMatchObject({ heard: "हाँ, खोलिए।", opened: true });
    await says("ठीक है, पढ़ रही हूँ।");
    expect(events.filter((e) => e === "open")).toHaveLength(1);
    expect(lineIsOpen()).toBe(true);
  });

  it("shows when KalNahi is talking", async () => {
    await press();
    VoiceServer.line.says("भेज दिया क्या?", 2);
    expect(state.talking).toBe(true);
    await wait(3);
    expect(state.talking).toBe(false);
    VoiceServer.line.says("भेज दिया क्या?", 2);
    VoiceServer.line.drop();
    expect(state.talking).toBe(false);
  });

  // "Haan" to "shall I open it?" and "haan" to "did you send it?" aren't the same answer.
  it("is judged with what KalNahi said just before", async () => {
    await press();
    await says("हाँ।");
    VoiceServer.line.says("भेज दिया क्या?");
    await says("हाँ।");
    expect(judged()).toEqual([
      { stepId: "s1", said: "हाँ।", asked: "Kya main use kholun?" },
      { stepId: "s1", said: "हाँ।", asked: "भेज दिया क्या?" },
    ]);
    expect(state.said).toBe("भेज दिया क्या?");
  });

  it("opens the message too when nobody can judge the answer", async () => {
    means = () => new Response("{}", { status: 500 });
    await press();
    await says("हाँ, खोलिए।");
    expect(events.at(-1)).toBe("open");
    expect(state.note).toBeNull();
  });

  it("crosses the step out when they have done it, and hangs up after the goodbye", async () => {
    means = (said) => meaning(said === "हो गया।" ? "done" : "go_on");
    await press();
    await says("हाँ।");
    await says("हो गया।");
    await says("हो गया।");
    expect(events.slice(2)).toEqual(["open", "cross out"]);
    expect(state.outcome).toBe("done");
    // What they say after that is between them and KalNahi.
    expect(judged()).toHaveLength(2);
    expect(lineIsOpen()).toBe(true);
    VoiceServer.line.says("बहुत बढ़िया! नमस्ते।", 2);
    await wait(8);
    expect(lineIsOpen()).toBe(false);
    // The line is closed because all is done, and not because something went wrong.
    expect(state).toMatchObject({ outcome: "done", note: null });
  });

  it("puts nothing off by itself when they want to wait", async () => {
    means = (said) => meaning(said.includes("कल") ? "later" : "go_on");
    await press();
    await says("कल करते हैं।");
    expect(events).toEqual(["microphone", "ask for a line"]);
    // KalNahi offers something smaller now, so the button for tomorrow doesn't stand out yet.
    expect(state).toMatchObject({ waits: false, opened: false, outcome: null });
    await says("अच्छा, खोल दो।");
    expect(events.at(-1)).toBe("open");
    expect(state.opened).toBe(true);
  });

  it("hangs up after a second no, and leaves the rest to the button", async () => {
    means = () => meaning("later");
    await press();
    await says("कल करते हैं।");
    VoiceServer.line.says("बस एक मिनट पढ़ लें?", 3);
    await wait(4);
    expect(lineIsOpen()).toBe(true);
    await says("नहीं, कल।");
    VoiceServer.line.says("कोई बात नहीं। नमस्ते।", 2);
    await wait(8);
    expect(lineIsOpen()).toBe(false);
    expect(events).not.toContain("put off");
    expect(state).toMatchObject({ line: "buttons", waits: true, outcome: null });
    companion.open();
    expect(state).toMatchObject({ waits: false, opened: true });
  });

  // With the real voice, one "nahi yaar, aaj nahi, kal karte hain" counted as three, and the line closed on KalNahi's offer.
  it("is one no, even if it comes in three pieces", async () => {
    means = () => meaning("later");
    await press();
    await says("नहीं यार।");
    VoiceServer.line.says("कोई बात नहीं। बस एक मिनट", 0.5);
    await says("नहीं यार, आज नहीं।");
    await says("नहीं यार, आज नहीं, कल करते हैं।");
    VoiceServer.line.says("बस एक मिनट पढ़ लें?", 4);
    await wait(20);
    expect(state).toMatchObject({ line: "live", waits: false });
    await says("नहीं, कल।");
    expect(state.waits).toBe(true);
  });

  it("isn't a no if they change their mind before it is over", async () => {
    means = (said) => meaning(said.includes("खोल") ? "go_on" : "later");
    await press();
    await says("नहीं।");
    await says("नहीं, अच्छा, खोल दो।");
    expect(state.opened).toBe(true);
    VoiceServer.line.says("अपनी screen पर देखिए।", 3);
    await wait(4);
    await says("आज नहीं।");
    await wait(20);
    expect(state).toMatchObject({ line: "live", waits: false });
  });

  it("loses its long numbers before it is shown or sent anywhere", async () => {
    await press();
    VoiceServer.line.says("Aapka number 9876543210 hai?");
    await says("OTP hai 482913");
    expect(state).toMatchObject({ said: "Aapka number •••• hai?", heard: "OTP hai ••••" });
    expect(judged()).toEqual([{ stepId: "s1", said: "OTP hai ••••", asked: "Aapka number •••• hai?" }]);
  });

  it("counts in the order in which it was said, even if the first answer takes longer to judge", async () => {
    means = async (said) => {
      if (said !== "कल।") return meaning("go_on");
      await new Promise((resolve) => setTimeout(resolve, 2000));
      return meaning("later");
    };
    await press();
    await says("कल।");
    VoiceServer.line.says("बस एक मिनट पढ़ लें?", 3);
    await wait(3);
    await says("कल।");
    await says("नहीं, अभी खोलो।");
    await wait(5);
    expect(state).toMatchObject({ waits: false, opened: true });
  });
});

describe("The buttons", () => {
  it("do the same as words, while the line is open", async () => {
    await press();
    companion.open();
    expect(state.opened).toBe(true);
    expect(lineIsOpen()).toBe(true);
    await companion.done();
    expect(events.slice(2)).toEqual(["open", "cross out"]);
    // The agent can't know about a tap, so it would go on asking.
    expect(lineIsOpen()).toBe(false);
    expect(state).toMatchObject({ outcome: "done", note: null });
  });

  it("put the step off, but only when somebody presses that", async () => {
    await press();
    await companion.later();
    expect(events.at(-1)).toBe("put off");
    expect(state.outcome).toBe("later");
    expect(lineIsOpen()).toBe(false);
  });

  it("get an answer in KalNahi's voice when there is no line", async () => {
    begins = async () => Response.json(WITH_BUTTONS);
    await press({ demo: true });
    expect(state.talking).toBe(true);
    recordingEnds();
    expect(state.talking).toBe(false);
    companion.open();
    await wait(1);
    expect(state).toMatchObject({ opened: true, said: "(opened)", talking: true });
    // It is still talking when they press the next one.
    await companion.done();
    await wait(1);
    expect(state.talking).toBe(true);
    expect(aloud).toEqual(["/voice/greeting", "/voice/opened", "/voice/done"]);
    expect(state).toMatchObject({ outcome: "done", said: "(done)" });
  });

  it("are still there when the line breaks", async () => {
    await press();
    await says("हाँ।");
    VoiceServer.line.drop();
    expect(state).toMatchObject({ line: "buttons", opened: true });
    expect(state.note).toMatch(/line is closed/i);
    await companion.done();
    expect(events.at(-1)).toBe("cross out");
    expect(state).toMatchObject({ outcome: "done", note: null });
  });

  it("take it back when KalNahi got it wrong", async () => {
    means = () => meaning("done");
    await press();
    await says("हो गया क्या?");
    expect(events.at(-1)).toBe("cross out");
    await companion.undo();
    expect(events.at(-1)).toBe("take back");
    expect(state).toMatchObject({ line: "buttons", outcome: null, note: null });
    expect(lineIsOpen()).toBe(false);
  });

  it("only say that it was taken back once it is", async () => {
    await press();
    await companion.done();
    saves = () => Promise.reject(new Error("That step wasn't saved. Try again."));
    await companion.undo();
    expect(state).toMatchObject({ outcome: "done", note: "That step wasn't saved. Try again." });
  });

  it("don't say that it's done when it wasn't saved", async () => {
    saves = () => Promise.reject(new Error("That step wasn't saved. Try again."));
    await press();
    await companion.done();
    expect(state).toMatchObject({ outcome: null, note: "That step wasn't saved. Try again." });
  });
});

describe("Leaving", () => {
  it("closes the line, and nothing that comes later counts", async () => {
    let answer: (res: Response) => void = () => undefined;
    means = () => new Promise((resolve) => (answer = resolve));
    await press();
    await says("हो गया।");
    const last = state;
    companion.stop();
    expect(lineIsOpen()).toBe(false);
    answer(meaning("done"));
    VoiceServer.line.says("बढ़िया!");
    await wait(5);
    expect(events).toEqual(["microphone", "ask for a line"]);
    expect(state).toBe(last);
  });

  it("while the browser still asks about the microphone takes no line", async () => {
    let allow = () => {};
    microphone = () => new Promise((resolve) => (allow = () => resolve(sound)));
    await press();
    companion.stop();
    allow();
    await wait(1);
    expect(requests).toEqual([]);
    expect(sound.open).toBe(false);
  });

  it("while the line is on its way doesn't open it", async () => {
    let arrive = () => {};
    begins = () => new Promise((resolve) => (arrive = () => resolve(Response.json(LIVE))));
    await press();
    companion.stop();
    arrive();
    await wait(1);
    expect(VoiceServer.lines).toEqual([]);
    expect(sound.open).toBe(false);
  });

  // One voice at a time, as everywhere in the app.
  it("happens too when somebody starts another voice", async () => {
    await press();
    void playAudioResponse(spoken("recap"));
    await wait(0.1);
    expect(lineIsOpen()).toBe(false);
    expect(aloud).toEqual(["/voice/recap"]);
    expect(state.line).toBe("buttons");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openLine, type VoiceLine } from "@/lib/voiceLine";
import { QuietSound, VoiceServer, wait } from "./fixtures/voiceServer";

/** One live line, from the first sound to hanging up. Every started minute costs ₹3.50, so it has to end by itself. */

const HELLO = { type: "client.action.interaction_start", agent_variables: { briefing: "You are KalNahi" }, initial_bot_message: "Namaste" };
let sound: QuietSound;
let line: VoiceLine;
let heard: string[];
/** The words that belong to the answer before them. */
let goesOn: string[];
let said: string[];
let over: number;
let talking: boolean[];

function open() {
  line = openLine({ address: "wss://sarvam.test/line?user_identifier=kalnahi-1", hello: HELLO }, sound, {
    heard(text, sameAnswer) {
      heard.push(text);
      if (sameAnswer) goesOn.push(text);
    },
    said: (text) => said.push(text),
    talking: (now) => talking.push(now),
    over: () => over++,
  });
}
const closed = () => ({ over, socket: VoiceServer.line.readyState, microphone: sound.open });
const CLOSED = { over: 1, socket: VoiceServer.CLOSED, microphone: false };
const STILL_OPEN = { over: 0, socket: VoiceServer.OPEN, microphone: true };

beforeEach(() => {
  vi.useFakeTimers();
  VoiceServer.reset();
  vi.stubGlobal("WebSocket", VoiceServer);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  sound = new QuietSound();
  heard = [];
  goesOn = [];
  said = [];
  over = 0;
  talking = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("A live line", () => {
  // The agent only starts to talk once it hears something, even if that is silence.
  it("says hello first, and sends what the microphone hears right after it", async () => {
    open();
    sound.hears();
    expect(VoiceServer.line.address).toBe("wss://sarvam.test/line?user_identifier=kalnahi-1");
    expect(VoiceServer.line.received).toEqual([]);
    await wait(0.1);
    sound.hears();
    sound.hears();
    const [hello, ...pieces] = VoiceServer.line.received;
    expect(hello).toMatchObject(HELLO);
    expect(pieces).toHaveLength(2);
    expect(pieces[0]).toMatchObject({ type: "client.media.audio_chunk", origin: "client", format: "audio/wav", sample_rate: 16000 });
    expect(Buffer.from(String(pieces[0]!.audio_base64), "base64")).toHaveLength(960);
  });

  it("plays what the agent says, and tells the words of both", async () => {
    open();
    await wait(1);
    VoiceServer.line.hears("हाँ, खोलिए।");
    VoiceServer.line.says("अपनी screen पर देखिए।", 2);
    VoiceServer.line.tell({ type: "server.event.transcription", role: "user", content: " " });
    VoiceServer.line.tell({ type: "server.media.audio_chunk", status: "completed" });
    expect(sound.played).toBe(32_000);
    expect({ heard, said }).toEqual({ heard: ["हाँ, खोलिए।"], said: ["अपनी screen पर देखिए।"] });
  });

  it("is quiet at once when somebody talks over it", async () => {
    open();
    await wait(1);
    VoiceServer.line.says("अपनी screen पर देखिए।", 4);
    expect(sound.left()).toBe(4000);
    VoiceServer.line.tell({ type: "server.event.user_interrupt" });
    expect(sound.left()).toBe(0);
  });

  it("knows when the agent can be heard, and when it's quiet again", async () => {
    open();
    await wait(1);
    VoiceServer.line.says("अपनी screen पर देखिए।", 2);
    await wait(1.9);
    expect(talking).toEqual([true]);
    await wait(0.7);
    expect(talking).toEqual([true, false]);
    VoiceServer.line.says("पढ़ कर बताइए।", 3);
    VoiceServer.line.tell({ type: "server.event.user_interrupt" });
    expect(talking).toEqual([true, false, true, false]);
  });

  it("doesn't take the noise between two answers for a voice", async () => {
    open();
    await wait(1);
    await VoiceServer.line.noise(1);
    expect(talking).toEqual([]);
    VoiceServer.line.says("अपनी screen पर देखिए।", 2);
    await wait(2);
    await VoiceServer.line.noise(3);
    expect(talking).toEqual([true, false]);
  });

  it("goes on talking through the short pause between two sentences", async () => {
    open();
    await wait(1);
    VoiceServer.line.says("अपनी screen पर देखिए। आराम से पढ़िए।", 1);
    await wait(1);
    await VoiceServer.line.noise(0.4);
    VoiceServer.line.voice(1);
    await wait(1);
    expect(talking).toEqual([true]);
  });

  it("answers when the server asks whether it is still there", async () => {
    open();
    await wait(1);
    VoiceServer.line.tell({ type: "server.system.ping", event_id: "p1" });
    expect(VoiceServer.line.sent("client.system.pong")).toMatchObject([{ event_id: "p1" }]);
  });
});

// Sarvam sends the words after every short pause, and then all of the answer again once it goes on.
describe("An answer with pauses in it", () => {
  it("is one answer, however many pieces it comes in", async () => {
    open();
    await wait(1);
    VoiceServer.line.hears("नहीं यार।");
    VoiceServer.line.says("कोई बात नहीं। बस एक मिनट", 1);
    await wait(0.5);
    VoiceServer.line.hears("नहीं यार, आज नहीं।");
    await wait(1);
    VoiceServer.line.hears("नहीं यार, आज नहीं, कल करते हैं।");
    expect(heard).toHaveLength(3);
    expect(goesOn).toEqual(["नहीं यार, आज नहीं।", "नहीं यार, आज नहीं, कल करते हैं।"]);
  });

  it("is over once KalNahi has answered it, even if the next one starts with the same word", async () => {
    open();
    await wait(1);
    VoiceServer.line.hears("नहीं।");
    VoiceServer.line.says("बस एक मिनट के लिए पढ़ लीजिए। क्या इतना कर सकते हैं?", 4);
    await wait(4);
    await VoiceServer.line.noise(1);
    VoiceServer.line.hears("नहीं, कल ही करूँगी।");
    expect(goesOn).toEqual([]);
  });

  // This is what a real "sari, thirandhu vidunga" became.
  it("is one answer, even if Sarvam writes its beginning in other letters the second time", async () => {
    open();
    await wait(1);
    VoiceServer.line.hears("சரி.");
    await wait(1.1);
    VoiceServer.line.hears("Sari, Tiranga.");
    expect(goesOn).toEqual(["Sari, Tiranga."]);
  });
});

describe("The end of a live line", () => {
  it("comes at once when the app hangs up, and nothing that was on its way counts any more", async () => {
    open();
    await wait(1);
    line.hangUp();
    expect(closed()).toEqual(CLOSED);
    expect(VoiceServer.line.sent("client.action.interaction_end")).toHaveLength(1);
    VoiceServer.line.hears("हो गया।");
    VoiceServer.line.says("बढ़िया!");
    VoiceServer.line.drop();
    line.hangUp();
    expect({ heard, said, played: sound.played, over }).toEqual({ heard: [], said: [], played: 0, over: 1 });
  });

  it("waits for the goodbye, and for all of it", async () => {
    open();
    await wait(1);
    VoiceServer.line.says("भेज कर मुझे बताइए।", 1);
    await wait(3);
    VoiceServer.line.hears("हो गया।");
    line.hangUp("goodbye");
    // The answer takes a moment, and its voice comes later than its words.
    await wait(1.2);
    VoiceServer.line.tell({ type: "server.event.transcription", role: "bot", content: "बहुत बढ़िया! नमस्ते।" });
    await wait(1);
    expect(closed()).toEqual(STILL_OPEN);
    VoiceServer.line.voice(1);
    await wait(1);
    // The real voice once stopped for that long in the middle of what it said.
    await VoiceServer.line.noise(4.4);
    VoiceServer.line.voice(1);
    await wait(1);
    expect(closed()).toEqual(STILL_OPEN);
    await VoiceServer.line.noise(5.5);
    expect(closed()).toEqual(CLOSED);
  });

  it("lets the last word be heard when the agent hangs up itself", async () => {
    open();
    await wait(1);
    VoiceServer.line.says("अपना ख्याल रखिएगा, बाय!", 2);
    await wait(1);
    VoiceServer.line.tell({ type: "server.action.interaction_end" });
    VoiceServer.line.drop();
    await wait(1);
    expect({ over, sound: sound.open }).toEqual({ over: 0, sound: true });
    // A headset plays everything a moment later than the browser thinks.
    await wait(1);
    expect(closed()).toEqual(CLOSED);
  });

  // People answer into KalNahi's last words, and Sarvam may not call that an interruption.
  it("doesn't take the rest of an older sentence for the goodbye", async () => {
    open();
    await wait(1);
    VoiceServer.line.says("भेज कर मुझे बताइए।", 2);
    await wait(1);
    VoiceServer.line.tell({ type: "server.event.transcription", role: "user", content: "हो गया।" });
    VoiceServer.line.voice(0.5);
    line.hangUp("goodbye");
    await wait(3);
    expect(closed()).toEqual(STILL_OPEN);
    VoiceServer.line.says("नमस्ते।", 1);
    await wait(7);
    expect(closed()).toEqual(CLOSED);
  });

  it("doesn't wait long for a goodbye that never comes", async () => {
    open();
    await wait(1);
    VoiceServer.line.hears("हो गया।");
    line.hangUp("goodbye");
    await wait(16);
    expect(closed()).toEqual(CLOSED);
  });

  // 180 seconds and a moment would be a fourth minute.
  it("comes before the third minute is over", async () => {
    open();
    await wait(165);
    expect(closed()).toEqual(STILL_OPEN);
    await wait(12);
    expect(closed()).toEqual(CLOSED);
  });

  it("comes when the connection breaks", async () => {
    open();
    await wait(1);
    VoiceServer.line.drop();
    expect(closed()).toEqual(CLOSED);
  });

  it("comes after the last words when the agent hangs up", async () => {
    open();
    await wait(1);
    VoiceServer.line.says("नमस्ते।", 1);
    VoiceServer.line.tell({ type: "server.action.interaction_end" });
    await wait(1.5);
    expect(closed()).toEqual(STILL_OPEN);
    await wait(0.5);
    expect(closed()).toEqual(CLOSED);
  });

  it("comes when nobody answers", async () => {
    VoiceServer.answers = false;
    open();
    await wait(9);
    expect(over).toBe(0);
    await wait(2);
    expect(closed()).toEqual(CLOSED);
  });

  // It would talk to somebody without knowing what about.
  it("comes at once when the agent in the dashboard doesn't know the briefing", async () => {
    VoiceServer.variables = ["user_name"];
    open();
    await wait(1);
    expect(closed()).toEqual(CLOSED);
  });
});

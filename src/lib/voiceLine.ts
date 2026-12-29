import type { LiveLine } from "@/services/sarvam/types";
import type { LineSound } from "./lineSound";
import { fromBase64, LINE_RATE } from "./pcm";

export interface LineEvents {
  /**
   * What the person said, as Sarvam understood it. An answer with a pause in it comes in pieces, and each one has all of the
   * words so far. `goesOn` says that this is the same answer as before.
   */
  heard(text: string, goesOn: boolean): void;
  /** What the agent said. Its first words aren't among them: they are ours, and we know them. */
  said(text: string): void;
  /** The agent's voice can be heard now, or it's quiet again. */
  talking(now: boolean): void;
  /** Once, when the line is closed, whoever closed it. */
  over(): void;
}

export interface VoiceLine {
  /** Now, or once the agent's goodbye has been heard. */
  hangUp(after?: "goodbye"): void;
}

/** Every started minute is paid, so the line closes a little before the third one is over. */
const LONGEST_MS = 170_000;
const CONNECTS_WITHIN_MS = 10_000;
const GOODBYE_WITHIN_MS = 15_000;
/** A headset plays everything a moment later than we know. */
const HEADSET_MS = 800;
/**
 * Sarvam sends sound all the time. In our recordings, no tenth of a second of the noise between two answers was louder than
 * 0.021, and half of the voice was above 0.15.
 */
const VOICE = 0.022;
/** The voice pauses for up to 0.6 seconds between two sentences, and now and then the next one is late by a second or two. */
const SENTENCE_MS = 600;
const FINISHED_MS = 3000;
/** Whoever has heard this much of the agent's voice is answering that, and not going on with what they said before. */
const ANSWERED_MS = 2000;

interface FromServer {
  type: string;
  audio_base64?: string;
  role?: "user" | "bot";
  content?: string;
  event_id?: string;
  agent_variables?: Record<string, unknown>;
}

const loudness = (sound: Float32Array) => Math.sqrt(sound.reduce((sum, v) => sum + v * v, 0) / sound.length);
const letters = (text: string) => text.replace(/[^\p{L}\p{M}\p{N}]/gu, "").toLowerCase();

/** Joins the line at Sarvam, and passes on sound and words. From here on the sound belongs to the line, which closes it. */
export function openLine({ address, hello }: LiveLine, sound: LineSound, on: LineEvents): VoiceLine {
  const socket = new WebSocket(address);
  let closed = false;
  /** How much has come of the agent's answer to the person's last words. Its text comes before its voice. */
  let answer: "nothing" | "words" | "voice" = "nothing";
  /** When the agent's voice can last be heard. That may be a moment from now. */
  let lastVoice = 0;
  /** The person's last words, and how much of the agent's voice they have heard since. */
  let lastWords = "";
  let voiceMs = 0;
  /** The agent has hung up, and the rest of its goodbye is still to be heard. */
  let ending = false;
  let goodbye: ReturnType<typeof setInterval> | undefined;
  let talks = false;
  let quietAgain: ReturnType<typeof setTimeout> | undefined;

  const send = (message: object) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ origin: "client", timestamp: Date.now() / 1000, ...message }));
  };
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(nobodyThere);
    clearTimeout(timeUp);
    clearInterval(goodbye);
    clearTimeout(quietAgain);
    send({ type: "client.action.interaction_end" });
    socket.close();
    sound.close();
    on.over();
  }
  /** The agent can be heard for this long from now on. */
  function talksFor(ms: number) {
    clearTimeout(quietAgain);
    if (ms > 0) quietAgain = setTimeout(() => talksFor(0), ms);
    if (talks !== ms > 0) on.talking((talks = !talks));
  }
  const nobodyThere = setTimeout(close, CONNECTS_WITHIN_MS);
  const timeUp = setTimeout(close, LONGEST_MS);

  socket.onopen = () => {
    send(hello);
    // At once, because the agent only starts to talk when it hears something.
    sound.listen((piece) => send({ type: "client.media.audio_chunk", audio_base64: piece, format: "audio/wav", sample_rate: LINE_RATE }));
  };
  // Sarvam closes the connection as soon as it has sent everything.
  socket.onclose = () => ending || close();
  socket.onmessage = ({ data }) => {
    if (closed) return;
    const message = JSON.parse(String(data)) as FromServer;
    switch (message.type) {
      case "server.action.interaction_connected":
        clearTimeout(nobodyThere);
        // Sarvam leaves out what the agent doesn't know. Without the briefing it would talk without knowing what about.
        if (message.agent_variables && !message.agent_variables.briefing) {
          console.error("The voice agent has no variable called briefing. See docs/voice-agent.md.");
          close();
        }
        break;
      case "server.media.audio_chunk": {
        if (!message.audio_base64) break;
        const piece = fromBase64(message.audio_base64);
        sound.play(piece);
        if (loudness(piece) < VOICE) break;
        if (answer === "words") answer = "voice";
        voiceMs += (piece.length / LINE_RATE) * 1000;
        lastVoice = Date.now() + sound.left();
        talksFor(sound.left() + SENTENCE_MS);
        break;
      }
      case "server.event.user_interrupt":
        voiceMs -= Math.min(voiceMs, sound.left());
        lastVoice = Math.min(lastVoice, Date.now());
        sound.hush();
        talksFor(0);
        break;
      case "server.event.transcription": {
        const text = message.content?.trim();
        if (!text) break;
        if (message.role === "user") {
          const goesOn = lastWords !== "" && voiceMs < ANSWERED_MS && letters(text).startsWith(lastWords);
          answer = "nothing";
          lastWords = letters(text);
          voiceMs = 0;
          on.heard(text, goesOn);
        } else {
          answer = "words";
          on.said(text);
        }
        break;
      }
      case "server.system.ping":
        send({ type: "client.system.pong", event_id: message.event_id });
        break;
      case "server.action.interaction_end":
        ending = true;
        setTimeout(close, sound.left() + HEADSET_MS);
        break;
    }
  };

  return {
    hangUp(after) {
      if (!after) return close();
      const latest = Date.now() + GOODBYE_WITHIN_MS;
      goodbye ??= setInterval(() => {
        const finished = answer === "voice" && Date.now() - lastVoice > FINISHED_MS;
        if (finished || Date.now() > latest) close();
      }, 100);
    },
  };
}

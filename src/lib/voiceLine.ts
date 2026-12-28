import type { LiveLine } from "@/services/sarvam/types";
import type { LineSound } from "./lineSound";
import { fromBase64, LINE_RATE } from "./pcm";

export interface LineEvents {
  /** What the person said, as Sarvam understood it. */
  heard(text: string): void;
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
/** A silence this long means that the agent has finished. A headset also plays everything a moment later than we know. */
const FINISHED_MS = 800;

interface FromServer {
  type: string;
  audio_base64?: string;
  role?: "user" | "bot";
  content?: string;
  event_id?: string;
  agent_variables?: Record<string, unknown>;
}

/** Joins the line at Sarvam, and passes on sound and words. From here on the sound belongs to the line, which closes it. */
export function openLine({ address, hello }: LiveLine, sound: LineSound, on: LineEvents): VoiceLine {
  const socket = new WebSocket(address);
  let closed = false;
  /** How much has come of the agent's answer to the person's last words. Its text comes before its voice. */
  let answer: "nothing" | "words" | "voice" = "nothing";
  /** When the agent's voice last came, or could be heard. */
  let lastVoice = 0;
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
  /** After every change to what will be heard. */
  function listenAlong() {
    clearTimeout(quietAgain);
    const left = sound.left();
    if (left > 0) quietAgain = setTimeout(listenAlong, left);
    if (talks !== left > 0) on.talking((talks = !talks));
  }
  const nobodyThere = setTimeout(close, CONNECTS_WITHIN_MS);
  const timeUp = setTimeout(close, LONGEST_MS);

  socket.onopen = () => {
    send(hello);
    // At once, because the agent only starts to talk when it hears something.
    sound.listen((piece) => send({ type: "client.media.audio_chunk", audio_base64: piece, format: "audio/wav", sample_rate: LINE_RATE }));
  };
  socket.onclose = close;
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
      case "server.media.audio_chunk":
        if (!message.audio_base64) break;
        lastVoice = Date.now();
        if (answer === "words") answer = "voice";
        sound.play(fromBase64(message.audio_base64));
        listenAlong();
        break;
      case "server.event.user_interrupt":
        sound.hush();
        listenAlong();
        break;
      case "server.event.transcription": {
        const text = message.content?.trim();
        if (!text) break;
        if (message.role === "user") {
          answer = "nothing";
          on.heard(text);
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
        setTimeout(close, sound.left() + FINISHED_MS);
        break;
    }
  };

  return {
    hangUp(after) {
      if (!after) return close();
      const latest = Date.now() + GOODBYE_WITHIN_MS;
      goodbye ??= setInterval(() => {
        if (sound.left() > 0) lastVoice = Date.now();
        const finished = answer === "voice" && Date.now() - lastVoice > FINISHED_MS;
        if (finished || Date.now() > latest) close();
      }, 100);
    },
  };
}

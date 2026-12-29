import { vi } from "vitest";
import type { LineSound } from "@/lib/lineSound";
import { toBase64 } from "@/lib/pcm";

type Message = { type: string } & Record<string, unknown>;

/**
 * Sarvam's side of a live line, in place of the browser's WebSocket. It does what the real one did in our recorded
 * conversations: it answers the hello with the variables that the agent has in the dashboard, and only starts to talk
 * once it hears something. When the agent says a line, its words come first and its voice after them. While it is quiet,
 * a faint noise goes on, and an answer with a pause in it comes in pieces: "नहीं यार।", then "नहीं यार, आज नहीं।"
 */
export class VoiceServer {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  /** All the lines that were opened, the newest last. */
  static lines: VoiceServer[] = [];
  static variables = ["briefing"];
  static answers = true;

  static reset() {
    this.lines = [];
    this.variables = ["briefing"];
    this.answers = true;
  }
  static get line(): VoiceServer {
    const line = this.lines.at(-1);
    if (!line) throw new Error("Nobody opened a line");
    return line;
  }

  readyState = VoiceServer.CONNECTING;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  received: Message[] = [];

  constructor(readonly address: string) {
    VoiceServer.lines.push(this);
    setTimeout(() => {
      if (!VoiceServer.answers || this.readyState === VoiceServer.CLOSED) return;
      this.readyState = VoiceServer.OPEN;
      this.onopen?.();
    }, 100);
  }

  send(text: string) {
    const message = JSON.parse(text) as Message;
    this.received.push(message);
    if (message.type !== "client.action.interaction_start") return;
    const known = Object.entries(message.agent_variables as object).filter(([name]) => VoiceServer.variables.includes(name));
    setTimeout(() => this.tell({ type: "server.action.interaction_connected", agent_variables: Object.fromEntries(known) }), 700);
  }
  close() {
    this.readyState = VoiceServer.CLOSED;
  }

  /** Something from the server. A closed line still delivers what was on its way. */
  tell(message: Message) {
    this.onmessage?.({ data: JSON.stringify({ origin: "server", timestamp: 0, ...message }) });
  }
  /** The person says something. Their words are known about half a second later. */
  hears(content: string) {
    this.tell({ type: "server.event.user_interrupt" });
    this.tell({ type: "server.event.transcription", role: "user", content });
  }
  /** The agent says something that takes this many seconds. */
  says(content: string, seconds = 2) {
    this.tell({ type: "server.event.transcription", role: "bot", content });
    this.voice(seconds);
  }
  /** Sound may come faster than it plays, so here all of it comes at once. */
  voice(seconds: number) {
    for (let i = 0; i < seconds * 10; i++) this.piece(0.1);
  }
  /** The agent is quiet, and time passes. Its background noise comes as fast as it plays. */
  async noise(seconds: number) {
    for (let i = 0; i < seconds * 10; i++) {
      this.piece(0.015);
      await wait(0.1);
    }
  }
  private piece(loudness: number) {
    this.tell({ type: "server.media.audio_chunk", status: "pending", audio_base64: toBase64(new Float32Array(1600).fill(loudness)) });
  }
  /** The connection breaks, or the server closes it. */
  drop() {
    this.readyState = VoiceServer.CLOSED;
    this.onclose?.();
  }
  sent(type: string) {
    return this.received.filter((m) => m.type === type);
  }
}

/** A microphone and a loudspeaker that only keep the time. */
export class QuietSound implements LineSound {
  open = true;
  /** How much was played, in samples. */
  played = 0;
  private until = 0;
  private onPiece: ((piece: string) => void) | null = null;

  play(sound: Float32Array) {
    this.played += sound.length;
    this.until = Math.max(this.until, Date.now()) + sound.length / 16;
  }
  hush() {
    this.until = 0;
  }
  left() {
    return Math.max(0, this.until - Date.now());
  }
  listen(onPiece: (piece: string) => void) {
    this.onPiece = onPiece;
  }
  close() {
    this.open = false;
  }
  /** The microphone hears 30 milliseconds. */
  hears() {
    if (this.open) this.onPiece?.(toBase64(new Float32Array(480)));
  }
}

/** Lets time pass, together with everything that was waiting for it. */
export const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

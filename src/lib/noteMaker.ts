import type { SupportedLanguage } from "@/domain/languages";
import type { Speaker, VoiceNote } from "@/domain/voiceNote";
import { postJson, RequestError, requestSound } from "./api";
import { recordingToWav } from "./clip";

/** What people choose before the note is written. */
export interface Choice {
  /** Their own language. The lines are in it, and so is the meaning of the note. */
  speaks: SupportedLanguage;
  /** The language of the note. */
  language: SupportedLanguage;
  speaker: Speaker;
}

export interface NoteState {
  busy: "writing" | "making" | null;
  /** Together with what it was written from, so that the page can tell when it's out of date. */
  note: (VoiceNote & Choice & { message: string }) | null;
  /** The lines as they were read aloud. Once is enough for every note until they leave. */
  clip: { wav: Blob; language: SupportedLanguage } | null;
  /** The finished note. */
  made: { url: string; file: File } | null;
  problem: string | null;
}

const EMPTY: NoteState = { busy: null, note: null, clip: null, made: null, problem: null };
const NOT_USABLE = "KalNahi couldn't use this recording. Record the lines once more.";
const problem = (err: unknown) => (err instanceof Error ? err.message : "That didn't work. Try again.");
/** So the server answers when the lines weren't there, or when no good copy comes from them. */
const needsNewLines = (err: unknown) => err instanceof RequestError && (err.status === 400 || err.status === 422);

/** Makes one voice note, from the words to the sound (ADR-025). The recording of somebody's voice is kept here and nowhere else. */
export class NoteMaker {
  private state = EMPTY;
  private readonly listeners = new Set<() => void>();
  /** Goes up with everything that starts, so that a late answer to something older counts for nothing. */
  private turn = 0;

  constructor(private readonly taskId: string) {}

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private set(change: Partial<NoteState>) {
    if ("made" in change && this.state.made) URL.revokeObjectURL(this.state.made.url);
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }

  private begin(change: Partial<NoteState>): () => boolean {
    const turn = ++this.turn;
    this.set({ ...change, problem: null });
    return () => turn === this.turn;
  }

  /** Writes the note from what the message box says now. */
  async write(message: string, choice: Choice): Promise<void> {
    const current = this.begin({ busy: "writing", note: null, made: null });
    try {
      const note = await postJson<VoiceNote>(`/api/tasks/${this.taskId}/voice-note`, { message, ...choice });
      if (current()) this.set({ busy: null, note: { ...note, ...choice, message } });
    } catch (err) {
      if (current()) this.set({ busy: null, problem: problem(err) });
    }
  }

  /** Takes the lines that they have just read aloud, and has the note said in their voice. */
  async read(recording: Blob, language: SupportedLanguage): Promise<void> {
    const current = this.begin({ busy: "making", clip: null, made: null });
    const wav = await recordingToWav(recording).catch(() => null);
    if (!current()) return;
    if (!wav) return this.set({ busy: null, problem: NOT_USABLE });
    this.set({ clip: { wav, language } });
    await this.say();
  }

  /** Has the note said in the voice of the lines that are already there. */
  async say(): Promise<void> {
    const { note, clip } = this.state;
    if (!note?.id || !clip) return;
    const current = this.begin({ busy: "making", made: null });
    const form = new FormData();
    form.append("recording", clip.wav);
    form.append("language", clip.language);
    try {
      const sound = await requestSound(`/api/voice-notes/${note.id}`, { method: "POST", body: form });
      if (!current()) return;
      const file = new File([sound], "kalnahi-voice-note.mp3", { type: "audio/mpeg" });
      this.set({ busy: null, made: { url: URL.createObjectURL(file), file } });
    } catch (err) {
      if (current()) this.set({ busy: null, problem: problem(err), ...(needsNewLines(err) && { clip: null }) });
    }
  }

  /** Forgets the lines and what was wrong with them, so that they can be read again. */
  readAgain(): void {
    this.begin({ busy: null, clip: null, made: null });
  }

  /** Forgets everything. */
  close(): void {
    this.begin(EMPTY);
  }
}

import { hideNumbers, type Meaning } from "@/domain/companion";
import type { LiveLine } from "@/services/sarvam/types";
import { postJson } from "./api";
import { playAudioResponse, stopAudio, takeTheFloor, type SpokenLine } from "./audio";
import { openSound as openRealSound, type LineSound } from "./lineSound";
import { playSoundCue } from "./sound";
import { openLine, type VoiceLine } from "./voiceLine";

/** What the server answers when somebody presses "Do it with me". */
export interface CompanionStart {
  /** The live line. Null when the buttons have to answer. */
  line: LiveLine | null;
  /** Why there is no live voice, if the server knows. */
  note: string | null;
  greeting: SpokenLine;
  /** What KalNahi says after a button. Null on a live line, where the agent answers. */
  replies: Record<"opened" | "done" | "later", SpokenLine> | null;
}

export interface CompanionState {
  /** `live` means that they can talk to KalNahi. Without a line, or once it's closed, the buttons answer. */
  line: "opening" | "live" | "buttons";
  /** The last words of KalNahi and of the person, without long numbers. */
  said: string | null;
  heard: string | null;
  /** KalNahi's voice can be heard right now. */
  talking: boolean;
  /** Why nobody is listening, or what went wrong. */
  note: string | null;
  /** The message or the paper is open on the screen. */
  opened: boolean;
  /** They said twice that they would rather wait. It is only put off when they press the button. */
  waits: boolean;
  outcome: "done" | "later" | null;
}

/** What the task page does for KalNahi. */
export interface CompanionPage {
  /** Shows the message or the paper. */
  open(): void;
  /** Crosses the step out, or takes that back. */
  setDone(done: boolean): Promise<void>;
  /** Puts the task off a day. */
  postpone(): Promise<void>;
}

/** The buttons. Each does the same as the words for it. */
export interface Companion {
  open(): void;
  done(): Promise<void>;
  undo(): Promise<void>;
  later(): Promise<void>;
  /** Closes the line and forgets what is still on its way. */
  stop(): void;
}

interface Options {
  taskId: string;
  stepId: string;
  /** The demo has nobody who could listen, so it doesn't ask for the microphone. */
  demo: boolean;
  page: CompanionPage;
  onChange: (state: CompanionState) => void;
  openSound?: () => Promise<LineSound>;
}

const NO_MICROPHONE = "KalNahi can't use your microphone, so answer with the buttons.";
const CLOSED = "The line is closed. The buttons still work.";
const problem = (err: unknown) => (err instanceof Error ? err.message : "That didn't work. Try again.");

/**
 * Keeps somebody company while they do one step. The agent on the line only talks, so everything that happens on the
 * screen happens here: an answer goes to Prism, and only a clear "I've done it" crosses the step out (ADR-024).
 */
export function createCompanion({ taskId, stepId, demo, page, onChange, openSound = openRealSound }: Options): Companion {
  let state: CompanionState = { line: "opening", said: null, heard: null, talking: false, note: null, opened: false, waits: false, outcome: null };
  let line: VoiceLine | null = null;
  let replies: CompanionStart["replies"] = null;
  let stopped = false;
  let answers = 0;
  /** The answers that meant that they would rather wait, by their number. */
  const noes = new Set<number>();
  /** Answers count in the order in which they were given, however long each takes to judge. */
  let judged = Promise.resolve();

  function update(change: Partial<CompanionState>) {
    if (stopped) return;
    state = { ...state, ...change };
    onChange(state);
  }
  const ask = <T>(path: string, body: object) => postJson<T>(`/api/tasks/${taskId}/companion${path}`, { stepId, ...body });
  /** Without a line, KalNahi's words are read by the same voice as everywhere else in the app. */
  function speak(words: SpokenLine) {
    let ended = false;
    update({ said: words.fallbackText });
    void playAudioResponse(words, () => {
      ended = true;
      update({ talking: false });
    }).then((result) => {
      if (result === "playing" && !ended) update({ talking: true });
    });
  }

  async function start() {
    stopAudio();
    onChange(state);
    // First the microphone: a line costs money from its first second, and without one nobody could answer.
    const sound = demo ? null : await openSound().catch(() => null);
    if (stopped) return sound?.close();
    try {
      const begin = await ask<CompanionStart>("", { live: sound !== null });
      if (stopped || !begin.line || !sound) sound?.close();
      if (stopped) return;
      ({ replies } = begin);
      if (begin.line && sound) {
        line = openLine(begin.line, sound, { heard: hear, said: (text) => update({ said: hideNumbers(text) }), talking: (talking) => update({ talking }), over });
        takeTheFloor(() => line?.hangUp());
        update({ line: "live", said: begin.greeting.fallbackText });
      } else {
        update({ line: "buttons", note: begin.note ?? NO_MICROPHONE });
        speak(begin.greeting);
      }
    } catch (err) {
      sound?.close();
      update({ line: "buttons", note: problem(err) });
    }
  }

  function over() {
    line = null;
    update({ line: "buttons", talking: false, ...(state.outcome ? {} : { note: CLOSED }) });
  }

  function hear(words: string, goesOn: boolean) {
    const said = hideNumbers(words);
    const asked = state.said ?? "";
    const answer = goesOn ? answers : ++answers;
    update({ heard: said });
    judged = judged.then(async () => {
      if (stopped || state.outcome) return;
      const { meaning } = await ask<{ meaning: Meaning }>("/heard", { said, asked }).catch(() => ({ meaning: "go_on" as const }));
      if (stopped || state.outcome) return;
      if (meaning === "done") return finish("goodbye");
      if (meaning === "go_on") {
        // "Nahi" can still become "nahi, achha, khol do".
        noes.delete(answer);
        return open();
      }
      // The first time, KalNahi offers something smaller. The second time it says goodbye.
      if (noes.add(answer).size < 2) return;
      update({ waits: true });
      line?.hangUp("goodbye");
    });
  }

  function open() {
    update({ waits: false });
    if (stopped || state.opened) return;
    update({ opened: true });
    page.open();
    if (replies) speak(replies.opened);
  }

  async function finish(after?: "goodbye") {
    update({ outcome: "done", note: null });
    line?.hangUp(after);
    playSoundCue("resolved", false);
    if (replies) speak(replies.done);
    await page.setDone(true).catch((err: unknown) => update({ outcome: null, note: problem(err) }));
  }

  void start();
  return {
    open,
    // The agent can't know about a tap and would go on asking, so the line closes at once.
    done: () => finish(),
    async undo() {
      line?.hangUp();
      const note = await page.setDone(false).then(() => null, problem);
      update(note ? { note } : { outcome: null });
    },
    async later() {
      update({ outcome: "later", note: null });
      line?.hangUp();
      if (replies) speak(replies.later);
      await page.postpone().catch((err: unknown) => update({ outcome: null, note: problem(err) }));
    },
    stop() {
      stopped = true;
      // This hangs up too, because the line counts as the voice that is speaking.
      stopAudio();
    },
  };
}

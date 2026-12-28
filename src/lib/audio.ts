"use client";

import { LANGUAGE_TO_BCP47, type SupportedLanguage } from "@/domain/languages";

/** Something KalNahi says aloud. The words are always there; the voice may still be on its way. */
export interface SpokenLine {
  /** Where the voice streams from. Null when there is no recording, and the browser's own voice reads the text. */
  url: string | null;
  fallbackText: string;
  language: SupportedLanguage;
  pace: number;
}

/**
 * `blocked` means the browser wants a tap first, `stopped` that somebody stopped it before the first sound,
 * and `unavailable` that there is no voice to play.
 */
export type PlayResult = "playing" | "blocked" | "stopped" | "unavailable";

/** After this long without a sound, the browser's own voice reads the line. */
const PATIENCE_MS = 10_000;

let stopCurrent: (() => void) | null = null;
let current: SpokenLine | null = null;
/** The recordings of this visit, so that playing one again costs nothing. */
const recordings = new Map<string, HTMLAudioElement>();

/** Only one voice at a time: starting a new line always stops the one before it. */
export function stopAudio(): void {
  stopCurrent?.();
  stopCurrent = null;
  current = null;
}

/** Stops this line, but nobody who has started to speak after it. */
export function stopLine(line: SpokenLine | null): void {
  if (line && line === current) stopAudio();
}

/** For a voice that isn't played here, such as a live line. It stops whoever is speaking, and `stop` is called when the next one starts. */
export function takeTheFloor(stop: () => void): void {
  stopAudio();
  stopCurrent = stop;
}

async function recordingOf(url: string): Promise<HTMLAudioElement> {
  const known = recordings.get(url);
  if (known) {
    known.currentTime = 0;
    return known;
  }
  // Safari asks for a recording in pieces and wants to know its length first, so there it is fetched whole.
  const whole = "GestureEvent" in window;
  const audio = new Audio(whole ? await fetchWhole(url) : url);
  recordings.set(url, audio);
  return audio;
}

async function fetchWhole(url: string): Promise<string> {
  const res = await fetch(url);
  if (res.status !== 200) throw new Error("No recording");
  return URL.createObjectURL(await res.blob());
}

/** Plays a line, by Sarvam Bulbul if it can and by the browser's own voice if not. `onEnd` fires once, however it ends. */
export async function playAudioResponse(line: SpokenLine, onEnd?: () => void): Promise<PlayResult> {
  if (typeof window === "undefined") return "unavailable";
  stopAudio();
  current = line;

  let ended = false;
  const finish = () => {
    if (ended) return;
    ended = true;
    onEnd?.();
  };

  const { url } = line;
  if (url) {
    let audio: HTMLAudioElement | null = null;
    let patience: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    stopCurrent = () => {
      stopped = true;
      audio?.pause();
      finish();
    };
    try {
      audio = await recordingOf(url);
      if (stopped) return "stopped";
      audio.onended = finish;
      // Until it plays, `play` itself says what went wrong. Chrome reports the error first, and Firefox after that.
      audio.onerror = null;
      const tooLate = new Promise<never>((_, reject) => {
        patience = setTimeout(() => reject(new Error("No sound")), PATIENCE_MS);
      });
      await Promise.race([audio.play(), tooLate]);
      audio.onerror = () => {
        // It broke off in the middle. Next time it is fetched anew, or only the first piece would play again.
        recordings.delete(url);
        finish();
      };
      return "playing";
    } catch (err) {
      if (stopped) return "stopped";
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        finish();
        return "blocked";
      }
      // There is no recording, or it can't be played. The browser's voice reads the line instead.
      recordings.delete(url);
      audio?.pause();
    } finally {
      clearTimeout(patience);
    }
  }
  return speakWithBrowserVoice(line, finish);
}

function speakWithBrowserVoice(line: SpokenLine, finish: () => void): Promise<PlayResult> {
  if (!("speechSynthesis" in window) || !line.fallbackText.trim()) {
    finish();
    return Promise.resolve("unavailable");
  }

  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(line.fallbackText);
    utterance.lang = line.language === "hinglish" ? "en-IN" : LANGUAGE_TO_BCP47[line.language];
    utterance.rate = Math.max(0.7, Math.min(1.3, line.pace));

    // Some browsers have no voices installed and never report back.
    const silence = setTimeout(() => {
      resolve("unavailable");
      finish();
    }, 1500);
    utterance.onstart = () => {
      clearTimeout(silence);
      resolve("playing");
    };
    utterance.onend = () => {
      clearTimeout(silence);
      resolve("playing");
      finish();
    };
    utterance.onerror = (e) => {
      clearTimeout(silence);
      resolve(e.error === "not-allowed" ? "blocked" : e.error === "canceled" || e.error === "interrupted" ? "stopped" : "unavailable");
      finish();
    };

    stopCurrent = () => window.speechSynthesis.cancel();
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  });
}

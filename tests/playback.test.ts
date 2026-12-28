import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playAudioResponse, stopAudio, stopLine, takeTheFloor, type SpokenLine } from "@/lib/audio";

/** Playing a voice that is still on its way. The browser's audio element is replaced; what KalNahi does with it is real. */

type Outcome = "plays" | "needs a tap" | "has nothing, as in Chrome" | "has nothing, as in Firefox" | "never starts";
let outcome: Outcome;
let made: FakeAudio[] = [];
let read: string[] = [];
let voiceIsSlow = false;

class FakeAudio {
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  currentTime = 0;
  playing = false;
  private giveUp: ((reason: Error) => void) | null = null;
  constructor(readonly src: string) {
    made.push(this);
  }
  play() {
    if (outcome === "plays") {
      this.playing = true;
      return Promise.resolve();
    }
    if (outcome === "needs a tap") return Promise.reject(new DOMException("", "NotAllowedError"));
    // Both report an error and refuse to play, but not in the same order.
    if (outcome === "has nothing, as in Chrome") this.onerror?.();
    if (outcome === "has nothing, as in Firefox") setTimeout(() => this.onerror?.());
    if (outcome.startsWith("has nothing")) return Promise.reject(new DOMException("", "NotSupportedError"));
    return new Promise<void>((_, reject) => (this.giveUp = reject));
  }
  pause() {
    this.playing = false;
    this.giveUp?.(new DOMException("", "AbortError"));
  }
}

beforeEach(() => {
  outcome = "plays";
  made = [];
  read = [];
  voiceIsSlow = false;
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("SpeechSynthesisUtterance", class {
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    constructor(readonly text: string) {}
  });
  let speaking: { onerror: (e: { error: string }) => void } | null = null;
  vi.stubGlobal("window", {
    speechSynthesis: {
      cancel: () => {
        speaking?.onerror({ error: "canceled" });
        speaking = null;
      },
      speak: (u: { text: string; onstart: () => void; onerror: (e: { error: string }) => void }) => {
        read.push(u.text);
        speaking = u;
        if (!voiceIsSlow) u.onstart();
      },
    },
  });
});
afterEach(() => {
  stopAudio();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

let count = 0;
const line = (): SpokenLine => ({ url: `/api/voice/vox_${++count}`, fallbackText: "Namaste.", language: "hinglish", pace: 1 });

describe("Playing KalNahi's voice", () => {
  it("starts from its address and says when it is over, once", async () => {
    const voice = line();
    const onEnd = vi.fn();
    expect(await playAudioResponse(voice, onEnd)).toBe("playing");
    expect(made.map((a) => a.src)).toEqual([voice.url]);
    expect(onEnd).not.toHaveBeenCalled();
    made[0]!.onended!();
    stopAudio();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  // "Listen" leaves the page when its step is done. It used to cut off KalNahi's "well done" for that step.
  it("isn't cut off by a line that was played before it", async () => {
    const [before, now] = [line(), line()];
    await playAudioResponse(before);
    await playAudioResponse(now);
    stopLine(before);
    stopLine(null);
    expect(made[1]!.playing).toBe(true);
    stopLine(now);
    expect(made[1]!.playing).toBe(false);
  });

  it("makes room for a live line, and ends it when it speaks again", async () => {
    await playAudioResponse(line());
    const hangUp = vi.fn();
    takeTheFloor(hangUp);
    expect(made[0]!.playing).toBe(false);
    expect(hangUp).not.toHaveBeenCalled();
    await playAudioResponse(line());
    expect(hangUp).toHaveBeenCalledTimes(1);
  });

  it("keeps the recording, so that playing it again costs nothing", async () => {
    const voice = line();
    await playAudioResponse(voice);
    made[0]!.currentTime = 7;
    expect(await playAudioResponse(voice)).toBe("playing");
    expect(made).toHaveLength(1);
    expect(made[0]!.currentTime).toBe(0);
  });

  // Chrome's error used to pass for "somebody stopped it", and then nobody heard the line.
  it.each(["has nothing, as in Chrome", "has nothing, as in Firefox"] as const)("lets the browser read the words when a recording %s", async (how) => {
    outcome = how;
    const onEnd = vi.fn();
    expect(await playAudioResponse(line(), onEnd)).toBe("playing");
    await new Promise((resolve) => setTimeout(resolve));
    expect(read).toEqual(["Namaste."]);
    expect(onEnd).not.toHaveBeenCalled();
  });

  it("waits for a tap when the browser wants one, and then plays the same recording", async () => {
    outcome = "needs a tap";
    const voice = line();
    const onEnd = vi.fn();
    expect(await playAudioResponse(voice, onEnd)).toBe("blocked");
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(read).toEqual([]);
    outcome = "plays";
    expect(await playAudioResponse(voice)).toBe("playing");
    expect(made).toHaveLength(1);
  });

  // It used to say "This browser has no voice for this language".
  it("knows that it was stopped, and not without a voice, when somebody stops it before the first sound", async () => {
    outcome = "never starts";
    const onEnd = vi.fn();
    const result = playAudioResponse(line(), onEnd);
    await Promise.resolve();
    stopAudio();
    expect(await result).toBe("stopped");
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(read).toEqual([]);
  });

  it("knows it for the browser's own voice too", async () => {
    voiceIsSlow = true;
    const result = playAudioResponse({ ...line(), url: null });
    stopAudio();
    expect(await result).toBe("stopped");
  });

  it("doesn't wait forever for a voice that never starts", async () => {
    vi.useFakeTimers();
    outcome = "never starts";
    const result = playAudioResponse(line());
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await result).toBe("playing");
    expect(read).toEqual(["Namaste."]);
  });

  it("stops the wave when the recording breaks off", async () => {
    const onEnd = vi.fn();
    await playAudioResponse(line(), onEnd);
    made[0]!.onerror!();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  // Firefox keeps the piece that it got, and would play only that piece, every time.
  it("fetches it anew after the recording broke off", async () => {
    const voice = line();
    await playAudioResponse(voice);
    made[0]!.onerror!();
    expect(await playAudioResponse(voice)).toBe("playing");
    expect(made).toHaveLength(2);
  });
});

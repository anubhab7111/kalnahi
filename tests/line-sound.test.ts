import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openSound } from "@/lib/lineSound";

/** Stands in for what only a browser has: two sound contexts, the microphone, and the lock that keeps a phone awake. */
class Context {
  static all: Context[] = [];
  state = "running";
  sampleRate = 48_000;
  destination = {};
  audioWorklet = { addModule: async () => undefined };
  constructor() {
    Context.all.push(this);
  }
  resume = vi.fn(async () => undefined);
  async close() {
    this.state = "closed";
  }
  createMediaStreamSource = () => ({ connect: (next: unknown) => next });
}

const track = { stop: vi.fn() };
let page: EventTarget & { visibilityState: string };
let locks: { release: ReturnType<typeof vi.fn> }[];
let getUserMedia: ReturnType<typeof vi.fn>;
/** They look at another app, or come back. The browser lets go of the lock by itself then. */
function look(at: "visible" | "hidden") {
  page.visibilityState = at;
  page.dispatchEvent(new Event("visibilitychange"));
}
const released = () => locks.map((lock) => lock.release.mock.calls.length > 0);

beforeEach(() => {
  Context.all = [];
  locks = [];
  track.stop.mockClear();
  page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  getUserMedia = vi.fn(async () => ({ getTracks: () => [track] }));
  const request = async () => {
    locks.push({ release: vi.fn(async () => undefined) });
    return locks.at(-1);
  };
  vi.stubGlobal("document", page);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia }, wakeLock: { request } });
  vi.stubGlobal("AudioContext", Context);
  vi.stubGlobal("AudioWorkletNode", class { port = {}; connect = (next: unknown) => next; });
});
afterEach(() => void vi.unstubAllGlobals());

describe("The sound of a live line", () => {
  it("lets go of the microphone, the loudspeaker and the phone's screen", async () => {
    const sound = await openSound();
    expect(released()).toEqual([false]);
    sound.close();
    await vi.waitFor(() => expect(released()).toEqual([true]));
    expect(track.stop).toHaveBeenCalledOnce();
    expect(Context.all.map((c) => c.state)).toEqual(["closed", "closed"]);
  });

  it("lets go of everything when it may not use the microphone", async () => {
    getUserMedia.mockRejectedValue(new DOMException("No", "NotAllowedError"));
    await expect(openSound()).rejects.toThrow("No");
    await vi.waitFor(() => expect(released()).toEqual([true]));
    expect(Context.all.map((c) => c.state)).toEqual(["closed"]);
  });

  it("goes on when they come back from WhatsApp", async () => {
    const sound = await openSound();
    const resumed = () => Context.all.map((c) => c.resume.mock.calls.length);
    look("hidden");
    expect([locks.length, resumed()]).toEqual([1, [1, 1]]);
    look("visible");
    expect([locks.length, resumed()]).toEqual([2, [2, 2]]);

    sound.close();
    look("visible");
    expect([locks.length, resumed()]).toEqual([2, [2, 2]]);
    await vi.waitFor(() => expect(released().at(-1)).toBe(true));
  });

  it("works in a browser that can't keep the screen on", async () => {
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    (await openSound()).close();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia }, wakeLock: { request: () => Promise.reject(new Error("battery is low")) } });
    (await openSound()).close();
    expect(track.stop).toHaveBeenCalledTimes(2);
  });
});

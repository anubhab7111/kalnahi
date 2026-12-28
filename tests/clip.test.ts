import { afterEach, describe, expect, it, vi } from "vitest";
import { CLIP_RATE, firstWords, fromWav, recordingToWav, toSamples, toWav } from "@/lib/clip";

/**
 * A voice is copied from a few seconds of it. The browser turns its recording into plain sound, so that the server can
 * measure and cut it, and knows that what Saaras hears is what gets copied. Real sound goes in here, as tones.
 */

const tone = (seconds: number, loud = 0.5) => Float32Array.from({ length: Math.round(CLIP_RATE * seconds) }, (_, i) => loud * Math.sin((2 * Math.PI * 220 * i) / CLIP_RATE));
const joined = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((p) => [...p]));
const seconds = (samples: Int16Array) => samples.length / CLIP_RATE;

afterEach(() => vi.unstubAllGlobals());

describe("A recording as plain sound", () => {
  it("comes back as it was", () => {
    const samples = toSamples(tone(0.2));
    expect(fromWav(toWav(samples))).toEqual(samples);
  });

  it("is a WAV file with one channel, 24,000 samples a second and two bytes for each", () => {
    const file = Buffer.from(toWav(Int16Array.of(1, -1)));
    expect(file.toString("latin1", 0, 4) + file.toString("latin1", 8, 16) + file.toString("latin1", 36, 40)).toBe("RIFFWAVEfmt data");
    expect([file.readUInt32LE(4), file.readUInt32LE(16), file.readUInt32LE(40)]).toEqual([40, 16, 4]);
    expect([20, 22, 32, 34].map((at) => file.readUInt16LE(at))).toEqual([1, 1, 2, 16]);
    expect([24, 28].map((at) => file.readUInt32LE(at))).toEqual([24_000, 48_000]);
    expect([...file.subarray(44)]).toEqual([1, 0, 0xff, 0xff]);
  });

  it("isn't torn apart when somebody shouts", () => {
    expect([...toSamples(Float32Array.of(1.7, -3, 0.5))]).toEqual([32767, -32767, 16384]);
  });

  // Whoever sends something else didn't record it on this page.
  it("is the only thing that the server reads", () => {
    const right = toWav(toSamples(tone(0.1)));
    const changed = (at: number, value: number) => Uint8Array.from(right, (b, i) => (i === at ? value : b));
    expect(fromWav(right)).not.toBeNull();
    const wrong = {
      nothing: new Uint8Array(0),
      "half a header": right.slice(0, 30),
      "an MP3": Uint8Array.from(Buffer.from("ID3\u0004".padEnd(4000, "x"), "latin1")),
      "two channels": changed(22, 2),
      "another rate": changed(24, 1),
      "8 bits a sample": changed(34, 8),
      "a length that isn't true": changed(41, 0xff),
      "a file that was cut": right.slice(0, -2),
      "half a sample": right.slice(0, -1),
    };
    for (const [what, bytes] of Object.entries(wrong)) expect(fromWav(bytes), what).toBeNull();
  });
});

describe("The part that the voice is copied from", () => {
  it("begins with the first word, and not with the silence before it", () => {
    const part = firstWords(toSamples(joined(tone(3, 0.01), tone(5))));
    expect(seconds(part)).toBeGreaterThanOrEqual(5);
    expect(seconds(part)).toBeLessThan(5.2);
  });

  // Sarvam refuses anything over 15 seconds.
  it("is never longer than Sarvam takes", () => {
    expect(seconds(firstWords(toSamples(tone(25))))).toBe(14.5);
    expect(seconds(firstWords(toSamples(joined(tone(2, 0), tone(20)))))).toBe(14.5);
  });

  it("is all of a short recording", () => {
    expect(firstWords(toSamples(tone(4)))).toEqual(toSamples(tone(4)));
    expect(firstWords(new Int16Array(0))).toHaveLength(0);
  });
});

describe("What the browser recorded", () => {
  /** Stands in for the browser's decoder, which knows MP4 from Safari and WebM from the others. */
  const decoderGives = (...channels: Float32Array[]) => {
    const asked: number[][] = [];
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        constructor(...how: number[]) {
          asked.push(how);
        }
        decodeAudioData = async () => ({ numberOfChannels: channels.length, getChannelData: (i: number) => channels[i]! });
      }
    );
    return asked;
  };

  it("is decoded at the right rate, and becomes one channel", async () => {
    const asked = decoderGives(Float32Array.of(0.2, 0.4), Float32Array.of(0.4, 0));
    const wav = await recordingToWav(new Blob(["webm"]));
    expect(asked[0]![2]).toBe(CLIP_RATE);
    expect(wav.type).toBe("audio/wav");
    expect([...fromWav(new Uint8Array(await wav.arrayBuffer()))!]).toEqual([...toSamples(Float32Array.of(0.3, 0.2))]);
  });
});

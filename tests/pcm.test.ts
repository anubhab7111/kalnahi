import { describe, expect, it } from "vitest";
import { fromBase64, LINE_RATE, resampler, toBase64 } from "@/lib/pcm";

/**
 * Sarvam's line wants 16,000 samples a second, and browsers record 44,100 or 48,000. Real sound goes in here, as pure
 * tones, because a tone shows every mistake: a click where two pieces meet, a wrong pitch, or a whistle.
 */

const tone = (hertz: number, rate: number, seconds: number) => Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hertz * i) / rate));
/** Sends the sound through in pieces, as the microphone delivers it. */
function inPieces(sound: Float32Array, from: number, size: number): Float32Array {
  const convert = resampler(from);
  const out: number[] = [];
  for (let i = 0; i < sound.length; i += size) out.push(...convert(sound.slice(i, i + size)));
  return Float32Array.from(out);
}
/** The start isn't compared, because there the sound begins out of nothing. */
const furthest = (a: Float32Array, b: Float32Array) => a.slice(50).reduce((most, v, i) => Math.max(most, Math.abs(v - b[i + 50]!)), 0);
const loudest = (sound: Float32Array) => furthest(sound, new Float32Array(sound.length));

describe("The microphone's sound on its way to the line", () => {
  it.each([48_000, 44_100, 16_000, 8_000])("keeps its pitch and its loudness, coming from %i samples a second", (from) => {
    const sent = inPieces(tone(440, from, 0.5), from, 1323);
    expect(sent.length).toBeGreaterThan(0.48 * LINE_RATE);
    expect(sent.length).toBeLessThanOrEqual(0.5 * LINE_RATE);
    expect(furthest(sent, tone(440, LINE_RATE, 0.5))).toBeLessThan(0.01);
  });

  it("has no click where two pieces meet, whatever their size", () => {
    const voice = tone(300, 44_100, 0.3);
    const whole = inPieces(voice, 44_100, voice.length);
    for (const size of [128, 1000, 1323]) expect(inPieces(voice, 44_100, size), `pieces of ${size}`).toEqual(whole);
  });

  // 16,000 samples a second can't hold a tone over 8,000 Hz. If it isn't taken out first, it comes back as a lower one.
  it.each([9_500, 12_000, 15_000])("loses a tone of %i Hz, and doesn't turn it into a whistle", (hertz) => {
    expect(loudest(inPieces(tone(hertz, 48_000, 0.3), 48_000, 1440))).toBeLessThan(0.01);
  });
});

describe("The sound inside a message", () => {
  it("comes back as it was", () => {
    const voice = tone(440, LINE_RATE, 0.03);
    const back = fromBase64(toBase64(voice));
    expect(back).toHaveLength(480);
    expect(furthest(back, voice)).toBeLessThan(0.0001);
  });

  // Two bytes a sample, the low one first, as in a WAV file.
  it("is written the way Sarvam reads it", () => {
    expect([...Buffer.from(toBase64(Float32Array.of(0, 1, -1, 0.5)), "base64")]).toEqual([0, 0, 0xff, 0x7f, 0x01, 0x80, 0x00, 0x40]);
  });

  it("isn't torn apart when somebody shouts", () => {
    expect([...fromBase64(toBase64(Float32Array.of(1.7, -3)))].map((v) => Math.round(v * 100) / 100)).toEqual([1, -1]);
  });
});

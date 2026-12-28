/** Samples a second on a live line, in both directions. */
export const LINE_RATE = 16_000;

/** Places between two samples for which the filter below is worked out in advance. */
const FINE = 32;

/**
 * Turns a microphone's sound into the line's rate. It takes the sound in pieces and remembers the end of each, so that
 * they join without a click. A tone that is too high for the new rate has to go first, or it comes back as a whistle.
 */
export function resampler(from: number): (piece: Float32Array) => Float32Array {
  const step = from / LINE_RATE;
  const width = Math.max(1, step);
  const reach = Math.ceil(8 * width);
  const filter = Float32Array.from({ length: reach * FINE + 1 }, (_, i) => {
    const far = i / FINE;
    const x = (Math.PI * far) / width;
    return ((x === 0 ? 1 : Math.sin(x) / x) * (0.5 + 0.5 * Math.cos((Math.PI * far) / reach))) / width;
  });

  let held = new Float32Array(reach);
  /** Where the next sample lies in what is held, followed by the new piece. */
  let at = reach;
  return (piece) => {
    const sound = new Float32Array(held.length + piece.length);
    sound.set(held);
    sound.set(piece, held.length);
    const out: number[] = [];
    for (; at + reach < sound.length; at += step) {
      let sum = 0;
      for (let i = Math.ceil(at - reach); i <= at + reach; i++) sum += sound[i]! * filter[Math.round(Math.abs(i - at) * FINE)]!;
      out.push(sum);
    }
    const heard = Math.floor(at) - reach;
    held = sound.slice(heard);
    at -= heard;
    return Float32Array.from(out);
  };
}

/** Two bytes a sample, written as text, because the line's messages are JSON. */
export function toBase64(sound: Float32Array): string {
  const samples = Int16Array.from(sound, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767));
  return btoa(String.fromCharCode(...new Uint8Array(samples.buffer)));
}

export function fromBase64(text: string): Float32Array {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return Float32Array.from(new Int16Array(bytes.buffer, 0, bytes.length >> 1), (v) => v / 32767);
}

/** Samples a second in the recording that a voice is copied from. */
export const CLIP_RATE = 24_000;
/** Sarvam copies a voice from 15 seconds at most, and refuses anything longer. */
const MOST_SECONDS = 14.5;
const HEADER = 44;

export const toSamples = (sound: Float32Array) => Int16Array.from(sound, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767));

function header(samples: number): Uint8Array {
  const size = samples * 2;
  const view = new DataView(new ArrayBuffer(HEADER));
  const word = (at: number, text: string) => [...text].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
  word(0, "RIFF");
  view.setUint32(4, HEADER - 8 + size, true);
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // Plain samples
  view.setUint16(22, 1, true); // One channel
  view.setUint32(24, CLIP_RATE, true);
  view.setUint32(28, CLIP_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, "data");
  view.setUint32(40, size, true);
  return new Uint8Array(view.buffer);
}

/** Plain sound, the one kind that needs no decoder. The server can measure it and cut it. */
export function toWav(samples: Int16Array): Uint8Array<ArrayBuffer> {
  const file = new Uint8Array(HEADER + samples.length * 2);
  file.set(header(samples.length));
  const view = new DataView(file.buffer);
  samples.forEach((sample, i) => view.setInt16(HEADER + i * 2, sample, true));
  return file;
}

/** Reads what `toWav` wrote, down to the last byte of the header, and nothing else. */
export function fromWav(file: Uint8Array): Int16Array | null {
  const samples = (file.length - HEADER) / 2;
  if (header(samples).some((byte, i) => byte !== file[i])) return null;
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  return Int16Array.from({ length: samples }, (_, i) => view.getInt16(HEADER + i * 2, true));
}

/** The first seconds of speech. Most people take a moment before they begin to read. */
export function firstWords(samples: Int16Array): Int16Array {
  const piece = CLIP_RATE / 50;
  const loudness = Array.from({ length: Math.ceil(samples.length / piece) }, (_, i) => {
    const part = samples.subarray(i * piece, (i + 1) * piece);
    return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
  });
  const loudest = loudness.reduce((most, v) => Math.max(most, v), 0);
  const first = loudness.findIndex((v) => v > loudest / 10);
  // A tenth of a second earlier, because words begin softly.
  const from = Math.max(0, first * piece - CLIP_RATE / 10);
  return samples.slice(from, from + MOST_SECONDS * CLIP_RATE);
}

/** What the browser recorded, as plain sound. Safari records MP4 and others WebM, and only the browser can read both. */
export async function recordingToWav(recording: Blob): Promise<Blob> {
  // It decodes to its own rate, so nothing has to be converted after that.
  const decoded = await new OfflineAudioContext(1, 1, CLIP_RATE).decodeAudioData(await recording.arrayBuffer());
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
  const sound = channels[0]!.map((_, i) => channels.reduce((sum, channel) => sum + channel[i]!, 0) / channels.length);
  return new Blob([toWav(toSamples(sound))], { type: "audio/wav" });
}

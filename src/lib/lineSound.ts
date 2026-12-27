import { LINE_RATE, resampler, toBase64 } from "./pcm";

/** The microphone and the loudspeaker of a live line. */
export interface LineSound {
  /** Plays the next piece, right after the one before it. */
  play(sound: Float32Array): void;
  /** Drops what hasn't been heard yet. */
  hush(): void;
  /** How many milliseconds of sound haven't been heard yet. */
  left(): number;
  /** Gives what the microphone hears, 30 milliseconds at a time, ready to be sent. */
  listen(onPiece: (piece: string) => void): void;
  /** Lets go of the microphone too, so that the browser stops showing that it is on, and of the phone's screen. */
  close(): void;
}

/** A piece that comes a little late doesn't leave a hole in the middle of a word. */
const CUSHION_S = 0.08;

/** Has to be called from a tap, or the browser keeps the loudspeaker silent. Throws if it may not use the microphone. */
export async function openSound(): Promise<LineSound> {
  const speaker = new AudioContext({ sampleRate: LINE_RATE });
  let microphone: MediaStream | undefined;
  let ear: AudioContext | undefined;
  let screenOn: Promise<WakeLockSentinel | null> | undefined;
  // A phone goes dark while somebody reads, and they leave for WhatsApp to send the message. Either can silence the line.
  const onScreen = () => {
    if (document.visibilityState !== "visible") return;
    void speaker.resume();
    void ear?.resume();
    screenOn = navigator.wakeLock?.request("screen").catch(() => null);
  };
  const close = () => {
    document.removeEventListener("visibilitychange", onScreen);
    void screenOn?.then((lock) => lock?.release());
    microphone?.getTracks().forEach((track) => track.stop());
    for (const context of [speaker, ear]) if (context && context.state !== "closed") void context.close();
  };

  try {
    onScreen();
    document.addEventListener("visibilitychange", onScreen);
    microphone = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    // In the microphone's own rate, because Firefox can't connect two different ones.
    ear = new AudioContext();
    void ear.resume();
    await ear.audioWorklet.addModule("/microphone.js");
    const recorder = new AudioWorkletNode(ear, "microphone");
    ear.createMediaStreamSource(microphone).connect(recorder).connect(ear.destination);
    const toLineRate = resampler(ear.sampleRate);

    let next = 0;
    const playing = new Set<AudioBufferSourceNode>();
    return {
      play(sound) {
        const buffer = speaker.createBuffer(1, sound.length, LINE_RATE);
        buffer.getChannelData(0).set(sound);
        const source = speaker.createBufferSource();
        source.buffer = buffer;
        source.connect(speaker.destination);
        source.onended = () => playing.delete(source);
        playing.add(source);
        if (next < speaker.currentTime) next = speaker.currentTime + CUSHION_S;
        source.start(next);
        next += buffer.duration;
      },
      hush() {
        playing.forEach((source) => source.stop());
        playing.clear();
        next = 0;
      },
      left: () => Math.max(0, next - speaker.currentTime) * 1000,
      listen(onPiece) {
        recorder.port.onmessage = ({ data }: MessageEvent<Float32Array>) => onPiece(toBase64(toLineRate(data)));
      },
      close,
    };
  } catch (err) {
    close();
    throw err;
  }
}

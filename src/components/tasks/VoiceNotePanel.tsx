"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Download, Loader2, Mic, Play, Share2, Square } from "lucide-react";
import { button } from "@/components/ui/button";
import { LanguageSelect } from "@/components/ui/LanguageSelect";
import { Notice } from "@/components/ui/Notice";
import { Segments } from "@/components/ui/Segments";
import { LANGUAGE_NAMES, langTag, type SupportedLanguage } from "@/domain/languages";
import { PERMISSION, VERBS_SHOW_THE_SPEAKER, wholeNote } from "@/domain/voiceNote";
import { formatClock, useRecorder } from "@/hooks/useRecorder";
import { playAudioResponse, stopAudio } from "@/lib/audio";
import { NoteMaker, type Choice, type NoteState } from "@/lib/noteMaker";

const SPEAKERS = [
  { value: "woman", label: "Woman" },
  { value: "man", label: "Man" },
  { value: "neutral", label: "Neutral" },
] as const;

const BUSY = { writing: "Writing the note…", making: "Making the note in your voice. This takes about ten seconds." };
const NO_MICROPHONE = "KalNahi can't use the microphone. Allow it in your browser, then record again.";

interface VoiceNoteViewProps {
  state: NoteState;
  choice: Choice;
  /** What the message box says now. */
  message: string;
  recorder: { recording: boolean; seconds: number };
  playing: boolean;
  /** The browser can hand the file to another app. */
  shareable: boolean;
  onChoice: (choice: Choice) => void;
  onWrite: () => void;
  /** Starts the recording, or stops it. */
  onRecord: () => void;
  onSay: () => void;
  onReadAgain: () => void;
  /** Plays the note, or stops it. */
  onPlay: () => void;
  onShare: () => void;
  onSaved: () => void;
  onClose: () => void;
}

/** Why the note on the screen isn't the one that they want now. */
function outOfDate(note: NonNullable<NoteState["note"]>, choice: Choice, message: string): string | null {
  if (note.message !== message) return "You changed the message. Write the note again, so that it says the same.";
  const sameSpeaker = note.speaker === choice.speaker || !VERBS_SHOW_THE_SPEAKER.has(choice.language);
  return note.speaks === choice.speaks && note.language === choice.language && sameSpeaker ? null : "That makes it another note. Write it again.";
}

/** What people see of a voice note, from the choice of the language to the finished sound. */
export function VoiceNoteView({ state, choice, message, recorder, playing, shareable, ...on }: VoiceNoteViewProps) {
  const { busy, clip, made, problem } = state;
  const { recording } = recorder;
  const resting = !busy && !recording;
  // Whatever changes while they read or wait counts once that is over.
  const why = state.note && resting ? outOfDate(state.note, choice, message) : null;
  const note = why ? null : state.note;

  const readAgain = (
    <button type="button" onClick={on.onReadAgain} className={button("text")}>
      Read the lines again
    </button>
  );
  const play = (label: string) => (
    <>
      {playing ? <Square className="size-5 fill-current" aria-hidden="true" /> : <Play className="size-5" aria-hidden="true" />}
      {playing ? "Stop" : label}
    </>
  );

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <h3 id="voice-note-title" className="pt-1.5 text-xl">
          Say it in your own voice
        </h3>
        <button type="button" onClick={on.onClose} className={button("text")}>
          Close
        </button>
      </div>

      {!state.note && !busy && <p className="max-w-prose">KalNahi turns your message into a short voice note in the language they speak, and it sounds like you.</p>}

      {/* On phones a grid, so that both languages begin at the same place whatever the size of the text. */}
      <div className="flex flex-wrap gap-x-8 gap-y-3 max-sm:grid max-sm:grid-cols-[auto_1fr] max-sm:items-center max-sm:justify-items-start max-sm:gap-x-3">
        <div className="flex items-center gap-3 max-sm:contents">
          <span aria-hidden="true" className="whitespace-nowrap">
            You speak
          </span>
          <LanguageSelect label="You speak" value={choice.speaks} disabled={!resting} onChange={(speaks) => on.onChoice({ ...choice, speaks })} />
        </div>
        <div className="flex items-center gap-3 max-sm:contents">
          <span aria-hidden="true" className="whitespace-nowrap">
            They speak
          </span>
          <LanguageSelect label="They speak" value={choice.language} disabled={!resting} onChange={(language) => on.onChoice({ ...choice, language })} />
        </div>
      </div>

      {VERBS_SHOW_THE_SPEAKER.has(choice.language) && (
        <div>
          <p>In {LANGUAGE_NAMES[choice.language]}, a woman and a man say some words differently. Say it as</p>
          <Segments
            legend="Who is speaking"
            name="speaker"
            options={SPEAKERS}
            value={choice.speaker ?? "neutral"}
            disabled={!resting}
            onChange={(speaker) => on.onChoice({ ...choice, speaker: speaker === "neutral" ? null : speaker })}
            className="mt-2"
          />
        </div>
      )}

      {resting && !note && (
        <div>
          {why && <p className="mb-3 font-semibold">{why}</p>}
          <button type="button" onClick={on.onWrite} className={button("primary", "lg")}>
            {why ? "Write it again" : "Write the note"}
          </button>
        </div>
      )}

      {note && (
        <div>
          <p className="text-ink-2">This is what they&apos;ll hear:</p>
          <p lang={langTag(note.language)} className="mt-1 max-w-prose text-lg font-semibold">
            {wholeNote(note.words, note.language)}
          </p>
          {note.meaning && (
            <p className="mt-3 max-w-prose text-ink-2">
              In {LANGUAGE_NAMES[note.speaks]}: <span lang={langTag(note.speaks)}>{wholeNote(note.meaning, note.speaks)}</span>
            </p>
          )}
          {note.leftOut.length > 0 && <p className="mt-3 max-w-prose">Not in the note: {note.leftOut.join(", ")}. Send the written message too.</p>}
          {resting && !made && (
            <p className="mt-2 flex flex-wrap items-center gap-x-3 text-ink-2">
              To change it, change the message above.
              <button type="button" onClick={on.onWrite} className={button("text")}>
                Write it again
              </button>
            </p>
          )}
        </div>
      )}

      <div role="status">
        {busy && (
          <p className="flex items-center gap-3 font-semibold">
            <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden="true" />
            {BUSY[busy]}
          </p>
        )}
      </div>
      {problem && !busy && <Notice tone="stop">{problem}</Notice>}

      {note?.id === null && !busy && (
        <div className="space-y-4">
          <p className="max-w-prose">
            This is the demo, so nothing is recorded, and you hear this browser&apos;s voice. With Sarvam, you&apos;d read a few lines aloud here, and the note
            would be in your own voice.
          </p>
          <button type="button" onClick={on.onPlay} className={button("primary", "lg")}>
            {play("Hear the words")}
          </button>
        </div>
      )}

      {note?.id && !busy && made && (
        <div className="space-y-4">
          <p className="max-w-prose">KalNahi has listened to it, and heard these words. Listen to it yourself before you send it.</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={on.onPlay} className={button("quiet", "lg")}>
              {play("Play")}
            </button>
            {shareable && (
              <button type="button" onClick={on.onShare} className={button("primary", "lg")}>
                <Share2 className="size-5" aria-hidden="true" />
                Share it
              </button>
            )}
            <a href={made.url} download={made.file.name} onClick={on.onSaved} className={button(shareable ? "quiet" : "primary", "lg")}>
              <Download className="size-5" aria-hidden="true" />
              Save it
            </a>
          </div>
          {!shareable && <p className="text-ink-2">Save it first. Then add it to your chat as an audio file.</p>}
          {readAgain}
        </div>
      )}

      {note?.id && !busy && !made && clip && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <button type="button" onClick={on.onSay} className={button("primary", "lg")}>
            Say it in my voice
          </button>
          {readAgain}
        </div>
      )}

      {note?.id && !busy && !made && !clip && (
        <div className="rounded-md bg-board px-4 pt-5 sm:px-6">
          <p className="max-w-prose">
            <strong className="font-bold">Read this aloud, from the first word to the last.</strong> It gives your permission, and the sound of your voice. Your
            recording goes to Sarvam to make this note. KalNahi doesn&apos;t save it.
          </p>
          <p lang={langTag(note.speaks)} className="mt-4 max-w-[38ch] text-xl font-bold leading-snug sm:text-2xl">
            {PERMISSION[note.speaks]}
          </p>
          {/* It stays in reach while they read, also where the lines are longer than the phone, or a bar covers its lower edge. */}
          <div className="sticky bottom-[var(--bar,0px)] rounded-md bg-board pb-5 pt-4">
            <button type="button" onClick={on.onRecord} className={button(recording ? "stop" : "primary", "lg")}>
              {recording ? <Square className="size-5 fill-current" aria-hidden="true" /> : <Mic className="size-5" aria-hidden="true" />}
              {recording ? (
                <span>
                  Stop <span className="tnum">{formatClock(recorder.seconds)}</span>
                </span>
              ) : (
                "Record"
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The recording stops by itself then. Reading the lines takes about 13 seconds, and Saaras takes 30 at most. */
const MOST_SECONDS = 25;

interface VoiceNotePanelProps {
  taskId: string;
  /** What the person speaks, as far as KalNahi knows. */
  speaks: SupportedLanguage;
  /** The language of the message. */
  language: SupportedLanguage;
  /** What the message box says now. */
  message: string;
  /** They have shared or saved the note. */
  onSend: () => void;
  onClose: () => void;
}

/** A voice note of the message. It forgets the recording and the note when it's closed. */
export function VoiceNotePanel({ taskId, speaks, language, message, onSend, onClose }: VoiceNotePanelProps) {
  const [maker] = useState(() => new NoteMaker(taskId));
  const state = useSyncExternalStore(maker.subscribe, maker.snapshot, maker.snapshot);
  const [choice, setChoice] = useState<Choice>({ speaks, language, speaker: null });
  const [trouble, setTrouble] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const speaking = useRef(false);
  const panel = useRef<HTMLElement>(null);
  const { busy, note, clip, made } = state;
  const recorder = useRecorder(
    (recorded) => void maker.read(recorded.blob, note?.speaks ?? speaks),
    () => setTrouble(NO_MICROPHONE)
  );
  const { recording, seconds, stop } = recorder;

  useEffect(
    () => () => {
      if (speaking.current) stopAudio();
      maker.close();
    },
    [maker]
  );
  useEffect(() => {
    if (recording && seconds >= MOST_SECONDS) stop();
  }, [recording, seconds, stop]);
  // A pressed button often disappears, and the keyboard's place on the page with it. So the panel takes it over.
  useEffect(() => {
    if (document.activeElement === document.body) panel.current?.focus({ preventScroll: true });
  }, [busy, note, clip, made, recording]);

  function speak(on: boolean) {
    speaking.current = on;
    setPlaying(on);
  }
  /** Everything that people start ends what is playing, and what went wrong before. */
  function start(run: () => void) {
    if (speaking.current) stopAudio();
    setTrouble(null);
    run();
  }

  async function play() {
    if (playing || !note) return stopAudio();
    setTrouble(null);
    speak(true);
    // The browser's own voice only reads in the demo. It must never pass for the person's.
    const line = { url: made?.url ?? null, fallbackText: made ? "" : wholeNote(note.words, note.language), language: note.language, pace: 1 };
    const result = await playAudioResponse(line, () => speak(false));
    if (result === "unavailable") setTrouble(made ? "This browser can't play the note. Save it, and open the file." : "This browser has no voice that could read it.");
  }

  async function share() {
    if (!made) return;
    try {
      await navigator.share({ files: [made.file] });
      onSend();
    } catch (err) {
      const closedAgain = err instanceof DOMException && err.name === "AbortError";
      if (!closedAgain) setTrouble("Sharing didn't work here. Save it instead.");
    }
  }

  return (
    <section ref={panel} tabIndex={-1} aria-labelledby="voice-note-title" className="rise border-l-8 border-t-8 border-ink pl-4 pt-3 break-words sm:pl-6">
      <VoiceNoteView
        state={{ ...state, problem: trouble ?? state.problem }}
        choice={choice}
        message={message}
        recorder={{ recording, seconds }}
        playing={playing}
        shareable={made !== null && navigator.canShare?.({ files: [made.file] }) === true}
        onChoice={setChoice}
        onWrite={() => start(() => void maker.write(message, choice))}
        onRecord={() => {
          if (recording) return stop();
          // Nobody else's voice may get into the recording.
          stopAudio();
          start(() => {
            maker.readAgain();
            void recorder.start();
          });
        }}
        onSay={() => start(() => void maker.say())}
        onReadAgain={() => start(() => maker.readAgain())}
        onPlay={() => void play()}
        onShare={() => start(() => void share())}
        onSaved={onSend}
        onClose={onClose}
      />
    </section>
  );
}

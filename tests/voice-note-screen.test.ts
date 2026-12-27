import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DraftEditor } from "@/components/tasks/DraftEditor";
import { VoiceNoteView } from "@/components/tasks/VoiceNotePanel";
import type { Draft } from "@/components/tasks/types";
import { button } from "@/components/ui/button";
import { recipientFor } from "@/domain/contacts";
import { SUPPORTED_LANGUAGE_CODES, type SupportedLanguage } from "@/domain/languages";
import { OPENING, PERMISSION, VERBS_SHOW_THE_SPEAKER } from "@/domain/voiceNote";
import type { Choice, NoteState } from "@/lib/noteMaker";

/** What people read before they lend KalNahi their voice, and what they can press then. */

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const pressable = (html: string) => [...html.matchAll(/<(a|button)\b([^>]*)>(.*?)<\/\1>/gs)].map((m) => ({ look: m[2]!, label: text(m[3]!) || (m[2]!.match(/aria-label="([^"]*)"/)?.[1] ?? "") }));
const buttons = (html: string) => pressable(html).map((b) => b.label);
/** The one button that stands out, as the thing to do next. */
const mainButtons = (html: string) => pressable(html).filter((b) => ["md", "lg"].some((size) => b.look.includes(button("primary", size as "md")))).map((b) => b.label);

const CHOICE: Choice = { speaks: "hinglish", language: "kn", speaker: null };
const written = (more: Partial<NonNullable<NoteState["note"]>> = {}): NonNullable<NoteState["note"]> => ({
  id: "note_1",
  words: "ನಮಸ್ಕಾರ ಗೌಡರೇ, ₹45,000 ಠೇವಣಿ ಹಿಂತಿರುಗಿಸಿ.",
  meaning: "Namaste Gowda ji, ₹45,000 deposit wapas kar dijiye.",
  leftOut: [],
  message: "The message",
  ...CHOICE,
  ...more,
});
const clip = { wav: new Blob(["wav"]), language: "hinglish" as SupportedLanguage };
const made = { url: "blob:1", file: new File(["mp3"], "kalnahi-voice-note.mp3") };

const panel = (state: Partial<NoteState> = {}, more: { choice?: Partial<Choice>; message?: string; recording?: number; shareable?: boolean } = {}) =>
  renderToStaticMarkup(
    createElement(VoiceNoteView, {
      state: { busy: null, note: null, clip: null, made: null, problem: null, ...state },
      choice: { ...CHOICE, ...more.choice },
      message: more.message ?? "The message",
      recorder: { recording: more.recording !== undefined, seconds: more.recording ?? 0 },
      playing: false,
      shareable: more.shareable ?? false,
      onChoice: () => undefined,
      onWrite: () => undefined,
      onRecord: () => undefined,
      onSay: () => undefined,
      onReadAgain: () => undefined,
      onPlay: () => undefined,
      onShare: () => undefined,
      onSaved: () => undefined,
      onClose: () => undefined,
    })
  );

describe("Before the note is written", () => {
  it("asks who speaks what, and offers one thing to do", () => {
    const html = panel();
    expect(text(html)).toContain("Say it in your own voice");
    expect(text(html)).toMatch(/You speak Hinglish .*They speak ಕನ್ನಡ/);
    expect(mainButtons(html)).toEqual(["Write the note"]);
    expect(html).not.toContain("bg-board");
  });

  it("asks whether a woman or a man speaks, only where the words show it", () => {
    for (const language of SUPPORTED_LANGUAGE_CODES) expect(text(panel({}, { choice: { language } })).includes("A woman"), language).toBe(VERBS_SHOW_THE_SPEAKER.has(language));
    expect(text(panel({}, { choice: { language: "hi" } }))).toContain("In Hindi, a woman and a man say some words differently. Say it as");
  });
});

describe("Once it is written", () => {
  it("shows every word that will be said, the first line about AI too, and what it means", () => {
    const words = text(panel({ note: written() }));
    expect(words).toContain(`${OPENING.kn} ನಮಸ್ಕಾರ ಗೌಡರೇ, ₹45,000 ಠೇವಣಿ ಹಿಂತಿರುಗಿಸಿ.`);
    expect(words).toContain(`In Hinglish: ${OPENING.hinglish} Namaste Gowda ji, ₹45,000 deposit wapas kar dijiye.`);
  });

  it("needs no translation for somebody who speaks the language", () => {
    expect(text(panel({ note: written({ meaning: null, language: "hinglish" }) }, { choice: { language: "hinglish" } }))).not.toContain("In Hinglish:");
  });

  it("says what stays in the message, so that people send that as well", () => {
    expect(text(panel({ note: written({ leftOut: ["INV-AP-88214", "ORD-1"] }) }))).toContain("Not in the note: INV-AP-88214, ORD-1. Send the written message too.");
    expect(text(panel({ note: written() }))).not.toContain("Not in the note");
  });

  it("gives them the lines in their own language, and says where the recording goes", () => {
    const html = panel({ note: written() });
    expect(html).toContain("bg-board");
    expect(text(html)).toContain(PERMISSION.hinglish);
    expect(text(html)).not.toContain(PERMISSION.kn);
    expect(text(html)).toContain("Your recording goes to Sarvam to make this note. KalNahi doesn't save it.");
    expect(mainButtons(html)).toEqual(["Record"]);
  });

  it("counts while they read", () => {
    const html = panel({ note: written() }, { recording: 7 });
    expect(buttons(html)).toContain("Stop 0:07");
    expect(buttons(html)).not.toContain("Write it again");
  });

  // Otherwise the button that stops the recording would be gone.
  it("keeps the lines there until they have stopped, even if the message changes meanwhile", () => {
    const html = panel({ note: written() }, { recording: 7, message: "Another message" });
    expect(text(html)).toContain(PERMISSION.hinglish);
    expect(buttons(html)).toContain("Stop 0:07");
  });

  // What they read aloud says "I know what it says". That has to be true.
  it("can't be said any more when the message has changed since", () => {
    const html = panel({ note: written(), clip }, { message: "Another message" });
    expect(text(html)).toContain("You changed the message. Write the note again, so that it says the same.");
    expect(mainButtons(html)).toEqual(["Write it again"]);
    expect(text(html)).not.toContain(PERMISSION.hinglish);
    expect(buttons(html)).not.toContain("Say it in my voice");
  });
});

describe("While Sarvam makes it", () => {
  it("says what is going on, and offers nothing that would get in the way", () => {
    const html = panel({ note: written(), clip, busy: "making" });
    expect(html).toMatch(/role="status"[^>]*>(?:(?!<\/p>).)*Making the note in your voice/s);
    expect(mainButtons(html)).toEqual([]);
    expect(html).not.toContain("bg-board");
  });
});

describe("When it's there", () => {
  it("can be heard first, and then saved for WhatsApp", () => {
    const html = panel({ note: written(), clip, made });
    expect(text(html)).toContain("KalNahi has listened to it, and heard these words.");
    expect(buttons(html)).toEqual(expect.arrayContaining(["Play", "Save it", "Read the lines again"]));
    expect(buttons(html)).not.toContain("Share it");
    expect(html).toMatch(/<a [^>]*href="blob:1"[^>]*download="kalnahi-voice-note.mp3"/);
    expect(text(html)).toContain("Then add it to your chat as an audio file.");
    expect(html).not.toContain("bg-board");
    // One slip, and the note would be gone.
    expect(buttons(html)).not.toContain("Write it again");
  });

  it("goes straight to a chat where the browser can do that", () => {
    const html = panel({ note: written(), clip, made }, { shareable: true });
    expect(mainButtons(html)).toEqual(["Share it"]);
    expect(buttons(html)).toContain("Save it");
    expect(text(html)).not.toContain("Then add it to your chat");
  });

  it("doesn't ask people to read again for the next one", () => {
    const html = panel({ note: written(), clip });
    expect(mainButtons(html)).toEqual(["Say it in my voice"]);
    expect(buttons(html)).toContain("Read the lines again");
    expect(html).not.toContain("bg-board");
  });
});

describe("When it doesn't work", () => {
  it("says why, and loses nothing", () => {
    const html = panel({ note: written(), clip, problem: "KalNahi can't make a voice note right now." });
    expect(html).toMatch(/role="alert"[^>]*>.*KalNahi can&#x27;t make a voice note right now\./s);
    expect(mainButtons(html)).toEqual(["Say it in my voice"]);
  });
});

// BRAND.md: "In the demo simulation, say what is scripted. Never claim something was read or heard when it wasn't."
describe("In the demo", () => {
  it("records nobody, and says whose voice they hear", () => {
    const html = panel({ note: written({ id: null }) });
    expect(text(html)).toContain("This is the demo, so nothing is recorded, and you hear this browser's voice. With Sarvam, you'd read a few lines aloud here, and the note would be in your own voice.");
    expect(buttons(html)).toContain("Hear the words");
    expect(buttons(html)).not.toContain("Record");
    expect(text(html)).not.toContain("listened");
  });
});

describe("The way in", () => {
  const editor = (vendorName: string | null, { channel = "email", sample = false, voice = true }: { channel?: Draft["channel"]; sample?: boolean; voice?: boolean } = {}) =>
    buttons(
      renderToStaticMarkup(
        createElement(DraftEditor, {
          draft: { id: "drf_1", channel, language: "en", tone: "firm", subject: null, body: "Please return my deposit.", wasUserEdited: 0 } as Draft,
          taskTitle: "Get the deposit",
          busy: false,
          contact: recipientFor({ vendorName, category: "refund_dispute" }),
          sample,
          voiceNote: voice ? { taskId: "tsk_1", speaks: "hinglish" } : undefined,
          onSave: async () => undefined,
          onRewrite: async () => undefined,
          onRate: () => undefined,
        })
      )
    );

  // A landlord, whatever 105B took the message for.
  it.each(["email", "whatsapp", "formal_letter"] as const)("is there for a person, for %s", (channel) => {
    expect(editor("Mr. Gowda", { channel })).toContain("Say it in your voice");
    expect(editor(null, { channel })).toContain("Say it in your voice");
  });

  it("is there for a sample, where nothing reaches a real desk", () => {
    expect(editor("Apollo Multispeciality Hospital", { channel: "whatsapp", sample: true })).toContain("Say it in your voice");
  });

  // They take complaints by email, by phone or on their page. Nobody there listens to a voice note.
  it.each(["Swiggy", "Airtel", "IndiGo"])("isn't there for %s", (company) => {
    expect(editor(company, { channel: "whatsapp" })).not.toContain("Say it in your voice");
  });

  it("isn't there where the page doesn't offer it", () => {
    expect(editor(null, { voice: false })).not.toContain("Say it in your voice");
  });
});

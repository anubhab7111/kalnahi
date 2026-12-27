import { formatInr } from "@/lib/utils";
import { otherSideName } from "./callScripts";
import { recipientFor } from "./contacts";
import { LANGUAGE_NAMES, type SupportedLanguage } from "./languages";
import { isSample } from "./samples";

/** "Do it with me": KalNahi stays on the line while somebody does one step. */

/** What it keeps them company with. Both are things that the app can open on the screen. */
export type CompanionJob = "message" | "paper";

/** A line closes after this long, so that a forgotten one doesn't cost anything more. */
export const LINE_SECONDS = 180;

interface Step {
  stepType: string;
  isCompleted: number;
}

/** A task with all that belongs to it, as the page and the server have it. */
interface OpenTask {
  task: { vendorName: string | null; category: string };
  steps: readonly Step[];
  drafts: readonly unknown[];
  documents: readonly unknown[];
}

/**
 * Whether KalNahi can keep them company with the step that is next. Never with a payment: Sarvam records the line, and
 * people say their PIN aloud while they pay. "Pay the bill" has the same type as "check the bill", but checking comes
 * before writing or calling, and a plan for a bill that only has to be paid has neither (ADR-023).
 */
export function companionJob({ task, steps, drafts, documents }: OpenTask): CompanionJob | null {
  const [next, ...after] = steps.filter((s) => s.isCompleted !== 1);
  if (next?.stepType === "send_draft") {
    // A company that wants a call gets no message, and the call would take the microphone away.
    return drafts.length > 0 && !recipientFor(task)?.phone ? "message" : null;
  }
  if (next?.stepType !== "review_doc" || documents.length === 0) return null;
  return after.some((s) => s.stepType === "send_draft" || s.stepType === "make_call") ? "paper" : null;
}

/** All that the voice learns. Never the note, the reference number or what the message says. */
export interface CompanionFacts {
  job: CompanionJob;
  company: string | null;
  amountInr: number | null;
  paper: "bill" | "notice" | "paper";
  sample: boolean;
}

/** Four digits or more, also when they are said one by one. "2,450" is an amount and stays. */
const LONG_NUMBER = /\p{Nd}(?:(?:[\s.-]|,\s)?\p{Nd}){3,}/gu;

/** What somebody says on the line could be a code. Neither the screen nor our server gets to see it. */
export const hideNumbers = (text: string) => text.replace(LONG_NUMBER, "••••");

export function companionFacts(
  job: CompanionJob,
  task: { vendorName: string | null; amountInr: number | null; originalInputText: string },
  docType = "general"
): CompanionFacts {
  // The name comes from somebody else's paper, so it stays a name: one short line.
  const company = (otherSideName(task.vendorName) ?? "").replace(LONG_NUMBER, "").replace(/\s+/g, " ").trim().slice(0, 60);
  return {
    job,
    company: company || null,
    amountInr: task.amountInr,
    paper: docType === "bill" || docType === "medical" ? "bill" : docType === "notice" ? "notice" : "paper",
    sample: isSample(task),
  };
}

type Written = "hi" | "en" | "hinglish";
/** Written by hand in three languages. For the others `fixedLine` lets Mayura translate the English line. */
const written = (language: SupportedLanguage): Written => (language === "hi" || language === "en" ? language : "hinglish");

const PAPER_HI = { bill: "बिल", notice: "नोटिस", paper: "पेपर" };

/** The first words on the line, always our own. They end with the question whose answer opens the message. */
export function companionGreeting({ job, company, paper, sample }: CompanionFacts, language: SupportedLanguage): string {
  const message = job === "message";
  switch (written(language)) {
    case "hi":
      return [
        "नमस्ते, मैं KalNahi हूँ।",
        sample && "यह सिर्फ़ एक सैंपल है।",
        message ? `${company ? `${company} के लिए आपका` : "आपका"} मैसेज तैयार है।` : `${company ? `${company} का` : "आपका"} ${PAPER_HI[paper]} साथ में देखते हैं।`,
        "क्या मैं उसे खोलूँ?",
      ].filter(Boolean).join(" ");
    case "en":
      return [
        "Hello, this is KalNahi.",
        sample && "This is only a sample.",
        message ? `Your message${company ? ` to ${company}` : ""} is ready.` : `Let's look at ${company ? `the ${paper} from ${company}` : `your ${paper}`} together.`,
        "Shall I open it?",
      ].filter(Boolean).join(" ");
    case "hinglish":
      return [
        "Namaste, main KalNahi hoon.",
        sample && "Yeh sirf ek sample hai.",
        message ? `${company ? `${company} ke liye aapka` : "Aapka"} message taiyaar hai.` : `${company ? `${company} ka` : "Aapka"} ${paper} saath mein dekhte hain.`,
        "Kya main use kholun?",
      ].filter(Boolean).join(" ");
  }
}

/** What KalNahi says after a button, when there is no live voice to answer. */
export function companionReplies({ job, sample }: CompanionFacts, language: SupportedLanguage): Record<"opened" | "done" | "later", string> {
  const kind = job === "paper" ? "paper" : sample ? "sample" : "message";
  switch (written(language)) {
    case "hi":
      return {
        opened: `स्क्रीन पर देखिए। ${{ message: "आराम से पढ़िए और भेज दीजिए।", sample: "आराम से पढ़िए। यह सैंपल है, इसलिए इसे भेजना नहीं है।", paper: "आराम से पढ़िए, कोई जल्दी नहीं है।" }[kind]} फिर नीचे का बटन दबाइए।`,
        done: "बहुत बढ़िया। एक काम कम हो गया।",
        later: "ठीक है। जब आप तैयार हों, यह यहीं मिलेगा।",
      };
    case "en":
      return {
        opened: `It's on your screen. ${{ message: "Read it in peace and send it.", sample: "Read it in peace. It's a sample, so don't send it.", paper: "Read it in peace, there's no hurry." }[kind]} Then tap the button below.`,
        done: "Well done. That's one thing less to carry.",
        later: "All right. It's here whenever you are ready.",
      };
    case "hinglish":
      return {
        opened: `Screen par dekhiye. ${{ message: "Aaram se padhiye aur bhej dijiye.", sample: "Aaram se padhiye. Yeh sample hai, isliye ise bhejna nahi hai.", paper: "Aaram se padhiye, koi jaldi nahi hai." }[kind]} Phir neeche ka button dabaiye.`,
        done: "Bahut badhiya. Ek kaam kam ho gaya.",
        later: "Theek hai. Jab aap taiyaar hon, yeh yahin milega.",
      };
  }
}

const SPEAKS: Partial<Record<SupportedLanguage, string>> = {
  hinglish: "Hinglish, the everyday Hindi of a city with English words in it",
  en: "simple Indian English",
};

/**
 * What the agent at Sarvam is told, as one variable. Its own instructions only say "follow the briefing", so that the
 * words are here, next to their tests. It can't see or do anything, and once said that it had sent a message. So most of
 * this is about what it must not claim.
 */
export function companionBriefing({ job, company, amountInr, sample }: CompanionFacts, language: SupportedLanguage): string {
  const message = job === "message";
  const toSend = message && !sample;
  const flow = [
    `They agree: tell them to look at their screen, read it in peace${toSend ? ", send it" : ""}, and tell you when that is done.`,
    toSend && "They have read it, but not sent it: encourage them to send it now, with the button on the screen.",
    `They have done it${toSend ? ", so it is sent" : ""}: one warm sentence and goodbye.`,
    'They want to do it later, tomorrow or not at all. The first time, don\'t agree yet: offer something tiny instead, only reading it, for one minute. If they say no again, accept it kindly, tell them to tap "Not today" on the screen, and say goodbye.',
  ].filter((line) => line !== false);
  return [
    "You are KalNahi, an AI voice in an app. You keep a person in India company on the line while they do one small step of something they have been putting off.",
    "",
    "WHAT YOU KNOW",
    message
      ? `- The step: send a message${company ? ` to ${company}` : ""}. It is already written, and they can change any word of it on the screen.`
      : `- The step: read what a paper${company ? ` from ${company}` : ""} says. It is on the screen, in plain words.`,
    amountInr !== null && `- It is about ${formatInr(amountInr).replace("₹", "")} rupees. Tell them when they ask how much.`,
    "- You have already greeted them and asked whether to open it. When they agree, the app opens it on their screen.",
    sample &&
      `- This one is only a sample, to try the app with. Nobody is waiting for it${message ? ", so they must not send it" : ""}. They only read it and tell you when they are done. If they ask, say that with their own papers it would be real.`,
    "- That is all you know. For anything else about it, say that it is on their screen.",
    "",
    "WHAT YOU CAN'T DO",
    "You can only talk. You can't see their screen, and you can't open, read out, send, pay, call or cancel anything.",
    `- Never say that you opened, sent or did something.${message ? " If they ask you to send it, say that only they can, with the button on the screen." : ""}`,
    "- Never end the call yourself. The app does that, after your goodbye.",
    "",
    "HOW IT GOES",
    ...flow.map((line, i) => `${i + 1}. ${line}`),
    "",
    "HOW YOU TALK",
    `- Speak ${SPEAKS[language] ?? `simple, everyday ${LANGUAGE_NAMES[language]}`}. One or two short sentences, at most 20 words in all. Ask only one thing at a time.`,
    (language === "hi" || language === "hinglish") && '- Say "aap", never "tum".',
    "- Never ask for an OTP, PIN, password, card or Aadhaar number, and never ask them to read anything out to you. If they start to say such a number, stop them: nobody should hear it, not even you.",
  ]
    .filter((line) => line !== false)
    .join("\n");
}

/** The step, as Prism hears of it. A paper keeps the real title, or "I've read it" would also cross out "Pay ₹864". */
export function stepInWords({ job, company, sample }: CompanionFacts, title: string): string {
  if (job === "paper") return `${title} | What KalNahi keeps them company with: reading what the paper says`;
  return `${sample ? "read the sample message" : "send the message"}${company ? ` to ${company}` : ""}`;
}

/** What the app makes of an answer. To go on means to open the message, if it isn't open yet. */
export type Meaning = "done" | "later" | "go_on";

/** Of 230 answers in ten languages that don't mean "done", one scored above this. The others stayed at 0.42 or below (ADR-024). */
const SURE = 0.7;

/** Without a sure answer nothing is crossed out or put off. The buttons are always there. */
export function meaningOf({ done, later }: { done: number; later: number }): Meaning {
  if (done >= SURE) return "done";
  return later >= SURE ? "later" : "go_on";
}

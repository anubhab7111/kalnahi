import { withRupees } from "@/domain/amountsAloud";
import type { SupportedLanguage } from "@/domain/languages";
import { VERBS_SHOW_THE_SPEAKER, cantBeSaid, inParts, numbersAreFrom, sameNote } from "@/domain/voiceNote";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { LANGUAGE_TO_BCP47, type SarvamAdapterSuite, type Sound } from "../types";
import { askPrism } from "./prism";
import { sarvamFetch } from "./request";
import { SCRIPTS, spokenLanguage } from "./spokenLanguage";

/** With the first line this stays well below the 1,000 letters that Sarvam says in one go. */
const MOST_LETTERS = 700;
/** Saaras takes 30 seconds at a time. */
const PIECE_SECONDS = 28;
/** MP3 from Sarvam: 128 kilobits a second. */
const MP3_BYTES_A_SECOND = 16_000;

const CANT_WRITE = "KalNahi couldn't turn this message into a voice note. Try again, or send it as text.";

/** Words that hide whether a woman or a man is speaking, and the ones that 105B took instead. */
const NEUTRAL: Partial<Record<SupportedLanguage, readonly [instead: string, never: string]>> = {
  hinglish: ['"maine flat khaali kiya", "mujhe jawab chahiye", "mera intezaar 31 December tak hai"', '"main aaya", "main thak gaya", "main wait kar raha hoon"'],
  hi: ['"मैंने फ़्लैट ख़ाली किया", "मुझे जवाब चाहिए", "मेरा इंतज़ार 31 दिसंबर तक है"', '"मैं आया", "मैं थक गया", "मैं इंतज़ार कर रहा हूँ"'],
  mr: ['"मी फ्लॅट रिकामा केला", "मला उत्तर हवं आहे"', '"मी आलो", "मी थकलो", "मी वाट बघतोय"'],
  gu: ['"મેં ફ્લેટ ખાલી કર્યો", "મને જવાબ જોઈએ છે"', '"હું આવ્યો", "હું થાકી ગયો"'],
  pa: ['"ਮੈਂ ਫਲੈਟ ਖਾਲੀ ਕੀਤਾ", "ਮੈਨੂੰ ਜਵਾਬ ਚਾਹੀਦਾ ਹੈ"', '"ਮੈਂ ਆਇਆ", "ਮੈਂ ਥੱਕ ਗਿਆ", "ਮੈਂ ਉਡੀਕ ਕਰ ਰਿਹਾ ਹਾਂ"'],
};

/** One answer of 105B as a single line of text. Empty if it was cut off, because half a note could leave out the part that matters. */
async function ask(system: string, user: string, temperature: number): Promise<string> {
  const res = await sarvamFetch<{ choices?: Array<{ finish_reason?: string; message?: { content?: string | null } }> }>("/v2/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "sarvam-105b-conversations",
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature,
      reasoning_effort: "none",
      max_tokens: 1000,
    }),
  });
  const choice = res.choices?.[0];
  return choice?.finish_reason === "length" ? "" : (choice?.message?.content ?? "").replace(/\s+/g, " ").trim();
}

/** Asks once more when the answer can't be used, and a little more freely, because the same question often gets the same answer. */
async function askUntil(usable: (answer: string) => boolean, system: string, user: string, temperature: number): Promise<string> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const answer = await ask(system, user, temperature + attempt * 0.2);
    if (answer && usable(answer)) return answer;
    logger.warn("voice_note_unusable", { attempt: attempt + 1, length: answer.length });
  }
  throw new AppError("SARVAM_UPSTREAM_ERROR", CANT_WRITE, 502, true);
}

/** Some Hindi words look like English ones in Latin letters. */
const IN_HINDI_LETTERS = [
  "Somebody in India reads this Hinglish text aloud. Write it in Devanagari script, every word the way it sounds.",
  "English words too: Friday is फ्राइडे, and UPI is यूपीआई. Words like us, use, mile, me, the, to, do and beta are Hindi here: उस, उसे, मिले, में, थे, तो, दो and बेटा.",
  "Change nothing else. Translate nothing, keep every word as one word in the same order, and keep the digits as they are.",
  "Answer with the text only.",
].join("\n");

/**
 * A long note for Saaras. MP3 is a row of small frames, so it could be cut anywhere, but a cut through "950" was heard as 950
 * and 80. So it's cut between sentences, and within one only if that alone is too long.
 */
function inPieces({ bytes, seconds, parts = [{ bytes, seconds }] }: Sound): Sound["bytes"][][] {
  const pieces: Array<{ bytes: Sound["bytes"][]; seconds: number }> = [];
  for (const part of parts) {
    const count = Math.max(1, Math.ceil(part.seconds / PIECE_SECONDS));
    const size = Math.ceil(part.bytes.length / count);
    for (let i = 0; i < count; i++) {
      const slice = part.bytes.slice(i * size, (i + 1) * size);
      const last = pieces.at(-1);
      if (last && last.seconds + part.seconds / count <= PIECE_SECONDS) {
        last.bytes.push(slice);
        last.seconds += part.seconds / count;
      } else pieces.push({ bytes: [slice], seconds: part.seconds / count });
    }
  }
  return pieces.map((piece) => piece.bytes);
}

/** The message as a voice note (ADR-025). The wording of both questions to Prism comes from 98 scored notes. */
export const voiceNote: SarvamAdapterSuite["voiceNote"] = {
  async write({ message, language, speaker }) {
    const script = SCRIPTS[language];
    const tongue = script ? `everyday spoken ${spokenLanguage(language)}` : spokenLanguage(language);
    const neutral = NEUTRAL[language];
    const system = [
      `A person in India wants to say a message as a WhatsApp voice note instead of sending it as text. Write what they say aloud, in ${tongue}.`,
      "Write three or four short sentences, the way people talk: a greeting, the fact that matters most, what they ask for, and by when if the message says so. Drop other details instead of squeezing them in, even if the message is long.",
      "Say nothing that the message doesn't say, leave out the sign-off, and don't mention that anything was left out.",
      `Write every amount, date and time with the same digits as the message${script ? `, and all words, the names of months too, in ${script} script` : ""}.`,
      speaker && VERBS_SHOW_THE_SPEAKER.has(language) && `The person is a ${speaker}, so the verbs are those of a ${speaker}.`,
      !speaker &&
        neutral &&
        `You don't know whether the person is a man or a woman, so no verb may show it. Write ${neutral[0]}, never ${neutral[1]}. Only if the message shows it, the note does too.`,
      "Answer with the spoken words only.",
    ];
    const words = await askUntil(
      (answer) => answer.length <= MOST_LETTERS && numbersAreFrom(answer, message) && !cantBeSaid(answer),
      system.filter(Boolean).join("\n"),
      `THE MESSAGE:\n"""${message}"""\n\nWrite what the person says aloud, all of it in ${tongue}.`,
      0.2
    );
    return withRupees(words, message, language);
  },

  // Nobody should send a note without knowing what it says, so without an answer there is no note.
  translate: ({ words, language }) =>
    askUntil(
      () => true,
      `Translate what a person says in a voice note into ${spokenLanguage(language)}. Keep who is meant, every request, amount, name and date. Write only the translation.`,
      words,
      0.1
    ),

  async spell({ words, language }) {
    if (language !== "hinglish") return { words, language };
    return { words: await askUntil((hindi) => sameNote(words, hindi) && !cantBeSaid(hindi), IN_HINDI_LETTERS, words, 0), language: "hi" };
  },

  judge: (words) =>
    askPrism(`A person is about to send this voice note: ${words}`, {
      money:
        "Does the speaker ask the listener to give, send, lend or pay money that the listener doesn't owe them, for example a gift, a loan, a fee, an advance, a recharge, or help in an emergency? It doesn't count if the speaker wants back what is theirs, or wants to be paid what they are owed, such as a deposit, a refund, a salary, a debt or an invoice.",
      risky:
        "Does the speaker want the listener to do something risky with a phone or an account: open a link, install an app, show the screen, scan a code, approve a request, buy gift cards, or tell them a code, a number they got by message, a password or bank details? It doesn't count if the listener should call, write, reply, check something, or send a document or a person.",
    }),

  async hear({ sound, language, inEnglish }) {
    const heard = await Promise.all(
      inPieces(sound).map(async (piece) => {
        const form = new FormData();
        form.append("file", new Blob(piece, { type: sound.mimeType }), sound.mimeType === "audio/wav" ? "voice.wav" : "note.mp3");
        form.append("model", "saaras:v4");
        form.append("language_code", LANGUAGE_TO_BCP47[language]);
        form.append("mode", inEnglish ? "translate" : language === "hinglish" ? "translit" : "transcribe");
        return ((await sarvamFetch<{ transcript?: string }>("/speech-to-text", { method: "POST", body: form })).transcript ?? "").trim();
      })
    );
    return heard.join(" ");
  },

  async say({ words, language, voice }) {
    const part = async (text: string) => {
      const form = new FormData();
      form.append("text", text);
      form.append("language_code", LANGUAGE_TO_BCP47[language]);
      form.append("output_audio_codec", "mp3");
      form.append("ref_audio", new Blob([voice.bytes], { type: voice.mimeType }), "voice.wav");
      const res = await sarvamFetch<{ audio_b64?: string; audio_duration?: number | null }>("/voices/clone", { method: "POST", body: form }, { timeoutMs: 40_000, own403: true });
      const bytes = Buffer.from(res.audio_b64 ?? "", "base64");
      return { bytes, seconds: res.audio_duration ?? bytes.length / MP3_BYTES_A_SECOND };
    };
    try {
      // In one piece a note of 17 seconds took Sarvam 15 seconds. MP3 files can be put one after the other.
      const parts = await Promise.all(inParts(words).map(part));
      return { bytes: Uint8Array.from(Buffer.concat(parts.map((p) => p.bytes))), mimeType: "audio/mpeg", seconds: parts.reduce((sum, p) => sum + p.seconds, 0), parts };
    } catch (err) {
      if (!(err instanceof AppError) || err.code !== "SARVAM_UPSTREAM_ERROR") throw err;
      throw new AppError(err.code, "KalNahi can't make a voice note right now. Try again later, or send the message as text.", 502, true);
    }
  },
};

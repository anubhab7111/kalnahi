import { plainDigits } from "@/domain/copiedNumbers";
import type { SupportedLanguage } from "@/domain/languages";
import type { SarvamAdapterSuite } from "./types";

/** Languages the call scripts are written in. */
const WRITTEN: ReadonlySet<SupportedLanguage> = new Set<SupportedLanguage>(["hi", "en", "hinglish"]);

/**
 * KalNahi's fixed lines, the greeting and the refusals, in the language of the call.
 * Mayura translates them for languages that have no written script. If it can't, or if it
 * drops a detail such as the reference number, KalNahi says the Hinglish line instead of going quiet.
 */
export async function fixedLine(
  translate: SarvamAdapterSuite["translate"],
  language: SupportedLanguage,
  script: (language: SupportedLanguage) => string,
  mustKeep: ReadonlyArray<string | null> = []
): Promise<string> {
  if (WRITTEN.has(language)) return script(language);
  const english = script("en");
  try {
    const translated = await translate.translateText({
      text: english,
      sourceLanguage: "en",
      targetLanguage: language,
      mode: "modern-colloquial",
    });
    const complete = mustKeep.every((detail) => !detail || translated.includes(detail));
    if (translated && translated !== english && complete) return translated;
  } catch {
    // A refusal must never wait on a translation.
  }
  return script(language);
}

/** A fixed line as the person reads it, and as the other side hears it. */
export async function fixedLineForBoth(
  translate: SarvamAdapterSuite["translate"],
  languages: { language: SupportedLanguage; repLanguage: SupportedLanguage },
  script: (language: SupportedLanguage) => string,
  mustKeep: ReadonlyArray<string | null> = []
): Promise<{ shown: string; spoken: string; translatedText: string | null }> {
  const { language, repLanguage } = languages;
  const [shown, heard] = await Promise.all([
    fixedLine(translate, language, script, mustKeep),
    repLanguage === language ? null : fixedLine(translate, repLanguage, script, mustKeep),
  ]);
  const spoken = heard ?? shown;
  return { shown, spoken, translatedText: spoken === shown ? null : spoken };
}

/** The amounts and IDs in a line. Small numbers are left out, because "7 days" may be spoken as "saat din". */
const numbersIn = (text: string) => [...new Set(plainDigits(text).match(/\d{3,}/g))].sort().join(" ");

/**
 * One line of a call in two languages, as the side that listens should hear it.
 * Null when there is no translation, or when it changed an amount or an ID. The original is then used.
 */
export async function relayLine(
  llm: Pick<SarvamAdapterSuite["llm"], "interpretLine">,
  line: { text: string; speaker: "agent" | "rep"; otherSide: string | null; from: SupportedLanguage; to: SupportedLanguage }
): Promise<string | null> {
  const { text, speaker, otherSide, from, to } = line;
  if (from === to) return null;
  try {
    const said = await llm.interpretLine({ text, speaker, otherSide, language: to });
    return said && said !== text && numbersIn(said) === numbersIn(text) ? said : null;
  } catch {
    // The call goes on in the original language.
    return null;
  }
}

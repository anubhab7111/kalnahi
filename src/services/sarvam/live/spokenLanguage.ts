import { LANGUAGE_NAMES, type SupportedLanguage } from "@/domain/languages";

export const SCRIPTS: Partial<Record<SupportedLanguage, string>> = {
  hi: "Devanagari",
  mr: "Devanagari",
  bn: "Bengali",
  ta: "Tamil",
  te: "Telugu",
  gu: "Gujarati",
  kn: "Kannada",
  ml: "Malayalam",
  pa: "Gurmukhi",
  od: "Odia",
};

/** Where 105B sees two languages, the one to speak is named with its script. */
export function spokenLanguage(language: SupportedLanguage): string {
  if (language === "hinglish") return "Hinglish (everyday Hindi and English mixed, in the Latin alphabet)";
  return language === "en" ? "simple English" : `${LANGUAGE_NAMES[language]}, in ${SCRIPTS[language]} script`;
}

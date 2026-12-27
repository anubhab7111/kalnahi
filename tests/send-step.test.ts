import { describe, expect, it } from "vitest";
import { SUPPORTED_LANGUAGE_CODES, type SupportedLanguage } from "@/domain/languages";
import { withStepToSend } from "@/services/sarvam/live/sendStep";

/** The step that KalNahi adds itself is read by people in all twelve languages. */
describe("The step to send a message", () => {
  const SCRIPT: Record<SupportedLanguage, string> = {
    hinglish: "Latin", en: "Latin", hi: "Devanagari", mr: "Devanagari", bn: "Bengali", ta: "Tamil", te: "Telugu", gu: "Gujarati", kn: "Kannada", ml: "Malayalam", pa: "Gurmukhi", od: "Oriya",
  };
  const words = (language: SupportedLanguage) => withStepToSend([], language)[0]!;

  it.each(SUPPORTED_LANGUAGE_CODES)("%s: is written in its own script, and nothing else", (language) => {
    const { title, descriptionPlain, stepType } = words(language);
    expect(stepType).toBe("send_draft");
    for (const text of [title, descriptionPlain]) expect(text.replace(/[\s.,।'’]/g, "")).toMatch(new RegExp(`^[\\p{Script=${SCRIPT[language]}}\\p{M}\\u200c\\u200d]+$`, "u"));
  });

  it("isn't the same text for two languages", () => {
    const all = SUPPORTED_LANGUAGE_CODES.map((language) => words(language).descriptionPlain);
    expect(new Set(all).size).toBe(all.length);
  });
});

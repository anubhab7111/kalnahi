import type { SupportedLanguage } from "@/domain/languages";
import { LANGUAGE_TO_BCP47, type SarvamAdapterSuite } from "../types";
import { sarvamStream } from "./request";

function speakerFor(language: SupportedLanguage): string {
  switch (language) {
    case "hi":
      return "ishita_hi_devotional";
    case "hinglish":
      return "shubh_enhi_ads";
    default:
      return "simran_en_customer";
  }
}

/**
 * Bulbul, heard while it is still speaking. For a greeting of 11 seconds, the first second of sound is there after
 * 0.8 to 1.6 seconds, depending on how busy Sarvam is. The same recording in one piece takes 8 to 18.
 */
export const streamVoice: SarvamAdapterSuite["speech"]["stream"] = ({ text, language, pace, signal }) =>
  sarvamStream("/text-to-speech/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify({
      text: text.slice(0, 2400),
      language_code: LANGUAGE_TO_BCP47[language],
      model: "bulbul:v4-flash",
      speaker: speakerFor(language),
      pace: Math.max(0.5, Math.min(2.0, pace)),
      speech_sample_rate: 22050,
      output_audio_codec: "mp3",
      // Browsers start after about 32 KB, which is two seconds of sound here and four at half the bitrate.
      output_audio_bitrate: "128k",
    }),
  });

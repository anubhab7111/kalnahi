import type { SupportedLanguage } from "@/domain/languages";
import type { DecomposedTaskItem } from "../types";

const WORDS: Record<SupportedLanguage, readonly [title: string, descriptionPlain: string]> = {
  en: ["Send the message", "The message is ready. Read it once, then send it."],
  hinglish: ["Message bhejo", "Message taiyaar hai. Ek baar padh lo, phir bhej do."],
  hi: ["संदेश भेजें", "संदेश तैयार है। एक बार पढ़ लें, फिर भेज दें।"],
  mr: ["संदेश पाठवा", "संदेश तयार आहे. एकदा वाचा आणि मग पाठवा."],
  bn: ["বার্তাটি পাঠান", "বার্তাটি তৈরি আছে। একবার পড়ে নিন, তারপর পাঠিয়ে দিন।"],
  ta: ["செய்தியை அனுப்புங்கள்", "செய்தி தயாராக உள்ளது. ஒருமுறை படித்துவிட்டு அனுப்புங்கள்."],
  te: ["సందేశం పంపండి", "సందేశం సిద్ధంగా ఉంది. ఒకసారి చదివి, తర్వాత పంపండి."],
  gu: ["સંદેશ મોકલો", "સંદેશ તૈયાર છે. એક વાર વાંચો, પછી મોકલો."],
  kn: ["ಸಂದೇಶ ಕಳುಹಿಸಿ", "ಸಂದೇಶ ಸಿದ್ಧವಾಗಿದೆ. ಒಮ್ಮೆ ಓದಿ, ನಂತರ ಕಳುಹಿಸಿ."],
  ml: ["സന്ദേശം അയയ്ക്കുക", "സന്ദേശം തയ്യാറാണ്. ഒരു തവണ വായിച്ചശേഷം അയയ്ക്കുക."],
  pa: ["ਸੁਨੇਹਾ ਭੇਜੋ", "ਸੁਨੇਹਾ ਤਿਆਰ ਹੈ। ਇੱਕ ਵਾਰ ਪੜ੍ਹੋ, ਫਿਰ ਭੇਜ ਦਿਓ।"],
  od: ["ବାର୍ତ୍ତା ପଠାନ୍ତୁ", "ବାର୍ତ୍ତା ପ୍ରସ୍ତୁତ ଅଛି। ଥରେ ପଢ଼ନ୍ତୁ, ପରେ ପଠାନ୍ତୁ।"],
};

/**
 * A plan with a message has a step to send it, or a call. Otherwise nobody could tick it off, and KalNahi would never
 * ask whether they answered. It stands before the steps that wait for the answer.
 */
export function withStepToSend(steps: DecomposedTaskItem["steps"], language: SupportedLanguage): DecomposedTaskItem["steps"] {
  if (steps.some((s) => s.stepType === "send_draft" || s.stepType === "make_call")) return steps;
  const [title, descriptionPlain] = WORDS[language];
  const later = steps.findIndex((s) => s.stepType === "confirm_outcome" || s.stepType === "reminder");
  const at = later < 0 ? steps.length : later;
  return [...steps.slice(0, at), { title, descriptionPlain, stepType: "send_draft" }, ...steps.slice(at)];
}

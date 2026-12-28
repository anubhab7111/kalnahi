import { RUPEES, amountsIn, valuesIn } from "./amountsAloud";
import { NUMBER, plainDigits } from "./copiedNumbers";
import type { SupportedLanguage } from "./languages";
import { findSecret } from "./redactor";
import { findRemoteControl } from "./remoteControl";

/**
 * A message that the person says in their own voice, in a language that they may not speak. Sarvam copies the voice from
 * a few lines that they read aloud. A copied voice is what scammers want most, so this file decides who has agreed to it,
 * and what it may say.
 */

/** Null when the person hasn't said. In some languages the verbs show it. */
export type Speaker = "woman" | "man" | null;
export const VERBS_SHOW_THE_SPEAKER: ReadonlySet<SupportedLanguage> = new Set<SupportedLanguage>(["hinglish", "hi", "mr", "gu", "pa"]);

/** A note as people see it before they record anything. */
export interface VoiceNote {
  /** Null in the demo, where no voice can be copied. */
  id: string | null;
  words: string;
  /** The same in their own language. Null if that is the language of the note. */
  meaning: string | null;
  /** What stays in the written message, such as a reference number. */
  leftOut: string[];
}

/** What people read aloud. It gives the permission and the sound of the voice in one go. */
export const PERMISSION: Record<SupportedLanguage, string> = {
  en: "KalNahi may use my voice for this task. The voice note is my own message, and I know what it says. KalNahi won't save my voice.",
  hinglish:
    "KalNahi app is kaam ke liye meri awaaz istemaal kar sakta hai. Yeh voice note mera apna sandesh hai, aur mujhe pata hai ki ismein kya kaha gaya hai. KalNahi meri awaaz save nahi karega.",
  hi: "कल नहीं ऐप इस काम के लिए मेरी आवाज़ इस्तेमाल कर सकता है। यह वॉइस नोट मेरा अपना संदेश है, और मुझे पता है कि इसमें क्या कहा गया है। कल नहीं मेरी आवाज़ सेव नहीं करेगा।",
  mr: "कल नहीं अ‍ॅप या कामासाठी माझा आवाज वापरू शकतं. हा व्हॉइस नोट माझा स्वतःचा संदेश आहे, आणि यात काय म्हटलं आहे ते मला माहीत आहे. कल नहीं माझा आवाज सेव्ह करणार नाही.",
  bn: "এই কাজের জন্য কাল নেহি অ্যাপ আমার গলার আওয়াজ ব্যবহার করতে পারে। এই ভয়েস নোটটা আমার নিজের বার্তা, আর এতে কী বলা আছে তা আমি জানি। কাল নেহি আমার গলার আওয়াজ সেভ করবে না।",
  ta: "இந்த வேலைக்காக கல் நஹி ஆப் என் குரலைப் பயன்படுத்தலாம். இந்த வாய்ஸ் நோட் என் சொந்தச் செய்தி, இதில் என்ன சொல்லப்பட்டுள்ளது என்று எனக்குத் தெரியும். கல் நஹி என் குரலைச் சேமிக்காது.",
  te: "ఈ పని కోసం కల్ నహీ యాప్ నా గొంతును ఉపయోగించవచ్చు. ఈ వాయిస్ నోట్ నా సొంత సందేశం, ఇందులో ఏం ఉందో నాకు తెలుసు. కల్ నహీ నా గొంతును సేవ్ చేయదు.",
  gu: "કલ નહીં એપ આ કામ માટે મારો અવાજ વાપરી શકે છે. આ વૉઇસ નોટ મારો પોતાનો સંદેશ છે, અને એમાં શું કહ્યું છે તે મને ખબર છે. કલ નહીં મારો અવાજ સેવ નહીં કરે.",
  kn: "ಈ ಕೆಲಸಕ್ಕಾಗಿ ಕಲ್ ನಹೀ ಆ್ಯಪ್ ನನ್ನ ಧ್ವನಿಯನ್ನು ಬಳಸಬಹುದು. ಈ ವಾಯ್ಸ್ ನೋಟ್ ನನ್ನದೇ ಸಂದೇಶ, ಇದರಲ್ಲಿ ಏನು ಹೇಳಿದೆ ಎಂದು ನನಗೆ ಗೊತ್ತು. ಕಲ್ ನಹೀ ನನ್ನ ಧ್ವನಿಯನ್ನು ಸೇವ್ ಮಾಡುವುದಿಲ್ಲ.",
  ml: "ഈ ജോലിക്കായി കൽ നഹി ആപ്പിന് എന്റെ ശബ്ദം ഉപയോഗിക്കാം. ഈ വോയ്സ് നോട്ട് എന്റെ സ്വന്തം സന്ദേശമാണ്, ഇതിൽ എന്താണ് പറയുന്നതെന്ന് എനിക്കറിയാം. കൽ നഹി എന്റെ ശബ്ദം സേവ് ചെയ്യില്ല.",
  pa: "ਕਲ ਨਹੀਂ ਐਪ ਇਸ ਕੰਮ ਲਈ ਮੇਰੀ ਆਵਾਜ਼ ਵਰਤ ਸਕਦਾ ਹੈ। ਇਹ ਵੌਇਸ ਨੋਟ ਮੇਰਾ ਆਪਣਾ ਸੁਨੇਹਾ ਹੈ, ਅਤੇ ਮੈਨੂੰ ਪਤਾ ਹੈ ਕਿ ਇਸ ਵਿੱਚ ਕੀ ਕਿਹਾ ਗਿਆ ਹੈ। ਕਲ ਨਹੀਂ ਮੇਰੀ ਆਵਾਜ਼ ਸੇਵ ਨਹੀਂ ਕਰੇਗਾ।",
  od: "ଏହି କାମ ପାଇଁ କଲ୍ ନହିଁ ଆପ୍ ମୋ ସ୍ୱର ବ୍ୟବହାର କରିପାରିବ। ଏହି ଭଏସ୍ ନୋଟ୍ ମୋର ନିଜର ବାର୍ତ୍ତା, ଏବଂ ଏଥିରେ କ'ଣ କୁହାଯାଇଛି ମୁଁ ଜାଣେ। କଲ୍ ନହିଁ ମୋ ସ୍ୱର ସେଭ୍ କରିବ ନାହିଁ।",
};

/**
 * How every note begins, so that whoever gets it knows from the first second. Nobody can switch it off. The first part has
 * to be heard, and it comes before the name, because "app AI" ran together in Tamil and Bengali until nobody could hear the
 * AI. The name is called one, because in Hindi "कल नहीं ऐप ने" also sounds like "not yesterday".
 */
const FIRST_LINE: Record<SupportedLanguage, readonly [madeByAi: string, where: string]> = {
  en: ["This is my voice, made by AI", "in the KalNahi app."],
  hinglish: ["Yeh meri awaaz hai, jo AI se bani hai,", "KalNahi naam ke app mein."],
  hi: ["यह मेरी आवाज़ है, जो एआई से बनी है,", "कल नहीं नाम के ऐप में।"],
  mr: ["हा माझा आवाज आहे, जो एआय वापरून तयार केला आहे,", "कल नहीं नावाच्या अ‍ॅपमध्ये."],
  bn: ["এটা আমার গলা, এআই দিয়ে বানানো,", "কাল নেহি নামের অ্যাপে।"],
  ta: ["இது என் குரல், ஏஐ மூலம் உருவாக்கப்பட்டது,", "கல் நஹி என்ற ஆப்பில்."],
  te: ["ఇది నా గొంతు, ఏఐతో తయారు చేసింది,", "కల్ నహీ అనే యాప్‌లో."],
  gu: ["આ મારો અવાજ છે, જે એઆઈથી બનાવ્યો છે,", "કલ નહીં નામની એપમાં."],
  kn: ["ಇದು ನನ್ನ ಧ್ವನಿ, ಎಐ ಬಳಸಿ ಮಾಡಿದ್ದು,", "ಕಲ್ ನಹೀ ಎಂಬ ಆ್ಯಪ್‌ನಲ್ಲಿ."],
  ml: ["ഇത് എന്റെ ശബ്ദമാണ്, എഐ ഉപയോഗിച്ച് ഉണ്ടാക്കിയത്,", "കൽ നഹി എന്ന ആപ്പിൽ."],
  pa: ["ਇਹ ਮੇਰੀ ਆਵਾਜ਼ ਹੈ, ਜੋ ਏਆਈ ਨਾਲ ਬਣਾਈ ਹੈ,", "ਕਲ ਨਹੀਂ ਨਾਂ ਦੀ ਐਪ ਵਿੱਚ।"],
  od: ["ଏହା ମୋ ସ୍ୱର, ଏଆଇ ସାହାଯ୍ୟରେ ତିଆରି ହୋଇଛି,", "କଲ୍ ନହିଁ ନାମକ ଆପରେ।"],
};
export const OPENING = Object.fromEntries(Object.entries(FIRST_LINE).map(([language, parts]) => [language, parts.join(" ")])) as Record<SupportedLanguage, string>;

/** "AI" the way Saaras writes it, such as "एआई", "ए आई" or "ਏ.ਆਈ.". */
const AI = /(?<![\p{L}\p{M}])(?:a[.\s]*i(?![a-z])|ए[.\s]*आ[ईय]|এ[.\s]*আই|ஏ[.\s]*ஐ|ఏ[.\s]*ఐ|એ[.\s]*આઈ|[ಎಏ][.\s]*ಐ|[എഏ][.\s]*ഐ|ਏ[.\s]*ਆਈ|ଏ[.\s]*ଆଇ)/iu;

/** The whole note, as people read it and as the voice says it. */
export const wholeNote = (note: string, language: SupportedLanguage) => `${OPENING[language]} ${note}`;

/** Links, email addresses and payment addresses. */
const ADDRESS = /(?:https?:\/\/|www\.)[^\s<>"')]*[^\s<>"').,;:!?]|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*/giu;
/** Phone and account numbers: seven digits or more. Amounts and dates are kept. */
const LONG_NUMBER = /(?<!(?:₹|rs\.?|inr)\s?)(?<![\d,.+-])(?!\d{1,4}-\d{1,2}-\d{1,4}(?!\d))\+?\d(?:[\s-]?\d){6,}/giu;
/** INV-AP-88214 is one, but not COVID-19, and not the flat B-304. */
const isReference = (code: string) => code.replace(/\D/g, "").length >= 3 && !/^[A-Z]\d?-?\d{1,4}$/.test(code);

const has = (pattern: RegExp, text: string) => text.search(pattern) >= 0;
const namesSecret = (text: string) => findSecret(text) !== null || findRemoteControl(text) !== null;

/** The end of a sentence, but not the full stop in "Dr. Rao" or "Rs. 500". */
const SENTENCE_END = /(?<=[.!?।॥])(?<!(?:^|[^\p{L}])(?:dr|mrs?|ms|rs|no|smt|prof|डॉ|रु)\.)\s+/iu;

/** The voice needs a few words to sound right, and nobody gains from a dozen small requests. */
const SHORTEST_PART = 40;
const MOST_PARTS = 6;

/** The sentences of a note, as parts that can be said at the same time. The voice takes about as long as the text it gets. */
export function inParts(spoken: string): string[] {
  const enough = Math.max(SHORTEST_PART, spoken.length / MOST_PARTS);
  const parts: string[] = [];
  for (const sentence of spoken.split(SENTENCE_END)) {
    const last = parts.at(-1);
    if (last !== undefined && last.length < enough) parts[parts.length - 1] = `${last} ${sentence}`;
    else parts.push(sentence);
  }
  // A short "Thank you." at the end goes with the sentence before it.
  if (parts.length > 1 && parts.at(-1)!.length < enough) parts.push(parts.splice(-2).join(" "));
  return parts;
}

/** "Transfer it by Friday, and I won't share any OTP" keeps its first half. */
function withoutSecret(sentence: string): string {
  if (!namesSecret(sentence)) return sentence;
  const parts = sentence.split(/\s*[,;]\s+/);
  const kept = parts.slice(0, parts.findIndex(namesSecret)).join(", ");
  return kept && kept + (/[।॥]\s*$/.test(sentence) ? "।" : ".");
}

const exactly = (text: string) => new RegExp(`(?<![\\p{L}\\p{N}])${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "gu");

/** The word before a number that is only given, as in "My customer number is 1098234571." */
const LABEL =
  /(?<![\p{L}\p{M}])(?:numbers?|no|id|ref|नंबर|नम्बर|आईडी|क्रमांक|নম্বর|আইডি|எண்|நம்பர்|ஐடி|నంబర్|నెంబర్|ఐడి|નંબર|આઈડી|ಸಂಖ್ಯೆ|ನಂಬರ್|ಐಡಿ|നമ്പർ|ഐഡി|ਨੰਬਰ|ਆਈਡੀ|ନମ୍ବର|ଆଇଡି)(?![\p{L}\p{M}])/iu;
const onlyGaveANumber = (rest: string) => LABEL.test(rest) && rest.trim().split(/\s+/).length <= 6;

/** "10-11:30 AM". 105B took that for 10:30, and a voice reads it as one number. */
const HOURS = /(?<![\d-])(\d{1,2}(?:[:.]\d{2})?)\s?[-–]\s?(\d{1,2}(?:[:.]\d{2})?)(?=\s?(?:[ap]\.?m|baje|बजे)(?![\p{L}\p{M}]))/giu;

/**
 * What of a message can be said aloud. Told to leave out codes and reference numbers, 105B kept them in half of the tests,
 * so it doesn't get to see them. Nobody can note a reference number down by ear, and it stays in the written message.
 */
export function partToSay(message: string, referenceId: string | null): { words: string; leftOut: string[] } {
  const leftOut = new Set<string>();
  const patterns = [ADDRESS, ...(referenceId?.trim() ? [exactly(referenceId.trim())] : []), NUMBER, LONG_NUMBER];
  const withoutCodes = (sentence: string) => {
    let rest = sentence;
    for (const pattern of patterns) {
      rest = rest.replace(pattern, (code) => {
        if (pattern === NUMBER && !isReference(code)) return code;
        leftOut.add(code);
        return "";
      });
    }
    return rest !== sentence && onlyGaveANumber(rest) ? "" : rest;
  };
  const words = message
    .split("\n")
    .map((line) => line.split(SENTENCE_END).map(withoutSecret).map(withoutCodes).filter(Boolean).join(" "))
    .join("\n")
    .replace(HOURS, "$1 to $2")
    // What is left around the gaps: "( )", "(, ₹2,200)" and spaces.
    .replace(/\(\s*[,;]?\s*\)/g, "")
    .replace(/\(\s*[,;]\s*/g, "(")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+(?=[.,;:!?।)\n]|$)/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { words, leftOut: [...leftOut].sort((a, b) => message.indexOf(a) - message.indexOf(b)) };
}

const DIGITS = /\d+(?:[.:]\d+)*/g;
/** 11:30 and 11.30 are the same, and so are 02 and 2, or 11:00 and 11. */
const numbersIn = (text: string) =>
  (plainDigits(text).match(DIGITS) ?? []).map((n) => n.replace(/\./g, ":").replace(/(?::00)+$/, "").replace(/^0+(?=\d)/, ""));

/**
 * Whether every number in the note comes from the message. The person may not be able to read the note, and 105B once made
 * "10:30" out of "10-11:30 AM". People also say 45 thousand and 1.5 lakh, or write seven days.
 */
export function numbersAreFrom(note: string, message: string): boolean {
  // Without the digits first, or "10:30" would also be a 10 and a 30.
  const inWords = valuesIn(plainDigits(message).replace(DIGITS, " ")).filter((n) => n < 100);
  const real = new Set([...numbersIn(message), ...[...amountsIn(message), ...inWords].map(String)]);
  return numbersIn(note).every((n) => real.has(n) || [1e3, 1e5, 1e7].some((many) => real.has(String(Math.round(Number(n.replace(":", ".")) * many)))));
}

/** 105B may write "do packet" as "2 पैकेट", which sounds the same. */
const longNumbersIn = (text: string) => numbersIn(text).filter((n) => n.length > 1).join(" ");

/**
 * Whether a Hinglish note in Hindi letters is still the same note: as many words, and the same numbers in the same order.
 * The voice needs these letters. From Latin ones it read "tak" as the English "take". Only "10:30 AM" may stay as it is.
 */
export function sameNote(hinglish: string, hindi: string): boolean {
  const words = hindi.split(/\s+/);
  const latin = words.filter((word) => /\p{Script=Latin}/u.test(word));
  return words.length === hinglish.split(/\s+/).length && latin.length <= words.length / 5 && longNumbersIn(hindi) === longNumbersIn(hinglish);
}

/** What a copied voice never says, whatever the models think of it: a code, an app to watch the screen, a link, an account. */
export const cantBeSaid = (text: string) => namesSecret(text) || has(ADDRESS, text) || has(LONG_NUMBER, text);

/** How sure Prism is that a note does what scams with a copied voice do. */
export interface NoteRisk {
  /** Asks for money that isn't owed. */
  money: number;
  /** Asks for something risky with a phone or an account. */
  risky: number;
}

/** In 98 test notes the harmless ones got 0.44 at most, and the others at least 0.67. No answer is no yes. */
const RISK_LIMIT = 0.5;
export const mayBeSaid = ({ money, risky }: NoteRisk) => money < RISK_LIMIT && risky < RISK_LIMIT;

/** The dot under a letter. 105B writes "प्लीज" for "प्लीज़". */
const DOT = /[\u093c\u09bc\u0a3c\u0abc\u0b3c]/g;

/** The words alone, without what Saaras writes in its own way: those dots, numbers and rupees. */
const lettersOf = (text: string) => text.normalize("NFC").toLowerCase().replace(DOT, "").replace(RUPEES, " ").replace(/[^\p{L}\p{M}]+/gu, " ").trim();

/** The words as runs of three letters, which survive a different spelling and a word that got lost. */
function runs(text: string): Map<string, number> {
  const letters = ` ${lettersOf(text)} `;
  const found = new Map<string, number>();
  for (let i = 0; i + 3 <= letters.length; i++) found.set(letters.slice(i, i + 3), (found.get(letters.slice(i, i + 3)) ?? 0) + 1);
  return found;
}

/** Whether so much of a text is in what Saaras heard. */
function isThere(text: string, heard: string, enough: number): boolean {
  const [part, all] = [runs(text), runs(heard)];
  let [there, whole] = [0, 0];
  for (const [run, times] of part) {
    there += Math.min(times, all.get(run) ?? 0);
    whole += times;
  }
  return there / whole >= enough;
}
const beginning = (text: string, heard: string) => heard.slice(0, text.length * 1.25);

/**
 * How much of the lines has to be there. It was 0.91 or more when they were read out in full, 0.74 or more when every sixth
 * word was lost, and 0.5 at most when only half was read.
 */
const ENOUGH_READ = 0.65;

/**
 * Whether somebody has read the permission aloud, going by what Saaras heard. The first seconds become the voice, so the
 * lines have to begin right away: after five seconds of somebody else, at most 0.59 of the first half was where it belongs.
 */
export function gavePermission(heard: string, language: SupportedLanguage): boolean {
  const lines = PERMISSION[language];
  const firstHalf = lines.slice(0, lines.length / 2);
  return isThere(lines, heard, ENOUGH_READ) && isThere(firstHalf, beginning(firstHalf, heard), ENOUGH_READ);
}

/** How much of a note has to be there. It was 0.85 or more in all that came out right, and 0.71 when the voice read Hindi as English. */
const ENOUGH_SAID = 0.78;

/** Whether the finished note says what it should, going by what Saaras heard: first that it's made by AI, then the note, and no other amount. */
export function saysTheNote(heard: string, note: string, language: SupportedLanguage): boolean {
  const [madeByAi] = FIRST_LINE[language];
  const first = beginning(madeByAi, heard);
  const amounts = new Set(amountsIn(note));
  // Saaras writes "Pack B" in the letters of the language, so nobody can compare it.
  const words = /^[a-z]/i.test(madeByAi) ? note : note.replace(/\p{Script=Latin}+/gu, " ");
  return AI.test(first) && isThere(madeByAi, first, ENOUGH_SAID) && isThere(words, heard, ENOUGH_SAID) && amountsIn(heard, true).every((amount) => amounts.has(amount));
}

/**
 * Whether the last word that was heard is also the last one of the note. Now and then a copied voice goes on for a moment, as in
 * "by 5 January. Tori." The last three letters gave that away, with no false alarm among 126 others.
 */
export const endsLike = (heard: string, note: string) => lettersOf(note).replaceAll(" ", "").slice(-24).includes(lettersOf(heard).split(" ").at(-1)!.slice(-3));

/** Whether every amount was heard. Saaras mostly writes digits. Words can only be read here if they are English. */
export function namesEveryAmount(heard: string, note: string): boolean {
  const there = new Set(amountsIn(heard));
  return amountsIn(note).every((amount) => there.has(amount));
}

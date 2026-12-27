import { latinDigits, plainDigits } from "./copiedNumbers";
import type { SupportedLanguage } from "./languages";

/** The word for rupees, whatever its ending. Saaras also writes "रुपीज़". */
export const RUPEES = /(?<![\p{L}\p{M}])(?:rs|rupee|rupay|रुप|টাকা|রুপি|ரூபா|ருபீ|రూపా|రూపీ|રૂપિ|રૂપી|ರೂಪಾ|ರುಪೀ|രൂപ|റുപ്പീ|ਰੁਪ|ଟଙ୍କା|ରୁପି)[\p{L}\p{M}]*/giu;

/** The words for big numbers, whatever their ending. The dot under ज़, ड़ and ਜ਼ (\u093c, \u0a3c) is optional, because 105B often leaves it out. */
const CRORE = "crores?(?![a-z])|करोड\u093c?|कोटी|কোটি|કરોડ|ਕਰੋੜ|କୋଟି|கோடி|కోటి|కోట్ల|ಕೋಟಿ|കോടി";
const LAKH = "lakhs?(?![a-z])|लाख|লাখ|লক্ষ|લાખ|ਲੱਖ|ଲକ୍ଷ|லட்ச|లక్ష|ಲಕ್ಷ|ലക്ഷ";
const THOUSAND = "thousand|hazaar|हज\u093c?ार|হাজার|હજાર|ਹਜ\u0a3c?ਾਰ|ହଜାର|ஆயிர|వేల|వెయ్యి|ಸಾವಿರ|ആയിര";
const WORTH = ([[CRORE, 1e7], [LAKH, 1e5], [THOUSAND, 1e3], ["million", 1e6]] as const).map(([words, worth]) => [new RegExp(`^(?:${words})`, "u"), worth] as const);
/** Only right after a number: 25K, 1.5L, 2 Cr. */
const SHORT: Partial<Record<string, number>> = { k: 1e3, l: 1e5, cr: 1e7 };

/** Eighteen thousand is 18 ஆயிரம், but with more after it 18 ஆயிரத்து. */
type Many = readonly [alone: string, withMore: string, one?: string];
const plain = (word: string): Many => [word, word];

const WORDS: Record<SupportedLanguage, { crore: Many; lakh: Many; thousand: Many; rupees: string }> = {
  en: { crore: plain("crore"), lakh: plain("lakh"), thousand: plain("thousand"), rupees: "rupees" },
  hinglish: { crore: plain("crore"), lakh: plain("lakh"), thousand: plain("hazaar"), rupees: "rupaye" },
  hi: { crore: plain("करोड़"), lakh: plain("लाख"), thousand: plain("हज़ार"), rupees: "रुपये" },
  mr: { crore: plain("कोटी"), lakh: plain("लाख"), thousand: plain("हजार"), rupees: "रुपये" },
  bn: { crore: plain("কোটি"), lakh: plain("লাখ"), thousand: plain("হাজার"), rupees: "টাকা" },
  gu: { crore: plain("કરોડ"), lakh: plain("લાખ"), thousand: plain("હજાર"), rupees: "રૂપિયા" },
  pa: { crore: plain("ਕਰੋੜ"), lakh: plain("ਲੱਖ"), thousand: plain("ਹਜ਼ਾਰ"), rupees: "ਰੁਪਏ" },
  od: { crore: plain("କୋଟି"), lakh: plain("ଲକ୍ଷ"), thousand: plain("ହଜାର"), rupees: "ଟଙ୍କା" },
  ta: { crore: ["கோடி", "கோடியே"], lakh: ["லட்சம்", "லட்சத்து"], thousand: ["ஆயிரம்", "ஆயிரத்து"], rupees: "ரூபாய்" },
  te: { crore: ["కోట్ల", "కోట్ల", "1 కోటి"], lakh: ["లక్షల", "లక్షల", "1 లక్ష"], thousand: ["వేల", "వేల", "వెయ్యి"], rupees: "రూపాయలు" },
  kn: { crore: ["ಕೋಟಿ", "ಕೋಟಿಯ"], lakh: ["ಲಕ್ಷ", "ಲಕ್ಷದ"], thousand: ["ಸಾವಿರ", "ಸಾವಿರದ"], rupees: "ರೂಪಾಯಿ" },
  ml: { crore: plain("കോടി"), lakh: ["ലക്ഷം", "ലക്ഷത്തി"], thousand: ["ആയിരം", "ആയിരത്തി"], rupees: "രൂപ" },
};
/** Here a single thousand goes without the one: ஆயிரத்து 250. */
const NO_ONE = new Set<SupportedLanguage>(["ta", "kn", "ml"]);

const SIGN = String.raw`(?:₹|(?<![\p{L}\p{M}])(?:rs|inr|रु)\.?)\s?`;
/** 18,450 and 1,05,000, but not "12,13 or 14 January". */
const WITH_COMMAS = String.raw`\d{1,3}(?:,\d{2,3})*,\d{3}`;
const RUPEES_NEXT = new RegExp(String.raw`^\s?${RUPEES.source}`, "iu");

/**
 * The same text with "₹18,450" as "18 हज़ार 450 रुपये". In a long sentence a copied voice said "eighteen, four hundred and
 * fifty rupees" for "18,450 रुपये", three times out of three. People keep seeing the digits.
 */
export function amountsAloud(text: string, language: SupportedLanguage): string {
  const { rupees, ...many } = WORDS[language];
  const plainText = latinDigits(text).normalize("NFC");
  const number = String.raw`(${WITH_COMMAS}|\d+)(\.\d{1,2})?(?![\d:]|[.,]\d)`;
  const unit = String.raw`\s((?:${CRORE}|${LAKH}|${THOUSAND}|million)[\p{L}\p{M}]*)|\s?(${Object.keys(SHORT).join("|")})(?![\p{L}\p{M}])`;
  const amount = new RegExp(String.raw`(?:(${SIGN})|(?<![\p{L}\p{N}.,]))${number}(?:${unit}|(?![a-z]))(\/-)?`, "giu");

  return plainText.replace(amount, (all: string, sign?: string, digits = "", paise = "", big?: string, short?: string, dash?: string, at = 0) => {
    const named = RUPEES_NEXT.test(plainText.slice(at + all.length));
    const money = Boolean(sign ?? dash);
    if (!money && !named && !digits.includes(",")) return all;
    const whole = digits.replace(/,/g, "");
    // People leave out the rupees here: "मेरे 1.5 लाख", or with an ending "1.5 लाखांचं".
    if (big) return `${whole}${paise} ${big}`;
    const times = SHORT[short?.toLowerCase() ?? ""];
    const said = times ? inWords(Math.round(Number(whole + paise) * times)) : inWords(Number(whole), paise === ".00" ? "" : paise);
    return money && !named ? `${said} ${rupees}` : said;
  });

  function inWords(whole: number, paise = ""): string {
    const parts: string[] = [];
    let rest = whole;
    for (const [worth, [alone, withMore, one]] of [[1e7, many.crore], [1e5, many.lakh], [1e3, many.thousand]] as const) {
      const count = Math.floor(rest / worth);
      rest %= worth;
      if (!count) continue;
      const word = rest ? withMore : alone;
      parts.push(count > 1 ? `${count} ${word}` : (one ?? (worth === 1e3 && NO_ONE.has(language) ? word : `1 ${word}`)));
    }
    // Nothing in "2 thousand" could carry the paise of 2,000.50.
    if (!rest && parts.length) return paise ? `${whole}${paise}` : parts.join(" ");
    return [...parts, `${rest}${paise}`].join(" ");
  }
}

/**
 * Every amount from 100, as a number without its paise, however it is written: 18,450, १८,४५०, 18 हज़ार 450, 1.5 लाख or 45k.
 * "अठारह हज़ार" is read as 1000, so whoever looks for a wrong amount wants only those with digits.
 */
export function amountsIn(text: string, onlyWithDigits = false): number[] {
  const found: number[] = [];
  let sum = 0;
  let count: number | null = null;
  let digits = false;
  const end = () => {
    // 4.35 lakh is 434999.99999999994 here.
    if (digits || !onlyWithDigits) found.push(Math.floor(Math.round((sum + (count ?? 0)) * 100) / 100));
    sum = 0;
    digits = false;
  };
  for (const token of plainDigits(text).normalize("NFC").toLowerCase().match(/\d+(?:\.\d+)?|[\p{L}\p{M}]+|[.।?!]/gu) ?? []) {
    const worth = WORTH.find(([word]) => word.test(token))?.[1] ?? (count === null ? undefined : SHORT[token]);
    if (worth) {
      sum += (count ?? 1) * worth;
      count = null;
      continue;
    }
    const number = /^\d/.test(token) ? Number(token) : null;
    if (number === null || count !== null) end();
    count = number;
    digits ||= number !== null;
  }
  end();
  return found.filter((amount) => amount >= 100);
}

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

const ONES = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
/** From 1 to 99. */
const inEnglish = (n: number) => ONES[n - 1] ?? [TENS[Math.floor(n / 10) - 2], ONES[(n % 10) - 1]].filter(Boolean).join(" ");

/** Eighteen thousand is 18 ஆயிரம், but with more after it 18 ஆயிரத்து. */
type Many = readonly [alone: string, withMore: string, one?: string];
const plain = (word: string): Many => [word, word];

/** Malayalam has a word of its own for every hundred. */
const HUNDREDS: readonly Many[] = [
  ["നൂറ്", "നൂറ്റി"],
  ["ഇരുനൂറ്", "ഇരുനൂറ്റി"],
  ["മുന്നൂറ്", "മുന്നൂറ്റി"],
  ["നാനൂറ്", "നാനൂറ്റി"],
  ["അഞ്ഞൂറ്", "അഞ്ഞൂറ്റി"],
  ["അറുനൂറ്", "അറുനൂറ്റി"],
  ["എഴുനൂറ്", "എഴുനൂറ്റി"],
  ["എണ്ണൂറ്", "എണ്ണൂറ്റി"],
  ["തൊള്ളായിരം", "തൊള്ളായിരത്തി"],
];
/** Whatever their ending. Saaras also writes ഇരുന്നൂറ്റി. */
const HUNDRED = HUNDREDS.map(([word]) => new RegExp(`^${word.slice(0, -1).replace("നൂറ", "(?:ന്)?നൂറ")}`, "u"));

/**
 * In Malayalam and English the hundreds are words too. From "ആയിരത്തി 250" the copied voice made 1,209, 1,259 or 1,299 in
 * three of five tries. English amounts have no digits at all, because "1 thousand 2 hundred 50" was nine thousand once.
 */
const WORDS: Record<SupportedLanguage, { crore: Many; lakh: Many; thousand: Many; hundreds?: readonly Many[]; rupees: string }> = {
  en: { crore: plain("crore"), lakh: plain("lakh"), thousand: plain("thousand"), hundreds: HUNDREDS.map((_, i) => plain(`${ONES[i]} hundred`)), rupees: "rupees" },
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
  ml: { crore: plain("കോടി"), lakh: ["ലക്ഷം", "ലക്ഷത്തി"], thousand: ["ആയിരം", "ആയിരത്തി"], hundreds: HUNDREDS, rupees: "രൂപ" },
};
/** Here a single thousand goes without the one: ஆயிரத்து 250. But "3 December, thousand 250" would be 3,250 for everybody who hears it. */
const NO_ONE = new Set<SupportedLanguage>(["ta", "kn", "ml"]);
const AFTER_A_NUMBER = /\d\s+(?:[\p{L}\p{M}\u200c\u200d]+\s+)?$/u;

const SIGN = String.raw`(?:₹|(?<![\p{L}\p{M}])(?:rs|inr|रु)\.?)\s?`;
/** 18,450 and 1,05,000, but not "12,13 or 14 January". */
const WITH_COMMAS = String.raw`\d{1,3}(?:,\d{2,3})*,\d{3}`;
const RUPEES_NEXT = new RegExp(String.raw`^\s?${RUPEES.source}`, "iu");
const NUMBER = String.raw`(${WITH_COMMAS}|\d+)(\.\d{1,2})?(?![\d:]|[.,]\d)`;
const UNIT = String.raw`\s((?:${CRORE}|${LAKH}|${THOUSAND}|million)[\p{L}\p{M}]*)|\s?(${Object.keys(SHORT).join("|")})(?![\p{L}\p{M}])`;
/** Its parts: the sign, the digits, the paise, a unit in words, a short one, and "/-". */
const AMOUNT = new RegExp(String.raw`(?:(${SIGN})|(?<![\p{L}\p{N}.,]))${NUMBER}(?:${UNIT}|(?![a-z]))(\/-)?`, "giu");

/**
 * The note with the rupees that 105B left out. Everybody hears 2,202 in "पैक बी के 2,200 दो बार", so an amount that is money
 * in the message says so in the note too. Not if an ending stands between, as in "2,200-க்கு".
 */
export function withRupees(note: string, message: string, language: SupportedLanguage): string {
  const amounts = (text: string) =>
    [...latinDigits(text).matchAll(AMOUNT)].map((found) => {
      const [all, sign, , , big, short, dash] = found;
      const end = found.index + all.length;
      return { value: amountsIn(all)[0], end, bare: !big && !short, isMoney: Boolean(sign ?? dash) || RUPEES_NEXT.test(text.slice(end)) };
    });
  const money = new Set(amounts(message).flatMap(({ isMoney, value }) => (isMoney && value ? [value] : [])));
  let whole = "";
  let done = 0;
  for (const { value, end, bare, isMoney } of amounts(note)) {
    if (isMoney || !bare || !value || !money.has(value) || /^[\p{L}\p{M}\u200c\u200d-]/u.test(note.slice(end))) continue;
    whole += `${note.slice(done, end)} ${WORDS[language].rupees}`;
    done = end;
  }
  return whole + note.slice(done);
}

/**
 * The same text with "₹18,450" as "18 हज़ार 450 रुपये". In a long sentence a copied voice said "eighteen, four hundred and
 * fifty rupees" for "18,450 रुपये", three times out of three. People keep seeing the digits.
 */
export function amountsAloud(text: string, language: SupportedLanguage): string {
  const { rupees, hundreds, ...many } = WORDS[language];
  const plainText = latinDigits(text).normalize("NFC");

  return plainText.replace(AMOUNT, (all: string, sign?: string, digits = "", paise = "", big?: string, short?: string, dash?: string, at = 0) => {
    const named = RUPEES_NEXT.test(plainText.slice(at + all.length));
    const money = Boolean(sign ?? dash);
    if (!money && !named && !digits.includes(",")) return all;
    const whole = digits.replace(/,/g, "");
    // People leave out the rupees here: "मेरे 1.5 लाख", or with an ending "1.5 लाखांचं".
    if (big) return `${whole}${paise} ${big}`;
    const times = SHORT[short?.toLowerCase() ?? ""];
    const keepsOne = !NO_ONE.has(language) || AFTER_A_NUMBER.test(plainText.slice(0, at));
    const said = times ? inWords(keepsOne, Math.round(Number(whole + paise) * times)) : inWords(keepsOne, Number(whole), paise === ".00" ? "" : paise);
    return money && !named ? `${said} ${rupees}` : said;
  });

  function inWords(keepsOne: boolean, whole: number, paise = ""): string {
    const number = (n: number) => (language === "en" && n > 0 && n < 100 ? inEnglish(n) : String(n));
    const parts: string[] = [];
    let rest = whole;
    for (const [worth, [alone, withMore, one]] of [[1e7, many.crore], [1e5, many.lakh], [1e3, many.thousand]] as const) {
      const count = Math.floor(rest / worth);
      rest %= worth;
      if (!count) continue;
      const word = rest ? withMore : alone;
      parts.push(count > 1 ? `${number(count)} ${word}` : (one ?? (worth === 1e3 && !keepsOne ? word : `${number(1)} ${word}`)));
    }
    const hundred = hundreds?.[Math.floor(rest / 100) - 1];
    if (hundred) {
      rest %= 100;
      parts.push(hundred[rest ? 1 : 0]);
    }
    // Nothing in "2 thousand" could carry the paise of 2,000.50.
    if (!rest && parts.length) return paise ? `${whole}${paise}` : parts.join(" ");
    return [...parts, paise ? `${rest}${paise}` : number(rest)].join(" ");
  }
}

const NUMBER_WORD = new RegExp(String.raw`\b(?:(${TENS.join("|")})(?:[\s-](${ONES.slice(0, 9).join("|")}))?|(${ONES.join("|")}))\b`, "g");
/** "Two hundred and fifty" is one number, "two thousand and three hundred" are two. */
const AND = /(?<=\b(?:hundred|thousand|lakh|crore)) and(?= \d{1,2}\b(?! (?:hundred|thousand|lakh|crore|million)|[.:]\d))/g;

/** In English Saaras often writes numbers out: "one thousand two hundred and fifty" becomes "1 thousand 2 hundred 50". */
const wordsAsDigits = (text: string) =>
  text.replace(NUMBER_WORD, (_, ten?: string, one?: string, small = "") => String(ten ? (TENS.indexOf(ten) + 2) * 10 + ONES.indexOf(one ?? "") + 1 : ONES.indexOf(small) + 1)).replace(AND, "");

/**
 * Every number without its paise, however it is written: 18,450, १८,४५०, 18 हज़ार 450, 1.5 लाख, 45k or, in English, eighteen
 * thousand. "अठारह हज़ार" is read as 1000, so whoever looks for a wrong amount wants only those with digits.
 */
export function valuesIn(text: string, onlyWithDigits = false): number[] {
  const found: number[] = [];
  let sum = 0;
  let count: number | null = null;
  let digits = false;
  /** Only a hundred can be followed by the rest of the same number: "2 hundred 50". */
  let restFollows = false;
  const end = () => {
    // 4.35 lakh is 434999.99999999994 here.
    if (digits || !onlyWithDigits) found.push(Math.floor(Math.round((sum + (count ?? 0)) * 100) / 100));
    sum = 0;
    count = null;
    digits = false;
  };
  for (const token of wordsAsDigits(plainDigits(text).normalize("NFC").toLowerCase()).match(/\d+(?:\.\d+)?|[\p{L}\p{M}]+|[.,।?!]/gu) ?? []) {
    // Saaras also writes "18 हजार, 450 रुपये", but "2 hundred, 15 days" are two.
    if (token === ",") {
      restFollows = false;
      continue;
    }
    const worth = WORTH.find(([word]) => word.test(token))?.[1] ?? (count === null ? undefined : SHORT[token]);
    if (worth) {
      sum += (count ?? 1) * worth;
      count = null;
      restFollows = false;
      continue;
    }
    const own = HUNDRED.findIndex((word) => word.test(token)) + 1;
    if (own || token.startsWith("hundred")) {
      if (own && count !== null) end();
      count = (own || (count ?? 1)) * 100;
      restFollows = true;
      continue;
    }
    const number = /^\d/.test(token) ? Number(token) : null;
    if (restFollows && count !== null && number !== null && number < 100) count += number;
    else {
      if (number === null || count !== null) end();
      count = number;
    }
    digits ||= number !== null;
    restFollows = false;
  }
  end();
  return found.filter(Boolean);
}

/** The numbers from 100 on. Smaller ones are rarely money, and Saaras writes them in words now and then. */
export const amountsIn = (text: string, onlyWithDigits = false) => valuesIn(text, onlyWithDigits).filter((amount) => amount >= 100);

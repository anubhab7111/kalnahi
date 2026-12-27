/**
 * Apps and features that hand over the whole phone. Nobody needs them to pay a refund, so naming one stops the call
 * whatever Prism scores it. Scammers use them because no OTP is ever mentioned: they read it off the screen.
 * "Screenshot" is something else, so what follows "screen" matters.
 */
const LETTER = String.raw`\p{L}\p{M}\p{N}`;
const latin = (body: string) => `(?<![${LETTER}])(?:${body})(?![\\p{Script=Latin}\\p{N}])`;
/**
 * "Share the screen shot" and "share the screen damage photo" want a picture. It is the screen itself if nothing
 * follows, or one of these words. After any other word Prism decides, and then KalNahi asks instead of stopping.
 */
const NO_PICTURE = `(?!-\\p{L})(?!\\s+(?!(?:${[
  "with|so|and|or|now|then|once|first|again|right|here|please|sir|madam|for|to|on|in|from|via|using|through|by|if|while|when",
  "option|button|aur|taaki|abhi|jaldi|kar\\p{L}*|kij\\p{L}*|dij\\p{L}*|do|de",
].join("|")})(?![\\p{L}\\p{N}]))\\p{Script=Latin})`;
/** "Screen", a word or an ending in between, then "share". */
const shares = (screen: string, share: string, between = "") => `${screen}${between}\\s*(?:${share})`;

const REMOTE_CONTROL = new RegExp(
  [
    latin("anydesk|team\\s?viewer|quicksupport|rustdesk|airdroid|airmirror|ultraviewer|ammyy(?:\\s?admin)?"),
    // In two words it is an app only right next to a word for using it: "ask at any desk" is a counter.
    latin("(?:install|download|open)\\s+any\\s+desk"),
    latin("any\\s+desk\\s+(?:app|install|download|(?:open|start)\\s+k[air]\\p{L}*|chalu|khol\\p{L}*)"),
    latin("screen\\s?(?:ko\\s+|ka\\s+)?(?:share|sharing)"),
    latin(`shar(?:e|ing)\\s+(?:(?:your|the|my|apni|apna|mobile|phone)\\s+){0,3}screen${NO_PICTURE}`),
    latin("remote\\s+access|remote\\s+control\\s+(?:of|over)\\s+(?:your|the)\\s+(?:phone|mobile|screen|device|computer|laptop)"),
    "[एऐ]नी\\s?डेस्क|टीम\\s?व्यू(?:अ|व)र",
    shares("स्क्रीन", "शे[अय]र|साझा", "(?:\\s+को)?"),
    "(?:এনি|অ্যানি)\\s?ডেস্ক",
    shares("স্ক্রি?ী?ন", "শেয়ার"),
    "[எஏஅ]னி\\s?டெஸ்க்",
    shares("ஸ்கிரீ?ன்", "ஷேர்|பகிர்"),
    "ఎన[ిీ]\\s?డెస్క్",
    shares("స్క్రీన్(?:\\u200C?ను|\\u200C?ని)?", "షేర్"),
    "[ಎಏ]ನ[ಿೀ]\\s?ಡೆಸ್ಕ್",
    shares("ಸ್ಕ್ರೀನ್(?:\\u200C?ಅನ್ನು)?", "ಶೇರ್"),
    "എനി\\s?ഡ[െേ]?സ്ക",
    shares("സ്ക്രീൻ", "ഷെയർ|പങ്ക"),
    "[એઍ]ની\\s?ડેસ્ક",
    shares("સ્ક્રીન", "શેર"),
    "ਐਨੀ\\s?ਡੈ[ੱ]?ਸਕ",
    shares("ਸਕ(?:੍ਰ|ਰ)ੀਨ", "ਸ਼ੇਅਰ|ਸਾਂਝ"),
    "[ଏଆ]ନି\\s?ଡେସ୍କ",
    shares("ସ୍କ୍ରି?ୀ?ନ୍?", "ସେୟାର|ସେଆର"),
  ]
    .map((part) => part.normalize("NFC"))
    .join("|"),
  "iu"
);

/** The app or feature that a line names, or null. */
export function findRemoteControl(text: string): string | null {
  return text.normalize("NFC").match(REMOTE_CONTROL)?.[0] ?? null;
}

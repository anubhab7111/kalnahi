import type { SupportedLanguage } from "./languages";
import { SECRET_TERMS } from "./redactor";

/**
 * How each language says "without the OTP", "you needn't give the OTP" and "I won't ask for the OTP".
 * "_" stands for the name of the secret. Each entry is a whole phrase, never just a "no" nearby:
 * "OTP dijiye, nahi toh refund cancel" is a demand.
 */
const GOES_WITHOUT: Record<SupportedLanguage, string[]> = {
  en: [
    "without(?: (?:needing|taking|sharing|asking(?: you)? for|the|that|an|any|your)){0,3} _",
    "(?:don['’]t|do not|won['’]t|will not|needn['’]t|no need)(?: (?:you|to|for|have|need|want|be|ask|asking|share|give|tell|me|the|an|any|your)){1,6} _",
    "no _ (?:is |will be )?(?:needed|required|necessary)",
    "_ (?:is not|isn['’]t|will not be|won['’]t be) (?:needed|required|necessary)",
  ],
  hinglish: [
    "bina(?: kisi(?: bhi)?)? _",
    "_ (?:ya kisi (?:aur|bhi) \\S+ )?ke (?:bina|bagair)",
    "_ (?:ya koi (?:aur|bhi) \\S+ )?(?:liye|pooche|puche|maange|mange) (?:bina|bagair)",
    "_ (?:(?:dene|batane|share karne) )?ki (?:(?:koi|bilkul)(?: bhi)? )?(?:zaroorat|zarurat|jaroorat|jarurat|need) (?:hi )?nahin?",
    "_ (?:share karna|dena|batana) (?:bilkul )?(?:zaroori|zaruri|jaroori|jaruri) nahin?",
    "_ nahin? (?:chahiye|lagega|maang|mang|pooch|puch)",
    "_ (?:share )?nahin? (?:karna|dena) chaht",
    "_ (?:bilkul )?share mat (?:kijiye|kariye|karo)",
  ],
  hi: [
    "बिना(?: किसी(?: भी)?)? _",
    "_ (?:या किसी (?:और|भी) \\S+ )?के (?:बिना|बग़ैर|बगैर)",
    "_ (?:या कोई (?:और|भी) \\S+ )?(?:लिए|पूछे|माँगे|मांगे) (?:बिना|बग़ैर|बगैर)",
    "_ (?:(?:देने|बताने|शेयर करने|साझा करने) )?की (?:(?:कोई|बिल्कुल|बिलकुल)(?: भी)? )?(?:ज़रूरत|जरूरत|आवश्यकता) (?:ही )?नहीं",
    "_ (?:शेयर करना|साझा करना|देना|बताना) (?:(?:बिल्कुल|बिलकुल) )?(?:ज़रूरी|जरूरी) नहीं",
    "_ नहीं (?:चाहिए|लगेगा|माँग|मांग|पूछ)",
    "_ (?:(?:साझा|शेयर) )?नहीं (?:करना|देना) चाह",
    "_ (?:साझा|शेयर) मत (?:कीजिए|करिए|करो)",
  ],
  mr: [
    "_ (?:च्या )?(?:शिवाय|विना)",
    "_ न (?:घेता|विचारता|मागता)",
    "_ (?:देण्या|सांगण्या|शेअर करण्या)?ची (?:(?:काही|काहीही|अजिबात) )?(?:गरज|आवश्यकता) (?:नाही|नसते|नसताना)",
    "_ (?:(?:शेअर )?करायचा|द्यायचा|विचारणार|मागणार|लागणार) नाही",
    "_ नको",
  ],
  bn: [
    "_ ছাড়া",
    "_ (?:এর |(?:দেওয়ার|বলার|শেয়ার করার) )?(?:কোনোই? )?(?:দরকার|প্রয়োজন) (?:নেই|হবে না)",
    "_ (?:লাগবে|চাইব|(?:শেয়ার করতে|দিতে) (?:হবে|চান|চাইছেন|স্বাচ্ছন্দ্যবোধ করছেন)) না",
  ],
  ta: [
    "_ (?:-?யும் |எதுவு(?:ம்|மே) )?இல்லாம",
    "_ இல்லை ?(?:என்றாலும்|ன்னாலும்)",
    "_ (?:(?:எதுவும்|எதையும்) )?கேட்காம",
    "_ (?:(?:எதுவும்|எதையும்) )?(?:(?:கொடுக்க|குடுக்க|சொல்ல|பகிர)(?:த்| வேண்டிய)? )?(?:தேவை ?யில்ல|தேவை ?இல்ல|அவசியமில்ல|அவசியம் இல்ல|வேண்டாம்|வேணாம்)",
  ],
  te: [
    "_ (?:అవసరం )?లేకుండా",
    "_ (?:(?:ఇవ్వాల్సిన|చెప్పాల్సిన|పంచుకోవాల్సిన|షేర్ చేయాల్సిన) )?అవసరం ?లేదు",
    "_ (?:అక్కర్లేదు|వద్దు|అడగను|అడగము|అడగం)",
    "_ (?:చెప్ప|ఇవ్వ|షేర్ చేయ)కపోయినా",
  ],
  kn: [
    "_ (?:ಇಲ್ಲದ|ಇಲ್ದ)(?:[ೆೇ]|ಿದ್ದರೂ)",
    "_ (?:(?:ಹಂಚಿಕೊಳ್ಳುವ|ಕೊಡುವ|ನೀಡುವ|ಹೇಳುವ) )?(?:ಅಗತ್ಯ|ಅವಶ್ಯಕತೆ) ?(?:ವಿಲ್ಲ|ಯಿಲ್ಲ|ಇಲ್ಲ)",
    "_ (?:ಬೇಡ(?!ಿ)|(?:ನೀಡ|ಕೊಡ|ಹೇಳ)?ಬೇಕಾಗಿಲ್ಲ|ಕೇಳಲ್ಲ|ಕೇಳೋದಿಲ್ಲ|ಕೇಳುವುದಿಲ್ಲ)",
    "_ (?:ಹಂಚಿಕೊಳ್ಳಲು|ಕೊಡಲು) (?:ಇಷ್ಟಪಡುವುದಿಲ್ಲ|ಬಯಸುವುದಿಲ್ಲ)",
  ],
  ml: [
    "_ (?:ഇല്ലാതെ|ആവശ്യമില്ലാതെ)",
    "_ (?:(?:നൽകേണ്ട|പറയേണ്ട|പങ്കുവെക്കേണ്ട) )?(?:ആവശ്യമില്ല|വേണ്ട(?!ി))",
    "_ (?:ഇനി )?ചോദിക്കില്ല",
  ],
  gu: [
    "_ (?:(?:ના|આપ્યા|શેર કર્યા) )?(?:વગર|વિના)",
    "_ (?:ની|આપવાની|શેર કરવાની) (?:કોઈ (?:જ )?)?જરૂર (?:નથી|નહીં પડે)",
    "_ (?:નહીં (?:માંગ|માગ)|નથી જોઈત|(?:શેર કરવા|આપવા) નથી માંગતા)",
    "_ (?:શેર )?ન (?:(?:કરો|આપો) તો પણ|કરવાની)",
  ],
  pa: [
    "ਬਿਨਾਂ(?: ਕਿਸੇ(?: ਵੀ)?)? _",
    "_ (?:ਤੋਂ|ਦੇ) ਬਿਨਾਂ",
    "_ (?:(?:ਦੇਣ|ਦੱਸਣ|ਸ਼ੇਅਰ ਕਰਨ|ਸਾਂਝਾ ਕਰਨ) )?ਦੀ (?:ਕੋਈ (?:ਵੀ )?)?(?:ਲੋੜ|ਜ਼ਰੂਰਤ) ਨਹੀਂ",
    "_ (?:ਦੁਬਾਰਾ )?ਨਹੀਂ (?:ਚਾਹੀਦਾ|ਮੰਗ)",
    "_ (?:(?:ਸਾਂਝਾ|ਸ਼ੇਅਰ) )?ਨਹੀਂ (?:ਕਰਨਾ|ਦੇਣਾ) ਚਾਹੁੰਦੇ",
    "_ ਨਾ ਦਿਓ",
  ],
  od: [
    "ବିନା(?: କୌଣସି)? _",
    "_ ବିନା",
    "_ ନ ଦେଲେ (?:ମଧ୍ୟ|ବି)",
    "_ (?:ର |ଦେବାର )?(?:କୌଣସି )?(?:ଦରକାର|ଆବଶ୍ୟକତା|ଆବଶ୍ୟକ) ନାହିଁ",
    "_ (?:ଦେବାକୁ (?:ପଡ଼ିବ ନାହିଁ|ଚାହୁଁନାହାନ୍ତି)|ମାଗିବି ନାହିଁ)",
  ],
};

/** "OTP or PIN" is one thing to go without, and so is "OTP or card details". */
const OR = "or|ya|या|किंवा|বা|অথবা|அல்லது|లేదా|ಅಥವಾ|അല്ലെങ്കിൽ|അഥവാ|અથવા|કે|ਜਾਂ|କିମ୍ବା";

const IT = "\uE000";
/** Phrases are written with plain spaces: " ?" may be missing, and an ending or a full stop may sit right after the name. */
const pattern = (source: string) =>
  new RegExp(
    source.normalize("NFC").replaceAll("_ ", `${IT}[\\s.]*`).replaceAll("_", IT).replaceAll(" ?", "\\s*").replaceAll(" ", "\\s+"),
    "giu"
  );
const LIST = pattern(`_ (?:${OR}) (?=_)`);
const OR_CARD = pattern(`(?<=_ (?:${OR}) )(?:card details?|कार्ड (?:डिटेल्स?|की जानकारी))`);
const WITHOUT_IT = pattern(
  Object.values(GOES_WITHOUT)
    .flat()
    .map((phrase) => (phrase.startsWith("_") ? phrase : `(?<![\\p{L}\\p{M}])${phrase}`))
    .join("|")
);

/**
 * Does the line name secrets only to say that they aren't needed?
 * "Without the OTP, no refund" does that too, so this alone doesn't make a line safe.
 */
export function onlySaysWithoutIt(text: string): boolean {
  const unnamed = SECRET_TERMS.reduce((line, [, name]) => line.replace(new RegExp(name, "giu"), IT), text.normalize("NFC"));
  return unnamed.includes(IT) && !unnamed.replace(OR_CARD, IT).replace(LIST, "").replace(WITHOUT_IT, "").includes(IT);
}

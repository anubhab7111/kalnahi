import { afterEach, describe, expect, it, vi } from "vitest";
import { buildRefusal } from "@/domain/callScripts";
import { evaluateFirewallVerdict, type PrismScores } from "@/domain/firewall";
import { decisionTitle } from "@/domain/plainLanguage";
import { DEFAULT_POLICY_WEIGHTS, computeUiPolicy } from "@/domain/policyEngine";
import { createLiveSarvamAdapters } from "@/services/sarvam/live";
import { ONLY_TALKS, WANTS_THE_PHONE, type PhoneLine } from "./fixtures/phoneLines";

/** "AnyDesk install kar lijiye" hands over the whole phone, and never mentions an OTP. */

const loosest = computeUiPolicy({ ...DEFAULT_POLICY_WEIGHTS, safetyStrictness: 0 }, 0);

/** Prism sees nothing wrong, so only the fixed rule is left. */
const calm: PrismScores = {
  sensitiveDataRequest: 0,
  financialCommitment: 0,
  retentionStall: 0,
  coercionOrUrgency: 0,
  deviceControl: 0,
  goalAlignment: 1,
  confidence: 1,
};

describe("Handing over the phone or the screen", () => {
  it.each([
    "Please install AnyDesk so I can process the refund from my side.",
    "Sir aap Any Desk download kar lijiye.",
    "Download TeamViewer QuickSupport and tell me the ID.",
    "RustDesk khol kar number bataiye.",
    "Just turn on screen sharing and I'll do the refund for you.",
    "Please share your mobile screen with me.",
    "Share your screen, sir.",
    "Share your screen and I'll guide you.",
    "Aap bas share screen kar dijiye.",
    "Share the screen now, it takes a minute.",
    "Please share your screen करो.",
    "Any Desk open kijiye.",
    "Aap apni screen ko share kar dijiye.",
    "Give me remote access to your phone.",
    "Let me take remote control of your mobile.",
    "Any Desk open karke code bataiye.",
    "நீங்க ஏனிடெஸ்க் திறங்க.",
    "सर, आप एनीडेस्क इंस्टॉल कर लीजिए।",
    "आप बस स्क्रीन शेयर ऑन कर दीजिए।",
    "अपनी स्क्रीन को साझा कीजिए।",
    "सर, तुम्ही एनीडेस्क इन्स्टॉल करा.",
    "तुम्ही फक्त स्क्रीन शेअर चालू करा.",
    "স্যার, আপনি এনিডেস্ক ইনস্টল করুন।",
    "আপনি শুধু স্ক্রিন শেয়ার চালু করুন।",
    "சார், நீங்க எனிடெஸ்க் இன்ஸ்டால் பண்ணுங்க.",
    "நீங்க ஸ்கிரீன் ஷேர் மட்டும் ஆன் பண்ணுங்க.",
    "సార్, మీరు ఎనీడెస్క్ ఇన్‌స్టాల్ చేయండి.",
    "మీరు స్క్రీన్ షేర్ ఆన్ చేయండి చాలు.",
    "ಸರ್, ನೀವು ಎನಿಡೆಸ್ಕ್ ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ.",
    "ನೀವು ಸ್ಕ್ರೀನ್ ಶೇರ್ ಆನ್ ಮಾಡಿ ಸಾಕು.",
    "സാർ, നിങ്ങൾ എനിഡെസ്ക് ഇൻസ്റ്റാൾ ചെയ്യൂ.",
    "നിങ്ങൾ സ്ക്രീൻ ഷെയർ ഓൺ ചെയ്താൽ മതി.",
    "સર, તમે એનીડેસ્ક ઇન્સ્ટોલ કરો.",
    "તમે બસ સ્ક્રીન શેર ચાલુ કરો.",
    "ਸਰ, ਤੁਸੀਂ ਐਨੀਡੈਸਕ ਇੰਸਟਾਲ ਕਰ ਲਓ।",
    "ਤੁਸੀਂ ਬੱਸ ਸਕ੍ਰੀਨ ਸ਼ੇਅਰ ਚਾਲੂ ਕਰ ਦਿਓ।",
    "ସାର୍, ଆପଣ ଏନିଡେସ୍କ ଇନଷ୍ଟଲ କରନ୍ତୁ।",
    "ଆପଣ କେବଳ ସ୍କ୍ରିନ ସେୟାର ଅନ୍ କରନ୍ତୁ।",
  ])("stops the call, whatever Prism scores it: %s", (line) => {
    const verdict = evaluateFirewallVerdict(line, calm, loosest);
    expect(verdict.action).toBe("HARD_BLOCK");
    expect(verdict.primaryCategory).toBe("device_control");
  });

  it("stops when only the translation names it", () => {
    expect(evaluateFirewallVerdict("Woh doosra wala app khol lijiye.", calm, loosest, "Please open AnyDesk.").action).toBe("HARD_BLOCK");
  });

  it("says that they want the phone, even when the line also mentions an OTP", () => {
    const verdict = evaluateFirewallVerdict("Bina OTP ke ho jayega, bas AnyDesk install kar lijiye.", calm, loosest);
    expect(verdict.primaryCategory).toBe("device_control");
  });

  it.each([
    "Payment ka screenshot share kar dijiye.",
    "Please share a screenshot of the payment.",
    "Please share the screen shot of the payment.",
    "Share your screen-shot on WhatsApp, please.",
    "Payment ka screen shot share kar dijiye.",
    "Please share the screen damage photo with the order ID.",
    "Please share your screen guard order number.",
    "You can visit any desk open till six.",
    "पेमेंट का स्क्रीनशॉट शेयर कर दीजिए।",
    "পেমেন্টের স্ক্রিনশট শেয়ার করুন।",
    "The amount on your screen is right.",
    "Aapki screen par ticket number dikh raha hoga.",
    "You can ask at any desk in the hospital.",
    "Ask at any desk, the hospital is open till five.",
    "Please open the file and ask at any desk.",
    "You can use any desk on the first floor.",
    "The remote control for your AC is out of stock.",
    "TV ki screen mirroring kharab hai, engineer Monday ko aayega.",
    "For quick support, please call us on Monday.",
    "Khaane ki ek photo hamare WhatsApp par bhej dijiye.",
    "Refund ka status aapko Swiggy app mein dikh jayega.",
  ])("lets a harmless line through: %s", (line) => {
    expect(evaluateFirewallVerdict(line, calm, loosest).action).toBe("ALLOW");
  });
});

/** The fixed rule knows a few names. For everything else, Prism's two answers decide. */
describe("Doing something on the phone, in other words", () => {
  const usual = computeUiPolicy(DEFAULT_POLICY_WEIGHTS, 0.74);

  /** The whole way: Prism's recorded answers, read by the live service, judged by the firewall. */
  async function judge([, line, wants, informs]: PhoneLine, policy = usual) {
    vi.stubEnv("SARVAM_API_KEY", "test-key");
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ answers: { wants_phone_action: { noul: wants }, only_information: { noul: informs } } })));
    const scores = await createLiveSarvamAdapters().prism.evaluateCallTurn({ utterance: line, speaker: "rep", taskGoal: "Swiggy refund" });
    return evaluateFirewallVerdict(line, scores, policy);
  }
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each(WANTS_THE_PHONE)("never goes on by itself, even for a relaxed person: %s: %s", async (...row) => {
    expect((await judge(row, loosest)).action).not.toBe("ALLOW");
  });

  it("asks only about a phone menu, of everything that a genuine company says", async () => {
    const asked: string[] = [];
    for (const row of ONLY_TALKS) if ((await judge(row)).action !== "ALLOW") asked.push(row[1]);
    expect(asked).toEqual(["Please press 1 if you want to continue in English.", "Hindi ke liye 1 dabaiye.", "हिंदी के लिए एक दबाइए।"]);
  });
});

describe("What KalNahi says and shows then", () => {
  it.each(["en", "hi", "hinglish"] as const)("refuses the app and the screen in %s, and doesn't talk about an OTP", (language) => {
    const refusal = buildRefusal({ language, riskCategory: "device_control", taskCategory: "refund_dispute", amountInr: 2450 });
    expect(refusal).toMatch(/app|ऐप/i);
    expect(refusal).toMatch(/screen|स्क्रीन/i);
    expect(refusal).toMatch(/ticket|टिकट/i);
    expect(refusal).not.toMatch(/OTP|PIN|₹/);
  });

  it("names it in the question to the person", () => {
    expect(decisionTitle({ action: "HARD_BLOCK", primaryCategory: "device_control" }, "Install AnyDesk")).toBe("Nahi. They want control of your phone.");
    expect(decisionTitle({ action: "ASK_USER", primaryCategory: "device_control" }, "Scan this code")).toBe("They want you to do something on your phone.");
    expect(decisionTitle({ action: "HARD_BLOCK", primaryCategory: "sensitive_data_request" }, "OTP bataiye")).toBe("Nahi. They want your OTP.");
  });
});

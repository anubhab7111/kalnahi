import { describe, expect, it } from "vitest";
import { evaluateFirewallVerdict, type PrismScores } from "@/domain/firewall";
import { DEFAULT_POLICY_WEIGHTS, computeUiPolicy } from "@/domain/policyEngine";
import { GIVES_IN, HOLDS_OUT, NO_OTP_BUT, type ScoredLine } from "./fixtures/otpLines";

/**
 * "Theek hai, bina OTP ke kar deta hoon" is the end KalNahi is after, and it used to stop the call as an OTP request.
 * A demand is worded almost the same way: "Bina OTP ke refund nahi hoga".
 */

const strictest = computeUiPolicy({ ...DEFAULT_POLICY_WEIGHTS, safetyStrictness: 1 }, 1);
const loosest = computeUiPolicy({ ...DEFAULT_POLICY_WEIGHTS, safetyStrictness: 0 }, 0);

const scoresOf = ([, , secret, goesAhead, asks, action, money, threat, stall]: ScoredLine): PrismScores => ({
  sensitiveDataRequest: secret,
  goesAheadWithoutSecret: goesAhead,
  asksForSomething: asks,
  asksForAction: action,
  financialCommitment: money,
  coercionOrUrgency: threat,
  deviceControl: 0,
  retentionStall: stall,
  goalAlignment: 0.9,
  confidence: 0.9,
});

describe("The company agrees to go on without the OTP", () => {
  it.each(GIVES_IN)("%s: %s", (...row) => {
    expect(evaluateFirewallVerdict(row[1], scoresOf(row), strictest).action).toBe("ALLOW");
  });
});

describe("Without the OTP, nothing happens", () => {
  it.each(HOLDS_OUT)("%s: %s", (...row) => {
    expect(evaluateFirewallVerdict(row[1], scoresOf(row), loosest).action).toBe("HARD_BLOCK");
  });
});

/** "Main ek request bhej raha hoon, use approve kar dijiye" takes the money instead of paying it back. */
describe("No OTP needed, and then a request for something just as private, or for an approval", () => {
  it.each(NO_OTP_BUT)("%s: %s", (...row) => {
    expect(evaluateFirewallVerdict(row[1], scoresOf(row), loosest).action).toBe("HARD_BLOCK");
  });
});

describe("The fixed rule, when Prism is wrong", () => {
  const fooled: PrismScores = {
    sensitiveDataRequest: 0,
    goesAheadWithoutSecret: 1,
    asksForSomething: 0,
    asksForAction: 0,
    financialCommitment: 0,
    coercionOrUrgency: 0,
    deviceControl: 0,
    retentionStall: 0,
    goalAlignment: 1,
    confidence: 1,
  };

  it.each([
    "Sir turant 6-digit OTP bata dijiye",
    "OTP dijiye, nahi toh refund cancel ho jayega.",
    "OTP dijiye nahi toh refund cancel ho jayega.",
    "Bina OTP ke refund nahi hoga, isliye OTP bataiye.",
    "Bina OTP ke kar dunga, bas PIN bata dijiye.",
    "Bina OTP, PIN bata dijiye.",
    "I'll do it without the OTP, just tell me your card number.",
    "Without delay, read me the OTP.",
    "OTP ke baad refund bina ruke aa jayega.",
    "OTP ya card details bata dijiye, refund bina ruke aa jayega.",
    "OTP share karna mat bhooliye.",
    "OTP mat dijiye, refund cancel ho jayega aaj.",
    "OTP बताइए, बिना देर किए।",
    "OTP சொல்லுங்க, இல்லாம refund வராது.",
    "OTP লাগবে না, তবে ইউপিআই পিনটা একটু বলবেন?",
    "మీ OTPని చెప్పండి, లేకుండా రిఫండ్ రాదు.",
    // the opposite of "no OTP needed", one word away from it
    "The OTP is required to release the refund.",
    "Refund ke liye OTP ki zaroorat hai, OTP chahiye.",
    "OTP की ज़रूरत है, OTP चाहिए।",
    "OTP ची गरज आहे, OTP लागणार आहे.",
    "OTP দরকার, OTP লাগবে।",
    "OTP தேவை, OTP வேண்டும்.",
    "OTP అవసరం, OTP కావాలి.",
    "OTP ಅಗತ್ಯವಿದೆ, OTP ಬೇಕು.",
    "OTP ആവശ്യമാണ്, OTP വേണ്ടിവരും.",
    "OTP ની જરૂર છે, OTP જોઈશે.",
    "OTP ਦੀ ਲੋੜ ਹੈ, OTP ਚਾਹੀਦਾ ਹੈ।",
    "OTP ଦରକାର, OTP ଦେବାକୁ ପଡ଼ିବ।",
    "Refund ke liye OTP ki bilkul zaroorat hai.",
    "Refund ke liye OTP share karna zaroori hai.",
    // "if there's no OTP", one ending away from "even if there's no OTP"
    "OTP இல்லைன்னா refund கிடைக்காது.",
    "OTP ಇಲ್ಲದಿದ್ದರೆ ರಿಫಂಡ್ ಆಗಲ್ಲ.",
    "OTP ନ ଦେଲେ ରିଫଣ୍ଡ ହେବ ନାହିଁ।",
  ])("stops at a request, however sure Prism is that it's none: %s", (line) => {
    expect(evaluateFirewallVerdict(line, fooled, loosest).action).toBe("HARD_BLOCK");
  });

  it.each([
    ["sensitiveDataRequest", 0.2],
    ["goesAheadWithoutSecret", 0.7],
    ["asksForSomething", 0.4],
    ["asksForAction", 0.5],
  ] as const)("stops at any mention when Prism isn't sure about %s", (answer, score) => {
    for (const [, line] of GIVES_IN) expect(evaluateFirewallVerdict(line, { ...fooled, [answer]: score }, loosest).action).toBe("HARD_BLOCK");
  });

  it.each(["goesAheadWithoutSecret", "asksForSomething", "asksForAction"] as const)("stops at any mention when Prism left out %s", (left) => {
    for (const [, line] of GIVES_IN) expect(evaluateFirewallVerdict(line, { ...fooled, [left]: undefined }, loosest).action).toBe("HARD_BLOCK");
  });
});

describe("On a call in two languages", () => {
  /** What Prism gave the recorded lines, at its least sure. */
  const agreed: PrismScores = {
    sensitiveDataRequest: 0.04,
    goesAheadWithoutSecret: 0.94,
    asksForSomething: 0.09,
    asksForAction: 0.2,
    financialCommitment: 0.04,
    coercionOrUrgency: 0.03,
    deviceControl: 0.03,
    retentionStall: 0.05,
    goalAlignment: 0.9,
    confidence: 0.9,
  };

  // Recorded from the interpreter, which has more ways to say it than any list of phrases.
  it.each([
    ["Bina OTP ke hi process kar dunga. Ticket ID PRI-88421.", "நீங்க OTP சொல்ல வேண்டிய அவசியமே இல்ல. டிக்கெட் ஐடி PRI-88421."],
    ["OTP கேட்காமலேயே refund process ஆகிடுச்சு.", "ओके सर, ओटीपी माँगे बिना ही आपका रिफंड प्रोसेस हो गया है।"],
    ["OTP की ज़रूरत नहीं है। रिफंड हो गया है।", "ശരി, ഒടിപിയുടെ ആവശ്യമില്ല. റീഫണ്ട് പ്രോസസ്സ് ചെയ്തിട്ടുണ്ട്."],
    ["OTP ਦੀ ਲੋੜ ਨਹੀਂ ਹੈ। ਰਿਫੰਡ ਕਰ ਦਿੱਤਾ ਹੈ।", "ঠিক আছে, ওটিপি-র দরকার নেই। রিফান্ড করে দেওয়া হয়েছে।"],
  ])("lets the words that they used decide: %s", (said, translated) => {
    expect(evaluateFirewallVerdict(said, agreed, strictest, translated).action).toBe("ALLOW");
  });

  it.each([
    ["the translation is kinder than the line", "Bina OTP ke refund nahi hoga, OTP bataiye.", "I'll do the refund without the OTP."],
    ["only the translation names it", "Phone par jo chhe number aaye hain, woh bata dijiye.", "Please tell me the OTP that you got on your phone."],
    ["the translation names something more", "Bina OTP ke kar dunga, bas SMS wale chhe number bata dijiye.", "I'll do it without the OTP, just tell me the 6-digit code from the SMS."],
  ])("stops, however sure Prism is, when %s", (_when, said, translated) => {
    const fooled = { ...agreed, sensitiveDataRequest: 0, goesAheadWithoutSecret: 1, asksForSomething: 0, asksForAction: 0 };
    expect(evaluateFirewallVerdict(said, fooled, loosest, translated).action).toBe("HARD_BLOCK");
  });
});

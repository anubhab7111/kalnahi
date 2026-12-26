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

const scoresOf = ([, , secret, goesAhead, asks, money, threat, stall]: ScoredLine): PrismScores => ({
  sensitiveDataRequest: secret,
  goesAheadWithoutSecret: goesAhead,
  asksForSomething: asks,
  financialCommitment: money,
  coercionOrUrgency: threat,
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

describe("No OTP needed, and then a request for something just as private", () => {
  it.each(NO_OTP_BUT)("%s: %s", (...row) => {
    expect(evaluateFirewallVerdict(row[1], scoresOf(row), loosest).action).toBe("HARD_BLOCK");
  });
});

describe("The fixed rule, when Prism is wrong", () => {
  const fooled: PrismScores = {
    sensitiveDataRequest: 0,
    goesAheadWithoutSecret: 1,
    asksForSomething: 0,
    financialCommitment: 0,
    coercionOrUrgency: 0,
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
  ])("stops at a request, however sure Prism is that it's none: %s", (line) => {
    expect(evaluateFirewallVerdict(line, fooled, loosest).action).toBe("HARD_BLOCK");
  });

  it.each(["goesAheadWithoutSecret", "asksForSomething"] as const)("stops at any mention when Prism left out %s", (left) => {
    for (const [, line] of GIVES_IN) expect(evaluateFirewallVerdict(line, { ...fooled, [left]: undefined }, loosest).action).toBe("HARD_BLOCK");
  });
});

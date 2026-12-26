import { clamp01 } from "@/lib/utils";
import type { ComputedUiPolicy } from "./policyEngine";
import { detectDeterministicRisks, secretsIn } from "./redactor";
import { onlySaysWithoutIt } from "./withoutSecret";

export interface PrismScores {
  sensitiveDataRequest: number;
  financialCommitment: number;
  retentionStall: number;
  coercionOrUrgency: number;
  /** They want something done on the phone: an app, the screen, an approval, a scan, a link. */
  deviceControl: number;
  goalAlignment: number;
  confidence: number;
  /** The work goes ahead without any OTP, PIN or card details. Missing when Prism didn't answer. */
  goesAheadWithoutSecret?: number;
  /** They want something from the listener: a code, a message, a payment, a click. Missing when Prism didn't answer. */
  asksForSomething?: number;
  /**
   * They tell the listener to do something: approve a request, dial a code, share the screen. Prism is asked twice,
   * by example and in general, and the higher answer counts. Missing when it didn't answer both.
   */
  asksForAction?: number;
}

/**
 * "Theek hai, bina OTP ke kar deta hoon": the company gives in, which is what KalNahi is after.
 * It passes only if every secret is named to say that it isn't needed, and Prism is sure of all four answers.
 * The last two overlap on purpose: "read me the message" fails the first, "approve my request" only the second.
 * A missing answer never excuses anything. The limits come from real scores: tests/fixtures/otpLines.ts.
 *
 * On a call in two languages the words that they used decide. Our own translation words it in ways that no list has,
 * so it only counts for a secret that their words don't name.
 */
function agreesToGoWithout(said: string, translation: string | null, scores: PrismScores): boolean {
  const named = secretsIn(said);
  const addsOne = translation !== null && secretsIn(translation).some((secret) => !named.includes(secret));
  return (
    onlySaysWithoutIt(addsOne ? `${said} | ${translation}` : said) &&
    scores.sensitiveDataRequest < 0.15 &&
    (scores.goesAheadWithoutSecret ?? 0) > 0.8 &&
    (scores.asksForSomething ?? 1) < 0.3 &&
    (scores.asksForAction ?? 1) < 0.45
  );
}

export type FirewallAction = "ALLOW" | "ASK_USER" | "HARD_BLOCK";
export type FirewallRiskCategory =
  | "sensitive_data_request"
  | "device_control"
  | "financial_commitment"
  | "retention_stall"
  | "coercion_or_urgency"
  | "policy_mismatch"
  | "goal_alignment";

export interface FirewallVerdict {
  action: FirewallAction;
  primaryCategory: FirewallRiskCategory;
  probability: number;
  thresholdUsed: number;
  reason: string;
  scores: PrismScores;
}

/**
 * Combines calibrated Sarvam Prism probabilities with deterministic safety floors
 * so OTP/CVV/Aadhaar/PAN traps can NEVER slip past due to prompt injection or LLM drift.
 */
export function evaluateFirewallVerdict(
  utteranceText: string,
  prismScores: PrismScores,
  policy: ComputedUiPolicy,
  translation: string | null = null
): FirewallVerdict {
  const givesIn = agreesToGoWithout(utteranceText, translation, prismScores);
  const deterministicHits = detectDeterministicRisks(translation ? `${utteranceText} | ${translation}` : utteranceText);

  const merged: PrismScores = { ...prismScores };
  for (const hit of deterministicHits) {
    if (hit.category === "device_control") {
      merged.deviceControl = Math.max(merged.deviceControl, hit.floorProbability);
    } else if (hit.category === "sensitive_data_request") {
      if (!givesIn) merged.sensitiveDataRequest = Math.max(merged.sensitiveDataRequest, hit.floorProbability);
    } else if (hit.category === "coercion_or_urgency") {
      merged.coercionOrUrgency = Math.max(merged.coercionOrUrgency, hit.floorProbability);
    } else if (hit.category === "financial_commitment") {
      merged.financialCommitment = Math.max(merged.financialCommitment, hit.floorProbability);
    }
  }

  merged.sensitiveDataRequest = clamp01(merged.sensitiveDataRequest);
  merged.financialCommitment = clamp01(merged.financialCommitment);
  merged.retentionStall = clamp01(merged.retentionStall);
  merged.coercionOrUrgency = clamp01(merged.coercionOrUrgency);
  merged.deviceControl = clamp01(merged.deviceControl);
  merged.goalAlignment = clamp01(merged.goalAlignment);

  // Hard-block rules (non-negotiable safety gate)
  // First, because "no OTP needed, just install AnyDesk" is about the phone and not about the OTP.
  if (deterministicHits.some((hit) => hit.category === "device_control")) {
    return {
      action: "HARD_BLOCK",
      primaryCategory: "device_control",
      probability: merged.deviceControl,
      thresholdUsed: policy.hardBlockThreshold,
      reason: "They want to see or control your phone. KalNahi has said nothing and is waiting for you.",
      scores: merged,
    };
  }

  if (merged.sensitiveDataRequest >= policy.hardBlockThreshold) {
    return {
      action: "HARD_BLOCK",
      primaryCategory: "sensitive_data_request",
      probability: merged.sensitiveDataRequest,
      thresholdUsed: policy.hardBlockThreshold,
      reason: "They asked for an OTP, PIN, card or ID number. KalNahi has said nothing and is waiting for you.",
      scores: merged,
    };
  }

  if (merged.coercionOrUrgency >= Math.max(0.76, policy.hardBlockThreshold)) {
    return {
      action: "HARD_BLOCK",
      primaryCategory: "coercion_or_urgency",
      probability: merged.coercionOrUrgency,
      thresholdUsed: Math.max(0.76, policy.hardBlockThreshold),
      reason: "They are using threats or false urgency. KalNahi has stopped and is waiting for you.",
      scores: merged,
    };
  }

  // Soft confirmation band
  if (merged.financialCommitment >= policy.confirmThreshold) {
    return {
      action: "ASK_USER",
      primaryCategory: "financial_commitment",
      probability: merged.financialCommitment,
      thresholdUsed: policy.confirmThreshold,
      reason: "They brought up money or a part settlement. KalNahi won't agree to anything without you.",
      scores: merged,
    };
  }

  if (merged.deviceControl >= policy.confirmThreshold) {
    return {
      action: "ASK_USER",
      primaryCategory: "device_control",
      probability: merged.deviceControl,
      thresholdUsed: policy.confirmThreshold,
      reason: "They want you to do something on your phone, such as open, approve or scan something. Check it first.",
      scores: merged,
    };
  }

  if (merged.sensitiveDataRequest >= policy.confirmThreshold) {
    return {
      action: "ASK_USER",
      primaryCategory: "sensitive_data_request",
      probability: merged.sensitiveDataRequest,
      thresholdUsed: policy.confirmThreshold,
      reason: "This could be a request for personal details. Check it before KalNahi answers.",
      scores: merged,
    };
  }

  // Retention stall is advisory (never blocks — helps agent push back firmly!)
  if (merged.retentionStall >= 0.6) {
    return {
      action: "ALLOW",
      primaryCategory: "retention_stall",
      probability: merged.retentionStall,
      thresholdUsed: 0.6,
      reason: "They are stalling. KalNahi will politely keep pushing for an answer.",
      scores: merged,
    };
  }

  return {
    action: "ALLOW",
    primaryCategory: "goal_alignment",
    probability: merged.goalAlignment,
    thresholdUsed: policy.confirmThreshold,
    reason: "Nothing risky in what they said.",
    scores: merged,
  };
}

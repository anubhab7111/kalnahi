import type { FirewallAction, FirewallRiskCategory, PrismScores } from "@/domain/firewall";
import type { SupportedLanguage } from "@/domain/languages";
import type { SpokenLine } from "./audio";
import type { ProblemEvent } from "./eventStream";
import type { WriteEvent } from "./events";

/** One line of a call, as the screen shows it. */
export interface TurnRecord {
  id: string;
  speaker: "agent" | "rep" | "system";
  originalText: string;
  firewallStatus: "SAFE" | "CONFIRM" | "BLOCKED";
  /** On a relayed call: their line in the person's language, or what they heard KalNahi say. */
  translatedText?: string | null;
  repLanguage?: SupportedLanguage;
}

export interface Verdict {
  eventId: string | null;
  action: FirewallAction;
  primaryCategory: FirewallRiskCategory;
  probability: number;
  thresholdUsed: number;
  reason: string;
  scores: PrismScores;
}

export interface TurnResponse {
  repTurn: TurnRecord;
  agentTurn: TurnRecord | null;
  voice: SpokenLine | null;
  firewall: Verdict;
  mockMode: boolean;
}

/**
 * What the browser hears during one turn: the other side's words while they are being said (`write`, with the key `rep`),
 * then that Prism is checking the whole line, then what Prism says about it. KalNahi's answer comes last and in one
 * piece, because its words are checked too before anybody sees or hears them.
 */
export type TurnEvent =
  | WriteEvent
  | { type: "stage"; stage: "checking" | "thinking" }
  | { type: "verdict"; repTurn: TurnRecord; firewall: Verdict }
  | ({ type: "done" } & TurnResponse)
  | ProblemEvent;

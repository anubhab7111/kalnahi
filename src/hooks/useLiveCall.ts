"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PrismScores } from "@/domain/firewall";
import type { SupportedLanguage } from "@/domain/languages";
import type { ComputedUiPolicy } from "@/domain/policyEngine";
import { postJson, requestEvents } from "@/lib/api";
import { playAudioResponse, stopAudio, type SpokenLine } from "@/lib/audio";
import { written } from "@/lib/events";
import type { TurnEvent, TurnRecord, Verdict } from "@/lib/turnEvents";
import type { VoiceClip } from "./useRecorder";

export type CallPhase =
  | "connecting"
  | "idle"
  | "listening"
  | "checking"
  | "thinking"
  | "speaking"
  | "waiting"
  | "ended";

export type RepMode = "ai_rep_sim" | "human_mic";
export type Decision = "BLOCK_AND_DEFLECT" | "TAKE_OVER" | "APPROVE_ONCE";

export type { Verdict };

export interface CallTurn extends TurnRecord {
  /** KalNahi's voice for this line, so that it can be played again. */
  voice?: SpokenLine;
  /** Time from the end of the rep's line to KalNahi's answer. */
  latencyMs?: number;
}

interface StartResponse {
  callId: string;
  language: SupportedLanguage;
  openingTurn: TurnRecord;
  voice: SpokenLine | null;
  uiPolicy: ComputedUiPolicy;
  mockMode: boolean;
}

interface ResolveResponse {
  agentTurn: TurnRecord | null;
  voice: SpokenLine | null;
  adaptation: { uiPolicy: ComputedUiPolicy; reason: string };
}

export interface CallOutcome {
  outcomeSummary: string;
  nextAction: string;
}

const CALM: PrismScores = {
  sensitiveDataRequest: 0.02,
  financialCommitment: 0.04,
  retentionStall: 0.05,
  coercionOrUrgency: 0.02,
  deviceControl: 0.02,
  goalAlignment: 0.95,
  confidence: 0.96,
};

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

/** One guarded call: turn-taking, what Prism decided, KalNahi's voice, and the saved outcome. */
export function useLiveCall(taskId: string) {
  const [callId, setCallId] = useState<string | null>(null);
  const [language, setLanguage] = useState<SupportedLanguage>("hinglish");
  const [repLanguage, setRepLanguage] = useState<SupportedLanguage>("hinglish");
  /** Set once someone picks it. Until then the other side speaks the language of the call. */
  const pickedRepLanguage = useRef<SupportedLanguage | null>(null);
  const [mode, setMode] = useState<RepMode>("ai_rep_sim");
  const [policy, setPolicy] = useState<ComputedUiPolicy | null>(null);
  const [turns, setTurns] = useState<CallTurn[]>([]);
  /** The other side's words while they are still being said. */
  const [hearing, setHearing] = useState("");
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [pending, setPending] = useState<Verdict | null>(null);
  const [learned, setLearned] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<CallOutcome | null>(null);
  const [working, setWorking] = useState<"connecting" | "listening" | "checking" | "thinking" | null>("connecting");
  const [speaking, setSpeaking] = useState(false);
  /** The turn whose sound the browser held back until someone taps. */
  const [heldTurnId, setHeldTurnId] = useState<string | null>(null);
  /** This browser has no voice for the language, so the call is text only. */
  const [voiceless, setVoiceless] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** This call follows the script. On a live site that can happen in the middle of it, when the credits run out. */
  const [scripted, setScripted] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const started = useRef(false);

  const speak = useCallback(async (turnId: string, line: SpokenLine) => {
    setHeldTurnId(null);
    setSpeaking(true);
    const result = await playAudioResponse(line, () => setSpeaking(false));
    if (result === "blocked") setHeldTurnId(turnId);
    if (result !== "stopped") setVoiceless(result === "unavailable");
  }, []);

  const start = useCallback(
    async (nextLanguage?: SupportedLanguage, nextMode: RepMode = "ai_rep_sim") => {
      stopAudio();
      setWorking("connecting");
      setError(null);
      setOutcome(null);
      setPending(null);
      setVerdict(null);
      setLearned(null);
      setTurns([]);
      try {
        const call = await postJson<StartResponse>("/api/calls", {
          taskId,
          mode: nextMode,
          language: nextLanguage,
          repLanguage: pickedRepLanguage.current ?? undefined,
        });
        setCallId(call.callId);
        setLanguage(call.language);
        setRepLanguage(pickedRepLanguage.current ?? call.language);
        setPolicy(call.uiPolicy);
        setScripted(call.mockMode);
        setTurns([{ ...call.openingTurn, voice: call.voice ?? undefined }]);
        setStartedAt(Date.now());
        if (call.voice) void speak(call.openingTurn.id, call.voice);
      } catch (err) {
        setError(messageOf(err, "The call didn't connect. Try again."));
      } finally {
        setWorking(null);
      }
    },
    [taskId, speak]
  );

  useEffect(() => {
    if (!started.current) {
      started.current = true;
      void start();
    }
    return stopAudio;
  }, [start]);

  /** The other side says something: simulated, typed, or spoken into the microphone. */
  async function repSpeaks(input: { simulate: true } | { text: string } | { clip: VoiceClip }) {
    if (!callId || working || pending || outcome) return false;
    stopAudio();
    setError(null);
    setLearned(null);
    setWorking("listening");
    const sentAt = performance.now();
    try {
      let body: BodyInit;
      if ("clip" in input) {
        const form = new FormData();
        form.append("audio", input.clip.blob, input.clip.fileName);
        form.append("repLanguage", repLanguage);
        body = form;
      } else {
        body = JSON.stringify({ ...("text" in input ? { repText: input.text } : { autoSimulateRep: true }), repLanguage });
      }
      const headers: HeadersInit = "clip" in input ? {} : { "Content-Type": "application/json" };

      // Their line and Prism's verdict are on the screen before KalNahi has thought of an answer.
      let shown = false;
      const hear = (theirs: Pick<Extract<TurnEvent, { type: "verdict" }>, "repTurn" | "firewall">) => {
        if (shown) return;
        shown = true;
        setHearing("");
        setTurns((prev) => [...prev, theirs.repTurn]);
        setVerdict(theirs.firewall);
      };
      const turn = await requestEvents<TurnEvent>(`/api/calls/${callId}/turn`, { method: "POST", headers, body }, (event) => {
        if (event.type === "write") setHearing((rep) => written({ rep }, event).rep ?? "");
        else if (event.type === "stage") setWorking(event.stage);
        else hear(event);
      });

      hear(turn);
      const reply = turn.agentTurn && {
        ...turn.agentTurn,
        voice: turn.voice ?? undefined,
        latencyMs: performance.now() - sentAt,
      };
      if (reply) setTurns((prev) => [...prev, reply]);
      setScripted(turn.mockMode);
      setPending(turn.firewall.action !== "ALLOW" && turn.firewall.eventId ? turn.firewall : null);
      if (reply && turn.voice) void speak(reply.id, turn.voice);
      return true;
    } catch (err) {
      setError(messageOf(err, "That line didn't go through. Try again."));
      return false;
    } finally {
      setHearing("");
      setWorking(null);
    }
  }

  async function decide(decision: Decision) {
    if (!callId || !pending || working) return;
    setError(null);
    setWorking("thinking");
    try {
      const res = await postJson<ResolveResponse>(`/api/calls/${callId}/firewall/${pending.eventId}/resolve`, {
        decision,
        repLanguage,
      });
      setPending(null);
      setVerdict(null);
      setLearned(res.adaptation.reason);
      setPolicy(res.adaptation.uiPolicy);
      if (res.agentTurn) {
        const turn: CallTurn = { ...res.agentTurn, voice: res.voice ?? undefined };
        setTurns((prev) => [...prev, turn]);
        if (res.voice) void speak(turn.id, res.voice);
      }
    } catch (err) {
      setError(messageOf(err, "Your answer wasn't saved. Try again."));
    } finally {
      setWorking(null);
    }
  }

  async function end() {
    if (!callId || working || outcome) return;
    stopAudio();
    setError(null);
    setWorking("thinking");
    try {
      setOutcome(await postJson<CallOutcome>(`/api/calls/${callId}/end`, {}));
      setPending(null);
    } catch (err) {
      setError(messageOf(err, "The call wasn't saved. Try ending it again."));
    } finally {
      setWorking(null);
    }
  }

  const phase: CallPhase = outcome ? "ended" : (working ?? (pending ? "waiting" : speaking ? "speaking" : "idle"));

  return {
    phase,
    language,
    repLanguage,
    chooseRepLanguage: (next: SupportedLanguage) => {
      pickedRepLanguage.current = next;
      setRepLanguage(next);
    },
    mode,
    setMode,
    policy,
    turns,
    hearing,
    scores: verdict?.scores ?? CALM,
    verdict,
    pending,
    learned,
    outcome,
    heldTurnId,
    voiceless,
    error,
    setError,
    scripted,
    startedAt,
    connected: callId !== null,
    start,
    repSpeaks,
    decide,
    end,
    replay: (turn: CallTurn) => turn.voice && void speak(turn.id, turn.voice),
  };
}

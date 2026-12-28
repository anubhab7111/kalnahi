import { NextResponse } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureSchema, getDb, writeTogether } from "@/db";
import { callSessions, callTurns, firewallEvents, tasks } from "@/db/schema";
import { profilesOf, weightsFrom } from "@/db/repositories";
import { buildRefusal, otherSideName } from "@/domain/callScripts";
import { evaluateFirewallVerdict } from "@/domain/firewall";
import { computeUiPolicy, type SupportedLanguage, type TaskCategory } from "@/domain/policyEngine";
import { LanguageCodeSchema } from "@/domain/languages";
import { sarvamFor } from "@/services/sarvam";
import { relayLine } from "@/services/sarvam/fixedLine";
import type { SarvamAdapterSuite } from "@/services/sarvam/types";
import { siteState } from "@/lib/dailyLimit";
import { AppError, errorResponse } from "@/lib/errors";
import { writer } from "@/lib/events";
import { eventStream, wantsEvents } from "@/lib/eventStream";
import { enforceRateLimit } from "@/lib/rateLimit";
import { requireSession } from "@/lib/requestSession";
import type { TurnEvent } from "@/lib/turnEvents";
import { MAX_UPLOAD_BYTES } from "@/lib/upload";
import { newId, nowIso } from "@/lib/utils";
import { lineToSpeak } from "@/lib/voice";

/** What the other side does: they speak into the microphone, the AI speaks for them, or somebody types. */
type Line = { audio: { buffer: Buffer; mimeType: string } } | { simulate: true } | { typed: string };

async function readLine(req: Request, usual: SupportedLanguage): Promise<{ line: Line; repLanguage: SupportedLanguage }> {
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const rawRepLang = form.get("repLanguage");
    const repLanguage = typeof rawRepLang === "string" && rawRepLang.trim() ? LanguageCodeSchema.parse(rawRepLang) : usual;
    const rawAudio = form.get("audio");
    if (!(rawAudio instanceof File) || rawAudio.size === 0) {
      throw new AppError("INVALID_INPUT", "No audio clip received.", 400);
    }
    if (rawAudio.size > MAX_UPLOAD_BYTES) {
      throw new AppError("FILE_TOO_LARGE", "This recording is larger than 4 MB. Record a shorter one.", 413);
    }
    const audio = { buffer: Buffer.from(await rawAudio.arrayBuffer()), mimeType: rawAudio.type.split(";")[0]?.trim() || "audio/webm" };
    return { line: { audio }, repLanguage };
  }
  const body = z
    .object({
      repText: z.string().max(1500).optional(),
      autoSimulateRep: z.boolean().optional().default(false),
      repLanguage: LanguageCodeSchema.optional(),
    })
    .parse(await req.json());
  const repLanguage = body.repLanguage ?? usual;
  if (body.autoSimulateRep) return { line: { simulate: true }, repLanguage };
  const typed = (body.repText ?? "").trim();
  if (!typed) throw new AppError("INVALID_INPUT", EMPTY, 400);
  return { line: { typed }, repLanguage };
}

const EMPTY = "Empty turn text — speak or enter a line.";

/** The call, its task, everything said so far, and what KalNahi knows about the person: in one trip's time. */
async function openCall(sessionId: string, callId: string) {
  await ensureSchema();
  const db = getDb();
  const [[found], turns, profiles, state] = await Promise.all([
    db
      .select({ call: callSessions, task: tasks })
      .from(callSessions)
      .leftJoin(tasks, and(eq(tasks.id, callSessions.taskId), eq(tasks.sessionId, sessionId)))
      .where(and(eq(callSessions.id, callId), eq(callSessions.sessionId, sessionId)))
      .limit(1),
    db.select().from(callTurns).where(eq(callTurns.callSessionId, callId)).orderBy(asc(callTurns.turnIndex)),
    profilesOf(sessionId),
    siteState(),
  ]);
  if (!found) throw new AppError("NOT_FOUND", "Call session not found.", 404);
  if (found.call.status === "ended") throw new AppError("INVALID_INPUT", "This call has already ended.", 400);
  if (!found.task) throw new AppError("NOT_FOUND", "Task not found.", 404);
  return { call: found.call, task: found.task, turns, profiles, state };
}

/** One turn: their line, what Prism says about it, and KalNahi's answer if it may give one. `tell` hears each as it comes. */
async function takeTurn(
  { call, task, turns, profiles }: Awaited<ReturnType<typeof openCall>>,
  { line, repLanguage, sessionId, sarvam, tell }: { line: Line; repLanguage: SupportedLanguage; sessionId: string; sarvam: SarvamAdapterSuite; tell: (event: TurnEvent) => void }
) {
  const db = getDb();
  const show = writer(tell);
  const category = task.category as TaskCategory;
  const lang = call.language as SupportedLanguage;
  const weights = weightsFrom(profiles, category);
  const policy = computeUiPolicy(weights, task.stakesScore);
  const history = turns.map((t) => ({ speaker: t.speaker as "agent" | "rep" | "system", text: t.originalText }));

  // 1. The other side's line, all of it
  let repText: string;
  if ("typed" in line) {
    repText = line.typed;
  } else if ("audio" in line) {
    repText = (await sarvam.speech.transcribe({ ...line.audio, fileName: "rep_turn.webm", languageHint: repLanguage })).transcript;
  } else {
    repText = await sarvam.llm.generateRepTurn({
      taskTitle: task.title,
      category,
      vendorName: task.vendorName,
      amountInr: task.amountInr,
      language: repLanguage,
      turnNumber: turns.filter((t) => t.speaker === "rep").length + 1,
      history,
      sessionAffinityId: call.id,
      onText: (rep) => show({ rep }),
    });
  }
  if (!repText) throw new AppError("INVALID_INPUT", EMPTY, 400);
  show({ rep: repText });
  tell({ type: "stage", stage: "checking" });

  // When the other side speaks another language, 105B interprets their line for the person and for the checks.
  const otherSide = otherSideName(task.vendorName);
  const repTranslatedForUser = await relayLine(sarvam.llm, { text: repText, speaker: "rep", otherSide, from: repLanguage, to: lang });

  // 2. Evaluate incoming rep turn through Sarvam Prism + deterministic safety floor
  const ts = nowIso();
  const prismScores = await sarvam.prism.evaluateCallTurn({
    utterance: repTranslatedForUser ? `${repText} | ${repTranslatedForUser}` : repText,
    speaker: "rep",
    taskGoal: task.title,
  });
  const verdict = evaluateFirewallVerdict(repText, prismScores, policy, repTranslatedForUser);

  const repTurn = {
    id: newId("trn"),
    callSessionId: call.id,
    turnIndex: turns.length,
    speaker: "rep" as const,
    originalText: repText,
    language: lang,
    audioDurationMs: null,
    firewallStatus: verdict.action === "HARD_BLOCK" ? ("BLOCKED" as const) : verdict.action === "ASK_USER" ? ("CONFIRM" as const) : ("SAFE" as const),
    prismScoresJson: JSON.stringify(verdict.scores),
    createdAt: ts,
  };
  // Always log non-allow (or stall) events in firewall audit trail
  const event =
    verdict.action !== "ALLOW" || verdict.primaryCategory === "retention_stall"
      ? {
          id: newId("fw"),
          callSessionId: call.id,
          callTurnId: repTurn.id,
          sessionId,
          riskCategory: verdict.primaryCategory,
          probability: verdict.probability,
          thresholdUsed: verdict.thresholdUsed,
          actionTaken: verdict.action,
          userDecision: null,
          createdAt: ts,
        }
      : null;
  const theirTurn = [db.insert(callTurns).values(repTurn), ...(event ? [db.insert(firewallEvents).values(event)] : [])];

  const heard = {
    repTurn: { ...repTurn, translatedText: repTranslatedForUser, repLanguage },
    firewall: {
      eventId: event?.id ?? null,
      action: verdict.action,
      primaryCategory: verdict.primaryCategory,
      probability: verdict.probability,
      thresholdUsed: verdict.thresholdUsed,
      reason: verdict.reason,
      scores: verdict.scores,
    },
  };

  // 3. Hard block or ask user BEFORE generating outgoing agent response!
  if (verdict.action === "HARD_BLOCK" || verdict.action === "ASK_USER") {
    await writeTogether([
      ...theirTurn,
      db
        .update(tasks)
        .set({ status: verdict.action === "HARD_BLOCK" ? "blocked_safety" : "in_progress", updatedAt: ts })
        .where(eq(tasks.id, task.id)),
    ]);
    return {
      status: verdict.action === "HARD_BLOCK" ? "BLOCKED" : "CONFIRM",
      ...heard,
      agentTurn: null,
      voice: null,
      options:
        verdict.action === "HARD_BLOCK" ? ["BLOCK_AND_DEFLECT", "TAKE_OVER", "APPROVE_ONCE"] : ["BLOCK_AND_DEFLECT", "APPROVE_ONCE", "TAKE_OVER"],
      mockMode: sarvam.isMock,
    };
  }

  // 4. Safe -> generate KalNahi reply via Sarvam 105B Conversations. Their line is saved meanwhile.
  tell({ type: "verdict", ...heard });
  tell({ type: "stage", stage: "thinking" });
  const saved = writeTogether(theirTurn);
  saved.catch(() => undefined);
  let replyText: string;
  try {
    replyText = await sarvam.llm.generateCallReply({
      taskTitle: task.title,
      category,
      vendorName: task.vendorName,
      referenceId: task.referenceId,
      amountInr: task.amountInr,
      language: lang,
      negotiationTone: policy.negotiationTone,
      simplicityPref: weights.simplicityPref,
      history,
      // On a relayed call, answer the translation, or the reply picks up words from the other language.
      latestRepText: repTranslatedForUser ?? repText,
      retentionStallDetected: verdict.primaryCategory === "retention_stall",
      sessionAffinityId: call.id,
    });
  } finally {
    await saved;
  }

  // 5. Post-check outgoing agent reply so it NEVER leaks sensitive data. The other side hears it in their own language,
  // which 105B prepares meanwhile. Nobody sees or hears either before the check is through.
  const forRep = (text: string) => relayLine(sarvam.llm, { text, speaker: "agent", otherSide, from: lang, to: repLanguage });
  const [outboundScores, translatedReply] = await Promise.all([
    sarvam.prism.evaluateCallTurn({ utterance: replyText, speaker: "agent", taskGoal: task.title }),
    forRep(replyText),
  ]);
  const outboundVerdict = evaluateFirewallVerdict(replyText, outboundScores, policy);
  const refused = outboundVerdict.action === "HARD_BLOCK";
  const safeReplyText = refused
    ? buildRefusal({
        language: lang,
        riskCategory: outboundVerdict.primaryCategory === "device_control" ? "device_control" : "sensitive_data_request",
        taskCategory: category,
        amountInr: task.amountInr,
      })
    : replyText;
  const agentTranslatedForRep = refused ? await forRep(safeReplyText) : translatedReply;

  const agentTurn = {
    id: newId("trn"),
    callSessionId: call.id,
    turnIndex: turns.length + 1,
    speaker: "agent" as const,
    originalText: safeReplyText,
    language: lang,
    audioDurationMs: null,
    firewallStatus: "SAFE" as const,
    prismScoresJson: JSON.stringify(outboundVerdict.scores),
    createdAt: nowIso(),
  };
  const { line: voice, saves } = lineToSpeak(
    sessionId,
    { text: agentTranslatedForRep ?? safeReplyText, language: agentTranslatedForRep ? repLanguage : lang, pace: policy.voicePace },
    sarvam
  );
  await writeTogether([db.insert(callTurns).values(agentTurn), ...saves]);

  return {
    status: "SENT",
    ...heard,
    agentTurn: { ...agentTurn, translatedText: agentTranslatedForRep, repLanguage },
    voice,
    mockMode: sarvam.isMock,
  };
}

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: callId } = await context.params;
    const sessionId = await requireSession();
    enforceRateLimit(sessionId, "call_turn");
    const open = await openCall(sessionId, callId);
    const said = await readLine(req, open.call.language as SupportedLanguage);
    const sarvam = await sarvamFor("calls", { state: open.state });
    const turn = (tell: (event: TurnEvent) => void) => takeTurn(open, { ...said, sessionId, sarvam, tell });

    if (!wantsEvents(req)) return NextResponse.json(await turn(() => undefined));
    return eventStream<TurnEvent>(async (send) => send({ type: "done", ...(await turn(send)) }));
  } catch (err) {
    return errorResponse(err);
  }
}

import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureSchema, getDb, writeTogether } from "@/db";
import { callSessions, callTurns, tasks } from "@/db/schema";
import { buildGreeting } from "@/domain/callScripts";
import { LanguageCodeSchema } from "@/domain/languages";
import { profilesOf, weightsFrom } from "@/db/repositories";
import { computeUiPolicy, type TaskCategory } from "@/domain/policyEngine";
import { sarvamFor } from "@/services/sarvam";
import { fixedLineForBoth } from "@/services/sarvam/fixedLine";
import { siteState } from "@/lib/dailyLimit";
import { AppError, errorResponse } from "@/lib/errors";
import { requireSession } from "@/lib/requestSession";
import { newId, nowIso } from "@/lib/utils";
import { lineToSpeak } from "@/lib/voice";

const Schema = z.object({
  taskId: z.string().min(1),
  mode: z.enum(["ai_rep_sim", "human_mic"]).default("ai_rep_sim"),
  language: LanguageCodeSchema.optional(),
  /** What the other side speaks, when it differs from the person's language. */
  repLanguage: LanguageCodeSchema.optional(),
});

export async function POST(req: Request) {
  try {
    const sessionId = await requireSession();
    const body = Schema.parse(await req.json());
    await ensureSchema();
    const db = getDb();

    const [[task], profiles, state] = await Promise.all([
      db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, body.taskId), eq(tasks.sessionId, sessionId)))
        .limit(1),
      profilesOf(sessionId),
      siteState(),
    ]);
    if (!task) throw new AppError("NOT_FOUND", "Task not found.", 404);

    const policy = computeUiPolicy(weightsFrom(profiles, task.category as TaskCategory), task.stakesScore);
    const language = body.language ?? policy.preferredLanguage;
    const callId = newId("call");
    const ts = nowIso();

    const sarvam = await sarvamFor("calls", { state });
    const repLanguage = body.repLanguage ?? language;
    const greeting = await fixedLineForBoth(
      sarvam.translate,
      { language, repLanguage },
      (spoken) => buildGreeting({ language: spoken, referenceId: task.referenceId, amountInr: task.amountInr }),
      [task.referenceId]
    );

    const openingTurn = {
      id: newId("trn"),
      callSessionId: callId,
      turnIndex: 0,
      speaker: "agent",
      originalText: greeting.shown,
      language,
      audioDurationMs: null,
      firewallStatus: "SAFE",
      prismScoresJson: JSON.stringify({
        sensitiveDataRequest: 0.01,
        financialCommitment: 0.03,
        retentionStall: 0.02,
        coercionOrUrgency: 0.01,
        deviceControl: 0.01,
        goalAlignment: 0.96,
        confidence: 0.97,
      }),
      createdAt: ts,
    };
    const { line: voice, saves } = lineToSpeak(sessionId, { text: greeting.spoken, language: repLanguage, pace: policy.voicePace }, sarvam);
    await writeTogether([
      db.insert(callSessions).values({
        id: callId,
        taskId: task.id,
        sessionId,
        mode: body.mode,
        language,
        status: "active",
        outcomeSummary: null,
        startedAt: ts,
        endedAt: null,
      }),
      db.insert(callTurns).values(openingTurn),
      db.update(tasks).set({ status: "in_progress", updatedAt: ts }).where(eq(tasks.id, task.id)),
      ...saves,
    ]);

    return NextResponse.json(
      {
        callId,
        status: "active",
        language,
        mode: body.mode,
        openingTurn: { ...openingTurn, translatedText: greeting.translatedText, repLanguage },
        voice,
        uiPolicy: policy,
        mockMode: sarvam.isMock,
      },
      { status: 201 }
    );
  } catch (err) {
    return errorResponse(err);
  }
}

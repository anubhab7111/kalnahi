import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, ensureSchema } from "@/db";
import { drafts, tasks } from "@/db/schema";
import { LanguageCodeSchema } from "@/domain/languages";
import { profilesOf, recordFeedbackAndAdapt, weightsFrom } from "@/db/repositories";
import { sarvamFor } from "@/services/sarvam";
import type { DraftProgress } from "@/services/sarvam/types";
import { siteState } from "@/lib/dailyLimit";
import { AppError, errorResponse } from "@/lib/errors";
import { writer } from "@/lib/events";
import { eventStream, wantsEvents } from "@/lib/eventStream";
import { enforceRateLimit } from "@/lib/rateLimit";
import { requireSession } from "@/lib/requestSession";
import type { RewriteEvent } from "@/lib/rewriteEvents";
import { newId, nowIso } from "@/lib/utils";
import type { TaskCategory } from "@/domain/policyEngine";

const Schema = z.object({
  channel: z.enum(["email", "whatsapp", "formal_letter"]).default("email"),
  language: LanguageCodeSchema.default("hinglish"),
  tone: z.enum(["collaborative", "balanced", "firm"]).optional(),
});

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const sessionId = await requireSession();
    enforceRateLimit(sessionId, "draft");
    const body = Schema.parse(await req.json());
    await ensureSchema();
    const db = getDb();

    const [[task], profiles, [current], state] = await Promise.all([
      db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, id), eq(tasks.sessionId, sessionId)))
        .limit(1),
      profilesOf(sessionId),
      db.select({ body: drafts.body }).from(drafts).where(eq(drafts.taskId, id)).orderBy(desc(drafts.createdAt)).limit(1),
      siteState(),
    ]);
    if (!task) throw new AppError("NOT_FOUND", "Task not found.", 404);

    const category = task.category as TaskCategory;
    const weights = weightsFrom(profiles, category);
    const tone = body.tone ?? (weights.assertivenessPref >= 0.68 ? "firm" : weights.assertivenessPref <= 0.38 ? "collaborative" : "balanced");
    const sarvam = await sarvamFor("messages", { state });

    const rewrite = async (onProgress?: DraftProgress) => {
      const { subject, body: message } = await sarvam.llm.generateDraft({
        taskTitle: task.title,
        category,
        vendorName: task.vendorName,
        referenceId: task.referenceId,
        amountInr: task.amountInr,
        channel: body.channel,
        language: body.language,
        tone,
        simplicityPref: weights.simplicityPref,
        contextSummary: task.originalInputText,
        currentMessage: current?.body ?? null,
        ...(onProgress && { onProgress }),
      });
      const draft = {
        id: newId("drf"),
        taskId: task.id,
        channel: body.channel,
        language: body.language,
        tone,
        subject,
        body: message,
        originalBody: message,
        wasUserEdited: 0,
        createdAt: nowIso(),
      };
      await db.insert(drafts).values(draft);
      if (body.language !== weights.preferredLanguage) {
        await recordFeedbackAndAdapt({ sessionId, taskId: id, category, signalType: "language_switched", language: body.language });
      }
      return { draft };
    };

    if (!wantsEvents(req)) return NextResponse.json(await rewrite(), { status: 201 });
    return eventStream<RewriteEvent>(async (send) => {
      const show = writer(send);
      send({ type: "done", ...(await rewrite((message) => show({ body: message.body }))) });
    });
  } catch (err) {
    return errorResponse(err);
  }
}

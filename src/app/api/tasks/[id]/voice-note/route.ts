import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { ensureSchema, getDb } from "@/db";
import { spokenLines, tasks } from "@/db/schema";
import { LanguageCodeSchema } from "@/domain/languages";
import type { TaskCategory } from "@/domain/policyEngine";
import { mayBeSaid, partToSay, type VoiceNote } from "@/domain/voiceNote";
import { AppError, errorResponse } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rateLimit";
import { requireSession } from "@/lib/requestSession";
import { newId, nowIso } from "@/lib/utils";
import { sarvamFor } from "@/services/sarvam";

const Schema = z.object({
  /** What the box says now, with changes that weren't saved. */
  message: z.string().max(6000),
  language: LanguageCodeSchema,
  /** The language of the person, who has to know what the note says. */
  speaks: LanguageCodeSchema,
  speaker: z.enum(["woman", "man"]).nullable().default(null),
});

const NOTHING_TO_SAY = "There's nothing in this message to say aloud. KalNahi leaves out codes, links and long numbers. Send it as text.";
const NEVER_SAID =
  "KalNahi won't say this in a copied voice. It may ask for what is owed to you, such as a deposit, but never for other money, a code, an app or a link. Scams with copied voices do that. You can still send the message as text.";
const NOT_CHECKED = "KalNahi couldn't check this note just now. Try again in a moment.";

/** Turns the message into words to say, and shows them before anybody records anything. `/api/voice-notes/[id]` says them. */
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const sessionId = await requireSession();
    enforceRateLimit(sessionId, "voice-note");
    const { message, language, speaks, speaker } = Schema.parse(await req.json());
    await ensureSchema();
    const db = getDb();
    const [task] = await db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, id), eq(tasks.sessionId, sessionId)))
      .limit(1);
    if (!task) throw new AppError("NOT_FOUND", "Task not found.", 404);

    const { words: toSay, leftOut } = partToSay(message, task.referenceId);
    if (!toSay) throw new AppError("INVALID_INPUT", NOTHING_TO_SAY, 422);

    const { voiceNote, isMock } = await sarvamFor("messages");
    const about = { category: task.category as TaskCategory, vendorName: task.vendorName, amountInr: task.amountInr };
    const words = await voiceNote.write({ message: toSay, language, speaker, task: about });
    const [meaning, said] = await Promise.all([speaks === language ? null : voiceNote.translate({ words, language: speaks, task: about }), voiceNote.spell({ words, language })]);

    const risks = await Promise.all([words, ...(meaning ? [meaning] : [])].map((text) => voiceNote.judge(text)));
    if (risks.some(({ money, risky }) => Number.isNaN(money + risky))) throw new AppError("SARVAM_UPSTREAM_ERROR", NOT_CHECKED, 502, true);
    if (!risks.every(mayBeSaid)) throw new AppError("INVALID_INPUT", NEVER_SAID, 422);

    // Only these words can be said later. If the browser sent them with the recording, anything could be put in anybody's mouth.
    const noteId = isMock ? null : newId("note");
    if (noteId) await db.insert(spokenLines).values({ id: noteId, sessionId, text: said.words, language: said.language, pace: 1, createdAt: nowIso() });
    return NextResponse.json({ id: noteId, words, meaning, leftOut } satisfies VoiceNote);
  } catch (err) {
    return errorResponse(err);
  }
}

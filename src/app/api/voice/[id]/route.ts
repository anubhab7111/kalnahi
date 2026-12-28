import { and, eq } from "drizzle-orm";
import { getDb, ensureSchema } from "@/db";
import { spokenLines } from "@/db/schema";
import type { SupportedLanguage } from "@/domain/languages";
import { siteState } from "@/lib/dailyLimit";
import { AppError, errorResponse } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rateLimit";
import { requireSession } from "@/lib/requestSession";
import { voicesIn } from "@/lib/voice";
import { sarvamFor } from "@/services/sarvam";

/** The voice for one line that KalNahi has already shown, streamed while Bulbul is still speaking. */
export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const sessionId = await requireSession();
    enforceRateLimit(sessionId, "voice");
    await ensureSchema();
    const [[line], state] = await Promise.all([
      getDb()
        .select()
        .from(spokenLines)
        .where(and(eq(spokenLines.id, id), eq(spokenLines.sessionId, sessionId)))
        .limit(1),
      siteState(),
    ]);
    if (!line) throw new AppError("NOT_FOUND", "This line isn't here any more.", 404);

    const { speech } = await sarvamFor("voices", { take: voicesIn(line.text), state });
    const sound = await speech.stream({ text: line.text, language: line.language as SupportedLanguage, pace: line.pace, signal: req.signal });
    // Nothing to play: the browser reads the line with its own voice.
    if (!sound) return new Response(null, { status: 204 });
    return new Response(sound, {
      // The same line always sounds the same, so playing it again shouldn't cost anything.
      headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400, immutable" },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

import { and, eq } from "drizzle-orm";
import { ensureSchema, getDb } from "@/db";
import { spokenLines } from "@/db/schema";
import { amountsAloud } from "@/domain/amountsAloud";
import { LanguageCodeSchema, type SupportedLanguage } from "@/domain/languages";
import { endsLike, gavePermission, namesEveryAmount, saysTheNote, wholeNote } from "@/domain/voiceNote";
import { CLIP_RATE, firstWords, fromWav, toWav } from "@/lib/clip";
import { AppError, errorResponse } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { enforceRateLimit } from "@/lib/rateLimit";
import { requireSession } from "@/lib/requestSession";
import { sarvamFor } from "@/services/sarvam";
import type { Sound } from "@/services/sarvam/types";

/** Saaras takes 30 seconds, and the page stops the recording before that. */
const MOST_SECONDS = 28;

const NOT_USABLE = "KalNahi couldn't use this recording. Record the lines once more.";
const NOT_READ = "KalNahi didn't hear the lines. Read them aloud from the first word to the last, in a quiet place.";
const NOT_RIGHT = "Your voice didn't come out right. Record the lines once more, close to the phone, or send the message as text.";

const wav = (samples: Int16Array): Sound => ({ bytes: toWav(samples), mimeType: "audio/wav", seconds: samples.length / CLIP_RATE });

/**
 * Says a note in the person's own voice. They have read the permission aloud, and the same recording gives the voice, so
 * nobody's voice is copied without having said so. The recording isn't saved.
 */
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const sessionId = await requireSession();
    enforceRateLimit(sessionId, "voice-note");
    const form = await req.formData().catch(() => null);
    const file = form?.get("recording");
    const reads = LanguageCodeSchema.safeParse(form?.get("language")).data;
    const recording = file instanceof Blob ? fromWav(new Uint8Array(await file.arrayBuffer())) : null;
    if (!recording || !reads || recording.length > MOST_SECONDS * CLIP_RATE) throw new AppError("INVALID_INPUT", NOT_USABLE, 400);

    await ensureSchema();
    const [note] = await getDb()
      .select()
      .from(spokenLines)
      .where(and(eq(spokenLines.id, id), eq(spokenLines.sessionId, sessionId)))
      .limit(1);
    // The table also holds the recaps, and those can say anything that the browser asked for.
    if (!note || !id.startsWith("note_")) throw new AppError("NOT_FOUND", "This voice note isn't here any more. Write it again.", 404);

    const { voiceNote } = await sarvamFor("voiceNotes");
    if (!gavePermission(await voiceNote.hear({ sound: wav(recording), language: reads }), reads)) throw new AppError("INVALID_INPUT", NOT_READ, 422);

    const language = note.language as SupportedLanguage;
    const voice = wav(firstWords(recording));
    const words = amountsAloud(wholeNote(note.text, language), language);
    for (let attempt = 1; attempt <= 2; attempt++) {
      const sound = await voiceNote.say({ words, language, voice });
      // A copied voice now and then says something else, and the person may not know the language.
      const heard = await voiceNote.hear({ sound, language });
      // Now and then Saaras writes an amount in words, and only in English can KalNahi read them.
      const right =
        saysTheNote(heard, note.text, language) &&
        (namesEveryAmount(heard, note.text) || namesEveryAmount(await voiceNote.hear({ sound, language, inEnglish: true }), note.text));
      // A stray sound at the end does no harm, and people listen to the note before they send it.
      if (right && (attempt === 2 || endsLike(heard, note.text))) {
        return new Response(sound.bytes, { headers: { "Content-Type": sound.mimeType, "Cache-Control": "no-store" } });
      }
      logger.warn("voice_note_says_something_else", { attempt, language });
    }
    throw new AppError("INVALID_INPUT", NOT_RIGHT, 422);
  } catch (err) {
    return errorResponse(err);
  }
}

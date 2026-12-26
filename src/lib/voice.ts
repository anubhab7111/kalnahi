import { createHash } from "node:crypto";
import { getDb } from "@/db";
import { spokenLines } from "@/db/schema";
import type { SupportedLanguage } from "@/domain/languages";
import type { SpokenLine } from "./audio";
import { nowIso } from "./utils";

/** Bulbul is paid by the character, so a long text counts as several voices in the day's share. */
const USUAL_LINE = 250;
export const voicesIn = (text: string) => Math.max(1, Math.ceil(text.length / USUAL_LINE));

/**
 * A line for KalNahi to speak. The words go to the browser at once, and `/api/voice/[id]` streams the voice when the
 * browser asks for it. The same line keeps its address, so the browser can play the recording that it already has.
 * In the simulation there is none, and the browser's own voice reads the text.
 */
export async function voiceFor(
  sessionId: string,
  { text, language, pace }: { text: string; language: SupportedLanguage; pace: number },
  { isMock }: { isMock: boolean }
): Promise<SpokenLine> {
  if (isMock) return { url: null, fallbackText: text, language, pace };
  const id = `vox_${createHash("sha256").update(JSON.stringify([sessionId, language, pace, text])).digest("hex").slice(0, 16)}`;
  await getDb().insert(spokenLines).values({ id, sessionId, text, language, pace, createdAt: nowIso() }).onConflictDoNothing();
  return { url: `/api/voice/${id}`, fallbackText: text, language, pace };
}

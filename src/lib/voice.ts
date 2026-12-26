import { getDb } from "@/db";
import { spokenLines } from "@/db/schema";
import type { SupportedLanguage } from "@/domain/languages";
import type { SpokenLine } from "./audio";
import { newId, nowIso } from "./utils";

/**
 * A line for KalNahi to speak. The words go to the browser at once, and `/api/voice/[id]` streams the voice when the
 * browser asks for it. In the simulation there is no recording, so the browser's own voice reads the text.
 */
export async function voiceFor(
  sessionId: string,
  { text, language, pace }: { text: string; language: SupportedLanguage; pace: number },
  { isMock }: { isMock: boolean }
): Promise<SpokenLine> {
  if (isMock) return { url: null, fallbackText: text, language, pace };
  const id = newId("vox");
  await getDb().insert(spokenLines).values({ id, sessionId, text, language, pace, createdAt: nowIso() });
  return { url: `/api/voice/${id}`, fallbackText: text, language, pace };
}

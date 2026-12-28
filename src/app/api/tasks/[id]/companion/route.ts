import { NextResponse } from "next/server";
import { z } from "zod";
import { getPolicyWeights } from "@/db/repositories";
import { companionStep } from "@/db/repositories/companionStep";
import { companionBriefing, companionGreeting, companionReplies, type CompanionFacts } from "@/domain/companion";
import type { SupportedLanguage } from "@/domain/languages";
import { computeUiPolicy, type TaskCategory } from "@/domain/policyEngine";
import type { CompanionStart } from "@/lib/companion";
import { errorResponse } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rateLimit";
import { requireSession } from "@/lib/requestSession";
import { voiceFor } from "@/lib/voice";
import { getSarvamAdapters, sarvamFor } from "@/services/sarvam";
import { fixedLine } from "@/services/sarvam/fixedLine";

const Schema = z.object({
  stepId: z.string().max(80),
  /** Whether the browser may use the microphone. Without one, a line would cost money for nothing. */
  live: z.boolean(),
});

const DEMO = "The demo has no live voice, so answer with the buttons.";
const USED_UP = "KalNahi's live voice is used up for today, so answer with the buttons.";
const NO_LINE = "The line didn't open, so answer with the buttons.";

/** Opens a live line, or says why there is none. */
async function openLine(facts: CompanionFacts, greeting: string, language: SupportedLanguage): Promise<Pick<CompanionStart, "line" | "note">> {
  const { isMock, companion } = await sarvamFor("companions");
  if (isMock) return { line: null, note: USED_UP };
  try {
    return { line: await companion.open({ greeting, briefing: companionBriefing(facts, language), language }), note: null };
  } catch {
    return { line: null, note: NO_LINE };
  }
}

/** "Do it with me": KalNahi stays on the line while somebody does the step that is next. */
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const sessionId = await requireSession();
    enforceRateLimit(sessionId, "companion");
    const { stepId, live } = Schema.parse(await req.json());
    const { task, facts } = await companionStep(sessionId, id, stepId);
    const { preferredLanguage: language, voicePace: pace } = computeUiPolicy(await getPolicyWeights(sessionId, task.category as TaskCategory), task.stakesScore);

    const sarvam = getSarvamAdapters();
    const inTheirLanguage = (script: (language: SupportedLanguage) => string) => fixedLine(sarvam.translate, language, script);
    const aloud = (text: string) => voiceFor(sessionId, { text, language, pace }, sarvam);

    const greeting = await inTheirLanguage((l) => companionGreeting(facts, l));
    const { line, note } = sarvam.isMock ? { line: null, note: DEMO } : live ? await openLine(facts, greeting, language) : { line: null, note: null };
    const reply = async (which: "opened" | "done" | "later") => aloud(await inTheirLanguage((l) => companionReplies(facts, l)[which]));
    const [first, opened, done, later] = await Promise.all([aloud(greeting), ...(line ? [] : [reply("opened"), reply("done"), reply("later")])]);

    const answer: CompanionStart = { line, note, greeting: first, replies: opened && done && later ? { opened, done, later } : null };
    return NextResponse.json(answer);
  } catch (err) {
    return errorResponse(err);
  }
}

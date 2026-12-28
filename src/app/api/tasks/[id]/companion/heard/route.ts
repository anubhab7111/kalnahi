import { NextResponse } from "next/server";
import { z } from "zod";
import { companionStep } from "@/db/repositories/companionStep";
import { hideNumbers, meaningOf, stepInWords } from "@/domain/companion";
import { errorResponse } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rateLimit";
import { requireSession } from "@/lib/requestSession";
import { getSarvamAdapters } from "@/services/sarvam";

/** The browser hides long numbers already. Prism mustn't get one either way. */
const words = z.string().transform((text) => hideNumbers(text).slice(0, 600));
const Schema = z.object({ stepId: z.string().max(80), said: words, asked: words });

/** What an answer on the line means for the step: it is done, it has to wait, or they go on. Nothing of it is saved. */
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const sessionId = await requireSession();
    enforceRateLimit(sessionId, "companion_heard");
    const { stepId, said, asked } = Schema.parse(await req.json());
    const { facts, title } = await companionStep(sessionId, id, stepId);
    const scores = await getSarvamAdapters().companion.hear({ step: stepInWords(facts, title), asked, said });
    return NextResponse.json({ meaning: meaningOf(scores) });
  } catch (err) {
    return errorResponse(err);
  }
}

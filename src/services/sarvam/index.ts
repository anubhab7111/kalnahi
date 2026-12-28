import { CANT_SEARCH } from "@/domain/contacts";
import { PAUSED, USED_UP, siteState, takeFromToday } from "@/lib/dailyLimit";
import { getEnv, type PaidKind } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { createMockSarvamAdapters } from "./mock";
import { createLiveSarvamAdapters } from "./live";
import type { SarvamAdapterSuite } from "./types";

let mockSuite: SarvamAdapterSuite | null = null;
let liveSuite: SarvamAdapterSuite | null = null;

const script = () => (mockSuite ??= createMockSarvamAdapters());

/**
 * Single MOCK_MODE switch boundary for the entire application.
 * Routes and domain services NEVER inspect process.env.MOCK_MODE directly.
 */
export function getSarvamAdapters(): SarvamAdapterSuite {
  if (getEnv().effectiveMockMode) return script();
  return (liveSuite ??= createLiveSarvamAdapters());
}

/**
 * Sarvam for something that costs credits, within today's share of the whole site.
 *
 * When nothing is left, a call goes on with the script, and `isMock` says so. A note, a rewrite, a search or a voice note gets an
 * honest answer instead: a script can't read somebody's bill, and a template that looks like a plan is worse than none (ADR-011).
 *
 * `take` is how much of the share this uses. Nothing, for what ends something that was already counted: refusing and
 * hanging up must always be possible. `state` is for whoever has already looked it up, next to something else.
 */
export async function sarvamFor(
  kind: PaidKind,
  { take = 1, state }: { take?: number; state?: Awaited<ReturnType<typeof siteState>> } = {}
): Promise<SarvamAdapterSuite> {
  const sarvam = getSarvamAdapters();
  if (sarvam.isMock) return sarvam;
  const { scripted: creditsGone } = state ?? (await siteState());
  // What the script plays is free. If it counted, the calls would stay scripted until midnight after a top-up.
  const granted = creditsGone || take === 0 || (await takeFromToday(kind, take));

  if (kind === "notes" || kind === "messages" || kind === "searches" || kind === "voiceNotes") {
    if (creditsGone) throw new AppError("SARVAM_CREDITS_EXHAUSTED", kind === "searches" ? CANT_SEARCH : PAUSED, 402);
    if (!granted) throw new AppError("DAILY_LIMIT", USED_UP[kind], 429);
    return sarvam;
  }
  return creditsGone || !granted ? script() : scriptedOnceOver(sarvam);
}

const isOver = (err: unknown) => err instanceof AppError && err.code === "SARVAM_CREDITS_EXHAUSTED";

/** A call can always be finished: once Sarvam says in the middle of it that the credits are gone, the script takes over. */
function scriptedOnceOver(live: SarvamAdapterSuite): SarvamAdapterSuite {
  let over = false;
  const or =
    <Input, Result>(ask: (input: Input) => Promise<Result>, instead: (input: Input) => Promise<Result>) =>
    async (input: Input): Promise<Result> => {
      if (!over) {
        try {
          return await ask(input);
        } catch (err) {
          if (!isOver(err)) throw err;
          over = true;
        }
      }
      return instead(input);
    };
  const { llm, prism, speech, translate } = script();
  return {
    ...live,
    get isMock() {
      return over;
    },
    llm: {
      ...live.llm,
      generateRepTurn: or(live.llm.generateRepTurn, llm.generateRepTurn),
      generateCallReply: or(live.llm.generateCallReply, llm.generateCallReply),
      interpretLine: or(live.llm.interpretLine, llm.interpretLine),
      summarizeCallOutcome: or(live.llm.summarizeCallOutcome, llm.summarizeCallOutcome),
    },
    prism: { ...live.prism, evaluateCallTurn: or(live.prism.evaluateCallTurn, prism.evaluateCallTurn) },
    translate: { translateText: or(live.translate.translateText, translate.translateText) },
    speech: {
      stream: or(live.speech.stream, speech.stream),
      // The script can't hear, and a line that it made up would pass for the person's own.
      transcribe: async (input) => {
        try {
          return await live.speech.transcribe(input);
        } catch (err) {
          if (!isOver(err)) throw err;
          throw new AppError("SARVAM_CREDITS_EXHAUSTED", "KalNahi can't hear you any more, because it can't use its Sarvam credits right now. Type the line instead.", 402);
        }
      },
    },
  };
}

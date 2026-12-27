import { and, eq, gt, lt, or, sql } from "drizzle-orm";
import { ensureSchema, getDb } from "@/db";
import { dailyUsage } from "@/db/schema";
import { getEnv, type PaidKind } from "./env";
import { logger } from "./logger";
import { indiaDay, nowIso } from "./utils";

/**
 * Every visitor is paid for from one purse of Sarvam credits. The limit per person (`rateLimit.ts`) can't protect it,
 * because a new visitor is free to come. So the whole site has a share for each day, counted in the database.
 */

const OUT_OF_CREDITS = "out_of_credits";
/** After Sarvam says that the credits are gone, live services rest this long. Somebody may top up. */
const REST_MS = 15 * 60_000;

const STILL_WORKS = "The samples and their practice calls still work.";
export const PAUSED = `New notes and rewrites are paused, because KalNahi can't use its Sarvam credits right now. ${STILL_WORKS}`;
/** For the demo and for a site without credits alike. */
export const CANT_SEARCH = "KalNahi can't search the web right now. Look for a contact on your bill, or on the company's own website.";
export const USED_UP = {
  notes: `KalNahi has read all the new notes it can for today. Try again tomorrow. ${STILL_WORKS}`,
  messages: "KalNahi has done all the rewrites and second opinions it can for today. Try again tomorrow.",
  searches: "KalNahi has done all the web searches it can for today. Try again tomorrow, or look for a contact on your bill.",
};

/** Takes from today's share. False when nothing is left. The database counts, so it's right on many servers at once. */
export async function takeFromToday(kind: PaidKind, amount = 1): Promise<boolean> {
  const limit = getEnv().dailyLimits[kind];
  if (limit === 0) return false;
  await ensureSchema();
  const updatedAt = nowIso();
  const taken = await getDb()
    .insert(dailyUsage)
    .values({ day: indiaDay(), kind, used: amount, updatedAt })
    .onConflictDoUpdate({
      target: [dailyUsage.day, dailyUsage.kind],
      set: { used: sql`${dailyUsage.used} + ${amount}`, updatedAt },
      setWhere: lt(dailyUsage.used, limit),
    })
    .returning({ used: dailyUsage.used });
  return taken.length > 0;
}

/** Remembers for the whole site that Sarvam refused to go on. */
export async function noteCreditsGone(): Promise<void> {
  try {
    await ensureSchema();
    const updatedAt = nowIso();
    await getDb()
      .insert(dailyUsage)
      .values({ day: indiaDay(), kind: OUT_OF_CREDITS, used: 1, updatedAt })
      .onConflictDoUpdate({ target: [dailyUsage.day, dailyUsage.kind], set: { updatedAt } });
  } catch (err) {
    logger.warn("credits_gone_not_saved", { error: err instanceof Error ? err.message : "unknown" });
  }
}

/** Is everything scripted for now, and what should people read before they type a note? */
export async function siteState(): Promise<{ scripted: boolean; paused: string | null }> {
  const { effectiveMockMode, dailyLimits } = getEnv();
  if (effectiveMockMode) return { scripted: true, paused: null };
  await ensureSchema();
  const rows = await getDb()
    .select({ kind: dailyUsage.kind, used: dailyUsage.used })
    .from(dailyUsage)
    .where(
      or(
        and(eq(dailyUsage.kind, OUT_OF_CREDITS), gt(dailyUsage.updatedAt, new Date(Date.now() - REST_MS).toISOString())),
        and(eq(dailyUsage.kind, "notes"), eq(dailyUsage.day, indiaDay()))
      )
    );
  if (rows.some((r) => r.kind === OUT_OF_CREDITS)) return { scripted: true, paused: PAUSED };
  const notes = rows.find((r) => r.kind === "notes")?.used ?? 0;
  return { scripted: false, paused: notes >= dailyLimits.notes ? USED_UP.notes : null };
}

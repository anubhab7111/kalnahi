import { z } from "zod";
import { sameCompany } from "@/domain/sameCompany";
import type { DraftGenerationResult, ParsedDocumentResult, TaskDecompositionResult } from "../types";

/**
 * The shapes KalNahi needs back from Sarvam 105B. They are strict about what a page can't do without, such as a
 * title, a step and a message, and they repair the rest: one odd field shouldn't cost the person the whole plan.
 */

type Shape<T> = z.ZodType<T, z.ZodTypeDef, unknown>;

const text = z.string().trim().min(1);

/** Models write "null" or "N/A" as often as they leave a field empty. */
const optionalText = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .transform((v) => (/^(null|none|n\/a|unknown)?$/i.test(v) ? null : v))
  .nullable()
  .catch(null);

/** 1899, "1,899" and "₹1,899.00" are all the same amount. */
const rupees = z
  .union([z.number(), z.string().transform((v) => Number(v.match(/\d[\d,]*(?:\.\d+)?/)?.[0].replace(/,/g, "") ?? NaN))])
  .refine((n) => Number.isFinite(n) && n > 0)
  .nullable()
  .catch(null);

/** The calendar day only. A time or zone made up by the model could move a deadline to the next day. */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}/)
  .transform((v) => new Date(v.slice(0, 10)))
  .refine((d) => !Number.isNaN(d.getTime()))
  .transform((d) => d.toISOString())
  .nullable()
  .catch(null);

const score = (max: number, fallback: number) =>
  z.coerce
    .number()
    .catch(fallback)
    .transform((n) => Math.max(0, Math.min(max, n)));

const link = z.object({
  sourceTempKey: text,
  targetTempKey: text,
  relationType: z.enum(["depends_on", "shares_entity", "same_vendor", "follow_up_for"]).catch("shares_entity"),
  sharedWords: optionalText,
});

/** A message is sent as it is, so one with a blank such as [Your Name] or [accept / reject] is no use. */
const complete = (s: string | null) => !/\[[^\]]+\]/.test(s ?? "");
/** KalNahi doesn't know the person's name. "You" is what it calls them, so 105B signs with that now and then. */
const unsigned = (s: string) => s.replace(/\s*\n\s*\[[^\]\n]+\]\s*$/, "").replace(/(?:\s*\n\s*|,[ \t]+)(?:you|your name)[.,]?\s*$/i, "");
const message = z.object({ subject: optionalText.refine(complete).catch(null), body: text.transform(unsigned).refine(complete) });

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, " ");

const task = z.object({
  tempKey: z.string().catch(""),
  title: text,
  category: z.enum(["refund_dispute", "notice_decoder", "booking_followup", "health_admin", "general"]).catch("general"),
  priorityScore: score(100, 50).transform(Math.round),
  stakesScore: score(1, 0.4),
  dueWords: optionalText,
  dueBefore: z.boolean().catch(false),
  dueWeekday: optionalText,
  /** The day that is named, or only the month: "2027-03-15" or "2027-03". */
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}/)
    .transform((v) => v.slice(0, 10))
    .nullable()
    .catch(null),
  vendorName: optionalText,
  referenceId: optionalText,
  amountInr: rupees,
  steps: z
    .array(
      z.object({
        title: text,
        descriptionPlain: z.string().trim().catch(""),
        stepType: z.enum(["review_doc", "send_draft", "make_call", "confirm_outcome", "reminder"]).catch("review_doc"),
      })
    )
    .min(1),
  memorySummary: z.string().trim().catch(""),
  nextAction: z.string().trim().catch(""),
  spokenScript: z.string().trim().catch(""),
  /** Some tasks need no message, such as paying a bill. */
  draft: message
    .extend({ channel: z.enum(["email", "whatsapp", "formal_letter"]).catch("email") })
    .nullable()
    .catch(null),
});

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/**
 * The last day that is still in time. 105B reads a deadline well but can't count: on a Saturday it took "by Friday"
 * for the day before, and "before March" for 31 March. So it only says what the words name, and this counts.
 * "Before 28 December" on a bill that is due on the 28th is that last day (`printed`), and not the day before.
 */
function lastDayInTime(
  { dueWords, dueBefore, dueWeekday, dueDate }: Pick<z.output<typeof task>, "dueWords" | "dueBefore" | "dueWeekday" | "dueDate">,
  printed?: string | null
) {
  const today = new Date(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()));
  const weekday = WEEKDAYS.indexOf(dueWeekday?.toLowerCase() ?? "");
  let named = new Date(dueDate?.length === 7 ? `${dueDate}-01` : (dueDate ?? NaN));
  // In December it took "before February" for the February that had passed.
  if (named.getTime() < today.getTime() - 183 * DAY_MS) named.setUTCFullYear(named.getUTCFullYear() + 1);
  let lasts = dueDate?.length === 7 ? new Date(Date.UTC(named.getUTCFullYear(), named.getUTCMonth() + 1, 0)) : named;

  // "Friday 15 January" says which Friday. Without a date, it's the next one.
  const saysWhich = /\d/.test(dueWords ?? "") && named >= today && named.getUTCDay() === weekday;
  if (weekday >= 0 && !saysWhich) {
    named = lasts = new Date(today.getTime() + ((weekday - today.getUTCDay() + 7) % 7 || 7) * DAY_MS);
  }
  if (Number.isNaN(named.getTime())) return null;
  const isPrinted = named.toISOString().slice(0, 10) === printed?.slice(0, 10);
  return (dueBefore && !isPrinted ? new Date(named.getTime() - DAY_MS) : lasts).toISOString();
}

/**
 * A plan made from this note and document. Left to itself, 105B gives almost every task a deadline, and any two
 * tasks a reason to belong together, so it has to quote the words that say so. Without real words, both are dropped.
 */
export const planFrom = (source: string, printed?: string | null): Shape<TaskDecompositionResult> => {
  const named = (words: string | null) => words !== null && squash(source).includes(squash(words));
  const plan = z.object({
    tasks: z
      .array(
        task.transform(({ dueWords, dueBefore, dueWeekday, dueDate, ...t }) => {
          const memorySummary = t.memorySummary || t.title;
          const nextAction = t.nextAction || (t.steps[0]?.title ?? t.title);
          return {
            ...t,
            dueDate: named(dueWords) ? lastDayInTime({ dueWords, dueBefore, dueWeekday, dueDate }, printed) : null,
            memorySummary,
            nextAction,
            spokenScript: t.spokenScript || `${memorySummary} ${nextAction}`,
          };
        })
      )
      .min(1)
      .transform((tasks) => tasks.slice(0, 3)),
    links: z
      .array(z.unknown())
      .catch([])
      .transform((links) => links.flatMap((l) => link.safeParse(l).data ?? [])),
  });
  return plan.transform(({ tasks, links }) => {
    const company = (tempKey: string) => tasks.find((t) => t.tempKey === tempKey)?.vendorName ?? null;
    return {
      tasks,
      links: links.map(({ relationType, sharedWords, ...pair }): TaskDecompositionResult["links"][number] => {
        if (sameCompany(company(pair.sourceTempKey), company(pair.targetTempKey))) return { ...pair, relationType: "same_vendor", sharedEntity: {} };
        if (!named(sharedWords)) return { ...pair, relationType: "shares_entity", sharedEntity: {} };
        return { ...pair, relationType, sharedEntity: { contextNote: `Both are about “${sharedWords}”` } };
      }),
    };
  });
};

export const MESSAGE: Shape<DraftGenerationResult> = message;

/** A rewrite keeps the brackets that the message already has, so refusing them would refuse every answer. */
export const rewriteOf = (current: string): Shape<DraftGenerationResult> =>
  complete(current) ? message : z.object({ subject: optionalText, body: text });

export const CALL_SUMMARY: Shape<{ outcomeSummary: string }> = z.object({ outcomeSummary: text });

const ZERO = /^\D*0+(?:\.0+)?$/;

/**
 * Something wrong on a paper, with the rupees or the last day that it's about. 105B likes a full list, and pads it
 * with "the bill is unpaid" and "the discharge summary costs ₹0.00". What costs nothing is left out.
 */
const problem = z
  .object({ rupees: z.unknown(), lastDay: day, problem: text })
  .transform((flag) => (rupees.parse(flag.rupees) !== null || (flag.lastDay && !ZERO.test(String(flag.rupees))) ? flag.problem : null));

/** Only these make offers. On a bill 105B makes one up: "if you pay, you lose the right to complain". */
const CAN_OFFER: ReadonlySet<string> = new Set(["notice", "insurance", "general"]);

export const DOCUMENT_FACTS: Shape<Omit<ParsedDocumentResult, "rawTextPreview">> = z
  .object({
    docType: z.enum(["bill", "notice", "receipt", "medical", "insurance", "general"]).catch("general"),
    vendorName: optionalText,
    referenceId: optionalText,
    toPay: rupees,
    paidOrClaimed: rupees,
    dueDate: day,
    // The page prints these as text, so a nested list or a missing value is left out.
    extractedFields: z
      .record(z.unknown())
      .catch({})
      .transform((fields) =>
        Object.fromEntries(
          Object.entries(fields).flatMap(([name, value]): Array<[string, string]> => {
            const shown = optionalText.parse(value);
            return shown === null ? [] : [[name, shown]];
          })
        )
      ),
    redFlags: z
      .array(z.unknown())
      .catch([])
      .transform((flags) => flags.flatMap((flag) => problem.safeParse(flag).data ?? []).slice(0, 4)),
    whatItIs: text,
    whatToCheck: optionalText,
    lostByAgreeing: optionalText,
    ocrConfidence: score(1, 0),
  })
  .transform(({ toPay, paidOrClaimed, whatItIs, whatToCheck, lostByAgreeing, ...facts }) => {
    // Left to itself, the summary repeats the sender: "You must accept the voucher within 3 days."
    const next = (CAN_OFFER.has(facts.docType) && lostByAgreeing) || whatToCheck;
    return { ...facts, amountInr: toPay ?? paidOrClaimed, plainSummary: next ? `${whatItIs} ${next}` : whatItIs };
  });

import { createHash } from "node:crypto";
import { and, eq, lte } from "drizzle-orm";
import { ensureSchema, getDb } from "@/db";
import { companySearches } from "@/db/schema";
import type { CompanyQuestion, CompanySearch } from "@/domain/contacts";
import { companyKey } from "@/domain/sameCompany";
import { indiaDay, nowIso, parseJson } from "@/lib/utils";
import type { SearchTicket } from "@/services/sarvam/types";

/**
 * What KalNahi found out about where companies read their mail. It's the same for everybody, so one search serves all.
 * A row belongs to nobody, and it doesn't hold the name, because that could be a private person's.
 */

const DAY_MS = 86_400_000;
/** How long each state counts. A search that takes longer than two minutes won't end any more. */
const LASTS_MS = { searching: 2 * 60_000, found: 7 * DAY_MS, nothing: DAY_MS };

type Row = typeof companySearches.$inferSelect;

const idOf = ({ company, purpose }: CompanyQuestion) => createHash("sha256").update(`${purpose}:${companyKey(company)}`).digest("hex");
const until = (status: keyof typeof LASTS_MS) => new Date(Date.now() + LASTS_MS[status]).toISOString();

/** Null when it counts no longer. */
export function searchFrom(row: Row | null): CompanySearch | null {
  if (!row || row.expiresAt <= nowIso()) return null;
  if (row.status === "searching") return { status: "searching" };
  const checkedOn = indiaDay(new Date(row.updatedAt));
  return row.status === "found" ? { status: "found", pages: parseJson<string[]>(row.pagesJson, []), checkedOn } : { status: "nothing", checkedOn };
}

export const ticketFrom = (row: Row | null): SearchTicket | null =>
  row?.conversationId && row.responseId ? { conversationId: row.conversationId, responseId: row.responseId } : null;

/** Also one that has run out, because its question may still be open at Sarvam. */
export async function readSearch(question: CompanyQuestion): Promise<Row | null> {
  await ensureSchema();
  const rows = await getDb().select().from(companySearches).where(eq(companySearches.id, idOf(question)));
  return rows[0] ?? null;
}

/** True for one caller only, so that a company is never searched for twice at the same time. */
export async function claimSearch(question: CompanyQuestion): Promise<boolean> {
  const now = nowIso();
  const fresh = { status: "searching" as const, conversationId: null, responseId: null, pagesJson: "[]", updatedAt: now, expiresAt: until("searching") };
  const won = await getDb()
    .insert(companySearches)
    .values({ id: idOf(question), ...fresh })
    .onConflictDoUpdate({ target: companySearches.id, set: fresh, setWhere: lte(companySearches.expiresAt, now) })
    .returning({ id: companySearches.id });
  return won.length > 0;
}

export async function keepTicket(question: CompanyQuestion, ticket: SearchTicket): Promise<void> {
  await getDb().update(companySearches).set(ticket).where(eq(companySearches.id, idOf(question)));
}

/** Only while this very search is still open: somebody who asked at the same moment may have the answer already. */
const stillOpen = (question: CompanyQuestion, ticket: SearchTicket) =>
  and(eq(companySearches.id, idOf(question)), eq(companySearches.conversationId, ticket.conversationId));

export async function keepResult(question: CompanyQuestion, ticket: SearchTicket, pages: string[]): Promise<void> {
  const status = pages.length > 0 ? "found" : "nothing";
  await getDb()
    .update(companySearches)
    .set({ status, conversationId: null, responseId: null, pagesJson: JSON.stringify(pages), updatedAt: nowIso(), expiresAt: until(status) })
    .where(stillOpen(question, ticket));
}

/** Without a ticket it's the search that this caller claimed and couldn't start. */
export async function dropSearch(question: CompanyQuestion, ticket?: SearchTicket): Promise<void> {
  await getDb()
    .delete(companySearches)
    .where(ticket ? stillOpen(question, ticket) : eq(companySearches.id, idOf(question)));
}

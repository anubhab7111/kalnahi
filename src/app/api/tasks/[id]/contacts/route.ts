import { NextResponse } from "next/server";
import { claimSearch, dropSearch, keepResult, keepTicket, readSearch, searchFrom, ticketFrom } from "@/db/repositories/companySearches";
import { getTask } from "@/db/repositories";
import { ownPages, questionAbout, type CompanyQuestion, type CompanySearch } from "@/domain/contacts";
import { AppError, errorResponse } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rateLimit";
import { requireSession } from "@/lib/requestSession";
import { getSarvamAdapters, sarvamFor } from "@/services/sarvam";

const answer = (search: CompanySearch | null) => NextResponse.json({ search });

async function questionFor(sessionId: string, taskId: string): Promise<CompanyQuestion> {
  const task = await getTask(sessionId, taskId);
  if (!task) throw new AppError("NOT_FOUND", "Task not found.", 404);
  const question = questionAbout(task);
  if (!question) throw new AppError("INVALID_INPUT", "There is nothing to look up for this task.", 400);
  return question;
}

/** Starts looking for the company's own page, unless somebody has asked before. */
export async function POST(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const sessionId = await requireSession();
    enforceRateLimit(sessionId, "company_search");
    const question = await questionFor(sessionId, id);

    const before = await readSearch(question);
    const known = searchFrom(before);
    if (known) return answer(known);
    if (await claimSearch(question)) {
      try {
        const { companySearch } = await sarvamFor("searches");
        const abandoned = ticketFrom(before);
        if (abandoned) await companySearch.forget(abandoned);
        await keepTicket(question, await companySearch.start(question));
      } catch (err) {
        await dropSearch(question);
        throw err;
      }
    }
    return answer({ status: "searching" });
  } catch (err) {
    return errorResponse(err);
  }
}

/** How far the search is. Null when it came to nothing and can be started again. */
export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const sessionId = await requireSession();
    const question = await questionFor(sessionId, id);
    const row = await readSearch(question);
    const search = searchFrom(row);
    const ticket = ticketFrom(row);
    if (!ticket) return answer(search);

    const { companySearch } = getSarvamAdapters();
    let over = search === null;
    const seen = await companySearch.answer(ticket).catch((err: unknown) => {
      over ||= !(err instanceof AppError && err.retryable);
      return null;
    });
    if (!seen && !over) return answer(search);

    if (seen) await keepResult(question, ticket, ownPages(question.company, seen.picked, seen.results));
    else await dropSearch(question, ticket);
    await companySearch.forget(ticket);
    return answer(searchFrom(await readSearch(question)));
  } catch (err) {
    return errorResponse(err);
  }
}

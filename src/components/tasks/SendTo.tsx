"use client";

import { useEffect, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { button } from "@/components/ui/button";
import { Notice } from "@/components/ui/Notice";
import { CANT_SEARCH, questionAbout, recipientFor, type CompanyContact, type CompanyQuestion, type CompanySearch } from "@/domain/contacts";
import { postJson, request } from "@/lib/api";
import { formatDay, shortLink, siteOf, whose } from "@/lib/utils";

const DIDNT_WORK = "The search didn't work this time. Try again.";
const LOOK_AGAIN_MS = 3_000;
/** The server gives up after two minutes. */
const PATIENCE_MS = 125_000;

/**
 * The search for a company's own page. Lives in the page, because the message starts afresh after every rewrite.
 * `known` is what the server had when the task was opened.
 */
export function useCompanySearch(taskId: string, known: CompanySearch | null) {
  const [found, setFound] = useState<CompanySearch | null>();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const search = found === undefined ? known : found;
  const searching = search?.status === "searching";
  const url = `/api/tasks/${taskId}/contacts`;

  useEffect(() => {
    if (!searching) return;
    let left = false;
    const end = (result: CompanySearch | null) => {
      setFound(result);
      if (!result) setError(DIDNT_WORK);
    };
    void (async () => {
      const giveUp = Date.now() + PATIENCE_MS;
      while (Date.now() < giveUp) {
        await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
        if (left) return;
        // A question that got lost on the way is asked again.
        const answer = await request<{ search: CompanySearch | null }>(url).catch(() => null);
        if (left) return;
        if (answer && answer.search?.status !== "searching") return end(answer.search);
      }
      end(null);
    })();
    return () => {
      left = true;
    };
  }, [searching, url]);

  async function start() {
    setStarting(true);
    setError(null);
    try {
      setFound((await postJson<{ search: CompanySearch | null }>(url, {})).search);
    } catch (err) {
      setError(err instanceof Error ? err.message : DIDNT_WORK);
    } finally {
      setStarting(false);
    }
  }

  return { search: searching ? null : search, looking: starting || searching, error, start };
}

interface SendToProps {
  task: { vendorName: string | null; category: string };
  /** A made-up task. Its message must not reach a real desk. */
  sample: boolean;
  /** False in the demo and without credits. */
  canSearch: boolean;
  state: ReturnType<typeof useCompanySearch>;
}

/** Who the message goes to: from KalNahi's own list, or a page that an agent found. */
export function SendTo({ task, sample, canSearch, state }: SendToProps) {
  const contact = recipientFor(task);
  const question = questionAbout(task);
  if (!contact && !question) return null;
  return (
    <section aria-labelledby="send-to-title">
      <p id="send-to-title" className="text-ink-2">
        {contact?.phone && !contact.email ? "Call" : "Send to"}
      </p>
      {contact ? <Known contact={contact} sample={sample} /> : question && <Unknown question={question} canSearch={canSearch} state={state} />}
    </section>
  );
}

const strong = "text-lg font-bold [overflow-wrap:anywhere]";

function PageLink({ page, children }: { page: string; children: React.ReactNode }) {
  return (
    <a href={page} target="_blank" rel="noopener noreferrer" className="font-semibold underline decoration-2 underline-offset-4 hover:decoration-board-deep">
      {children}
    </a>
  );
}

function Known({ contact, sample }: { contact: CompanyContact; sample: boolean }) {
  const { name, reader, email, phone, phoneNote, page, checkedOn } = contact;
  const source = <PageLink page={page}>{siteOf(page)}</PageLink>;
  if (!email && !phone) {
    return (
      <>
        <p className={strong}>{whose(name)} own page</p>
        <p className="max-w-prose text-ink-2">
          KalNahi has no address for them that it could check
          {sample ? <>, only their page on {source}. This is a sample, so please don&apos;t send it. Real people read it.</> : <>. Paste the message on {source}.</>}
        </p>
      </>
    );
  }
  return (
    <>
      <p className={strong}>
        {email ?? (
          <a href={`tel:${phone}`} className="underline decoration-2 underline-offset-4">
            {phone}
          </a>
        )}
      </p>
      <p className="max-w-prose text-ink-2">
        {email ? `The ${reader} at ${name} reads it. The address is on ` : `${name} takes complaints by phone${phoneNote ? `, ${phoneNote}` : ""}. Use the message as your notes. The number is on `}
        {source}.{checkedOn && ` KalNahi checked it on ${formatDay(checkedOn, true)}.`}
        {email && sample && " This is a sample, so KalNahi leaves the address out when you open the email. Real people read it."}
      </p>
    </>
  );
}

function Unknown({ question: { company, purpose }, canSearch, state: { search, looking, error, start } }: { question: CompanyQuestion } & Pick<SendToProps, "canSearch" | "state">) {
  return (
    <>
      <div aria-live="polite">
        {looking ? (
          <p className="flex max-w-prose items-start gap-2">
            <Loader2 className="mt-1 size-5 shrink-0 animate-spin" aria-hidden="true" />
            Looking for {whose(company)} own page. This can take half a minute.
          </p>
        ) : search?.status === "found" ? (
          <>
            <ul>
              {search.pages.map((page) => (
                <li key={page} className={strong}>
                  <PageLink page={page}>{shortLink(page)}</PageLink>
                </li>
              ))}
            </ul>
            <p className="mt-1 max-w-prose text-ink-2">
              Sarvam&apos;s AI agent found this on the web on {formatDay(search.checkedOn, true)}. Nobody at KalNahi has checked it, so make sure it&apos;s really{" "}
              {whose(company)} site before you write there. Never give an OTP or PIN on it.
            </p>
          </>
        ) : search?.status === "nothing" ? (
          <p className="max-w-prose">
            Sarvam&apos;s AI agent looked on {formatDay(search.checkedOn, true)} and found no page that is surely {whose(company)} own. Look for a contact on your
            bill or receipt.
          </p>
        ) : (
          <p className="max-w-prose">
            KalNahi doesn&apos;t know where {company} takes {purpose === "booking" ? "bookings" : "complaints"}.{" "}
            {canSearch
              ? `Sarvam's AI agent can look for their own page on the web. It learns the name “${company}” and that you have ${purpose === "booking" ? "a booking to change" : "a complaint"}, and nothing else.`
              : CANT_SEARCH}
          </p>
        )}
        {error && !looking && (
          <Notice tone="stop" className="mt-3">
            {error}
          </Notice>
        )}
      </div>
      {!search && !looking && canSearch && (
        <button type="button" onClick={() => void start()} className={button("quiet", "md", "mt-3")}>
          <Search className="size-5" aria-hidden="true" />
          Find their page
        </button>
      )}
    </>
  );
}

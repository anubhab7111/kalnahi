import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { CANT_SEARCH } from "@/domain/contacts";
import { noteCreditsGone } from "@/lib/dailyLimit";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import type { SarvamAdapterSuite, SearchTicket } from "../types";

/** Agents (Sarvam Cowork) have a home and a way to sign in of their own. */
const HOME = "https://chat.sarvamclaw.sarvam.ai";

/** Everything the agent is. It gets a company's name from us and reads the open web, so it may do nothing else. */
const DEFINITION = {
  instructions: `You find the web page where a customer in India can write to a company. You get the company's name and whether the customer has a complaint or a booking to change. You get nothing else, and you don't ask.
Search the web once or twice, then answer.
Put up to 2 addresses in pages, best first. For a complaint: the company's own page for complaints or its grievance officer, or else its own contact page. For a booking: the company's own contact page.
Leave out pages for investors, sellers, partners and job seekers, and the privacy policy: its officer only deals with personal data.
Only pages on the company's own website count. Never a directory, a review or complaint site, a site that lists customer care numbers, a social network or a news article.
Only use addresses that appeared in your search results. Copy them letter for letter.
Set found to false and leave pages empty if you don't find the company itself, if several businesses have this name and you can't tell which one is meant, or if it's the name of a private person. A company with a similar name doesn't count.`,
  settings: {
    version: 1,
    model: "sarvam-105b",
    reasoning: "low",
    output_schema: {
      type: "object",
      properties: { found: { type: "boolean" }, pages: { type: "array", items: { type: "string" } } },
      required: ["found", "pages"],
      additionalProperties: false,
    },
    builtin_tools: { web_search: true, sandbox: false, code_mode: false, todo: false, schedules: false, clarify: false, subagents: false },
    limits: { max_turns: 6, max_tool_calls_per_turn: 4, max_tokens_per_turn: 120_000 },
  },
};

/** The name carries the definition, so an app with other instructions makes an agent of its own instead of changing this one. */
const NAME = `kalnahi-company-pages-${createHash("sha256").update(JSON.stringify(DEFINITION)).digest("hex").slice(0, 8)}`;

const MANY = 100;

const failed = (retryable: boolean) => new AppError("SARVAM_UPSTREAM_ERROR", "The search didn't work this time. Try again.", 502, retryable);

/**
 * Apart from `sarvamFetch`, because a refusal means less here: a key that may not use agents can still do everything else.
 * Only empty credits stop the rest of the site.
 */
async function ask<T>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${HOME}${path}`, {
      method,
      headers: { Authorization: `Bearer ${getEnv().SARVAM_API_KEY}`, "X-Panja-Origin": "managed_agents", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Asking how far it is can be done again soon. Starting it can't.
      signal: AbortSignal.timeout(method === "GET" ? 8_000 : 15_000),
    });
  } catch (err) {
    logger.error("sarvam_agent_unreachable", { path, error: err instanceof Error ? err.message : "unknown" });
    throw failed(true);
  }
  const answer: unknown = await res.json().catch(() => null);
  if (res.ok) return answer as T;

  const { error } = (answer ?? {}) as { error?: { code?: string; details?: Array<{ reason?: string }> } };
  const reason = error?.details?.[0]?.reason;
  if (reason === "NO_CHANGES") return null as T;
  logger.error("sarvam_agent_error", { path, status: res.status, code: error?.code, reason });
  if (res.status === 402 || error?.code === "CHAT_BALANCE_EXHAUSTED") {
    await noteCreditsGone();
    throw new AppError("SARVAM_CREDITS_EXHAUSTED", CANT_SEARCH, 402);
  }
  throw failed(res.status === 429 || res.status >= 500);
}

const AGENTS = z.object({
  data: z.array(z.object({ id: z.string(), name: z.string().nullish(), isOwnedByMe: z.boolean().nullish(), versionState: z.string().nullish() })),
  hasMore: z.boolean().nullish(),
});

/** Finds the app's own agent, or makes it. So it always belongs to the key that the site uses, and nobody has to set one up. */
async function findAgent(): Promise<string> {
  for (let offset = 0; ; offset += MANY) {
    // If the list can't be read, this stops here. Otherwise every search would make another agent.
    const page = AGENTS.safeParse(await ask("GET", `/v2/agents?limit=${MANY}&offset=${offset}`));
    if (!page.success) throw failed(false);
    const ours = page.data.data.find((agent) => agent.name === NAME && agent.isOwnedByMe !== false);
    // One that somebody paused stays paused: asking it fails, and that is what they wanted.
    if (ours) return ours.versionState === "not_live" ? goLive(ours.id) : ours.id;
    if (!page.data.hasMore) break;
  }
  const { id } = await ask<{ id: string }>("POST", "/v2/agents", { name: NAME, ...DEFINITION });
  return goLive(id);
}

async function goLive(id: string): Promise<string> {
  await ask("POST", `/v2/agents/${id}/versions`, { note: "Made by KalNahi" });
  await ask("POST", `/v2/agents/${id}/deploy`, {});
  return id;
}

let agent: Promise<string> | null = null;

const TURN = z.object({
  structuredOutput: z.object({ found: z.boolean(), pages: z.array(z.string()) }),
  output: z.array(z.object({ parts: z.array(z.unknown()).nullish() })).nullish(),
});
const SEARCH = z.object({ type: z.literal("dynamic-tool"), toolName: z.literal("web_search"), output: z.object({ results: z.array(z.object({ url: z.string() })) }) });

const turnPath = ({ conversationId, responseId }: SearchTicket) => `/v1/conversations/${conversationId}/responses/${responseId}`;

export const companySearch: SarvamAdapterSuite["companySearch"] = {
  async start({ company, purpose }) {
    try {
      const agentId = await (agent ??= findAgent());
      const { id: conversationId } = await ask<{ id: string }>("POST", "/v1/conversations", { agentId });
      const { responseId } = await ask<{ responseId: string }>("POST", "/v1/responses", {
        id: conversationId,
        agentId,
        stream: false,
        message: {
          id: randomUUID(),
          role: "user",
          parts: [{ type: "text", text: `Company: ${company}\nThe customer has: ${purpose === "booking" ? "a booking to change" : "a complaint"}` }],
        },
      });
      return { conversationId, responseId };
    } catch (err) {
      // It may have been deleted at Sarvam. The next search looks again.
      agent = null;
      throw err;
    }
  },

  async answer(ticket) {
    const { status } = await ask<{ status: string }>("GET", `${turnPath(ticket)}/status`);
    if (status === "in_progress") return null;
    const turn = TURN.safeParse(status === "completed" ? await ask("GET", turnPath(ticket)) : null);
    if (!turn.success) {
      logger.error("sarvam_agent_no_answer", { status });
      throw failed(false);
    }
    const { found, pages } = turn.data.structuredOutput;
    const results = (turn.data.output ?? []).flatMap((message) =>
      (message.parts ?? []).flatMap((part) => {
        const search = SEARCH.safeParse(part);
        return search.success ? search.data.output.results.map((result) => result.url) : [];
      })
    );
    return { picked: found ? pages : [], results };
  },

  async forget({ conversationId }) {
    await ask("DELETE", `/v1/conversations/${conversationId}`).catch(() => undefined);
  },
};

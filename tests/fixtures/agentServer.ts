import { randomUUID } from "node:crypto";

/** What the agent says about one question. `results` is what its web search really brought back. */
export interface AgentAnswer {
  status?: "in_progress" | "requires_action" | "completed" | "failed" | "stopped";
  found?: boolean;
  pages?: string[];
  results?: string[];
  /** Why there is no structured answer, as when a limit ended it. */
  skipped?: string;
}

interface Agent {
  id: string;
  name: string;
  isOwnedByMe: boolean;
  versionState: "live" | "paused" | "not_live";
  saved: boolean;
  definition: Record<string, unknown>;
}

const problem = (status: number, code: string, reason?: string) => Response.json({ error: { code, message: code, statusCode: status, details: reason ? [{ reason }] : [] } }, { status });

/** Stands in for Sarvam's agent service and keeps to its documentation. Other addresses go to `elsewhere`. */
export class AgentServer {
  agents: Agent[] = [];
  /** Open conversations, with what was asked in each. */
  conversations = new Map<string, { agentId: string; question: string }>();
  asked: string[] = [];
  requests: string[] = [];
  answer: AgentAnswer = { found: false };
  /** Answer a request differently, for example to break it. */
  instead: (method: string, path: string) => Response | null | Promise<Response | null> = () => null;

  addAgent(name: string, more: Partial<Agent> = {}): Agent {
    const agent: Agent = { id: `agent-${this.agents.length + 1}`, name, isOwnedByMe: true, versionState: "live", saved: true, definition: {}, ...more };
    this.agents.push(agent);
    return agent;
  }

  /** Forgets the questions, but not the agents, as a new day would. */
  newDay() {
    this.conversations.clear();
    this.asked = [];
    this.requests = [];
    this.answer = { found: false };
    this.instead = () => null;
  }

  fetch = async (address: string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(address);
    const method = init.method ?? "GET";
    const headers = new Headers(init.headers);
    this.requests.push(`${method} ${url.pathname}`);
    const changed = await this.instead(method, url.pathname);
    if (changed) return changed;
    if (headers.get("authorization") !== "Bearer test-key" || headers.get("x-panja-origin") !== "managed_agents") return problem(401, "CHAT_UNAUTHORIZED");
    const body = JSON.parse(String(init.body ?? "{}")) as { id: string; agentId: string; name: string; message: { parts: Array<{ text: string }> } };
    const [, , kind, id, , turn, last] = url.pathname.split("/");

    if (kind === "agents") return this.agentRequest(method, url, id, url.pathname.split("/")[4], body);
    if (kind === "conversations" && method === "POST") {
      const agent = this.agents.find((a) => a.id === body.agentId);
      if (!agent) return problem(404, "CHAT_NOT_FOUND");
      if (agent.versionState !== "live") return problem(409, "CHAT_CONFLICT", "AGENT_NOT_DEPLOYED");
      const conversation = randomUUID();
      this.conversations.set(conversation, { agentId: agent.id, question: "" });
      return Response.json({ id: conversation }, { status: 201 });
    }
    if (kind === "responses" && method === "POST") {
      const conversation = this.conversations.get(body.id);
      if (!conversation) return problem(404, "CHAT_NOT_FOUND");
      conversation.question = body.message.parts.map((p) => p.text).join("\n");
      this.asked.push(conversation.question);
      return Response.json({ responseId: "turn-1" }, { status: 202 });
    }
    if (!id || !this.conversations.has(id)) return problem(404, "CHAT_NOT_FOUND");
    if (method === "DELETE") {
      this.conversations.delete(id);
      return new Response(null, { status: 204 });
    }
    if (!turn) return problem(404, "CHAT_NOT_FOUND");
    const { status = "completed", found = false, pages = [], results = [], skipped = null } = this.answer;
    if (last === "status") return Response.json({ status });
    return Response.json({
      responseId: turn,
      status,
      structuredOutput: status === "completed" && !skipped ? { found, pages } : null,
      outputSkipped: skipped,
      output: [
        { id: "m1", role: "user", parts: [{ type: "text", text: "…" }] },
        {
          id: turn,
          role: "assistant",
          parts: [
            { type: "reasoning", text: "Call 98765 43210 for a quick refund." },
            { type: "dynamic-tool", toolName: "web_search", state: "output-available", input: { query: "…" }, output: { results: results.map((address, i) => ({ cite_id: String(i), title: "…", url: address, highlights: [] })) } },
            { type: "dynamic-tool", toolName: "web_search", state: "output-error", input: { query: "…" }, errorText: "timed out" },
            { type: "dynamic-tool", toolName: "final_answer", state: "output-available", input: { found, pages }, output: { ok: true } },
          ],
        },
      ],
    });
  };

  private agentRequest(method: string, url: URL, id: string | undefined, action: string | undefined, body: { name: string }): Response {
    if (method === "GET" && !id) {
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 20);
      return Response.json({
        data: this.agents.slice(offset, offset + limit).map(({ id, name, isOwnedByMe, versionState }) => ({ id, name, isOwnedByMe, versionState })),
        total: this.agents.length,
        hasMore: offset + limit < this.agents.length,
      });
    }
    if (method === "POST" && !id) {
      const { id: created } = this.addAgent(body.name, { versionState: "not_live", saved: false, definition: body });
      return Response.json({ id: created, name: body.name }, { status: 201 });
    }
    const agent = this.agents.find((a) => a.id === id);
    if (!agent) return problem(404, "CHAT_NOT_FOUND");
    if (action === "versions") {
      if (agent.saved) return problem(409, "CHAT_CONFLICT", "NO_CHANGES");
      agent.saved = true;
      return Response.json({ version: 1 }, { status: 201 });
    }
    if (action === "deploy" && agent.saved) {
      agent.versionState = "live";
      return Response.json({ liveVersion: 1 });
    }
    return problem(422, "CHAT_VALIDATION");
  }
}

import { randomUUID } from "node:crypto";
import { LANGUAGE_NAMES } from "@/domain/languages";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import type { SarvamAdapterSuite } from "../types";
import { askPrism } from "./prism";

const PATIENCE_MS = 6000;

/**
 * The voice agent that keeps people company (docs/voice-agent.md). The browser talks to Sarvam directly, over an address
 * that is signed for one conversation. All that the agent knows goes out with the first message, because a session can't
 * be told anything later: text doesn't reach the agent, and a changed variable ends the call.
 */
export const companion: SarvamAdapterSuite["companion"] = {
  async open({ greeting, briefing, language }) {
    const agent = getEnv().voiceAgent;
    if (!agent) throw new AppError("SARVAM_UPSTREAM_ERROR", "There is no live voice here.", 502);
    // Not through `sarvamFetch`. This is another key, so a refusal says nothing about the rest of the site.
    const res = await fetch(`${agent.baseUrl}/orgs/${agent.orgId}/workspaces/${agent.workspaceId}/apps/${agent.appId}/url?interaction_type=call`, {
      headers: { "X-API-Key": agent.apiKey },
      signal: AbortSignal.timeout(PATIENCE_MS),
    }).catch(() => null);
    const { url } = (res?.ok ? await res.json().catch(() => ({})) : {}) as { url?: string };
    if (!url) {
      logger.error("voice_line_refused", { status: res?.status ?? 0 });
      throw new AppError("SARVAM_UPSTREAM_ERROR", "The line didn't open.", 502, true);
    }

    const address = new URL(url);
    const caller = {
      // Sarvam keeps the recording, so the name says nothing about who it was.
      user_identifier: `kalnahi-${randomUUID()}`,
      user_identifier_type: "custom",
      input_sample_rate: "16000",
      output_sample_rate: "16000",
      interaction_type: "call",
    };
    for (const [name, value] of Object.entries(caller)) address.searchParams.set(name, value);
    return {
      address: address.href,
      hello: {
        type: "client.action.interaction_start",
        origin: "client",
        timestamp: Date.now() / 1000,
        agent_variables: { briefing },
        initial_language_name: language === "hinglish" ? "Hindi" : LANGUAGE_NAMES[language],
        initial_bot_message: greeting,
      },
    };
  },

  /** "Send it!" and "sent it" are one syllable apart in Hindi. The wording comes from 310 scored answers (ADR-024). */
  hear({ step, asked, said }) {
    return askPrism(`The step: ${step} | KalNahi said: ${asked} | The person answered: ${said}`, {
      done: "Does the person say that they have finished the step themselves? It doesn't count if they ask KalNahi to do it, ask whether it is done, are still doing it, are going to do it, or have had enough of it.",
      later:
        "Does the person not want to do the step now, for example because they want to do it tomorrow or later, have no time, or say no? It doesn't count if they want to do it now instead of tomorrow, ask for a moment, are afraid, or ask KalNahi to do it for them.",
    });
  },
};

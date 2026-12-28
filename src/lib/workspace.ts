import { getWorkspaceData } from "@/db/repositories";
import { siteState } from "./dailyLimit";
import { getEnv } from "./env";

/** All that the start page shows. */
export async function workspaceFor(sessionId: string) {
  const [data, { scripted, paused }] = await Promise.all([getWorkspaceData(sessionId), siteState()]);
  return { mockMode: scripted, paused, liveKeyConfigured: getEnv().isLiveSarvamConfigured, ...data };
}

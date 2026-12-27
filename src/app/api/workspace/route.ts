import { NextResponse } from "next/server";
import { getWorkspaceData } from "@/db/repositories";
import { siteState } from "@/lib/dailyLimit";
import { getEnv } from "@/lib/env";
import { errorResponse } from "@/lib/errors";
import { getOrCreateSession } from "@/lib/requestSession";
import { attachSessionCookie } from "@/lib/session";

export async function GET() {
  try {
    const { sessionId, isNew } = await getOrCreateSession(true);
    const [data, { scripted, paused }] = await Promise.all([getWorkspaceData(sessionId), siteState()]);

    const res = NextResponse.json({
      mockMode: scripted,
      paused,
      liveKeyConfigured: getEnv().isLiveSarvamConfigured,
      ...data,
    });
    return isNew ? attachSessionCookie(res, sessionId) : res;
  } catch (err) {
    return errorResponse(err);
  }
}

import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/errors";
import { getOrCreateSession } from "@/lib/requestSession";
import { attachSessionCookie } from "@/lib/session";
import { workspaceFor } from "@/lib/workspace";

export async function GET() {
  try {
    const { sessionId, isNew } = await getOrCreateSession(true);
    const res = NextResponse.json(await workspaceFor(sessionId));
    return isNew ? attachSessionCookie(res, sessionId) : res;
  } catch (err) {
    return errorResponse(err);
  }
}

import { NextResponse } from "next/server";
import { ensureSchema } from "@/db";
import { siteState } from "@/lib/dailyLimit";
import { getEnv } from "@/lib/env";

export async function GET() {
  try {
    await ensureSchema();
    const { isLiveSarvamConfigured, voiceAgent } = getEnv();
    const { scripted } = await siteState();
    return NextResponse.json({
      ok: true,
      mockMode: scripted,
      /** Whether "Do it with me" is there: with a live voice, or with the script. */
      companion: scripted || voiceAgent !== null,
      liveKeyConfigured: isLiveSarvamConfigured,
      dbReady: true,
      version: "0.1.0",
    });
  } catch {
    return NextResponse.json(
      { ok: false, dbReady: false, error: { code: "INTERNAL_ERROR", message: "Health check failed." } },
      { status: 500 }
    );
  }
}

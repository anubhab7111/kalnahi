import { PAUSED, noteCreditsGone } from "@/lib/dailyLimit";
import { getEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";

const DEFAULT_TIMEOUT_MS = 22_000;

interface Options {
  timeoutMs?: number;
  sessionAffinityId?: string;
  /** Here a 403 is about this one request. Anywhere else it means that the key is refused. */
  own403?: boolean;
}

/** Every request to Sarvam goes through here, so that each refusal becomes words that people can act on. The time limit covers `read`. */
export async function sarvamRead<T>(path: string, init: RequestInit, options: Options, read: (res: Response) => Promise<T>): Promise<T> {
  const env = getEnv();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  const headers = new Headers(init.headers);
  headers.set("api-subscription-key", env.SARVAM_API_KEY);
  if (options.sessionAffinityId) {
    headers.set("x-session-affinity", options.sessionAffinityId);
  }

  try {
    const res = await fetch(`${env.SARVAM_BASE_URL}${path}`, {
      ...init,
      headers,
      signal: init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal,
    });

    // 402: the credits are gone. 403: the key is refused. Nothing live works after either, so the whole site takes a rest.
    if (res.status === 402 || (res.status === 403 && !options.own403)) {
      logger.error("sarvam_account_unusable", { path, status: res.status });
      await noteCreditsGone();
      throw new AppError("SARVAM_CREDITS_EXHAUSTED", PAUSED, 402);
    }
    if (res.status === 429) {
      throw new AppError("RATE_LIMITED", "Sarvam API rate limit reached. Please retry in a few seconds.", 429, true);
    }
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      logger.error("sarvam_http_error", { path, status: res.status, body: errBody.slice(0, 300) });
      throw new AppError("SARVAM_UPSTREAM_ERROR", `Sarvam API returned HTTP ${res.status}.`, 502, true);
    }

    return await read(res);
  } catch (err) {
    if (err instanceof AppError) throw err;
    // Whoever asked has left, for example by stopping the voice. That is no fault of Sarvam's.
    if (!init.signal?.aborted) logger.error("sarvam_fetch_failed", { path, error: err instanceof Error ? err.message : "unknown" });
    throw new AppError("SARVAM_UPSTREAM_ERROR", "Could not reach Sarvam AI. Please retry.", 502, true);
  } finally {
    clearTimeout(timer);
  }
}

export function sarvamFetch<T>(path: string, init: RequestInit, options: Options = {}): Promise<T> {
  return sarvamRead(path, init, options, (res) => res.json() as Promise<T>);
}

/** The answer while it is still being made. The time limit is for the start; after that it may take as long as it needs. */
export function sarvamStream(path: string, init: RequestInit, options: Options = {}): Promise<ReadableStream<Uint8Array> | null> {
  return sarvamRead(path, init, options, async (res) => res.body);
}

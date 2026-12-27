import { sarvamFetch } from "./request";

export interface PrismResponse {
  answers?: Record<
    string,
    {
      noul?: number;
      choice?: string;
      score?: string;
      expected_level?: number;
      confidence?: number;
      probabilities?: Record<string, number>;
    }
  >;
}

/**
 * Puts yes-or-no questions to Prism, and gives a score from 0 to 1 for each. Without an answer it's NaN, which is
 * neither above nor below any limit. People wait for what comes after it, so it doesn't get long.
 */
export async function askPrism<Q extends string>(state: string, questions: Record<Q, string>): Promise<Record<Q, number>> {
  const names = Object.keys(questions) as Q[];
  const body = { model: "sarvam-prism", state, questions: Object.fromEntries(names.map((name) => [name, { type: "noul", instructions: questions[name] }])) };
  const res = await sarvamFetch<PrismResponse>(
    "/v2/systemone",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    { timeoutMs: 4000 }
  ).catch(() => null);
  return Object.fromEntries(names.map((name) => [name, res?.answers?.[name]?.noul ?? NaN])) as Record<Q, number>;
}

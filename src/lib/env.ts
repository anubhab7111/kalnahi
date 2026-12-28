import { z } from "zod";

/** What costs Sarvam credits. Each has its own share of the day, so that one can't use up the others. */
export type PaidKind = "notes" | "messages" | "calls" | "voices" | "searches" | "voiceNotes" | "companions";

const text = () => z.string().trim().optional().default("");
const dailyLimit = (usual: number) => z.coerce.number().int().min(0).optional().default(usual);

const EnvSchema = z.object({
  MOCK_MODE: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v !== "false"),
  SARVAM_API_KEY: z.string().optional().default(""),
  SARVAM_BASE_URL: z.string().url().optional().default("https://api.sarvam.ai"),
  DATABASE_URL: z.string().optional().default("file:./data/kalnahi.db"),
  DATABASE_AUTH_TOKEN: z.string().optional().default(""),
  SESSION_SECRET: z
    .string()
    .min(16)
    .optional()
    .default("dev-only-change-me-to-a-long-random-secret-key-please"),
  NODE_ENV: z.enum(["development", "production", "test"]).optional().default("development"),
  DAILY_LIMIT_NOTES: dailyLimit(60),
  DAILY_LIMIT_MESSAGES: dailyLimit(60),
  DAILY_LIMIT_CALLS: dailyLimit(300),
  DAILY_LIMIT_VOICES: dailyLimit(300),
  DAILY_LIMIT_SEARCHES: dailyLimit(30),
  DAILY_LIMIT_VOICE_NOTES: dailyLimit(40),
  // Up to ₹10.50 each: three minutes at ₹3.50.
  DAILY_LIMIT_COMPANIONS: dailyLimit(12),
  // The live voice has a key and a place of its own at Sarvam (docs/voice-agent.md).
  VOICE_AGENT_BASE_URL: z.string().url().optional().default("https://apps.sarvam.ai/api/app-runtime"),
  VOICE_AGENT_API_KEY: text(),
  VOICE_AGENT_APP_ID: text(),
  ORG_ID: text(),
  WORKSPACE_ID: text(),
});

export type AppEnv = z.infer<typeof EnvSchema> & {
  isLiveSarvamConfigured: boolean;
  effectiveMockMode: boolean;
  dailyLimits: Record<PaidKind, number>;
  /** The agent that keeps people company on the line. Null until all four settings are there. */
  voiceAgent: { baseUrl: string; apiKey: string; appId: string; orgId: string; workspaceId: string } | null;
};

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (cachedEnv && process.env.NODE_ENV !== "test") {
    return cachedEnv;
  }

  const parsed = EnvSchema.safeParse({
    MOCK_MODE: process.env.MOCK_MODE,
    SARVAM_API_KEY: process.env.SARVAM_API_KEY,
    SARVAM_BASE_URL: process.env.SARVAM_BASE_URL,
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_AUTH_TOKEN: process.env.DATABASE_AUTH_TOKEN,
    SESSION_SECRET: process.env.SESSION_SECRET,
    NODE_ENV: process.env.NODE_ENV,
    DAILY_LIMIT_NOTES: process.env.DAILY_LIMIT_NOTES,
    DAILY_LIMIT_MESSAGES: process.env.DAILY_LIMIT_MESSAGES,
    DAILY_LIMIT_CALLS: process.env.DAILY_LIMIT_CALLS,
    DAILY_LIMIT_VOICES: process.env.DAILY_LIMIT_VOICES,
    DAILY_LIMIT_SEARCHES: process.env.DAILY_LIMIT_SEARCHES,
    DAILY_LIMIT_VOICE_NOTES: process.env.DAILY_LIMIT_VOICE_NOTES,
    DAILY_LIMIT_COMPANIONS: process.env.DAILY_LIMIT_COMPANIONS,
    VOICE_AGENT_BASE_URL: process.env.VOICE_AGENT_BASE_URL,
    VOICE_AGENT_API_KEY: process.env.VOICE_AGENT_API_KEY,
    VOICE_AGENT_APP_ID: process.env.VOICE_AGENT_APP_ID,
    ORG_ID: process.env.ORG_ID,
    WORKSPACE_ID: process.env.WORKSPACE_ID,
  });

  if (!parsed.success) {
    throw new Error(`Invalid environment configuration: ${parsed.error.message}`);
  }

  const data = parsed.data;
  const isLiveSarvamConfigured = data.SARVAM_API_KEY.trim().length > 0;
  // Safe fallback: if MOCK_MODE=false was requested without a key, stay in mock mode safely
  const effectiveMockMode = data.MOCK_MODE || !isLiveSarvamConfigured;

  const agent = { baseUrl: data.VOICE_AGENT_BASE_URL, apiKey: data.VOICE_AGENT_API_KEY, appId: data.VOICE_AGENT_APP_ID, orgId: data.ORG_ID, workspaceId: data.WORKSPACE_ID };

  const env: AppEnv = {
    ...data,
    isLiveSarvamConfigured,
    effectiveMockMode,
    dailyLimits: {
      notes: data.DAILY_LIMIT_NOTES,
      messages: data.DAILY_LIMIT_MESSAGES,
      calls: data.DAILY_LIMIT_CALLS,
      voices: data.DAILY_LIMIT_VOICES,
      searches: data.DAILY_LIMIT_SEARCHES,
      voiceNotes: data.DAILY_LIMIT_VOICE_NOTES,
      companions: data.DAILY_LIMIT_COMPANIONS,
    },
    voiceAgent: Object.values(agent).every(Boolean) ? agent : null,
  };

  if (process.env.NODE_ENV !== "test") {
    cachedEnv = env;
  }
  return env;
}

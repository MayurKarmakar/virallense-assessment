import { z } from "zod";

const bool = z.enum(["true", "false", "1", "0"]).transform((v) => v === "true" || v === "1");

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  /** Interface to listen on. 0.0.0.0 accepts outside connections; 127.0.0.1 behind nginx on the same host. */
  HOST: z.string().min(1).default("0.0.0.0"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  DATABASE_URL: z.url(),
  /** Browser origins allowed to call the API (comma separated). The web app normally proxies /api, so this is a fallback. */
  WEB_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((s) =>
      s
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  /** Set when the API sits behind a proxy (nginx, or a hosting platform) so rate limits see the real client IP. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  COOKIE_SECURE: bool.optional(),

  LLM_PROVIDER: z.enum(["deepseek", "fake"]).default("deepseek"),
  DEEPSEEK_API_KEY: z.string().optional(),
  DEEPSEEK_BASE_URL: z.url().default("https://api.deepseek.com"),
  DEEPSEEK_MODEL: z.string().default("deepseek-v4-flash"),

  MODEL_PROVIDER: z.enum(["local", "fake"]).default("local"),
  EMBEDDING_MODEL: z.string().default("Xenova/bge-small-en-v1.5"),
  /** Keep only this many dimensions (Matryoshka models only). Must match chunks.embedding in the schema. */
  EMBEDDING_DIM: z.coerce.number().int().positive().optional(),
  RERANK_MODEL: z.string().default("mixedbread-ai/mxbai-rerank-xsmall-v1"),
  MODEL_CACHE_DIR: z.string().default(".cache/models"),

  MAX_UPLOAD_MB: z.coerce.number().positive().default(25),
  MAX_PAGES_PER_DOCUMENT: z.coerce.number().int().positive().default(300),
  MAX_DOCUMENTS_PER_USER: z.coerce.number().int().positive().default(50),
  MAX_QUESTIONS_PER_DAY: z.coerce.number().int().positive().default(150),
  /** Across all users: signup is public, so this caps what a demo can spend on the LLM per day. */
  MAX_QUESTIONS_PER_DAY_TOTAL: z.coerce.number().int().positive().default(1000),

  /** Minimum cross-encoder relevance (0..1) of the best passage before the LLM is asked at all. */
  RETRIEVAL_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.1),
});

export type Env = z.infer<typeof EnvSchema> & { COOKIE_SECURE: boolean };

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment:\n${issues}`);
  }
  const env = parsed.data;
  if (env.LLM_PROVIDER === "deepseek" && !env.DEEPSEEK_API_KEY && env.NODE_ENV !== "test") {
    throw new Error(
      "Invalid environment:\n  DEEPSEEK_API_KEY: required when LLM_PROVIDER=deepseek",
    );
  }
  return { ...env, COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === "production" };
}

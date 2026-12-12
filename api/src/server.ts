import { createApp } from "./app.ts";
import { loadEnv } from "./config/env.ts";
import { runMigrations } from "./db/migrate.ts";
import { buildDeps } from "./deps.ts";
import { createLogger } from "./lib/logger.ts";
import { deleteExpiredSessions } from "./modules/auth/sessions.ts";
import { ingestVersion, requeueStranded } from "./modules/ingestion/pipeline.ts";
import { EMBEDDING_DIM } from "./db/schema.ts";

const env = loadEnv();
const log = createLogger(env.LOG_LEVEL, env.NODE_ENV === "development");
const deps = buildDeps(env, log);
if (deps.providers.embedder.dim !== EMBEDDING_DIM) {
  throw new Error(
    `The embedding model gives ${String(deps.providers.embedder.dim)} dimensions but the database stores ${String(EMBEDDING_DIM)}. Change EMBEDDING_MODEL/EMBEDDING_DIM or add a migration.`,
  );
}

await runMigrations(deps.db);
log.info("migrations applied");

// The ingestion worker runs in this process and takes jobs from the Postgres queue.
await deps.queue.start((versionId, attempt) => ingestVersion(deps, versionId, attempt));
const requeued = await requeueStranded(deps);
if (requeued) log.warn({ requeued }, "re-queued stranded ingestions");

// Load the local models in the background so the first question doesn't pay for it.
const { embedder, reranker } = deps.providers;
if (env.MODEL_PROVIDER === "local") {
  const t = Date.now();
  void Promise.all([embedder.warmUp?.(), reranker.warmUp?.()])
    .then(() => {
      log.info({ ms: Date.now() - t }, "models loaded");
    })
    .catch((err: unknown) => {
      log.error({ err }, "model load failed");
    });
}

const sweep = setInterval(
  () => {
    deleteExpiredSessions(deps.db).catch((err: unknown) => {
      log.warn({ err }, "session sweep failed");
    });
  },
  60 * 60 * 1000,
);
sweep.unref();

const app = createApp(deps);
const server = app.listen(env.PORT, env.HOST, () => {
  log.info(
    { host: env.HOST, port: env.PORT, llm: env.LLM_PROVIDER, models: env.MODEL_PROVIDER },
    "api listening",
  );
});

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info({ signal }, "shutting down");
  server.close();
  await deps.queue.stop();
  await deps.pool.end();
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

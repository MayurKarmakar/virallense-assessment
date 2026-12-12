import type pg from "pg";
import type { Env } from "./config/env.ts";
import { createDb, type Db } from "./db/client.ts";
import type { Logger } from "./lib/logger.ts";
import { type IngestQueue, PgBossQueue } from "./modules/ingestion/queue.ts";
import { DeepSeekLlm } from "./providers/deepseek.ts";
import { FakeEmbedder, FakeLlm, FakeReranker } from "./providers/fakes.ts";
import {
  buildLocalEmbedder,
  configureModelCache,
  LocalReranker,
} from "./providers/local-models.ts";
import type { Providers } from "./providers/types.ts";

/** Everything a request handler or job needs. Built once at startup; tests build their own. */
export interface Deps {
  env: Env;
  log: Logger;
  db: Db;
  pool: pg.Pool;
  providers: Providers;
  queue: IngestQueue;
}

export function buildProviders(env: Env, log: Logger): Providers {
  let embedder: Providers["embedder"];
  let reranker: Providers["reranker"];
  if (env.MODEL_PROVIDER === "local") {
    configureModelCache(env.MODEL_CACHE_DIR);
    embedder = buildLocalEmbedder(env.EMBEDDING_MODEL, env.EMBEDDING_DIM);
    reranker = new LocalReranker(env.RERANK_MODEL);
  } else {
    embedder = new FakeEmbedder();
    reranker = new FakeReranker();
  }
  const llm =
    env.LLM_PROVIDER === "deepseek" && env.DEEPSEEK_API_KEY
      ? new DeepSeekLlm(
          {
            apiKey: env.DEEPSEEK_API_KEY,
            baseURL: env.DEEPSEEK_BASE_URL,
            model: env.DEEPSEEK_MODEL,
          },
          log,
        )
      : new FakeLlm();
  return { embedder, reranker, llm };
}

export function buildDeps(
  env: Env,
  log: Logger,
  overrides: Partial<Pick<Deps, "providers" | "queue">> = {},
): Deps {
  const { db, pool } = createDb(env.DATABASE_URL);
  return {
    env,
    log,
    db,
    pool,
    providers: overrides.providers ?? buildProviders(env, log),
    queue: overrides.queue ?? new PgBossQueue(env.DATABASE_URL, log),
  };
}

import { sql } from "drizzle-orm";
import request from "supertest";
import { inject } from "vitest";
import type { createApp } from "../../src/app.ts";
import { loadEnv } from "../../src/config/env.ts";
import { buildDeps, type Deps } from "../../src/deps.ts";
import { createLogger } from "../../src/lib/logger.ts";
import { ingestVersion } from "../../src/modules/ingestion/pipeline.ts";
import { InlineQueue } from "../../src/modules/ingestion/queue.ts";
import { FakeEmbedder, FakeLlm, FakeReranker } from "../../src/providers/fakes.ts";

export interface TestDeps extends Deps {
  queue: InlineQueue;
  llm: FakeLlm;
}

export function makeTestDeps(overrides: Record<string, string> = {}): TestDeps {
  const env = loadEnv({
    NODE_ENV: "test",
    DATABASE_URL: inject("databaseUrl"),
    LLM_PROVIDER: "fake",
    MODEL_PROVIDER: "fake",
    WEB_ORIGINS: "http://localhost:3000",
    RETRIEVAL_MIN_SCORE: "0.3",
    ...overrides,
  });
  const queue = new InlineQueue();
  const llm = new FakeLlm();
  const deps = buildDeps(env, createLogger("silent", false), {
    queue,
    providers: { embedder: new FakeEmbedder(), reranker: new FakeReranker(), llm },
  });
  void queue.start((versionId, attempt) => ingestVersion(deps, versionId, attempt));
  return { ...deps, queue, llm };
}

export async function resetDb(deps: Deps) {
  await deps.db.execute(sql`TRUNCATE users CASCADE`);
}

export const PASSWORD = "correct horse battery";

export type Agent = ReturnType<typeof request.agent>;

/** A supertest agent (keeps cookies) that has signed up as `email`. */
export async function signUp(app: ReturnType<typeof createApp>, email: string): Promise<Agent> {
  const agent = request.agent(app);
  await agent.post("/api/auth/signup").send({ email, password: PASSWORD }).expect(201);
  return agent;
}

/** Upload a file and return the response body's document. */
export async function upload(
  agent: Agent,
  name: string,
  content: string | Buffer,
  path = "/api/documents",
) {
  const res = await agent
    .post(path)
    .attach("file", Buffer.isBuffer(content) ? content : Buffer.from(content), name);
  return res;
}

export async function count(deps: Deps, table: string, where = sql`true`) {
  const res = await deps.db.execute<{ n: number }>(
    sql`select count(*)::int as n from ${sql.identifier(table)} where ${where}`,
  );
  return res.rows[0]?.n ?? -1;
}

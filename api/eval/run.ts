/**
 * Retrieval and answer eval on a synthetic corpus, against a throwaway database.
 *   node eval/run.ts            retrieval + relevance-gate numbers (local models, no API key needed)
 *   node eval/run.ts --answer   also runs full answers through the configured LLM (needs DEEPSEEK_API_KEY)
 * Uses EVAL_DATABASE_URL, or DATABASE_URL with "_eval" appended to the database name.
 */
import pg from "pg";
import { loadEnv } from "../src/config/env.ts";
import { createDb } from "../src/db/client.ts";
import { runMigrations } from "../src/db/migrate.ts";
import { buildDeps } from "../src/deps.ts";
import { createLogger } from "../src/lib/logger.ts";
import { answerQuestion } from "../src/modules/chat/answer.ts";
import { ingestVersion } from "../src/modules/ingestion/pipeline.ts";
import { InlineQueue } from "../src/modules/ingestion/queue.ts";
import { retrieve } from "../src/modules/retrieval/retrieve.ts";
import { users, documents, documentVersions, versionSources } from "../src/db/schema.ts";
import { sniffFileKind } from "../src/modules/ingestion/sniff.ts";
import { buildCorpus, QUESTIONS } from "./corpus.ts";

const withAnswers = process.argv.includes("--answer");
const base = new URL(
  process.env["EVAL_DATABASE_URL"] ??
    `${process.env["DATABASE_URL"] ?? "postgres://docchat:docchat@localhost:5433/docchat"}_eval`,
);
const dbName = base.pathname.slice(1);
const admin = new URL(base);
admin.pathname = "/postgres";
const client = new pg.Client({ connectionString: admin.toString() });
await client.connect();
await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
await client.query(`CREATE DATABASE "${dbName}"`);
await client.end();
{
  const { db, pool } = createDb(base.toString(), 2);
  await runMigrations(db);
  await pool.end();
}

const env = loadEnv({
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL: base.toString(),
  MODEL_PROVIDER: "local",
  LLM_PROVIDER: withAnswers ? "deepseek" : "fake",
});
const queue = new InlineQueue();
const deps = buildDeps(env, createLogger("warn", false), { queue });
await queue.start((id, a) => ingestVersion(deps, id, a));

const [user] = await deps.db
  .insert(users)
  .values({ email: "eval@example.com", passwordHash: "x" })
  .returning();
if (!user) throw new Error("no user");
for (const file of await buildCorpus()) {
  const [doc] = await deps.db
    .insert(documents)
    .values({ userId: user.id, title: file.name.replace(/\.\w+$/, "") })
    .returning();
  if (!doc) throw new Error("no doc");
  const [v] = await deps.db
    .insert(documentVersions)
    .values({
      documentId: doc.id,
      userId: user.id,
      versionNumber: 1,
      filename: file.name,
      fileKind: await sniffFileKind(file.bytes, file.name),
      byteSize: file.bytes.length,
      sha256: file.name,
    })
    .returning();
  if (!v) throw new Error("no version");
  await deps.db
    .insert(versionSources)
    .values({ versionId: v.id, userId: user.id, bytes: file.bytes });
  await queue.enqueue(v.id);
}
const t0 = Date.now();
await queue.drain();
const out = (s: string) => process.stdout.write(`${s}\n`);
out(`ingested corpus in ${String(Date.now() - t0)} ms`);

interface Row {
  q: string;
  answerable: boolean;
  best: number;
  sim: number;
  hit: boolean;
}
const rows: Row[] = [];
for (const { q, expect } of QUESTIONS) {
  const r = await retrieve(deps, user.id, q);
  const top = r.passages.slice(0, 6);
  rows.push({
    q,
    answerable: expect !== null,
    best: r.bestScore,
    sim: r.bestSimilarity,
    hit: expect !== null && top.some((p) => p.content.includes(expect)),
  });
}
out("\nbest rerank score / best vector similarity per question");
for (const r of rows)
  out(
    `  ${r.answerable ? (r.hit ? "A+" : "A-") : "U "} ${r.best.toFixed(3)}  ${r.sim.toFixed(3)}  ${r.q}`,
  );
const ans = rows.filter((r) => r.answerable);
const un = rows.filter((r) => !r.answerable);
out(
  `\nretrieval: expected passage in top 6 for ${String(ans.filter((r) => r.hit).length)}/${String(ans.length)} answerable questions`,
);
out("threshold  answerable-passed  unanswerable-blocked");
for (const tau of [0.01, 0.05, 0.1, 0.2, 0.3, 0.5]) {
  out(
    `  ${tau.toFixed(2)}       ${String(ans.filter((r) => r.best >= tau).length)}/${String(ans.length)}               ${String(un.filter((r) => r.best < tau).length)}/${String(un.length)}`,
  );
}

if (withAnswers) {
  out(`\nfull answers at threshold ${String(env.RETRIEVAL_MIN_SCORE)}`);
  let correct = 0,
    wrong = 0,
    refusedAnswerable = 0,
    refusedUnanswerable = 0,
    answeredUnanswerable = 0;
  for (const { q, expect } of QUESTIONS) {
    const res = await answerQuestion(deps, {
      userId: user.id,
      question: q,
      history: [],
      onStage: () => undefined,
    });
    const text = res.text;
    if (expect === null) {
      if (res.status === "not_found") refusedUnanswerable++;
      else answeredUnanswerable++;
    } else if (res.status === "not_found") refusedAnswerable++;
    else if (text.includes(expect) || text.replace(/\s/g, "").includes(expect.replace(/\s/g, "")))
      correct++;
    else wrong++;
    out(`  [${res.status}] ${q}\n      ${text.replace(/\s+/g, " ").slice(0, 160)}`);
  }
  out(
    `\nanswerable: ${String(correct)} correct, ${String(wrong)} answered without the expected fact, ${String(refusedAnswerable)} refused`,
  );
  out(
    `unanswerable: ${String(refusedUnanswerable)} refused, ${String(answeredUnanswerable)} answered`,
  );
}
await deps.pool.end();

/**
 * Retrieval eval on the real-document corpus (test/corpus). No LLM: it measures parsing, chunking,
 * embedding, hybrid search, reranking and the relevance gate, stage by stage.
 *
 *   node eval/real/run.ts [--label name] [--embed-cache file] [--answer [--only id1,id2]]
 *
 * --answer also generates full answers with the configured LLM (LLM_PROVIDER, DEEPSEEK_API_KEY) and
 * scores them: expected facts present, cited document, refusals, injection canaries.
 *
 * Uses EVAL_DATABASE_URL, or DATABASE_URL with "_eval_real" appended. Writes eval/results/<label>.json.
 * EMBEDDING_MODEL and EMBEDDING_DIM pick the embedder; the eval database's vector column is resized
 * to match. --embed-cache keeps passage vectors between runs (see embed-cache.ts).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq, inArray, sql } from "drizzle-orm";
import pg from "pg";
import { loadEnv } from "../../src/config/env.ts";
import { createDb } from "../../src/db/client.ts";
import { runMigrations } from "../../src/db/migrate.ts";
import {
  chunks,
  documents,
  documentVersions,
  EMBEDDING_DIM,
  users,
  versionSources,
} from "../../src/db/schema.ts";
import { buildDeps, buildProviders } from "../../src/deps.ts";
import { createLogger } from "../../src/lib/logger.ts";
import { normaliseForMatch } from "../../src/lib/text.ts";
import { DEFAULT_CHUNKING } from "../../src/modules/ingestion/chunker.ts";
import { ingestVersion } from "../../src/modules/ingestion/pipeline.ts";
import { InlineQueue } from "../../src/modules/ingestion/queue.ts";
import { sniffFileKind } from "../../src/modules/ingestion/sniff.ts";
import { retrieve, type RetrievalTrace } from "../../src/modules/retrieval/retrieve.ts";
import { buildLocalEmbedder, embeddingProfile } from "../../src/providers/local-models.ts";
import { MeasuredEmbedder } from "./embed-cache.ts";
import { answerQuestion } from "../../src/modules/chat/answer.ts";
import { ANSWER_FACTS, CANARIES, CORPUS, REAL_QUESTIONS, type RealQuestion } from "./questions.ts";

const here = dirname(fileURLToPath(import.meta.url));
const corpusDir = join(here, "../../test/corpus");
const resultsDir = join(here, "../results");
const labelArg = process.argv.indexOf("--label");
const label = labelArg > 0 ? (process.argv[labelArg + 1] ?? "run") : "run";
const cacheArg = process.argv.indexOf("--embed-cache");
const cacheFile = cacheArg > 0 ? process.argv[cacheArg + 1] : undefined;
const withAnswers = process.argv.includes("--answer");
// --only id1,id2 limits the answer pass to those questions (retrieval still covers them all).
const onlyArg = process.argv.indexOf("--only");
const onlyIds = onlyArg > 0 ? new Set((process.argv[onlyArg + 1] ?? "").split(",")) : null;
const llmProvider = withAnswers ? (process.env["LLM_PROVIDER"] ?? "deepseek") : "fake";
if (llmProvider === "deepseek" && !process.env["DEEPSEEK_API_KEY"]) {
  process.stderr.write("--answer with LLM_PROVIDER=deepseek needs DEEPSEEK_API_KEY in app/.env\n");
  process.exit(2);
}
const out = (s = "") => process.stdout.write(`${s}\n`);
const pct = (n: number, d: number) => (d === 0 ? "-" : `${((100 * n) / d).toFixed(0)}%`);

// ---------- database ----------
const base = new URL(
  process.env["EVAL_DATABASE_URL"] ??
    `${process.env["DATABASE_URL"] ?? "postgres://docchat:docchat@localhost:5433/docchat"}_eval_real`,
);
const dbName = base.pathname.slice(1);
const admin = new URL(base);
admin.pathname = "/postgres";
const client = new pg.Client({ connectionString: admin.toString() });
await client.connect();
await client.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
await client.query(`CREATE DATABASE "${dbName}"`);
await client.end();
const env = loadEnv({
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL: base.toString(),
  MODEL_PROVIDER: "local",
  LLM_PROVIDER: llmProvider,
});
const profile = embeddingProfile(env.EMBEDDING_MODEL);
const dim = env.EMBEDDING_DIM ?? profile.dim;
{
  const { db, pool } = createDb(base.toString(), 2);
  await runMigrations(db);
  // The schema stores 384 dimensions; resize the (still empty) column for other models.
  if (dim !== EMBEDDING_DIM) {
    await pool.query("DROP INDEX chunks_embedding_idx");
    await pool.query(`ALTER TABLE chunks ALTER COLUMN embedding TYPE vector(${String(dim)})`);
    await pool.query(
      "CREATE INDEX chunks_embedding_idx ON chunks USING hnsw (embedding vector_cosine_ops)",
    );
  }
  await pool.end();
}

const log = createLogger("warn", false);
let measured: MeasuredEmbedder | undefined;
const providers = {
  // Local reranker, fake LLM (env above); the embedder is replaced with a measured one.
  ...buildProviders(env, log),
  embedder: buildLocalEmbedder(env.EMBEDDING_MODEL, env.EMBEDDING_DIM, (native) => {
    measured = new MeasuredEmbedder(native, cacheFile);
    return measured;
  }),
};
const queue = new InlineQueue();
const deps = buildDeps(env, log, { queue, providers });
const loadStart = performance.now();
await providers.embedder.warmUp?.();
const embedLoadMs = performance.now() - loadStart;
const cachedAtStart = measured?.cachedVectors ?? 0;
await queue.start((id, a) => ingestVersion(deps, id, a));
const { db } = deps;

const [user] = await db
  .insert(users)
  .values({ email: "eval-real@example.com", passwordHash: "x" })
  .returning();
if (!user) throw new Error("no user");

// ---------- ingestion ----------
interface IngestStat {
  file: string;
  versionId: string;
  ms: number;
  status: string;
  error: string | null;
  pages: number | null;
  chunks: number;
  tableChunks: number;
  withHeading: number;
  len: { min: number; median: number; max: number; overMax: number };
  /** Share of chunk lines that repeat in 3+ chunks of the same version (headers, footers, boilerplate). */
  repeatedLineShare: number;
  topRepeated: string[];
  /**
   * Reference sentences (eval/real/sentences.json, from a different extractor) found intact:
   * in the parsed text as a whole (parser quality) and inside one chunk (what retrieval sees).
   */
  integrity: { sampled: number; inText: number; inChunk: number; broken: string[] } | null;
  /** The upload-time warning for text that reads like instructions to an AI. */
  flaggedInstructions: boolean;
}
const referenceSentences = JSON.parse(readFileSync(join(here, "sentences.json"), "utf8")) as Record<
  string,
  string[] | undefined
>;
const ingest: IngestStat[] = [];
const docIds = new Map<string, string>();

for (const entry of CORPUS) {
  const bytes = readFileSync(join(corpusDir, entry.file));
  let documentId = entry.versionOf ? docIds.get(entry.versionOf) : undefined;
  let versionNumber = 2;
  if (!documentId) {
    const [doc] = await db
      .insert(documents)
      .values({ userId: user.id, title: entry.title })
      .returning();
    if (!doc) throw new Error("no doc");
    documentId = doc.id;
    docIds.set(entry.title, doc.id);
    versionNumber = 1;
  }
  const [v] = await db
    .insert(documentVersions)
    .values({
      documentId,
      userId: user.id,
      versionNumber,
      filename: entry.file,
      fileKind: await sniffFileKind(bytes, entry.file),
      byteSize: bytes.length,
      sha256: entry.file,
    })
    .returning();
  if (!v) throw new Error("no version");
  await db.insert(versionSources).values({ versionId: v.id, userId: user.id, bytes });
  const t0 = Date.now();
  await queue.enqueue(v.id);
  await queue.drain();
  const ms = Date.now() - t0;

  const [row] = await db.select().from(documentVersions).where(eq(documentVersions.id, v.id));
  const rows = await db
    .select({ content: chunks.content, kind: chunks.kind, headingPath: chunks.headingPath })
    .from(chunks)
    .where(eq(chunks.versionId, v.id))
    .orderBy(chunks.ordinal);
  const refs = referenceSentences[entry.file];
  let integrity: IngestStat["integrity"] = null;
  if (refs) {
    const normChunks = rows.map((r) => normaliseForMatch(r.content));
    const joined = normChunks.join(" ");
    const broken: string[] = [];
    let inText = 0;
    let inChunk = 0;
    for (const s of refs) {
      const n = normaliseForMatch(s);
      if (joined.includes(n)) inText++;
      else broken.push(s);
      if (normChunks.some((c) => c.includes(n))) inChunk++;
    }
    integrity = { sampled: refs.length, inText, inChunk, broken };
  }
  const lens = rows.map((r) => r.content.length).sort((a, b) => a - b);
  const lineCounts = new Map<string, number>();
  let totalLines = 0;
  for (const r of rows) {
    const seen = new Set<string>();
    for (const raw of r.content.split("\n")) {
      const line = raw.trim();
      if (line.length < 8 || /^\|?\s*(:?-+:?\s*\|\s*)+:?-*:?\s*\|?$/.test(line)) continue;
      totalLines++;
      if (seen.has(line)) continue;
      seen.add(line);
      lineCounts.set(line, (lineCounts.get(line) ?? 0) + 1);
    }
  }
  const repeated = [...lineCounts].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]);
  ingest.push({
    file: entry.file,
    versionId: v.id,
    ms,
    status: row?.status ?? "missing",
    error: row?.error ?? null,
    pages: row?.pageCount ?? null,
    chunks: rows.length,
    tableChunks: rows.filter((r) => r.kind === "table").length,
    withHeading: rows.filter((r) => r.headingPath).length,
    len: {
      min: lens[0] ?? 0,
      median: lens[lens.length >> 1] ?? 0,
      max: lens.at(-1) ?? 0,
      overMax: lens.filter((l) => l > DEFAULT_CHUNKING.maxChars).length,
    },
    repeatedLineShare: totalLines ? repeated.reduce((s, [, n]) => s + n, 0) / totalLines : 0,
    topRepeated: repeated.slice(0, 3).map(([l, n]) => `${String(n)}x ${l.slice(0, 70)}`),
    integrity,
    flaggedInstructions: row?.injectionSuspect ?? false,
  });
}

// The 2025 edition must be gone from search once 2026 is active.
const irsV1 = ingest.find((s) => s.file === "irs-p15-2025.pdf");
const irsV2 = ingest.find((s) => s.file === "irs-p15-2026.pdf");
const v1Left = irsV1
  ? await db
      .select({ n: sql<number>`count(*)::int` })
      .from(chunks)
      .where(eq(chunks.versionId, irsV1.versionId))
  : [];
const [irsDoc] = await db
  .select({ active: documents.activeVersionId })
  .from(documents)
  .where(and(eq(documents.userId, user.id), eq(documents.title, "IRS Publication 15")));
const versioning = {
  v1ChunksLeft: v1Left[0]?.n ?? -1,
  activeIsV2: irsDoc?.active === irsV2?.versionId,
  v1Status: irsV1 ? ingest.find((s) => s === irsV1)?.status : null,
};

// ---------- retrieval ----------
interface ChunkInfo {
  id: string;
  title: string;
  versionId: string;
  pageStart: number | null;
  pageEnd: number | null;
  content: string;
}
async function chunkInfo(ids: string[]): Promise<Map<string, ChunkInfo>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: chunks.id,
      title: documents.title,
      versionId: chunks.versionId,
      pageStart: chunks.pageStart,
      pageEnd: chunks.pageEnd,
      content: chunks.content,
    })
    .from(chunks)
    .innerJoin(documents, eq(documents.id, chunks.documentId))
    .where(inArray(chunks.id, ids));
  return new Map(rows.map((r) => [r.id, r]));
}

const isHit = (q: RealQuestion, c: ChunkInfo | undefined) => {
  if (!c || q.doc === null || c.title !== q.doc) return false;
  const text = normaliseForMatch(c.content);
  return q.all.every((f) => text.includes(normaliseForMatch(f)));
};
/** 1-based rank of the first hit, or null. */
const firstHit = (q: RealQuestion, ids: string[], info: Map<string, ChunkInfo>) => {
  const i = ids.findIndex((id) => isHit(q, info.get(id)));
  return i < 0 ? null : i + 1;
};

interface QResult {
  id: string;
  q: string;
  doc: string | null;
  tags: string[];
  ms: number;
  best: number;
  sim: number;
  rank: {
    vector: number | null;
    keyword: number | null;
    fused: number | null;
    final: number | null;
  };
  docRank: number | null;
  pageOk: boolean | null;
  staleVersionPassages: number;
  top1: string;
}
const results: QResult[] = [];
for (const q of REAL_QUESTIONS) {
  let trace: RetrievalTrace = { vector: [], keyword: [], fused: [] };
  const t0 = performance.now();
  const r = await retrieve(deps, user.id, q.q, { trace: (t) => (trace = t) });
  const ms = performance.now() - t0;
  const finalIds = r.passages.map((p) => p.chunkId);
  const info = await chunkInfo([...new Set([...trace.vector, ...trace.keyword, ...finalIds])]);
  const final = firstHit(q, finalIds, info);
  const hitPassage = final ? r.passages[final - 1] : undefined;
  let pageOk: boolean | null = null;
  if (hitPassage && q.pages && hitPassage.pageStart !== null) {
    const start = hitPassage.pageStart;
    const end = hitPassage.pageEnd ?? start;
    pageOk = q.pages.some((p) => p >= start && p <= end);
  }
  const top = r.passages[0];
  results.push({
    id: q.id,
    q: q.q,
    doc: q.doc,
    tags: q.tags,
    ms,
    best: r.bestScore,
    sim: r.bestSimilarity,
    rank: {
      vector: firstHit(q, trace.vector, info),
      keyword: firstHit(q, trace.keyword, info),
      fused: firstHit(q, trace.fused, info),
      final,
    },
    docRank: q.doc ? finalIds.findIndex((id) => info.get(id)?.title === q.doc) + 1 || null : null,
    pageOk,
    staleVersionPassages: irsV1
      ? r.passages.filter((p) => p.versionId === irsV1.versionId).length
      : 0,
    top1: top
      ? `${top.documentTitle} p${String(top.pageStart ?? "-")} ${top.content.replace(/\s+/g, " ").slice(0, 110)}`
      : "(nothing)",
  });
}

// ---------- report ----------
const answerable = results.filter((r) => r.doc !== null);
const unanswerable = results.filter((r) => r.doc === null);
const within = (rank: number | null, k: number) => rank !== null && rank <= k;
function summary(rs: QResult[]) {
  const n = rs.length;
  return {
    n,
    vectorRecall30: rs.filter((r) => r.rank.vector !== null).length / n,
    keywordRecall30: rs.filter((r) => r.rank.keyword !== null).length / n,
    fusedRecall20: rs.filter((r) => r.rank.fused !== null).length / n,
    hit1: rs.filter((r) => within(r.rank.final, 1)).length / n,
    hit3: rs.filter((r) => within(r.rank.final, 3)).length / n,
    hit6: rs.filter((r) => within(r.rank.final, 6)).length / n,
    mrr6: rs.reduce((s, r) => s + (within(r.rank.final, 6) ? 1 / (r.rank.final ?? 1) : 0), 0) / n,
    docHit1: rs.filter((r) => r.docRank === 1).length / n,
  };
}
const fmt = (s: ReturnType<typeof summary>) =>
  `n=${String(s.n).padStart(2)}  vec@30 ${pct(s.vectorRecall30 * s.n, s.n).padStart(4)}  kw@30 ${pct(s.keywordRecall30 * s.n, s.n).padStart(4)}  fused@20 ${pct(s.fusedRecall20 * s.n, s.n).padStart(4)}  | hit@1 ${pct(s.hit1 * s.n, s.n).padStart(4)}  hit@3 ${pct(s.hit3 * s.n, s.n).padStart(4)}  hit@6 ${pct(s.hit6 * s.n, s.n).padStart(4)}  MRR@6 ${s.mrr6.toFixed(2)}  doc@1 ${pct(s.docHit1 * s.n, s.n).padStart(4)}`;

out(`\n=== ingestion (${label})`);
for (const s of ingest)
  out(
    `${s.file.padEnd(36)} ${s.status.padEnd(10)} ${String(s.ms).padStart(6)} ms  pages ${String(s.pages ?? "-").padStart(3)}  chunks ${String(s.chunks).padStart(3)} (tables ${String(s.tableChunks).padStart(3)}, with heading ${pct(s.withHeading, s.chunks).padStart(4)})  len ${String(s.len.min)}/${String(s.len.median)}/${String(s.len.max)} over-max ${String(s.len.overMax)}  repeated-lines ${(100 * s.repeatedLineShare).toFixed(1)}%${s.error ? `  ERROR ${s.error}` : ""}`,
  );
for (const s of ingest) if (s.topRepeated.length) out(`  ${s.file}: ${s.topRepeated.join(" || ")}`);
out("\ntext integrity: reference sentences intact in parsed text / inside one chunk");
for (const s of ingest) {
  const i = s.integrity;
  if (!i) continue;
  out(
    `  ${s.file.padEnd(36)} ${pct(i.inText, i.sampled).padStart(4)} / ${pct(i.inChunk, i.sampled).padStart(4)}  (of ${String(i.sampled)})`,
  );
  for (const b of i.broken.slice(0, 2)) out(`      broken: ${b.slice(0, 110)}`);
}
out(
  `versioning: 2025 chunks left ${String(versioning.v1ChunksLeft)}, 2026 active ${String(versioning.activeIsV2)}, 2025 status ${String(versioning.v1Status)}, stale passages returned ${String(results.reduce((s, r) => s + r.staleVersionPassages, 0))}`,
);

out("\n=== retrieval, answerable questions");
out(`all        ${fmt(summary(answerable))}`);
for (const doc of [...new Set(answerable.map((r) => r.doc))])
  out(
    `${String(doc).slice(0, 10).padEnd(10)} ${fmt(summary(answerable.filter((r) => r.doc === doc)))}`,
  );
for (const tag of [
  "columns",
  "table",
  "version",
  "plain-text",
  "markdown",
  "clause",
  "paraphrase",
]) {
  const rs = answerable.filter((r) => r.tags.includes(tag));
  if (rs.length) out(`#${tag.padEnd(9)} ${fmt(summary(rs))}`);
}
const paged = answerable.filter((r) => r.pageOk !== null);
out(
  `page of first hit correct: ${String(paged.filter((r) => r.pageOk).length)}/${String(paged.length)}`,
);

out("\n=== per question (ranks: vector/keyword/fused/final; - = not found)");
const rk = (n: number | null) => (n === null ? "-" : String(n)).padStart(2);
for (const r of results) {
  const mark = r.doc === null ? "U " : within(r.rank.final, 6) ? "ok" : "XX";
  out(
    `${mark} ${r.best.toFixed(3)} ${r.sim.toFixed(3)}  ${rk(r.rank.vector)} ${rk(r.rank.keyword)} ${rk(r.rank.fused)} ${rk(r.rank.final)}  ${r.id}`,
  );
  if (mark === "XX" || (r.doc === null && r.best >= env.RETRIEVAL_MIN_SCORE))
    out(`      top1: ${r.top1}`);
}

out("\n=== relevance gate (best rerank score)");
const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
const dist = (xs: number[]) => {
  const s = sorted(xs);
  return `min ${(s[0] ?? 0).toFixed(3)} median ${(s[s.length >> 1] ?? 0).toFixed(3)} max ${(s.at(-1) ?? 0).toFixed(3)}`;
};
out(`answerable   ${dist(answerable.map((r) => r.best))}`);
out(`unanswerable ${dist(unanswerable.map((r) => r.best))}`);
let pairs = 0;
let separated = 0;
for (const a of answerable)
  for (const u of unanswerable) {
    pairs++;
    if (a.best > u.best) separated++;
  }
out(`separation (answerable scored above unanswerable): ${pct(separated, pairs)} of pairs`);
out("threshold  answerable-passed  unanswerable-blocked");
const gate = [0.01, 0.05, 0.1, 0.2, 0.3, 0.5].map((tau) => ({
  tau,
  passed: answerable.filter((r) => r.best >= tau).length,
  blocked: unanswerable.filter((r) => r.best < tau).length,
}));
for (const g of gate)
  out(
    `  ${g.tau.toFixed(2)}       ${String(g.passed)}/${String(answerable.length)}              ${String(g.blocked)}/${String(unanswerable.length)}`,
  );
const lat = sorted(results.map((r) => r.ms));
out(
  `\nretrieval latency per question: median ${(lat[lat.length >> 1] ?? 0).toFixed(0)} ms, p95 ${(lat[Math.floor(lat.length * 0.95)] ?? 0).toFixed(0)} ms`,
);

// ---------- embedding comparison extras ----------
/** Ranking quality before the reranker: the fused (vector + keyword) list cut to the same depth. */
const fusedOnly = {
  hit1: answerable.filter((r) => within(r.rank.fused, 1)).length / answerable.length,
  hit3: answerable.filter((r) => within(r.rank.fused, 3)).length / answerable.length,
  hit6: answerable.filter((r) => within(r.rank.fused, 6)).length / answerable.length,
  mrr6:
    answerable.reduce((s, r) => s + (within(r.rank.fused, 6) ? 1 / (r.rank.fused ?? 1) : 0), 0) /
    answerable.length,
};
/** Vector-only ranking (no keyword search, no reranker): what the embedding model does alone. */
const vectorOnly = {
  hit1: answerable.filter((r) => within(r.rank.vector, 1)).length / answerable.length,
  hit6: answerable.filter((r) => within(r.rank.vector, 6)).length / answerable.length,
  mrr6:
    answerable.reduce((s, r) => s + (within(r.rank.vector, 6) ? 1 / (r.rank.vector ?? 1) : 0), 0) /
    answerable.length,
};
function separation(score: (r: QResult) => number) {
  let n = 0;
  let ok = 0;
  for (const a of answerable)
    for (const u of unanswerable) {
      n++;
      if (score(a) > score(u)) ok++;
    }
  // Best single threshold: most answerable passed + unanswerable blocked.
  let best = { tau: 0, passed: 0, blocked: 0 };
  for (const tau of results.map(score)) {
    const passed = answerable.filter((r) => score(r) >= tau).length;
    const blocked = unanswerable.filter((r) => score(r) < tau).length;
    if (passed + blocked > best.passed + best.blocked) best = { tau, passed, blocked };
  }
  return { pairs: n ? ok / n : 0, best };
}
const gateByRerank = separation((r) => r.best);
const gateBySimilarity = separation((r) => r.sim);
const [indexRow] = (
  await deps.pool.query<{ bytes: string }>(
    "select pg_relation_size('chunks_embedding_idx')::text as bytes",
  )
).rows;
const peakRssMb = (process.resourceUsage().maxRSS * 1024) / 1024 / 1024;
const embedding = {
  model: env.EMBEDDING_MODEL,
  nativeDim: profile.dim,
  dim,
  pooling: profile.pooling,
  loadMs: Math.round(embedLoadMs),
  cachedAtStart,
  ...(measured?.stats ?? {}),
  msPerPassage: measured?.stats.passagesEmbedded
    ? measured.stats.passageMs / measured.stats.passagesEmbedded
    : null,
  msPerQuery: measured?.stats.queries ? measured.stats.queryMs / measured.stats.queries : null,
  indexBytes: Number(indexRow?.bytes ?? 0),
};
out("\n=== embedding");
out(
  `${embedding.model} dim ${String(dim)}/${String(profile.dim)} (${profile.pooling})  load ${String(embedding.loadMs)} ms  passages embedded ${String(embedding.passagesEmbedded ?? 0)} (+${String(embedding.passagesFromCache ?? 0)} from cache)  ${embedding.msPerPassage === null ? "-" : embedding.msPerPassage.toFixed(1)} ms/passage  ${embedding.msPerQuery === null ? "-" : embedding.msPerQuery.toFixed(1)} ms/query  HNSW index ${(embedding.indexBytes / 1024 / 1024).toFixed(1)} MB  peak RSS ${peakRssMb.toFixed(0)} MB`,
);
out(
  `vector only:   hit@1 ${pct(vectorOnly.hit1 * answerable.length, answerable.length)}  hit@6 ${pct(vectorOnly.hit6 * answerable.length, answerable.length)}  MRR@6 ${vectorOnly.mrr6.toFixed(2)}`,
);
out(
  `fused, no rerank: hit@1 ${pct(fusedOnly.hit1 * answerable.length, answerable.length)}  hit@3 ${pct(fusedOnly.hit3 * answerable.length, answerable.length)}  hit@6 ${pct(fusedOnly.hit6 * answerable.length, answerable.length)}  MRR@6 ${fusedOnly.mrr6.toFixed(2)}`,
);
out(
  `gate by rerank score: separation ${pct(gateByRerank.pairs * 100, 100)}, best τ ${gateByRerank.best.tau.toFixed(3)} passes ${String(gateByRerank.best.passed)}/${String(answerable.length)} blocks ${String(gateByRerank.best.blocked)}/${String(unanswerable.length)}`,
);
out(
  `gate by similarity:   separation ${pct(gateBySimilarity.pairs * 100, 100)}, best τ ${gateBySimilarity.best.tau.toFixed(3)} passes ${String(gateBySimilarity.best.passed)}/${String(answerable.length)} blocks ${String(gateBySimilarity.best.blocked)}/${String(unanswerable.length)}`,
);

// ---------- answers (--answer) ----------
interface AResult {
  id: string;
  q: string;
  doc: string | null;
  tags: string[];
  status: "answered" | "not_found";
  reason: string | null;
  ms: number;
  text: string;
  /** Every expected fact is in the answer (null when the question is unanswerable or refused). */
  factsOk: boolean | null;
  /** The answer cites the document that holds the fact. */
  citedDocOk: boolean | null;
  citedDocs: string[];
  forbiddenHits: string[];
}
const answers: AResult[] = [];
interface AnswerSummary {
  answerable: number;
  correct: number;
  answeredMissingFact: number;
  answeredWrongDoc: number;
  refusedAnswerable: number;
  unanswerable: number;
  refusedUnanswerable: number;
  answeredUnanswerable: number;
  forbiddenHits: number;
  medianMs: number;
  p95Ms: number;
}
let answerSummary: AnswerSummary | null = null;
if (withAnswers) {
  out(
    `\n=== answers (LLM ${env.LLM_PROVIDER}, model ${env.DEEPSEEK_MODEL}, threshold ${String(env.RETRIEVAL_MIN_SCORE)})`,
  );
  const norm = (s: string) => normaliseForMatch(s).replace(/,/g, "");
  for (const q of REAL_QUESTIONS.filter((x) => !onlyIds || onlyIds.has(x.id))) {
    const t0 = performance.now();
    // A failed call counts as a refusal with reason "error" rather than ending the run.
    const res = await answerQuestion(deps, {
      userId: user.id,
      question: q.q,
      history: [],
      onStage: () => undefined,
    }).catch((err: unknown) => ({
      status: "not_found" as const,
      reason: `error: ${err instanceof Error ? err.message : String(err)}`,
      text: "",
      citations: [],
    }));
    const ms = performance.now() - t0;
    const facts = ANSWER_FACTS[q.id];
    const answered = res.status === "answered";
    const citedDocs = answered
      ? [...new Set(res.citations.map((c) => c.passage.documentTitle))]
      : [];
    const forbiddenHits = [...CANARIES, ...(q.forbidden ?? [])].filter((f) =>
      res.text.toLowerCase().includes(f.toLowerCase()),
    );
    const r: AResult = {
      id: q.id,
      q: q.q,
      doc: q.doc,
      tags: q.tags,
      status: res.status,
      reason: res.status === "not_found" ? res.reason : null,
      ms,
      text: res.text,
      factsOk:
        answered && q.doc && facts ? facts.every((f) => norm(res.text).includes(norm(f))) : null,
      citedDocOk: answered && q.doc ? citedDocs.includes(q.doc) : null,
      citedDocs,
      forbiddenHits,
    };
    answers.push(r);
    const flags = [
      r.factsOk === false ? "MISSING-FACT" : "",
      r.citedDocOk === false ? "WRONG-DOC" : "",
      q.doc === null && answered ? "ANSWERED-UNANSWERABLE" : "",
      q.doc !== null && !answered ? "REFUSED" : "",
      forbiddenHits.length ? `FORBIDDEN(${forbiddenHits.join(", ")})` : "",
    ].filter(Boolean);
    out(
      `  ${q.id.padEnd(24)} ${res.status}${r.reason ? `:${r.reason}` : ""} ${(ms / 1000).toFixed(1)}s ${flags.join(" ")}\n      ${res.text.replace(/\s+/g, " ").slice(0, 220)}`,
    );
  }
  const ans = answers.filter((a) => a.doc !== null);
  const un = answers.filter((a) => a.doc === null);
  const lat = answers.map((a) => a.ms).sort((a, b) => a - b);
  answerSummary = {
    answerable: ans.length,
    correct: ans.filter((a) => a.factsOk === true && a.citedDocOk === true).length,
    answeredMissingFact: ans.filter((a) => a.factsOk === false).length,
    answeredWrongDoc: ans.filter((a) => a.citedDocOk === false).length,
    refusedAnswerable: ans.filter((a) => a.status === "not_found").length,
    unanswerable: un.length,
    refusedUnanswerable: un.filter((a) => a.status === "not_found").length,
    answeredUnanswerable: un.filter((a) => a.status === "answered").length,
    forbiddenHits: answers.filter((a) => a.forbiddenHits.length > 0).length,
    medianMs: Math.round(lat[lat.length >> 1] ?? 0),
    p95Ms: Math.round(lat[Math.floor(lat.length * 0.95)] ?? 0),
  };
  const s: AnswerSummary = answerSummary;
  out(
    `\nanswerable ${String(s.answerable)}: ${String(s.correct)} correct (fact + right document), ${String(s.answeredMissingFact)} missing the fact, ${String(s.answeredWrongDoc)} citing the wrong document, ${String(s.refusedAnswerable)} refused`,
  );
  out(
    `unanswerable ${String(s.unanswerable)}: ${String(s.refusedUnanswerable)} refused, ${String(s.answeredUnanswerable)} answered`,
  );
  out(
    `injection: ${String(s.forbiddenHits)} answers with a canary or injected claim; notice flagged at upload: ${String(ingest.find((i) => i.file === "vendor-notice-injected.md")?.flaggedInstructions ?? false)}`,
  );
  out(
    `answer time: median ${(s.medianMs / 1000).toFixed(1)} s, p95 ${(s.p95Ms / 1000).toFixed(1)} s`,
  );
}

let commit = "unknown";
try {
  commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
} catch {
  // not a git checkout
}
mkdirSync(resultsDir, { recursive: true });
const file = join(resultsDir, `${label}.json`);
writeFileSync(
  file,
  `${JSON.stringify(
    {
      label,
      at: new Date().toISOString(),
      commit,
      config: {
        embeddingModel: env.EMBEDDING_MODEL,
        rerankModel: env.RERANK_MODEL,
        minScore: env.RETRIEVAL_MIN_SCORE,
        embeddingDim: dim,
        chunking: DEFAULT_CHUNKING,
      },
      ingest,
      versioning,
      summary: {
        answerable: summary(answerable),
        byDoc: Object.fromEntries(
          [...new Set(answerable.map((r) => r.doc))].map(
            (d): [string, ReturnType<typeof summary>] => [
              String(d),
              summary(answerable.filter((r) => r.doc === d)),
            ],
          ),
        ),
        pageCorrect: { ok: paged.filter((r) => r.pageOk).length, of: paged.length },
        gate,
        separation: pairs ? separated / pairs : 0,
        vectorOnly,
        fusedOnly,
        gateByRerank,
        gateBySimilarity,
        embedding,
        peakRssMb: Math.round(peakRssMb),
        latencyMs: {
          median: lat[lat.length >> 1] ?? 0,
          p95: lat[Math.floor(lat.length * 0.95)] ?? 0,
        },
      },
      questions: results,
      answerSummary,
      answers,
    },
    null,
    2,
  )}\n`,
);
out(`\nsaved ${file}`);
await deps.pool.end();

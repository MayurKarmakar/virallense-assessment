import { sql, type SQL } from "drizzle-orm";
import type { Deps } from "../../deps.ts";
import { reciprocalRankFusion } from "./rrf.ts";

export interface Passage {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  versionId: string;
  versionNumber: number;
  pageStart: number | null;
  pageEnd: number | null;
  headingPath: string | null;
  kind: "text" | "table";
  content: string;
  /** Cross-encoder relevance, 0..1. */
  score: number;
}

export interface RetrievalResult {
  /** Best passages, most relevant first. */
  passages: Passage[];
  /** Relevance of the best passage, or 0 when nothing matched. */
  bestScore: number;
  /** Cosine similarity of the nearest chunk to the question embedding, or 0. */
  bestSimilarity: number;
  /** Ready documents in scope. */
  documentsSearched: number;
}

export interface RetrievalTrace {
  vector: string[];
  keyword: string[];
  fused: string[];
}

const CANDIDATES_PER_METHOD = 30;
const RERANK_POOL = 20;
const RERANK_PASSAGE_CHARS = 2000;

/**
 * The one place chunks are read for answering. Both searches are restricted to the caller's rows
 * and, through the join on documents.active_version_id, to the live version of each document.
 */
function scope(userId: string, documentIds: string[] | undefined): SQL {
  const docFilter = documentIds?.length
    ? sql` and d.id in (${sql.join(
        documentIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})`
    : sql``;
  return sql`c.user_id = ${userId}::uuid and d.user_id = ${userId}::uuid${docFilter}`;
}

export async function retrieve(
  deps: Deps,
  userId: string,
  query: string,
  opts: {
    documentIds?: string[];
    onStage?: (stage: "searching" | "reranking", documents?: number) => void;
    /** Receives the chunk ids each stage produced, best first. Used by the eval. */
    trace?: (stages: RetrievalTrace) => void;
  } = {},
): Promise<RetrievalResult> {
  const { db, providers } = deps;
  const where = scope(userId, opts.documentIds);

  const docFilter = opts.documentIds?.length
    ? sql` and id in (${sql.join(
        opts.documentIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})`
    : sql``;
  const docCount = await db.execute<{ n: number }>(
    sql`select count(*)::int as n from documents where user_id = ${userId}::uuid and active_version_id is not null${docFilter}`,
  );
  const documentsSearched = docCount.rows[0]?.n ?? 0;
  opts.onStage?.("searching", documentsSearched);
  if (documentsSearched === 0)
    return { passages: [], bestScore: 0, bestSimilarity: 0, documentsSearched };

  const vector = JSON.stringify(await providers.embedder.embedQuery(query));

  const [byVector, byKeyword] = await Promise.all([
    db.transaction(async (tx) => {
      // pgvector ≥ 0.8: keep scanning the HNSW index until enough rows pass the user filter.
      await tx.execute(sql`set local hnsw.iterative_scan = relaxed_order`);
      await tx.execute(sql`set local hnsw.ef_search = 100`);
      const res = await tx.execute<{ id: string; distance: number }>(sql`
        select id, distance from (
          select c.id, c.embedding <=> ${vector}::vector as distance
          from chunks c
          join documents d on d.active_version_id = c.version_id
          where ${where}
          order by c.embedding <=> ${vector}::vector
          limit ${CANDIDATES_PER_METHOD}
        ) v order by distance`);
      return res.rows;
    }),
    // Keyword search ORs the question's stemmed terms, so a long question still matches passages
    // that share only its rare words (codes, names, figures). ts_rank_cd favours dense matches.
    db
      .execute<{ id: string }>(
        sql`
        with q as (
          select to_tsquery('simple', string_agg(quote_literal(lexeme), ' | ')) as q
          from unnest(to_tsvector('english', ${query}))
        )
        select c.id
        from chunks c
        join documents d on d.active_version_id = c.version_id
        cross join q
        where ${where} and q.q is not null and c.tsv @@ q.q
        order by ts_rank_cd(c.tsv, q.q) desc
        limit ${CANDIDATES_PER_METHOD}`,
      )
      .then((res) => res.rows.map((r) => r.id)),
  ]);

  const bestSimilarity = byVector[0] ? 1 - byVector[0].distance : 0;
  const fused = reciprocalRankFusion([byVector.map((r) => r.id), byKeyword]).slice(0, RERANK_POOL);
  opts.trace?.({
    vector: byVector.map((r) => r.id),
    keyword: byKeyword,
    fused: fused.map((f) => f.id),
  });
  if (fused.length === 0) return { passages: [], bestScore: 0, bestSimilarity, documentsSearched };

  const rows = await db.execute<Omit<Passage, "score">>(sql`
    select c.id as "chunkId", c.document_id as "documentId", d.title as "documentTitle",
           c.version_id as "versionId", v.version_number as "versionNumber",
           c.page_start as "pageStart", c.page_end as "pageEnd", c.heading_path as "headingPath",
           c.kind, c.content
    from chunks c
    join documents d on d.active_version_id = c.version_id
    join document_versions v on v.id = c.version_id
    where ${where} and c.id in (${sql.join(
      fused.map((f) => sql`${f.id}::uuid`),
      sql`, `,
    )})`);

  opts.onStage?.("reranking");
  const candidates = rows.rows;
  const scores = await providers.reranker.score(
    query,
    candidates.map((p) =>
      [p.headingPath, p.content].filter(Boolean).join("\n").slice(0, RERANK_PASSAGE_CHARS),
    ),
  );
  const passages = candidates
    .map((p, i) => ({ ...p, score: scores[i] ?? 0 }))
    .sort((a, b) => b.score - a.score);
  return { passages, bestScore: passages[0]?.score ?? 0, bestSimilarity, documentsSearched };
}

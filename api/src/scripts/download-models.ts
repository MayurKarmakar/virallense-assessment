/**
 * Downloads the embedding and reranking models into MODEL_CACHE_DIR and runs a sanity check.
 * Run once per install (the release script does it on the server) so the API starts without network access to the model hub.
 */
import { configureModelCache, LocalEmbedder, LocalReranker } from "../providers/local-models.ts";

const cacheDir = process.env["MODEL_CACHE_DIR"] ?? ".cache/models";
configureModelCache(cacheDir);
const embedder = new LocalEmbedder(process.env["EMBEDDING_MODEL"] ?? "Xenova/bge-small-en-v1.5");
const reranker = new LocalReranker(
  process.env["RERANK_MODEL"] ?? "mixedbread-ai/mxbai-rerank-xsmall-v1",
);

const t0 = Date.now();
const question = "How many days of annual leave do staff get?";
const passages = [
  "Employees are entitled to 25 days of paid annual leave per year.",
  "The cafeteria opens at 8am on weekdays.",
];
const q = await embedder.embedQuery(question);
const docs = await embedder.embedPassages(passages);
const cos = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);
const scores = await reranker.score(question, passages);
const result = {
  dim: q.length,
  cosine: docs.map((d) => Number(cos(q, d).toFixed(3))),
  rerank: scores.map((s) => Number(s.toFixed(3))),
  ms: Date.now() - t0,
};
process.stdout.write(`${JSON.stringify(result)}\n`);
if (result.dim !== embedder.dim || (scores[0] ?? 0) <= (scores[1] ?? 1)) process.exit(1);

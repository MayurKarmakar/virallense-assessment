import {
  AutoModelForSequenceClassification,
  AutoTokenizer,
  env as hfEnv,
  pipeline,
  type FeatureExtractionPipeline,
  type PreTrainedModel,
  type PreTrainedTokenizer,
  type Tensor,
} from "@huggingface/transformers";
import type { Embedder, Reranker } from "./types.ts";

/**
 * Embedding and reranking run in-process on CPU (ONNX, 8-bit quantised), so document text is never
 * sent anywhere to be embedded. Models download once into MODEL_CACHE_DIR.
 */
export function configureModelCache(dir: string) {
  hfEnv.cacheDir = dir;
}

/** How to run each supported embedding model. Pooling and query prefixes differ per family. */
export interface EmbeddingProfile {
  /** Native output size. */
  dim: number;
  pooling: "cls" | "mean" | "last_token";
  /** Prepended to search queries only; passages are embedded as they are. */
  queryPrefix: string;
  /** Trained with Matryoshka loss, so the first N dimensions can be kept (then renormalised). */
  matryoshka: boolean;
}

const BGE_QUERY = "Represent this sentence for searching relevant passages: ";

export const EMBEDDING_PROFILES: Readonly<Record<string, EmbeddingProfile>> = {
  "Xenova/bge-small-en-v1.5": {
    dim: 384,
    pooling: "cls",
    queryPrefix: BGE_QUERY,
    matryoshka: false,
  },
  "Xenova/bge-base-en-v1.5": {
    dim: 768,
    pooling: "cls",
    queryPrefix: BGE_QUERY,
    matryoshka: false,
  },
  // Left-padding tokenizer, so last-token pooling reads the final real token. Instruction per the model card.
  "onnx-community/Qwen3-Embedding-0.6B-ONNX": {
    dim: 1024,
    pooling: "last_token",
    queryPrefix:
      "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:",
    matryoshka: true,
  },
};

export function embeddingProfile(model: string): EmbeddingProfile {
  const profile = EMBEDDING_PROFILES[model];
  if (!profile) {
    throw new Error(
      `Unknown EMBEDDING_MODEL "${model}". Supported: ${Object.keys(EMBEDDING_PROFILES).join(", ")}`,
    );
  }
  return profile;
}

/** A local ONNX embedding model (8-bit), run with the pooling and query prefix its profile names. */
export class LocalEmbedder implements Embedder {
  readonly dim: number;
  private extractor: Promise<FeatureExtractionPipeline> | undefined;
  private readonly model: string;
  private readonly profile: EmbeddingProfile;

  constructor(model: string) {
    this.model = model;
    this.profile = embeddingProfile(model);
    this.dim = this.profile.dim;
  }

  private load() {
    this.extractor ??= pipeline("feature-extraction", this.model, { dtype: "q8" });
    return this.extractor;
  }

  async embedPassages(texts: string[]) {
    if (texts.length === 0) return [];
    const extractor = await this.load();
    const out: Tensor = await extractor(texts, { pooling: this.profile.pooling, normalize: true });
    return out.tolist() as number[][];
  }

  async embedQuery(text: string) {
    const [v] = await this.embedPassages([`${this.profile.queryPrefix}${text}`]);
    if (!v) throw new Error("embedding failed");
    return v;
  }

  warmUp() {
    return this.load().then(() => undefined);
  }
}

/** Keeps the first `dim` values of a Matryoshka embedding and renormalises them to unit length. */
export function truncateVector(v: number[], dim: number): number[] {
  const head = v.slice(0, dim);
  const norm = Math.hypot(...head) || 1;
  return head.map((x) => x / norm);
}

/** Wraps a Matryoshka-trained embedder so it stores and searches with fewer dimensions. */
export class TruncatedEmbedder implements Embedder {
  readonly dim: number;
  private readonly inner: Embedder;

  constructor(inner: Embedder, dim: number) {
    if (dim > inner.dim)
      throw new Error(`EMBEDDING_DIM ${String(dim)} exceeds the model's ${String(inner.dim)}`);
    this.inner = inner;
    this.dim = dim;
  }

  async embedPassages(texts: string[]) {
    return (await this.inner.embedPassages(texts)).map((v) => truncateVector(v, this.dim));
  }

  async embedQuery(text: string) {
    return truncateVector(await this.inner.embedQuery(text), this.dim);
  }

  warmUp() {
    return this.inner.warmUp?.() ?? Promise.resolve();
  }
}

/** The configured embedder: the model, shortened to EMBEDDING_DIM when that is below its native size. */
export function buildLocalEmbedder(
  model: string,
  dim: number | undefined,
  wrapNative: (e: Embedder) => Embedder = (e) => e,
): Embedder {
  const profile = embeddingProfile(model);
  const native = wrapNative(new LocalEmbedder(model));
  if (dim === undefined || dim === profile.dim) return native;
  if (!profile.matryoshka) {
    throw new Error(
      `${model} can't be shortened to ${String(dim)} dimensions (not Matryoshka-trained).`,
    );
  }
  return new TruncatedEmbedder(native, dim);
}

/**
 * Cross-encoder reranker (default mxbai-rerank-xsmall-v1): reads the question and passage together,
 * so it judges relevance far better than vector similarity, and its score drives the relevance gate.
 */
export class LocalReranker implements Reranker {
  private loaded: Promise<{ tokenizer: PreTrainedTokenizer; model: PreTrainedModel }> | undefined;
  private readonly modelName: string;

  constructor(modelName: string) {
    this.modelName = modelName;
  }

  private load() {
    this.loaded ??= Promise.all([
      AutoTokenizer.from_pretrained(this.modelName),
      AutoModelForSequenceClassification.from_pretrained(this.modelName, { dtype: "q8" }),
    ]).then(([tokenizer, model]) => ({ tokenizer, model }));
    return this.loaded;
  }

  async score(query: string, passages: string[]) {
    if (passages.length === 0) return [];
    const { tokenizer, model } = await this.load();
    const inputs = tokenizer(new Array<string>(passages.length).fill(query), {
      text_pair: passages,
      padding: true,
      truncation: true,
      max_length: 512,
    });
    const { logits } = (await model(inputs)) as { logits: Tensor };
    return (logits.tolist() as number[][]).map((row) => sigmoid(row[0] ?? -20));
  }

  warmUp() {
    return this.load().then(() => undefined);
  }
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

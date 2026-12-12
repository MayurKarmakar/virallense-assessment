import type { z } from "zod";

export interface Embedder {
  readonly dim: number;
  /** Embed passages for storage. Vectors are L2-normalised. */
  embedPassages(texts: string[]): Promise<number[][]>;
  /** Embed a search query (some models use a query-side instruction). */
  embedQuery(text: string): Promise<number[]>;
  /** Load the model ahead of the first request. */
  warmUp?(): Promise<void>;
}

export interface Reranker {
  /** Relevance of each passage to the query, 0..1, in input order. */
  score(query: string, passages: string[]): Promise<number[]>;
  warmUp?(): Promise<void>;
}

export interface LlmRequest {
  system: string;
  user: string;
  maxTokens: number;
  temperature?: number;
  /** Tag used by the fake LLM in tests and in log lines; never sent to the provider. */
  purpose: "answer" | "rewrite" | "summary";
}

export interface Llm {
  /** Ask for a JSON object and validate it. Throws AppError("llm_unavailable") on provider failure. */
  json<S extends z.ZodType>(req: LlmRequest, schema: S): Promise<z.infer<S>>;
  text(req: LlmRequest): Promise<string>;
}

export interface Providers {
  embedder: Embedder;
  reranker: Reranker;
  llm: Llm;
}

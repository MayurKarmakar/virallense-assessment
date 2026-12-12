import { describe, expect, it } from "vitest";
import {
  buildLocalEmbedder,
  embeddingProfile,
  TruncatedEmbedder,
  truncateVector,
} from "../../src/providers/local-models.ts";
import type { Embedder } from "../../src/providers/types.ts";

const norm = (v: number[]) => Math.hypot(...v);

describe("embedding profiles", () => {
  it("knows each supported model's size and pooling", () => {
    expect(embeddingProfile("Xenova/bge-small-en-v1.5")).toMatchObject({
      dim: 384,
      pooling: "cls",
    });
    expect(embeddingProfile("onnx-community/Qwen3-Embedding-0.6B-ONNX")).toMatchObject({
      dim: 1024,
      pooling: "last_token",
      matryoshka: true,
    });
    expect(() => embeddingProfile("nope/model")).toThrow(/Unknown EMBEDDING_MODEL/);
  });

  it("refuses to shorten a model that isn't Matryoshka-trained", () => {
    expect(() => buildLocalEmbedder("Xenova/bge-base-en-v1.5", 256)).toThrow(/not Matryoshka/);
    expect(buildLocalEmbedder("Xenova/bge-base-en-v1.5", 768).dim).toBe(768);
    expect(buildLocalEmbedder("onnx-community/Qwen3-Embedding-0.6B-ONNX", 512).dim).toBe(512);
  });
});

describe("Matryoshka truncation", () => {
  it("keeps the leading dimensions and renormalises", () => {
    const v = truncateVector([3, 4, 12], 2);
    expect(v).toEqual([0.6, 0.8]);
    expect(norm(v)).toBeCloseTo(1, 10);
  });

  it("applies to passages and queries alike", async () => {
    const inner: Embedder = {
      dim: 4,
      embedPassages: (texts) => Promise.resolve(texts.map(() => [0.5, 0.5, 0.5, 0.5])),
      embedQuery: () => Promise.resolve([1, 0, 0, 0]),
    };
    const short = new TruncatedEmbedder(inner, 2);
    const [p] = await short.embedPassages(["a"]);
    expect(p).toHaveLength(2);
    expect(norm(p ?? [])).toBeCloseTo(1, 10);
    expect(await short.embedQuery("q")).toEqual([1, 0]);
    expect(() => new TruncatedEmbedder(inner, 8)).toThrow(/exceeds/);
  });
});

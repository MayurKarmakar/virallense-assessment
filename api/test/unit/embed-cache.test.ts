import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decodeVector, encodeVector, MeasuredEmbedder } from "../../eval/real/embed-cache.ts";
import type { Embedder } from "../../src/providers/types.ts";

const DIM = 1024;
const vec = (seed: number) =>
  Array.from({ length: DIM }, (_, i) => Math.fround(Math.sin(seed * 31 + i)));
const fake: Embedder = {
  dim: DIM,
  embedPassages: (texts) => Promise.resolve(texts.map((t) => vec(t.length))),
  embedQuery: (t) => Promise.resolve(vec(t.length)),
};

describe("eval embedding cache", () => {
  it("round-trips many vectors exactly (small Buffers share a pool)", () => {
    const vs = Array.from({ length: 50 }, (_, i) => vec(i));
    const decoded = vs.map(encodeVector).map(decodeVector);
    expect(decoded).toEqual(vs);
  });

  it("returns the same vectors from the file in a new process", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "embcache-")), "c.jsonl");
    const texts = Array.from({ length: 40 }, (_, i) => "x".repeat(i + 1));
    const first = await new MeasuredEmbedder(fake, file).embedPassages(texts);
    const reloaded = new MeasuredEmbedder(fake, file);
    expect(reloaded.cachedVectors).toBe(40);
    expect(await reloaded.embedPassages(texts)).toEqual(first);
    expect(reloaded.stats.passagesEmbedded).toBe(0);
  });
});

import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Embedder } from "../../src/providers/types.ts";

/**
 * Wraps the native (full-size) embedder for evals. It times the model, and with a file it keeps
 * passage vectors between runs, so a re-run only embeds chunks whose text changed. Queries are never cached, so
 * query latency stays real in every run.
 */
export class MeasuredEmbedder implements Embedder {
  readonly dim: number;
  readonly stats = {
    passagesEmbedded: 0,
    passagesFromCache: 0,
    passageMs: 0,
    queries: 0,
    queryMs: 0,
  };
  private readonly inner: Embedder;
  private readonly file: string | undefined;
  private readonly cache = new Map<string, number[]>();

  constructor(inner: Embedder, file?: string) {
    this.inner = inner;
    this.dim = inner.dim;
    this.file = file;
    if (file && existsSync(file)) {
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (!line) continue;
        const { h, v } = JSON.parse(line) as { h: string; v: string };
        const vector = decodeVector(v);
        if (vector.length === inner.dim) this.cache.set(h, vector);
      }
    }
    if (file) mkdirSync(dirname(file), { recursive: true });
  }

  get cachedVectors() {
    return this.cache.size;
  }

  async embedPassages(texts: string[]) {
    const keys = texts.map((t) => createHash("sha1").update(t).digest("hex"));
    const seen = new Set<string>();
    const missing: number[] = [];
    keys.forEach((k, i) => {
      if (this.cache.has(k) || seen.has(k)) return;
      seen.add(k);
      missing.push(i);
    });
    if (missing.length) {
      const t0 = performance.now();
      const vectors = await this.inner.embedPassages(missing.map((i) => texts[i] ?? ""));
      this.stats.passageMs += performance.now() - t0;
      this.stats.passagesEmbedded += missing.length;
      const lines: string[] = [];
      missing.forEach((i, j) => {
        const key = keys[i];
        const v = vectors[j];
        if (!key || !v) return;
        this.cache.set(key, v);
        lines.push(JSON.stringify({ h: key, v: encodeVector(v) }));
      });
      if (this.file && lines.length) appendFileSync(this.file, `${lines.join("\n")}\n`);
    }
    this.stats.passagesFromCache += texts.length - missing.length;
    return keys.map((k) => {
      const v = this.cache.get(k);
      if (!v) throw new Error("embedding missing from cache");
      return v;
    });
  }

  async embedQuery(text: string) {
    const t0 = performance.now();
    const v = await this.inner.embedQuery(text);
    this.stats.queryMs += performance.now() - t0;
    this.stats.queries++;
    return v;
  }

  warmUp() {
    return this.inner.warmUp?.() ?? Promise.resolve();
  }
}

/**
 * Float32 vectors as base64. Decoding copies the bytes first: a small Buffer is a view into a
 * shared pool, so reading its `.buffer` directly returns other data at the wrong offset.
 */
export const encodeVector = (v: number[]) =>
  Buffer.from(new Float32Array(v).buffer).toString("base64");
export const decodeVector = (s: string) =>
  Array.from(new Float32Array(Uint8Array.from(Buffer.from(s, "base64")).buffer));

import { createHash } from "node:crypto";
import type { z } from "zod";
import { contentTokens } from "../lib/text.ts";
import type { Embedder, Llm, LlmRequest, Reranker } from "./types.ts";

/**
 * Deterministic stand-ins used by tests and by `MODEL_PROVIDER=fake` / `LLM_PROVIDER=fake` for
 * offline development. They are crude but behave the right way round: shared words score higher.
 */
export class FakeEmbedder implements Embedder {
  readonly dim = 384;

  embedPassages(texts: string[]) {
    return Promise.resolve(texts.map((t) => this.vec(t)));
  }

  embedQuery(text: string) {
    return Promise.resolve(this.vec(text));
  }

  private vec(text: string) {
    const v = new Array<number>(this.dim).fill(0);
    for (const tok of contentTokens(text)) {
      const h = createHash("sha1").update(tok).digest();
      const idx = h.readUInt16BE(0) % this.dim;
      v[idx] = (v[idx] ?? 0) + 1;
    }
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => x / norm);
  }
}

export class FakeReranker implements Reranker {
  score(query: string, passages: string[]) {
    const q = new Set(contentTokens(query));
    return Promise.resolve(
      passages.map((p) => {
        if (q.size === 0) return 0;
        const words = new Set(contentTokens(p));
        let hit = 0;
        for (const t of q) if (words.has(t)) hit++;
        return hit / q.size;
      }),
    );
  }
}

export type FakeLlmHandler = (req: LlmRequest) => string;

/**
 * Default behaviour: answers by quoting the first sentence of source S1, rewrites a follow-up to
 * itself, and writes a generic summary. Tests can swap the handler to script any reply.
 */
export class FakeLlm implements Llm {
  handler: FakeLlmHandler = defaultFakeHandler;
  readonly calls: LlmRequest[] = [];

  json<S extends z.ZodType>(req: LlmRequest, schema: S): Promise<z.infer<S>> {
    this.calls.push(req);
    return Promise.resolve(schema.parse(JSON.parse(this.handler(req))));
  }

  text(req: LlmRequest) {
    this.calls.push(req);
    return Promise.resolve(this.handler(req));
  }
}

export function defaultFakeHandler(req: LlmRequest): string {
  switch (req.purpose) {
    case "rewrite":
      return /Follow-up question:\s*([\s\S]*)$/.exec(req.user)?.[1]?.trim() ?? req.user;
    case "summary":
      return JSON.stringify({
        summary: "A document uploaded for testing.",
        questions: ["What is this document about?", "What are the key figures?", "Who is it for?"],
      });
    case "answer": {
      const m = /<source id="(S\d+)"[^>]*>\n?([\s\S]*?)<\/source>/.exec(req.user);
      if (!m?.[1] || !m[2]) return JSON.stringify({ answerable: false, answer: "", citations: [] });
      const body = m[2]
        .split("\n")
        .filter((l) => l.trim() && !/^\s*[#|]/.test(l))
        .join(" ");
      const sentence = (/[^.!?]+[.!?]?/.exec(body.trim())?.[0] ?? body).trim();
      return JSON.stringify({
        answerable: true,
        answer: `${sentence} [${m[1]}]`,
        citations: [{ source: m[1], quote: sentence }],
      });
    }
  }
}

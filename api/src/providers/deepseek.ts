import OpenAI from "openai";
import type { z } from "zod";
import { AppError } from "../lib/errors.ts";
import type { Logger } from "../lib/logger.ts";
import type { Llm, LlmRequest } from "./types.ts";

/** DeepSeek speaks the OpenAI chat-completions protocol. */
export class DeepSeekLlm implements Llm {
  private readonly client: OpenAI;
  private readonly model: string;
  private readonly log: Logger;
  /** Why the last completion stopped ("length" means it hit maxTokens mid-reply). */
  private lastFinish: string | null = null;

  constructor(opts: { apiKey: string; baseURL: string; model: string }, log: Logger) {
    this.client = new OpenAI({
      apiKey: opts.apiKey,
      baseURL: opts.baseURL,
      timeout: 60_000,
      maxRetries: 2,
    });
    this.model = opts.model;
    this.log = log;
  }

  private async complete(req: LlmRequest, json: boolean) {
    const started = Date.now();
    try {
      const res = await this.client.chat.completions.create({
        model: this.model,
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
        // DeepSeek documents max_tokens; the OpenAI SDK marks it deprecated in favour of an OpenAI-only field.
        // eslint-disable-next-line @typescript-eslint/no-deprecated
        max_tokens: req.maxTokens,
        temperature: req.temperature ?? 0.1,
        ...(json ? { response_format: { type: "json_object" as const } } : {}),
      });
      const content = res.choices[0]?.message.content ?? "";
      this.lastFinish = res.choices[0]?.finish_reason ?? null;
      this.log.info(
        {
          purpose: req.purpose,
          ms: Date.now() - started,
          promptTokens: res.usage?.prompt_tokens,
          completionTokens: res.usage?.completion_tokens,
        },
        "llm call",
      );
      return content;
    } catch (err) {
      const status: unknown = err instanceof OpenAI.APIError ? err.status : undefined;
      this.log.warn({ purpose: req.purpose, status, ms: Date.now() - started }, "llm call failed");
      throw new AppError(
        "llm_unavailable",
        "The answering service is unavailable right now. Please try again.",
      );
    }
  }

  async json<S extends z.ZodType>(req: LlmRequest, schema: S): Promise<z.infer<S>> {
    let maxTokens = req.maxTokens;
    for (let attempt = 0; attempt < 3; attempt++) {
      const raw = await this.complete({ ...req, maxTokens }, true);
      const parsed = safeJson(raw);
      const result = schema.safeParse(parsed);
      if (result.success) return result.data;
      // Field paths and error codes only: the reply itself may quote the user's documents.
      this.log.warn(
        {
          purpose: req.purpose,
          attempt,
          json: parsed !== undefined,
          finish: this.lastFinish,
          issues: result.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}:${i.code}`),
        },
        "llm returned JSON that failed validation",
      );
      // Cut off at the token limit (a long list with a quote per item): retry with more room.
      if (this.lastFinish === "length") maxTokens = Math.min(maxTokens * 2, 5000);
    }
    throw new AppError(
      "llm_unavailable",
      "The answering service returned an unusable reply. Please try again.",
    );
  }

  text(req: LlmRequest) {
    return this.complete(req, false);
  }
}

function safeJson(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

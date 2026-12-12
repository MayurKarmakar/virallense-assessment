import type { AskStage } from "@docchat/shared";
import type { Deps } from "../../deps.ts";
import { retrieve, type Passage } from "../retrieval/retrieve.ts";
import { buildAnswerPrompt, buildRewritePrompt, LlmAnswer } from "./prompts.ts";
import { verifyAnswer, type VerifiedCitation } from "./verify.ts";

/** Passages handed to the model: the best few, as long as they are at least loosely relevant. */
const MAX_SOURCES = 6;
const MAX_CLOSEST = 3;

export type AnswerOutcome =
  | { status: "answered"; text: string; citations: VerifiedCitation[]; standaloneQuestion: string }
  | {
      status: "not_found";
      text: string;
      closest: Passage[];
      standaloneQuestion: string;
      reason: string;
    };

export const NOT_FOUND_TEXT =
  "I couldn't find this in your documents. The closest passages are below, in case they help you narrow the question.";
export const NO_DOCUMENTS_TEXT =
  "You don't have any ready documents to search yet. Upload a document and ask again once it's ready.";

export interface AskInput {
  userId: string;
  question: string;
  history: { role: "user" | "assistant"; content: string }[];
  documentIds?: string[];
  onStage: (stage: AskStage, documents?: number) => void;
}

/**
 * rewrite → retrieve → gate → generate → verify. Two gates stand between retrieval and the user:
 * the best passage must clear the relevance threshold before the model is asked at all, and the
 * model's answer must quote its sources verbatim to be shown.
 */
export async function answerQuestion(deps: Deps, input: AskInput): Promise<AnswerOutcome> {
  const { llm } = deps.providers;
  const tau = deps.env.RETRIEVAL_MIN_SCORE;

  let standalone = input.question;
  if (input.history.length > 0) {
    input.onStage("rewriting");
    try {
      const rewritten = (
        await llm.text({
          purpose: "rewrite",
          maxTokens: 200,
          temperature: 0,
          ...buildRewritePrompt(input.history, input.question),
        })
      ).trim();
      if (rewritten && rewritten.length <= 1000) standalone = rewritten;
    } catch {
      // Fall back to the question as asked.
    }
  }

  const retrieval = await retrieve(deps, input.userId, standalone, {
    ...(input.documentIds ? { documentIds: input.documentIds } : {}),
    onStage: input.onStage,
  });
  if (retrieval.documentsSearched === 0) {
    return {
      status: "not_found",
      text: NO_DOCUMENTS_TEXT,
      closest: [],
      standaloneQuestion: standalone,
      reason: "no_documents",
    };
  }
  const closest = retrieval.passages.slice(0, MAX_CLOSEST);
  if (retrieval.bestScore < tau) {
    deps.log.info(
      { userId: input.userId, best: Number(retrieval.bestScore.toFixed(3)), tau },
      "below relevance threshold",
    );
    return {
      status: "not_found",
      text: NOT_FOUND_TEXT,
      closest,
      standaloneQuestion: standalone,
      reason: "low_relevance",
    };
  }

  const sources = retrieval.passages.filter((p) => p.score >= tau / 2).slice(0, MAX_SOURCES);
  input.onStage("generating");
  const raw = await llm.json(
    {
      purpose: "answer",
      // Room for a long answer plus a quote per citation; 1,200 cut long answers off mid-JSON.
      maxTokens: 2500,
      temperature: 0.1,
      ...buildAnswerPrompt(standalone, sources),
    },
    LlmAnswer,
  );
  input.onStage("verifying");
  const verified = verifyAnswer(raw, sources, standalone);
  if (verified.status === "not_found") {
    deps.log.info(
      { userId: input.userId, reason: verified.reason, cited: raw.citations.length },
      "answer refused",
    );
    return {
      status: "not_found",
      text: NOT_FOUND_TEXT,
      closest,
      standaloneQuestion: standalone,
      reason: verified.reason,
    };
  }
  if (verified.removedClaims > 0) {
    deps.log.info(
      { userId: input.userId, removed: verified.removedClaims },
      "unverified claims removed",
    );
  }
  return {
    status: "answered",
    text: verified.answer,
    citations: verified.citations,
    standaloneQuestion: standalone,
  };
}

import type { AskStage } from "@docchat/shared";
import { plural } from "./format.ts";

export type StageStep = {
  key: AskStage | "starting";
  label: string;
  description: string | undefined;
  status: "complete" | "active";
};

const ORDER: readonly (AskStage | "starting")[] = [
  "starting",
  "rewriting",
  "searching",
  "reranking",
  "generating",
  "verifying",
];

const LABELS: Record<AskStage | "starting", string> = {
  starting: "Question sent",
  rewriting: "Reading your question",
  searching: "Searching your documents",
  reranking: "Picking the best passages",
  generating: "Writing the answer",
  verifying: "Checking citations",
};

/**
 * The steps reached so far, oldest first, ending with the active one. Steps the server skipped
 * never show up, and later steps appear only when they start, so the list never promises work
 * that may not happen.
 */
export function stageSteps(
  stage: AskStage | "starting",
  documents: number | undefined,
): StageStep[] {
  const reached = ORDER.slice(0, ORDER.indexOf(stage) + 1);
  return reached.map((key) => ({
    key,
    label: LABELS[key],
    description:
      key === "searching" && documents !== undefined ? plural(documents, "document") : undefined,
    status: key === stage ? "active" : "complete",
  }));
}

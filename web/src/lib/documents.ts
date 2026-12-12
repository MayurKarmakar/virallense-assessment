import type { DocumentVersion, DocumentWarning, IngestStage } from "@docchat/shared";
import { ACCEPTED_EXTENSIONS } from "./constants.ts";
import { formatBytes } from "./format.ts";

export const STAGE_LABEL: Record<IngestStage, string> = {
  queued: "Waiting in line",
  parsing: "Reading the file",
  chunking: "Splitting into passages",
  embedding: "Indexing passages",
  activating: "Going live",
  summarising: "Writing a summary",
  done: "Done",
};

export const WARNING_LABEL: Record<DocumentWarning["code"], string> = {
  pages_without_text: "Scanned pages not read",
  possible_instructions: "Contains instruction-like text",
  summary_unavailable: "No summary",
  truncated_table: "Large table cut short",
  not_english: "Mostly not English",
};

export const isInProgress = (v: Pick<DocumentVersion, "status"> | null) =>
  v?.status === "queued" || v?.status === "processing";

/** Checks a file against the account's limits before it is sent. Returns a reason, or null if fine. */
export function checkFile(file: File, limits: { maxUploadBytes: number }): string | null {
  const name = file.name.toLowerCase();
  if (!ACCEPTED_EXTENSIONS.some((ext) => name.endsWith(ext))) {
    return "Only PDF, DOCX, TXT and Markdown files are supported.";
  }
  if (file.size === 0) return "This file is empty.";
  if (file.size > limits.maxUploadBytes) {
    return `This file is ${formatBytes(file.size)}. The limit is ${formatBytes(limits.maxUploadBytes)}.`;
  }
  return null;
}

export function titleFromFilename(name: string): string {
  return name.replace(/\.[^.]+$/, "");
}

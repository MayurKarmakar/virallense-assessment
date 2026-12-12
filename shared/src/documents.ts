import { z } from "zod";

export const VersionStatus = z.enum(["queued", "processing", "ready", "failed", "superseded"]);
export type VersionStatus = z.infer<typeof VersionStatus>;

export const IngestStage = z.enum([
  "queued",
  "parsing",
  "chunking",
  "embedding",
  "activating",
  "summarising",
  "done",
]);
export type IngestStage = z.infer<typeof IngestStage>;

export const WarningCode = z.enum([
  "pages_without_text",
  "possible_instructions",
  "summary_unavailable",
  "truncated_table",
  "not_english",
]);
export type WarningCode = z.infer<typeof WarningCode>;

export const DocumentWarning = z.object({
  code: WarningCode,
  message: z.string(),
  pages: z.array(z.number().int()).optional(),
});
export type DocumentWarning = z.infer<typeof DocumentWarning>;

export const FileKind = z.enum(["pdf", "docx", "txt", "md"]);
export type FileKind = z.infer<typeof FileKind>;

export const DocumentVersion = z.object({
  id: z.uuid(),
  versionNumber: z.number().int(),
  filename: z.string(),
  fileKind: FileKind,
  byteSize: z.number().int(),
  status: VersionStatus,
  stage: IngestStage,
  progress: z.number().int().min(0).max(100),
  error: z.string().nullable(),
  pageCount: z.number().int().nullable(),
  chunkCount: z.number().int().nullable(),
  warnings: z.array(DocumentWarning),
  summary: z.string().nullable(),
  suggestedQuestions: z.array(z.string()),
  createdAt: z.iso.datetime(),
  activatedAt: z.iso.datetime().nullable(),
  supersededAt: z.iso.datetime().nullable(),
});
export type DocumentVersion = z.infer<typeof DocumentVersion>;

export const DocumentSummary = z.object({
  id: z.uuid(),
  title: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  /** The version that answers questions. Null until the first version is ready. */
  activeVersion: DocumentVersion.nullable(),
  /** The newest version, when it is still being processed or failed. */
  pendingVersion: DocumentVersion.nullable(),
});
export type DocumentSummary = z.infer<typeof DocumentSummary>;

export const DocumentListResponse = z.object({ documents: z.array(DocumentSummary) });
export type DocumentListResponse = z.infer<typeof DocumentListResponse>;

export const DocumentDetail = DocumentSummary.extend({ versions: z.array(DocumentVersion) });
export type DocumentDetail = z.infer<typeof DocumentDetail>;

export const DocumentResponse = z.object({ document: DocumentDetail });
export type DocumentResponse = z.infer<typeof DocumentResponse>;

export const RenameDocumentBody = z.object({ title: z.string().trim().min(1).max(200) });
export type RenameDocumentBody = z.infer<typeof RenameDocumentBody>;

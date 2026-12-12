import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import type { DocumentWarning, FileKind } from "@docchat/shared";

export const EMBEDDING_DIM = 384;

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const id = () => uuid("id").primaryKey().defaultRandom();
/** Every user-owned row carries user_id and goes when the user goes. */
const userId = () =>
  uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

export const versionStatus = pgEnum("version_status", [
  "queued",
  "processing",
  "ready",
  "failed",
  "superseded",
]);
export const ingestStage = pgEnum("ingest_stage", [
  "queued",
  "parsing",
  "chunking",
  "embedding",
  "activating",
  "summarising",
  "done",
]);
export const chunkKind = pgEnum("chunk_kind", ["text", "table"]);
export const messageRole = pgEnum("message_role", ["user", "assistant"]);
export const messageStatus = pgEnum("message_status", [
  "answered",
  "not_found",
  "redacted",
  "error",
]);
export const citationKind = pgEnum("citation_kind", ["cited", "closest"]);

export const users = pgTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: createdAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    /** sha256 of the cookie token; the token itself is never stored. */
    id: text("id").primaryKey(),
    userId: userId(),
    createdAt: createdAt(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const documents = pgTable(
  "documents",
  {
    id: id(),
    userId: userId(),
    title: text("title").notNull(),
    /** The only version retrieval may read. Switched in one transaction when a new version is ready. */
    activeVersionId: uuid("active_version_id").references((): AnyPgColumn => documentVersions.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("documents_user_idx").on(t.userId)],
);

export const documentVersions = pgTable(
  "document_versions",
  {
    id: id(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    userId: userId(),
    versionNumber: integer("version_number").notNull(),
    filename: text("filename").notNull(),
    fileKind: text("file_kind").$type<FileKind>().notNull(),
    byteSize: integer("byte_size").notNull(),
    sha256: text("sha256").notNull(),
    status: versionStatus("status").notNull().default("queued"),
    stage: ingestStage("stage").notNull().default("queued"),
    progress: integer("progress").notNull().default(0),
    error: text("error"),
    pageCount: integer("page_count"),
    chunkCount: integer("chunk_count"),
    warnings: jsonb("warnings").$type<DocumentWarning[]>().notNull().default([]),
    injectionSuspect: boolean("injection_suspect").notNull().default(false),
    summary: text("summary"),
    suggestedQuestions: jsonb("suggested_questions").$type<string[]>().notNull().default([]),
    jobId: text("job_id"),
    createdAt: createdAt(),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    supersededAt: timestamp("superseded_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("document_versions_doc_number_uq").on(t.documentId, t.versionNumber),
    index("document_versions_user_idx").on(t.userId),
    index("document_versions_user_sha_idx").on(t.userId, t.sha256),
  ],
);

/**
 * The uploaded file, held only until ingestion finishes and then deleted. Kept in Postgres (not
 * on disk) so a restart on an ephemeral host can't lose it, and so deleting the document removes it
 * in the same transaction.
 */
export const versionSources = pgTable("version_sources", {
  versionId: uuid("version_id")
    .primaryKey()
    .references(() => documentVersions.id, { onDelete: "cascade" }),
  userId: userId(),
  bytes: bytea("bytes").notNull(),
});

export const chunks = pgTable(
  "chunks",
  {
    id: id(),
    versionId: uuid("version_id")
      .notNull()
      .references(() => documentVersions.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    userId: userId(),
    ordinal: integer("ordinal").notNull(),
    pageStart: integer("page_start"),
    pageEnd: integer("page_end"),
    headingPath: text("heading_path"),
    kind: chunkKind("kind").notNull(),
    content: text("content").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIM }).notNull(),
    tsv: tsvector("tsv")
      .notNull()
      .generatedAlwaysAs(sql`to_tsvector('english', coalesce(heading_path, '') || ' ' || content)`),
  },
  (t) => [
    index("chunks_user_version_idx").on(t.userId, t.versionId),
    index("chunks_version_idx").on(t.versionId),
    index("chunks_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("chunks_tsv_idx").using("gin", t.tsv),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    userId: userId(),
    title: text("title").notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("conversations_user_idx").on(t.userId, t.updatedAt)],
);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: userId(),
    role: messageRole("role").notNull(),
    content: text("content").notNull(),
    status: messageStatus("status").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId, t.createdAt),
    index("messages_user_created_idx").on(t.userId, t.createdAt),
  ],
);

export const messageCitations = pgTable(
  "message_citations",
  {
    id: id(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: userId(),
    marker: integer("marker").notNull(),
    kind: citationKind("kind").notNull(),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    /** Kept when a version is superseded, so the citation can say "from v1, since replaced". */
    versionId: uuid("version_id")
      .notNull()
      .references(() => documentVersions.id, { onDelete: "cascade" }),
    /** Null once the cited version's chunks are deleted (superseded). */
    chunkId: uuid("chunk_id").references(() => chunks.id, { onDelete: "set null" }),
    pageStart: integer("page_start"),
    pageEnd: integer("page_end"),
    headingPath: text("heading_path"),
    quote: text("quote").notNull(),
  },
  (t) => [
    index("message_citations_message_idx").on(t.messageId),
    index("message_citations_user_doc_idx").on(t.userId, t.documentId),
  ],
);

/**
 * One row per question asked, for the daily limits. Kept apart from messages so deleting a
 * conversation doesn't reset the count. Holds no content; when the account goes, the row loses its
 * user id but still counts toward the service-wide limit for the day. Rows older than two days are
 * pruned as new ones are written.
 */
export const questionUsage = pgTable(
  "question_usage",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("question_usage_user_created_idx").on(t.userId, t.createdAt),
    index("question_usage_created_idx").on(t.createdAt),
  ],
);

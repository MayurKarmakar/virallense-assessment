import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type {
  Citation,
  CitationDetail,
  Conversation,
  Message,
  VersionStatus,
} from "@docchat/shared";
import type { DbOrTx } from "../../db/client.ts";
import {
  chunks,
  conversations,
  documents,
  documentVersions,
  messageCitations,
  messages,
} from "../../db/schema.ts";
import { iso } from "../../lib/time.ts";

/** Every function takes the caller's userId and filters on it. */

export const toConversation = (c: typeof conversations.$inferSelect): Conversation => ({
  id: c.id,
  title: c.title,
  createdAt: iso(c.createdAt),
  updatedAt: iso(c.updatedAt),
});

export async function getConversation(db: DbOrTx, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)));
  return row ?? null;
}

export async function listConversations(db: DbOrTx, userId: string) {
  return db
    .select()
    .from(conversations)
    .where(eq(conversations.userId, userId))
    .orderBy(desc(conversations.updatedAt));
}

const citationColumns = {
  id: messageCitations.id,
  messageId: messageCitations.messageId,
  marker: messageCitations.marker,
  kind: messageCitations.kind,
  documentId: messageCitations.documentId,
  documentTitle: documents.title,
  versionId: messageCitations.versionId,
  versionNumber: documentVersions.versionNumber,
  versionStatus: documentVersions.status,
  pageStart: messageCitations.pageStart,
  pageEnd: messageCitations.pageEnd,
  headingPath: messageCitations.headingPath,
  quote: messageCitations.quote,
  chunkId: messageCitations.chunkId,
};

interface CitationRow {
  id: string;
  marker: number;
  kind: "cited" | "closest";
  documentId: string;
  documentTitle: string | null;
  versionId: string;
  versionNumber: number | null;
  versionStatus: VersionStatus | null;
  pageStart: number | null;
  pageEnd: number | null;
  headingPath: string | null;
  quote: string;
}

function toCitation(r: CitationRow): Citation {
  return {
    id: r.id,
    marker: r.marker,
    kind: r.kind,
    documentId: r.documentId,
    documentTitle: r.documentTitle ?? "Deleted document",
    versionId: r.versionId,
    versionNumber: r.versionNumber,
    pageStart: r.pageStart,
    pageEnd: r.pageEnd,
    headingPath: r.headingPath,
    quote: r.quote,
    state:
      r.versionStatus === null
        ? "deleted"
        : r.versionStatus === "superseded"
          ? "superseded"
          : "current",
  };
}

export async function listMessages(
  db: DbOrTx,
  userId: string,
  conversationId: string,
): Promise<Message[]> {
  const rows = await db
    .select()
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.userId, userId)))
    .orderBy(asc(messages.createdAt));
  const cites = rows.length
    ? await db
        .select(citationColumns)
        .from(messageCitations)
        .leftJoin(documents, eq(documents.id, messageCitations.documentId))
        .leftJoin(documentVersions, eq(documentVersions.id, messageCitations.versionId))
        .where(
          and(
            eq(messageCitations.userId, userId),
            inArray(
              messageCitations.messageId,
              rows.map((r) => r.id),
            ),
          ),
        )
        .orderBy(asc(messageCitations.marker))
    : [];
  return rows.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    status: m.status,
    createdAt: iso(m.createdAt),
    citations: cites.filter((c) => c.messageId === m.id).map(toCitation),
  }));
}

export async function getMessage(
  db: DbOrTx,
  userId: string,
  messageId: string,
): Promise<Message | null> {
  const [m] = await db
    .select({ conversationId: messages.conversationId })
    .from(messages)
    .where(and(eq(messages.id, messageId), eq(messages.userId, userId)));
  if (!m) return null;
  return (await listMessages(db, userId, m.conversationId)).find((x) => x.id === messageId) ?? null;
}

export async function getCitationDetail(
  db: DbOrTx,
  userId: string,
  citationId: string,
): Promise<CitationDetail | null> {
  const [row] = await db
    .select({ ...citationColumns, passage: chunks.content })
    .from(messageCitations)
    .leftJoin(documents, eq(documents.id, messageCitations.documentId))
    .leftJoin(documentVersions, eq(documentVersions.id, messageCitations.versionId))
    .leftJoin(chunks, and(eq(chunks.id, messageCitations.chunkId), eq(chunks.userId, userId)))
    .where(and(eq(messageCitations.id, citationId), eq(messageCitations.userId, userId)));
  if (!row) return null;
  return { ...toCitation(row), passage: row.passage };
}

/** Recent turns for rewriting follow-ups. Redacted and failed answers are left out. */
export async function recentHistory(db: DbOrTx, userId: string, conversationId: string, limit = 6) {
  const rows = await db
    .select({ role: messages.role, content: messages.content, status: messages.status })
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.userId, userId)))
    .orderBy(desc(messages.createdAt))
    .limit(limit);
  return rows
    .reverse()
    .filter((m) => m.status !== "redacted" && m.status !== "error")
    .map((m) => ({ role: m.role, content: m.content }));
}

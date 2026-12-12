import { and, asc, desc, eq, inArray, max } from "drizzle-orm";
import type { DocumentDetail, DocumentSummary, DocumentVersion } from "@docchat/shared";
import type { DbOrTx } from "../../db/client.ts";
import { documents, documentVersions } from "../../db/schema.ts";
import { iso, isoOrNull } from "../../lib/time.ts";

type DocumentRow = typeof documents.$inferSelect;
type VersionRow = typeof documentVersions.$inferSelect;

/** Every function here takes the caller's userId and filters on it. There is no unscoped variant. */

export async function getDocument(db: DbOrTx, userId: string, documentId: string) {
  const [doc] = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)));
  return doc ?? null;
}

export async function listVersions(db: DbOrTx, userId: string, documentIds: string[]) {
  if (documentIds.length === 0) return [];
  return db
    .select()
    .from(documentVersions)
    .where(
      and(eq(documentVersions.userId, userId), inArray(documentVersions.documentId, documentIds)),
    )
    .orderBy(desc(documentVersions.versionNumber));
}

export async function listDocuments(db: DbOrTx, userId: string): Promise<DocumentSummary[]> {
  const docs = await db
    .select()
    .from(documents)
    .where(eq(documents.userId, userId))
    .orderBy(desc(documents.updatedAt));
  const versions = await listVersions(
    db,
    userId,
    docs.map((d) => d.id),
  );
  return docs.map((d) =>
    toSummary(
      d,
      versions.filter((v) => v.documentId === d.id),
    ),
  );
}

export async function getDocumentDetail(
  db: DbOrTx,
  userId: string,
  documentId: string,
): Promise<DocumentDetail | null> {
  const doc = await getDocument(db, userId, documentId);
  if (!doc) return null;
  const versions = await listVersions(db, userId, [doc.id]);
  return { ...toSummary(doc, versions), versions: versions.map(toVersion) };
}

export async function nextVersionNumber(db: DbOrTx, userId: string, documentId: string) {
  const [row] = await db
    .select({ n: max(documentVersions.versionNumber) })
    .from(documentVersions)
    .where(and(eq(documentVersions.documentId, documentId), eq(documentVersions.userId, userId)));
  return (row?.n ?? 0) + 1;
}

/** A document of this user whose current or in-flight version has exactly these bytes. */
export async function findBySha(db: DbOrTx, userId: string, sha256: string) {
  const [row] = await db
    .select({
      documentId: documentVersions.documentId,
      title: documents.title,
      status: documentVersions.status,
    })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .where(
      and(
        eq(documentVersions.userId, userId),
        eq(documentVersions.sha256, sha256),
        inArray(documentVersions.status, ["queued", "processing", "ready"]),
      ),
    )
    .orderBy(asc(documentVersions.createdAt))
    .limit(1);
  return row ?? null;
}

export function toVersion(v: VersionRow): DocumentVersion {
  return {
    id: v.id,
    versionNumber: v.versionNumber,
    filename: v.filename,
    fileKind: v.fileKind,
    byteSize: v.byteSize,
    status: v.status,
    stage: v.stage,
    progress: v.progress,
    error: v.error,
    pageCount: v.pageCount,
    chunkCount: v.chunkCount,
    warnings: v.warnings,
    summary: v.summary,
    suggestedQuestions: v.suggestedQuestions,
    createdAt: iso(v.createdAt),
    activatedAt: isoOrNull(v.activatedAt),
    supersededAt: isoOrNull(v.supersededAt),
  };
}

/** versions must be sorted newest first. */
function toSummary(doc: DocumentRow, versions: VersionRow[]): DocumentSummary {
  const active = versions.find((v) => v.id === doc.activeVersionId) ?? null;
  const newest = versions[0];
  const pending =
    newest &&
    newest.id !== active?.id &&
    (!active || newest.versionNumber > active.versionNumber) &&
    newest.status !== "superseded"
      ? newest
      : null;
  return {
    id: doc.id,
    title: doc.title,
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
    activeVersion: active ? toVersion(active) : null,
    pendingVersion: pending ? toVersion(pending) : null,
  };
}

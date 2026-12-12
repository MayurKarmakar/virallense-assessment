import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { chunks, documents, documentVersions } from "../../db/schema.ts";

export type ActivationResult = "activated" | "stale" | "gone";

/**
 * Makes a fully-indexed version the one that answers questions, in a single transaction:
 * point the document at it, mark the previous version superseded, delete the previous version's
 * chunks. Retrieval joins on documents.active_version_id, so a question sees either the old version
 * or the new one, never a mix, and never the old one after this commits.
 *
 * If a newer version was activated first (v3 finished before v2), the older one is retired instead.
 */
export async function activateVersion(
  db: Db,
  userId: string,
  documentId: string,
  versionId: string,
  chunkCount: number,
): Promise<ActivationResult> {
  return db.transaction(async (tx) => {
    const [doc] = await tx
      .select({ activeVersionId: documents.activeVersionId })
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
      .for("update");
    if (!doc) return "gone";

    const [version] = await tx
      .select({ versionNumber: documentVersions.versionNumber })
      .from(documentVersions)
      .where(and(eq(documentVersions.id, versionId), eq(documentVersions.userId, userId)));
    if (!version) return "gone";

    const now = new Date();
    if (doc.activeVersionId) {
      const [active] = await tx
        .select({ versionNumber: documentVersions.versionNumber })
        .from(documentVersions)
        .where(eq(documentVersions.id, doc.activeVersionId));
      if (active && active.versionNumber > version.versionNumber) {
        await tx.delete(chunks).where(eq(chunks.versionId, versionId));
        await tx
          .update(documentVersions)
          .set({
            status: "superseded",
            stage: "done",
            progress: 100,
            chunkCount,
            supersededAt: now,
          })
          .where(eq(documentVersions.id, versionId));
        return "stale";
      }
    }

    await tx
      .update(documents)
      .set({ activeVersionId: versionId, updatedAt: now })
      .where(eq(documents.id, documentId));
    if (doc.activeVersionId) {
      await tx
        .update(documentVersions)
        .set({ status: "superseded", supersededAt: now })
        .where(eq(documentVersions.id, doc.activeVersionId));
      await tx.delete(chunks).where(eq(chunks.versionId, doc.activeVersionId));
    }
    await tx
      .update(documentVersions)
      .set({ status: "ready", stage: "summarising", progress: 97, chunkCount, activatedAt: now })
      .where(eq(documentVersions.id, versionId));
    return "activated";
  });
}

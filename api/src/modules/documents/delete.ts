import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { documents, documentVersions, messageCitations, messages } from "../../db/schema.ts";
import type { Deps } from "../../deps.ts";

export const REDACTED_TEXT = "This answer was removed because a document it relied on was deleted.";

/**
 * Deletes a document and everything derived from it, in one transaction: versions, chunks and
 * their embeddings, any upload still held, summary and suggested questions (cascades), and every
 * chat answer that cited it: those answers are replaced with a note and lose all their citations,
 * because their text was built from the deleted content. Pending ingestion jobs are cancelled.
 * Returns false when the document doesn't exist for this user.
 */
export async function deleteDocument(
  deps: Deps,
  userId: string,
  documentId: string,
): Promise<boolean> {
  const jobIds = await deps.db.transaction(async (tx) => {
    const [doc] = await tx
      .select({ id: documents.id })
      .from(documents)
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
      .for("update");
    if (!doc) return null;

    const jobs = await tx
      .select({ jobId: documentVersions.jobId })
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.documentId, documentId),
          eq(documentVersions.userId, userId),
          inArray(documentVersions.status, ["queued", "processing"]),
          isNotNull(documentVersions.jobId),
        ),
      );

    const citing = await tx
      .selectDistinct({ messageId: messageCitations.messageId })
      .from(messageCitations)
      .where(and(eq(messageCitations.documentId, documentId), eq(messageCitations.userId, userId)));
    const messageIds = citing.map((c) => c.messageId);
    if (messageIds.length) {
      await tx
        .update(messages)
        .set({ content: REDACTED_TEXT, status: "redacted" })
        .where(and(inArray(messages.id, messageIds), eq(messages.userId, userId)));
      await tx
        .delete(messageCitations)
        .where(
          and(inArray(messageCitations.messageId, messageIds), eq(messageCitations.userId, userId)),
        );
    }

    await tx
      .delete(documents)
      .where(and(eq(documents.id, documentId), eq(documents.userId, userId)));
    deps.log.info({ userId, documentId, redactedMessages: messageIds.length }, "document deleted");
    return jobs.map((j) => j.jobId).filter((id): id is string => !!id);
  });
  if (jobIds === null) return false;
  await deps.queue.cancel(jobIds);
  return true;
}

/** Job ids of a user's unfinished ingestions, to cancel when the account is deleted. */
export async function pendingJobIds(deps: Deps, userId: string) {
  const rows = await deps.db
    .select({ jobId: documentVersions.jobId })
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.userId, userId),
        inArray(documentVersions.status, ["queued", "processing"]),
      ),
    );
  return rows.map((r) => r.jobId).filter((id): id is string => !!id);
}

import { and, eq, inArray, sql } from "drizzle-orm";
import type { DocumentWarning } from "@docchat/shared";
import { chunks, documents, documentVersions, versionSources } from "../../db/schema.ts";
import type { Deps } from "../../deps.ts";
import { activateVersion } from "../documents/versioning.ts";
import { IngestError, type ParsedDocument } from "./blocks.ts";
import { chunkBlocks, type ChunkDraft } from "./chunker.ts";
import { findInstructionLikeText } from "./injection.ts";
import { looksNonEnglish } from "./language.ts";
import { parseDocx } from "./parsers/docx.ts";
import { parsePdf } from "./parsers/pdf.ts";
import { parseMarkdown, parsePlainText } from "./parsers/text.ts";
import { decodeText } from "./sniff.ts";
import { summarise } from "./summarise.ts";

const EMBED_BATCH = 16;

type Progress = Partial<
  Pick<typeof documentVersions.$inferInsert, "status" | "stage" | "progress" | "error">
>;

/** The text that gets embedded: the chunk plus where it sits, so "Refunds" sections match refund questions. */
export function embeddingText(title: string, chunk: Pick<ChunkDraft, "headingPath" | "content">) {
  return [title, chunk.headingPath, chunk.content].filter(Boolean).join("\n");
}

function pagesWarning(pages: number[]): DocumentWarning {
  const list =
    pages.length > 12
      ? `${pages.slice(0, 12).join(", ")} and ${String(pages.length - 12)} more`
      : pages.join(", ");
  return {
    code: "pages_without_text",
    message: `${pages.length === 1 ? "Page" : "Pages"} ${list} had no selectable text (probably scanned images). Text recognition (OCR) isn't supported, so ${pages.length === 1 ? "it" : "they"} can't be searched.`,
    pages,
  };
}

/**
 * parse → chunk → embed + index → activate → summarise. Runs from the job queue; the version row
 * holds status, stage and progress for the UI. The uploaded file is deleted when this finishes,
 * whether it succeeds or fails.
 */
export async function ingestVersion(deps: Deps, versionId: string, attempt: { isLast: boolean }) {
  const { db, log, providers } = deps;
  const [row] = await db
    .select({ version: documentVersions, title: documents.title, bytes: versionSources.bytes })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .leftJoin(versionSources, eq(versionSources.versionId, documentVersions.id))
    .where(eq(documentVersions.id, versionId));
  if (!row) return; // deleted before the job ran
  const { version, title } = row;
  const userId = version.userId;
  if (version.status !== "queued" && version.status !== "processing") return;

  const scope = and(eq(documentVersions.id, versionId), eq(documentVersions.userId, userId));
  const update = (p: Progress) => db.update(documentVersions).set(p).where(scope);
  const dropSource = () => db.delete(versionSources).where(eq(versionSources.versionId, versionId));
  const started = Date.now();

  try {
    if (!row.bytes)
      throw new IngestError("The uploaded file is no longer available. Please upload it again.");
    await update({ status: "processing", stage: "parsing", progress: 2, error: null });

    let parsed: ParsedDocument;
    switch (version.fileKind) {
      case "pdf":
        parsed = await parsePdf(row.bytes, {
          maxPages: deps.env.MAX_PAGES_PER_DOCUMENT,
          onProgress: (f) => update({ progress: 2 + Math.round(f * 28) }).then(() => undefined),
        });
        break;
      case "docx":
        parsed = await parseDocx(row.bytes);
        break;
      case "md":
        parsed = parseMarkdown(decodeText(row.bytes));
        break;
      case "txt":
        parsed = parsePlainText(decodeText(row.bytes));
        break;
    }

    await update({ stage: "chunking", progress: 32 });
    const drafts = chunkBlocks(parsed.blocks);
    if (drafts.length === 0) {
      throw new IngestError(
        parsed.pageCount
          ? "No text could be extracted from this PDF. It looks scanned, and text recognition (OCR) isn't supported."
          : "This file has no text to search.",
      );
    }

    const warnings: DocumentWarning[] = [];
    if (parsed.pagesWithoutText.length) warnings.push(pagesWarning(parsed.pagesWithoutText));
    const suspicious = findInstructionLikeText(drafts.map((d) => d.content));
    if (suspicious > 0) {
      warnings.push({
        code: "possible_instructions",
        message:
          "This document contains text that looks like instructions to an AI. It is treated as plain content and never followed, but check answers that rely on it.",
      });
    }
    if (looksNonEnglish(drafts.map((d) => d.content))) {
      warnings.push({
        code: "not_english",
        message:
          "Most of this document doesn't look like English. Search is tuned for English, so answers may miss passages.",
      });
    }
    await db
      .update(documentVersions)
      .set({ pageCount: parsed.pageCount, warnings, injectionSuspect: suspicious > 0 })
      .where(scope);

    // Embed and store. A retried job starts clean.
    await update({ stage: "embedding", progress: 35 });
    await db.delete(chunks).where(eq(chunks.versionId, versionId));
    for (let i = 0; i < drafts.length; i += EMBED_BATCH) {
      const batch = drafts.slice(i, i + EMBED_BATCH);
      const vectors = await providers.embedder.embedPassages(
        batch.map((c) => embeddingText(title, c)),
      );
      await db.insert(chunks).values(
        batch.map((c, j) => ({
          versionId,
          documentId: version.documentId,
          userId,
          ordinal: c.ordinal,
          pageStart: c.pageStart,
          pageEnd: c.pageEnd,
          headingPath: c.headingPath,
          kind: c.kind,
          content: c.content,
          embedding: vectors[j] ?? [],
        })),
      );
      await update({ progress: 35 + Math.round(((i + batch.length) / drafts.length) * 55) });
    }

    await update({ stage: "activating", progress: 92 });
    const result = await activateVersion(db, userId, version.documentId, versionId, drafts.length);
    await dropSource();
    log.info(
      {
        versionId,
        chunks: drafts.length,
        pages: parsed.pageCount,
        result,
        ms: Date.now() - started,
      },
      "ingested",
    );
    if (result !== "activated") return;

    // Best effort: the document is already searchable; a missing summary is only a warning.
    try {
      const s = await summarise(providers.llm, title, drafts);
      await update({ stage: "done", progress: 100 });
      await db
        .update(documentVersions)
        .set({ summary: s.summary, suggestedQuestions: s.questions })
        .where(scope);
    } catch (err) {
      log.warn({ versionId, err }, "summary failed");
      await db
        .update(documentVersions)
        .set({
          stage: "done",
          progress: 100,
          warnings: sql`${documentVersions.warnings} || ${JSON.stringify([
            {
              code: "summary_unavailable",
              message: "A summary couldn't be written for this document.",
            },
          ])}::jsonb`,
        })
        .where(scope);
    }
  } catch (err) {
    const expected = err instanceof IngestError;
    if (!expected && !attempt.isLast) {
      log.warn({ versionId, err }, "ingestion attempt failed; will retry");
      throw err;
    }
    if (!expected) log.error({ versionId, err }, "ingestion failed");
    else log.info({ versionId, reason: err.message }, "ingestion rejected");
    await db.delete(chunks).where(eq(chunks.versionId, versionId));
    await update({
      status: "failed",
      stage: "done",
      progress: 100,
      error: expected
        ? err.message
        : "Processing failed unexpectedly. Please try uploading the file again.",
    });
    await dropSource();
  }
}

/** Versions that were mid-flight when the process stopped and whose job is gone get re-queued on boot. */
export async function requeueStranded(deps: Deps) {
  const stranded = await deps.db
    .select({ id: documentVersions.id })
    .from(documentVersions)
    .innerJoin(versionSources, eq(versionSources.versionId, documentVersions.id))
    .where(
      and(
        inArray(documentVersions.status, ["queued", "processing"]),
        sql`${documentVersions.createdAt} < now() - interval '35 minutes'`,
      ),
    );
  for (const v of stranded) {
    const jobId = await deps.queue.enqueue(v.id);
    await deps.db.update(documentVersions).set({ jobId }).where(eq(documentVersions.id, v.id));
  }
  return stranded.length;
}

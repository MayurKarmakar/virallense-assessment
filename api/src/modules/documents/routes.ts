import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { Router, type Request } from "express";
import multer from "multer";
import { z } from "zod";
import {
  type DocumentListResponse,
  type DocumentResponse,
  RenameDocumentBody,
} from "@docchat/shared";
import { documents, documentVersions, versionSources } from "../../db/schema.ts";
import type { Deps } from "../../deps.ts";
import { AppError, notFound } from "../../lib/errors.ts";
import { parse } from "../../lib/validate.ts";
import { currentUserId, requireAuth } from "../auth/require-auth.ts";
import { countDocuments } from "../auth/users.repo.ts";
import { sniffFileKind } from "../ingestion/sniff.ts";
import { deleteDocument } from "./delete.ts";
import {
  findBySha,
  getDocument,
  getDocumentDetail,
  listDocuments,
  nextVersionNumber,
} from "./repo.ts";

const IdParam = z.object({ id: z.uuid() });

export function documentId(req: Request) {
  const parsed = IdParam.safeParse(req.params);
  if (!parsed.success) throw notFound("Document");
  return parsed.data.id;
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

function cleanFilename(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "document";
  return base.replace(CONTROL_CHARS, "").trim().slice(0, 200) || "document";
}

const titleFrom = (filename: string) =>
  filename.replace(/\.(pdf|docx|md|markdown|txt)$/i, "").trim() || filename;

export function documentsRouter(deps: Deps) {
  const { db, env, queue, log } = deps;
  const router = Router();
  router.use("/documents", requireAuth(deps));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: Math.floor(env.MAX_UPLOAD_MB * 1024 * 1024), files: 1, fields: 4 },
    defParamCharset: "utf8",
  }).single("file");

  async function readUpload(req: Request) {
    const file = req.file;
    if (!file) throw new AppError("bad_request", "Choose a file to upload.");
    const filename = cleanFilename(file.originalname);
    const fileKind = await sniffFileKind(file.buffer, filename);
    const sha256 = createHash("sha256").update(file.buffer).digest("hex");
    return { filename, fileKind, sha256, bytes: file.buffer };
  }

  async function enqueue(versionId: string) {
    const jobId = await queue.enqueue(versionId);
    await db.update(documentVersions).set({ jobId }).where(eq(documentVersions.id, versionId));
  }

  router.get("/documents", async (_req, res) => {
    const body: DocumentListResponse = { documents: await listDocuments(db, currentUserId(res)) };
    res.json(body);
  });

  router.get("/documents/:id", async (req, res) => {
    const detail = await getDocumentDetail(db, currentUserId(res), documentId(req));
    if (!detail) throw notFound("Document");
    const body: DocumentResponse = { document: detail };
    res.json(body);
  });

  /** Upload a new document. Returns at once; ingestion runs in the background. */
  router.post("/documents", upload, async (req, res) => {
    const userId = currentUserId(res);
    const file = await readUpload(req);
    if ((await countDocuments(db, userId)) >= env.MAX_DOCUMENTS_PER_USER) {
      throw new AppError(
        "quota_exceeded",
        `You can keep up to ${String(env.MAX_DOCUMENTS_PER_USER)} documents. Delete one to add another.`,
      );
    }
    const dup = await findBySha(db, userId, file.sha256);
    if (dup) {
      throw new AppError("conflict", `This file is already uploaded as "${dup.title}".`, {
        documentId: dup.documentId,
      });
    }
    const { docId, versionId } = await db.transaction(async (tx) => {
      const [doc] = await tx
        .insert(documents)
        .values({ userId, title: titleFrom(file.filename) })
        .returning();
      if (!doc) throw new Error("insert failed");
      const [version] = await tx
        .insert(documentVersions)
        .values({
          documentId: doc.id,
          userId,
          versionNumber: 1,
          filename: file.filename,
          fileKind: file.fileKind,
          byteSize: file.bytes.length,
          sha256: file.sha256,
        })
        .returning();
      if (!version) throw new Error("insert failed");
      await tx.insert(versionSources).values({ versionId: version.id, userId, bytes: file.bytes });
      return { docId: doc.id, versionId: version.id };
    });
    await enqueue(versionId);
    log.info(
      { userId, documentId: docId, versionId, kind: file.fileKind, bytes: file.bytes.length },
      "document uploaded",
    );
    const detail = await getDocumentDetail(db, userId, docId);
    res.status(202).json({ document: detail });
  });

  /** Upload a newer version. The current version keeps answering until this one is ready. */
  router.post("/documents/:id/versions", upload, async (req, res) => {
    const userId = currentUserId(res);
    const id = documentId(req);
    const doc = await getDocument(db, userId, id);
    if (!doc) throw notFound("Document");
    const file = await readUpload(req);
    const dup = await findBySha(db, userId, file.sha256);
    if (dup) {
      throw new AppError(
        "conflict",
        dup.documentId === id
          ? "This file is identical to the current version."
          : `This file is already uploaded as "${dup.title}".`,
        { documentId: dup.documentId },
      );
    }
    const versionId = await db.transaction(async (tx) => {
      const [version] = await tx
        .insert(documentVersions)
        .values({
          documentId: id,
          userId,
          versionNumber: await nextVersionNumber(tx, userId, id),
          filename: file.filename,
          fileKind: file.fileKind,
          byteSize: file.bytes.length,
          sha256: file.sha256,
        })
        .returning();
      if (!version) throw new Error("insert failed");
      await tx.insert(versionSources).values({ versionId: version.id, userId, bytes: file.bytes });
      return version.id;
    });
    await enqueue(versionId);
    log.info({ userId, documentId: id, versionId, kind: file.fileKind }, "new version uploaded");
    res.status(202).json({ document: await getDocumentDetail(db, userId, id) });
  });

  router.patch("/documents/:id", async (req, res) => {
    const userId = currentUserId(res);
    const id = documentId(req);
    const { title } = parse(RenameDocumentBody, req.body);
    const updated = await db
      .update(documents)
      .set({ title, updatedAt: new Date() })
      .where(and(eq(documents.id, id), eq(documents.userId, userId)))
      .returning({ id: documents.id });
    if (updated.length === 0) throw notFound("Document");
    res.json({ document: await getDocumentDetail(db, userId, id) });
  });

  /** Deletes the document, all its versions and everything derived from them. See delete.ts. */
  router.delete("/documents/:id", async (req, res) => {
    if (!(await deleteDocument(deps, currentUserId(res), documentId(req))))
      throw notFound("Document");
    res.status(204).end();
  });

  return router;
}

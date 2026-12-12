"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { DocumentResponse } from "@docchat/shared";
import { ApiError, api, errorMessage } from "@/lib/api";
import { checkFile } from "@/lib/documents";
import { keys, refreshAfterDocumentChange } from "@/lib/queries";

export type UploadItem = {
  key: string;
  name: string;
  state: "uploading" | "error";
  message?: string;
  /** Set when the server says this exact file already exists. */
  existingDocumentId?: string;
};

/**
 * One request per file, all in parallel. A file shows here only while it is being sent or if it
 * was refused; once accepted it becomes a row in the document list, which shows the processing.
 */
export function useUploads(limits: { maxUploadBytes: number } | undefined) {
  const qc = useQueryClient();
  const [items, setItems] = useState<UploadItem[]>([]);
  const counter = useRef(0);

  const patch = useCallback((key: string, next: Partial<UploadItem> | null) => {
    setItems((all) =>
      next === null
        ? all.filter((i) => i.key !== key)
        : all.map((i) => (i.key === key ? { ...i, ...next } : i)),
    );
  }, []);

  const upload = useCallback(
    (files: File[], opts?: { documentId?: string; onAccepted?: (documentId: string) => void }) => {
      for (const file of files) {
        const key = `${String(++counter.current)}-${file.name}`;
        const problem = limits ? checkFile(file, limits) : null;
        if (problem) {
          setItems((all) => [...all, { key, name: file.name, state: "error", message: problem }]);
          continue;
        }
        setItems((all) => [...all, { key, name: file.name, state: "uploading" }]);

        const body = new FormData();
        body.append("file", file);
        const path = opts?.documentId ? `/documents/${opts.documentId}/versions` : "/documents";
        api(path, DocumentResponse, { body })
          .then(({ document }) => {
            patch(key, null);
            refreshAfterDocumentChange(qc);
            void qc.invalidateQueries({ queryKey: keys.document(document.id) });
            opts?.onAccepted?.(document.id);
          })
          .catch((err: unknown) => {
            const existing =
              err instanceof ApiError && err.status === 409
                ? readDocumentId(err.details)
                : undefined;
            patch(key, {
              state: "error",
              message: errorMessage(err),
              ...(existing ? { existingDocumentId: existing } : {}),
            });
          });
      }
    },
    [limits, patch, qc],
  );

  const dismiss = useCallback(
    (key: string) => {
      patch(key, null);
    },
    [patch],
  );

  return { items, upload, dismiss };
}

function readDocumentId(details: unknown): string | undefined {
  if (typeof details === "object" && details !== null && "documentId" in details) {
    return typeof details.documentId === "string" ? details.documentId : undefined;
  }
  return undefined;
}

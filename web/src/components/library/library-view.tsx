"use client";

import { FileText } from "lucide-react";
import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { useDocuments, useMe } from "@/lib/queries";
import { DetailSheet } from "./detail-sheet";
import { DocumentRow } from "./document-row";
import { Dropzone } from "./dropzone";
import { useUploads } from "./use-uploads";

export function LibraryView() {
  const me = useMe();
  const docs = useDocuments();
  const { items, upload, dismiss } = useUploads(me.data?.limits);
  const [openId, setOpenId] = useState<string | null>(null);

  const count = docs.data?.length ?? 0;
  const atLimit =
    me.data !== undefined &&
    count + items.filter((i) => i.state === "uploading").length >= me.data.limits.maxDocuments;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold">Documents</h1>
            <p className="text-sm text-muted-foreground">
              Only you can see these. Questions are answered from them and nothing else.
            </p>
          </div>
          {me.data ? (
            <p className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
              {me.data.usage.documents} / {me.data.limits.maxDocuments}
            </p>
          ) : null}
        </div>

        <Dropzone
          items={items}
          onFiles={(files) => {
            upload(files);
          }}
          onDismiss={dismiss}
          onViewExisting={setOpenId}
          maxBytes={me.data?.limits.maxUploadBytes}
          disabledReason={
            atLimit ? "You've reached the document limit. Delete one to upload another." : undefined
          }
        />

        {docs.isPending ? (
          <div className="space-y-3" aria-busy>
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ) : docs.isError ? (
          <ErrorState message={errorMessage(docs.error)} onRetry={() => void docs.refetch()} />
        ) : docs.data.length === 0 ? (
          <EmptyState icon={FileText} title="No documents yet">
            Upload a PDF, Word file, text or Markdown file. Once it&apos;s processed you can ask
            questions about it.
          </EmptyState>
        ) : (
          <ul className="space-y-3" aria-label="Your documents">
            {docs.data.map((doc) => (
              <DocumentRow
                key={doc.id}
                doc={doc}
                onOpen={() => {
                  setOpenId(doc.id);
                }}
              />
            ))}
          </ul>
        )}
      </div>

      <Dialog
        open={openId !== null}
        onOpenChange={(open) => {
          if (!open) setOpenId(null);
        }}
      >
        {openId ? (
          <DetailSheet
            id={openId}
            onClose={() => {
              setOpenId(null);
            }}
            upload={upload}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

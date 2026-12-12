"use client";

import { MessageSquare, Pencil, Trash2, Upload } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type SubmitEvent } from "react";
import type { DocumentDetail, DocumentVersion } from "@docchat/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { SidePanel } from "@/components/shared/side-panel";
import { ErrorState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toaster";
import { errorMessage } from "@/lib/api";
import { ACCEPT_ATTR } from "@/lib/constants";
import { isInProgress } from "@/lib/documents";
import { formatBytes, formatRelative, plural } from "@/lib/format";
import { useDeleteDocument, useDocument, useRenameDocument } from "@/lib/queries";
import { ReadyBadge, VersionProgress, WarningBadges } from "./status";
import type { useUploads } from "./use-uploads";

type Uploader = ReturnType<typeof useUploads>["upload"];

export function DetailSheet({
  id,
  onClose,
  upload,
}: {
  id: string;
  onClose: () => void;
  upload: Uploader;
}) {
  const query = useDocument(id);
  const doc = query.data;

  return (
    <SidePanel
      title={doc?.title ?? "Document"}
      description={doc ? undefined : "Loading…"}
      className="max-w-lg"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {query.isPending ? (
          <div className="space-y-3" aria-busy>
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-24" />
            <Skeleton className="h-16" />
          </div>
        ) : query.isError ? (
          <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
        ) : doc ? (
          <DetailBody doc={doc} onDeleted={onClose} upload={upload} />
        ) : null}
      </div>
    </SidePanel>
  );
}

function DetailBody({
  doc,
  onDeleted,
  upload,
}: {
  doc: DocumentDetail;
  onDeleted: () => void;
  upload: Uploader;
}) {
  const remove = useDeleteDocument();
  const [confirming, setConfirming] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const active = doc.activeVersion;
  const pending = doc.pendingVersion;
  const busy = isInProgress(pending);

  return (
    <div className="space-y-6">
      <TitleEditor doc={doc} />

      {pending && pending.status !== "failed" ? (
        <section className="space-y-1.5 rounded-lg bg-muted/60 p-3">
          {active ? (
            <p className="text-[13px] font-medium">
              v{pending.versionNumber} is processing. v{active.versionNumber} keeps answering until
              it&apos;s ready.
            </p>
          ) : null}
          <VersionProgress version={pending} />
        </section>
      ) : null}
      {pending?.status === "failed" ? (
        <section className="rounded-lg bg-destructive-soft p-3">
          <p className="text-[13px] font-medium text-destructive">
            v{pending.versionNumber} couldn&apos;t be processed
            {active ? `, so v${String(active.versionNumber)} is still answering` : ""}.
          </p>
          <VersionProgress version={pending} />
        </section>
      ) : null}

      {active ? (
        <>
          <section className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <ReadyBadge />
              <Badge>v{active.versionNumber}</Badge>
              <Badge className="uppercase">{active.fileKind}</Badge>
              {active.pageCount !== null ? <Badge>{plural(active.pageCount, "page")}</Badge> : null}
              {active.chunkCount !== null ? (
                <Badge>{plural(active.chunkCount, "passage")}</Badge>
              ) : null}
            </div>
            <h3 className="pt-1 text-sm font-medium">Summary</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {active.summary ?? "No summary was written for this document."}
            </p>
          </section>

          {active.warnings.length > 0 ? (
            <section className="space-y-2">
              <h3 className="text-sm font-medium">Heads up</h3>
              <ul className="space-y-2">
                {active.warnings.map((w) => (
                  <li
                    key={w.code}
                    className="rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning"
                  >
                    <WarningBadges warnings={[w]} />
                    <p className="mt-1">{w.message}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {active.suggestedQuestions.length > 0 ? (
            <section className="space-y-2">
              <h3 className="text-sm font-medium">Questions to try</h3>
              <ul className="space-y-1.5">
                {active.suggestedQuestions.map((q) => (
                  <li key={q}>
                    <Link
                      href={`/chat?${new URLSearchParams({ doc: doc.id, q }).toString()}`}
                      className="flex items-start gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-accent"
                    >
                      <MessageSquare
                        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                      {q}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">Versions</h3>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            title={busy ? "Wait for the current version to finish processing." : undefined}
            onClick={() => fileInput.current?.click()}
          >
            <Upload /> Upload new version
          </Button>
          <input
            ref={fileInput}
            type="file"
            hidden
            accept={ACCEPT_ATTR}
            aria-label="Choose a file for the new version"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              upload(files, {
                documentId: doc.id,
                onAccepted: () => {
                  toast.success(
                    "New version uploaded. The current one keeps answering until it's ready.",
                  );
                },
              });
            }}
          />
        </div>
        <p className="text-[13px] text-muted-foreground">
          A new file replaces the current version once it&apos;s processed. Old answers keep their
          citations, marked as coming from an earlier version.
        </p>
        <ul className="space-y-2">
          {doc.versions.map((v) => (
            <VersionItem key={v.id} version={v} isActive={v.id === active?.id} />
          ))}
        </ul>
      </section>

      <section className="border-t pt-4">
        <Button
          variant="destructive"
          onClick={() => {
            setConfirming(true);
          }}
        >
          <Trash2 /> Delete document
        </Button>
      </section>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Delete “${doc.title}”?`}
        confirmLabel="Delete everything"
        pending={remove.isPending}
        onConfirm={() => {
          remove.mutate(doc.id, {
            onSuccess: () => {
              setConfirming(false);
              onDeleted();
              toast.success("Document deleted.");
            },
            onError: (err) => {
              setConfirming(false);
              toast.error(errorMessage(err));
            },
          });
        }}
      >
        <p>This permanently removes:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            all {plural(doc.versions.length, "version")} of the file and every indexed passage
          </li>
          <li>its summary and suggested questions</li>
          <li>
            every chat answer that cited it. Those answers are replaced with a note that the source
            was deleted.
          </li>
        </ul>
        <p>Your other documents and chats are not affected. This can&apos;t be undone.</p>
      </ConfirmDialog>
    </div>
  );
}

function VersionItem({ version: v, isActive }: { version: DocumentVersion; isActive: boolean }) {
  return (
    <li className="space-y-1.5 rounded-lg border bg-card px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-sm font-medium">v{v.versionNumber}</span>
        {isActive ? <Badge variant="success">Answering</Badge> : null}
        {v.status === "superseded" ? <Badge>Replaced</Badge> : null}
        {v.status === "failed" ? <Badge variant="danger">Failed</Badge> : null}
        {v.status === "queued" || v.status === "processing" ? (
          <Badge variant="accent">Processing</Badge>
        ) : null}
        <span className="ml-auto text-xs text-muted-foreground">{formatRelative(v.createdAt)}</span>
      </div>
      <p className="truncate text-[13px] text-muted-foreground" title={v.filename}>
        {v.filename} · {formatBytes(v.byteSize)}
        {v.pageCount !== null ? ` · ${plural(v.pageCount, "page")}` : ""}
      </p>
      {v.status !== "ready" && v.status !== "superseded" ? <VersionProgress version={v} /> : null}
    </li>
  );
}

function TitleEditor({ doc }: { doc: DocumentDetail }) {
  const rename = useRenameDocument();
  const [editing, setEditing] = useState(false);

  function onSubmit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = new FormData(e.currentTarget).get("title");
    const title = typeof raw === "string" ? raw.trim() : "";
    if (!title || title === doc.title) {
      setEditing(false);
      return;
    }
    rename.mutate(
      { id: doc.id, title },
      {
        onSuccess: () => {
          setEditing(false);
        },
        onError: (err) => {
          toast.error(errorMessage(err));
        },
      },
    );
  }

  if (!editing) {
    return (
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-lg leading-snug font-semibold break-words">{doc.title}</p>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Rename document"
          onClick={() => {
            setEditing(true);
          }}
        >
          <Pencil />
        </Button>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className="flex gap-2">
      <Input
        name="title"
        defaultValue={doc.title}
        maxLength={200}
        aria-label="Document title"
        autoFocus
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            setEditing(false);
          }
        }}
      />
      <Button type="submit" disabled={rename.isPending}>
        Save
      </Button>
    </form>
  );
}

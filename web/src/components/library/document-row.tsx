import { FileText, ChevronRight } from "lucide-react";
import type { DocumentSummary } from "@docchat/shared";
import { Badge } from "@/components/ui/badge";
import { formatBytes, formatRelative, plural } from "@/lib/format";
import { ReadyBadge, VersionProgress, WarningBadges } from "./status";

export function DocumentRow({ doc, onOpen }: { doc: DocumentSummary; onOpen: () => void }) {
  const shown = doc.activeVersion ?? doc.pendingVersion;
  const pending = doc.pendingVersion;
  const updating = doc.activeVersion !== null && pending !== null && pending.status !== "failed";

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:border-primary/40"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          <FileText className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 space-y-1.5">
          <span className="block truncate font-medium">{doc.title}</span>
          {shown ? (
            <span className="block text-[13px] text-muted-foreground">
              <span className="uppercase">{shown.fileKind}</span>
              {shown.pageCount !== null ? ` · ${plural(shown.pageCount, "page")}` : ""}
              {` · ${formatBytes(shown.byteSize)}`}
              {doc.activeVersion ? ` · v${String(doc.activeVersion.versionNumber)}` : ""}
              {` · ${formatRelative(doc.updatedAt)}`}
            </span>
          ) : null}
          <span className="flex flex-wrap items-center gap-1.5">
            {doc.activeVersion ? <ReadyBadge /> : null}
            {doc.activeVersion && pending?.status === "failed" ? (
              <Badge variant="danger">
                v{pending.versionNumber} failed, v{doc.activeVersion.versionNumber} still answers
              </Badge>
            ) : null}
            {!doc.activeVersion && pending?.status === "failed" ? (
              <Badge variant="danger">Failed</Badge>
            ) : null}
            {doc.activeVersion ? <WarningBadges warnings={doc.activeVersion.warnings} /> : null}
          </span>
          {pending && pending.status !== "failed" ? (
            <span className="block">
              {updating && doc.activeVersion ? (
                <span className="mb-1 block text-[13px] text-muted-foreground">
                  v{pending.versionNumber} processing, v{doc.activeVersion.versionNumber} answering
                </span>
              ) : null}
              <VersionProgress version={pending} />
            </span>
          ) : null}
          {!doc.activeVersion && pending?.status === "failed" ? (
            <VersionProgress version={pending} />
          ) : null}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    </li>
  );
}

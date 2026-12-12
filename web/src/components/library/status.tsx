import { AlertTriangle, CheckCircle2, CircleAlert, Clock } from "lucide-react";
import type { DocumentVersion, DocumentWarning } from "@docchat/shared";
import { Badge } from "@/components/ui/badge";
import { STAGE_LABEL, WARNING_LABEL } from "@/lib/documents";

export function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
    >
      <div
        className="h-full rounded-full bg-primary transition-[width] duration-500"
        style={{ width: `${String(Math.max(4, value))}%` }}
      />
    </div>
  );
}

/** What is happening to one version: its progress while processing, or its end state. */
export function VersionProgress({ version }: { version: DocumentVersion }) {
  if (version.status === "queued" || version.status === "processing") {
    return (
      <div className="space-y-1" aria-live="polite">
        <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <Clock className="size-3.5" aria-hidden />
          {STAGE_LABEL[version.stage]}… {version.progress}%
        </p>
        <ProgressBar value={version.progress} label={`Processing ${version.filename}`} />
      </div>
    );
  }
  if (version.status === "failed") {
    return (
      <p role="alert" className="flex items-start gap-1.5 text-[13px] text-destructive">
        <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {version.error ?? "Processing failed."}
      </p>
    );
  }
  return null;
}

export function ReadyBadge() {
  return (
    <Badge variant="success">
      <CheckCircle2 aria-hidden /> Ready
    </Badge>
  );
}

export function WarningBadges({ warnings }: { warnings: DocumentWarning[] }) {
  return warnings.map((w) => (
    <Badge key={w.code} variant="warning" title={w.message}>
      <AlertTriangle aria-hidden />
      {WARNING_LABEL[w.code]}
      {w.pages && w.pages.length > 0
        ? ` (p. ${w.pages.slice(0, 3).join(", ")}${w.pages.length > 3 ? "…" : ""})`
        : ""}
    </Badge>
  ));
}

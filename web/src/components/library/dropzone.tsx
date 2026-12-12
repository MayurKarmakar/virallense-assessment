"use client";

import { AlertCircle, UploadCloud, X } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ACCEPT_ATTR } from "@/lib/constants";
import { cn } from "@/lib/cn";
import { formatBytes } from "@/lib/format";
import type { UploadItem } from "./use-uploads";

export function Dropzone({
  items,
  onFiles,
  onDismiss,
  onViewExisting,
  maxBytes,
  disabledReason,
}: {
  items: UploadItem[];
  onFiles: (files: File[]) => void;
  onDismiss: (key: string) => void;
  onViewExisting: (documentId: string) => void;
  maxBytes: number | undefined;
  disabledReason?: string | undefined;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const disabled = Boolean(disabledReason);

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    onFiles([...e.dataTransfer.files]);
  }

  return (
    <section aria-label="Upload documents">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => {
          setDragging(false);
        }}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors",
          dragging ? "border-primary bg-accent" : "bg-card",
          disabled && "opacity-60",
        )}
      >
        <UploadCloud className="size-7 text-muted-foreground" aria-hidden />
        <p className="text-sm">
          <span className="font-medium">Drop files here</span>
          <span className="text-muted-foreground"> or</span>
        </p>
        <Button variant="secondary" disabled={disabled} onClick={() => input.current?.click()}>
          Choose files
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={ACCEPT_ATTR}
          aria-label="Choose files to upload"
          onChange={(e) => {
            onFiles([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <p className="text-xs text-muted-foreground">
          {disabledReason ??
            `PDF, DOCX, TXT or Markdown, up to ${maxBytes ? formatBytes(maxBytes) : "25 MB"} each. Scanned pages aren't read. The opening of each document is sent to DeepSeek for its summary.`}
        </p>
      </div>

      {items.length > 0 ? (
        <ul className="mt-3 space-y-2" aria-live="polite">
          {items.map((item) => (
            <li
              key={item.key}
              className={cn(
                "flex items-start gap-2.5 rounded-lg border px-3 py-2 text-sm",
                item.state === "error" ? "border-transparent bg-destructive-soft" : "bg-card",
              )}
            >
              {item.state === "uploading" ? (
                <Spinner className="mt-0.5 text-primary" aria-label={`Uploading ${item.name}`} />
              ) : (
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{item.name}</p>
                <p
                  className={cn(
                    "text-[13px]",
                    item.state === "error" ? "text-destructive" : "text-muted-foreground",
                  )}
                >
                  {item.state === "uploading" ? "Uploading…" : item.message}
                </p>
                {item.existingDocumentId ? (
                  <button
                    type="button"
                    className="text-[13px] font-medium text-primary underline"
                    onClick={() => {
                      if (item.existingDocumentId) onViewExisting(item.existingDocumentId);
                    }}
                  >
                    View the existing document
                  </button>
                ) : null}
              </div>
              {item.state === "error" ? (
                <button
                  type="button"
                  aria-label={`Dismiss ${item.name}`}
                  onClick={() => {
                    onDismiss(item.key);
                  }}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

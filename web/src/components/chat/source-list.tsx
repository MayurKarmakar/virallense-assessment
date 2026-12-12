import type { Citation, DocumentSummary } from "@docchat/shared";
import { pageLabel, stateNote } from "@/lib/citations";
import { cn } from "@/lib/cn";

/** One button per source: marker, document, version and page, and a short quote. */
export function SourceList({
  citations,
  documents,
  onOpen,
  showMarker = true,
}: {
  citations: readonly Citation[];
  documents: readonly DocumentSummary[];
  onOpen: (c: Citation) => void;
  showMarker?: boolean;
}) {
  return (
    <ul className="w-full space-y-2 text-foreground">
      {citations.map((c) => {
        const page = pageLabel(c);
        const note = stateNote(c, documents);
        return (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => {
                onOpen(c);
              }}
              className="flex w-full items-start gap-2.5 rounded-lg border bg-background/60 px-3 py-2.5 text-left hover:bg-muted"
            >
              {showMarker ? (
                <span className="mt-px grid h-5 min-w-5 shrink-0 place-items-center rounded-md bg-accent px-1 text-xs font-semibold text-accent-foreground tabular-nums">
                  {c.marker}
                </span>
              ) : null}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">
                  {c.documentTitle}
                  <span className="font-normal text-muted-foreground">
                    {c.versionNumber !== null ? ` · v${String(c.versionNumber)}` : ""}
                    {page ? ` · ${page}` : ""}
                  </span>
                </span>
                {note ? (
                  <span
                    className={cn(
                      "block text-xs",
                      c.state === "deleted" ? "text-muted-foreground" : "text-warning",
                    )}
                  >
                    {note}
                  </span>
                ) : (
                  <span className="line-clamp-2 text-xs text-muted-foreground">“{c.quote}”</span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

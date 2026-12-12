import type { Citation } from "@docchat/shared";
import {
  InlineCitation,
  InlineCitationCard,
  InlineCitationCardBody,
  InlineCitationCardTrigger,
} from "@/components/ai-elements/inline-citation";
import { pageLabel } from "@/lib/citations";
import { cn } from "@/lib/cn";

/**
 * The small [n] button inside an answer. Hovering or focusing it previews the quote; clicking it
 * opens the source panel.
 */
export function CitationChip({
  citation,
  onOpen,
}: {
  citation: Citation;
  onOpen: (c: Citation) => void;
}) {
  const page = pageLabel(citation);
  const stateLabel =
    citation.state === "deleted"
      ? "document deleted"
      : citation.state === "superseded"
        ? "earlier version"
        : null;
  const label = `Source ${String(citation.marker)}: ${citation.documentTitle}${page ? `, ${page}` : ""}${
    stateLabel ? ` (${stateLabel})` : ""
  }`;
  return (
    <InlineCitation>
      <InlineCitationCard>
        <InlineCitationCardTrigger
          aria-label={label}
          onClick={() => {
            onOpen(citation);
          }}
          className={cn(
            "mx-0.5 h-[1.35rem] min-w-[1.35rem] -translate-y-px justify-center rounded-md px-1 align-baseline font-semibold tabular-nums transition-colors",
            citation.state === "current" &&
              "bg-accent text-accent-foreground hover:bg-primary hover:text-primary-foreground",
            citation.state === "superseded" &&
              "bg-warning-soft text-warning hover:bg-warning hover:text-warning-soft",
            citation.state === "deleted" && "bg-muted text-muted-foreground line-through",
          )}
        >
          {citation.marker}
        </InlineCitationCardTrigger>
        <InlineCitationCardBody className="w-72 space-y-1.5 p-3 text-left text-xs">
          <p className="truncate text-[13px] font-medium">
            {citation.documentTitle}
            <span className="font-normal text-muted-foreground">
              {citation.versionNumber !== null ? ` · v${String(citation.versionNumber)}` : ""}
              {page ? ` · ${page}` : ""}
            </span>
          </p>
          {stateLabel ? <p className="text-warning capitalize">{stateLabel}</p> : null}
          <p className="line-clamp-4 text-muted-foreground">“{citation.quote}”</p>
          <p className="text-[11px] text-muted-foreground/80">Click to open the full passage.</p>
        </InlineCitationCardBody>
      </InlineCitationCard>
    </InlineCitation>
  );
}

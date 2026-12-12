import { ArrowLeft, FileWarning } from "lucide-react";
import { useState } from "react";
import type { Citation, DocumentSummary, Message } from "@docchat/shared";
import { SidePanel } from "@/components/shared/side-panel";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import { highlightQuote, pageLabel, stateNote, trustLine } from "@/lib/citations";
import { useCitation } from "@/lib/queries";
import { SourceList } from "./source-list";

/**
 * Everything secondary about one answer, in a drawer: where it came from, the full list of
 * sources, and the full passage behind each one with the quoted words highlighted.
 * Opens on the list, or straight on one passage when a `[n]` chip was clicked.
 */
export function SourcesDrawer({
  message,
  initial,
  documents,
}: {
  message: Message;
  initial: Citation | null;
  documents: readonly DocumentSummary[];
}) {
  const [active, setActive] = useState<Citation | null>(initial);
  const answered = message.status === "answered";
  const sources = message.citations.filter((c) => c.kind === (answered ? "cited" : "closest"));
  // Back to the list when you came from it, or when there is a list worth going back to.
  const canGoBack = active !== null && (initial === null || sources.length > 1);

  if (active) {
    return (
      <PassageView
        citation={active}
        documents={documents}
        onBack={
          canGoBack
            ? () => {
                setActive(null);
              }
            : null
        }
      />
    );
  }

  return (
    <SidePanel
      title={answered ? "Sources" : "Closest passages"}
      description={answered ? (trustLine(sources) ?? undefined) : undefined}
      className="max-w-lg"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {answered ? null : (
          <p className="text-sm text-muted-foreground">
            These are the nearest matches, not an answer. Nothing here supports a claim.
          </p>
        )}
        <SourceList
          citations={sources}
          documents={documents}
          onOpen={setActive}
          showMarker={answered}
        />
      </div>
      {answered ? (
        <p className="border-t px-5 py-3 text-xs text-muted-foreground">
          Generated from your documents. Check the sources.
        </p>
      ) : null}
    </SidePanel>
  );
}

function PassageView({
  citation,
  documents,
  onBack,
}: {
  citation: Citation;
  documents: readonly DocumentSummary[];
  onBack: (() => void) | null;
}) {
  const detail = useCitation(citation.id);
  const c = detail.data ?? citation;
  const page = pageLabel(c);
  const note = stateNote(c, documents);
  const passage = detail.data?.passage ?? null;

  return (
    <SidePanel
      title={c.documentTitle}
      description={[
        c.versionNumber !== null ? `Version ${String(c.versionNumber)}` : null,
        page,
        c.headingPath,
      ]
        .filter(Boolean)
        .join(" · ")}
      className="max-w-lg"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {onBack ? (
          <Button variant="ghost" size="sm" className="-ml-2 h-7 gap-1.5 px-2" onClick={onBack}>
            <ArrowLeft className="size-3.5" aria-hidden />
            All sources
          </Button>
        ) : null}

        {note ? (
          <p className="flex gap-2 rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning">
            <FileWarning className="mt-0.5 size-4 shrink-0" aria-hidden />
            {note}
          </p>
        ) : null}

        <section className="space-y-1.5">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Quoted in the answer
          </h3>
          <blockquote className="border-l-2 border-primary pl-3 text-sm leading-relaxed">
            {c.quote}
          </blockquote>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Full passage
          </h3>
          {detail.isPending ? (
            <div className="space-y-2" aria-busy>
              <Skeleton className="h-4" />
              <Skeleton className="h-4" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ) : detail.isError ? (
            <ErrorState
              message={errorMessage(detail.error)}
              onRetry={() => void detail.refetch()}
            />
          ) : passage ? (
            <p className="rounded-lg bg-muted/50 p-3 text-sm leading-relaxed whitespace-pre-wrap">
              {highlightQuote(passage, c.quote).map((part, i) =>
                part.highlight ? (
                  <mark key={i} className="rounded-sm bg-highlight px-0.5 text-inherit">
                    {part.text}
                  </mark>
                ) : (
                  <span key={i}>{part.text}</span>
                ),
              )}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              The full passage is no longer stored because the document{" "}
              {c.state === "deleted" ? "was deleted" : "has a newer version"}. The quote above is
              what the answer used.
            </p>
          )}
        </section>
      </div>
    </SidePanel>
  );
}

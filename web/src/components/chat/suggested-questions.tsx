import { FileText, Sparkles } from "lucide-react";
import Link from "next/link";
import type { DocumentSummary } from "@docchat/shared";
import { Suggestion } from "@/components/ai-elements/suggestion";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

/** Questions the server suggested while summarising each ready document. */
export function suggestionsFrom(documents: readonly DocumentSummary[], max = 6) {
  const out: { question: string; documentId: string; title: string }[] = [];
  const queues = documents
    .filter((d) => d.activeVersion && d.activeVersion.suggestedQuestions.length > 0)
    .map((d) => ({ d, qs: [...(d.activeVersion?.suggestedQuestions ?? [])] }));
  // Round-robin so one document doesn't crowd out the rest.
  while (out.length < max && queues.some((q) => q.qs.length > 0)) {
    for (const q of queues) {
      const question = q.qs.shift();
      if (question && out.length < max) {
        out.push({ question, documentId: q.d.id, title: q.d.title });
      }
    }
  }
  return out;
}

export function SuggestedQuestions({
  documents,
  loading,
  onPick,
}: {
  documents: readonly DocumentSummary[];
  loading?: boolean;
  onPick: (question: string, documentId: string) => void;
}) {
  const ready = documents.filter((d) => d.activeVersion);
  if (loading) {
    return (
      <div className="space-y-2 pt-8">
        <Skeleton className="mx-auto h-6 w-48" />
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
      </div>
    );
  }
  if (ready.length === 0) {
    const processing = documents.length > 0;
    return (
      <EmptyState
        icon={FileText}
        title={
          processing ? "Your documents are being processed" : "Upload a document to get started"
        }
        action={
          <Button asChild>
            <Link href="/documents">{processing ? "See progress" : "Go to documents"}</Link>
          </Button>
        }
      >
        {processing
          ? "You can ask questions as soon as the first one is ready."
          : "Answers come only from the files you upload, with the source of every claim."}
      </EmptyState>
    );
  }

  const suggestions = suggestionsFrom(documents);
  return (
    <div className="space-y-5 pt-6 text-center sm:pt-12">
      <div>
        <div className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-accent text-accent-foreground">
          <Sparkles className="size-6" aria-hidden />
        </div>
        <h1 className="text-lg font-semibold">Ask about your documents</h1>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          Answers cite their sources, and you&apos;ll be told plainly when the documents don&apos;t
          contain the answer.
        </p>
      </div>
      {suggestions.length > 0 ? (
        <ul className="mx-auto grid max-w-xl gap-2 text-left" aria-label="Suggested questions">
          {suggestions.map((s) => (
            <li key={`${s.documentId}-${s.question}`}>
              <Suggestion
                suggestion={s.question}
                onClick={(question) => {
                  onPick(question, s.documentId);
                }}
                variant="outline"
                className="h-auto w-full flex-col items-start gap-0 rounded-xl bg-card px-4 py-2.5 text-left font-normal whitespace-normal hover:border-primary/40 hover:bg-accent/50"
              >
                <span>{s.question}</span>
                <span className="mt-0.5 block max-w-full truncate text-xs text-muted-foreground">
                  {s.title}
                </span>
              </Suggestion>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

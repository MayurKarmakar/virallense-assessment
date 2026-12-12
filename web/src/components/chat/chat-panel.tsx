"use client";

import { MessageSquareOff } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { Citation, DocumentSummary, Message } from "@docchat/shared";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { useAsk } from "@/components/providers/ask-provider";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet } from "@/components/ui/sheet";
import { ApiError, errorMessage } from "@/lib/api";
import { isIngesting, useConversation, useDocuments } from "@/lib/queries";
import { AnswerProgress } from "./answer-progress";
import { Composer } from "./composer";
import { MessageView, UserBubble } from "./message-view";
import { SourcesDrawer } from "./source-panel";
import { SuggestedQuestions } from "./suggested-questions";
import { ThreadTitle } from "./thread-title";

export function ChatPanel({ id }: { id: string }) {
  const conversation = useConversation(id);
  const docs = useDocuments();
  const { pending, ask, cancel, dismissError } = useAsk();
  const [drawer, setDrawer] = useState<{ message: Message; citation: Citation | null } | null>(
    null,
  );

  const mine = pending[id];
  const messages = conversation.data?.messages ?? [];
  const documents = docs.data ?? [];

  if (conversation.isError) {
    const notFound = conversation.error instanceof ApiError && conversation.error.status === 404;
    return (
      <div className="grid h-full place-items-center">
        {notFound ? (
          <EmptyState
            icon={MessageSquareOff}
            title="Chat not found"
            action={
              <Button asChild>
                <Link href="/chat">Start a new chat</Link>
              </Button>
            }
          >
            It may have been deleted.
          </EmptyState>
        ) : (
          <div className="max-w-sm">
            <ErrorState
              message={errorMessage(conversation.error)}
              onRetry={() => void conversation.refetch()}
            />
          </div>
        )}
      </div>
    );
  }

  const busy = mine?.error === null;

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center border-b px-4">
        {conversation.data ? (
          <ThreadTitle conversation={conversation.data.conversation} />
        ) : (
          <Skeleton className="h-5 w-48" />
        )}
      </header>

      {/* Sticks to the newest message, and offers a way back down after scrolling up to read. */}
      <Conversation className="min-h-0" aria-label="Conversation" aria-busy={busy}>
        <ConversationContent className="mx-auto max-w-3xl gap-4 px-3 py-5 sm:px-4">
          {conversation.isPending ? (
            <>
              <Skeleton className="ml-auto h-10 w-1/2" />
              <Skeleton className="h-28" />
            </>
          ) : messages.length === 0 && !mine ? (
            <SuggestedQuestions
              documents={documents}
              onPick={(question, documentId) => {
                void ask(id, { question, documentIds: [documentId] });
              }}
            />
          ) : null}

          {messages.map((m) => (
            <MessageView
              key={m.id}
              message={m}
              onOpenSources={(message, citation) => {
                setDrawer({ message, citation: citation ?? null });
              }}
            />
          ))}

          {mine && !mine.stored ? <UserBubble text={mine.question} /> : null}

          {busy ? <AnswerProgress stage={mine.stage} documents={mine.documents} /> : null}

          {mine?.error ? (
            <div className="space-y-2">
              <ErrorState message={mine.error.message} />
              <div className="flex gap-2">
                {mine.error.code !== "quota_exceeded" ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      const body = mine.body;
                      dismissError(id);
                      void ask(id, body);
                    }}
                  >
                    Try again
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    dismissError(id);
                  }}
                >
                  Dismiss
                </Button>
              </div>
            </div>
          ) : null}
        </ConversationContent>
        <ConversationScrollButton aria-label="Scroll to the latest message" />
      </Conversation>

      <VersionNotice documents={documents} />

      <Composer
        key={id}
        documents={documents}
        busy={busy}
        autoFocus
        onCancel={() => {
          cancel(id);
        }}
        onSend={(question, documentIds) => {
          if (mine?.error) dismissError(id);
          void ask(id, { question, ...(documentIds ? { documentIds } : {}) });
        }}
      />

      <Sheet
        open={drawer !== null}
        onOpenChange={(open) => {
          if (!open) setDrawer(null);
        }}
      >
        {drawer ? (
          <SourcesDrawer
            key={drawer.message.id}
            message={drawer.message}
            initial={drawer.citation}
            documents={documents}
          />
        ) : null}
      </Sheet>
    </div>
  );
}

/**
 * While a newer version is processing, answers still come from the active one. Say so, so nobody
 * mistakes an answer from v1 for one from the upload they just made.
 */
function VersionNotice({ documents }: { documents: DocumentSummary[] }) {
  const updating = documents.filter((d) => d.activeVersion && isIngesting(d));
  if (updating.length === 0) return null;
  return (
    <p
      role="status"
      className="mx-auto w-full max-w-3xl px-3 pb-1 text-xs text-muted-foreground sm:px-4"
    >
      {updating
        .map(
          (d) =>
            `A new version of “${d.title}” is processing; answers use version ${String(d.activeVersion?.versionNumber)} until it's ready.`,
        )
        .join(" ")}
    </p>
  );
}

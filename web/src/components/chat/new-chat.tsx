"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useAsk } from "@/components/providers/ask-provider";
import { toast } from "@/components/ui/toaster";
import { errorMessage } from "@/lib/api";
import { useCreateConversation, useDocuments } from "@/lib/queries";
import { Composer } from "./composer";
import { SuggestedQuestions } from "./suggested-questions";

/**
 * The empty chat. A conversation is only created when the first question is sent, so opening
 * "New chat" never leaves empty chats behind.
 */
export function NewChat() {
  const router = useRouter();
  const params = useSearchParams();
  const docs = useDocuments();
  const create = useCreateConversation();
  const { ask } = useAsk();

  const prefillDoc = params.get("doc");
  const prefillQuestion = params.get("q") ?? "";

  function start(question: string, documentIds: string[] | undefined) {
    create.mutate(undefined, {
      onSuccess: ({ conversation }) => {
        void ask(conversation.id, { question, ...(documentIds ? { documentIds } : {}) });
        router.push(`/chat/${conversation.id}`);
      },
      onError: (err) => {
        toast.error(errorMessage(err));
      },
    });
  }

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-4 py-5">
          <SuggestedQuestions
            documents={docs.data ?? []}
            loading={docs.isPending}
            onPick={(question, documentId) => {
              start(question, [documentId]);
            }}
          />
        </div>
      </div>
      <Composer
        documents={docs.data ?? []}
        busy={create.isPending}
        autoFocus
        initialQuestion={prefillQuestion}
        initialScope={prefillDoc ? [prefillDoc] : null}
        onCancel={() => undefined}
        onSend={start}
      />
    </div>
  );
}

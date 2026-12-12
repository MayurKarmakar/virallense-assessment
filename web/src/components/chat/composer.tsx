"use client";

import type { DocumentSummary } from "@docchat/shared";
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputProvider,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  usePromptInputController,
} from "@/components/ai-elements/prompt-input";
import { toast } from "@/components/ui/toaster";
import { useMe } from "@/lib/queries";
import { ScopePicker } from "./scope-picker";
import { useState } from "react";

const MAX = 2000;

type ComposerProps = {
  documents: readonly DocumentSummary[];
  busy: boolean;
  onSend: (question: string, documentIds: string[] | undefined) => void;
  onCancel: () => void;
  initialQuestion?: string;
  initialScope?: string[] | null;
  autoFocus?: boolean;
};

export function Composer({ initialQuestion = "", ...props }: ComposerProps) {
  return (
    <PromptInputProvider initialInput={initialQuestion}>
      <ComposerForm {...props} />
    </PromptInputProvider>
  );
}

function ComposerForm({
  documents,
  busy,
  onSend,
  onCancel,
  initialScope = null,
  autoFocus,
}: Omit<ComposerProps, "initialQuestion">) {
  const me = useMe();
  const { textInput } = usePromptInputController();
  const [scope, setScope] = useState<string[] | null>(initialScope);

  const left = me.data
    ? me.data.limits.maxQuestionsPerDay - me.data.usage.questionsToday
    : undefined;
  const outOfQuestions = left !== undefined && left <= 0;
  const trimmed = textInput.value.trim();
  const canSend = trimmed.length > 0 && trimmed.length <= MAX && !busy && !outOfQuestions;

  function send(text: string) {
    const question = text.trim();
    if (!canSend || question.length === 0) return;
    const ready = new Set(documents.filter((d) => d.activeVersion).map((d) => d.id));
    const ids = scope?.filter((id) => ready.has(id));
    onSend(question, ids && ids.length > 0 ? ids : undefined);
  }

  return (
    <div className="border-t bg-background px-3 pt-3 pb-3 sm:px-4">
      <div className="mx-auto max-w-3xl space-y-2">
        <PromptInput
          // Questions are text only. Documents are added on the Documents page.
          maxFiles={0}
          onError={() => {
            toast.error("Add documents on the Documents page, not in the chat.");
          }}
          onSubmit={(message) => {
            send(message.text);
          }}
          className="[&_[data-slot=input-group]]:rounded-2xl [&_[data-slot=input-group]]:bg-card"
        >
          <PromptInputBody>
            <PromptInputTextarea
              maxLength={MAX + 200}
              autoFocus={autoFocus}
              placeholder="Ask about your documents…"
              aria-label="Your question"
              className="min-h-10"
            />
          </PromptInputBody>
          <PromptInputFooter>
            <PromptInputTools>
              <ScopePicker documents={documents} value={scope} onChange={setScope} />
            </PromptInputTools>
            <PromptInputSubmit
              status={busy ? "streaming" : "ready"}
              onStop={onCancel}
              disabled={!busy && !canSend}
              aria-label={busy ? "Stop" : "Send question"}
            />
          </PromptInputFooter>
        </PromptInput>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <p className="text-xs text-muted-foreground">
            Passages from your documents are sent to DeepSeek to write each answer.
          </p>
          <p className="text-right text-xs text-muted-foreground" aria-live="polite">
            {outOfQuestions
              ? "Daily question limit reached. It resets at midnight UTC."
              : trimmed.length > MAX
                ? `${String(trimmed.length - MAX)} characters too long`
                : left !== undefined && left <= 15
                  ? `${String(left)} questions left today`
                  : "Enter to send, Shift+Enter for a new line"}
          </p>
        </div>
      </div>
    </div>
  );
}

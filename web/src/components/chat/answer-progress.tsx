import { CheckCircle2, Loader2, type LucideIcon } from "lucide-react";
import type { AskStage } from "@docchat/shared";
import {
  ChainOfThought,
  ChainOfThoughtContent,
  ChainOfThoughtHeader,
  ChainOfThoughtStep,
} from "@/components/ai-elements/chain-of-thought";
import { stageSteps } from "@/lib/stages";

/**
 * Live progress while an answer is being prepared: the current step in the header, and the steps
 * so far underneath. Steps appear as the server reports them.
 */
export function AnswerProgress({
  stage,
  documents,
}: {
  stage: AskStage | "starting";
  documents: number | undefined;
}) {
  const steps = stageSteps(stage, documents);
  return (
    <div
      role="status"
      aria-live="polite"
      className="max-w-sm rounded-xl border bg-card px-3.5 py-3"
    >
      <ChainOfThought defaultOpen>
        <ChainOfThoughtHeader>Working on your answer</ChainOfThoughtHeader>
        <ChainOfThoughtContent className="mt-3 space-y-3.5">
          {steps.map((step) => (
            <ChainOfThoughtStep
              key={step.key}
              status={step.status}
              icon={step.status === "active" ? Spinning : CheckCircle2}
              label={step.label}
              description={step.description}
            />
          ))}
        </ChainOfThoughtContent>
      </ChainOfThought>
    </div>
  );
}

/** A spinner that fits the stepper's icon slot. */
const Spinning = (({ className, ...props }) => (
  <Loader2 {...props} className={`${className ?? ""} animate-spin text-primary`} aria-hidden />
)) as LucideIcon;

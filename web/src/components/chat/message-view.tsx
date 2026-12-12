import { BookOpenText, Info, ShieldAlert, TriangleAlert } from "lucide-react";
import type { Citation, Message as ChatMessage } from "@docchat/shared";
import { Message, MessageContent } from "@/components/ai-elements/message";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/format";
import { AnswerText } from "./answer-text";

type Props = {
  message: ChatMessage;
  /**
   * Opens the sources drawer for this message, on one source when a `[n]` chip was clicked and on
   * the whole list when the button was.
   */
  onOpenSources: (message: ChatMessage, citation?: Citation) => void;
};

export function MessageView({ message, onOpenSources }: Props) {
  if (message.role === "user") return <UserBubble text={message.content} />;

  switch (message.status) {
    case "answered":
      return <Answered {...{ message, onOpenSources }} />;
    case "not_found":
      return <NotFound {...{ message, onOpenSources }} />;
    case "redacted":
      return (
        <Message from="assistant" className="max-w-full">
          <Alert role="note" className="border-dashed bg-transparent text-muted-foreground">
            <ShieldAlert aria-hidden />
            <AlertDescription>
              <p>{message.content}</p>
            </AlertDescription>
          </Alert>
        </Message>
      );
    case "error":
      return (
        <Message from="assistant" className="max-w-full">
          <Alert variant="destructive" className="border-transparent bg-destructive-soft">
            <TriangleAlert aria-hidden />
            <AlertDescription className="text-destructive">
              <p>{message.content}</p>
            </AlertDescription>
          </Alert>
        </Message>
      );
  }
}

export function UserBubble({ text }: { text: string }) {
  return (
    <Message from="user">
      <MessageContent className="rounded-2xl rounded-br-md bg-primary leading-relaxed break-words whitespace-pre-wrap text-primary-foreground group-[.is-user]:bg-primary group-[.is-user]:text-primary-foreground">
        {text}
      </MessageContent>
    </Message>
  );
}

function Answered({ message, onOpenSources }: Props) {
  const cited = message.citations.filter((c) => c.kind === "cited");
  return (
    <Message from="assistant" className="max-w-full">
      <MessageContent className="w-full gap-2 overflow-visible">
        <AnswerText
          content={message.content}
          citations={message.citations}
          onOpen={(c) => {
            onOpenSources(message, c);
          }}
        />
        {cited.length > 0 ? (
          <div>
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2 h-7 gap-1.5 px-2 text-xs text-muted-foreground"
              onClick={() => {
                onOpenSources(message);
              }}
            >
              <BookOpenText className="size-3.5" aria-hidden />
              {plural(cited.length, "source")}
            </Button>
          </div>
        ) : null}
      </MessageContent>
    </Message>
  );
}

/** Not an error: the documents simply don't contain the answer. */
function NotFound({ message, onOpenSources }: Props) {
  const closest = message.citations.filter((c) => c.kind === "closest");
  return (
    <Message from="assistant" className="max-w-full">
      <MessageContent className="w-full gap-2 overflow-visible">
        <div className="flex gap-2.5 rounded-xl border border-dashed bg-muted/60 px-4 py-3.5">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <div className="space-y-1">
            <p className="font-medium">Not found in your documents</p>
            <p className="leading-relaxed text-muted-foreground">{message.content}</p>
          </div>
        </div>
        {closest.length > 0 ? (
          <div>
            <Button
              variant="ghost"
              size="sm"
              className="-ml-2 h-7 gap-1.5 px-2 text-xs text-muted-foreground"
              onClick={() => {
                onOpenSources(message);
              }}
            >
              <BookOpenText className="size-3.5" aria-hidden />
              Closest passages
            </Button>
          </div>
        ) : null}
      </MessageContent>
    </Message>
  );
}

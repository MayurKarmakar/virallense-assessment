import { AskEvent } from "@docchat/shared";

/**
 * Incremental parser for a Server-Sent Events body. Feed it text chunks; it returns the JSON
 * payloads of every complete `data:` event and keeps the unfinished tail for the next chunk.
 * Comment lines (`: ping`) are ignored.
 */
export class SseParser {
  private buffer = "";

  push(chunk: string): unknown[] {
    this.buffer += chunk.replace(/\r\n?/g, "\n");
    const events: unknown[] = [];
    let end = this.buffer.indexOf("\n\n");
    while (end !== -1) {
      const raw = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 2);
      const data = raw
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n");
      if (data) {
        try {
          events.push(JSON.parse(data));
        } catch {
          // A malformed event is skipped rather than ending the whole answer.
        }
      }
      end = this.buffer.indexOf("\n\n");
    }
    return events;
  }
}

/** Parses payloads with the shared schema and drops anything it doesn't recognise. */
export function toAskEvents(payloads: unknown[]): AskEvent[] {
  return payloads.flatMap((p) => {
    const parsed = AskEvent.safeParse(p);
    return parsed.success ? [parsed.data] : [];
  });
}

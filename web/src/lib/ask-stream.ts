import type { AskBody, AskEvent } from "@docchat/shared";
import { ApiError, errorFromResponse, networkError } from "./api.ts";
import { SseParser, toAskEvents } from "./sse.ts";

/**
 * Sends a question and reads the answer stream. `EventSource` can't POST, so this uses fetch.
 * Before the stream starts the server can still answer with a JSON error (bad request, quota,
 * rate limit), which is thrown as an ApiError. Once the stream is open, failures arrive as an
 * `error` event instead.
 */
export async function streamAsk(
  conversationId: string,
  body: AskBody,
  onEvent: (event: AskEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api/conversations/${conversationId}/messages`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw networkError();
  }

  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.includes("text/event-stream")) {
    if (!res.ok) throw await errorFromResponse(res);
    throw new ApiError({
      status: res.status,
      code: "bad_response",
      message: "The server sent a response this app doesn't understand.",
    });
  }
  if (!res.body) throw networkError();

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const parser = new SseParser();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const event of toAskEvents(parser.push(value))) onEvent(event);
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw networkError();
  } finally {
    reader.releaseLock();
  }
}

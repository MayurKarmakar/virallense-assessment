import { pino, type Logger } from "pino";

/**
 * Logs carry IDs, counts, timings and error codes only. Document text, questions, answers,
 * passwords and cookies must never reach a log line, so the obvious fields are redacted as a
 * backstop and request bodies are never serialised.
 */
const REDACT = [
  "req.headers.cookie",
  "req.headers.authorization",
  'res.headers["set-cookie"]',
  "password",
  "*.password",
  "content",
  "*.content",
  "question",
  "*.question",
  "answer",
  "*.answer",
  "quote",
  "*.quote",
  "text",
  "*.text",
  "body",
  "*.body",
];

/**
 * Errors can carry user data in their message: Drizzle puts a failed query's parameters (chunk
 * text, questions) in it, and the stack repeats the message. Keep the type, codes, the SQL text
 * without parameters, and the stack frames only.
 */
export function safeError(err: unknown) {
  if (!(err instanceof Error)) return { type: typeof err };
  const cause: unknown = err.cause;
  const code = (e: unknown) =>
    typeof e === "object" && e !== null && "code" in e && typeof e.code === "string"
      ? e.code
      : undefined;
  const message = err.message.split(/\n\s*params:/)[0]?.slice(0, 300) ?? "";
  const frames = (err.stack ?? "")
    .split("\n")
    .filter((l) => l.trimStart().startsWith("at "))
    .slice(0, 8);
  return {
    type: err.name,
    message: message.startsWith("Failed query:")
      ? message
      : message.replace(/"[^"]*"|'[^']*'/g, '"…"'),
    code: code(err) ?? code(cause),
    causeType: cause instanceof Error ? cause.name : undefined,
    stack: frames.join("\n"),
  };
}

export function createLogger(level: string, pretty: boolean): Logger {
  return pino({
    level,
    redact: { paths: REDACT, censor: "[redacted]" },
    serializers: { err: safeError, error: safeError },
    ...(pretty ? { transport: { target: "pino-pretty", options: { singleLine: true } } } : {}),
  });
}

export type { Logger };

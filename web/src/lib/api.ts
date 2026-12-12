import { z } from "zod";
import { ApiErrorBody, type ErrorCode } from "@docchat/shared";

export type FieldError = { path: string; message: string };

/** Anything that goes wrong talking to the API, with a message that is safe to show. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | "network" | "bad_response";
  readonly requestId: string | undefined;
  readonly fields: FieldError[];
  readonly details: unknown;

  constructor(init: {
    status: number;
    code: ApiError["code"];
    message: string;
    requestId?: string | undefined;
    details?: unknown;
  }) {
    super(init.message);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.requestId = init.requestId;
    this.details = init.details;
    this.fields = readFields(init.details);
  }
}

const FieldList = z.object({
  fields: z.array(z.object({ path: z.string(), message: z.string() })),
});

function readFields(details: unknown): FieldError[] {
  const parsed = FieldList.safeParse(details);
  return parsed.success ? parsed.data.fields : [];
}

/** Turns a non-2xx response into an ApiError, whatever the body looked like. */
export async function errorFromResponse(res: Response): Promise<ApiError> {
  const body: unknown = await res.json().catch(() => null);
  const parsed = ApiErrorBody.safeParse(body);
  if (parsed.success) {
    const { code, message, requestId, details } = parsed.data.error;
    return new ApiError({ status: res.status, code, message, requestId, details });
  }
  return new ApiError({
    status: res.status,
    code: res.status === 429 ? "rate_limited" : "internal",
    message:
      res.status === 502 || res.status === 503 || res.status === 504
        ? "The server is unavailable right now. Please try again in a moment."
        : "Something went wrong. Please try again.",
  });
}

export function networkError(): ApiError {
  return new ApiError({
    status: 0,
    code: "network",
    message: "Can't reach the server. Check your connection and try again.",
  });
}

type Options = { method?: string; json?: unknown; body?: FormData; signal?: AbortSignal };

async function send(path: string, opts: Options): Promise<Response> {
  const init: RequestInit = {
    method: opts.method ?? (opts.json !== undefined || opts.body ? "POST" : "GET"),
    credentials: "include",
    ...(opts.signal ? { signal: opts.signal } : {}),
  };
  if (opts.json !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(opts.json);
  } else if (opts.body) {
    init.body = opts.body;
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw networkError();
  }
  if (!res.ok) throw await errorFromResponse(res);
  return res;
}

/** Calls the API and parses the JSON response with the shared zod schema. */
export async function api<S extends z.ZodType>(
  path: string,
  schema: S,
  opts: Options = {},
): Promise<z.infer<S>> {
  const res = await send(path, opts);
  const body: unknown = await res.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError({
      status: res.status,
      code: "bad_response",
      message: "The server sent a response this app doesn't understand.",
    });
  }
  return parsed.data;
}

/** For endpoints that answer 204 with no body. */
export async function apiVoid(path: string, opts: Options = {}): Promise<void> {
  await send(path, { method: "POST", ...opts });
}

/** Messages for the errors people hit most, used where the server's text is too generic. */
export function isUnauthorized(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return "Something went wrong. Please try again.";
}

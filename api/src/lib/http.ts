import type { NextFunction, Request, Response } from "express";
import { MulterError } from "multer";
import type { ApiErrorBody } from "@docchat/shared";
import { AppError } from "./errors.ts";
import type { Logger } from "./logger.ts";

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction) {
  next(new AppError("not_found", "No such endpoint."));
}

export function errorHandler(log: Logger, maxUploadMb: number) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    let appErr: AppError;
    if (err instanceof AppError) {
      appErr = err;
    } else if (err instanceof MulterError) {
      appErr =
        err.code === "LIMIT_FILE_SIZE"
          ? new AppError("payload_too_large", `Files can be at most ${String(maxUploadMb)} MB.`)
          : new AppError("bad_request", "Upload one file in the 'file' field.");
    } else if (isUniqueViolation(err)) {
      // Two uploads of a new version at the same moment both claim the next version number.
      appErr = new AppError(
        "conflict",
        "Another change to this item landed at the same moment. Refresh and try again.",
      );
    } else if (isBodyParserError(err)) {
      appErr =
        err.type === "entity.too.large"
          ? new AppError("payload_too_large", "Request body is too large.")
          : new AppError("bad_request", "Request body is not valid JSON.");
    } else {
      log.error({ err, requestId: req.id }, "unhandled error");
      appErr = new AppError("internal", "Something went wrong on our side. Please try again.");
    }
    const body: ApiErrorBody = {
      error: {
        code: appErr.code,
        message: appErr.message,
        ...(typeof req.id === "string" ? { requestId: req.id } : {}),
        ...(appErr.details === undefined ? {} : { details: appErr.details }),
      },
    };
    if (res.headersSent) {
      res.end();
      return;
    }
    res.status(appErr.status).json(body);
  };
}

/** Postgres unique_violation (23505), raw or wrapped by the query builder as `cause`. */
function isUniqueViolation(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e && typeof e === "object" && depth < 3; depth++) {
    if ("code" in e && e.code === "23505") return true;
    e = "cause" in e ? e.cause : undefined;
  }
  return false;
}

function isBodyParserError(err: unknown): err is { type: string } {
  return typeof err === "object" && err !== null && "type" in err && typeof err.type === "string";
}

/**
 * Cookies are SameSite=Lax, which already stops cross-site form posts. As a second layer,
 * state-changing requests that carry an Origin header must come from an allowed origin.
 */
export function originCheck(allowed: readonly string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
      next();
      return;
    }
    const origin = req.get("origin");
    if (
      origin &&
      !allowed.includes(origin) &&
      origin !== `${req.protocol}://${req.get("host") ?? ""}`
    ) {
      next(new AppError("forbidden", "Cross-site request blocked."));
      return;
    }
    next();
  };
}

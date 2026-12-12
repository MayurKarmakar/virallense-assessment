import type { NextFunction, Request, Response } from "express";
import type { Deps } from "../../deps.ts";
import { AppError } from "../../lib/errors.ts";
import { resolveSession, SESSION_COOKIE, setSessionCookie } from "./sessions.ts";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      /** Set by requireAuth. The only source of the caller's identity: never read a user id from the request. */
      userId?: string;
    }
  }
}

export function sessionToken(req: Request): string | undefined {
  const value: unknown = (req.cookies as Record<string, unknown> | undefined)?.[SESSION_COOKIE];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function requireAuth(deps: Deps) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const token = sessionToken(req);
    const session = token ? await resolveSession(deps.db, token) : null;
    if (!token || !session) {
      next(new AppError("unauthorized", "Please log in."));
      return;
    }
    if (session.refreshed) setSessionCookie(res, token, session.expiresAt, deps.env.COOKIE_SECURE);
    res.locals.userId = session.userId;
    next();
  };
}

/** The authenticated user's id. Every data access takes this as its first scope. */
export function currentUserId(res: Response): string {
  const id = res.locals.userId;
  if (!id) throw new AppError("unauthorized", "Please log in.");
  return id;
}

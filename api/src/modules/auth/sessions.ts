import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt } from "drizzle-orm";
import type { CookieOptions, Response } from "express";
import type { DbOrTx } from "../../db/client.ts";
import { sessions } from "../../db/schema.ts";

export const SESSION_COOKIE = "docchat_sid";
const SESSION_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(db: DbOrTx, userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY_MS);
  await db.insert(sessions).values({ id: tokenHash(token), userId, expiresAt });
  return { token, expiresAt };
}

/** Returns the user id for a valid session, extending it when more than half its life is used. */
export async function resolveSession(db: DbOrTx, token: string) {
  const id = tokenHash(token);
  const [row] = await db
    .select({ userId: sessions.userId, expiresAt: sessions.expiresAt })
    .from(sessions)
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date())));
  if (!row) return null;
  let expiresAt = row.expiresAt;
  if (expiresAt.getTime() - Date.now() < (SESSION_DAYS * DAY_MS) / 2) {
    expiresAt = new Date(Date.now() + SESSION_DAYS * DAY_MS);
    await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, id));
  }
  return { userId: row.userId, expiresAt, refreshed: expiresAt !== row.expiresAt };
}

export async function deleteSession(db: DbOrTx, token: string) {
  await db.delete(sessions).where(eq(sessions.id, tokenHash(token)));
}

export async function deleteExpiredSessions(db: DbOrTx) {
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
}

export function cookieOptions(secure: boolean, expires?: Date): CookieOptions {
  return { httpOnly: true, secure, sameSite: "lax", path: "/", ...(expires ? { expires } : {}) };
}

export function setSessionCookie(res: Response, token: string, expiresAt: Date, secure: boolean) {
  res.cookie(SESSION_COOKIE, token, cookieOptions(secure, expiresAt));
}

export function clearSessionCookie(res: Response, secure: boolean) {
  res.clearCookie(SESSION_COOKIE, cookieOptions(secure));
}

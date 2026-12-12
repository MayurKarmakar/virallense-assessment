import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { DeleteAccountBody, LoginBody, type MeResponse, SignupBody } from "@docchat/shared";
import type { Deps } from "../../deps.ts";
import { AppError } from "../../lib/errors.ts";
import { iso } from "../../lib/time.ts";
import { parse } from "../../lib/validate.ts";
import { pendingJobIds } from "../documents/delete.ts";
import { burnPasswordCheck, hashPassword, verifyPassword } from "./passwords.ts";
import { currentUserId, requireAuth, sessionToken } from "./require-auth.ts";
import { clearSessionCookie, createSession, deleteSession, setSessionCookie } from "./sessions.ts";
import {
  countDocuments,
  countQuestionsToday,
  deleteUser,
  findUserByEmail,
  findUserById,
  insertUser,
} from "./users.repo.ts";

export function authRouter(deps: Deps) {
  const { db, env } = deps;
  const router = Router();

  const credentialLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: () => env.NODE_ENV === "test",
    message: {
      error: { code: "rate_limited", message: "Too many attempts. Try again in a few minutes." },
    },
  });

  router.post("/auth/signup", credentialLimiter, async (req, res) => {
    const body = parse(SignupBody, req.body);
    const user = await insertUser(db, body.email, await hashPassword(body.password));
    if (!user)
      throw new AppError("conflict", "An account with this email already exists. Log in instead.");
    const session = await createSession(db, user.id);
    setSessionCookie(res, session.token, session.expiresAt, env.COOKIE_SECURE);
    deps.log.info({ userId: user.id }, "user signed up");
    res
      .status(201)
      .json({ user: { id: user.id, email: user.email, createdAt: iso(user.createdAt) } });
  });

  router.post("/auth/login", credentialLimiter, async (req, res) => {
    const body = parse(LoginBody, req.body);
    const user = await findUserByEmail(db, body.email);
    let ok = false;
    if (user) ok = await verifyPassword(user.passwordHash, body.password);
    else await burnPasswordCheck(body.password);
    if (!user || !ok) throw new AppError("unauthorized", "Email or password is incorrect.");
    const session = await createSession(db, user.id);
    setSessionCookie(res, session.token, session.expiresAt, env.COOKIE_SECURE);
    res.json({ user: { id: user.id, email: user.email, createdAt: iso(user.createdAt) } });
  });

  router.post("/auth/logout", async (req, res) => {
    const token = sessionToken(req);
    if (token) await deleteSession(db, token);
    clearSessionCookie(res, env.COOKIE_SECURE);
    res.status(204).end();
  });

  router.get("/auth/me", requireAuth(deps), async (_req, res) => {
    const userId = currentUserId(res);
    const user = await findUserById(db, userId);
    if (!user) throw new AppError("unauthorized", "Please log in.");
    const body: MeResponse = {
      user: { id: user.id, email: user.email, createdAt: iso(user.createdAt) },
      limits: {
        maxUploadBytes: Math.floor(env.MAX_UPLOAD_MB * 1024 * 1024),
        maxPagesPerDocument: env.MAX_PAGES_PER_DOCUMENT,
        maxDocuments: env.MAX_DOCUMENTS_PER_USER,
        maxQuestionsPerDay: env.MAX_QUESTIONS_PER_DAY,
      },
      usage: {
        documents: await countDocuments(db, userId),
        questionsToday: await countQuestionsToday(db, userId),
      },
    };
    res.json(body);
  });

  /** Deletes the account and everything in it. Asks for the password again. */
  router.delete("/auth/me", credentialLimiter, requireAuth(deps), async (req, res) => {
    const userId = currentUserId(res);
    const body = parse(DeleteAccountBody, req.body);
    const user = await findUserById(db, userId);
    if (!user || !(await verifyPassword(user.passwordHash, body.password))) {
      throw new AppError("forbidden", "Password is incorrect.");
    }
    const jobs = await pendingJobIds(deps, userId);
    await deleteUser(db, userId);
    await deps.queue.cancel(jobs);
    clearSessionCookie(res, env.COOKIE_SECURE);
    deps.log.info({ userId }, "account deleted");
    res.status(204).end();
  });

  return router;
}

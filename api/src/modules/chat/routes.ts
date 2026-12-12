import { and, eq, inArray } from "drizzle-orm";
import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  AskBody,
  type AskEvent,
  type ConversationListResponse,
  type ConversationResponse,
  CreateConversationBody,
  RenameConversationBody,
} from "@docchat/shared";
import { chunks, conversations, messageCitations, messages } from "../../db/schema.ts";
import type { Deps } from "../../deps.ts";
import { AppError, notFound } from "../../lib/errors.ts";
import { truncate } from "../../lib/text.ts";
import { parse } from "../../lib/validate.ts";
import { currentUserId, requireAuth } from "../auth/require-auth.ts";
import { countQuestionsToday, recordQuestion } from "../auth/users.repo.ts";
import { answerQuestion, type AnswerOutcome } from "./answer.ts";
import {
  getCitationDetail,
  getConversation,
  getMessage,
  listConversations,
  listMessages,
  recentHistory,
  toConversation,
} from "./repo.ts";

const IdParam = z.object({ id: z.uuid() });
const idOf = (req: Request, what: string) => {
  const parsed = IdParam.safeParse(req.params);
  if (!parsed.success) throw notFound(what);
  return parsed.data.id;
};

const NEW_CHAT = "New chat";

export function chatRouter(deps: Deps) {
  const { db, env, log } = deps;
  const router = Router();
  router.use(["/conversations", "/citations"], requireAuth(deps));

  const askLimiter = rateLimit({
    windowMs: 60_000,
    limit: 12,
    keyGenerator: (_req, res) => currentUserId(res),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: () => env.NODE_ENV === "test",
    message: {
      error: {
        code: "rate_limited",
        message: "You're asking quickly. Wait a moment and try again.",
      },
    },
  });

  router.get("/conversations", async (_req, res) => {
    const body: ConversationListResponse = {
      conversations: (await listConversations(db, currentUserId(res))).map(toConversation),
    };
    res.json(body);
  });

  router.post("/conversations", async (req, res) => {
    const userId = currentUserId(res);
    const { title } = parse(CreateConversationBody, req.body ?? {});
    const [row] = await db
      .insert(conversations)
      .values({ userId, title: title ?? NEW_CHAT })
      .returning();
    if (!row) throw new Error("insert failed");
    res.status(201).json({ conversation: toConversation(row) });
  });

  router.get("/conversations/:id", async (req, res) => {
    const userId = currentUserId(res);
    const conv = await getConversation(db, userId, idOf(req, "Conversation"));
    if (!conv) throw notFound("Conversation");
    const body: ConversationResponse = {
      conversation: toConversation(conv),
      messages: await listMessages(db, userId, conv.id),
    };
    res.json(body);
  });

  router.patch("/conversations/:id", async (req, res) => {
    const userId = currentUserId(res);
    const { title } = parse(RenameConversationBody, req.body);
    const [row] = await db
      .update(conversations)
      .set({ title, updatedAt: new Date() })
      .where(and(eq(conversations.id, idOf(req, "Conversation")), eq(conversations.userId, userId)))
      .returning();
    if (!row) throw notFound("Conversation");
    res.json({ conversation: toConversation(row) });
  });

  router.delete("/conversations/:id", async (req, res) => {
    const userId = currentUserId(res);
    const deleted = await db
      .delete(conversations)
      .where(and(eq(conversations.id, idOf(req, "Conversation")), eq(conversations.userId, userId)))
      .returning({ id: conversations.id });
    if (deleted.length === 0) throw notFound("Conversation");
    res.status(204).end();
  });

  router.get("/citations/:id", async (req, res) => {
    const detail = await getCitationDetail(db, currentUserId(res), idOf(req, "Citation"));
    if (!detail) throw notFound("Citation");
    res.json({ citation: detail });
  });

  /**
   * Ask a question. The reply is a server-sent event stream: the stored question, stage updates,
   * then the verified answer (or a "not found" with the closest passages). Answer text is only sent
   * once its citations have been checked, so there is no token streaming.
   */
  router.post("/conversations/:id/messages", askLimiter, async (req, res) => {
    const userId = currentUserId(res);
    const conv = await getConversation(db, userId, idOf(req, "Conversation"));
    if (!conv) throw notFound("Conversation");
    const body = parse(AskBody, req.body);
    if ((await countQuestionsToday(db, userId)) >= env.MAX_QUESTIONS_PER_DAY) {
      throw new AppError(
        "quota_exceeded",
        `You've reached today's limit of ${String(env.MAX_QUESTIONS_PER_DAY)} questions. It resets at midnight UTC.`,
      );
    }
    if ((await countQuestionsToday(db)) >= env.MAX_QUESTIONS_PER_DAY_TOTAL) {
      throw new AppError(
        "quota_exceeded",
        "The service has reached today's question limit for all users. It resets at midnight UTC.",
      );
    }

    await recordQuestion(db, userId);
    const history = await recentHistory(db, userId, conv.id);
    const [question] = await db
      .insert(messages)
      .values({
        conversationId: conv.id,
        userId,
        role: "user",
        content: body.question,
        status: "answered",
      })
      .returning();
    if (!question) throw new Error("insert failed");
    await db
      .update(conversations)
      .set({
        updatedAt: new Date(),
        ...(conv.title === NEW_CHAT
          ? { title: truncate(body.question.replace(/\s+/g, " "), 80) }
          : {}),
      })
      .where(eq(conversations.id, conv.id));

    const stream = openEventStream(res);
    stream.send({
      type: "question",
      message: {
        id: question.id,
        role: "user",
        content: question.content,
        status: "answered",
        citations: [],
        createdAt: question.createdAt.toISOString(),
      },
    });

    const started = Date.now();
    try {
      const outcome = await answerQuestion(deps, {
        userId,
        question: body.question,
        history,
        ...(body.documentIds ? { documentIds: body.documentIds } : {}),
        onStage: (stage, documents) => {
          stream.send({ type: "stage", stage, ...(documents === undefined ? {} : { documents }) });
        },
      });
      const messageId = await saveAnswer(deps, userId, conv.id, outcome);
      const message = await getMessage(db, userId, messageId);
      if (!message) throw new Error("answer vanished");
      log.info(
        {
          userId,
          conversationId: conv.id,
          status: outcome.status,
          citations: message.citations.length,
          ms: Date.now() - started,
        },
        "question answered",
      );
      stream.send({ type: "answer", message });
    } catch (err) {
      const appErr = err instanceof AppError ? err : null;
      if (!appErr) log.error({ err, userId, conversationId: conv.id }, "answering failed");
      const text = appErr?.message ?? "Something went wrong while answering. Please try again.";
      await db.insert(messages).values({
        conversationId: conv.id,
        userId,
        role: "assistant",
        content: text,
        status: "error",
      });
      stream.send({ type: "error", code: appErr?.code ?? "internal", message: text });
    } finally {
      stream.end();
    }
  });

  return router;
}

function openEventStream(res: Response) {
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  const alive = () => !res.writableEnded && !res.destroyed;
  // Comment lines keep proxies from closing a quiet connection during a slow model call.
  const ping = setInterval(() => {
    if (alive()) res.write(": ping\n\n");
  }, 15_000);
  return {
    send(event: AskEvent) {
      if (alive()) res.write(`data: ${JSON.stringify(event)}\n\n`);
    },
    end() {
      clearInterval(ping);
      if (alive()) res.end();
    },
  };
}

/** Stores the assistant message and its citations. Fails cleanly if a cited document changed meanwhile. */
async function saveAnswer(
  deps: Deps,
  userId: string,
  conversationId: string,
  outcome: AnswerOutcome,
) {
  const cites =
    outcome.status === "answered"
      ? outcome.citations.map((c) => ({
          marker: c.marker,
          kind: "cited" as const,
          passage: c.passage,
          quote: c.quote,
        }))
      : outcome.closest.map((p) => ({
          marker: 0,
          kind: "closest" as const,
          passage: p,
          quote: truncate(p.content, 400),
        }));

  return deps.db.transaction(async (tx) => {
    const chunkIds = cites.map((c) => c.passage.chunkId);
    if (chunkIds.length) {
      const live = await tx
        .select({ id: chunks.id })
        .from(chunks)
        .where(and(inArray(chunks.id, chunkIds), eq(chunks.userId, userId)))
        .for("share");
      if (live.length !== new Set(chunkIds).size) {
        throw new AppError(
          "conflict",
          "A document changed while this question was being answered. Please ask again.",
        );
      }
    }
    const [msg] = await tx
      .insert(messages)
      .values({
        conversationId,
        userId,
        role: "assistant",
        content: outcome.text,
        status: outcome.status,
      })
      .returning({ id: messages.id });
    if (!msg) throw new Error("insert failed");
    if (cites.length) {
      await tx.insert(messageCitations).values(
        cites.map((c) => ({
          messageId: msg.id,
          userId,
          marker: c.marker,
          kind: c.kind,
          documentId: c.passage.documentId,
          versionId: c.passage.versionId,
          chunkId: c.passage.chunkId,
          pageStart: c.passage.pageStart,
          pageEnd: c.passage.pageEnd,
          headingPath: c.passage.headingPath,
          quote: c.quote,
        })),
      );
    }
    return msg.id;
  });
}

import { randomUUID } from "node:crypto";
import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { pinoHttp } from "pino-http";
import type { Deps } from "./deps.ts";
import { errorHandler, notFoundHandler, originCheck } from "./lib/http.ts";
import { safeError } from "./lib/logger.ts";
import { authRouter } from "./modules/auth/routes.ts";
import { chatRouter } from "./modules/chat/routes.ts";
import { documentsRouter } from "./modules/documents/routes.ts";

export function createApp(deps: Deps) {
  const { env, log } = deps;
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger: log,
      genReqId: (req, res) => {
        const id = randomUUID();
        res.setHeader("x-request-id", id);
        return id;
      },
      // Only method, path (no query string) and status: no bodies, no cookies.
      serializers: {
        req: (req: { id: unknown; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          path: req.url.split("?")[0],
        }),
        res: (res: { statusCode: number }) => ({ status: res.statusCode }),
        err: safeError,
      },
      autoLogging: { ignore: (req) => req.url === "/api/health" },
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: env.WEB_ORIGINS, credentials: true }));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use(originCheck(env.WEB_ORIGINS));
  app.use(
    "/api",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 600,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      skip: () => env.NODE_ENV === "test",
      message: {
        error: { code: "rate_limited", message: "Too many requests. Try again shortly." },
      },
    }),
  );

  app.get("/api/health", async (_req, res) => {
    await deps.pool.query("select 1");
    res.json({ ok: true });
  });

  app.use("/api", authRouter(deps));
  app.use("/api", documentsRouter(deps));
  app.use("/api", chatRouter(deps));

  app.use(notFoundHandler);
  app.use(errorHandler(log, env.MAX_UPLOAD_MB));
  return app;
}

import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { errorHandler } from "../../src/lib/http.ts";
import { createLogger } from "../../src/lib/logger.ts";

describe("error handler", () => {
  it("turns a database unique violation into a 409, not a 500", async () => {
    const app = express();
    app.get("/race", () => {
      throw Object.assign(new Error("Failed query"), {
        cause: Object.assign(new Error("duplicate key"), { code: "23505" }),
      });
    });
    app.use(errorHandler(createLogger("silent", false), 25));
    const res = await request(app).get("/race");
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("conflict");
  });
});

import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";
import { sessions, users } from "../../src/db/schema.ts";
import { makeTestDeps, PASSWORD, resetDb, signUp } from "./harness.ts";

const deps = makeTestDeps();
const app = createApp(deps);

beforeEach(() => resetDb(deps));
afterAll(() => deps.pool.end());

describe("auth", () => {
  it("signs up, sets an httpOnly session cookie and stores an argon2id hash", async () => {
    const res = await request(app)
      .post("/api/auth/signup")
      .send({ email: " Ann@Example.com ", password: PASSWORD });
    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe("ann@example.com");
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/docchat_sid=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);

    const [row] = await deps.db.select().from(users).where(eq(users.email, "ann@example.com"));
    expect(row?.passwordHash.startsWith("$argon2id$")).toBe(true);
    const [s] = await deps.db.select().from(sessions);
    expect(s?.id).toMatch(/^[0-9a-f]{64}$/);
    expect(cookie).not.toContain(s?.id);
  });

  it("rejects a duplicate email and weak passwords", async () => {
    await signUp(app, "ann@example.com");
    await request(app)
      .post("/api/auth/signup")
      .send({ email: "ann@example.com", password: PASSWORD })
      .expect(409);
    const weak = await request(app)
      .post("/api/auth/signup")
      .send({ email: "bob@example.com", password: "short" });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe("bad_request");
  });

  it("logs in with the right password only, with the same message for unknown emails", async () => {
    await signUp(app, "ann@example.com");
    const wrong = await request(app)
      .post("/api/auth/login")
      .send({ email: "ann@example.com", password: "nope-nope-nope" });
    const unknown = await request(app)
      .post("/api/auth/login")
      .send({ email: "zed@example.com", password: PASSWORD });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);

    const agent = request.agent(app);
    await agent
      .post("/api/auth/login")
      .send({ email: "ANN@example.com", password: PASSWORD })
      .expect(200);
    const me = await agent.get("/api/auth/me").expect(200);
    expect(me.body.user.email).toBe("ann@example.com");
    expect(me.body.usage).toEqual({ documents: 0, questionsToday: 0 });
  });

  it("logout ends the session server-side", async () => {
    const agent = await signUp(app, "ann@example.com");
    await agent.post("/api/auth/logout").expect(204);
    await agent.get("/api/auth/me").expect(401);
    const [{ n } = { n: -1 }] = await deps.db
      .select({ n: sql<number>`count(*)::int` })
      .from(sessions);
    expect(n).toBe(0);
  });

  it("requires a session for /me", async () => {
    await request(app).get("/api/auth/me").expect(401);
    await request(app).get("/api/auth/me").set("Cookie", "docchat_sid=forged").expect(401);
  });

  it("deletes the account only with the password, and removes the user row", async () => {
    const agent = await signUp(app, "ann@example.com");
    await agent.delete("/api/auth/me").send({ password: "wrong-password" }).expect(403);
    await agent.delete("/api/auth/me").send({ password: PASSWORD }).expect(204);
    await agent.get("/api/auth/me").expect(401);
    expect(await deps.db.select().from(users)).toHaveLength(0);
  });

  it("blocks state-changing requests from another origin", async () => {
    const res = await request(app)
      .post("/api/auth/signup")
      .set("Origin", "https://evil.example")
      .send({ email: "ann@example.com", password: PASSWORD });
    expect(res.status).toBe(403);
  });
});

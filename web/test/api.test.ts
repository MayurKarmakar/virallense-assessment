import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ApiError, api } from "@/lib/api";

function respond(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(body === null ? null : JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        }),
      ),
    ),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api()", () => {
  it("parses a good response with the schema", async () => {
    respond(200, { ok: true });
    await expect(api("/health", z.object({ ok: z.boolean() }))).resolves.toEqual({ ok: true });
  });

  it("maps field errors from the server onto the thrown error", async () => {
    respond(400, {
      error: {
        code: "bad_request",
        message: "Check the form.",
        details: { fields: [{ path: "password", message: "Use at least 10 characters." }] },
      },
    });
    const err = await api("/auth/signup", z.object({}), { json: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).fields).toEqual([
      { path: "password", message: "Use at least 10 characters." },
    ]);
  });

  it("rejects a response that does not match the contract", async () => {
    respond(200, { ok: "yes" });
    const err = await api("/health", z.object({ ok: z.boolean() })).catch((e: unknown) => e);
    expect((err as ApiError).code).toBe("bad_response");
  });

  it("gives a friendly message when the server is down behind the proxy", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("bad gateway", { status: 502 }))),
    );
    const err = await api("/health", z.object({})).catch((e: unknown) => e);
    expect((err as ApiError).message).toMatch(/unavailable/i);
  });

  it("reports a network failure as such", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    const err = await api("/health", z.object({})).catch((e: unknown) => e);
    expect((err as ApiError).code).toBe("network");
  });
});

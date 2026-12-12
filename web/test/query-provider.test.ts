import { describe, expect, it } from "vitest";
import { redirectOnUnauthorized } from "@/components/providers/query-provider";

describe("redirect on an unauthorised query", () => {
  it("leaves new visitors on the signup and login pages", () => {
    expect(redirectOnUnauthorized("/signup")).toBeNull();
    expect(redirectOnUnauthorized("/login")).toBeNull();
  });

  it("sends an expired session elsewhere to login", () => {
    expect(redirectOnUnauthorized("/chat")).toBe("/login");
    expect(redirectOnUnauthorized("/documents")).toBe("/login");
    expect(redirectOnUnauthorized("/signups-report")).toBe("/login");
  });
});

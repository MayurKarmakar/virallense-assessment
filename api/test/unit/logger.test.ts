import { Writable } from "node:stream";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { safeError } from "../../src/lib/logger.ts";

describe("log safety", () => {
  it("strips query parameters and quoted values from errors", () => {
    const err = new Error(
      'Failed query: insert into "chunks" ("content") values ($1)\nparams: The secret salary table',
    );
    err.cause = Object.assign(new Error('value too long for "The secret salary table"'), {
      code: "22001",
    });
    const out = JSON.stringify(safeError(err));
    expect(out).toContain("Failed query: insert into");
    expect(out).toContain("22001");
    expect(out).not.toContain("secret salary");
  });

  it("keeps no message text that quotes user content", () => {
    const out = JSON.stringify(
      safeError(new Error('Unexpected token in "Quarterly revenue was 4.2m"')),
    );
    expect(out).not.toContain("Quarterly revenue");
  });

  it("redacts content-bearing fields when used as the err serializer", () => {
    let line = "";
    const log = pino(
      {
        serializers: { err: safeError },
        redact: { paths: ["question", "*.content"], censor: "[redacted]" },
      },
      new Writable({
        write(chunk: Buffer, _enc, cb) {
          line += chunk.toString();
          cb();
        },
      }),
    );
    log.error(
      {
        err: new Error("Failed query: select 1\nparams: private text"),
        question: "what is my pay?",
        chunk: { content: "salary" },
      },
      "x",
    );
    expect(line).not.toMatch(/private text|what is my pay|salary/);
  });
});

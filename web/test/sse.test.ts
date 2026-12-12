import { describe, expect, it } from "vitest";
import { SseParser, toAskEvents } from "@/lib/sse";
import { message } from "./fixtures";

describe("SseParser", () => {
  it("returns complete events and ignores comment pings", () => {
    const p = new SseParser();
    const out = p.push(': ping\n\ndata: {"type":"stage","stage":"searching","documents":4}\n\n');
    expect(out).toEqual([{ type: "stage", stage: "searching", documents: 4 }]);
  });

  it("keeps a partial event until the rest arrives, even split mid-JSON", () => {
    const p = new SseParser();
    expect(p.push('data: {"type":"stage",')).toEqual([]);
    expect(p.push('"stage":"verifying"}\n')).toEqual([]);
    expect(p.push("\n")).toEqual([{ type: "stage", stage: "verifying" }]);
  });

  it("handles several events in one chunk and CRLF line endings", () => {
    const p = new SseParser();
    const out = p.push(
      'data: {"type":"stage","stage":"reranking"}\r\n\r\ndata: {"type":"stage","stage":"generating"}\r\n\r\n',
    );
    expect(out).toHaveLength(2);
  });

  it("skips malformed JSON without losing the next event", () => {
    const p = new SseParser();
    const out = p.push('data: {oops\n\ndata: {"type":"stage","stage":"verifying"}\n\n');
    expect(out).toEqual([{ type: "stage", stage: "verifying" }]);
  });
});

describe("toAskEvents", () => {
  it("accepts events that match the shared schema and drops the rest", () => {
    const answer = { type: "answer", message: message() };
    const events = toAskEvents([
      answer,
      { type: "stage", stage: "not-a-stage" },
      { type: "error", code: "llm_unavailable", message: "Down" },
      "garbage",
    ]);
    expect(events.map((e) => e.type)).toEqual(["answer", "error"]);
  });
});

import { describe, expect, it } from "vitest";
import type { Block } from "../../src/modules/ingestion/blocks.ts";
import {
  chunkBlocks,
  DEFAULT_CHUNKING,
  splitSentences,
} from "../../src/modules/ingestion/chunker.ts";

const para = (text: string, page: number | null = 1): Block => ({ kind: "paragraph", text, page });
const heading = (text: string, level: number, page: number | null = 1): Block => ({
  kind: "heading",
  text,
  level,
  page,
});
const sentence = (i: number) =>
  `Sentence number ${String(i)} explains one more detail about the topic.`;

describe("chunker", () => {
  it("tracks the heading path and keeps headings inside the chunk text", () => {
    const chunks = chunkBlocks([
      heading("Handbook", 1),
      heading("Leave", 2),
      para("Staff get 25 days of leave a year."),
    ]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.headingPath).toBe("Handbook › Leave");
    expect(chunks[0]?.content).toContain("## Leave");
  });

  it("starts a new chunk at a heading once the current chunk has enough text", () => {
    const long = Array.from({ length: 8 }, (_, i) => sentence(i)).join(" ");
    const chunks = chunkBlocks([
      heading("A", 1),
      para(long),
      heading("B", 1),
      para("Short text under B."),
    ]);
    expect(chunks.map((c) => c.headingPath)).toEqual(["A", "B"]);
  });

  it("splits long sections near the target size with sentence overlap", () => {
    const text = Array.from({ length: 60 }, (_, i) => sentence(i)).join(" ");
    const chunks = chunkBlocks([para(text, 3)], {
      targetChars: 500,
      maxChars: 700,
      minChars: 100,
      overlapChars: 120,
    });
    expect(chunks.length).toBeGreaterThan(4);
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(700 + 130);
      expect(c.pageStart).toBe(3);
    }
    // Overlap: each chunk after the first starts with a sentence from the end of the previous one.
    const second = chunks[1]?.content ?? "";
    const firstSentence = splitSentences(second)[0] ?? "";
    expect(chunks[0]?.content).toContain(firstSentence);
  });

  it("keeps a short lead-in with its table as a caption", () => {
    const chunks = chunkBlocks([
      para("Fees for 2026 are listed below:"),
      {
        kind: "table",
        rows: [
          ["Item", "Fee"],
          ["Late payment", "€25"],
        ],
        page: 1,
      },
    ]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.kind).toBe("table");
    expect(chunks[0]?.content).toBe(
      "Fees for 2026 are listed below:\n\n| Item | Fee |\n| --- | --- |\n| Late payment | €25 |",
    );
  });

  it("splits sentences without breaking on decimals or abbreviations followed by lowercase", () => {
    expect(splitSentences("The fee is 2.5 per cent. It rises e.g. in May. Done!")).toEqual([
      "The fee is 2.5 per cent.",
      "It rises e.g. in May.",
      "Done!",
    ]);
  });

  it("produces nothing for empty input", () => {
    expect(chunkBlocks([])).toEqual([]);
  });
});

describe("chunk size ceiling", () => {
  const long = (n: number) =>
    Array.from(
      { length: n },
      (_, i) => `Sentence ${String(i)} says something about the plan.`,
    ).join(" ");

  it("keeps every chunk under maxChars, including a long row and a long caption", () => {
    const chunks = chunkBlocks([
      { kind: "heading", text: "Fees", level: 1, page: 1 },
      { kind: "paragraph", text: long(5), page: 1 },
      { kind: "paragraph", text: long(60), page: 1 },
      { kind: "paragraph", text: long(9), page: 2 },
      {
        kind: "table",
        rows: [
          ["Service", "Treatment"],
          ["Short", "Exempt."],
          ["Long", long(50)],
          ["After", "Taxable."],
        ],
        page: 2,
      },
    ]);
    expect(Math.max(...chunks.map((c) => c.content.length))).toBeLessThanOrEqual(
      DEFAULT_CHUNKING.maxChars,
    );
    const longRow = chunks.filter(
      (c) => c.kind === "table" && c.content.includes("says something"),
    );
    expect(longRow.length).toBeGreaterThan(1);
    for (const c of longRow) expect(c.content.startsWith("| Service | Treatment |")).toBe(true);
    expect(chunks.some((c) => c.content.includes("| After | Taxable. |"))).toBe(true);
  });
});

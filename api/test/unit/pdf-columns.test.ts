import { describe, expect, it } from "vitest";
import { chunkBlocks } from "../../src/modules/ingestion/chunker.ts";
import { parsePdf } from "../../src/modules/ingestion/parsers/pdf.ts";
import {
  findGutters,
  type Line,
  mergeContinuedParagraphs,
  readingGroups,
} from "../../src/modules/ingestion/parsers/pdf-layout.ts";
import { makePdf } from "../fixtures/make-pdf.ts";

// Column text: each line ~40 characters, about 200pt wide at 10pt Helvetica.
const LEFT = [
  "The left column opens the article and it",
  "keeps going for a good while so that the",
  "reader has a full paragraph to follow on",
  "before the text continues further down,",
  "where the left column finally comes to a",
  "stop with the closing words of the first",
  "column, ending its paragraph right here.",
  "A second left paragraph then begins with",
  "more words that stay inside this column.",
  "It ends here, still inside the column.",
];
const RIGHT = [
  "The right column carries on the article",
  "with its own sentences that must not be",
  "mixed into the left column by a reader",
  "that goes across the page line by line,",
  "which is what happens when both columns",
  "share the same baselines on the page and",
  "the parser joins them into single lines.",
  "This last right paragraph is kept apart",
  "and is still part of the second column.",
  "It finishes the page on the right side.",
];

describe("multi-column PDF pages", () => {
  it("reads each column top to bottom instead of across the page", async () => {
    const pdf = await makePdf({
      pages: [{ items: [{ kind: "columns", left: LEFT, right: RIGHT }] }],
    });
    const parsed = await parsePdf(pdf, { maxPages: 10 });
    const text = chunkBlocks(parsed.blocks)
      .map((c) => c.content)
      .join("\n");
    expect(text).toContain(
      "The left column opens the article and it keeps going for a good while so that the reader",
    );
    expect(text).toContain("The right column carries on the article with its own sentences");
    expect(text.indexOf("It ends here, still inside the column.")).toBeLessThan(
      text.indexOf("The right column carries on"),
    );
    expect(parsed.blocks.some((b) => b.kind === "table")).toBe(false);
  });
});

const seg = (x0: number, x1: number, text: string) => ({ x0, x1, text });
const line = (y: number, ...segments: ReturnType<typeof seg>[]): Line => ({
  y,
  size: 10,
  segments,
  text: segments.map((s) => s.text).join(" "),
});
const prose = (n: number) => `prose line number ${String(n)} that fills the column width`;
// Ten lines of two-column prose: left 72-290, right 310-526.
const proseLines = (top: number) =>
  Array.from({ length: 10 }, (_, i) =>
    line(top - i * 13, seg(72, 290, `L ${prose(i)}`), seg(310, 526, `R ${prose(i)}`)),
  );

describe("readingGroups", () => {
  it("finds the gutter between two prose columns", () => {
    const gutters = findGutters(proseLines(700), 10);
    expect(gutters).toHaveLength(1);
    const [g0 = 0, g1 = 0] = gutters[0] ?? [];
    expect(g0).toBeLessThanOrEqual(292);
    expect(g1).toBeGreaterThanOrEqual(309);
  });

  it("finds no gutter in a table: its column gaps separate short cells, not prose", () => {
    const table = Array.from({ length: 12 }, (_, i) =>
      line(
        700 - i * 13,
        seg(72, 140, `Plan ${String(i)}`),
        seg(300, 340, "Region"),
        seg(480, 526, "100.00"),
      ),
    );
    expect(findGutters(table, 10)).toEqual([]);
  });

  it("keeps a full-width table whole when its column gap lines up with the gutter", () => {
    const table = [
      line(
        560,
        seg(72, 120, "System"),
        seg(200, 240, "MNLI"),
        seg(320, 360, "CoLA"),
        seg(450, 500, "Average"),
      ),
      line(
        546,
        seg(72, 120, "BERT"),
        seg(200, 240, "84.6"),
        seg(320, 360, "52.1"),
        seg(450, 500, "79.6"),
      ),
      line(
        532,
        seg(72, 120, "GPT"),
        seg(200, 240, "82.1"),
        seg(320, 360, "45.4"),
        seg(450, 500, "75.1"),
      ),
    ];
    const groups = readingGroups([...proseLines(700), ...table], 10);
    // left column, right column, then the table as one group with its rows intact.
    expect(groups).toHaveLength(3);
    expect(groups[2]?.map((l) => l.segments.length)).toEqual([4, 4, 4]);
  });

  it("keeps two side-by-side tables apart: the right one's rows start with a label", () => {
    const tables = [
      line(
        560,
        seg(72, 120, "System"),
        seg(200, 240, "Dev"),
        seg(320, 360, "System"),
        seg(450, 500, "Dev"),
      ),
      line(
        546,
        seg(72, 120, "BERT"),
        seg(200, 240, "84.6"),
        seg(320, 360, "ELMo"),
        seg(450, 500, "59.1"),
      ),
      line(
        532,
        seg(72, 120, "GPT"),
        seg(200, 240, "82.1"),
        seg(320, 360, "GloVe"),
        seg(450, 500, "51.9"),
      ),
    ];
    const groups = readingGroups([...proseLines(700), ...tables], 10);
    const left = groups[0]?.map((l) => l.text) ?? [];
    expect(left.slice(-3)).toEqual(["System Dev", "BERT 84.6", "GPT 82.1"]);
  });
});

describe("mergeContinuedParagraphs", () => {
  it("joins a paragraph cut mid-sentence and repairs the hyphenated word", () => {
    const merged = mergeContinuedParagraphs([
      { kind: "paragraph", text: "The model uses bidirec-", page: 2 },
      { kind: "paragraph", text: "tional context in every layer.", page: 2 },
      { kind: "paragraph", text: "A new paragraph starts here.", page: 2 },
    ]);
    expect(merged.map((b) => (b.kind === "paragraph" ? b.text : ""))).toEqual([
      "The model uses bidirectional context in every layer.",
      "A new paragraph starts here.",
    ]);
  });
});

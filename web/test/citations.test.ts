import { describe, expect, it } from "vitest";
import { highlightQuote, pageLabel, splitAnswer, trustLine } from "@/lib/citations";
import { citation } from "./fixtures";

describe("splitAnswer", () => {
  it("turns [n] markers into citation segments and keeps the text between", () => {
    const c1 = citation({ marker: 1 });
    const c2 = citation({ marker: 2, documentTitle: "Handbook.docx" });
    const segs = splitAnswer("Five days [1][2]. Also remote work [2].", [c1, c2]);
    expect(segs.map((s) => (s.type === "text" ? s.text : `#${String(s.marker)}`))).toEqual([
      "Five days ",
      "#1",
      "#2",
      ". Also remote work ",
      "#2",
      ".",
    ]);
  });

  it("leaves a marker as plain text when no citation matches it", () => {
    const segs = splitAnswer("See [7] and [1].", [citation({ marker: 1 })]);
    expect(segs[0]).toEqual({ type: "text", text: "See [7] and " });
    expect(segs[1]).toMatchObject({ type: "cite", marker: 1 });
  });

  it("ignores closest-passage entries (marker 0) and plain brackets", () => {
    const segs = splitAnswer("Array [0] is fine.", [citation({ marker: 0, kind: "closest" })]);
    expect(segs).toEqual([{ type: "text", text: "Array [0] is fine." }]);
  });
});

describe("highlightQuote", () => {
  const passage = "Employees receive\n  up to five days of leave per year. Unused days lapse.";

  it("matches across line breaks and repeated spaces", () => {
    const parts = highlightQuote(passage, "up to five days of leave");
    expect(parts.filter((p) => p.highlight).map((p) => p.text)).toEqual([
      "up to five days of leave",
    ]);
    expect(parts.map((p) => p.text).join("")).toBe(passage);
  });

  it("highlights each piece of a quote joined with an ellipsis", () => {
    const parts = highlightQuote(passage, "up to five days … Unused days lapse");
    expect(parts.filter((p) => p.highlight).map((p) => p.text)).toEqual([
      "up to five days",
      "Unused days lapse",
    ]);
  });

  it("falls back to a case-insensitive match", () => {
    const parts = highlightQuote(passage, "UP TO FIVE DAYS");
    expect(parts.find((p) => p.highlight)?.text).toBe("up to five days");
  });

  it("returns the whole passage unhighlighted when the quote is not found", () => {
    expect(highlightQuote(passage, "ten weeks")).toEqual([{ text: passage, highlight: false }]);
  });
});

describe("pageLabel and trustLine", () => {
  it("formats single pages, ranges and missing pages", () => {
    expect(pageLabel({ pageStart: 4, pageEnd: 4 })).toBe("p. 4");
    expect(pageLabel({ pageStart: 4, pageEnd: 6 })).toBe("pp. 4–6");
    expect(pageLabel({ pageStart: null, pageEnd: null })).toBeNull();
  });

  it("names the version, document and page for one source", () => {
    expect(trustLine([citation()])).toBe("Answered from v3 of Policy.pdf, p. 4");
  });

  it("groups pages of the same version and lists several documents", () => {
    const docId = "00000000-0000-4000-8000-0000000000aa";
    const line = trustLine([
      citation({ documentId: docId, pageStart: 4, pageEnd: 4 }),
      citation({ marker: 2, documentId: docId, pageStart: 9, pageEnd: 9 }),
      citation({
        marker: 3,
        documentTitle: "Handbook.docx",
        versionNumber: 1,
        pageStart: null,
        pageEnd: null,
      }),
    ]);
    expect(line).toBe("Answered from 2 sources: v3 of Policy.pdf, p. 4, p. 9; v1 of Handbook.docx");
  });

  it("says nothing for closest-only results", () => {
    expect(trustLine([citation({ kind: "closest", marker: 0 })])).toBeNull();
  });
});

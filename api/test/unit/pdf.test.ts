import { describe, expect, it } from "vitest";
import { chunkBlocks } from "../../src/modules/ingestion/chunker.ts";
import { parsePdf } from "../../src/modules/ingestion/parsers/pdf.ts";
import { joinLines, runsToLines } from "../../src/modules/ingestion/parsers/pdf-layout.ts";
import { makePdf } from "../fixtures/make-pdf.ts";

const rows = (n: number, start = 1) =>
  Array.from({ length: n }, (_, i) => [
    `Plan ${String(start + i)}`,
    `Region ${String((i % 3) + 1)}`,
    `${String(100 + i * 7)}.00`,
  ]);

async function samplePdf() {
  return makePdf({
    footer: "Acme Corp confidential - page {n}",
    pages: [
      {
        items: [
          { kind: "heading", text: "Pricing Policy 2026", size: 20 },
          {
            kind: "para",
            lines: [
              "This policy sets the monthly price of each plan.",
              "Prices are in euros and ex-",
              "clude VAT.",
            ],
          },
          { kind: "heading", text: "Monthly prices", size: 14 },
          {
            kind: "table",
            rows: [["Plan", "Region", "Price"], ...rows(30)],
            colX: [72, 240, 400],
            align: ["left", "left", "right"],
          },
        ],
      },
      {
        items: [
          {
            kind: "table",
            rows: [["Plan", "Region", "Price"], ...rows(8, 31)],
            colX: [72, 240, 400],
            align: ["left", "left", "right"],
          },
          { kind: "heading", text: "Refunds", size: 14 },
          { kind: "para", lines: ["Refunds are paid within 14 days of a cancellation request."] },
        ],
      },
      { items: [] },
    ],
  });
}

describe("PDF parsing", () => {
  it("rebuilds headings, paragraphs and tables, and drops running footers", async () => {
    const parsed = await parsePdf(await samplePdf(), { maxPages: 100 });
    expect(parsed.pageCount).toBe(3);
    expect(parsed.pagesWithoutText).toEqual([3]);

    const headings = parsed.blocks.flatMap((b) =>
      b.kind === "heading" ? [[b.text, b.level]] : [],
    );
    expect(headings).toEqual([
      ["Pricing Policy 2026", 1],
      ["Monthly prices", 2],
      ["Refunds", 2],
    ]);
    const para = parsed.blocks.find((b) => b.kind === "paragraph");
    expect(para?.kind === "paragraph" && para.text).toBe(
      "This policy sets the monthly price of each plan. Prices are in euros and exclude VAT.",
    );
    const tables = parsed.blocks.filter((b) => b.kind === "table");
    expect(tables).toHaveLength(2);
    const first = tables[0];
    expect(first?.kind === "table" && first.rows[0]).toEqual(["Plan", "Region", "Price"]);
    expect(first?.kind === "table" && first.rows[5]).toEqual(["Plan 5", "Region 2", "128.00"]);
    expect(JSON.stringify(parsed.blocks)).not.toContain("confidential");
  });

  it("keeps table rows whole across chunks and repeats the header when a table is split", async () => {
    const parsed = await parsePdf(await samplePdf(), { maxPages: 100 });
    const chunks = chunkBlocks(parsed.blocks, {
      targetChars: 400,
      maxChars: 500,
      minChars: 100,
      overlapChars: 80,
    });
    const tableChunks = chunks.filter((c) => c.kind === "table");
    expect(tableChunks.length).toBeGreaterThan(2);
    for (const c of tableChunks) {
      expect(c.content).toContain("| Plan | Region | Price |");
      for (const line of c.content.split("\n").filter((l) => /^\| Plan \d/.test(l))) {
        expect(line).toMatch(/^\| Plan \d+ \| Region \d \| \d+\.00 \|$/);
      }
      expect(c.headingPath).toBe("Pricing Policy 2026 › Monthly prices");
    }
    // The table continues onto page 2: stitched, header not duplicated as a data row, all 38 rows present.
    const all = tableChunks.map((c) => c.content).join("\n");
    for (let i = 1; i <= 38; i++) expect(all).toContain(`| Plan ${String(i)} |`);
    expect(tableChunks.at(-1)?.pageEnd).toBe(2);
    const refunds = chunks.find((c) => c.content.includes("Refunds are paid"));
    expect(refunds?.headingPath).toBe("Pricing Policy 2026 › Refunds");
    expect(refunds?.pageStart).toBe(2);
  });

  it("drops a running footer even in a two-page document", async () => {
    const pdf = await makePdf({
      footer: "Acme - page {n}",
      pages: [
        { items: [{ kind: "para", lines: ["First page text."] }] },
        { items: [{ kind: "para", lines: ["Second page text."] }] },
      ],
    });
    const parsed = await parsePdf(pdf, { maxPages: 10 });
    expect(JSON.stringify(parsed.blocks)).not.toContain("Acme");
    expect(parsed.blocks).toHaveLength(2);
  });

  it("enforces the page limit and rejects non-PDF bytes with a readable reason", async () => {
    await expect(parsePdf(await samplePdf(), { maxPages: 2 })).rejects.toThrow(
      /3 pages. The limit is 2/,
    );
    await expect(parsePdf(Buffer.from("%PDF-1.7 nonsense"), { maxPages: 10 })).rejects.toThrow(
      /could not be read/,
    );
  });
});

describe("line reconstruction", () => {
  it("groups runs on a baseline and splits columns at wide gaps", () => {
    const lines = runsToLines([
      { str: "Total", x: 72, y: 500, width: 25, fontSize: 10 },
      { str: "due", x: 100, y: 500.4, width: 16, fontSize: 10 },
      { str: "1,250.00", x: 400, y: 500, width: 40, fontSize: 10 },
      { str: "Next", x: 72, y: 486, width: 22, fontSize: 10 },
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]?.segments.map((s) => s.text)).toEqual(["Total due", "1,250.00"]);
    expect(lines[1]?.text).toBe("Next");
  });

  it("repairs words hyphenated across lines but keeps real hyphens", () => {
    expect(joinLines(["the agree-", "ment ends"])).toBe("the agreement ends");
    expect(joinLines(["a well-", "Known case"])).toBe("a well- Known case");
  });
});

import { extractTextItems, getDocumentProxy } from "unpdf";
import { type Block, IngestError, type ParsedDocument } from "../blocks.ts";
import {
  findRunningLines,
  fontProfile,
  isMarginNoise,
  type Line,
  linesToBlocks,
  mergeContinuedParagraphs,
  readingGroups,
  runsToLines,
} from "./pdf-layout.ts";

const MIN_TEXT_CHARS_PER_PAGE = 20;
const PAGE_BATCH = 20;

export async function parsePdf(
  bytes: Buffer,
  opts: { maxPages: number; onProgress?: (fraction: number) => Promise<void> },
): Promise<ParsedDocument> {
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "PasswordException")
      throw new IngestError(
        "This PDF is password-protected. Remove the password and upload it again.",
      );
    throw new IngestError("This file could not be read as a PDF. It may be damaged.");
  }
  try {
    const pageCount = pdf.numPages;
    if (pageCount > opts.maxPages) {
      throw new IngestError(
        `This PDF has ${pageCount} pages. The limit is ${opts.maxPages} pages per document.`,
      );
    }

    const pages: { lines: Line[]; height: number; number: number }[] = [];
    for (let start = 1; start <= pageCount; start += PAGE_BATCH) {
      const numbers = Array.from(
        { length: Math.min(PAGE_BATCH, pageCount - start + 1) },
        (_, i) => start + i,
      );
      const { items } = await extractTextItems(pdf, { pages: numbers });
      for (const [i, pageItems] of items.entries()) {
        const number = numbers[i] ?? start + i;
        const page = await pdf.getPage(number);
        const [, y0 = 0, , y1 = 792] = page.view;
        pages.push({
          number,
          height: y1 - y0,
          lines: runsToLines(
            pageItems.map((it) => ({
              str: it.str,
              x: it.x,
              y: it.y - y0,
              width: it.width,
              fontSize: it.fontSize,
            })),
          ),
        });
      }
      await opts.onProgress?.(Math.min(1, (start + numbers.length - 1) / pageCount));
    }

    const running = findRunningLines(pages);
    const pagesWithoutText: number[] = [];
    const cleaned = pages.map((p) => {
      const lines = p.lines.filter((l) => !isMarginNoise(l, p.height, running));
      const chars = lines.reduce((s, l) => s + l.text.replace(/\s/g, "").length, 0);
      if (chars < MIN_TEXT_CHARS_PER_PAGE) pagesWithoutText.push(p.number);
      return { ...p, lines };
    });

    const { bodySize, headingLevel } = fontProfile(cleaned.flatMap((p) => p.lines));
    const blocks: Block[] = mergeContinuedParagraphs(
      cleaned.flatMap((p) =>
        readingGroups(p.lines, bodySize).flatMap((group) =>
          linesToBlocks(group, p.number, bodySize, headingLevel),
        ),
      ),
    );
    return { blocks, pageCount, pagesWithoutText };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

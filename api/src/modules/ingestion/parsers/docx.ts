import mammoth from "mammoth";
import { HTMLElement, parse as parseHtml } from "node-html-parser";
import { type Block, IngestError, type ParsedDocument } from "../blocks.ts";

/** DOCX → HTML (mammoth keeps headings, lists and tables) → blocks. Word files have no fixed pages. */
export async function parseDocx(bytes: Buffer): Promise<ParsedDocument> {
  let html: string;
  try {
    html = (await mammoth.convertToHtml({ buffer: bytes })).value;
  } catch {
    throw new IngestError("This file could not be read as a Word document. It may be damaged.");
  }
  const blocks: Block[] = [];
  walk(parseHtml(html), blocks);
  return { blocks, pageCount: null, pagesWithoutText: [] };
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

function walk(node: HTMLElement, out: Block[]) {
  for (const child of node.childNodes) {
    if (!(child instanceof HTMLElement)) continue;
    const el = child;
    const tag = el.tagName.toLowerCase();
    const heading = /^h([1-6])$/.exec(tag);
    if (heading) {
      const text = clean(el.textContent);
      if (text) out.push({ kind: "heading", text, level: Number(heading[1]), page: null });
    } else if (tag === "p") {
      const text = clean(el.textContent);
      if (text) out.push({ kind: "paragraph", text, page: null });
    } else if (tag === "ul" || tag === "ol") {
      el.querySelectorAll("li").forEach((li, i) => {
        const text = clean(li.textContent);
        if (text)
          out.push({
            kind: "paragraph",
            text: `${tag === "ol" ? `${String(i + 1)}.` : "-"} ${text}`,
            page: null,
          });
      });
    } else if (tag === "table") {
      const rows = el
        .querySelectorAll("tr")
        .map((tr) => tr.querySelectorAll("td,th").map((c) => clean(c.textContent)))
        .filter((r) => r.some(Boolean));
      if (rows.length) out.push({ kind: "table", rows, page: null });
    } else {
      walk(el, out);
    }
  }
}

import type { Block, ParsedDocument } from "../blocks.ts";

const TABLE_LINE = /^\s*\|.*\|\s*$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** Markdown: ATX headings, pipe tables, fenced code kept whole, blank-line separated paragraphs. */
export function parseMarkdown(source: string): ParsedDocument {
  const blocks: Block[] = [];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    const text = para.join(" ").replace(/\s+/g, " ").trim();
    if (text) blocks.push({ kind: "paragraph", text, page: null });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading?.[1] && heading[2]) {
      flush();
      blocks.push({ kind: "heading", text: heading[2], level: heading[1].length, page: null });
      continue;
    }
    if (/^\s*(```|~~~)/.test(line)) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !/^\s*(```|~~~)/.test(lines[i] ?? ""); i++)
        code.push(lines[i] ?? "");
      if (code.join("").trim())
        blocks.push({ kind: "paragraph", text: code.join("\n"), page: null });
      continue;
    }
    if (TABLE_LINE.test(line)) {
      flush();
      const rows: string[][] = [];
      for (; i < lines.length && TABLE_LINE.test(lines[i] ?? ""); i++) {
        const row = lines[i] ?? "";
        if (TABLE_SEPARATOR.test(row)) continue;
        rows.push(
          row
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((c) => c.trim()),
        );
      }
      i--;
      if (rows.length) blocks.push({ kind: "table", rows, page: null });
      continue;
    }
    if (!line.trim() || /^\s*([-*+]|\d+[.)])\s/.test(line)) flush();
    if (line.trim()) para.push(line.trim());
  }
  flush();
  return { blocks, pageCount: null, pagesWithoutText: [] };
}

/** Plain text: blank-line separated paragraphs. */
export function parsePlainText(source: string): ParsedDocument {
  const blocks: Block[] = source
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((text) => ({ kind: "paragraph" as const, text, page: null }));
  return { blocks, pageCount: null, pagesWithoutText: [] };
}

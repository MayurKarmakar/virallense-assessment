import type { Block } from "./blocks.ts";

export interface ChunkDraft {
  ordinal: number;
  kind: "text" | "table";
  content: string;
  headingPath: string | null;
  pageStart: number | null;
  pageEnd: number | null;
}

export interface ChunkOptions {
  /** Aim for this many characters per text chunk (~300 tokens; the embedding model reads up to 512). */
  targetChars: number;
  /** Hard ceiling, except for a single table row, which is never split. */
  maxChars: number;
  /** A heading only starts a new chunk once the current one has at least this much text. */
  minChars: number;
  /** Text carried into the next chunk when a long section is split, so sentences keep their context. */
  overlapChars: number;
}

export const DEFAULT_CHUNKING: ChunkOptions = {
  targetChars: 1100,
  maxChars: 1500,
  minChars: 300,
  overlapChars: 200,
};

interface Piece {
  text: string;
  page: number | null;
}

const SENTENCE_BREAK = /(?<=[.!?…])\s+(?=["'“(]?[\p{Lu}\p{N}])/u;

export function splitSentences(text: string): string[] {
  return text.split(SENTENCE_BREAK).filter(Boolean);
}

/** Break an over-long paragraph at sentence boundaries, and an over-long sentence at word boundaries. */
function splitLong(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let cur = "";
  for (const sentence of splitSentences(text)) {
    const parts = sentence.length <= max ? [sentence] : hardWrap(sentence, max);
    for (const part of parts) {
      if (cur && cur.length + 1 + part.length > max) {
        out.push(cur);
        cur = part;
      } else {
        cur = cur ? `${cur} ${part}` : part;
      }
    }
  }
  if (cur) out.push(cur);
  return out;
}

function hardWrap(text: string, max: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const word of text.split(/\s+/)) {
    if (cur && cur.length + 1 + word.length > max) {
      out.push(cur);
      cur = word;
    } else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) out.push(cur);
  return out;
}

const cell = (s: string) => s.replace(/\|/g, "/").replace(/\s+/g, " ").trim();
export const renderRow = (row: string[]) => `| ${row.map(cell).join(" | ")} |`;
const separator = (n: number) => `|${" --- |".repeat(n)}`;

const sameRow = (a: string[] | undefined, b: string[] | undefined) =>
  !!a &&
  !!b &&
  a.length === b.length &&
  a.every((c, i) => cell(c).toLowerCase() === cell(b[i] ?? "").toLowerCase());

/**
 * Tables that continue onto the next page arrive as separate blocks. Stitch them back together
 * when the column count matches, dropping a header row that the PDF repeated.
 */
export function mergeContinuedTables(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const block of blocks) {
    const prev = out.at(-1);
    if (
      block.kind === "table" &&
      prev?.kind === "table" &&
      prev.page !== null &&
      block.page === (prev.lastPage ?? prev.page) + 1 &&
      prev.rows[0]?.length === block.rows[0]?.length
    ) {
      const rows = sameRow(block.rows[0], prev.rows[0]) ? block.rows.slice(1) : block.rows;
      out[out.length - 1] = {
        kind: "table",
        rows: [...prev.rows, ...rows],
        page: prev.page,
        lastPage: block.page,
      };
      continue;
    }
    out.push(block);
  }
  return out;
}

export function chunkBlocks(input: Block[], opts: ChunkOptions = DEFAULT_CHUNKING): ChunkDraft[] {
  const blocks = mergeContinuedTables(input);
  const chunks: ChunkDraft[] = [];
  const headings: { level: number; text: string }[] = [];
  const path = () => (headings.length ? headings.map((h) => h.text).join(" › ") : null);

  let buf: Piece[] = [];
  let bufPath: string | null = null;
  const bufLen = () => buf.reduce((s, p) => s + p.text.length + 2, 0);

  const emit = (
    kind: "text" | "table",
    content: string,
    pages: (number | null)[],
    headingPath: string | null,
  ) => {
    const known = pages.filter((p): p is number => p !== null);
    chunks.push({
      ordinal: chunks.length,
      kind,
      content,
      headingPath,
      pageStart: known.length ? Math.min(...known) : null,
      pageEnd: known.length ? Math.max(...known) : null,
    });
  };

  const flushText = (withOverlap: boolean) => {
    if (!buf.some((p) => !p.text.startsWith("#"))) {
      // Only headings so far: keep them for the next chunk rather than emitting a heading-only chunk.
      return;
    }
    emit(
      "text",
      buf.map((p) => p.text).join("\n\n"),
      buf.map((p) => p.page),
      bufPath,
    );
    const last = buf.at(-1);
    buf = [];
    bufPath = null;
    if (withOverlap && last && !last.text.startsWith("#")) {
      const tail: string[] = [];
      for (const s of splitSentences(last.text).reverse()) {
        if (tail.join(" ").length + s.length > opts.overlapChars) break;
        tail.unshift(s);
      }
      if (tail.length) {
        buf.push({ text: tail.join(" "), page: last.page });
        bufPath = path();
      }
    }
  };

  const addText = (text: string, page: number | null) => {
    // Pieces of at most targetChars keep every chunk under maxChars: a buffer too short to flush
    // (< minChars) or the overlap carried from the last chunk, plus one piece, still fits.
    for (const part of splitLong(text, opts.targetChars)) {
      if (bufLen() + part.length > opts.targetChars && bufLen() >= opts.minChars) flushText(true);
      if (buf.length === 0) bufPath = path();
      buf.push({ text: part, page });
    }
  };

  const addTable = (rows: string[][], firstPage: number | null, lastPage: number | null) => {
    const [header, ...body] = rows;
    if (!header) return;
    // A short lead-in ("Fees for 2026 are below:") or the section heading stays with its table as a caption.
    if (bufLen() >= opts.minChars) flushText(false);
    const caption = buf.map((p) => p.text).join("\n");
    const captionPages = buf.map((p) => p.page);
    buf = [];
    bufPath = null;
    const head = [renderRow(header), separator(header.length)].join("\n");
    let prefix = caption ? `${caption}\n\n` : "";
    const firstRow = body[0] ? renderRow(body[0]).length : 0;
    if (prefix && prefix.length + head.length + firstRow + 2 > opts.maxChars) {
      // The caption doesn't fit beside the table: give it its own chunk.
      emit("text", caption, captionPages, path());
      prefix = "";
      captionPages.length = 0;
    }
    const tablePath = path();
    let current: string[] = [];
    const state = { first: true };
    const out = () => {
      const pre = state.first ? prefix : "";
      const lines = current.length ? [head, ...current] : [head];
      emit(
        "table",
        `${pre}${lines.join("\n")}`,
        [...(state.first ? captionPages : []), firstPage, lastPage],
        tablePath,
      );
      state.first = false;
      current = [];
    };
    for (const row of body) {
      const line = renderRow(row);
      if (head.length + line.length + 1 > opts.maxChars) {
        // One row longer than a chunk (long text in its cells): finish the current part, then
        // write the row as "Column: value" lines under the header, split at sentence boundaries.
        if (current.length || (state.first && prefix)) out();
        const asText = row
          .map((c, i) => {
            const name = cell(header[i] ?? "");
            return name ? `${name}: ${cell(c)}` : cell(c);
          })
          .filter((s) => s.trim().length > 0)
          .join("\n");
        for (const piece of splitLong(asText, opts.maxChars - head.length - 1))
          emit("table", `${head}\n${piece}`, [firstPage, lastPage], tablePath);
        continue;
      }
      const size =
        (state.first ? prefix.length : 0) +
        head.length +
        current.join("\n").length +
        line.length +
        2;
      if (current.length && size > opts.maxChars) out();
      current.push(line);
    }
    out();
  };

  for (const block of blocks) {
    switch (block.kind) {
      case "heading": {
        if (bufLen() >= opts.minChars) flushText(false);
        while (headings.length && (headings.at(-1)?.level ?? 0) >= block.level) headings.pop();
        headings.push({ level: block.level, text: block.text });
        // The chunk's path is the one in force where its body text starts.
        if (!buf.some((p) => !p.text.startsWith("#"))) bufPath = path();
        buf.push({
          text: `${"#".repeat(Math.min(block.level, 6))} ${block.text}`,
          page: block.page,
        });
        break;
      }
      case "paragraph":
        addText(block.text, block.page);
        break;
      case "table": {
        addTable(block.rows, block.page, block.lastPage ?? block.page);
        break;
      }
    }
  }
  if (buf.some((p) => !p.text.startsWith("#"))) flushText(false);
  else if (buf.length && chunks.length === 0)
    emit(
      "text",
      buf.map((p) => p.text).join("\n\n"),
      buf.map((p) => p.page),
      bufPath,
    );
  return chunks;
}

import type { Block } from "../blocks.ts";

/**
 * Rebuilds reading order and tables from positioned PDF text. PDFs store glyph runs at x/y
 * positions, not paragraphs or tables, so this:
 *  1. groups runs into lines by baseline,
 *  2. splits each line into segments wherever there is a wide horizontal gap,
 *  3. treats runs of consecutive multi-segment lines whose segments line up in columns as a table,
 *  4. marks short lines in a larger font as headings, and joins the rest into paragraphs.
 */

export interface TextRun {
  str: string;
  /** Left edge, PDF units. */
  x: number;
  /** Baseline, PDF units, origin bottom-left (larger is higher on the page). */
  y: number;
  width: number;
  fontSize: number;
}

export interface Segment {
  x0: number;
  x1: number;
  text: string;
}

export interface Line {
  y: number;
  size: number;
  segments: Segment[];
  text: string;
}

const median = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

export function runsToLines(runs: TextRun[]): Line[] {
  const items = runs.filter((r) => r.str.trim().length > 0 && r.fontSize > 0);
  items.sort((a, b) => b.y - a.y || a.x - b.x);

  const groups: TextRun[][] = [];
  for (const item of items) {
    const current = groups.at(-1);
    const ref = current?.[0];
    if (
      current &&
      ref &&
      Math.abs(ref.y - item.y) <= Math.max(1.5, 0.45 * Math.min(ref.fontSize, item.fontSize))
    ) {
      current.push(item);
    } else {
      groups.push([item]);
    }
  }

  return groups.map((group) => {
    group.sort((a, b) => a.x - b.x);
    const size = median(group.map((r) => r.fontSize));
    const segments: Segment[] = [];
    for (const run of group) {
      const last = segments.at(-1);
      const gap = last ? run.x - last.x1 : Infinity;
      if (last && gap < size * 1.1) {
        const needsSpace = gap > size * 0.12 && !/\s$/.test(last.text) && !/^\s/.test(run.str);
        last.text += (needsSpace ? " " : "") + run.str;
        last.x1 = Math.max(last.x1, run.x + run.width);
      } else {
        segments.push({ x0: run.x, x1: run.x + run.width, text: run.str });
      }
    }
    for (const s of segments) s.text = s.text.replace(/\s+/g, " ").trim();
    const kept = segments.filter((s) => s.text.length > 0);
    return {
      y: group.reduce((s, r) => s + r.y, 0) / group.length,
      size,
      segments: kept,
      text: kept.map((s) => s.text).join(" "),
    };
  });
}

/**
 * Page-layout columns. Lines from side-by-side columns often share a baseline, so they arrive as
 * one line with a segment per column; read in that order, the text alternates between columns.
 *
 * A gutter is a vertical strip that (almost) no line's text crosses, with running prose on both
 * sides. The prose test keeps the gaps between a table's columns from being read as page columns:
 * table cells are short, column text is long and fills the column.
 */
export function findGutters(lines: Line[], bodySize: number): [number, number][] {
  const segs = lines.flatMap((l) => l.segments);
  if (lines.length < 8 || segs.length === 0) return [];
  const minX = Math.floor(Math.min(...segs.map((s) => s.x0)));
  const maxX = Math.ceil(Math.max(...segs.map((s) => s.x1)));
  const width = maxX - minX;
  if (width < 200) return [];

  // Full-width lines (titles, abstracts, wide paragraphs) cross every gutter; leave them out.
  const isWide = (l: Line) =>
    l.segments.length === 1 && (l.segments[0]?.x1 ?? 0) - (l.segments[0]?.x0 ?? 0) > 0.6 * width;
  const counted = lines.filter((l) => !isWide(l));
  if (counted.length < 8) return [];

  const cover = new Int32Array(width + 1);
  for (const l of counted)
    for (const s of l.segments)
      for (let x = Math.ceil(s.x0) - minX + 1; x <= Math.floor(s.x1) - minX - 1; x++) {
        if (x >= 0 && x <= width) cover[x] = (cover[x] ?? 0) + 1;
      }

  // A few crossing lines (an author block, a wide table row) don't hide a gutter.
  const allow = Math.floor(counted.length * 0.1);
  const minGap = Math.max(6, bodySize * 0.8);
  const candidates: [number, number][] = [];
  let start = -1;
  for (let x = 0; x <= width + 1; x++) {
    const free = x <= width && (cover[x] ?? 0) <= allow;
    if (free && start < 0) start = x;
    if (!free && start >= 0) {
      const end = x - 1;
      if (end - start + 1 >= minGap && start > 0.1 * width && end < 0.9 * width)
        candidates.push([start + minX, end + minX + 1]);
      start = -1;
    }
  }

  const isProse = (s: Segment) => s.text.length >= 25 && s.x1 - s.x0 >= 0.2 * width;
  return candidates.filter(([g0, g1]) => {
    let left = 0;
    let right = 0;
    for (const l of counted) {
      // Coverage is measured 1pt inside each segment, so edges can sit up to 2pt into the gap.
      const before = l.segments.filter((s) => s.x1 <= g0 + 2).at(-1);
      const after = l.segments.find((s) => s.x0 >= g1 - 2);
      if (before && isProse(before)) left++;
      if (after && isProse(after)) right++;
    }
    return left >= 5 && right >= 5 && left + right >= 0.5 * counted.length;
  });
}

/**
 * Splits a page's lines into groups in reading order. Without columns the page is one group.
 * With columns, the page is read in bands: each column of a band top to bottom, left column
 * first; a line that spans a gutter (a title, a full-width table) ends the band and is read in
 * its place.
 */
export function readingGroups(lines: Line[], bodySize: number): Line[][] {
  const gutters = findGutters(lines, bodySize);
  if (gutters.length === 0) return [lines];

  const columnOf = (s: Segment) => {
    const mid = (s.x0 + s.x1) / 2;
    return gutters.filter(([g0]) => g0 < mid).length;
  };
  const segs = lines.flatMap((l) => l.segments);
  const width = Math.max(...segs.map((s) => s.x1)) - Math.min(...segs.map((s) => s.x0));
  const isProse = (s: Segment) => s.text.length >= 25 && s.x1 - s.x0 >= 0.2 * width;
  const crosses = (l: Line) =>
    l.segments.some((s) => gutters.some(([g0, g1]) => s.x0 < g0 - 1 && s.x1 > g1 + 1));
  // First cell right of a gutter, for a row of short cells that has cells on both sides of it.
  const rightOfGutter = (l: Line) => {
    if (l.segments.length < 3 || l.segments.some(isProse)) return undefined;
    for (const [g0, g1] of gutters) {
      const after = l.segments.find((s) => s.x0 >= g1 - 2);
      if (after && l.segments.some((s) => s.x1 <= g0 + 2)) return after;
    }
    return undefined;
  };
  // A full-width table whose own column gap lines up with the gutter must stay whole, but two
  // tables side by side (one per column) must not be merged. Tell them apart by the cells just
  // right of the gutter: numbers continue a row; a text label starts the second table's row.
  const NUMERIC = /^[\d.,/%±+\-–—()k*†‡\s]+$/;
  const spanning = lines.map(crosses);
  for (let i = 0; i < lines.length;) {
    const first = lines[i];
    if (!first || !rightOfGutter(first)) {
      i++;
      continue;
    }
    let j = i;
    for (;;) {
      const next = lines[j];
      if (!next || !rightOfGutter(next)) break;
      j++;
    }
    const run = lines.slice(i, j);
    const numeric = run.filter((l) => NUMERIC.test(rightOfGutter(l)?.text ?? "")).length;
    if (run.length >= 2 && numeric >= 0.5 * run.length)
      for (let k = i; k < j; k++) spanning[k] = true;
    i = j;
  }

  const groups: Line[][] = [];
  let band: Line[][] = gutters.map(() => []).concat([[]]);
  let spanGroup: Line[] = [];
  const flushBand = () => {
    for (const col of band) if (col.length) groups.push(col);
    band = gutters.map(() => []).concat([[]]);
  };
  const flushSpanning = () => {
    if (spanGroup.length) groups.push(spanGroup);
    spanGroup = [];
  };

  for (const [i, line] of lines.entries()) {
    if (spanning[i]) {
      flushBand();
      spanGroup.push(line);
      continue;
    }
    flushSpanning();
    const byColumn = new Map<number, Segment[]>();
    for (const s of line.segments) {
      const c = columnOf(s);
      byColumn.set(c, [...(byColumn.get(c) ?? []), s]);
    }
    for (const [c, segments] of byColumn) {
      band[c]?.push({
        y: line.y,
        size: line.size,
        segments,
        text: segments.map((s) => s.text).join(" "),
      });
    }
  }
  flushBand();
  flushSpanning();
  return groups;
}

/**
 * A paragraph cut by a column or page break arrives as two blocks. Join them when the first
 * stops mid-sentence and the second carries on in lower case.
 */
export function mergeContinuedParagraphs(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const block of blocks) {
    const prev = out.at(-1);
    if (
      prev?.kind === "paragraph" &&
      block.kind === "paragraph" &&
      !/[.!?:;"”)\]]$/.test(prev.text) &&
      /^[a-z]/.test(block.text)
    ) {
      prev.text = joinLines([prev.text, block.text]);
      continue;
    }
    out.push(block.kind === "paragraph" ? { ...block } : block);
  }
  return out;
}

/** Column intervals: the union of the segments' x-extents over all rows of a candidate table. */
function columnsOf(lines: Line[], tolerance: number): [number, number][] {
  const spans = lines.flatMap((l) => l.segments.map((s) => [s.x0, s.x1] as [number, number]));
  spans.sort((a, b) => a[0] - b[0]);
  const cols: [number, number][] = [];
  for (const [a, b] of spans) {
    const last = cols.at(-1);
    if (last && a <= last[1] + tolerance) last[1] = Math.max(last[1], b);
    else cols.push([a, b]);
  }
  return cols;
}

function toRows(lines: Line[], cols: [number, number][]): string[][] {
  const rows: string[][] = [];
  for (const line of lines) {
    const cells = cols.map(() => "");
    for (const seg of line.segments) {
      const mid = (seg.x0 + seg.x1) / 2;
      let idx = cols.findIndex(([a, b]) => mid >= a && mid <= b);
      if (idx < 0) idx = cols.findIndex(([a, b]) => seg.x0 <= b && seg.x1 >= a);
      if (idx < 0) continue;
      cells[idx] = cells[idx] ? `${cells[idx] ?? ""} ${seg.text}` : seg.text;
    }
    const prev = rows.at(-1);
    const filled = cells.filter(Boolean).length;
    // A wrapped cell shows up as a row with an empty first column and few cells: fold it into the row above.
    if (prev && !cells[0] && filled > 0 && filled < cols.length) {
      cells.forEach((c, i) => {
        if (c) prev[i] = prev[i] ? `${prev[i] ?? ""} ${c}` : c;
      });
    } else {
      rows.push(cells);
    }
  }
  return rows;
}

interface TableCandidate {
  start: number;
  end: number; // exclusive
  rows: string[][];
}

function findTables(lines: Line[], bodySize: number): TableCandidate[] {
  const tables: TableCandidate[] = [];
  let i = 0;
  while (i < lines.length) {
    if ((lines[i]?.segments.length ?? 0) < 2) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < lines.length) {
      const line = lines[j];
      const prev = lines[j - 1];
      if (!line || !prev) break;
      const gap = prev.y - line.y;
      // Rows continue while lines stay close together; a single-segment line may be a wrapped cell.
      if (gap > bodySize * 3.2) break;
      if (line.segments.length < 2) {
        const next = lines[j + 1];
        const indent = line.segments[0]?.x0 ?? 0;
        const tableLeft = lines[i]?.segments[0]?.x0 ?? 0;
        if (!next || next.segments.length < 2 || indent < tableLeft - 2) break;
      }
      j++;
    }
    const run = lines.slice(i, j);
    const multi = run.filter((l) => l.segments.length >= 2).length;
    if (multi >= 2) {
      const cols = columnsOf(run, bodySize * 0.3);
      const rows = toRows(run, cols);
      const avgCell =
        rows
          .flat()
          .filter(Boolean)
          .reduce((s, c) => s + c.length, 0) / Math.max(1, rows.flat().filter(Boolean).length);
      // Two wide columns of long text is a two-column page layout, not a table.
      const looksLikeProseColumns = cols.length === 2 && avgCell > 45;
      if (cols.length >= 2 && rows.length >= 2 && !looksLikeProseColumns) {
        tables.push({ start: i, end: j, rows });
        i = j;
        continue;
      }
    }
    i++;
  }
  return tables;
}

const BULLET = /^([•▪◦●○■□➢►\-–*]|\(?\d{1,3}[.)]|\(?[a-z][.)])\s/;

/**
 * Turns one page's lines into blocks. `headingSizes` maps font sizes that count as headings to a
 * level (computed over the whole document so levels are consistent across pages).
 */
export function linesToBlocks(
  lines: Line[],
  page: number,
  bodySize: number,
  headingLevel: (size: number) => number | null,
): Block[] {
  const blocks: Block[] = [];
  const tables = findTables(lines, bodySize);
  let para: string[] = [];
  let lastY: number | null = null;

  const flush = () => {
    if (para.length) blocks.push({ kind: "paragraph", text: joinLines(para), page });
    para = [];
  };

  let t = 0;
  for (let i = 0; i < lines.length; i++) {
    const table = tables[t];
    if (table?.start === i) {
      flush();
      blocks.push({ kind: "table", rows: table.rows, page });
      i = table.end - 1;
      t++;
      lastY = null;
      continue;
    }
    const line = lines[i];
    if (!line) continue;
    const level = line.text.length <= 150 ? headingLevel(line.size) : null;
    if (level !== null && !/[.:;,]$/.test(line.text)) {
      flush();
      const prev = blocks.at(-1);
      // A heading that wraps onto a second line is still one heading.
      if (
        prev?.kind === "heading" &&
        prev.level === level &&
        lastY !== null &&
        lastY - line.y < line.size * 1.6
      ) {
        prev.text = `${prev.text} ${line.text}`;
      } else {
        blocks.push({ kind: "heading", text: line.text, level, page });
      }
      lastY = line.y;
      continue;
    }
    const gap = lastY === null ? 0 : lastY - line.y;
    if (para.length && (gap > line.size * 1.9 || BULLET.test(line.text))) flush();
    para.push(line.text);
    lastY = line.y;
  }
  flush();
  return blocks;
}

/** Join wrapped lines, repairing words hyphenated across a line break. */
export function joinLines(lines: string[]): string {
  let out = "";
  for (const line of lines) {
    if (!out) out = line;
    else if (/[a-z]-$/.test(out) && /^[a-z]/.test(line)) out = out.slice(0, -1) + line;
    else out += ` ${line}`;
  }
  return out;
}

/**
 * Lines repeated in the top or bottom margin of most pages (running headers, footers, page
 * numbers) add noise to every chunk. Digits are masked so "Page 3 of 9" matches "Page 4 of 9".
 */
export function findRunningLines(pages: { lines: Line[]; height: number }[]): Set<string> {
  const counts = new Map<string, number>();
  for (const { lines, height } of pages) {
    const seen = new Set<string>();
    for (const l of lines) {
      if (l.y > height * 0.1 && l.y < height * 0.92) continue;
      const key = maskDigits(l.text);
      if (!seen.has(key)) {
        seen.add(key);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }
  // Needs at least two pages to tell a running line from content; then half the pages.
  if (pages.length < 2) return new Set();
  const threshold = Math.max(2, Math.ceil(pages.length * 0.5));
  return new Set([...counts].filter(([, n]) => n >= threshold).map(([k]) => k));
}

export const maskDigits = (s: string) =>
  s.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();

const PAGE_NUMBER = /^(page\s*)?[-–(]?\s*\d{1,4}\s*[-–)]?(\s*(of|\/)\s*\d{1,4})?$/i;

export function isMarginNoise(line: Line, height: number, running: Set<string>) {
  const inMargin = line.y <= height * 0.1 || line.y >= height * 0.92;
  if (!inMargin) return false;
  return running.has(maskDigits(line.text)) || PAGE_NUMBER.test(line.text.trim());
}

/** Body size is the most common font size by amount of text; distinctly larger sizes become heading levels. */
export function fontProfile(lines: Line[]) {
  const weight = new Map<number, number>();
  for (const l of lines) {
    const k = Math.round(l.size * 2) / 2;
    weight.set(k, (weight.get(k) ?? 0) + l.text.length);
  }
  let body = 10;
  let best = -1;
  for (const [size, w] of weight) {
    if (w > best) {
      best = w;
      body = size;
    }
  }
  const headingSizes = [...weight.keys()]
    .filter((s) => s >= body * 1.15)
    .sort((a, b) => b - a)
    .slice(0, 4);
  const headingLevel = (size: number) => {
    const k = Math.round(size * 2) / 2;
    const idx = headingSizes.indexOf(k);
    return idx < 0 ? null : idx + 1;
  };
  return { bodySize: body, headingLevel };
}

import type { Citation, DocumentSummary } from "@docchat/shared";

export type AnswerSegment =
  { type: "text"; text: string } | { type: "cite"; marker: number; citation: Citation | undefined };

/**
 * Splits an answer into plain text and `[n]` citation markers. The server normalises markers to
 * `[1][2]`; a marker with no matching citation is kept as text so nothing is silently lost.
 */
export function splitAnswer(content: string, citations: readonly Citation[]): AnswerSegment[] {
  const byMarker = new Map<number, Citation>();
  for (const c of citations) if (c.kind === "cited") byMarker.set(c.marker, c);

  const segments: AnswerSegment[] = [];
  let last = 0;
  for (const match of content.matchAll(/\[(\d{1,3})\]/g)) {
    const marker = Number(match[1]);
    const citation = byMarker.get(marker);
    if (!citation) continue;
    if (match.index > last) segments.push({ type: "text", text: content.slice(last, match.index) });
    segments.push({ type: "cite", marker, citation });
    last = match.index + match[0].length;
  }
  if (last < content.length) segments.push({ type: "text", text: content.slice(last) });
  return segments;
}

export type PassagePart = { text: string; highlight: boolean };

/** Collapses runs of whitespace and remembers where each kept character came from. */
function normalise(text: string): { value: string; origin: number[] } {
  let value = "";
  const origin: number[] = [];
  let lastWasSpace = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? "";
    if (/\s/.test(ch)) {
      if (!lastWasSpace) {
        value += " ";
        origin.push(i);
      }
      lastWasSpace = true;
    } else {
      value += ch;
      origin.push(i);
      lastWasSpace = false;
    }
  }
  return { value, origin };
}

/**
 * Marks the quoted text inside a passage, matching on normalised whitespace. The quote may be
 * several verbatim pieces joined with " … ", and each piece is highlighted on its own. Pieces
 * that can't be found are ignored, so the passage is still shown whole.
 */
export function highlightQuote(passage: string, quote: string): PassagePart[] {
  const { value, origin } = normalise(passage);
  const ranges: [number, number][] = [];
  for (const piece of quote.split("…")) {
    const needle = normalise(piece).value.trim();
    if (needle.length < 2) continue;
    let at = value.indexOf(needle);
    if (at === -1) at = value.toLowerCase().indexOf(needle.toLowerCase());
    if (at === -1) continue;
    const start = origin[at];
    const lastChar = origin[at + needle.length - 1];
    if (start === undefined || lastChar === undefined) continue;
    ranges.push([start, lastChar + 1]);
  }
  ranges.sort((a, b) => a[0] - b[0]);

  const merged: [number, number][] = [];
  for (const range of ranges) {
    const prev = merged[merged.length - 1];
    if (prev && range[0] <= prev[1]) prev[1] = Math.max(prev[1], range[1]);
    else merged.push([...range]);
  }

  const parts: PassagePart[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) parts.push({ text: passage.slice(cursor, start), highlight: false });
    parts.push({ text: passage.slice(start, end), highlight: true });
    cursor = end;
  }
  if (cursor < passage.length) parts.push({ text: passage.slice(cursor), highlight: false });
  return parts.length > 0 ? parts : [{ text: passage, highlight: false }];
}

/** "p. 4", "pp. 4–6" or null when the source has no page numbers (txt, md, docx). */
export function pageLabel(c: Pick<Citation, "pageStart" | "pageEnd">): string | null {
  if (c.pageStart === null) return null;
  if (c.pageEnd === null || c.pageEnd === c.pageStart) return `p. ${String(c.pageStart)}`;
  return `pp. ${String(c.pageStart)}–${String(c.pageEnd)}`;
}

/**
 * The trust cue under an answer: which version of which document it came from, and where.
 * "Answered from v3 of Policy.pdf, p. 4" or, with several sources, "Answered from 2 sources: …".
 */
export function trustLine(citations: readonly Citation[]): string | null {
  const cited = citations.filter((c) => c.kind === "cited");
  if (cited.length === 0) return null;

  const groups = new Map<string, { title: string; version: number | null; pages: string[] }>();
  for (const c of cited) {
    const key = `${c.documentId ?? c.documentTitle}:${String(c.versionNumber)}`;
    const group = groups.get(key) ?? {
      title: c.documentTitle,
      version: c.versionNumber,
      pages: [],
    };
    const page = pageLabel(c);
    if (page && !group.pages.includes(page)) group.pages.push(page);
    groups.set(key, group);
  }

  const describe = (g: { title: string; version: number | null; pages: string[] }) => {
    const v = g.version === null ? "" : `v${String(g.version)} of `;
    const pages = g.pages.length > 0 ? `, ${g.pages.join(", ")}` : "";
    return `${v}${g.title}${pages}`;
  };
  const list = [...groups.values()].map(describe);
  if (list.length === 1) return `Answered from ${list[0] ?? ""}`;
  return `Answered from ${String(list.length)} sources: ${list.join("; ")}`;
}

/** "From v2, now v3" for a superseded citation; "document deleted" for a deleted one. */
export function stateNote(c: Citation, documents: readonly DocumentSummary[]): string | null {
  if (c.state === "deleted") return "This document was deleted.";
  if (c.state === "superseded") {
    const now = documents.find((d) => d.id === c.documentId)?.activeVersion?.versionNumber;
    const from = c.versionNumber === null ? "an earlier version" : `v${String(c.versionNumber)}`;
    return now === undefined
      ? `From ${from}, since replaced by a newer version.`
      : `From ${from}, now v${String(now)}.`;
  }
  return null;
}

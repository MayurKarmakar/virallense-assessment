import { normaliseForMatch } from "../../lib/text.ts";
import { splitSentences } from "../ingestion/chunker.ts";
import type { Passage } from "../retrieval/retrieve.ts";
import type { LlmAnswer } from "./prompts.ts";

export interface VerifiedCitation {
  marker: number;
  passage: Passage;
  quote: string;
}

export type VerifiedAnswer =
  | { status: "answered"; answer: string; citations: VerifiedCitation[]; removedClaims: number }
  | { status: "not_found"; reason: "model_declined" | "no_verified_citations" };

const MIN_FUZZY_WORDS = 6;

/**
 * Is `quote` really in `passage`? Exact match after normalisation (case, quotes, dashes, spacing,
 * table pipes), with "..." allowed between parts. A long quote may also pass if every one of its
 * words appears within a window barely longer than the quote: that forgives a skipped word or
 * different punctuation, but never a substituted word ("six" for "five") or a changed figure.
 */
export function quoteIsInPassage(quote: string, passage: string): boolean {
  const hay = normaliseForMatch(passage);
  const parts = quote
    .split(/\.\.\.|…/)
    .map((p) => normaliseForMatch(p).replace(/^[.,:;'"\s]+|[.,:;'"\s]+$/g, ""))
    .filter((p) => p.length > 0);
  if (parts.length === 0 || parts.join("").length < 4) return false;
  // "Supplier may ... terminate this Agreement": joining fragments can invert the meaning, so
  // every part of a quote split by "..." must carry at least three words.
  if (parts.length > 1 && parts.some((p) => p.split(" ").length < 3)) return false;
  return parts.every((part) => hay.includes(part) || fuzzyContains(part, hay));
}

function fuzzyContains(needle: string, hay: string): boolean {
  const words = needle.split(" ");
  if (words.length < MIN_FUZZY_WORDS) return false;
  const numbers = needle.match(/\d[\d.,]*/g) ?? [];
  if (!numbers.every((n) => hay.includes(n.replace(/[.,]$/, "")))) return false;
  const hayWords = hay.split(" ");
  const strip = (w: string) => w.replace(/[^\p{L}\p{N}%$€£₹]/gu, "");
  const want = words.map(strip).filter(Boolean);
  const window = want.length + 3;
  for (let start = 0; start + Math.min(window, hayWords.length) <= hayWords.length; start++) {
    const pool = new Map<string, number>();
    for (const w of hayWords.slice(start, start + window)) {
      const k = strip(w);
      pool.set(k, (pool.get(k) ?? 0) + 1);
    }
    let hit = 0;
    for (const w of want) {
      const n = pool.get(w) ?? 0;
      if (n > 0) {
        hit++;
        pool.set(w, n - 1);
      }
    }
    if (hit === want.length) return true;
  }
  return false;
}

const MARKER = /\[\s*S?\d+(?:\s*[,;]\s*S?\d+)*\s*\]/gi;
const sourceIndex = (raw: string) => {
  const n = Number(/\d+/.exec(raw)?.[0]);
  return Number.isInteger(n) && n > 0 ? n - 1 : -1;
};

/**
 * Checks the model's answer against the passages it was given. Citations whose quote isn't found
 * in their source are dropped; sentences that cite only dropped sources are removed; if nothing
 * verifiable is left, the answer becomes "not found" rather than an unsupported claim.
 * Surviving sources are renumbered [1], [2]… in order of first use.
 */
const UNITS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const NUMBER_WORD = new RegExp(
  `\\b(?:(${TENS.slice(2).join("|")})(?:[- ](${UNITS.slice(1, 10).join("|")}))?|(${UNITS.slice(2).join("|")}))\\b`,
  "gi",
);

/**
 * Figures in a text, normalised so "184,500" and "184500" match, with number words from "two" to
 * "ninety-nine" read as digits ("ninety days" states 90). "One" is left out: it is mostly not a
 * figure ("one of the parties"). A quote can be genuine while the sentence around it states a
 * different number; checking figures catches that cheaply.
 */
export function figuresIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(/(?<![\w.])\d+(?:[.,]\d+)*/g)) out.add(m[0].replace(/,/g, ""));
  for (const m of text.matchAll(NUMBER_WORD)) {
    const [, tens, unit, small] = m;
    const value = small
      ? UNITS.indexOf(small.toLowerCase())
      : TENS.indexOf((tens ?? "").toLowerCase()) * 10 +
        (unit ? UNITS.indexOf(unit.toLowerCase()) : 0);
    out.add(String(value));
  }
  return out;
}

const NEGATION = /\b(?:not|no|never|cannot|none|nor|neither)\b|n't\b|\bprohibit|\bforbid/i;
const isNegated = (text: string) => NEGATION.test(text);
const wordsOf = (text: string) =>
  normaliseForMatch(text)
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);

/**
 * Does one text say the opposite of the other around a negation? "Supplier may not terminate" and
 * "Supplier may terminate" share the words either side of the "not". Only that local pattern is
 * caught: "shall not exceed" against "is capped at" is a fair paraphrase and passes.
 */
function flipsNegation(negated: string, other: string): boolean {
  const a = wordsOf(negated);
  const b = ` ${wordsOf(other).join(" ")} `;
  if (isNegated(other)) return false;
  for (let i = 0; i < a.length; i++) {
    const w = a[i] ?? "";
    let before: string | undefined;
    let after: string | undefined;
    if (w === "not" || w === "never" || w === "no") [before, after] = [a[i - 1], a[i + 1]];
    else if (w === "cannot") [before, after] = ["can", a[i + 1]];
    else if (w === "can't") [before, after] = ["can", a[i + 1]];
    else if (w.endsWith("n't")) [before, after] = [w.slice(0, -3), a[i + 1]];
    else continue;
    if (before && after && b.includes(` ${before} ${after} `)) return true;
  }
  return false;
}

const STOP = new Set(
  (
    "about above after again also although among another any are because been before being below " +
    "between both but can could did does doing done each either from further had has have having " +
    "here how into its itself just made make many may might more most must much only other ought " +
    "over same shall should some such than that the their them then there these they this those " +
    "through under until upon very was were what when where whether which while who whom whose " +
    "why will with within without would your yours according document documents source sources " +
    "states stated says said given gives"
  ).split(" "),
);
const stem = (w: string) => w.replace(/(?:ies|es|s)$|'s$/, "").slice(0, 5);
const contentStems = (text: string) =>
  new Set(
    wordsOf(text)
      .filter((w) => w.length >= 4 && !STOP.has(w) && !/^\d/.test(w))
      .map(stem),
  );

/** Capitalised words that are not the first word of the sentence: names, parties, defined terms. */
function namedTerms(sentence: string): Set<string> {
  const out = new Set<string>();
  const words = sentence.replace(MARKER, " ").split(/\s+/).filter(Boolean);
  for (let i = 1; i < words.length; i++) {
    const w = (words[i] ?? "").replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    if (/^\p{Lu}[\p{L}]{2,}$/u.test(w) && !/[.:!?]$/.test(words[i - 1] ?? ""))
      out.add(w.toLowerCase());
  }
  return out;
}

/** The sentence (or table row) of the passage that contains the quote, for context checks. */
function quoteContext(quote: string, passage: string): string {
  const hay = normaliseForMatch(passage);
  const first = normaliseForMatch(quote.split(/\.\.\.|…/)[0] ?? "").replace(
    /^[.,:;'"\s]+|[.,:;'"\s]+$/g,
    "",
  );
  const at = first ? hay.indexOf(first) : -1;
  if (at < 0) return normaliseForMatch(quote);
  const start = Math.max(hay.lastIndexOf(". ", at), hay.lastIndexOf("\n", at)) + 1;
  const endDot = hay.indexOf(". ", at + first.length);
  return hay.slice(start, endDot < 0 ? undefined : endDot + 1);
}

const YEAR = /\b(?:19|20)\d{2}\b/g;
const STATES_ABSENCE = /\b(?:documents?|sources?|passages?|provided|excerpts?)\b/i;

export function verifyAnswer(raw: LlmAnswer, passages: Passage[], question = ""): VerifiedAnswer {
  if (!raw.answerable || !raw.answer.trim())
    return { status: "not_found", reason: "model_declined" };

  const verifiedQuotes = new Map<number, string[]>();
  for (const c of raw.citations) {
    const idx = sourceIndex(c.source);
    const passage = passages[idx];
    if (!passage || !quoteIsInPassage(c.quote, passage.content)) continue;
    const list = verifiedQuotes.get(idx) ?? [];
    if (!list.includes(c.quote.trim())) list.push(c.quote.trim());
    verifiedQuotes.set(idx, list);
  }

  const passageFigures = new Map<number, Set<string>>();
  const passageStems = new Map<number, Set<string>>();
  for (const idx of verifiedQuotes.keys()) {
    const p = passages[idx];
    const text = `${p?.documentTitle ?? ""} ${p?.headingPath ?? ""} ${p?.content ?? ""}`;
    passageFigures.set(idx, figuresIn(text));
    passageStems.set(idx, contentStems(text));
  }
  const questionFigures = figuresIn(question);
  const questionStems = contentStems(question);
  const hasMarkers = MARKER.test(raw.answer);
  MARKER.lastIndex = 0;

  /** Why a sentence can't be shown, or null if it is supported by the sources it cites. */
  const unsupported = (sentence: string, sources: number[]): string | null => {
    const text = sentence.replace(MARKER, " ");
    const negated = isNegated(text);
    // Figures: every number must be in a cited passage. A number taken from the question may only
    // appear in a sentence saying the documents don't give it ("no 2027 figure is given").
    for (const f of figuresIn(text)) {
      if (sources.some((i) => passageFigures.get(i)?.has(f))) continue;
      if (questionFigures.has(f) && negated) continue;
      return "figure";
    }
    const quotes = sources.flatMap((i) => verifiedQuotes.get(i) ?? []);
    // Polarity: the quote says "may not terminate", the sentence "may terminate" (or the reverse).
    for (const q of quotes) {
      if (isNegated(q) && flipsNegation(q, text)) return "negation";
      if (negated && flipsNegation(text, q)) return "negation";
    }
    // Parties: the quote's sentence is about the Customer, the answer gives it to the Supplier.
    const contexts = sources.flatMap((i) =>
      (verifiedQuotes.get(i) ?? []).map((q) => quoteContext(q, passages[i]?.content ?? "")),
    );
    const contextText = ` ${contexts.join(" ")} `;
    const passageText = normaliseForMatch(sources.map((i) => passages[i]?.content ?? "").join(" "));
    const named = namedTerms(sentence);
    const contextNamed = new Set(contexts.flatMap((c) => [...namedTerms(` x ${c}`)]));
    for (const term of named) {
      if (contextText.includes(term) || !passageText.includes(term)) continue;
      // The term is in the passage but not where the quote is: a swap if the quote's sentence
      // names some other party the answer leaves out.
      const others = sources.flatMap((i) =>
        [...namedTerms(` x ${passages[i]?.content ?? ""}`)].filter(
          (o) => o !== term && contextText.includes(` ${o}`) && !named.has(o),
        ),
      );
      if (others.length > 0 || contextNamed.size > 0) return "party";
    }
    // Content: at least 60% of the sentence's own words (beyond the question's) must be in the
    // cited passages. Catches a claim word the source never uses ("unlimited").
    const own = [...contentStems(text)].filter((s) => !questionStems.has(s));
    if (own.length > 0) {
      const found = own.filter((s) => sources.some((i) => passageStems.get(i)?.has(s))).length;
      if (found / own.length < 0.6) return "content";
    }
    return null;
  };

  const numbering = new Map<number, number>();
  let removedClaims = 0;
  const keptLines: string[] = [];
  const statedAbsent: string[] = [];
  const allVerified = [...verifiedQuotes.keys()];
  for (const line of raw.answer.split("\n")) {
    const kept: string[] = [];
    for (const sentence of splitSentences(line)) {
      const cited = [...sentence.matchAll(MARKER)]
        .flatMap((m) => m[0].match(/\d+/g) ?? [])
        .map((d) => Number(d) - 1);
      const good = cited.filter((i) => verifiedQuotes.has(i));
      if (cited.length > 0 && good.length === 0) {
        removedClaims++;
        continue;
      }
      if (cited.length === 0 && hasMarkers) {
        // An uncited sentence in an answer that cites elsewhere has nothing behind it. Keep only
        // short lead-ins ("The fees are:") and statements that the documents lack something.
        const text = sentence.trim();
        const leadIn =
          text.endsWith(":") && text.split(/\s+/).length <= 8 && figuresIn(text).size === 0;
        const absence = isNegated(text) && STATES_ABSENCE.test(text);
        const absenceFiguresOk = [...figuresIn(text)].every((f) => questionFigures.has(f));
        if (!(leadIn || (absence && absenceFiguresOk))) {
          if (/\p{L}/u.test(text)) removedClaims++;
          continue;
        }
        if (absence) statedAbsent.push(text);
        kept.push(sentence);
        continue;
      }
      if (unsupported(sentence, good.length ? good : allVerified)) {
        removedClaims++;
        continue;
      }
      kept.push(
        sentence.replace(MARKER, (m) => {
          const ids = (m.match(/\d+/g) ?? [])
            .map((d) => Number(d) - 1)
            .filter((i) => verifiedQuotes.has(i));
          return ids
            .map((i) => {
              if (!numbering.has(i)) numbering.set(i, numbering.size + 1);
              return `[${String(numbering.get(i))}]`;
            })
            .join("");
        }),
      );
    }
    keptLines.push(kept.join(" "));
  }

  // Quotes check out but the model left no [S#] markers in the text: attach them at the end
  // rather than refusing a supported answer over formatting.
  let tail = "";
  if (numbering.size === 0 && verifiedQuotes.size > 0 && !hasMarkers) {
    for (const idx of verifiedQuotes.keys()) numbering.set(idx, numbering.size + 1);
    tail = ` ${[...numbering.values()].map((n) => `[${String(n)}]`).join("")}`;
  }
  if (numbering.size === 0 || keptLines.join("").trim() === "")
    return { status: "not_found", reason: "no_verified_citations" };

  // A year asked about must appear in a cited passage: "the 2027 wage base" answered from a
  // passage about 2026 is the wrong answer, however accurate the quote.
  const usedText = [...numbering.keys()].map((i) => passages[i]?.content ?? "").join(" ");
  // An answer that says outright the documents lack that year is honest and may stand.
  for (const year of question.match(YEAR) ?? [])
    if (!usedText.includes(year) && !statedAbsent.some((s) => s.includes(year)))
      return { status: "not_found", reason: "no_verified_citations" };

  const citations: VerifiedCitation[] = [...numbering].flatMap(([idx, marker]) => {
    const passage = passages[idx];
    return passage ? [{ marker, passage, quote: (verifiedQuotes.get(idx) ?? []).join(" … ") }] : [];
  });
  const answer = `${keptLines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/ +\./g, ".")
    .trim()}${tail}`;
  return { status: "answered", answer, citations, removedClaims };
}

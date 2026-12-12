const STOPWORDS = new Set(
  (
    "a an and are as at be but by for from has have how i if in into is it its me my no not of on or our " +
    "so than that the their them then there these they this to was we were what when where which who why " +
    "will with you your do does did can could should would about any all also"
  ).split(" "),
);

/** Lowercase word tokens with stopwords removed and a light suffix strip. Used by the test fakes. */
export function contentTokens(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((w) => !STOPWORDS.has(w))
    .map((w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "") : w));
}

/**
 * Normalise text for quote matching: unify quotes, dashes and whitespace, drop markdown table
 * pipes and most punctuation, lowercase. Both the quote and the passage go through this.
 */
export function normaliseForMatch(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/­/g, "")
    .toLowerCase()
    .replace(/[|*_`#>]/g, " ")
    .replace(/[^\p{L}\p{N}%$€£₹.,:;'"\-/ ]/gu, " ")
    .replace(/\s+([.,:;])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function truncate(text: string, max: number) {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

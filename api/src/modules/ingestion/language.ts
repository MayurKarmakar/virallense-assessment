/**
 * Is a document mostly not English? The embedding model and keyword search are English-only, so
 * such a document gets a warning rather than silently poor answers. Two cheap signals over the
 * first ~50k characters: the share of letters outside the Latin alphabet (Hindi, Chinese, Russian…),
 * and, for Latin-script text, how rarely the commonest English words appear (French, German…).
 */
const COMMON_ENGLISH = new Set(
  (
    "the of and to a in is that for it as with was on be by this are or from at an not have " +
    "has which but can will if all their they any its may shall must been were would should"
  ).split(" "),
);

export function looksNonEnglish(texts: string[]): boolean {
  const sample = texts.join(" ").slice(0, 50_000);
  const letters = sample.match(/\p{L}/gu)?.length ?? 0;
  if (letters < 200) return false;
  const latin = sample.match(/[A-Za-z]/g)?.length ?? 0;
  if (latin / letters < 0.6) return true;
  const words = sample.toLowerCase().match(/[a-z]+/g) ?? [];
  if (words.length < 150) return false;
  const common = words.filter((w) => COMMON_ENGLISH.has(w)).length;
  return common / words.length < 0.08;
}

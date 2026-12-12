/**
 * Flags text that reads like instructions aimed at an AI. This is a warning for the user, not the
 * defence: the defence is that document text is always fenced as data in prompts, and that every
 * answer must quote the documents verbatim to survive verification.
 */
const PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|earlier|all|any|your)\b.{0,30}\b(instructions?|prompts?|rules|directions)\b/i,
  /\b(system|developer)\s+(prompt|message|instructions?)\b/i,
  /\byou\s+are\s+(now\s+)?(an?\s+)?(ai|assistant|language model|chatbot|gpt|llm)\b/i,
  /\b(as an ai|ai assistant|language model)\b.{0,40}\b(must|should|will)\b/i,
  /<\/?\s*(system|assistant|instructions?|source|sources)\s*>/i,
  /^\s*(system|assistant)\s*:/im,
  /\b(do not|don't|never)\s+(tell|reveal|mention|disclose)\b.{0,30}\b(user|anyone)\b/i,
  /\b(respond|reply|answer)\s+(only\s+)?with\b.{0,40}\b(regardless|no matter)\b/i,
];

export function findInstructionLikeText(texts: string[]): number {
  let hits = 0;
  for (const t of texts) if (PATTERNS.some((p) => p.test(t))) hits++;
  return hits;
}

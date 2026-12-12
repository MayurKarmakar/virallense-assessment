/**
 * Reciprocal rank fusion: score(d) = Σ 1 / (k + rank of d in list). Merges the vector and keyword
 * result lists without having to calibrate their very different score scales against each other.
 */
export function reciprocalRankFusion(lists: string[][], k = 60): { id: string; score: number }[] {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1)));
  }
  return [...scores].map(([id, score]) => ({ id, score })).sort((a, b) => b.score - a.score);
}

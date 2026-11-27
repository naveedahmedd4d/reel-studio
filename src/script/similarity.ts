const words = (s: string) => s.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);

function ngrams(ws: string[], n: number): string[] {
  return Array.from({ length: Math.max(0, ws.length - n + 1) }, (_, i) => ws.slice(i, i + n).join(" "));
}

/** Share of `text`'s word n-grams that also appear in `original` (0 to 1). */
export function ngramOverlap(text: string, original: string, n = 3): number {
  const mine = ngrams(words(text), n);
  if (!mine.length) return 0;
  const theirs = new Set(ngrams(words(original), n));
  return mine.filter((g) => theirs.has(g)).length / mine.length;
}

export interface FlaggedLine { id: string; overlap: number }

/** Lines that copy the original too closely and should be rewritten. */
export function flagSimilarLines(lines: { id: string; text: string }[], original: string, threshold = 0.25, n = 3): FlaggedLine[] {
  return lines
    .map((l) => ({ id: l.id, overlap: ngramOverlap(l.text, original, n) }))
    .filter((l) => l.overlap > threshold);
}

/** Check every written form of each line (Urdu script, Roman Urdu, English) and keep the worst overlap. */
export function flagSimilarScript(
  lines: { id: string; text: { ur?: string; roman?: string; en?: string } }[],
  original: string, threshold = 0.25, n = 3,
): FlaggedLine[] {
  return lines
    .map((l) => ({ id: l.id, overlap: Math.max(0, ...Object.values(l.text).map((t) => ngramOverlap(t ?? "", original, n))) }))
    .filter((l) => l.overlap > threshold);
}

import { flagSimilarScript, type FlaggedLine } from "./similarity";

type WithLines = { lines: { id: string; text: { ur?: string; roman?: string; en?: string } }[] };

export interface OriginalityInput<S extends WithLines> {
  first: S;
  /** The text the script must not copy (the source transcript). Empty means nothing to check against. */
  original: string;
  /** Ask the writer again, naming the lines that were too close. */
  regenerate: (flaggedIds: string[]) => Promise<S>;
  log: (line: string) => Promise<void>;
  threshold?: number;
  maxRewrites?: number;
}

const worst = (flags: FlaggedLine[]): number => flags.reduce((m, f) => Math.max(m, f.overlap), 0);

/**
 * Check a written script against the text it was based on. Lines that copy it too closely are rewritten (once by default).
 * Returns the best draft seen and any lines still too close, so the caller can warn instead of looping forever.
 */
export async function enforceOriginality<S extends WithLines>(i: OriginalityInput<S>): Promise<{ script: S; flagged: FlaggedLine[] }> {
  const threshold = i.threshold ?? 0.25;
  const check = (s: S): FlaggedLine[] => (i.original ? flagSimilarScript(s.lines, i.original, threshold) : []);
  let best = { script: i.first, flagged: check(i.first) };
  for (let n = 0; n < (i.maxRewrites ?? 1) && best.flagged.length > 0; n++) {
    await i.log(`rewriting ${best.flagged.map((f) => f.id).join(", ")}: too close to the original`);
    const next = await i.regenerate(best.flagged.map((f) => f.id));
    const flagged = check(next);
    const better = flagged.length < best.flagged.length || (flagged.length === best.flagged.length && worst(flagged) <= worst(best.flagged));
    if (better) best = { script: next, flagged };
  }
  if (best.flagged.length) await i.log(`warning: still similar after rewriting: ${best.flagged.map((f) => `${f.id} ${(f.overlap * 100).toFixed(0)}%`).join(", ")}`);
  return best;
}

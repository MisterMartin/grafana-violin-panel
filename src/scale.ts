import { ViolinResult } from './kde';
import { ViolinScale } from './types';

/** What sets a violin's width: its density and, when drawn, the top of its uncertainty band. */
export type Scalable = ViolinResult & { band?: { maxUpper: number } | null };

/** A group whose values are all identical: drawn as a flat line, with a placeholder density. */
export function isSpike(r: ViolinResult): boolean {
  return r.grid.length < 2;
}

/**
 * Pixels of half-width per unit of density, for each violin. The widest violin
 * reaches `maxHalf`. Spikes have no real density, so they don't affect the others.
 */
export function halfWidthScales(results: Scalable[], scale: ViolinScale, maxHalf: number): number[] {
  const weight = (r: Scalable) => (scale === 'count' ? r.stats.n : 1);
  const peak = (r: Scalable) => Math.max(r.maxDensity, r.band?.maxUpper ?? 0);
  const globalMax = Math.max(0, ...results.filter((r) => !isSpike(r)).map((r) => peak(r) * weight(r)));
  return results.map((r) => {
    if (scale === 'width' || isSpike(r)) {
      return maxHalf / peak(r);
    }
    return (maxHalf * weight(r)) / globalMax;
  });
}

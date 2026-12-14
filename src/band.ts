// Uncertainty band around a violin's density. Pure functions, no Grafana imports.
import { Bounds } from './bandwidth';
import { ViolinResult, kernelSums } from './kde';

export interface DensityBand {
  /** Lower and upper 95% limits of the density at each grid point. */
  lower: number[];
  upper: number[];
  maxUpper: number;
}

/** With fewer independent units than this, the spread between them is too poorly known to draw. */
export const MIN_UNITS = 5;

/** Number of independent units: distinct labels, or single values when there are no labels. */
export function countUnits(values: number[], units?: string[]): number {
  return units ? new Set(units).size : values.length;
}

/**
 * Pointwise 95% band for the density in `result`. `units` labels each value with
 * the independent unit it belongs to (e.g. its day), since readings close in time
 * are usually correlated. Without `units`, every value counts as independent.
 *
 * This is the cluster-robust standard error of the KDE: the closed form of
 * resampling whole units, but quick and identical on every refresh. It covers
 * sampling variation only, not the blurring caused by the bandwidth itself.
 */
export function densityBand(
  values: number[],
  units: string[] | undefined,
  result: ViolinResult,
  bounds: Bounds
): DensityBand | null {
  const { grid, density, bandwidthAt, stats } = result;
  const count = countUnits(values, units);
  if (grid.length < 2 || count < MIN_UNITS) {
    return null;
  }

  const byUnit = new Map<string | number, number[]>();
  values.forEach((v, i) => {
    const key = units ? units[i] : i;
    const unit = byUnit.get(key);
    if (unit) {
      unit.push(v);
    } else {
      byUnit.set(key, [v]);
    }
  });

  const sumSq = new Array<number>(grid.length).fill(0);
  for (const unit of byUnit.values()) {
    const own = kernelSums(unit, bandwidthAt, grid, bounds);
    for (let i = 0; i < grid.length; i++) {
      const dev = own[i] - density[i] * unit.length;
      sumSq[i] += dev * dev;
    }
  }

  const factor = (tQuantile975(count - 1) * Math.sqrt(count / (count - 1))) / stats.n;
  const lower = density.map((d, i) => Math.max(0, d - factor * Math.sqrt(sumSq[i])));
  const upper = density.map((d, i) => d + factor * Math.sqrt(sumSq[i]));
  return { lower, upper, maxUpper: upper.reduce((a, b) => Math.max(a, b), 0) };
}

/** 97.5% quantile of Student's t (Cornish-Fisher expansion; within 0.3% for df >= 4). */
export function tQuantile975(df: number): number {
  const z = 1.959964;
  const z3 = z ** 3;
  const z5 = z ** 5;
  const z7 = z ** 7;
  return (
    z +
    (z3 + z) / (4 * df) +
    (5 * z5 + 16 * z3 + 3 * z) / (96 * df ** 2) +
    (3 * z7 + 19 * z5 + 17 * z3 - 15 * z) / (384 * df ** 3)
  );
}

// Bandwidth selection for the kernel density estimate. Pure functions, no Grafana imports.

/** Linear-interpolated quantile of an ascending-sorted array (same as numpy's default). */
export function quantileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) {
    return NaN;
  }
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** min(sd, IQR/1.34), or the sd alone when the IQR is 0. 0 when all values are identical. */
function robustSpread(sorted: number[]): number {
  const n = sorted.length;
  if (n < 2) {
    return 0;
  }
  const mean = sorted.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(sorted.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1));
  const iqr = quantileSorted(sorted, 0.75) - quantileSorted(sorted, 0.25);
  return iqr > 0 ? Math.min(sd, iqr / 1.34) : sd;
}

/** Silverman's rule of thumb: 0.9 * min(sd, IQR/1.34) * n^-1/5. */
export function silvermanBandwidth(sorted: number[]): number {
  const spread = robustSpread(sorted);
  if (!(spread > 0)) {
    const v = sorted.length ? Math.abs(sorted[0]) : 0;
    return v > 0 ? v * 0.05 : 1;
  }
  return 0.9 * spread * Math.pow(sorted.length, -0.2);
}

export interface Bounds {
  lowerBound?: number;
  upperBound?: number;
}

const SQRT_2PI = Math.sqrt(2 * Math.PI);
/** Histogram bins per unit of spread, and how far apart (in spreads) pairs still matter. */
const BINS_PER_SPREAD = 50;
const REACH_SPREADS = 15;

/**
 * Sheather & Jones (1991) solve-the-equation bandwidth. It estimates the curvature
 * of the density from the data instead of assuming a bell shape, so separate peaks
 * are kept apart. Changes from the textbook version, for awkward real data:
 * - distances to the values mirrored at the bounds are included, so a hard edge
 *   isn't taken for a sharp feature;
 * - a value repeated far more often than its neighbours (e.g. exact zeros) is left out;
 * - rounded readings never get less than their rounding step.
 * Falls back to Silverman's rule when there are too few values or no solution.
 */
export function sheatherJonesBandwidth(all: number[], bounds: Bounds = {}): number {
  const sorted = withoutAtoms(all);
  const n = sorted.length;
  const spread = robustSpread(sorted);
  if (n < 10 || !(spread > 0)) {
    return silvermanBandwidth(all);
  }
  const fallback = silvermanBandwidth(sorted);

  const width = spread / BINS_PER_SPREAD;
  const pairs = pairDistances(sorted, width, bounds);

  // Kernel estimates of the integrated squared 2nd and (negated) 3rd derivatives of the density.
  const functional = (h: number, power: number, diagonal: number, poly: (d: number) => number) => {
    let sum = 0;
    for (let i = 0; i < pairs.length; i++) {
      const d = ((i * width) / h) ** 2;
      if (d >= 1000) {
        break;
      }
      sum += Math.exp(-d / 2) * poly(d) * pairs[i];
    }
    return (2 * sum + n * diagonal) / (n * (n - 1) * h ** power * SQRT_2PI);
  };
  const phi4 = (h: number) => functional(h, 5, 3, (d) => d * d - 6 * d + 3);
  const phi6 = (h: number) => functional(h, 7, -15, (d) => d * d * d - 15 * d * d + 45 * d - 15);

  const a = 1.24 * spread * Math.pow(n, -1 / 7);
  const b = 1.23 * spread * Math.pow(n, -1 / 9);
  const alpha = 1.357 * Math.pow(phi4(a) / -phi6(b), 1 / 7);
  if (!Number.isFinite(alpha)) {
    return fallback;
  }
  const c = 1 / (2 * Math.sqrt(Math.PI) * n);
  const f = (h: number) => Math.pow(c / phi4(alpha * Math.pow(h, 5 / 7)), 1 / 5) - h;

  // Bisection, on the same starting bracket as R's bw.SJ, widened if needed.
  let hi = 1.144 * spread * Math.pow(n, -1 / 5);
  let lo = 0.1 * hi;
  for (let i = 0; i < 20 && !(f(lo) > 0); i++) {
    lo /= 1.5;
  }
  for (let i = 0; i < 20 && !(f(hi) < 0); i++) {
    hi *= 1.2;
  }
  if (!(f(lo) > 0 && f(hi) < 0)) {
    return fallback;
  }
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return Math.max((lo + hi) / 2, stepFloor(sorted));
}

/** Histogram of pairwise distances, including half of those to the values mirrored at each bound. */
function pairDistances(sorted: number[], width: number, { lowerBound, upperBound }: Bounds): Float64Array {
  const pairs = new Float64Array(BINS_PER_SPREAD * REACH_SPREADS);
  // Occupied bins only, so one far outlier neither costs anything nor coarsens the bins.
  const index: number[] = [];
  const count: number[] = [];
  for (const v of sorted) {
    const i = Math.floor((v - sorted[0]) / width);
    if (index.length && index[index.length - 1] === i) {
      count[count.length - 1]++;
    } else {
      index.push(i);
      count.push(1);
    }
  }
  for (let i = 0; i < index.length; i++) {
    pairs[0] += (count[i] * (count[i] - 1)) / 2;
    for (let j = i - 1; j >= 0 && index[i] - index[j] < pairs.length; j--) {
      pairs[index[i] - index[j]] += count[i] * count[j];
    }
  }

  const mirror = (toBound: (bin: number) => number, order: number[]) => {
    for (const i of order) {
      for (const j of order) {
        const d = Math.round(toBound(index[i]) + toBound(index[j]));
        if (d >= pairs.length) {
          break; // `order` runs away from the bound
        }
        if (d >= 0) {
          pairs[d] += (count[i] * count[j]) / 2;
        }
      }
    }
  };
  const ascending = index.map((_, i) => i);
  if (lowerBound !== undefined) {
    mirror((bin) => (sorted[0] - lowerBound) / width + bin + 0.5, ascending);
  }
  if (upperBound !== undefined) {
    mirror((bin) => (upperBound - sorted[0]) / width - bin - 0.5, [...ascending].reverse());
  }
  return pairs;
}

/** Drop any value holding over 5% of the data and over 5 times as many readings as each neighbouring value. */
function withoutAtoms(sorted: number[]): number[] {
  const values: number[] = [];
  const counts: number[] = [];
  for (const v of sorted) {
    if (values.length && values[values.length - 1] === v) {
      counts[counts.length - 1]++;
    } else {
      values.push(v);
      counts.push(1);
    }
  }
  const atoms = new Set(
    values.filter(
      (_, i) =>
        counts[i] > 2 &&
        counts[i] > 0.05 * sorted.length &&
        counts[i] > 5 * Math.max(counts[i - 1] ?? 0, counts[i + 1] ?? 0)
    )
  );
  return atoms.size ? sorted.filter((v) => !atoms.has(v)) : sorted;
}

/**
 * Rounded readings (e.g. to 0.1) pile up on a few levels, which a data-driven
 * rule takes for real spikes. Keep the bandwidth at no less than the rounding step.
 */
function stepFloor(sorted: number[]): number {
  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] > sorted[i - 1]) {
      gaps.push(sorted[i] - sorted[i - 1]);
    }
  }
  if (gaps.length + 1 > sorted.length / 2) {
    return 0;
  }
  return quantileSorted(gaps.sort((x, y) => x - y), 0.5);
}

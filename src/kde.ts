import { Bounds, quantileSorted, sheatherJonesBandwidth, silvermanBandwidth } from './bandwidth';
import { BandwidthMethod } from './types';

// Gaussian kernel density estimate and summary statistics for one violin.
// Pure functions, no Grafana imports, so they can be unit-tested directly.

export interface ViolinStats {
  n: number;
  min: number;
  max: number;
  q1: number;
  median: number;
  q3: number;
  mean: number;
}

export interface ViolinResult {
  stats: ViolinStats;
  /** Bandwidth actually used (after adjust); the typical one when it varies. */
  bandwidth: number;
  /** Bandwidth of the kernel placed on a given value. Constant unless the method is adaptive. */
  bandwidthAt: (value: number) => number;
  /** Value-axis sample points, ascending. */
  grid: number[];
  /** Density at each grid point (integrates to ~1 over the support). */
  density: number[];
  maxDensity: number;
}

export interface KdeOptions {
  /** Fixed bandwidth in data units. Undefined = chosen by `bandwidthMethod`. */
  bandwidth?: number;
  /** Default: sheatherJones. */
  bandwidthMethod?: BandwidthMethod;
  /** Multiplier on the bandwidth (seaborn's bw_adjust). */
  bandwidthAdjust: number;
  /** How far past the data extremes to draw, in bandwidths (seaborn's cut). 0 = clip to data range. */
  cut: number;
  /** Hard lower bound of the variable, e.g. 0 for VPD. The density is reflected at it and never drawn below it. */
  lowerBound?: number;
  /** Hard upper bound of the variable, e.g. 100 for RH. */
  upperBound?: number;
  /** Number of grid points. */
  resolution: number;
}

/**
 * Compute a violin from raw values. Non-finite values are dropped.
 * Returns null when there is nothing to draw.
 */
export function computeViolin(values: number[], opts: KdeOptions): ViolinResult | null {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) {
    return null;
  }

  const stats: ViolinStats = {
    n,
    min: sorted[0],
    max: sorted[n - 1],
    q1: quantileSorted(sorted, 0.25),
    median: quantileSorted(sorted, 0.5),
    q3: quantileSorted(sorted, 0.75),
    mean: sorted.reduce((a, b) => a + b, 0) / n,
  };

  const points = Math.max(16, Math.floor(opts.resolution));
  const lb = opts.lowerBound;
  const ub = opts.upperBound;
  const { bandwidth, bandwidthAt } = chooseBandwidth(sorted, points, opts);

  let lo = stats.min - opts.cut * bandwidthAt(stats.min);
  let hi = stats.max + opts.cut * bandwidthAt(stats.max);
  if (lb !== undefined && lo < lb) {
    lo = lb;
  }
  if (ub !== undefined && hi > ub) {
    hi = ub;
  }

  // All values identical (or bounds collapsed the range): a single spike.
  if (!(hi > lo)) {
    return { stats, bandwidth, bandwidthAt, grid: [stats.median], density: [1], maxDensity: 1 };
  }

  const step = (hi - lo) / (points - 1);
  const grid = Array.from({ length: points }, (_, i) => lo + i * step);
  const density = kernelSums(sorted, bandwidthAt, grid, opts).map((d) => d / n);
  const maxDensity = density.reduce((a, b) => Math.max(a, b), 0);

  return { stats, bandwidth, bandwidthAt, grid, density, maxDensity: maxDensity > 0 ? maxDensity : 1 };
}

function chooseBandwidth(sorted: number[], points: number, opts: KdeOptions): Pick<ViolinResult, 'bandwidth' | 'bandwidthAt'> {
  const method = opts.bandwidthMethod ?? 'sheatherJones';
  const adjust = opts.bandwidthAdjust > 0 ? opts.bandwidthAdjust : 1;
  let base: number;
  if (opts.bandwidth !== undefined && opts.bandwidth > 0) {
    base = opts.bandwidth;
  } else if (method === 'silverman') {
    base = silvermanBandwidth(sorted);
  } else {
    // Finer detail than half an outline step can't be drawn, only missed.
    const halfStep = (sorted[sorted.length - 1] - sorted[0]) / (points - 1) / 2;
    base = Math.max(sheatherJonesBandwidth(sorted, opts), halfStep);
  }
  const bandwidth = base * adjust;
  if (method !== 'adaptive' || !(sorted[sorted.length - 1] > sorted[0])) {
    return { bandwidth, bandwidthAt: () => bandwidth };
  }
  return { bandwidth, bandwidthAt: adaptiveBandwidth(sorted, bandwidth, opts) };
}

/**
 * Abramson (1982): narrow kernels where data is dense, wide where it is sparse.
 * The bandwidth goes as 1/sqrt(density), from a first pass at the fixed bandwidth,
 * limited to 5 times either way.
 */
function adaptiveBandwidth(sorted: number[], bandwidth: number, bounds: Bounds): (value: number) => number {
  const min = sorted[0];
  const range = sorted[sorted.length - 1] - min;
  const points = Math.min(2048, Math.max(128, Math.ceil((4 * range) / bandwidth)));
  const step = range / (points - 1);
  const grid = Array.from({ length: points }, (_, i) => min + i * step);
  const pilot = kernelSums(sorted, () => bandwidth, grid, bounds);
  const pilotAt = (v: number) => {
    const pos = Math.min(points - 1, Math.max(0, (v - min) / step));
    const i = Math.min(points - 2, Math.floor(pos));
    return Math.max(Number.MIN_VALUE, pilot[i] + (pilot[i + 1] - pilot[i]) * (pos - i));
  };
  const logMean = sorted.reduce((sum, v) => sum + Math.log(pilotAt(v)), 0) / sorted.length;
  return (v) => bandwidth * Math.min(5, Math.max(0.2, Math.exp((logMean - Math.log(pilotAt(v))) / 2)));
}

/**
 * Sum of the Gaussian kernels placed on `values`, at each point of an evenly
 * spaced ascending grid. Mass past a hard bound is reflected back.
 */
export function kernelSums(
  values: number[],
  bandwidthAt: (value: number) => number,
  grid: number[],
  { lowerBound, upperBound }: Bounds
): number[] {
  const out = new Array<number>(grid.length).fill(0);
  const start = grid[0];
  const step = (grid[grid.length - 1] - start) / (grid.length - 1);
  const add = (center: number, h: number) => {
    // Contributions beyond 6 sd are negligible.
    const first = Math.max(0, Math.ceil((center - 6 * h - start) / step));
    const last = Math.min(grid.length - 1, Math.floor((center + 6 * h - start) / step));
    const norm = 1 / (h * Math.sqrt(2 * Math.PI));
    for (let i = first; i <= last; i++) {
      const z = (grid[i] - center) / h;
      out[i] += norm * Math.exp(-0.5 * z * z);
    }
  };
  for (const v of values) {
    const h = bandwidthAt(v);
    add(v, h);
    if (lowerBound !== undefined) {
      add(2 * lowerBound - v, h);
    }
    if (upperBound !== undefined) {
      add(2 * upperBound - v, h);
    }
  }
  return out;
}

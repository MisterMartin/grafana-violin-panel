import { quantileSorted, silvermanBandwidth } from './bandwidth';
import { computeViolin } from './kde';
import { niceTicks } from './ticks';

const base = { bandwidthAdjust: 1, cut: 0, resolution: 256 };

/** Trapezoid integral of density over grid. */
function area(grid: number[], density: number[]): number {
  let a = 0;
  for (let i = 1; i < grid.length; i++) {
    a += ((density[i] + density[i - 1]) / 2) * (grid[i] - grid[i - 1]);
  }
  return a;
}

describe('quantileSorted', () => {
  it('interpolates like numpy', () => {
    expect(quantileSorted([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantileSorted([1, 2, 3, 4], 0.25)).toBe(1.75);
    expect(quantileSorted([5], 0.9)).toBe(5);
  });
});

describe('silvermanBandwidth', () => {
  it('is positive for constant data', () => {
    expect(silvermanBandwidth([3, 3, 3])).toBeGreaterThan(0);
    expect(silvermanBandwidth([0, 0])).toBeGreaterThan(0);
  });
});

describe('computeViolin', () => {
  it('returns null for no finite data', () => {
    expect(computeViolin([NaN, Infinity], base)).toBeNull();
  });

  it('computes summary stats', () => {
    const r = computeViolin([4, 1, 3, 2, NaN], base)!;
    expect(r.stats).toMatchObject({ n: 4, min: 1, max: 4, median: 2.5, q1: 1.75, q3: 3.25, mean: 2.5 });
  });

  it('density integrates to ~1 when tails are drawn', () => {
    const values = Array.from({ length: 500 }, (_, i) => Math.sin(i) * 3 + 10);
    const r = computeViolin(values, { ...base, cut: 4 })!;
    expect(area(r.grid, r.density)).toBeCloseTo(1, 2);
  });

  it('never draws below the lower bound, and reflection keeps mass ~1', () => {
    // Skewed, piled up near zero, like VPD at night
    const values = Array.from({ length: 400 }, (_, i) => Math.pow((i % 40) / 40, 2) * 3);
    const r = computeViolin(values, { ...base, cut: 3, lowerBound: 0 })!;
    expect(r.grid[0]).toBe(0);
    expect(area(r.grid, r.density)).toBeCloseTo(1, 1);
  });

  it('cut = 0 clips to the data range', () => {
    const r = computeViolin([1, 2, 3, 4, 5], base)!;
    expect(r.grid[0]).toBe(1);
    expect(r.grid[r.grid.length - 1]).toBe(5);
  });

  it('handles identical values as a single spike', () => {
    const r = computeViolin([2, 2, 2], base)!;
    expect(r.grid).toEqual([2]);
  });
});

describe('niceTicks', () => {
  it('produces round steps inside the range', () => {
    expect(niceTicks(0, 1, 5)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(niceTicks(0.13, 2.9, 4)).toEqual([0.5, 1, 1.5, 2, 2.5]);
  });
  it('handles a degenerate range', () => {
    expect(niceTicks(3, 3)).toEqual([3]);
  });
});

import { quantileSorted, sheatherJonesBandwidth, silvermanBandwidth } from './bandwidth';
import { KdeOptions, computeViolin } from './kde';
import { gauss, rng } from './testdata';

const asc = (v: number[]) => v.sort((a, b) => a - b);
const sample = (n: number, draw: (r: () => number) => number, seed = 1) => {
  const r = rng(seed);
  return asc(Array.from({ length: n }, () => draw(r)));
};
const twoPeaks = (r: () => number) => (r() < 0.5 ? -2 : 2) + 0.5 * gauss(r);

describe('sheatherJonesBandwidth', () => {
  it('is close to the theoretical best for a bell shape', () => {
    const h = sheatherJonesBandwidth(sample(2000, gauss));
    const best = 1.06 * 2000 ** -0.2;
    expect(h / best).toBeGreaterThan(0.8);
    expect(h / best).toBeLessThan(1.2);
  });

  it('scales with the data and ignores its position', () => {
    const v = sample(300, twoPeaks);
    const h = sheatherJonesBandwidth(v);
    expect(sheatherJonesBandwidth(v.map((x) => x * 10 + 500)) / h).toBeCloseTo(10, 1);
  });

  it('is far narrower than Silverman for separate peaks', () => {
    const v = sample(360, twoPeaks);
    expect(sheatherJonesBandwidth(v)).toBeLessThan(0.5 * silvermanBandwidth(v));
  });

  it('is not thrown off by an extreme outlier', () => {
    const v = sample(500, gauss);
    expect(sheatherJonesBandwidth([...v, 1e6]) / sheatherJonesBandwidth(v)).toBeCloseTo(1, 1);
  });

  it('is not thrown off by many exact zeros', () => {
    const v = sample(600, (r) => Math.exp(gauss(r)));
    expect(sheatherJonesBandwidth([...Array(400).fill(0), ...v])).toBe(sheatherJonesBandwidth(v));
  });

  it('never goes below the rounding step', () => {
    const v = sample(3000, (r) => Math.round(gauss(r) * 2) / 2);
    expect(sheatherJonesBandwidth(v)).toBeGreaterThanOrEqual(0.5);
  });

  it('does not take a hard bound for a sharp feature, and ignores far bounds', () => {
    const v = sample(2000, (r) => r() * 10);
    expect(sheatherJonesBandwidth(v, { lowerBound: 0, upperBound: 10 })).toBeGreaterThan(sheatherJonesBandwidth(v));
    expect(sheatherJonesBandwidth(v, { lowerBound: -1000 })).toBe(sheatherJonesBandwidth(v));
  });

  it('falls back to Silverman for few or identical values', () => {
    expect(sheatherJonesBandwidth([1, 2, 4])).toBe(silvermanBandwidth([1, 2, 4]));
    expect(sheatherJonesBandwidth(Array(50).fill(3))).toBeGreaterThan(0);
  });
});

describe('methods in computeViolin', () => {
  const opts: KdeOptions = { bandwidthAdjust: 1, cut: 4, resolution: 512 };

  it('all integrate to 1, including against a bound', () => {
    const v = sample(400, (r) => Math.exp(0.8 * gauss(r)));
    for (const bandwidthMethod of ['sheatherJones', 'adaptive', 'silverman'] as const) {
      const r = computeViolin(v, { ...opts, bandwidthMethod, lowerBound: 0 })!;
      const step = r.grid[1] - r.grid[0];
      const area = r.density.reduce((a, d, i) => a + d * step * (i === 0 || i === r.grid.length - 1 ? 0.5 : 1), 0);
      expect(area).toBeCloseTo(1, 2);
    }
  });

  it('adaptive is narrower in dense parts than in the tail', () => {
    const v = sample(400, (r) => Math.exp(0.8 * gauss(r)));
    const r = computeViolin(v, { ...opts, bandwidthMethod: 'adaptive', lowerBound: 0 })!;
    expect(r.bandwidthAt(quantileSorted(v, 0.3))).toBeLessThan(r.bandwidthAt(v[v.length - 1]) / 2);
  });

  it('a fixed bandwidth overrides the method', () => {
    const r = computeViolin(sample(50, gauss), { ...opts, bandwidth: 0.7 })!;
    expect(r.bandwidth).toBe(0.7);
    expect(r.bandwidthAt(0)).toBe(0.7);
  });

  it('evenly spaced values give a flat density, with bounds, for every method', () => {
    const v = Array.from({ length: 1000 }, (_, i) => (i + 0.5) / 100);
    for (const bandwidthMethod of ['sheatherJones', 'adaptive', 'silverman'] as const) {
      const r = computeViolin(v, { ...opts, bandwidthMethod, lowerBound: 0, upperBound: 10 })!;
      r.density.forEach((d) => expect(d).toBeCloseTo(0.1, 3));
    }
  });
});

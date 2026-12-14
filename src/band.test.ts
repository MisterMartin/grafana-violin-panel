import { densityBand, tQuantile975 } from './band';
import { computeViolin } from './kde';
import { gauss, rng } from './testdata';

const opts = { bandwidthAdjust: 1, cut: 0, resolution: 64 };
const noBounds = {};

/** Readings that share a per-day offset, like weather. */
function dailyData(r: () => number, nDays: number, perDay: number, daySd: number, noiseSd: number) {
  const values: number[] = [];
  const days: string[] = [];
  for (let d = 0; d < nDays; d++) {
    const offset = gauss(r) * daySd;
    for (let i = 0; i < perDay; i++) {
      values.push(offset + gauss(r) * noiseSd);
      days.push(`d${d}`);
    }
  }
  return { values, days };
}
const meanWidth = (b: { lower: number[]; upper: number[] }) =>
  b.upper.reduce((a, u, i) => a + u - b.lower[i], 0) / b.upper.length;

describe('tQuantile975', () => {
  it('matches tables', () => {
    expect(tQuantile975(4)).toBeCloseTo(2.776, 1);
    expect(tQuantile975(13)).toBeCloseTo(2.16, 2);
    expect(tQuantile975(1e6)).toBeCloseTo(1.96, 2);
  });
});

describe('densityBand', () => {
  it('brackets the density and is never negative', () => {
    const { values, days } = dailyData(rng(1), 14, 12, 1, 0.3);
    const r = computeViolin(values, opts)!;
    const b = densityBand(values, days, r, noBounds)!;
    r.density.forEach((d, i) => {
      expect(b.lower[i]).toBeGreaterThanOrEqual(0);
      expect(b.lower[i]).toBeLessThanOrEqual(d);
      expect(b.upper[i]).toBeGreaterThanOrEqual(d);
    });
  });

  it('is much wider by day than by reading when readings within a day are alike', () => {
    const { values, days } = dailyData(rng(2), 14, 12, 1, 0.3);
    const r = computeViolin(values, opts)!;
    const byDay = meanWidth(densityBand(values, days, r, noBounds)!);
    const byReading = meanWidth(densityBand(values, undefined, r, noBounds)!);
    expect(byDay / byReading).toBeGreaterThan(1.5);
  });

  it('has no width when every day is identical', () => {
    const values: number[] = [];
    const days: string[] = [];
    for (let d = 0; d < 10; d++) {
      for (const v of [1, 2, 3, 4]) {
        values.push(v);
        days.push(`d${d}`);
      }
    }
    expect(meanWidth(densityBand(values, days, computeViolin(values, opts)!, noBounds)!)).toBeCloseTo(0, 10);
  });

  it('agrees with resampling whole days', () => {
    const r = rng(3);
    const { values, days } = dailyData(r, 40, 12, 1, 0.5);
    const res = computeViolin(values, opts)!;
    const band = densityBand(values, days, res, noBounds)!;
    const mid = res.grid.findIndex((g) => g >= 0);
    const se = (band.upper[mid] - res.density[mid]) / tQuantile975(39);

    const draws: number[] = [];
    for (let b = 0; b < 2000; b++) {
      let sum = 0;
      for (let k = 0; k < 40; k++) {
        const d = Math.floor(r() * 40);
        for (let i = d * 12; i < (d + 1) * 12; i++) {
          sum += Math.exp(-0.5 * ((res.grid[mid] - values[i]) / res.bandwidth) ** 2);
        }
      }
      draws.push(sum / (Math.sqrt(2 * Math.PI) * res.bandwidth * values.length));
    }
    const mean = draws.reduce((a, b) => a + b, 0) / draws.length;
    const sd = Math.sqrt(draws.reduce((a, b) => a + (b - mean) ** 2, 0) / (draws.length - 1));
    expect(se / sd).toBeGreaterThan(0.93);
    expect(se / sd).toBeLessThan(1.08);
  });

  it('returns null with too few days or identical values', () => {
    const { values, days } = dailyData(rng(4), 4, 12, 1, 0.3);
    expect(densityBand(values, days, computeViolin(values, opts)!, noBounds)).toBeNull();
    const same = [2, 2, 2, 2, 2, 2];
    expect(densityBand(same, undefined, computeViolin(same, opts)!, noBounds)).toBeNull();
  });
});

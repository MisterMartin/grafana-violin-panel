import { computeViolin } from './kde';
import { halfWidthScales } from './scale';
import { ViolinScale } from './types';

const base = { bandwidthAdjust: 1, cut: 0, resolution: 256 };
const MAX_HALF = 50;

// Spread over 0-100, so densities are far below the spike's placeholder density of 1.
const wide = computeViolin(Array.from({ length: 101 }, (_, i) => i), base)!;
const narrow = computeViolin(Array.from({ length: 51 }, (_, i) => i / 2), base)!;
const spike = computeViolin([0, 0, 0], base)!;

describe('halfWidthScales', () => {
  it.each<ViolinScale>(['area', 'count', 'width'])('%s: an identical-value group does not change the others', (scale) => {
    const without = halfWidthScales([wide, narrow], scale, MAX_HALF);
    const withSpike = halfWidthScales([wide, narrow, spike], scale, MAX_HALF);
    expect(withSpike.slice(0, 2)).toEqual(without);

    // The widest violin fills its band.
    const widths = [wide, narrow].map((r, i) => r.maxDensity * withSpike[i]);
    expect(Math.max(...widths)).toBeCloseTo(MAX_HALF);
  });

  it('leaves room for the uncertainty band', () => {
    const banded = { ...wide, band: { maxUpper: wide.maxDensity * 2 } };
    expect(halfWidthScales([banded], 'area', MAX_HALF)[0] * wide.maxDensity).toBeCloseTo(MAX_HALF / 2);
  });

  it('gives finite scales when every group is identical-valued', () => {
    for (const s of halfWidthScales([spike, spike], 'area', MAX_HALF)) {
      expect(Number.isFinite(s)).toBe(true);
    }
  });
});

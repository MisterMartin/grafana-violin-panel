export type GroupBy = 'series' | 'category' | 'hourOfDay' | 'weekday' | 'month';

/**
 * How violin widths relate to each other (seaborn's density_norm):
 * - area:  every violin has the same area
 * - width: every violin has the same maximum width
 * - count: area is proportional to the number of observations
 */
export type ViolinScale = 'area' | 'width' | 'count';

/** What the uncertainty band treats as one independent draw from the distribution. */
export type BandUnit = 'value' | 'minute' | 'hour' | 'day' | 'week';

/**
 * How the bandwidth is chosen:
 * - sheatherJones: from the data's own curvature; keeps separate peaks apart
 * - adaptive: the same, then narrower where data is dense and wider where sparse
 * - silverman: rule of thumb that assumes one bell-shaped peak
 */
export type BandwidthMethod = 'sheatherJones' | 'adaptive' | 'silverman';

export const SCALE_OPTIONS: Array<{ value: ViolinScale; label: string }> = [
  { value: 'area', label: 'Same area' },
  { value: 'width', label: 'Same width' },
  { value: 'count', label: 'By count' },
];

export const SMOOTHING = { min: 0.2, max: 3, step: 0.1 };

/** Options that viewers can be given a control for, inside the panel. */
export type ViewerControl = 'groupBy' | 'scale' | 'bandwidthAdjust' | 'showBand';

export type ColorMode = 'single' | 'byGroup';

export interface ViolinOptions {
  groupBy: GroupBy;
  /** Column or label to split by when grouping by category. Empty = the first one found. */
  categoryField?: string;

  // Density
  bandwidthMethod: BandwidthMethod;
  bandwidth?: number;
  bandwidthAdjust: number;
  cut: number;
  lowerBound?: number;
  upperBound?: number;
  resolution: number;

  // Display
  scale: ViolinScale;
  violinWidth: number;
  showBox: boolean;
  /** 95% band around the outline, from the variation between independent units. */
  showBand: boolean;
  bandUnit: BandUnit;
  colorMode: ColorMode;
  color: string;
  fillOpacity: number;

  /** Controls shown in the panel itself. Missing in dashboards saved before this option existed. */
  viewerControls?: ViewerControl[];
}

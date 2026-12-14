import React, { useMemo } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2, PanelProps, formattedValueToString, getDisplayProcessor } from '@grafana/data';
import { measureText, useStyles2, useTheme2 } from '@grafana/ui';
import { PanelDataErrorView } from '@grafana/runtime';
import { ViolinOptions } from './types';
import { DensityBand, MIN_UNITS, countUnits, densityBand } from './band';
import { Group, buildGroups } from './grouping';
import { ViolinResult, computeViolin } from './kde';
import { fitText } from './labels';
import { halfWidthScales, isSpike } from './scale';
import { niceTicks } from './ticks';

const FONT_SIZE = 12;
const MARGIN = { top: 8, right: 8, bottom: 22 };
const WARNING_HEIGHT = 16;
const MIN_LABEL_WIDTH = 30;

interface Violin {
  group: Group;
  result: ViolinResult;
  band: DensityBand | null;
}

export const ViolinChart = ({ data, width, height, options, timeZone, id, fieldConfig }: PanelProps<ViolinOptions>) => {
  const theme = useTheme2();
  const styles = useStyles2(getStyles);

  const bandUnit = options.showBand ? options.bandUnit : 'value';
  const { groups, warning } = useMemo(
    () => buildGroups(data.series, options.groupBy, timeZone, bandUnit, options.categoryField),
    [data.series, options.groupBy, timeZone, bandUnit, options.categoryField]
  );

  const violins: Violin[] = useMemo(() => {
    const out: Violin[] = [];
    for (const group of groups) {
      const result = computeViolin(group.values, {
        bandwidth: options.bandwidth,
        bandwidthMethod: options.bandwidthMethod,
        bandwidthAdjust: options.bandwidthAdjust,
        cut: options.cut,
        lowerBound: options.lowerBound,
        upperBound: options.upperBound,
        resolution: options.resolution,
      });
      if (result) {
        out.push({ group, result, band: options.showBand ? densityBand(group.values, group.units, result, options) : null });
      }
    }
    return out;
  }, [
    groups,
    options.bandwidth,
    options.bandwidthMethod,
    options.bandwidthAdjust,
    options.cut,
    options.lowerBound,
    options.upperBound,
    options.resolution,
    options.showBand,
  ]);

  if (violins.length === 0) {
    return <PanelDataErrorView panelId={id} fieldConfig={fieldConfig} data={data} message={warning} needsNumberField />;
  }

  const tooFewUnits =
    options.showBand && violins.some((v) => !isSpike(v.result) && countUnits(v.group.values, v.group.units) < MIN_UNITS);
  const warnings = [warning, tooFewUnits && `Uncertainty band needs at least ${MIN_UNITS} ${bandUnit}s per violin`].filter(Boolean);
  const top = MARGIN.top + (warnings.length > 0 ? WARNING_HEIGHT : 0);

  // Units, decimals and axis min/max come from the (first) value field's standard options.
  const field = violins[0].group.field;
  const display = field.display ?? getDisplayProcessor({ field, theme });
  const fmt = (v: number) => formattedValueToString(display(v));

  let yMin = Infinity;
  let yMax = -Infinity;
  for (const { result } of violins) {
    yMin = Math.min(yMin, result.grid[0], result.stats.min);
    yMax = Math.max(yMax, result.grid[result.grid.length - 1], result.stats.max);
  }
  if (field.config.min != null) {
    yMin = field.config.min;
  }
  if (field.config.max != null) {
    yMax = field.config.max;
  }
  if (!(yMax > yMin)) {
    const pad = Math.abs(yMin) * 0.1 || 1;
    yMin -= pad;
    yMax += pad;
  }

  const plotHForTicks = Math.max(1, height - top - MARGIN.bottom);
  const ticks = niceTicks(yMin, yMax, Math.max(2, Math.floor(plotHForTicks / 40)));
  const tickLabels = ticks.map(fmt);
  const left = Math.ceil(Math.max(0, ...tickLabels.map((t) => measureText(t, FONT_SIZE).width))) + 10;

  const plotW = Math.max(1, width - left - MARGIN.right);
  const plotH = plotHForTicks;
  const yScale = (v: number) => top + plotH * (1 - (v - yMin) / (yMax - yMin));

  const band = plotW / violins.length;
  const maxHalf = (band / 2) * options.violinWidth;
  const widthScales = halfWidthScales(
    violins.map((v) => ({ ...v.result, band: v.band })),
    options.scale,
    maxHalf
  );

  // Shorten long names to their own slot, then thin out labels that would still collide
  // (e.g. 24 hours in a narrow panel).
  const labelWidth = (t: string) => measureText(t, FONT_SIZE).width;
  const labels = violins.map((v) => fitText(v.group.label, Math.max(MIN_LABEL_WIDTH, band - 6), labelWidth));
  const maxLabelW = Math.max(...labels.map(labelWidth));
  const labelEvery = Math.max(1, Math.ceil((maxLabelW + 6) / band));

  const palette = theme.visualization.palette;
  const colorFor = (i: number) =>
    theme.visualization.getColorByName(options.colorMode === 'byGroup' ? palette[i % palette.length] : options.color);
  const opacity = options.fillOpacity / 100;
  const clipId = `violin-clip-${id}`;

  return (
    <div className={styles.wrapper}>
      <svg width={width} height={height} className={styles.svg}>
        <defs>
          <clipPath id={clipId}>
            <rect x={left} y={top} width={plotW} height={plotH} />
          </clipPath>
        </defs>

        {ticks.map((t, i) => (
          <g key={`tick-${i}`}>
            <line
              x1={left}
              x2={left + plotW}
              y1={yScale(t)}
              y2={yScale(t)}
              stroke={theme.colors.border.weak}
              strokeWidth={1}
            />
            <text x={left - 6} y={yScale(t)} textAnchor="end" dominantBaseline="middle" className={styles.axisText}>
              {tickLabels[i]}
            </text>
          </g>
        ))}

        <g clipPath={`url(#${clipId})`}>
          {violins.map(({ group, result, band: uncertainty }, i) => {
            const cx = left + band * (i + 0.5);
            const color = colorFor(i);
            const s = widthScales[i];
            const { stats } = result;
            const iqr = stats.q3 - stats.q1;
            const whiskerLo = Math.max(stats.min, stats.q1 - 1.5 * iqr);
            const whiskerHi = Math.min(stats.max, stats.q3 + 1.5 * iqr);
            const boxHalf = Math.max(2, Math.min(6, maxHalf * 0.1));

            return (
              <g key={group.key}>
                <title>
                  {[
                    group.label,
                    `n: ${stats.n}`,
                    ...(uncertainty && group.units ? [`${bandUnit}s: ${countUnits(group.values, group.units)}`] : []),
                    `median: ${fmt(stats.median)}`,
                    `q1–q3: ${fmt(stats.q1)} – ${fmt(stats.q3)}`,
                    `min–max: ${fmt(stats.min)} – ${fmt(stats.max)}`,
                    `mean: ${fmt(stats.mean)}`,
                  ].join('\n')}
                </title>
                {!isSpike(result) ? (
                  <path
                    d={outlinePath(result.grid, result.density, cx, s, yScale)}
                    fill={color}
                    fillOpacity={opacity}
                    stroke={color}
                    strokeWidth={1}
                  />
                ) : (
                  <line
                    x1={cx - maxHalf}
                    x2={cx + maxHalf}
                    y1={yScale(stats.median)}
                    y2={yScale(stats.median)}
                    stroke={color}
                    strokeWidth={2}
                  />
                )}
                {uncertainty && (
                  <path
                    data-testid="uncertainty-band"
                    d={
                      outlinePath(result.grid, uncertainty.upper, cx, s, yScale) +
                      outlinePath(result.grid, uncertainty.lower, cx, s, yScale)
                    }
                    fillRule="evenodd"
                    fill={theme.colors.text.primary}
                    fillOpacity={0.25}
                  />
                )}
                {options.showBox && (
                  <g>
                    <line
                      x1={cx}
                      x2={cx}
                      y1={yScale(whiskerLo)}
                      y2={yScale(whiskerHi)}
                      stroke={theme.colors.text.secondary}
                      strokeWidth={1}
                    />
                    <rect
                      x={cx - boxHalf}
                      width={boxHalf * 2}
                      y={yScale(stats.q3)}
                      height={Math.max(1, yScale(stats.q1) - yScale(stats.q3))}
                      fill={theme.colors.text.secondary}
                    />
                    <circle
                      cx={cx}
                      cy={yScale(stats.median)}
                      r={Math.max(1.5, boxHalf * 0.6)}
                      fill={theme.colors.background.primary}
                    />
                  </g>
                )}
              </g>
            );
          })}
        </g>

        {violins.map(({ group }, i) =>
          i % labelEvery === 0 ? (
            <text
              key={`label-${group.key}`}
              x={left + band * (i + 0.5)}
              y={height - 6}
              textAnchor="middle"
              className={styles.axisText}
            >
              <title>{group.label}</title>
              {labels[i]}
            </text>
          ) : null
        )}
      </svg>
      {warnings.length > 0 && <div className={styles.warning}>{warnings.join('. ')}</div>}
    </div>
  );
};

/** Closed path: right half up the grid, then the mirrored left half back down. */
function outlinePath(
  grid: number[],
  density: number[],
  cx: number,
  s: number,
  yScale: (v: number) => number
): string {
  const right: string[] = [];
  const leftSide: string[] = [];
  for (let i = 0; i < grid.length; i++) {
    const y = yScale(grid[i]).toFixed(2);
    const dx = density[i] * s;
    right.push(`${(cx + dx).toFixed(2)},${y}`);
    leftSide.push(`${(cx - dx).toFixed(2)},${y}`);
  }
  leftSide.reverse();
  return `M${right.join('L')}L${leftSide.join('L')}Z`;
}

const getStyles = (theme: GrafanaTheme2) => ({
  wrapper: css`
    position: relative;
  `,
  svg: css`
    display: block;
  `,
  axisText: css`
    fill: ${theme.colors.text.secondary};
    font-size: ${FONT_SIZE}px;
  `,
  warning: css`
    position: absolute;
    top: 0;
    right: 4px;
    font-size: ${theme.typography.bodySmall.fontSize};
    color: ${theme.colors.warning.text};
  `,
});

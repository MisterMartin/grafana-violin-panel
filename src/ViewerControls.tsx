import React, { useId } from 'react';
import { css } from '@emotion/css';
import { DataFrame, GrafanaTheme2 } from '@grafana/data';
import { Button, Combobox, InlineSwitch, RadioButtonGroup, useStyles2 } from '@grafana/ui';
import { usefulGroupings } from './controls';
import { SCALE_OPTIONS, SMOOTHING, ViewerControl, ViolinOptions } from './types';

interface Props {
  /** The options in effect, with the viewer's choices applied. */
  options: ViolinOptions;
  frames: DataFrame[];
  changed: boolean;
  onChoose: <K extends ViewerControl>(control: K, value: ViolinOptions[K]) => void;
  onReset: () => void;
}

/** Controls drawn inside the panel, for anyone viewing the dashboard. The author picks which ones appear. */
export const ViewerControls = ({ options, frames, changed, onChoose, onReset }: Props) => {
  const styles = useStyles2(getStyles);
  const id = useId();
  const shown = new Set(options.viewerControls);

  return (
    <div className={styles.row}>
      {shown.has('groupBy') && (
        <div className={styles.item}>
          <label htmlFor={`${id}-group`}>Group by</label>
          <Combobox
            id={`${id}-group`}
            width={16}
            options={usefulGroupings(frames, options.groupBy)}
            value={options.groupBy}
            onChange={(option) => onChoose('groupBy', option.value)}
          />
        </div>
      )}
      {shown.has('scale') && (
        <RadioButtonGroup
          aria-label="Width scaling"
          size="sm"
          options={SCALE_OPTIONS}
          value={options.scale}
          onChange={(value) => onChoose('scale', value)}
        />
      )}
      {shown.has('bandwidthAdjust') && (
        <div className={styles.item}>
          <label htmlFor={`${id}-smoothing`}>Smoothing</label>
          <input
            id={`${id}-smoothing`}
            className={styles.slider}
            type="range"
            {...SMOOTHING}
            value={options.bandwidthAdjust}
            onChange={(event) => onChoose('bandwidthAdjust', event.currentTarget.valueAsNumber)}
          />
          <span className={styles.number}>{options.bandwidthAdjust.toFixed(1)}×</span>
        </div>
      )}
      {shown.has('showBand') && (
        <InlineSwitch
          id={`${id}-band`}
          label="Uncertainty band"
          showLabel
          transparent
          value={options.showBand}
          onChange={(event) => onChoose('showBand', event.currentTarget.checked)}
        />
      )}
      <Button
        size="sm"
        variant="secondary"
        fill="text"
        disabled={!changed}
        onClick={onReset}
        tooltip="Go back to the dashboard's settings"
      >
        Reset
      </Button>
    </div>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  row: css`
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: ${theme.spacing(0.5, 2)};
    font-size: ${theme.typography.bodySmall.fontSize};
    color: ${theme.colors.text.secondary};
  `,
  item: css`
    display: flex;
    align-items: center;
    gap: ${theme.spacing(1)};
    white-space: nowrap;

    label {
      margin: 0;
    }
  `,
  slider: css`
    width: 110px;
    color-scheme: ${theme.isDark ? 'dark' : 'light'};
  `,
  number: css`
    min-width: 2.5em;
    font-variant-numeric: tabular-nums;
  `,
});

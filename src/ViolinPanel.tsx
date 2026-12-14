import React, { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2, PanelProps } from '@grafana/data';
import { Button, useStyles2 } from '@grafana/ui';
import { ViewerControls } from './ViewerControls';
import { ViolinChart } from './ViolinChart';
import { ViewerChoices, applyChoices, choose, hasChoices } from './controls';
import { ViolinOptions } from './types';

/** In panels narrower than this, the controls start folded away behind a button. */
const NARROW = 450;
const MIN_CHART_HEIGHT = 100;

/** The chart, with the viewer's controls above it if the dashboard's author turned any on. */
export const ViolinPanel = (props: PanelProps<ViolinOptions>) => {
  const { options, width, height, data } = props;
  const styles = useStyles2(getStyles);
  const [choices, setChoices] = useState<ViewerChoices>({});
  const [open, setOpen] = useState(false);

  const current = useMemo(() => applyChoices(options, choices), [options, choices]);
  // Lets the controls respond at once while a large chart catches up.
  const drawn = useDeferredValue(current);

  const hasControls = (options.viewerControls ?? []).length > 0;
  const narrow = width < NARROW;
  const [controlsRef, controlsHeight] = useHeight(hasControls);

  if (!hasControls) {
    return <ViolinChart {...props} />;
  }

  const chartHeight = Math.max(MIN_CHART_HEIGHT, height - controlsHeight);
  return (
    <div className={styles.panel} style={{ width, height }}>
      <div ref={controlsRef} className={styles.controls}>
        {narrow && (
          <Button
            size="sm"
            variant="secondary"
            fill="text"
            icon={open ? 'angle-down' : 'angle-right'}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            Controls
          </Button>
        )}
        {(!narrow || open) && (
          <ViewerControls
            options={current}
            frames={data.series}
            changed={hasChoices(options, choices)}
            onChoose={(control, value) => setChoices((c) => choose(c, options, control, value))}
            onReset={() => setChoices({})}
          />
        )}
      </div>
      <div style={{ height: chartHeight }}>
        <ViolinChart {...props} options={drawn} height={chartHeight} />
      </div>
    </div>
  );
};

/** Height of an element, kept up to date as its contents wrap. */
function useHeight(present: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const measure = () => setHeight(element.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [present]);
  return [ref, height] as const;
}

const getStyles = (theme: GrafanaTheme2) => ({
  panel: css`
    overflow: hidden auto;
  `,
  controls: css`
    /* Room for the focus outline, which the panel would otherwise cut off. */
    padding: ${theme.spacing(0.5)};
  `,
});

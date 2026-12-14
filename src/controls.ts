import { DataFrame, FieldType } from '@grafana/data';
import { categoryNames } from './grouping';
import { GroupBy, ViewerControl, ViolinOptions } from './types';

/**
 * Choices a viewer has made with the controls in the panel. They last until the page is reloaded
 * and never change the dashboard. Each one remembers the saved option it replaced, so that
 * editing that option in the panel editor takes over again.
 */
export type ViewerChoices = {
  [K in ViewerControl]?: { value: ViolinOptions[K]; saved: ViolinOptions[K] };
};

export function choose<K extends ViewerControl>(
  choices: ViewerChoices,
  options: ViolinOptions,
  control: K,
  value: ViolinOptions[K]
): ViewerChoices {
  const next = { ...choices };
  delete next[control];
  return value === options[control] ? next : { ...next, [control]: { value, saved: options[control] } };
}

/** The choices that still apply: the control is shown and its saved option hasn't been edited since. */
function activeChoices(options: ViolinOptions, choices: ViewerChoices): Partial<ViolinOptions> {
  return Object.fromEntries(
    (options.viewerControls ?? []).flatMap((control) => {
      const choice = choices[control];
      return choice && choice.saved === options[control] ? [[control, choice.value]] : [];
    })
  );
}

export function applyChoices(options: ViolinOptions, choices: ViewerChoices): ViolinOptions {
  return { ...options, ...activeChoices(options, choices) };
}

export function hasChoices(options: ViolinOptions, choices: ViewerChoices): boolean {
  return Object.keys(activeChoices(options, choices)).length > 0;
}

export const GROUP_BY_OPTIONS: Array<{ value: GroupBy; label: string }> = [
  { value: 'series', label: 'Series' },
  { value: 'category', label: 'Category' },
  { value: 'hourOfDay', label: 'Hour of day' },
  { value: 'weekday', label: 'Weekday' },
  { value: 'month', label: 'Month' },
];

/** Groupings the data can support, plus the current one so that it is never missing from the list. */
export function usefulGroupings(frames: DataFrame[], current: GroupBy) {
  const hasTime = frames.some((f) => f.fields.some((field) => field.type === FieldType.time));
  const hasCategory = categoryNames(frames).length > 0;
  return GROUP_BY_OPTIONS.filter(({ value }) => {
    if (value === current || value === 'series') {
      return true;
    }
    return value === 'category' ? hasCategory : hasTime;
  });
}

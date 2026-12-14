/** @jest-environment jsdom */
// jsdom because @grafana/data expects a browser when it loads.
import { FieldType, toDataFrame } from '@grafana/data';
import { applyChoices, choose, hasChoices, usefulGroupings } from './controls';
import { ViolinOptions } from './types';

const saved = {
  groupBy: 'hourOfDay',
  scale: 'area',
  bandwidthAdjust: 1,
  showBand: false,
  viewerControls: ['groupBy', 'bandwidthAdjust', 'showBand'],
} as ViolinOptions;

describe('viewer choices', () => {
  it('replace the saved options without changing them', () => {
    const choices = choose(choose({}, saved, 'groupBy', 'month'), saved, 'showBand', true);
    expect(applyChoices(saved, choices)).toEqual({ ...saved, groupBy: 'month', showBand: true });
    expect(saved.groupBy).toBe('hourOfDay');
  });

  it('are gone once the viewer is back at the saved value', () => {
    const there = choose({}, saved, 'bandwidthAdjust', 2);
    expect(hasChoices(saved, there)).toBe(true);
    expect(hasChoices(saved, choose(there, saved, 'bandwidthAdjust', 1))).toBe(false);
  });

  it('give way when the author edits that option, but not another', () => {
    const choices = choose({}, saved, 'groupBy', 'month');
    expect(applyChoices({ ...saved, groupBy: 'weekday' }, choices).groupBy).toBe('weekday');
    expect(applyChoices({ ...saved, scale: 'width' }, choices).groupBy).toBe('month');
  });

  it('are ignored when the control is not shown', () => {
    const choices = choose({}, saved, 'scale', 'count');
    expect(applyChoices(saved, choices).scale).toBe('area');
    expect(hasChoices(saved, choices)).toBe(false);
  });

  it('do nothing in dashboards saved before the option existed', () => {
    const old = { ...saved, viewerControls: undefined };
    expect(applyChoices(old, choose({}, old, 'groupBy', 'month'))).toEqual(old);
  });
});

describe('usefulGroupings', () => {
  const number = { name: 'v', type: FieldType.number, values: [1] };
  const time = { name: 'time', type: FieldType.time, values: [0] };
  const site = { name: 'site', type: FieldType.string, values: ['a'] };
  const values = (fields: object[], current: ViolinOptions['groupBy'] = 'series') =>
    usefulGroupings([toDataFrame({ fields })], current).map((o) => o.value);

  it('offers time groupings only with a time field, and category only with a category', () => {
    expect(values([number])).toEqual(['series']);
    expect(values([time, number])).toEqual(['series', 'hourOfDay', 'weekday', 'month']);
    expect(values([site, number])).toEqual(['series', 'category']);
  });

  it('always includes the current one', () => {
    expect(values([number], 'month')).toEqual(['series', 'month']);
  });
});

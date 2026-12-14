/** @jest-environment jsdom */
// jsdom because @grafana/data expects a browser when it loads.
import { FieldType, toDataFrame } from '@grafana/data';
import { MAX_CATEGORIES, buildGroups, categoryNames, unitLabel } from './grouping';

const HOUR = 3600_000;
const T0 = Date.UTC(2026, 11, 1); // Tuesday 2026-12-01 00:00 UTC

/** Hourly readings whose value is their own UTC hour. */
function hourly(hours: number, start = T0) {
  const time = Array.from({ length: hours }, (_, i) => start + i * HOUR);
  return toDataFrame({
    refId: 'A',
    fields: [
      { name: 'time', type: FieldType.time, values: time },
      { name: 'v', type: FieldType.number, values: time.map((t) => new Date(t).getUTCHours()) },
    ],
  });
}

describe('time grouping', () => {
  it('buckets by hour of day in the given time zone', () => {
    const { groups } = buildGroups([hourly(240)], 'hourOfDay', 'America/Phoenix');
    expect(groups).toHaveLength(24);
    expect(groups[0].label).toBe('00');
    expect(groups[0].values).toEqual(Array(10).fill(7)); // Phoenix is UTC-7
  });

  it('buckets by weekday and month', () => {
    const weekday = buildGroups([hourly(24)], 'weekday', 'utc').groups;
    expect(weekday.map((g) => g.label)).toEqual(['Tue']);
    const month = buildGroups([hourly(24 * 40)], 'month', 'utc').groups;
    expect(month.map((g) => [g.label, g.values.length])).toEqual([
      ['Jan', 9 * 24],
      ['Dec', 31 * 24],
    ]);
  });

  it('warns about ignored series and missing time', () => {
    expect(buildGroups([hourly(24), hourly(24)], 'weekday', 'utc').warning).toMatch(/1 other series ignored/);
    const noTime = toDataFrame({ fields: [{ name: 'v', type: FieldType.number, values: [1, 2] }] });
    expect(buildGroups([noTime], 'weekday', 'utc').warning).toMatch(/needs a time field/);
  });
});

describe('independent units', () => {
  const unitCount = (unit: 'minute' | 'hour' | 'day' | 'week') =>
    new Set(buildGroups([hourly(24 * 14)], 'series', 'utc', unit).groups[0].units).size;

  it('labels minutes, hours, days and weeks', () => {
    expect(unitCount('minute')).toBe(24 * 14);
    expect(unitLabel(T0, 'utc', 'minute')).not.toBe(unitLabel(T0 + 60_000, 'utc', 'minute'));
    expect(unitLabel(T0, 'utc', 'minute')).toBe(unitLabel(T0 + 59_000, 'utc', 'minute'));
    expect(unitCount('hour')).toBe(24 * 14);
    expect(unitCount('day')).toBe(14);
    expect(unitCount('week')).toBe(3); // Tue to Mon two weeks later touches three ISO weeks
  });

  it('uses the local day', () => {
    expect(unitLabel(T0, 'America/Phoenix', 'day')).toBe('2026-11-30');
    expect(unitLabel(T0, 'utc', 'day')).toBe('2026-12-01');
  });

  it('keeps a week together across new year', () => {
    const thu = unitLabel(Date.UTC(2026, 11, 31), 'utc', 'week');
    expect(unitLabel(Date.UTC(2027, 0, 1), 'utc', 'week')).toBe(thu);
  });

  it('counts the repeated hour twice when clocks go back', () => {
    const before = Date.UTC(2026, 10, 1, 7, 30); // 01:30 MDT
    expect(unitLabel(before, 'America/Denver', 'hour')).not.toBe(unitLabel(before + HOUR, 'America/Denver', 'hour'));
  });

  it('has no labels for single values or when there is no time field', () => {
    expect(buildGroups([hourly(24)], 'series', 'utc', 'value').groups[0].units).toBeUndefined();
    const noTime = toDataFrame({ fields: [{ name: 'v', type: FieldType.number, values: [1, 2] }] });
    expect(buildGroups([noTime], 'series', 'utc', 'day').groups[0].units).toBeUndefined();
  });

  it('keeps the same values whichever unit is chosen', () => {
    const frame = toDataFrame({
      fields: [
        { name: 'time', type: FieldType.time, values: [T0, null, T0 + HOUR] },
        { name: 'v', type: FieldType.number, values: [1, 2, 3] },
      ],
    });
    const g = buildGroups([frame], 'series', 'utc', 'day').groups[0];
    expect(g.values).toEqual([1, 2, 3]);
    expect(g.units).toHaveLength(3);
    expect(new Set(g.units).size).toBe(2);
  });
});

describe('category grouping', () => {
  const num = (name: string, values: Array<number | null>, labels?: Record<string, string>) => ({
    name,
    type: FieldType.number,
    values,
    labels,
  });
  const text = (name: string, values: Array<string | null>) => ({ name, type: FieldType.string, values });
  const time = (values: number[]) => ({ name: 'time', type: FieldType.time, values });
  const shape = (r: ReturnType<typeof buildGroups>) => r.groups.map((g) => [g.label, g.values]);
  const byCategory = (frames: Parameters<typeof buildGroups>[0], field?: string) =>
    buildGroups(frames, 'category', 'utc', 'value', field);

  it('splits a table by its text column, in natural order', () => {
    const table = toDataFrame({
      fields: [text('site', ['site 10', 'site 2', 'site 10', 'site 2']), num('v', [1, 2, 3, null])],
    });
    const r = byCategory([table]);
    expect(shape(r)).toEqual([
      ['site 2', [2]],
      ['site 10', [1, 3]],
    ]);
    expect(r.warning).toBeUndefined();
  });

  it('uses the chosen column, including a numeric one', () => {
    const table = toDataFrame({
      fields: [text('site', ['a', 'b']), num('machine', [7, 7]), num('v', [1, 2])],
    });
    expect(shape(byCategory([table], 'machine'))).toEqual([['7', [1, 2]]]);
    expect(categoryNames([table])).toEqual(['site', 'machine', 'v']);
  });

  it('pools labelled series that share a label value', () => {
    const series = (site: string, host: string, v: number) =>
      toDataFrame({ fields: [time([T0]), num('Value', [v], { site, host })] });
    const frames = [series('b', 'h1', 1), series('a', 'h2', 2), series('b', 'h3', 3)];
    expect(categoryNames(frames)).toEqual(['site', 'host']);
    expect(shape(byCategory(frames, 'site'))).toEqual([
      ['a', [2]],
      ['b', [1, 3]],
    ]);
  });

  it('never mixes different measurements', () => {
    const table = toDataFrame({ fields: [text('site', ['a']), num('temp', [20]), num('rh', [55])] });
    const r = byCategory([table]);
    expect(shape(r)).toEqual([['a', [20]]]);
    expect(r.warning).toMatch(/only "temp"; ignored: rh/);
  });

  it('keeps values that have no category', () => {
    const table = toDataFrame({ fields: [text('site', ['a', null, '']), num('v', [1, 2, 3])] });
    expect(shape(byCategory([table]))).toContainEqual(['(none)', [2, 3]]);
  });

  it('labels independent units when there is a time column', () => {
    const table = toDataFrame({
      fields: [time([T0, T0 + HOUR, T0 + 24 * HOUR]), text('site', ['a', 'a', 'a']), num('v', [1, 2, 3])],
    });
    const g = buildGroups([table], 'category', 'utc', 'day').groups[0];
    expect(g.units).toEqual(['2026-12-01', '2026-12-01', '2026-12-02']);
  });

  it('limits the number of violins and says so', () => {
    const ids = Array.from({ length: 150 }, (_, i) => `id${i}`);
    const r = byCategory([toDataFrame({ fields: [text('id', ids), num('v', ids.map((_, i) => i))] })]);
    expect(r.groups).toHaveLength(MAX_CATEGORIES);
    expect(r.warning).toMatch(/100 largest of 150/);
  });

  it('explains when there is nothing to split by', () => {
    const plain = toDataFrame({ fields: [num('v', [1, 2])] });
    expect(byCategory([plain]).warning).toMatch(/needs a text column/);
    expect(byCategory([plain], 'gone').warning).toMatch(/named "gone"/);
  });
});

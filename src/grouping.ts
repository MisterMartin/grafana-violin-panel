import { DataFrame, Field, FieldType, TimeZone, dateTimeFormat, getFieldDisplayName } from '@grafana/data';
import { BandUnit, GroupBy } from './types';

export interface Group {
  key: string;
  label: string;
  values: number[];
  /** Independent unit (minute, hour, day or week) of each value, when asked for and the data has times. */
  units?: string[];
  /** The field the values came from: supplies unit, decimals and min/max. */
  field: Field;
}

export interface GroupResult {
  groups: Group[];
  warning?: string;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Split query results into the groups that become violins. `unit` also labels each value with its minute, hour, day or week. */
export function buildGroups(
  frames: DataFrame[],
  groupBy: GroupBy,
  timeZone: TimeZone,
  unit: BandUnit = 'value',
  categoryField?: string
): GroupResult {
  switch (groupBy) {
    case 'series':
      return seriesGroups(frames, timeZone, unit);
    case 'category':
      return categoryGroups(frames, categoryField, timeZone, unit);
    default:
      return timeGroups(frames, groupBy, timeZone, unit);
  }
}

/** More violins than this can't be read, and usually mean the wrong column was picked. */
export const MAX_CATEGORIES = 100;
const NO_CATEGORY = '(none)';

const isCategorical = (f: Field) => f.type === FieldType.string || f.type === FieldType.boolean;

/** Columns and series labels that can split the data: text and true/false columns first, then labels, then numbers. */
export function categoryNames(frames: DataFrame[]): string[] {
  const fields = frames.flatMap((f) => f.fields);
  const numbers = fields.filter((f) => f.type === FieldType.number);
  return [
    ...new Set([
      ...fields.filter(isCategorical).map((f) => f.name),
      ...numbers.flatMap((f) => Object.keys(f.labels ?? {})),
      // A numeric column (e.g. a site number) can be a category only if another is left to plot.
      ...frames.flatMap((frame) => {
        const own = frame.fields.filter((f) => f.type === FieldType.number);
        return own.length > 1 ? own.map((f) => f.name) : [];
      }),
    ]),
  ];
}

/**
 * One violin per distinct value of a column, or of a label on the series.
 * Only one measurement is plotted: the first numeric field that has the
 * category, pooled with fields of the same name in other series and queries.
 */
function categoryGroups(
  frames: DataFrame[],
  requested: string | undefined,
  timeZone: TimeZone,
  unit: BandUnit
): GroupResult {
  const category =
    requested ||
    frames.flatMap((f) => f.fields).find(isCategorical)?.name ||
    frames.flatMap((f) => f.fields).flatMap((f) => (f.type === FieldType.number ? Object.keys(f.labels ?? {}) : []))[0];
  if (!category) {
    return { groups: [], warning: 'Grouping by category needs a text column or labelled series' };
  }

  const byValue = new Map<string, Group>();
  const ignored = new Set<string>();
  let measure: string | undefined;
  for (const frame of frames) {
    const column = frame.fields.find((f) => f.name === category && f.type !== FieldType.time);
    const time = frame.fields.find((f) => f.type === FieldType.time);
    for (const field of frame.fields) {
      if (field.type !== FieldType.number || field === column) {
        continue;
      }
      const label = field.labels?.[category];
      if (!column && label === undefined) {
        ignored.add(field.name);
        continue;
      }
      measure ??= field.name;
      if (field.name !== measure) {
        ignored.add(field.name);
        continue;
      }
      for (let i = 0; i < field.values.length; i++) {
        const v = field.values[i];
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          continue;
        }
        const raw = column ? column.values[i] : label;
        const name = raw == null || raw === '' ? NO_CATEGORY : String(raw);
        let group = byValue.get(name);
        if (!group) {
          group = { key: `category/${name}`, label: name, values: [], units: time && unit !== 'value' ? [] : undefined, field };
          byValue.set(name, group);
        }
        group.values.push(v);
        if (unit !== 'value' && group.units) {
          const t = time?.values[i];
          // A value without a time can't be placed, so it is a unit of its own.
          group.units.push(t == null ? `#${frame.refId}/${i}` : unitLabel(t, timeZone, unit));
        }
      }
    }
  }
  if (measure === undefined) {
    return { groups: [], warning: `No numeric values found with a column or label named "${category}"` };
  }

  const warnings: string[] = [];
  if (ignored.size > 0) {
    warnings.push(`Grouping by category uses only "${measure}"; ignored: ${[...ignored].join(', ')}`);
  }
  let groups = [...byValue.values()];
  if (groups.length > MAX_CATEGORIES) {
    warnings.push(`Showing the ${MAX_CATEGORIES} largest of ${groups.length} categories`);
    groups = groups.sort((a, b) => b.values.length - a.values.length).slice(0, MAX_CATEGORIES);
  }
  // Natural order, so "site 2" comes before "site 10".
  groups.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  return { groups, warning: warnings.join('. ') || undefined };
}

/** One violin per numeric field across all frames. */
function seriesGroups(frames: DataFrame[], timeZone: TimeZone, unit: BandUnit): GroupResult {
  const groups: Group[] = [];
  for (const frame of frames) {
    const time = unit !== 'value' ? frame.fields.find((f) => f.type === FieldType.time) : undefined;
    for (const field of frame.fields) {
      if (field.type !== FieldType.number) {
        continue;
      }
      const label = getFieldDisplayName(field, frame, frames);
      const key = `${frame.refId ?? ''}/${label}/${groups.length}`;
      groups.push({ key, label, ...finiteValues(field, time, timeZone, unit), field });
    }
  }
  return { groups: groups.filter((g) => g.values.length > 0) };
}

/**
 * One violin per hour of day, weekday or month, from the first numeric field
 * that has a time field alongside it. Buckets use the dashboard time zone.
 */
function timeGroups(
  frames: DataFrame[],
  groupBy: Exclude<GroupBy, 'series' | 'category'>,
  timeZone: TimeZone,
  unit: BandUnit
): GroupResult {
  let chosen: { time: Field; value: Field } | undefined;
  let numericCount = 0;
  for (const frame of frames) {
    const time = frame.fields.find((f) => f.type === FieldType.time);
    for (const field of frame.fields) {
      if (field.type !== FieldType.number) {
        continue;
      }
      numericCount++;
      if (!chosen && time) {
        chosen = { time, value: field };
      }
    }
  }
  if (!chosen) {
    return { groups: [], warning: numericCount ? 'Grouping by time needs a time field' : undefined };
  }

  const size = groupBy === 'hourOfDay' ? 24 : groupBy === 'weekday' ? 7 : 12;
  // moment format tokens: H = hour 0-23, E = ISO weekday 1-7 (Mon=1), M = month 1-12
  const token = groupBy === 'hourOfDay' ? 'H' : groupBy === 'weekday' ? 'E' : 'M';
  const offset = groupBy === 'hourOfDay' ? 0 : 1;
  const buckets: number[][] = Array.from({ length: size }, () => []);
  const unitBuckets: string[][] = Array.from({ length: size }, () => []);

  const times = chosen.time.values;
  const vals = chosen.value.values;
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i];
    const t = times[i];
    if (typeof v !== 'number' || !Number.isFinite(v) || t == null) {
      continue;
    }
    const idx = parseInt(dateTimeFormat(t, { format: token, timeZone }), 10) - offset;
    if (idx >= 0 && idx < size) {
      buckets[idx].push(v);
      if (unit !== 'value') {
        unitBuckets[idx].push(unitLabel(t, timeZone, unit));
      }
    }
  }

  const label = (i: number) =>
    groupBy === 'hourOfDay' ? String(i).padStart(2, '0') : groupBy === 'weekday' ? WEEKDAYS[i] : MONTHS[i];

  const groups = buckets
    .map((values, i) => ({
      key: `${groupBy}/${i}`,
      label: label(i),
      values,
      units: unit !== 'value' ? unitBuckets[i] : undefined,
      field: chosen!.value,
    }))
    .filter((g) => g.values.length > 0);

  const warning =
    numericCount > 1
      ? `Grouping by time uses only "${getFieldDisplayName(chosen.value)}"; ${numericCount - 1} other series ignored`
      : undefined;
  return { groups, warning };
}

// moment format tokens. Hours carry the UTC offset, so the repeated hour when
// clocks go back counts as two. GGGG-WW is the ISO week (starts Monday).
const UNIT_FORMATS: Record<Exclude<BandUnit, 'value'>, string> = {
  minute: 'YYYY-MM-DD HH:mm Z',
  hour: 'YYYY-MM-DD HH Z',
  day: 'YYYY-MM-DD',
  week: 'GGGG-WW',
};

/** The local minute, hour, day or week that a time falls in. */
export function unitLabel(t: number, timeZone: TimeZone, unit: Exclude<BandUnit, 'value'>): string {
  return dateTimeFormat(t, { format: UNIT_FORMATS[unit], timeZone });
}

/** Finite values of a field and, given its time field, the independent unit of each. */
function finiteValues(
  field: Field,
  time: Field | undefined,
  timeZone: TimeZone,
  unit: BandUnit
): Pick<Group, 'values' | 'units'> {
  const values: number[] = [];
  const units: string[] = [];
  for (let i = 0; i < field.values.length; i++) {
    const v = field.values[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      continue;
    }
    values.push(v);
    if (time && unit !== 'value') {
      const t = time.values[i];
      // A value without a time can't be placed, so it is a unit of its own.
      units.push(t == null ? `#${i}` : unitLabel(t, timeZone, unit));
    }
  }
  return { values, units: time && unit !== 'value' ? units : undefined };
}

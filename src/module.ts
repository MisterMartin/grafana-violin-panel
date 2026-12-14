import { FieldConfigProperty, PanelPlugin } from '@grafana/data';
import { ViolinPanel } from './ViolinPanel';
import { GROUP_BY_OPTIONS } from './controls';
import { categoryNames } from './grouping';
import { SCALE_OPTIONS, SMOOTHING, ViolinOptions } from './types';

export const plugin = new PanelPlugin<ViolinOptions>(ViolinPanel)
  // Keep Unit, Decimals, Min, Max, Display name: they format and bound the value axis.
  .useFieldConfig({
    disableStandardOptions: [
      FieldConfigProperty.Color,
      FieldConfigProperty.Thresholds,
      FieldConfigProperty.Mappings,
      FieldConfigProperty.Links,
      FieldConfigProperty.NoValue,
    ],
  })
  .setPanelOptions((builder) =>
    builder
      .addSelect({
        path: 'groupBy',
        name: 'Group by',
        description: 'What each violin represents. Time groupings use the dashboard time zone.',
        defaultValue: 'series',
        settings: {
          options: GROUP_BY_OPTIONS,
        },
      })

      .addSelect({
        path: 'categoryField',
        name: 'Category',
        description: 'Column or series label to split by: one violin per distinct value. Empty: the first one found.',
        settings: {
          options: [],
          isClearable: true,
          getOptions: async (context) => categoryNames(context.data).map((name) => ({ value: name, label: name })),
        },
        showIf: (o) => o.groupBy === 'category',
      })

      .addSelect({
        path: 'bandwidthMethod',
        name: 'Bandwidth method',
        category: ['Density'],
        description:
          'How the amount of smoothing is chosen. Sheather–Jones: from the shape of the data, works for most. Adaptive: also varies it along the violin, for narrow and broad features together. Silverman: assumes one bell-shaped peak, so it can blur separate peaks together.',
        defaultValue: 'sheatherJones',
        settings: {
          options: [
            { value: 'sheatherJones', label: 'Sheather–Jones' },
            { value: 'adaptive', label: 'Adaptive' },
            { value: 'silverman', label: 'Silverman' },
          ],
        },
      })
      .addSliderInput({
        path: 'bandwidthAdjust',
        name: 'Smoothing',
        category: ['Density'],
        description: 'Multiplier on the bandwidth. Lower shows more detail, higher is smoother.',
        defaultValue: 1,
        settings: SMOOTHING,
      })
      .addNumberInput({
        path: 'bandwidth',
        name: 'Bandwidth',
        category: ['Density'],
        description: "Fixed kernel bandwidth in data units. Empty: chosen by the method above, per violin.",
        settings: { placeholder: 'auto', min: 0 },
      })
      .addNumberInput({
        path: 'lowerBound',
        name: 'Lower bound',
        category: ['Density'],
        description: 'Hard minimum of the variable (e.g. 0 for VPD). The density is reflected here and never drawn below it.',
        settings: { placeholder: 'none' },
      })
      .addNumberInput({
        path: 'upperBound',
        name: 'Upper bound',
        category: ['Density'],
        description: 'Hard maximum of the variable (e.g. 100 for relative humidity).',
        settings: { placeholder: 'none' },
      })
      .addNumberInput({
        path: 'cut',
        name: 'Extend tails',
        category: ['Density'],
        description: 'How far past the smallest and largest value to draw, in bandwidths. 0 clips to the data.',
        defaultValue: 0,
        settings: { min: 0, max: 5 },
      })
      .addNumberInput({
        path: 'resolution',
        name: 'Resolution',
        category: ['Density'],
        description: 'Points along each violin outline.',
        defaultValue: 128,
        settings: { min: 16, max: 1024, integer: true },
      })

      .addRadio({
        path: 'scale',
        name: 'Width scaling',
        category: ['Display'],
        defaultValue: 'area',
        settings: {
          options: SCALE_OPTIONS,
        },
      })
      .addSliderInput({
        path: 'violinWidth',
        name: 'Violin width',
        category: ['Display'],
        defaultValue: 0.8,
        settings: { min: 0.1, max: 1, step: 0.05 },
      })
      .addBooleanSwitch({
        path: 'showBox',
        name: 'Inner box plot',
        category: ['Display'],
        description: 'Median, interquartile range and 1.5×IQR whiskers.',
        defaultValue: true,
      })
      .addBooleanSwitch({
        path: 'showBand',
        name: 'Uncertainty band',
        category: ['Display'],
        description:
          'Shade how far the outline could move with a different sample of the same size (95% at each height).',
        defaultValue: false,
      })
      .addSelect({
        path: 'bandUnit',
        name: 'Independent unit',
        category: ['Display'],
        description:
          'How far apart readings must be before they tell you something new. Choose a period longer than conditions usually persist: too short makes the band too narrow. Each violin needs at least 5 units. Without a time field, every value counts as independent.',
        defaultValue: 'day',
        settings: {
          options: [
            { value: 'value', label: 'Value' },
            { value: 'minute', label: 'Minute' },
            { value: 'hour', label: 'Hour' },
            { value: 'day', label: 'Day' },
            { value: 'week', label: 'Week' },
          ],
        },
        showIf: (o) => o.showBand,
      })
      .addRadio({
        path: 'colorMode',
        name: 'Color',
        category: ['Display'],
        defaultValue: 'single',
        settings: {
          options: [
            { value: 'single', label: 'Single' },
            { value: 'byGroup', label: 'Per violin' },
          ],
        },
      })
      .addColorPicker({
        path: 'color',
        name: 'Violin color',
        category: ['Display'],
        defaultValue: 'green',
        showIf: (o) => o.colorMode === 'single',
      })
      .addSliderInput({
        path: 'fillOpacity',
        name: 'Fill opacity',
        category: ['Display'],
        defaultValue: 40,
        settings: { min: 0, max: 100, step: 5 },
      })

      .addMultiSelect({
        path: 'viewerControls',
        name: 'Show in the panel',
        category: ['Viewer controls'],
        description:
          'Controls to show in the panel, usable without editing. What a viewer chooses affects only their own view, until the page is reloaded.',
        settings: {
          options: [
            { value: 'groupBy', label: 'Group by' },
            { value: 'scale', label: 'Width scaling' },
            { value: 'bandwidthAdjust', label: 'Smoothing' },
            { value: 'showBand', label: 'Uncertainty band' },
          ],
        },
      })
  );

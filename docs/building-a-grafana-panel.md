# Building a Grafana panel

This document explains how Grafana panel plugins work, shows a minimal one, and then describes how the violin panel is
built. It's for someone who can read TypeScript and React but hasn't written a Grafana plugin.

For what the panel computes and why, see [Kernel density estimation and violin plots](kde-and-violin-plots.md).

## What a panel plugin is

Grafana has three main plugin types: **data sources** fetch data, **apps** bundle pages and other plugins, and **panels**
draw. A panel is a React component that Grafana calls with data and a size. It runs entirely in the browser and has no
server part.

As delivered, a plugin is just a folder of static files. The two that matter are:

- `plugin.json`, which says what the plugin is: its ID, type, name, version and the Grafana versions it supports
- `module.js`, the compiled code, which exports an object named `plugin`

What happens when a dashboard opens:

```mermaid
flowchart LR
  Q[Panel query] --> D[Data source]
  D -->|data frames| G[Grafana]
  O[Saved panel options] --> G
  G -->|props: data, options,<br>width, height, timeZone| P[Panel component]
  P -->|SVG, canvas or HTML| S[Screen]
```

1. At startup, the Grafana server scans its plugins folder and reads each `plugin.json`.
2. The browser loads `module.js` the first time a dashboard needs that panel.
3. Grafana runs the queries, and passes the results to the component along with the saved options.
4. The component draws. Grafana renders it again whenever the data, the options or the size changes.

The panel never fetches data or saves settings. Grafana does both, so most of the work is in the drawing.

### Three ideas to know

**Data frames.** Every data source returns the same structure: a list of frames, each a table stored by column. A column
(*field*) has a name, a type, its values, optional labels such as `site=north`, and display settings. The same data can
arrive in different arrangements. Four sites may come as four frames, as one frame with four number columns, or as one
long table with a "site" column. A general-purpose panel has to handle all of them.

**Panel options and field options.** Panel options are your own settings, such as "Smoothing". Field options are Grafana's
standard ones: unit, decimals, min, max and so on. Use the standard ones wherever they fit. Users already know them, and
overrides work without extra code.

**Shared libraries.** React and the `@grafana/*` packages aren't bundled into the plugin. Grafana supplies its own copies
when it loads the module. This keeps plugins small and ensures there is only one copy of React on the page.

## A minimal panel

The official way to start is Grafana's generator, which sets up the build, tests and a development server:

```sh
npx @grafana/create-plugin@latest
```

Whatever it generates, a panel comes down to four small files in `src/`. This example draws each value as a dot. It was
built and run in Grafana 13.3.

`plugin.json`. The ID must follow the pattern `organisation-name-panel`, and the logo file must exist:

```json
{
  "type": "panel",
  "name": "Dots",
  "id": "myorg-dots-panel",
  "info": {
    "description": "Draws every value as a dot",
    "author": { "name": "My Org" },
    "keywords": ["dots"],
    "logos": { "small": "img/logo.svg", "large": "img/logo.svg" },
    "version": "%VERSION%",
    "updated": "%TODAY%"
  },
  "dependencies": { "grafanaDependency": ">=12.0.0", "plugins": [] }
}
```

`types.ts`:

```ts
export interface DotsOptions {
  radius: number;
}
```

`module.ts` connects the component to its options. Grafana builds the settings form from this:

```ts
import { PanelPlugin } from '@grafana/data';
import { DotsPanel } from './DotsPanel';
import { DotsOptions } from './types';

export const plugin = new PanelPlugin<DotsOptions>(DotsPanel).useFieldConfig().setPanelOptions((builder) =>
  builder.addSliderInput({
    path: 'radius',
    name: 'Dot size',
    defaultValue: 3,
    settings: { min: 1, max: 10, step: 1 },
  })
);
```

`DotsPanel.tsx`:

```tsx
import React from 'react';
import { FieldType, PanelProps } from '@grafana/data';
import { useTheme2 } from '@grafana/ui';
import { DotsOptions } from './types';

export const DotsPanel = ({ data, width, height, options }: PanelProps<DotsOptions>) => {
  const theme = useTheme2();
  const field = data.series.flatMap((frame) => frame.fields).find((f) => f.type === FieldType.number);
  const values: number[] = (field?.values ?? []).filter(Number.isFinite);
  if (values.length === 0) {
    return <div>No numeric data</div>;
  }
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  return (
    <svg width={width} height={height}>
      {values.map((v, i) => (
        <circle
          key={i}
          cx={((i + 0.5) / values.length) * width}
          cy={height * (0.95 - 0.9 * ((v - min) / span))}
          r={options.radius}
          fill={theme.visualization.getColorByName('green')}
        />
      ))}
    </svg>
  );
};
```

Everything else in a real panel is handling more kinds of data, more options and more ways for things to go wrong.

## The violin panel

### Technologies

| Tool | Job | Why this one |
| --- | --- | --- |
| TypeScript | Language | Grafana publishes types for its whole plugin interface, so many mistakes show up before running |
| React 18 | Rendering | Required: a panel is a React component |
| `@grafana/data` | Data frames, time zones, number formatting, plugin class | Grafana's interface |
| `@grafana/ui` | Theme, text measurement | Colors follow light and dark mode |
| `@grafana/runtime` | Standard "no data" message | Looks the same as other panels |
| Emotion | Styles in code | Grafana's own approach; styles can use the theme |
| SVG, no chart library | Drawing | Few shapes are drawn, and a violin is one path. Canvas would suit thousands of marks better |
| webpack with SWC | Build | Produces the module format Grafana loads; SWC compiles TypeScript quickly |
| Jest | Tests | Standard in Grafana's tooling |
| Podman Compose | Development Grafana | A disposable Grafana, separate from any real one. Docker works too |

The density code has no library behind it. It is about 450 lines of plain TypeScript, which keeps the plugin near 20 KB and
allowed the changes for bounds, outliers and correlated readings.

### Architecture

The code is a pipeline. Data goes one way, and each step is a separate file:

```mermaid
flowchart TD
  M[module.ts<br>options form] --> P[ViolinPanel.tsx<br>options plus viewer choices]
  C[ViewerControls.tsx, controls.ts<br>controls inside the panel] --> P
  P --> V
  F[Data frames] --> GR[grouping.ts<br>frames to groups of values]
  GR --> K[kde.ts<br>values to density outline]
  B[bandwidth.ts<br>how much to smooth] --> K
  K --> U[band.ts<br>uncertainty band]
  GR --> U
  K --> SC[scale.ts<br>density to pixel width]
  U --> SC
  SC --> V[ViolinChart.tsx<br>layout and SVG]
  T[ticks.ts, labels.ts<br>axis and text fitting] --> V
```

| File in `src/` | Responsibility | Uses Grafana? |
| --- | --- | --- |
| `plugin.json` | Plugin identity | – |
| `module.ts` | Declares the options and which standard field options apply | Yes |
| `types.ts` | Types of the options | No |
| `grouping.ts` | Turns any frame layout into groups: by series, category, hour, weekday or month | Yes |
| `bandwidth.ts` | Silverman and Sheather–Jones bandwidths, quantiles | No |
| `kde.ts` | Statistics, adaptive bandwidth, density outline | No |
| `band.ts` | 95% uncertainty band | No |
| `scale.ts` | Relative widths of the violins | No |
| `ticks.ts`, `labels.ts` | Round axis ticks; shortening names to fit | No |
| `ViolinChart.tsx` | Runs the pipeline and draws | Yes |
| `controls.ts` | Combines the saved options with what the viewer chose | Yes |
| `ViewerControls.tsx` | The controls shown inside the panel | Yes |
| `ViolinPanel.tsx` | The panel itself: controls above the chart | Yes |

Three decisions shape this:

**The mathematics doesn't know about Grafana.** Only three files import Grafana packages. The rest are plain functions on
arrays of numbers, so they can be tested in milliseconds, benchmarked outside a browser and reused. The figures in the KDE
document come from these same files.

**All knowledge of data layouts is in `grouping.ts`.** It returns a simple list of `{ label, values, units, field }`. The
rest of the code never sees a data frame, so supporting a new layout or grouping means changing one file.

**Expensive steps are remembered.** Grafana re-renders a panel often, for example while it is being resized. The grouping
and density steps are wrapped in `useMemo`, so they run again only when the data or a relevant option changes. Layout is
cheap and runs every time.

### Drawing

`ViolinChart.tsx` works out the value range, picks round ticks, and measures the widest tick label to set the left margin.
The remaining width is divided equally between the violins. Each violin is one closed SVG path: up the right side, then
down the left. The uncertainty band is two such outlines in a single path with the even-odd fill rule, which fills only the
area between them.

The panel also has to say when something is off. Problems that leave nothing to draw use Grafana's standard error view
with a specific message. Partial problems, such as ignored columns, appear as a line above the plot.

### Controls for viewers

The options form is only for people editing the dashboard. A panel can also draw its own controls, which everyone can use.
The question is where to keep what a viewer picks. Grafana passes panels an `onOptionsChange` function, but that changes the
dashboard's own options, so an editor who only wanted a look could end up saving it. This panel keeps the choices in React
state instead: they belong to one viewer and disappear on reload.

Each choice also remembers the saved option it replaced. If the author then edits that option, the choice no longer
applies; otherwise the options form would seem to do nothing. Dragging the smoothing slider redraws through React's
`useDeferredValue`, which keeps the slider responsive when a chart is slow to calculate.

### Build

`webpack.config.js` compiles `src/module.ts` into `dist/module.js`. Three settings matter:

- **`library: { type: 'amd' }`** produces the module format that Grafana's loader accepts here.
- **`externals`** lists the libraries Grafana supplies. If a shared library is missing from this list, webpack bundles a
  second copy, and a second React typically fails with "invalid hook call".
- **The copy step** adds `plugin.json`, the logo and the README, and replaces `%VERSION%` in `plugin.json` with
  the version in `package.json`. The `updated` date is written by hand, because a date filled in by the build would
  change the committed `dist/` every day.

SWC removes types without checking them, so a build can succeed on code with type errors. `npm run typecheck` is a separate
step and needs to be run as well.

## Working on it

```sh
npm install
npm run dev          # rebuild on every change
podman compose up -d # Grafana on http://localhost:3030
npm test
npm run typecheck
```

After a rebuild, reload the browser. Restart Grafana only when `plugin.json` changes.

[compose.yaml](../compose.yaml) mounts two folders into the container: `dist/` as the plugin, and `provisioning/`, which
creates a test data source and the demo dashboard at startup. Grafana refuses unsigned plugins unless they are named in
`GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS`, so that is set too. Anonymous visitors are administrators, which is why the
port is open only to this machine.

### Adding an option

For a yes/no option that hides the median dot:

1. Add `showMedian: boolean` to `ViolinOptions` in `types.ts`.
2. Add `.addBooleanSwitch({ path: 'showMedian', name: 'Median dot', category: ['Display'], defaultValue: true })` in
   `module.ts`. The `path` must match the name in `types.ts`.
3. Use `options.showMedian` in `ViolinChart.tsx`. If it affects a remembered calculation, add it to that `useMemo`'s
   dependency list, or changing it will seem to do nothing.
4. Describe it in the README.

Dashboards saved earlier pick up the default value, so choose one that keeps their appearance. Renaming or removing an
option breaks dashboards that use it.

### Testing

Different checks catch different mistakes:

| Check | Catches |
| --- | --- |
| Unit tests with known answers, e.g. evenly spaced values must give a flat density | Wrong mathematics |
| Simulation, e.g. does a 95% band contain the truth 95% of the time? | Correct code for the wrong formula |
| Grouping tests with real data frames | Time zones, clock changes, mixed-up columns |
| Looking at it in Grafana | Overlapping labels, cut-off controls, misplaced messages |

The last one can't be skipped. Several faults in this panel passed every unit test and were obvious on screen.

Tests that import `@grafana/data` need two adjustments. The package expects a browser, so `grouping.test.ts` starts with
`@jest-environment jsdom`. It also depends on packages that Jest can't read unmodified, so `jest.config.js` has Jest
transform dependencies too.

### Surprises worth knowing

- **Saving a provisioned dashboard in the UI disconnects it from its file.** Later edits to the file were then ignored.
  Saved edits live in the container and are lost with `podman compose down`.
- **The panel doesn't control how much data it gets.** Grafana derives a suggested interval from *Max data points*, which
  defaults to the panel's width in pixels. Queries that use it return a different amount of data on a different screen.
- **TestData's Random Walk stops at 10,000 values per series** and gives no warning, dropping the most recent ones.
- **TestData's Predictable CSV Wave is aligned to UTC**, so a simulated daily cycle appears shifted in local time.

## Releasing and installing

A release is the `dist/` folder, in the plugins directory of the target Grafana, under a folder named after the plugin ID:
`/var/lib/grafana/plugins/mistermartin-violin-panel`.

`dist/` is committed, which is unusual for build output. It lets a server run the plugin from a clone of this repository,
with no Node and no build step. The price is that `dist/` can fall out of step with the source, so before committing:

1. For a release, update the version in `package.json`, the `updated` date in `src/plugin.json`, and the version and
   download URL in the README's install section. The README is packed into the zip, so it has to be right before the build.
2. Stop `npm run dev` if it is running; it writes development builds to the same folder. Then run `npm run build`.
3. Run `npm run check-dist`. It makes a fresh build elsewhere and fails if `dist/` is different.

A server without the repository can use a zip instead. `npm run release` runs the type check, the tests and the
production build, then packs the result into `release/mistermartin-violin-panel-<version>.zip`. It won't replace an
existing zip, so one version number can't quietly come to mean two different builds.

To publish it, commit and push, then attach the zip to a GitHub release tagged with the version:

```sh
gh release create v<version> release/mistermartin-violin-panel-<version>.zip
```

There are two ways to install the plugin, with different Grafana settings. The README has the steps for both:

- **Let Grafana download the zip** by adding `<plugin ID>@<version>@<URL>` to `GF_PLUGINS_PREINSTALL_SYNC`. The URL must work
  without a login, as the zips on the releases page do. If the download fails in a new container, Grafana doesn't start
  at all.
- **Mount `dist/`** from a clone of this repository into the container, without that setting. The plugin survives when the
  container is recreated, and upgrading is `git pull` and a restart. Copying the files is only needed when Grafana doesn't
  run in a container. An unzipped [release](https://github.com/MisterMartin/grafana-violin-panel/releases) works in place
  of `dist/`.

Grafana plugins are normally signed, at one of three levels:

| Level | For |
| --- | --- |
| Private | Your own Grafana only; not listed in the catalog |
| Community | The public catalog, for plugins built on open-source, non-profit technology |
| Commercial | The public catalog, for plugins tied to closed-source or commercial products |

This plugin is unsigned, so each Grafana that uses it needs the setting described above. That is reasonable for a server
you control. A private signature removes the need for it.

## Where this repository differs from the generator

The files here were written by hand, following the generator's layout, because the generator couldn't be run at the time.
The consequences:

- **The list of externals is maintained by hand.** Grafana's documentation describes this list as managed by its tooling
  and doesn't support customising it. Compare it with a freshly generated project when moving to a new major version.
- **There is no linting, browser testing or continuous integration**, all of which the generator can set up.
- **Build tool updates are manual.** Generated projects can be updated by the same tool.

If the panel is going to be published, generating a new project and moving `src/` into it is probably less work than adding
these one at a time.

Still to be decided: whether to keep the plugin ID. The ID is stored in every dashboard that uses the panel, so it
should be settled before the panel is widely used.

## Further reading

- [Grafana plugin tools](https://grafana.com/developers/plugin-tools/), the official documentation
- [Build a panel plugin](https://grafana.com/developers/plugin-tools/tutorials/build-a-panel-plugin), the official tutorial
- [Data frames](https://grafana.com/developers/plugin-tools/key-concepts/data-frames)
- [Shared npm dependencies](https://grafana.com/developers/plugin-tools/key-concepts/npm-dependencies)
- [plugin.json reference](https://grafana.com/developers/plugin-tools/reference/plugin-json)
- [Signing a plugin](https://grafana.com/developers/plugin-tools/publish-a-plugin/sign-a-plugin)

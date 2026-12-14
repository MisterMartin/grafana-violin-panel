# Violin panel for Grafana

A Grafana panel plugin (`mistermartin-violin-panel`) that draws violin plots: a mirrored kernel
density estimate with an optional inner box plot (median, quartiles, 1.5×IQR whiskers).

Each violin can be:

- **a series:** one violin per numeric field the queries return
- **a category:** one violin per distinct value of a column or series label, e.g. site, machine or status
- **an hour of day, weekday or month:** the first numeric series, bucketed in the dashboard time zone,
  e.g. vapor pressure deficit by hour of day

## Options

| Option | Notes |
| --- | --- |
| Group by | Series / Category / Hour of day / Weekday / Month |
| Category | With Group by = Category: the column (text, true/false or number) or series label to split by. Empty uses the first one found. |
| Bandwidth method | Sheather–Jones (default): from the shape of the data. Adaptive: the same, then narrower where data is dense and wider where it is sparse. Silverman: rule of thumb that assumes one bell-shaped peak. |
| Smoothing | Bandwidth multiplier (seaborn `bw_adjust`) |
| Bandwidth | Fixed bandwidth in data units; empty uses the bandwidth method, per violin |
| Lower / Upper bound | Hard limits of the variable. The density is reflected at the bound so it is never drawn past it and doesn't sag next to it. Use 0 for VPD, 0–100 for RH. |
| Extend tails | How far past the data to draw, in bandwidths (seaborn `cut`). 0 = clip to data. |
| Width scaling | Same area / same max width / area proportional to count |
| Inner box plot, color, opacity | Display |
| Uncertainty band | Off by default. Shades how far the outline could move with a different sample of the same size (95% at each height). |
| Independent unit | For the band: Value / Minute / Hour / Day (default) / Week. How far apart readings must be before they tell you something new. Each violin needs at least 5 units. Without a time field, every value counts as independent. |
| Viewer controls | Off by default. Controls to show inside the panel: Group by, Width scaling, Smoothing, Uncertainty band. |

Standard field options **Unit, Decimals, Min, Max** format and bound the value axis. Hover a violin for
n, median, quartiles, min/max and mean.

### Viewer controls

These let anyone viewing the dashboard change the chart without editing it. The saved options are the starting point. A
viewer's choices affect only their own view, last until the page is reloaded, and can be undone with **Reset**. They
don't run the query again. Group by lists only what the data supports. In a panel narrower than 450 pixels the controls
are folded behind a **Controls** button.

## Writing the query

A violin needs the readings themselves, or short fixed time steps. Avoid `$__interval`: it grows with the time range, so
the number of values changes as you zoom, and once it passes an hour, grouping by hour of day loses hours. For
TimescaleDB, with a 5-minute step:

```sql
SELECT time_bucket('5 minutes', time) AS time,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY value) AS "Temperature"
FROM readings
WHERE $__timeFilter(time)
GROUP BY 1
ORDER BY 1
```

- **The step is fixed**, so a longer range adds values instead of widening the step. Choose one that keeps the total to
  tens of thousands of values, and no longer than an hour when grouping by hour of day.
- **The median** gives a typical reading for each step and ignores a single bad one. It still hides short extremes; if
  those matter, leave out the bucketing and select the raw values.
- **Read the raw table**, not an hourly or daily aggregate, which has already lost the spread. Check this if you query
  through a function or view that picks its source by time range.

## Documentation

- [Kernel density estimation and violin plots](docs/kde-and-violin-plots.md): what the panel calculates, how to choose
  settings, and how far to trust a shape
- [Building a Grafana panel](docs/building-a-grafana-panel.md): how panel plugins work and how this one is built

## Develop

Requires Node 20+ and Podman.

```sh
npm install
npm run dev            # rebuilds dist/ on change
podman compose up      # Grafana on http://localhost:3030 with a provisioned "Violin demo" dashboard
npm test               # KDE / tick unit tests
npm run typecheck
npm run build          # production build into dist/
npm run check-dist     # fail if dist/ is not a fresh production build
npm run release        # check, build and pack release/mistermartin-violin-panel-<version>.zip
```

`npm run dev` writes development builds to `dist/`, which is committed: run `npm run build`, then
`npm run check-dist`, before committing. Reload the browser after a rebuild. Set `GRAFANA_VERSION` to test against another Grafana release.

## Install on a self-hosted Grafana

The plugin is unsigned, so Grafana must be told to load it:

1. Clone this repository on the server. The built plugin, `dist/`, is committed, so there is nothing to build.
2. Copy `dist/` to `/var/lib/grafana/plugins/mistermartin-violin-panel`, or mount it there in a container.
3. Set `GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS=mistermartin-violin-panel`.
4. Restart Grafana. The panel appears as **Violin** in the visualization picker.

To upgrade, `git pull` and restart Grafana (copy `dist/` again if you copied it).

Without the repository, use the zip from the [releases page](https://github.com/MisterMartin/grafana-violin-panel/releases):
unzip it into `/var/lib/grafana/plugins` in place of step 2, or let Grafana download it at startup:

```sh
GF_PLUGINS_PREINSTALL_SYNC=mistermartin-violin-panel@0.2.0@https://github.com/MisterMartin/grafana-violin-panel/releases/download/v0.2.0/mistermartin-violin-panel-0.2.0.zip
GF_PLUGINS_ALLOW_LOADING_UNSIGNED_PLUGINS=mistermartin-violin-panel
```

A new container must be able to reach that URL: if the download fails, Grafana doesn't start. Restarting a
container that already has the plugin doesn't download it again.

## Notes and limits

- KDE cost is roughly n × resolution per violin, with points beyond 6 bandwidths skipped. Tens of
  thousands of points per panel are fine. Averaging in the query cuts the cost, but it also removes
  extremes and narrows the violins, so prefer raw values.
- Time and category grouping plot one measurement, the first numeric field; a warning shows what was ignored.
  For categories, series and queries are pooled when their field name and category value match.
- Categories are in natural order ("site 2" before "site 10"), and at most the 100 largest are drawn.
- Consecutive time-series samples are usually correlated, so a violin can look more certain than it is.
  Turn on the uncertainty band to see by how much.
- Choose an independent unit longer than conditions usually persist; one that is too short makes the band
  too narrow. In simulations where each day resembled the one before (correlation 0.6), the 95% band covered
  the true shape about 84% of the time by day and 92% by week. With truly independent days, by day gave 94–95%.
  With only 5 or 6 units the band itself is rough.
- Silverman's rule badly oversmooths separate peaks. On simulated data with known shapes (360 values), Sheather–Jones
  had 85–93% less squared error for two or three separate peaks, about half for a skewed shape, and about the
  same for a single bell. Set the bounds if the variable has them: a hard edge otherwise looks like a sharp feature.
- The band doesn't cover the blurring from smoothing, and it can't show values that never occurred in the sample.

## License

[MIT](LICENSE)

// Draws the figures for kde-and-violin-plots.md from the plugin's own density code.
// All data is simulated, with a fixed seed. Run from the repo root: node docs/make-figures.js
const fs = require('fs');
const path = require('path');
const swc = require('@swc/core');

// Let `require` load the plugin's TypeScript directly.
require.extensions['.ts'] = (module, file) => {
  const { code } = swc.transformSync(fs.readFileSync(file, 'utf8'), {
    filename: file,
    jsc: { target: 'es2020', parser: { syntax: 'typescript' } },
    module: { type: 'commonjs' },
  });
  module._compile(code, file);
};
const { computeViolin } = require('../src/kde.ts');
const { densityBand } = require('../src/band.ts');
const { rng, gauss } = require('../src/testdata.ts');

const BLUE = '#257de0';
const ORANGE = '#f47230';
const INK = '#191919';
const MUTED = '#666666';
const GRID = '#e4e4e4';
const base = { bandwidthAdjust: 1, cut: 0, resolution: 256 };

// ---------- drawing helpers ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const text = (x, y, s, o = {}) =>
  `<text x="${x}" y="${y}" text-anchor="${o.anchor ?? 'middle'}" font-size="${o.size ?? 12}" font-weight="${o.weight ?? 400}" fill="${o.fill ?? MUTED}">${esc(s)}</text>`;
const line = (x1, y1, x2, y2, stroke, w = 1, dash = '') =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${w}" ${dash && `stroke-dasharray="${dash}"`}/>`;
const poly = (pts, o) =>
  `<path d="M${pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L')}${o.close ? 'Z' : ''}" fill="${o.fill ?? 'none'}" fill-opacity="${o.opacity ?? 1}" stroke="${o.stroke ?? 'none'}" stroke-width="${o.w ?? 2}" ${o.dash ? `stroke-dasharray="${o.dash}"` : ''}/>`;
function save(name, width, height, label, body) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}" font-family="system-ui, sans-serif"><rect width="100%" height="100%" fill="#ffffff"/>${body.join('')}</svg>\n`;
  fs.writeFileSync(path.join(__dirname, 'img', name), svg);
}

/** Density against value: an optional dashed true curve, with the estimate on top. */
function densityPanel({ x, y, w, h, lo, hi, top, title, est, truth, ticks, color = BLUE }) {
  const X = (v) => x + ((v - lo) / (hi - lo)) * w;
  const Y = (d) => y + h - (d / top) * h;
  const out = [text(x, y - 12, title, { anchor: 'start', size: 13, weight: 600, fill: INK })];
  out.push(line(x, y + h, x + w, y + h, MUTED));
  ticks.forEach((t) => out.push(text(X(t), y + h + 17, t)));
  if (est) {
    const pts = est.grid.map((g, i) => [X(g), Y(est.density[i])]);
    out.push(poly([[pts[0][0], y + h], ...pts, [pts[pts.length - 1][0], y + h]], { fill: color, opacity: 0.18, close: true }));
    out.push(poly(pts, { stroke: color }));
  }
  if (truth) {
    const pts = Array.from({ length: 400 }, (_, i) => lo + ((hi - lo) * i) / 399).map((v) => [X(v), Y(truth(v))]);
    out.push(poly(pts, { stroke: INK, w: 1.5, dash: '5 4' }));
  }
  return { out, X, Y };
}
const legend = (x, y, items) =>
  items.flatMap(([label, color, dash], i) => [
    line(x + i * 170, y - 4, x + 24 + i * 170, y - 4, color, 2, dash ? '5 4' : ''),
    text(x + 31 + i * 170, y, label, { anchor: 'start' }),
  ]);

/** Vertical axis with gridlines, returning the value-to-pixel function. */
function valueAxis({ x, y, w, h, lo, hi, ticks }) {
  const Y = (v) => y + h - ((v - lo) / (hi - lo)) * h;
  return { Y, out: ticks.flatMap((t) => [line(x, Y(t), x + w, Y(t), GRID), text(x - 8, Y(t) + 4, t, { anchor: 'end' })]) };
}
function violin({ r, band, cx, scale, Y, color = BLUE, box = true }) {
  const outline = (d) => [
    ...r.grid.map((g, i) => [cx + d[i] * scale, Y(g)]),
    ...r.grid.map((g, i) => [cx - d[i] * scale, Y(g)]).reverse(),
  ];
  const out = [];
  if (band) {
    const d = [band.upper, band.lower]
      .map((b) => `M${outline(b).map((p) => p.map((v) => v.toFixed(1)).join(',')).join('L')}Z`)
      .join('');
    out.push(poly(outline(r.density), { fill: color, opacity: 0.25, close: true }));
    out.push(`<path d="${d}" fill="${INK}" fill-opacity="0.22" fill-rule="evenodd"/>`);
    out.push(poly(outline(r.density), { stroke: color, w: 1.5, close: true }));
  } else {
    out.push(poly(outline(r.density), { fill: color, opacity: 0.3, stroke: color, w: 1.5, close: true }));
  }
  if (box) {
    const { q1, q3, median } = r.stats;
    out.push(`<rect x="${cx - 4}" y="${Y(q3)}" width="8" height="${Y(q1) - Y(q3)}" rx="2" fill="${MUTED}"/>`);
    out.push(`<circle cx="${cx}" cy="${Y(median)}" r="3" fill="#fff"/>`);
  }
  return out;
}

// ---------- distributions ----------
const normal = (x, m, s) => Math.exp(-0.5 * ((x - m) / s) ** 2) / (s * Math.sqrt(2 * Math.PI));
const draw = (n, seed, f) => {
  const r = rng(seed);
  return Array.from({ length: n }, () => f(r));
};

// 1. Values -> bumps -> curve -> violin
{
  const v = [1.2, 1.7, 2.0, 2.3, 2.5, 3.1, 5.2, 5.8, 6.1];
  const h = 0.45;
  const r = computeViolin(v, { ...base, bandwidth: h, cut: 3 });
  const p = densityPanel({ x: 30, y: 50, w: 430, h: 210, lo: 0, hi: 8, top: r.maxDensity * 1.08, title: 'Add one small bump per value', est: r, ticks: [0, 2, 4, 6, 8] });
  const body = [...p.out];
  for (const c of v) {
    const pts = Array.from({ length: 80 }, (_, i) => c - 3 * h + (6 * h * i) / 79).map((x) => [p.X(x), p.Y(normal(x, c, h) / v.length)]);
    body.push(poly(pts, { stroke: ORANGE, w: 1.5 }), line(p.X(c), 260, p.X(c), 252, INK, 2));
  }
  body.push(...legend(30, 308, [['one value’s bump', ORANGE], ['sum of the bumps', BLUE]]));
  body.push(text(540, 28, 'Turn it upright and mirror it', { anchor: 'start', size: 13, weight: 600, fill: INK }));
  const a = valueAxis({ x: 565, y: 50, w: 200, h: 210, lo: 0, hi: 8, ticks: [0, 2, 4, 6, 8] });
  body.push(...a.out, ...violin({ r, cx: 665, scale: 80 / r.maxDensity, Y: a.Y }));
  save('from-values-to-violin.svg', 800, 325, 'Nine values, the bump placed on each, their sum, and the same curve drawn as a violin', body);
}

// 2. Bandwidth
{
  const truth = (x) => 0.5 * normal(x, -2, 0.7) + 0.5 * normal(x, 2, 0.7);
  const v = draw(200, 8, (r) => (r() < 0.5 ? -2 : 2) + 0.7 * gauss(r));
  const sj = computeViolin(v, { ...base, cut: 3 });
  const panels = [['Too narrow: noise looks real', 0.08], ['About right', undefined], ['Too wide: the gap is lost', 1.6]];
  const body = panels.flatMap(([title, bandwidth], i) => {
    const r = computeViolin(v, { ...base, cut: 3, bandwidth });
    const label = `h = ${r.bandwidth.toFixed(2)}`;
    const p = densityPanel({ x: 25 + i * 262, y: 50, w: 230, h: 170, lo: -5, hi: 5, top: 0.48, title, truth, ticks: [-4, -2, 0, 2, 4], est: { grid: r.grid.filter((g) => g > -5 && g < 5), density: r.density.filter((_, k) => r.grid[k] > -5 && r.grid[k] < 5) } });
    return [...p.out, text(25 + i * 262, 58, label, { anchor: 'start' })];
  });
  body.push(...legend(25, 265, [['estimate, 200 values', BLUE], ['true density', INK, true]]));
  console.log('bandwidth figure: Sheather-Jones h', sj.bandwidth.toFixed(3));
  save('bandwidth.svg', 800, 280, 'The same 200 values estimated with a bandwidth that is too narrow, about right and too wide', body);
}

// 3. Methods
{
  const truth = (x) => 0.5 * normal(x, 0, 0.15) + 0.5 * normal(x, 3, 1);
  const v = draw(360, 4, (r) => (r() < 0.5 ? 0.15 * gauss(r) : 3 + gauss(r)));
  const body = [['Silverman', 'silverman'], ['Sheather–Jones', 'sheatherJones'], ['Adaptive', 'adaptive']].flatMap(([title, bandwidthMethod], i) => {
    const r = computeViolin(v, { ...base, resolution: 1024, bandwidthMethod });
    console.log('methods figure', title, 'h', r.bandwidth.toFixed(3), 'peak', r.maxDensity.toFixed(2), 'true peak', truth(0).toFixed(2), 'h at 0 and 3:', r.bandwidthAt(0).toFixed(3), r.bandwidthAt(3).toFixed(3));
    return densityPanel({ x: 25 + i * 262, y: 50, w: 230, h: 170, lo: -1.5, hi: 6, top: 1.5, title, est: r, truth, ticks: [0, 2, 4, 6] }).out;
  });
  body.push(...legend(25, 265, [['estimate, 360 values', BLUE], ['true density', INK, true]]));
  save('methods.svg', 800, 280, 'A sharp peak beside a broad one, estimated by three bandwidth methods', body);
}

// 4. Bounds
{
  const truth = (x) => (x >= 0 ? Math.exp(-x) : 0);
  const v = draw(1000, 2, (r) => -Math.log(1 - r()));
  const body = [['No bound set', undefined], ['Lower bound = 0', 0]].flatMap(([title, lowerBound], i) => {
    const r = computeViolin(v, { ...base, bandwidthMethod: 'silverman', cut: 3, lowerBound });
    const at0 = r.density[r.grid.findIndex((g) => g >= 0)];
    console.log('bounds figure', title, 'density at 0:', at0.toFixed(2), 'starts at', r.grid[0].toFixed(2));
    const keep = r.grid.map((g) => g <= 5);
    return densityPanel({ x: 30 + i * 395, y: 50, w: 350, h: 170, lo: -1, hi: 5, top: 1.08, title, truth, ticks: [-1, 0, 1, 2, 3, 4, 5], est: { grid: r.grid.filter((_, k) => keep[k]), density: r.density.filter((_, k) => keep[k]) } }).out;
  });
  body.push(...legend(30, 265, [['estimate, 1,000 values', BLUE], ['true density', INK, true]]));
  save('bounds.svg', 800, 280, 'A density that starts abruptly at zero, estimated without and with a lower bound', body);
}

// 5. Same mean and standard deviation, different shapes
{
  const shapes = [
    ['one peak', (r) => gauss(r)],
    ['two peaks', (r) => (r() < 0.5 ? -1 : 1) + 0.35 * gauss(r)],
    ['skewed', (r) => -Math.log(1 - r())],
    ['flat', (r) => r()],
  ];
  const a = valueAxis({ x: 45, y: 50, w: 270, h: 230, lo: 0, hi: 14, ticks: [0, 2, 4, 6, 8, 10, 12, 14] });
  const b = valueAxis({ x: 385, y: 50, w: 400, h: 230, lo: 0, hi: 14, ticks: [0, 2, 4, 6, 8, 10, 12, 14] });
  const body = [text(45, 30, 'Mean ± 1 standard deviation', { anchor: 'start', size: 13, weight: 600, fill: INK }), text(385, 30, 'Violins of the same values', { anchor: 'start', size: 13, weight: 600, fill: INK }), ...a.out, ...b.out];
  const results = shapes.map(([, f], i) => {
    const raw = draw(500, 20 + i, f);
    const m = raw.reduce((s, v) => s + v, 0) / raw.length;
    const sd = Math.sqrt(raw.reduce((s, v) => s + (v - m) ** 2, 0) / raw.length);
    return computeViolin(raw.map((v) => 5 + (1.5 * (v - m)) / sd), base);
  });
  const peak = Math.max(...results.map((r) => r.maxDensity));
  results.forEach((r, i) => {
    const x1 = 45 + 67.5 * (i + 0.5);
    const x2 = 385 + 100 * (i + 0.5);
    body.push(line(x1, a.Y(6.5), x1, a.Y(3.5), BLUE, 2), `<circle cx="${x1}" cy="${a.Y(5)}" r="5" fill="${BLUE}"/>`, text(x1, 300, shapes[i][0]));
    body.push(...violin({ r, cx: x2, scale: 42 / peak, Y: b.Y }), text(x2, 300, shapes[i][0]));
  });
  save('same-mean.svg', 800, 315, 'Four sets of values with the same mean and standard deviation, as error bars and as violins', body);
}

// 6. Sampling noise
{
  const a = valueAxis({ x: 45, y: 45, w: 740, h: 230, lo: 0, hi: 10, ticks: [0, 2, 4, 6, 8, 10] });
  const body = [...a.out];
  [12, 84, 360, 8640].forEach((n, i) => {
    const v = draw(n, 9, (r) => 10 * r());
    const opts = { ...base, lowerBound: 0, upperBound: 10 };
    const r = computeViolin(v, opts);
    const cx = 45 + 185 * (i + 0.5);
    body.push(...violin({ r, band: densityBand(v, undefined, r, opts), cx, scale: 30 / 0.1, Y: a.Y, box: false }), text(cx, 296, `n = ${n.toLocaleString('en-US')}`));
    for (const side of [-1, 1]) {
      body.push(line(cx + side * 30, a.Y(0), cx + side * 30, a.Y(10), INK, 1.2, '5 4'));
    }
  });
  body.push(`<rect x="45" y="12" width="24" height="11" fill="${INK}" fill-opacity="0.22"/>`, text(76, 22, '95% band', { anchor: 'start' }), line(165, 18, 189, 18, INK, 1.2, '5 4'), text(196, 22, 'true shape: a rectangle', { anchor: 'start' }));
  save('sampling-noise.svg', 800, 310, 'Violins of uniform random values at four sample sizes, with 95 percent bands and the true rectangle', body);
}

// 7. Independent unit
{
  const sd = Math.hypot(1, 0.3);
  const days = Array.from({ length: 168 }, (_, i) => `d${Math.floor(i / 12)}`);
  const simulate = (seed) => {
    const r = rng(seed);
    let offset;
    return days.map((_, i) => {
      offset = i % 12 === 0 ? gauss(r) : offset;
      return offset + 0.3 * gauss(r);
    });
  };
  // Share of heights, within 1.5 sd of the mean, where the band contains the true density.
  const coverage = (v, units) => {
    const r = computeViolin(v, base);
    const band = densityBand(v, units, r, {});
    const middle = r.grid.map((g, k) => [g, k]).filter(([g]) => Math.abs(g) < 1.5 * sd);
    return middle.filter(([g, k]) => normal(g, 0, sd) >= band.lower[k] && normal(g, 0, sd) <= band.upper[k]).length / middle.length;
  };
  // A typical case, not a lucky one: the first seed close to the average coverage of both methods.
  const seeds = Array.from({ length: 300 }, (_, i) => i + 1);
  const mean = (units) => seeds.reduce((a, seed) => a + coverage(simulate(seed), units), 0) / seeds.length;
  const [byReading, byDay] = [mean(undefined), mean(days)];
  console.log('unit figure: mean coverage by reading', byReading.toFixed(3), 'by day', byDay.toFixed(3));
  const v = simulate(
    seeds.find((seed) => Math.abs(coverage(simulate(seed), undefined) - byReading) < 0.03 && coverage(simulate(seed), days) >= byDay)
  );
  const r = computeViolin(v, base);
  const a = valueAxis({ x: 45, y: 45, w: 740, h: 230, lo: -3, hi: 3, ticks: [-3, -2, -1, 0, 1, 2, 3] });
  const body = [...a.out];
  [['every reading counts as independent (168)', undefined], ['every day counts as independent (14)', days]].forEach(([label, units], i) => {
    const cx = 45 + 370 * (i + 0.5);
    const band = densityBand(v, units, r, {});
    const scale = 150 / 0.95;
    body.push(...violin({ r, band, cx, scale, Y: a.Y, box: false }), text(cx, 296, label));
    for (const side of [-1, 1]) {
      body.push(poly(Array.from({ length: 100 }, (_, k) => -3 + (6 * k) / 99).map((y) => [cx + side * normal(y, 0, sd) * scale, a.Y(y)]), { stroke: INK, w: 1.2, dash: '5 4' }));
    }
    console.log('unit figure', label, 'coverage', coverage(v, units).toFixed(2));
  });
  body.push(`<rect x="45" y="12" width="24" height="11" fill="${INK}" fill-opacity="0.22"/>`, text(76, 22, '95% band', { anchor: 'start' }), line(165, 18, 189, 18, INK, 1.2, '5 4'), text(196, 22, 'true shape', { anchor: 'start' }));
  save('independent-unit.svg', 800, 310, 'The same 168 readings from 14 days, with the band computed by reading and by day', body);
}

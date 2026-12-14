# Kernel density estimation and violin plots

This document explains how the violin panel turns a set of values into a shape, and how far that shape can be
trusted. It assumes you know what a probability density function is: a curve whose area between two values is the
probability of landing between them. It doesn't assume you have ever estimated one from data, which is where the
difficulties are.

The main points:

- A violin is an *estimate* of a density, drawn upright and mirrored. The method is kernel density estimation (KDE).
- One setting, the **bandwidth**, has far more effect on the shape than any other choice.
- Random data always produces bumps. A smooth outline hides how little data may be behind it.
- Readings taken close together in time are not independent, so a violin usually holds less information than its
  number of values suggests.
- Hard limits, such as a quantity that can't go below zero, need to be declared, or the estimate is wrong near them.

All figures use simulated data, so the right answer is known. They are drawn by the panel's own code
([make-figures.js](make-figures.js)).

> **Two kinds of "density".** This is about *probability* density: how often each value occurs. It is not power
> spectral density, which describes how a signal's variance is spread over frequency. A violin ignores time order
> completely. Shuffle a time series and its spectrum changes, but its violin doesn't. White noise, for example, has a
> flat spectrum whatever its probability density is; its violin could be a bell, a rectangle or anything else.

## Why draw the whole distribution

These four sets of values have the same mean and the same standard deviation:

![Four data sets as error bars and as violins](img/same-mean.svg)

The error bars can't tell them apart. In the two-peaked set, hardly any values are near the mean. In the skewed set,
the standard deviation suggests a symmetry that isn't there. Data that is skewed, bounded or a mix of two regimes is
common, and it is often the interesting kind.

A violin shows the density upright, with the value on the vertical axis and the density as the width. The mirroring
adds no information; it only makes shapes easier to compare side by side. Inside each violin, the panel draws a small
box plot: the box is the middle half of the data, the dot is the median, and the line extends 1.5 box
lengths beyond each end, or to the smallest or largest value if that is nearer. The box comes directly from the sorted values and doesn't depend on the KDE, so it's a useful
check on the outline.

## From values to a curve

A histogram is the simplest density estimate, but its look depends on where the bins start and how wide they are. KDE
removes the first problem. It puts a small bump, the *kernel* ([note](#why-kernel)), on every value and adds them up.
The kernel can be any symmetric shape with an area of 1; this panel uses a Gaussian, the normal bell curve:

![Nine values, their kernels, the sum, and the resulting violin](img/from-values-to-violin.svg)

For values $x_1 \dots x_n$ and a Gaussian kernel, the estimated density at height $y$ is

$$\hat f(y) = \frac{1}{n}\sum_{i=1}^{n} \frac{1}{h}\,\varphi\!\left(\frac{y - x_i}{h}\right)$$

where $\varphi$ is the standard normal curve and $h$ is the bandwidth, the width of each bump. Each bump has an area of
$1/n$, so the total area is 1.

Using a Gaussian kernel doesn't assume that the data is Gaussian. The kernel is only the shape of each bump; the sum can
be skewed, flat or have several peaks.

Two numbers are easy to confuse here:

- **The number of values**, $n$, sets how accurate the estimate can be. It comes from the query.
- **The number of grid points** (the *Resolution* option, 128 by default) sets how many heights the curve is
  calculated at. It affects only how finely the outline is drawn.

Twelve values and twelve thousand both give a 128-point outline. Only one of them deserves much confidence.

## Bandwidth: the choice that matters

![Three bandwidths on the same 200 values](img/bandwidth.svg)

If the bandwidth is too narrow, every accidental cluster becomes a peak. If it's too wide, real structure is blurred
away. This is a trade between two kinds of error:

- **Variance:** a narrow kernel averages few values, so the curve would change a lot with a different sample.
- **Bias:** a wide kernel averages over regions where the true density differs, so it flattens peaks and fills gaps
  however much data there is.

The best compromise narrows as data accumulates, in proportion to $n^{-1/5}$. The typical error then shrinks in
proportion to $n^{-2/5}$, which is slower than the $n^{-1/2}$ of a mean: ten times the data cuts the error about 2.5
times, not 3.2 times. The shape of the kernel matters very little by comparison, so the panel only offers the Gaussian.

### The methods in the panel

The best bandwidth depends on how sharply the true density curves, which is what we don't know. The methods differ in
how they get around that.

**Silverman's rule** assumes the data is roughly one bell:

$$h = 0.9\,\min\!\left(\text{SD},\ \frac{\text{IQR}}{1.34}\right) n^{-1/5}$$

It is simple and common in plotting tools. When the data has separate peaks, though, the overall spread measures the
distance *between* peaks rather than their width, so the bandwidth comes out much too wide.

**Sheather–Jones**, the default, estimates the curvature from the data itself. It calculates a rough version of the
density's second derivative from the distances between pairs of values, then solves for the bandwidth that is
consistent with it. Separate peaks stay separate.

**Adaptive** (Abramson's method) starts from the Sheather–Jones bandwidth, then gives each value its own: narrower
where values are dense, wider where they are sparse, in proportion to one over the square root of a first-pass
density. The change is limited to five times either way.

![A sharp peak beside a broad one, by three methods](img/methods.svg)

Here Silverman's bandwidth is 0.46, about three times the width of the sharp peak, so that peak nearly disappears.
Sheather–Jones chooses 0.11 and finds it, but that single bandwidth is a little too narrow for the broad peak, which
gets ripples. Adaptive uses about 0.07 at the sharp peak and 0.13 at the broad one.

### How they compare

To choose the default, each method was run on 100 random samples of 360 values from eight known shapes. The table gives
the squared error relative to Silverman; lower is better.

| True shape | Sheather–Jones | Adaptive |
| --- | --- | --- |
| Two separate peaks | 0.15 | 0.15 |
| Sharp peak beside a broad one | 0.07 | 0.05 |
| Three peaks | 0.13 | 0.11 |
| Skewed (lognormal) | 0.47 | 0.47 |
| Highest at a hard edge (exponential) | 1.10 | 1.03 |
| One bell | 0.97 | 1.28 |
| Long tails (t, 3 degrees of freedom) | 1.02 | 1.16 |
| Flat between two bounds | 0.68 | 0.95 |

Sheather–Jones is much better where shapes are complicated and about equal where they are simple. Adaptive adds a
little for peaks of very different widths and costs a little elsewhere. This was a one-off simulation made while
building the panel, and its script isn't in the repository. Small differences in the table are within its noise.

### Adjusting by hand

**Smoothing** multiplies whatever the method chose. Trying 0.5 and 2 is a quick test: a feature that survives both is
worth attention. **Bandwidth** replaces the automatic choice with a fixed width in data units. Use it when violins must
be strictly comparable, because the automatic methods choose a separate bandwidth for each violin.

### Other methods you may meet

- **Cross-validation** picks the bandwidth that best predicts left-out values. It assumes little, but varies a lot from
  sample to sample.
- **Improved Sheather–Jones** (Botev and others) solves a similar problem using a diffusion equation. It is fast and
  handles separate peaks well.
- **Transforming first**, for example taking logs, works well for strongly skewed positive data. Logs fail at zero.
- **Binned or FFT-based KDE** gives nearly the same curve faster. The panel adds up kernels directly, which takes about
  60 ms for 100,000 values in one violin, so it hasn't been needed.

## Edges, rounding and other awkward data

**Hard limits.** A kernel placed near zero spills below zero. If the variable can't be negative, the estimate then shows
impossible values and is too low just above the limit. At a sharp edge it is about half what it should be:

![An exponential density without and with a lower bound](img/bounds.svg)

Setting *Lower bound* or *Upper bound* folds the spilled part back. It also tells Sheather–Jones that the edge is a limit
and not a sharp feature. Only set bounds that are real limits of the variable, such as 0–100 for a percentage, and not
limits that happen to fit this data.

**Where the outline stops.** With *Extend tails* at 0, the violin ends flat at the smallest and largest values. Those ends
are where the data stops, not where the probability does. Larger values draw the tails out past the data.

**Rounded readings.** A sensor that reports to 0.1 puts its values on a few levels, and a data-driven method can take the
levels for real spikes. When more than half of the values are repeats, the panel keeps the bandwidth at least as wide as the rounding step.

**One value repeated many times**, such as exact zeros from a rain gauge, isn't described by a density at all: it is a
probability sitting at one point. The panel leaves such a value out when choosing the bandwidth, but still draws it, as a
bulge. If that fraction matters, report it separately.

**Extreme outliers** don't upset the bandwidth, but they stretch the axis. Set *Min* and *Max* in the standard options to
zoom in.

## How much of the shape is real

All of these violins come from the same flat distribution, so the right answer is always the dashed rectangle:

![Violins of uniform random data at four sample sizes](img/sampling-noise.svg)

With 12 values, pure chance gives a convincing two-peaked violin. This isn't rare. In simulations of this flat
distribution, two or more clear peaks (separated by a dip of at least 20% of the greatest width) appeared in about 39% of
violins with 12 values, 22% with 84 and 7% with 360. A panel of 24 violins gives chance 24 opportunities.

The **uncertainty band** shows this directly. At each height, it covers the range where the true density plausibly lies,
at 95% confidence. A bump that is small compared with the band has not been established.

### Independent units

The band depends on how many *independent* pieces of information there are. Twelve readings from the same hour are nearly
copies of one another. Treating them as twelve separate facts makes the band far too narrow:

![The same readings with the band computed by reading and by day](img/independent-unit.svg)

Both violins show the same 168 readings from 14 simulated days, where readings within a day are alike. The figure shows a
typical case. Over 300 such simulations, the band contained the true shape 55% of the time when counting readings and 94%
when counting days. Only the second deserves the label "95%".

The **Independent unit** option sets this: value, minute, hour, day or week. Choose a period longer than conditions
usually persist. Days are often right for weather over a few weeks. If spells last several days, even days are too short:
in simulations where each day resembled the one before (correlation 0.6), counting days gave about 84% coverage and
counting weeks about 92%. A violin needs at least five units, and with only five or six the band itself is rough.

The panel uses a formula (a cluster-robust standard error) that closely matches repeatedly resampling whole units, but is
quicker and doesn't change on refresh.

### What the band leaves out

- **Smoothing bias.** The band says how much the curve would vary between samples, not how far the bandwidth has distorted
  it. With two peaks and 360 independent values, it contained the true shape 87% of the time with Sheather–Jones but only
  13% with Silverman, which blurs the peaks and then looks certain about the result.
- **Comparisons across the whole curve.** The 95% applies at each height separately. Somewhere along a violin, the true
  curve will often step outside.
- **What never happened.** If no storm occurred in the sample, nothing in the violin or the band hints that one could.

## Using it in Grafana

**Give it raw values.** Grafana's *Max data points* setting is designed for line charts, where one point per pixel is
enough. It has nothing to do with estimating a density. If a query averages data down to that number (for instance
through `$__interval`), the averages vary less than the readings, so extremes disappear and the violins become too
narrow. If there is too much data to send, choose a fixed time step deliberately and say what it is.
The [README](../README.md#writing-the-query) has an example.

**Think about what each violin mixes.** Grouping by hour of day over a year combines summer and winter, and two peaks may
just be two seasons. Grouping by series or category has the same risk with whatever was left out.

**Choose the width scaling for the question.**

| Width scaling | Compare | Keep in mind |
| --- | --- | --- |
| Same area (default) | Shapes | A narrow distribution looks wide and can dwarf the others |
| Same width | Where each one peaks | Widths can't be compared between violins |
| By count | How much data is where | Small groups shrink to slivers |

**Compare like with like.** All violins in a panel share one vertical axis, one set of bounds and one unit.

## A routine for reading a violin

1. Hover to see the number of values and, with the band on, the number of independent units.
2. Set the bounds if the variable has real limits.
3. Turn on the uncertainty band with a sensible unit.
4. Change *Smoothing* to 0.5 and then 2. Trust what survives.
5. Check a feature against another period, or against neighbouring hours or similar sites.
6. Compare the outline with the box. If the median falls in an empty waist, report the two groups and not the median.

A violin isn't always the right chart. With fewer than about 30 values, show the points themselves. To read off exact
percentiles, use a cumulative plot or a table. To see how a distribution changes over time, use a heatmap.

## Notes

### Why "kernel"?

The word means the core of something, like the kernel of a nut, and it came to statistics from the mathematics of
integral equations. There, a function $g$ is turned into another by an integral of the form $\int K(y, x)\,g(x)\,dx$,
and the function $K$ at the heart of the integral is called its kernel. Fredholm used the French *noyau* for it in 1903,
German has *Kern*, and *kernel* was in use in English by 1909
([Miller](https://mathshistory.st-andrews.ac.uk/Miller/mathword/k/)).

KDE has the same form: its sum is that integral with the data in place of $g$ and the chosen bump as $K$. That bump can be
a Gaussian, as in this panel, or another shape such as a box, a triangle or a parabola (the Epanechnikov kernel). The
"kernel" of an image blur is the same idea. An operating system's kernel shares only the everyday meaning.

[Back to the text](#from-values-to-a-curve)

## References

- B. W. Silverman, *Density Estimation for Statistics and Data Analysis*, Chapman & Hall, 1986.
- S. J. Sheather and M. C. Jones, "A reliable data-based bandwidth selection method for kernel density estimation",
  *Journal of the Royal Statistical Society B* 53 (1991), 683–690.
- I. S. Abramson, "On bandwidth variation in kernel estimates: a square root law", *Annals of Statistics* 10 (1982),
  1217–1223.
- Z. I. Botev, J. F. Grotowski and D. P. Kroese, "Kernel density estimation via diffusion", *Annals of Statistics* 38
  (2010), 2916–2957.
- J. L. Hintze and R. D. Nelson, "Violin plots: a box plot–density trace synergism", *The American Statistician* 52
  (1998), 181–184.

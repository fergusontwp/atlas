// The distribution curve in field stats (section 73): pure, no DOM and no SDK. The density on a grid (Gaussian kernel,
// Silverman's bandwidth, on the drawn scale), the values a log curve draws (section 74), label placement, value <-> x on both scales, a readable snapping
// of selected values, the label placement of the median and mean, the count in a range, and a range's where clause.
// tableStatsView.js draws it.

// Numbers only, sorted ascending (nulls, blanks and non-numbers left out).
export const sortedNumbers = (values) => values.map((v) => (v === null || v === undefined || v === "" ? NaN : Number(v))).filter(Number.isFinite).sort((a, b) => a - b);

// A deterministic sample of n from sorted values: evenly spaced ranks, so the sample keeps the shape (and the ends).
export function sampleSorted(sorted, n) {
  if (sorted.length <= n) return sorted;
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = sorted[Math.round((i * (sorted.length - 1)) / (n - 1))];
  return out;
}

// The p-quantile of sorted values (linear between ranks), null for none.
export function quantile(sorted, p) {
  if (!sorted.length) return null;
  const at = (sorted.length - 1) * p, lo = Math.floor(at), hi = Math.ceil(at);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

// The curve's values on its log 10 scale (section 74: every curve is log; a field that holds zeros or negatives still gets
// one): the positive values (sorted) and how many were left off (zero, negative). The counts of a selection still use
// every value (a rule "<= x" keeps the zeros too).
export function logValues(sorted) {
  const at = sorted.findIndex((v) => v > 0);
  const positive = at < 0 ? [] : sorted.slice(at);
  return { positive, excluded: sorted.length - positive.length };
}

// Where a label goes along the axis so it is never cut off: centred on x, or held to the start or the end of the width
// when it would run past it. textWidth: the label's width in pixels (an estimate is enough). Returns { x, anchor }.
export function placeLabel(x, textWidth, width) {
  const half = textWidth / 2;
  if (x - half < 0) return { x: 0, anchor: "start" };
  if (x + half > width) return { x: width, anchor: "end" };
  return { x, anchor: "middle" };
}

export const toScale = (v, log) => (log ? Math.log10(v) : v);
export const fromScale = (t, log) => (log ? 10 ** t : t);

// Silverman's rule of thumb on the drawn scale: 0.9 · min(sd, IQR / 1.34) · n^(-1/5); a fallback when it comes out 0
// (all values alike, or the quartiles equal): the sd, else a fiftieth of the range, else 1.
export function bandwidth(xs) {
  const n = xs.length;
  if (n < 2) return 1;
  const m = xs.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / (n - 1));
  const sorted = [...xs].sort((a, b) => a - b);
  const iqr = quantile(sorted, 0.75) - quantile(sorted, 0.25);
  const spread = iqr > 0 ? Math.min(sd, iqr / 1.34) : sd;
  const h = 0.9 * spread * n ** -0.2;
  if (h > 0) return h;
  const range = sorted[n - 1] - sorted[0];
  return range > 0 ? range / 50 : 1;
}

// The density of xs (already on the drawn scale) at `grid` points from lo to hi: { t: [...], y: [...] } (y integrates
// to about 1 over the whole line; the drawing normalizes to its height).
export function density(xs, { lo, hi, grid = 100, h = bandwidth(xs) }) {
  const t = [], y = [];
  const span = hi > lo ? hi - lo : 1, k = 1 / (xs.length * h * Math.sqrt(2 * Math.PI));
  for (let i = 0; i < grid; i++) {
    const at = lo + (span * i) / (grid - 1);
    let s = 0;
    for (const v of xs) { const u = (at - v) / h; if (u > -6 && u < 6) s += Math.exp(-0.5 * u * u); }
    t.push(at);
    y.push(s * k);
  }
  return { t, y };
}

// The axis: values to x pixels and back. { lo, hi } on the drawn scale (the min and max there), width in pixels.
export function axis({ min, max, log, width }) {
  const lo = toScale(min, log), hi = toScale(max, log), span = hi > lo ? hi - lo : 1;
  return {
    lo, hi, log, width,
    x: (v) => ((toScale(v, log) - lo) / span) * width,
    value: (x) => fromScale(lo + (Math.max(0, Math.min(width, x)) / width) * span, log),
  };
}

// A selected value snapped to a readable step, within [min, max]. Log: `digits` significant digits of the value itself
// (1.19734 -> 1.2); linear: a step of 10^(floor(log10(range)) - digits) (a range of 600,000 snaps to 1,000s).
export function snapValue(v, { min, max, log, digits = 2 }) {
  let out;
  if (log) out = Number(v.toPrecision(digits));
  else {
    const range = max - min;
    const step = range > 0 ? 10 ** (Math.floor(Math.log10(range)) - digits) : 1;
    out = Math.round(v / step) * step;
  }
  out = Number(out.toPrecision(12)); // no float noise (0.30000000000000004)
  return Math.min(max, Math.max(min, out));
}

// Where the median and mean labels go (section 75): each on the lowest row above the curve (row 0, nearest it) where its
// text doesn't touch a label already on that row, `gap` pixels apart, measured by the labels' own widths (placeLabel's
// box: a label held to an end counts from there). marks: [{ key, x, text }] in order of priority (the median first).
// Returns { rows (how many are used), [key]: { x, anchor, row } }.
export function labelLayout(marks, { width, charPx = 5.6, gap = 6 }) {
  const out = { rows: 0 }, taken = []; // taken[row]: [[left, right], ...]
  for (const m of marks) {
    const w = m.text.length * charPx, p = placeLabel(m.x, w, width);
    const left = p.anchor === "start" ? p.x : p.anchor === "end" ? p.x - w : p.x - w / 2, right = left + w;
    let row = 0;
    while ((taken[row] ?? []).some(([l, r]) => left < r + gap && right > l - gap)) row++;
    (taken[row] ??= []).push([left, right]);
    out[m.key] = { ...p, row };
    out.rows = Math.max(out.rows, row + 1);
  }
  return out;
}

// How many sorted values a range keeps: op "le" (<= a), "ge" (>= a), "between" (a <= v <= b).
export function countInRange(sorted, op, a, b) {
  const firstAbove = (x) => { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] <= x) lo = m + 1; else hi = m; } return lo; }; // index after the last <= x
  const firstAtLeast = (x) => { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < x) lo = m + 1; else hi = m; } return lo; };
  if (op === "le") return firstAbove(a);
  if (op === "ge") return sorted.length - firstAtLeast(a);
  const [x, y] = a <= b ? [a, b] : [b, a];
  return Math.max(0, firstAbove(y) - firstAtLeast(x));
}

// A number written for SQL: no locale separators, no exponent.
export function sqlNumber(v) {
  const n = Number(Number(v).toPrecision(12));
  const s = String(n);
  if (!/e/i.test(s)) return s;
  if (Number.isInteger(n)) return BigInt(n).toString(); // 1e21 and up: toFixed writes an exponent too
  return n.toFixed(20).replace(/0+$/, "").replace(/\.$/, "");
}

// The where clause of a range on a field.
export function rangeWhere(field, op, a, b) {
  if (op === "le") return `${field} <= ${sqlNumber(a)}`;
  if (op === "ge") return `${field} >= ${sqlNumber(a)}`;
  const [x, y] = a <= b ? [a, b] : [b, a];
  return `${field} >= ${sqlNumber(x)} AND ${field} <= ${sqlNumber(y)}`;
}

// The shaded part of the axis for a range: [x0, x1] in pixels.
export function rangePixels(ax, op, a, b) {
  if (op === "le") return [0, ax.x(a)];
  if (op === "ge") return [ax.x(a), ax.width];
  const [x, y] = [ax.x(a), ax.x(b)];
  return x <= y ? [x, y] : [y, x];
}

import { TABLE } from "./config.js";
import { h } from "./dom.js";
import { formatNumber, formatShare } from "./tableStats.js";
import { axis, countInRange, density, labelLayout, logValues, quantile, rangePixels, rangeWhere, sampleSorted, snapValue } from "./tableStatsCurve.js";

// The distribution curve of a number field in the stats popover (section 73), drawn as SVG from tableStatsCurve.js:
// the smoothed density (a thin accent line, a light fill), the median (solid) and mean (dashed) marks with labels, min
// and max at the ends, a grey bar for the quartiles, always on a log 10 scale (section 74: drawn from the positive
// values; zeros and negatives are left off the curve and said so, but counted in a selection); a selection
// (≤ | ≥ | Between) made by dragging on the curve or with the arrow keys, shaded under the curve, with its readout; Clear
// and Filter table (onFilter({ op, a, b, where, text }): the table's value filter, which Filter map takes to the map).
//
// data: { sorted (every value read, sorted; or an even sample of them), sampled (true when they are a sample), valued
// (rows with a value, for the share) }; stats: the popover's { min, max, mean, median }; existing: a range filter already
// on this field { op, a, b } (shown shaded). Returns null when fewer than two different positive values are left to draw.
const NS = "http://www.w3.org/2000/svg";
const s = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) el.setAttribute(k, String(v));
  el.append(...kids.filter(Boolean));
  return el;
};

export function createCurveView({ column, data, stats, existing = null, onFilter = () => {}, width = 264 }) {
  const C = TABLE.STATS.CURVE, T = C.TEXT;
  const sorted = data.sorted, n = sorted.length;
  // the curve: the positive values on a log axis; every value still counts in a selection
  const { positive, excluded } = logValues(sorted);
  if (positive.length < 2 || positive[positive.length - 1] <= positive[0]) return null;
  const min = positive[0], max = positive[positive.length - 1], log = true;
  const onAxis = (v) => Math.min(max, Math.max(min, v)); // a mark at 0 (a median of 0) sits at the left end
  let op = existing?.op ?? "le", a = existing?.a ?? null, b = existing?.b ?? null, active = "a";
  const sample = sampleSorted(positive, C.SAMPLE);
  // the median and mean labels (section 75): placed once (the marks don't move), each on the lowest row where it doesn't
  // touch the other; a second row only when needed, a row higher above the curve
  const ROW = 19, W = width; // a 10 px label's line box, as drawn, with room to spare
  const ax0 = axis({ min, max, log, width: W });
  const xMed = ax0.x(onAxis(stats.median ?? quantile(sorted, 0.5))), xMean = ax0.x(onAxis(stats.mean));
  const labels = labelLayout([{ key: "median", x: xMed, text: `${T.MEDIAN} ${formatNumber(stats.median)}` }, { key: "mean", x: xMean, text: `${T.MEAN} ${formatNumber(stats.mean)}` }],
    { width: W, charPx: C.LABEL_CHAR_PX, gap: C.LABEL_GAP_PX });
  const TOP = 4 + ROW * Math.max(1, labels.rows), H = C.HEIGHT_PX, AXIS = TOP + H, BOTTOM = AXIS + 20;
  const rowY = (row) => TOP - 4 - row * ROW; // a label's baseline

  const svg = s("svg", { class: "tcurve-svg", viewBox: `0 0 ${W} ${BOTTOM}`, width: "100%", height: BOTTOM, role: "group", tabindex: 0, "aria-label": T.LABEL(column.alias) });
  const readout = h("div", { class: "tcurve-readout", ariaLive: "polite" });
  const fmt = (v) => formatNumber(v);
  // a selected value as snapped (never rounded further: the rule reads exactly as the filter it makes)
  const fmtSel = (v) => v.toLocaleString("en-US", { maximumFractionDigits: 10 });
  let ax = null;

  // ---- drawing
  function draw() {
    ax = axis({ min, max, log, width: W });
    const xs = sample.map(Math.log10);
    const { t, y } = density(xs, { lo: ax.lo, hi: ax.hi, grid: C.GRID });
    const peak = Math.max(...y) || 1;
    const px = (ti) => ((ti - ax.lo) / ((ax.hi - ax.lo) || 1)) * W;
    const py = (yi) => AXIS - (yi / peak) * (H - 4);
    const line = t.map((ti, i) => `${i ? "L" : "M"}${px(ti).toFixed(1)},${py(y[i]).toFixed(1)}`).join(" ");
    const area = `${line} L${W},${AXIS} L0,${AXIS} Z`;
    const q1 = quantile(sorted, 0.25), q3 = quantile(sorted, 0.75);
    // a label where labelLayout put it: on its mark, or held inside the curve's width at either end (never cut off)
    const label = (key, text) => { const p = labels[key]; return s("text", { class: "tcurve-label", x: p.x, y: rowY(p.row), "text-anchor": p.anchor }, text); };
    const kids = [
      s("defs", {}, s("clipPath", { id: `tcurve-clip-${uid}` }, s("path", { d: area }))),
      s("path", { class: "tcurve-fill", d: area }),
    ];
    if (a !== null) {
      const [x0, x1] = rangePixels(ax, op, a, b ?? a);
      kids.push(s("rect", { class: "tcurve-sel", x: x0, y: TOP, width: Math.max(1, x1 - x0), height: H, "clip-path": `url(#tcurve-clip-${uid})` }));
    }
    kids.push(
      s("path", { class: "tcurve-line", d: line }),
      s("line", { class: "tcurve-axis", x1: 0, x2: W, y1: AXIS, y2: AXIS }),
      s("rect", { class: "tcurve-iqr", x: ax.x(onAxis(q1)), y: AXIS + 3, width: Math.max(1, ax.x(onAxis(q3)) - ax.x(onAxis(q1))), height: 3 }),
      // each mark's line reaches up to its own label's row
      s("line", { class: "tcurve-median", x1: xMed, x2: xMed, y1: rowY(labels.median.row) + 2, y2: AXIS }),
      s("line", { class: "tcurve-mean", x1: xMean, x2: xMean, y1: rowY(labels.mean.row) + 2, y2: AXIS }),
      label("median", `${T.MEDIAN} ${fmt(stats.median)}`),
      label("mean", `${T.MEAN} ${fmt(stats.mean)}`),
      s("text", { class: "tcurve-end", x: 0, y: BOTTOM - 2, "text-anchor": "start" }, fmt(min)),
      s("text", { class: "tcurve-end", x: W, y: BOTTOM - 2, "text-anchor": "end" }, fmt(max)),
    );
    if (a !== null) for (const [k, v] of [["a", a], ["b", op === "between" ? b : null]]) {
      if (v === null) continue;
      const x = ax.x(v);
      // each bound named (a tooltip, and for assistive tech) with its value as snapped
      const name = T.HANDLE(op === "between" ? k : op === "le" ? "b" : "a", fmtSel(v));
      kids.push(s("line", { class: `tcurve-handle${active === k ? " active" : ""}`, x1: x, x2: x, y1: TOP, y2: AXIS }),
        s("circle", { class: `tcurve-dot${active === k ? " active" : ""}`, cx: x, cy: TOP + 4, r: 4 }, s("title", {}, name)));
    }
    svg.replaceChildren(...kids);
    renderReadout();
  }
  const uid = Math.random().toString(36).slice(2, 8);

  // ---- the selection
  const count = () => (a === null ? null : countInRange(sorted, op, a, b ?? a));
  function rule() {
    if (a === null) return null;
    if (op === "between") { const [x, y] = a <= (b ?? a) ? [a, b ?? a] : [b ?? a, a]; return T.RULE(column.alias, op, fmtSel(x), fmtSel(y)); }
    return T.RULE(column.alias, op, fmtSel(a));
  }
  function renderReadout() {
    if (a === null) { readout.textContent = T.HINT; filterBtn.disabled = true; clearBtn.disabled = true; return; }
    const k = count();
    const share = n ? k / n : 0;
    const rows = data.sampled ? Math.round(share * data.valued) : k;
    readout.textContent = T.READOUT(rule(), rows.toLocaleString("en-US"), formatShare(share), data.sampled);
    filterBtn.disabled = false;
    clearBtn.disabled = false;
  }
  const snap = (v) => snapValue(v, { min, max, log, digits: C.SNAP_DIGITS });
  const xAt = (e) => { const r = svg.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * W; };
  let dragging = null;
  svg.addEventListener("pointerdown", (e) => {
    e.preventDefault(); // no text selection while dragging (section 74); the focus is given here instead
    svg.focus({ preventScroll: true, focusVisible: false }); // a mouse focus shows no keyboard ring
    const x = xAt(e), v = snap(ax.value(x));
    // near an existing handle: drag that one
    const near = (k, val) => val !== null && Math.abs(ax.x(val) - x) <= 8 ? k : null;
    const hit = a !== null ? (near("a", a) ?? (op === "between" ? near("b", b) : null)) : null;
    if (hit) active = hit;
    else if (op === "between") { a = v; b = v; active = "b"; }
    else { a = v; active = "a"; }
    dragging = e.pointerId;
    svg.setPointerCapture(e.pointerId);
    draw();
  });
  svg.addEventListener("pointermove", (e) => {
    if (dragging !== e.pointerId) return;
    const v = snap(ax.value(xAt(e)));
    if (active === "a") a = v; else b = v;
    draw();
  });
  const end = (e) => { if (dragging === e.pointerId) { dragging = null; svg.releasePointerCapture?.(e.pointerId); } };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  svg.addEventListener("keydown", (e) => {
    if (e.key === "Tab" && op === "between" && a !== null) {
      if (!e.shiftKey && active === "a") { active = "b"; e.preventDefault(); draw(); return; }
      if (e.shiftKey && active === "b") { active = "a"; e.preventDefault(); draw(); return; }
    }
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation(); // the table's own arrow keys don't move
    const step = (e.shiftKey ? C.KEY_STEP_BIG : C.KEY_STEP) * W * (e.key === "ArrowLeft" ? -1 : 1);
    if (a === null) { a = snap(op === "ge" ? max : min); if (op === "between") b = snap(max); active = "a"; }
    const cur = active === "a" ? a : b;
    // move by a share of the drawn range; past a snap step at least
    let next = snap(ax.value(ax.x(cur) + step));
    if (next === cur) next = snap(ax.value(ax.x(cur) + step * 2));
    if (active === "a") a = next; else b = next;
    draw();
  });

  // ---- the controls
  const opControl = h("calcite-segmented-control", { scale: "s", width: "full", label: T.OPERATOR_LABEL, class: "tcurve-ops",
    oncalciteSegmentedControlChange: (e) => { op = e.target.value; if (op === "between" && a !== null && b === null) b = snap(max); active = "a"; draw(); } },
  ...["le", "ge", "between"].map((v) => h("calcite-segmented-control-item", { value: v, checked: v === op }, T.OPERATORS[v])));
  // the small print under the curve: log scale, the values left off, a sample
  const scaleNote = h("span", { class: "tcurve-note" }, [T.LOG_SCALE, excluded ? T.NOT_DRAWN(excluded) : "", data.sampled ? T.SAMPLE : ""].filter(Boolean).join(" · "));
  const clearBtn = h("calcite-button", { scale: "s", appearance: "transparent", kind: "neutral", onclick: () => { a = b = null; draw(); } }, T.CLEAR);
  const filterBtn = h("calcite-button", { scale: "s", onclick: () => {
    if (a === null) return;
    const [x, y] = op === "between" && b !== null && b < a ? [b, a] : [a, b];
    onFilter({ op, a: x, b: op === "between" ? y : null, where: rangeWhere(column.name, op, x, y), text: rule() });
  } }, T.FILTER);

  const el = h("div", { class: "tcurve" },
    svg,
    h("div", { class: "tcurve-scales" }, scaleNote),
    opControl, readout);
  const actions = h("div", { class: "tcurve-actions" }, clearBtn, filterBtn);
  draw();
  return { el, actions, get state() { return { op, a, b, log, n, drawn: positive.length, excluded, sampled: data.sampled, count: count() }; } };
}

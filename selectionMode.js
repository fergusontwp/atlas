// The selection outline's symbols (selectionOutline.js, and the search outlines). No DOM and no SDK imports.
import { HIGHLIGHT, SELECTION } from "./config.js";
import { outlineColor, printColor } from "./printLeader.js";

// A highlight color as #rrggbb (lowercase; #rgb is expanded), or the fallback for anything else (null, a name, rgb()).
export const sanitizeColor = (value, fallback = HIGHLIGHT.DEFAULT_COLOR) => (typeof value === "string" ? printColor(value, fallback) : fallback);

// The casing under a highlight color: black under a light color, white under a dark one (relative luminance), at
// `alpha`, as an [r, g, b, a] SDK color.
export function casingColor(color, alpha) {
  const hex = outlineColor(color);
  return [...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), alpha];
}

// The outline's two symbols for a geometry type, drawn in this order: the contrasting casing underneath, the line in the
// highlight color on top. A polygon gets no-fill outlines, a line two lines, a point (or multipoint) two rings.
// outline: HIGHLIGHT.OUTLINE (LINE_ALPHA, when below 1, makes the line see-through); color: the highlight color (#rrggbb).
export function outlineSymbols(type, { color, outline }) {
  const { WIDTH, CASING_WIDTH, CASING_ALPHA, JOIN, CAP, RING_SIZE, LINE_ALPHA = 1 } = outline;
  const hex = sanitizeColor(color), casing = casingColor(hex, CASING_ALPHA);
  const main = LINE_ALPHA < 1 ? [...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), LINE_ALPHA] : hex;
  if (type === "polyline") {
    const line = (c, width) => ({ type: "simple-line", color: c, width, style: "solid", cap: CAP, join: JOIN });
    return [line(casing, CASING_WIDTH), line(main, WIDTH)];
  }
  if (type === "point" || type === "multipoint") {
    const ring = (c, width) => ({ type: "simple-marker", style: "circle", size: RING_SIZE, color: [0, 0, 0, 0], outline: { color: c, width } });
    return [ring(casing, CASING_WIDTH), ring(main, WIDTH)];
  }
  const fill = (c, width) => ({ type: "simple-fill", color: [0, 0, 0, 0], outline: { color: c, width, style: "solid", cap: CAP, join: JOIN } });
  return [fill(casing, CASING_WIDTH), fill(main, WIDTH)];
}

const rgba = (hex, alpha) => [...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), alpha];

// The active feature's symbols (selectionOutline.js, section 61), bottom first, for a look candidate:
//   A  today's outline (HIGHLIGHT.OUTLINE)
//   B  a wider outline (ACTIVE.MUTED.ACTIVE_WIDTH on ACTIVE_CASING_WIDTH); the set is muted (setOutline)
//   C  today's outline over a glow: a wide translucent band of the highlight color (GLOW_WIDTH, GLOW_ALPHA, round joins);
//      a point gets a glow ring under its ring
//   D  C plus a light fill of the highlight color (FILL_ALPHA) on a polygon
// grow (px) widens every line and ring (the flash).
export function activeSymbols(type, { color, candidate = SELECTION.ACTIVE.CANDIDATE, grow = 0, active = SELECTION.ACTIVE, outline = HIGHLIGHT.OUTLINE } = {}) {
  let o = { ...outline };
  if (candidate === "B") o = { ...o, WIDTH: active.MUTED.ACTIVE_WIDTH, CASING_WIDTH: active.MUTED.ACTIVE_CASING_WIDTH };
  if (grow) o = { ...o, WIDTH: o.WIDTH + grow, CASING_WIDTH: o.CASING_WIDTH + grow, RING_SIZE: o.RING_SIZE + grow };
  const base = outlineSymbols(type, { color, outline: o });
  if (candidate !== "C" && candidate !== "D") return base;
  const hex = sanitizeColor(color), glow = rgba(hex, active.GLOW_ALPHA), width = active.GLOW_WIDTH + grow;
  const none = [0, 0, 0, 0];
  let under;
  if (type === "polyline") under = [{ type: "simple-line", color: glow, width, style: "solid", cap: "round", join: "round" }];
  else if (type === "point" || type === "multipoint") under = [{ type: "simple-marker", style: "circle", size: o.RING_SIZE, color: none, outline: { color: glow, width } }];
  else {
    under = [{ type: "simple-fill", color: none, outline: { color: glow, width, style: "solid", cap: "round", join: "round" } }];
    if (candidate === "D" && active.FILL_ALPHA > 0) under.unshift({ type: "simple-fill", color: rgba(hex, active.FILL_ALPHA), outline: { color: none, width: 0 } });
  }
  return [...under, ...base];
}

// The rest of the selection's outline options (selectionDraw.js) for a look candidate: muted for B, else SET_SYMBOL.
export function setOutline(candidate = SELECTION.ACTIVE.CANDIDATE, { set = SELECTION.SET_SYMBOL, active = SELECTION.ACTIVE } = {}) {
  const base = { ...HIGHLIGHT.OUTLINE, ...set };
  if (candidate !== "B") return base;
  return { ...base, WIDTH: active.MUTED.WIDTH, LINE_ALPHA: active.MUTED.LINE_ALPHA, CASING_ALPHA: active.MUTED.CASING_ALPHA };
}

// The flash's extra width at time t (0..1): PULSES smooth breaths up to growPx and back to 0.
export function flashGrow(t, { growPx = SELECTION.ACTIVE.FLASH.GROW_PX, pulses = SELECTION.ACTIVE.FLASH.PULSES } = {}) {
  if (!(t > 0) || t >= 1) return 0;
  return growPx * Math.sin(Math.PI * pulses * t) ** 2;
}

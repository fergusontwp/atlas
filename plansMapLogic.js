// The Plans map layer's scale rules (section 65): the pure parts, tested. No DOM and no SDK imports.
import { PLANS } from "./config.js";

// The band's width (pt) at a scale: linear between the stops of BAND.WIDTH_BY_SCALE (as the SDK's size visual variable
// interpolates), held at the first stop's width closer in and the last's farther out. stops: [{ scale, pt }].
export function widthAtScale(scale, stops = PLANS.MAP.BAND.WIDTH_BY_SCALE) {
  const s = [...stops].sort((a, b) => a.scale - b.scale);
  if (!s.length) return PLANS.MAP.BAND.WIDTH_PT;
  if (!(scale > s[0].scale)) return s[0].pt;
  for (let i = 1; i < s.length; i++) {
    if (scale <= s[i].scale) { const t = (scale - s[i - 1].scale) / (s[i].scale - s[i - 1].scale); return s[i - 1].pt + t * (s[i].pt - s[i - 1].pt); }
  }
  return s.at(-1).pt;
}

// The size visual variable for the band (renderer visualVariables).
export const bandSizeVariable = (stops = PLANS.MAP.BAND.WIDTH_BY_SCALE) => ({
  type: "size", valueExpression: "$view.scale", stops: [...stops].sort((a, b) => a.scale - b.scale).map((x) => ({ value: x.scale, size: x.pt })),
});

// How precisely the linked features are read at a scale: "full" at FULL_PRECISION_SCALE and closer, else "generalized".
export const precisionAt = (scale, full = PLANS.MAP.FULL_PRECISION_SCALE) => (scale <= full ? "full" : "generalized");

// The maxAllowableOffset (view units) for a precision: 0 for full; generalized, the size of one pixel at
// FULL_PRECISION_SCALE (resolution scaled from the view's current one), so zoomed out the error stays under a pixel.
export const offsetFor = (precision, { resolution, scale, full = PLANS.MAP.FULL_PRECISION_SCALE }) => (precision === "full" ? 0 : (resolution * full) / scale);

// ---- the dots (zoomed out past DOT_SCALE)

// The feature a plan's dot sits on: its largest linked feature by area; a tie, the smaller object id. features:
// [{ id, oid, area, point }]; a feature whose point is null (its geometry missing or empty, so no inside point) is
// skipped, so a plan still gets its dot on its next largest feature (section 66). Returns one of them, or null.
export function planDotAnchor(features) {
  let best = null;
  for (const f of features ?? []) {
    if (!f || f.point === null) continue;
    if (!best || (f.area ?? 0) > (best.area ?? 0) || ((f.area ?? 0) === (best.area ?? 0) && (f.oid ?? Infinity) < (best.oid ?? Infinity))) best = f;
  }
  return best;
}

// The dots on each anchor feature (section 73). Where the feature shows a visible notes badge (badged: a Set of anchor
// ids), the first plan sits at OFFSET_PT, beside the badge at the same inside point; where it doesn't, the first dot
// sits on the anchor itself. Each next plan steps STACK_STEP_PT farther left, up to MAX_STACK dots; past it the last
// dot stands for the rest too (extra: how many more it names). plansByAnchor: Map(anchorId -> [planKey]) in a stable
// order. Returns [{ anchorId, keys, index, badged, offsetPt: [x, y] (before the scale: dotOffset), extra }].
export function dotSlots(plansByAnchor, { badged = new Set(), cfg = PLANS.MAP.DOT } = {}) {
  const out = [];
  for (const [anchorId, keys] of plansByAnchor ?? []) {
    const list = [...new Set(keys)];
    const n = Math.min(list.length, Math.max(1, cfg.MAX_STACK));
    const has = badged.has(anchorId);
    const [x0, y0] = has ? cfg.OFFSET_PT : [0, 0];
    for (let i = 0; i < n; i++) {
      const last = i === n - 1;
      const mine = last ? list.slice(i) : [list[i]];
      out.push({ anchorId, keys: mine, index: i, badged: has, offsetPt: [x0 - i * cfg.STACK_STEP_PT, y0], extra: mine.length - 1 });
    }
  }
  return out;
}

// The offset's factor at a scale: OFFSET_BY_SCALE's stops, straight lines between them, the ends held.
export function offsetFactor(scale, stops = PLANS.MAP.DOT.OFFSET_BY_SCALE) {
  if (!stops?.length) return 1;
  if (scale <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [s0, f0] = stops[i - 1], [s1, f1] = stops[i];
    if (scale <= s1) return f0 + ((f1 - f0) * (scale - s0)) / (s1 - s0);
  }
  return stops.at(-1)[1];
}

// A dot's offset on screen at a scale (section 73): the slot's offset times offsetFactor, then kept so the dot's centre
// stays inside the feature's extent on screen (room: { left, right, up, down } in points from the anchor to the
// extent's edges at this scale). A feature narrower than MIN_FEATURE_PT keeps the slot's own offset (the dot and the
// badge together at the anchor, the fixed gap between them). Returns [dx, dy] in points.
export function dotOffset(slot, { scale, room, cfg = PLANS.MAP.DOT }) {
  const f = offsetFactor(scale, cfg.OFFSET_BY_SCALE);
  let [dx, dy] = slot.offsetPt.map((v) => v * f);
  if (!room) return [dx, dy];
  const across = Math.min(room.left + room.right, room.up + room.down);
  if (across < cfg.MIN_FEATURE_PT) return [...slot.offsetPt];
  dx = Math.max(-room.left, Math.min(room.right, dx));
  dy = Math.max(-room.down, Math.min(room.up, dy));
  return [dx, dy];
}

// Points on screen per map unit at a view's resolution (map units per pixel; 72 points to 96 CSS pixels).
export const pointsPerUnit = (resolution) => 72 / 96 / resolution;

// ---- a plan shown on the map

// Whether a plan's own highlight (hatch, band, dot) is drawn: not while the plan is shown on the map (shownKeys: the
// shown and visible plans' keys) and the view is at SHOWN_HIDE_SCALE or closer.
export const highlightVisible = ({ planKey, shownKeys, scale, cfg = PLANS.MAP }) => !(shownKeys?.has?.(planKey) && scale <= cfg.SHOWN_HIDE_SCALE);

// ---- the hover tooltip

// One tooltip line for a plan: its name and date, and for a parcel or development plan how many features it links
// ("Lot 12 Land Development · Jul 15, 2026 · 3 parcels"), or its piece count when it has several pieces. A road plan
// shows its name and date only (section 66: no segment or piece count). plan: { name, dateText, sourceKey, pieceCount,
// idCount }; src: the link source ({ noun, nouns }).
export function tipLine(plan, src, T = PLANS.MAP.TEXT) {
  const road = plan.sourceKey === "roads";
  const what = road ? "" : plan.pieceCount > 1 ? T.PIECES(plan.pieceCount) : src && plan.idCount ? T.FEATURES(plan.idCount, src) : "";
  return T.TIP_LINE([plan.name, plan.dateText, what]);
}

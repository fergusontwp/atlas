// The map hover's pure parts (section 68): which subscriber an answer belongs to, a badge's box on screen, and where a
// tooltip goes. No DOM and no SDK, so they are tested (mapHoverLogic.test.mjs). mapHover.js is the SDK side.
import { MAP_HOVER } from "./config.js";

// Split one hit test's results between the subscribers (highest priority first). Each gets its own results (those on
// its layers, in the hit test's order) and `covered`: a higher-priority subscriber has a result at this point too (the
// badges win over the plans: the plans' tooltip doesn't show over a badge).
// subs: [{ owns(layer) -> bool }], already sorted. results: [{ layer, graphic }]. Returns [{ own, covered }] in subs' order.
export function splitResults(subs, results) {
  let covered = false;
  return subs.map((s) => {
    const own = (results ?? []).filter((r) => r?.layer && s.owns(r.layer));
    const out = { own, covered };
    if (own.length) covered = true;
    return out;
  });
}

// A badge's box on screen (px, y down): its anchor on screen plus its offset (points, y up), half its width and height,
// and `margin` px around. The size: the pill (with its ring when it has one) at the badge scale, the dot (and its ring) past
// DOT_SCALE. size: { w, h } in points. Returns { x0, y0, x1, y1 } or null without an anchor.
export function badgeBox(anchor, offsetPt, size, { margin = MAP_HOVER.BOX_MARGIN_PX, pxPerPt = MAP_HOVER.PX_PER_PT } = {}) {
  if (!anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.y)) return null;
  const cx = anchor.x + (offsetPt?.[0] ?? 0) * pxPerPt, cy = anchor.y - (offsetPt?.[1] ?? 0) * pxPerPt;
  const hw = (size.w * pxPerPt) / 2 + margin, hh = (size.h * pxPerPt) / 2 + margin;
  return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
}

export const inBox = (at, box) => !!(at && box && at.x >= box.x0 && at.x <= box.x1 && at.y >= box.y0 && at.y <= box.y1);

// Where a tooltip goes (px, relative to its host): beside the pointer (`gap` right and below), flipped to the left or
// above when it would run past the host's edge, never closer than `edge` to the host's top left. at: the pointer in the
// map's own coordinates. map, host: { left, top, width, height } (the map element's and the host's client rects).
// tip: { width, height }.
export function tipPosition(at, map, host, tip, { gap = MAP_HOVER.TIP_GAP_PX, flipGap = MAP_HOVER.TIP_FLIP_GAP_PX, edge = MAP_HOVER.TIP_EDGE_PX } = {}) {
  const ox = map.left - host.left, oy = map.top - host.top;
  let x = ox + at.x + gap.x, y = oy + at.y + gap.y;
  if (x + tip.width > host.width - edge) x = ox + at.x - tip.width - flipGap;
  if (y + tip.height > host.height - edge) y = oy + at.y - tip.height - flipGap;
  return { left: Math.max(edge, x), top: Math.max(edge, y) };
}

// A point inside a polygon's rings (even-odd: a hole's ring cancels its outer ring), plain coordinates.
export function pointInRings([x, y], rings) {
  let inside = false;
  for (const ring of rings ?? []) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

// The distance from a point to a polyline's paths (plain coordinates); Infinity without a segment.
export function distanceToPaths([x, y], paths) {
  let best = Infinity;
  for (const path of paths ?? []) {
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1], [bx, by] = path[i];
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
      best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
    }
  }
  return best;
}

// Whether the hovered keys are still under the pointer (section 68): `hovered` (the plans being hovered) against `here`
// (the keys the drawn shapes find at the pointer, a Set). "keep": every hovered key is still here; "left": none is (the
// hover ends now, no hit test needed); "unsure": some are (a hit test decides).
export function stillHere(hovered, here) {
  const want = [...new Set(hovered ?? [])];
  if (!want.length) return "left";
  const n = want.filter((k) => here?.has(k)).length;
  return n === want.length ? "keep" : n === 0 ? "left" : "unsure";
}

// "Best fit" for point labels (section 90): each label goes to the first position, in a preferred order, where it
// overlaps no label already placed and no point symbol, so the most labels fit. Pure: screen boxes in, positions out
// (labelBestFit.js reads the features in view, measures the text and sets the layer's label classes).
//
// Why our own: SDK 5.1's 2D labeler takes one labelPlacement per label class and, with deconflictionStrategy "static",
// hides a label that collides; it never tries another position for it. So the positions are chosen here, and the layer
// gets one label class per position used, each with a where clause naming its features.

// The distance from a point's center to the near edges of its label, in px, for a marker `markerPx` across. Measured in
// the harness on SDK 5.1 (2D): 10.5 px for a 5 px marker, 16.5 for 13 px, 34.5 for 40 px, whatever the text size:
// about 0.7 x the marker plus 6.7. Config can tune both numbers (LABELS.BEST.OFFSET).
import { quote } from "./filterSql.js";

export function labelDistance(markerPx, { PER_MARKER = 0.7, BASE_PX = 6.7 } = {}) {
  return Math.max(0, Number(markerPx) || 0) * PER_MARKER + BASE_PX;
}

// A label's box on screen ({ x0, y0, x1, y1 }, y down) for a point at (x, y): position is one of the nine "above-left" …
// "below-right" placements; w and h the text's size; d the distance from the center (labelDistance); dx and dy the
// symbol's offsets in px (dy down).
export function boxAt(x, y, position, w, h, d, dx = 0, dy = 0) {
  const [v, hz] = String(position).split("-");
  const left = hz === "left" ? x - d - w : hz === "right" ? x + d : x - w / 2;
  const top = v === "above" ? y - d - h : v === "below" ? y + d : y - h / 2;
  return { x0: left + dx, y0: top + dy, x1: left + dx + w, y1: top + dy + h };
}

const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

// A grid of boxes for overlap tests (cells of `cell` px), so a thousand labels stay quick.
function boxIndex(cell = 64) {
  const cells = new Map();
  const keys = (b) => {
    const out = [];
    for (let i = Math.floor(b.x0 / cell); i <= Math.floor(b.x1 / cell); i++) for (let j = Math.floor(b.y0 / cell); j <= Math.floor(b.y1 / cell); j++) out.push(`${i},${j}`);
    return out;
  };
  return {
    add(b) { for (const k of keys(b)) (cells.get(k) ?? cells.set(k, []).get(k)).push(b); },
    // a box in the way: anything another label reserved
    any(b, skip) {
      for (const k of keys(b)) for (const o of cells.get(k) ?? []) if (o.owner !== skip && hit(b, o)) return true;
      return false;
    },
  };
}

// The positions: items [{ id, x, y, w, h }] (screen px). opts:
//   order       the positions to try, preferred first (LABELS.BEST.ORDER)
//   distance    labelDistance for the layer's symbol
//   markerPx    the symbol's size. As in the SDK (measured in the harness): a label reserves its text and its own
//               point's symbol; another label may cross a point that has no label, never one that has.
//   pad         px kept clear around each label
//   dx, dy      the symbol's offsets in px (dy down)
//   bounds      { x0, y0, x1, y1 }: a label must lie inside (the view); null for no limit
// Two rounds, each a sweep top to bottom, left to right, over the labels not placed yet, each label clear of what the
// others reserved (and its own symbol clear of their text):
//   1. the first position only (one fixed position, as the SDK alone would place them);
//   2. every position.
// So Best fit starts from what one fixed position fits and only adds labels at other positions.
// Gives Map(id -> position | null): null when no position is free.
export function placeBest(items, { order, distance, markerPx = 0, pad = 0, dx = 0, dy = 0, bounds = null } = {}) {
  const index = boxIndex();
  const r = markerPx / 2;
  const markOf = (it) => ({ x0: it.x - r, y0: it.y - r, x1: it.x + r, y1: it.y + r, owner: it.id });
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const sweep = [...items].sort((a, b) => a.y - b.y || a.x - b.x || byId(a, b));
  const out = new Map(items.map((it) => [it.id, null]));
  for (const positions of [order.slice(0, 1), order]) {
    for (const it of sweep) {
      if (out.get(it.id)) continue;
      const mark = markOf(it);
      if (r > 0 && index.any(mark, it.id)) continue; // another label covers this point: it can't have one
      for (const position of positions) {
        const b = boxAt(it.x, it.y, position, it.w, it.h, distance, dx, dy);
        if (bounds && (b.x0 < bounds.x0 || b.y0 < bounds.y0 || b.x1 > bounds.x1 || b.y1 > bounds.y1)) continue;
        const padded = { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad };
        if (index.any(padded, it.id)) continue;
        index.add({ ...padded, owner: it.id });
        if (r > 0) index.add(mark);
        out.set(it.id, position);
        break;
      }
    }
  }
  return out;
}

// The where clause naming some features by object id (numbers; anything else is quoted as text).
export function whereFor(field, ids) {
  const list = ids.map((id) => (typeof id === "number" && Number.isFinite(id) ? String(id) : quote(id)));
  return `${field} IN (${list.join(",")})`;
}

// Positions to label classes' groups, in `order`: [{ position, ids }]. The unplaced ones, when `fallback` is given, come
// last as their own group { position: fallback, ids, rest: true } (left out when it is null: no label for them).
export function groupPositions(placed, order, fallback = null) {
  const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const groups = new Map(order.map((p) => [p, []]));
  const rest = [];
  for (const [id, position] of placed) {
    if (!position) { if (fallback) rest.push(id); continue; }
    if (!groups.has(position)) groups.set(position, []);
    groups.get(position).push(id);
  }
  const out = [...groups].filter(([, ids]) => ids.length > 0).map(([position, ids]) => ({ position, ids: ids.sort(byId) }));
  if (rest.length) out.push({ position: fallback, ids: rest.sort(byId), rest: true });
  return out;
}

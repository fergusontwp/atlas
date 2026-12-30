// One selection for the whole app (section 61): the map, the attribute table's tabs, the right panel, the map drawing and
// the selection chip read it and change it only through this store. Pure: no DOM and no SDK imports.
//
// A state is { items, active, anchors, origin }:
//   items    an ordered list of { layerKey, oid } (layerKey: the stable layer key, tableGridLogic.stableLayerKey, never a
//            title). The same feature is never in it twice. The order is the panel's paging order: layers in the order
//            they got their first selected feature; inside a layer, the order its features were added.
//   active   the index of the item shown in the right panel, or null (the panel closed).
//   anchors  { layerKey: oid }: where the table's Shift ranges start, per layer.
//   origin   the last change's source: "click" | "search" | "table" | "box" | "toggle" (or null).
//
// Every operation returns { state, change } with change = { added, removed, activeChanged, capped, origin }. Nothing is
// changed in place: a caller that keeps the old state can compare.
import { SELECTION } from "./config.js";

export const itemKey = (item) => `${item.layerKey}\n${item.oid}`;
export const emptyState = () => ({ items: [], active: null, anchors: {}, origin: null });

// layers in the order of their first item; inside a layer, the given order; duplicates dropped (the first one stays)
function grouped(items) {
  const groups = new Map(), seen = new Set();
  for (const it of items) {
    const k = itemKey(it);
    if (seen.has(k)) continue;
    seen.add(k);
    if (!groups.has(it.layerKey)) groups.set(it.layerKey, []);
    groups.get(it.layerKey).push({ layerKey: it.layerKey, oid: it.oid });
  }
  return [...groups.values()].flat();
}

const keyAt = (state, i) => (i === null || i === undefined || !state.items[i] ? null : itemKey(state.items[i]));

// The new state from the new item list and the key of the item to make active; the change record compares with `prev`.
function commit(prev, items, activeKey, { origin = null, capped = false, anchors = prev.anchors } = {}) {
  const before = new Set(prev.items.map(itemKey)), after = new Set(items.map(itemKey));
  const added = items.filter((it) => !before.has(itemKey(it)));
  const removed = prev.items.filter((it) => !after.has(itemKey(it)));
  let active = null;
  if (activeKey !== null) { const i = items.findIndex((it) => itemKey(it) === activeKey); active = i < 0 ? null : i; }
  const activeChanged = keyAt(prev, prev.active) !== (active === null ? null : itemKey(items[active]));
  const state = { items, active, anchors, origin: origin ?? prev.origin };
  return { state, change: { added, removed, activeChanged, capped, origin: state.origin } };
}

// The removal rule (toggle, remove, a layer's part replaced): the active item stays active if it is kept; if it goes,
// the next item after it that is kept becomes active, else the previous one, else none.
function activeAfterRemoval(prev, keptKeys) {
  if (prev.active === null || !prev.items[prev.active]) return null;
  const own = itemKey(prev.items[prev.active]);
  if (keptKeys.has(own)) return own;
  for (let i = prev.active + 1; i < prev.items.length; i++) { const k = itemKey(prev.items[i]); if (keptKeys.has(k)) return k; }
  for (let i = prev.active - 1; i >= 0; i--) { const k = itemKey(prev.items[i]); if (keptKeys.has(k)) return k; }
  return null;
}

// The whole selection becomes these items (a plain click, a search, a deep link). activeIndex points into `items` (null:
// none active). Over `max` the first `max` are kept and capped is true.
export function replace(state, items, activeIndex = 0, { origin = "click", max = SELECTION.MAX_SELECT } = {}) {
  const all = grouped(items);
  const kept = all.slice(0, max);
  const want = activeIndex === null || !items[activeIndex] ? null : itemKey(items[activeIndex]);
  const keptKeys = new Set(kept.map(itemKey));
  const activeKey = want !== null && keptKeys.has(want) ? want : want !== null && kept.length ? itemKey(kept[0]) : null;
  return commit(state, kept, activeKey, { origin, capped: all.length > kept.length });
}

// Only one layer's part changes (the table's actions: it sees its own layer only). The layer keeps its place in the
// order (or goes last when new); `oids` is its new part in order. activeOid: an oid of the new part to make active;
// undefined keeps the active item when it stays (else the removal rule); null leaves none active when the active item
// was in this layer. anchor: the layer's new Shift anchor (undefined keeps it).
export function replaceLayer(state, layerKey, oids, activeOid = undefined, { origin = "table", max = SELECTION.MAX_SELECT, anchor = undefined } = {}) {
  const others = state.items.filter((it) => it.layerKey !== layerKey).length;
  const fresh = grouped(oids.map((oid) => ({ layerKey, oid })));
  const room = Math.max(0, max - others);
  const part = fresh.slice(0, room);
  const out = [];
  let inserted = false;
  for (const it of state.items) {
    if (it.layerKey !== layerKey) { out.push(it); continue; }
    if (!inserted) { out.push(...part); inserted = true; }
  }
  if (!inserted) out.push(...part);
  const keptKeys = new Set(out.map(itemKey));
  let activeKey;
  const prevActive = state.active === null ? null : state.items[state.active];
  if (activeOid !== undefined && activeOid !== null && keptKeys.has(itemKey({ layerKey, oid: activeOid }))) activeKey = itemKey({ layerKey, oid: activeOid });
  else if (activeOid === null && prevActive?.layerKey === layerKey) activeKey = null;
  else activeKey = activeAfterRemoval(state, keptKeys);
  const anchors = anchor === undefined ? state.anchors : { ...state.anchors, [layerKey]: anchor };
  return commit(state, out, activeKey, { origin, capped: fresh.length > part.length, anchors });
}

// Add items (no duplicates), up to `max` in all. `active`: an item to make active (when it is in the selection
// afterwards); otherwise the active item stays, or with none active the first added one becomes active.
export function add(state, items, { active = null, origin = "toggle", max = SELECTION.MAX_SELECT } = {}) {
  const have = new Set(state.items.map(itemKey));
  const fresh = grouped(items).filter((it) => !have.has(itemKey(it)));
  const room = Math.max(0, max - state.items.length);
  const part = fresh.slice(0, room);
  const out = grouped([...state.items, ...part]);
  const keys = new Set(out.map(itemKey));
  let activeKey = null;
  if (active && keys.has(itemKey(active))) activeKey = itemKey(active);
  else if (state.active !== null) activeKey = keyAt(state, state.active);
  else if (part.length) activeKey = itemKey(part[0]);
  return commit(state, out, activeKey, { origin, capped: fresh.length > part.length });
}

// Remove items; the active one follows the removal rule.
export function remove(state, items, { origin = "toggle" } = {}) {
  const drop = new Set(items.map(itemKey));
  const out = state.items.filter((it) => !drop.has(itemKey(it)));
  if (out.length === state.items.length) return { state, change: { added: [], removed: [], activeChanged: false, capped: false, origin: state.origin } };
  return commit(state, out, activeAfterRemoval(state, new Set(out.map(itemKey))), { origin });
}

// Ctrl+click: add the item (it becomes active) or remove it (the removal rule).
export function toggle(state, item, { origin = "toggle", max = SELECTION.MAX_SELECT } = {}) {
  const k = itemKey(item);
  return state.items.some((it) => itemKey(it) === k) ? remove(state, [item], { origin }) : add(state, [item], { active: item, origin, max });
}

export const clear = (state, { origin = "click" } = {}) => commit(state, [], null, { origin, anchors: {} });

export function clearLayer(state, layerKey, { origin = "table" } = {}) {
  const r = remove(state, state.items.filter((it) => it.layerKey === layerKey), { origin });
  if (!(layerKey in r.state.anchors)) return r;
  const anchors = { ...r.state.anchors };
  delete anchors[layerKey];
  return { state: { ...r.state, anchors }, change: r.change };
}

// The panel shows another item (paging, a row click on a selected row); null: none (the panel closed).
export function setActive(state, index, { origin = null } = {}) {
  const i = index === null || index === undefined || index < 0 || index >= state.items.length ? null : index;
  return commit(state, state.items, i === null ? null : itemKey(state.items[i]), { origin: origin ?? state.origin });
}

// ---- reading
export function byLayer(state) {
  const out = new Map();
  for (const it of state.items) {
    if (!out.has(it.layerKey)) out.set(it.layerKey, []);
    out.get(it.layerKey).push(it.oid);
  }
  return out;
}
export const count = (state) => state.items.length;
export function countByLayer(state) {
  const out = new Map();
  for (const it of state.items) out.set(it.layerKey, (out.get(it.layerKey) ?? 0) + 1);
  return out;
}
export const activeItem = (state) => (state.active === null ? null : state.items[state.active] ?? null);
export const indexOf = (state, item) => { const k = itemKey(item); return state.items.findIndex((it) => itemKey(it) === k); };

// A store around the state: the operations above, and listeners called with (state, change) after every change that
// added, removed or moved the active item.
export function createSelectionStore({ max = () => SELECTION.MAX_SELECT } = {}) {
  let state = emptyState();
  const listeners = new Set();
  const apply = ({ state: next, change }) => {
    const changed = change.added.length || change.removed.length || change.activeChanged;
    state = next;
    if (changed) for (const cb of [...listeners]) cb(state, change);
    return change;
  };
  const cap = () => (typeof max === "function" ? max() : max);
  return {
    get state() { return state; },
    get count() { return state.items.length; },
    replace: (items, activeIndex = 0, opts = {}) => apply(replace(state, items, activeIndex, { max: cap(), ...opts })),
    replaceLayer: (layerKey, oids, activeOid, opts = {}) => apply(replaceLayer(state, layerKey, oids, activeOid, { max: cap(), ...opts })),
    add: (items, opts = {}) => apply(add(state, items, { max: cap(), ...opts })),
    remove: (items, opts = {}) => apply(remove(state, items, opts)),
    toggle: (item, opts = {}) => apply(toggle(state, item, { max: cap(), ...opts })),
    clear: (opts = {}) => apply(clear(state, opts)),
    clearLayer: (layerKey, opts = {}) => apply(clearLayer(state, layerKey, opts)),
    setActive: (index, opts = {}) => apply(setActive(state, index, opts)),
    byLayer: () => byLayer(state),
    countByLayer: () => countByLayer(state),
    activeItem: () => activeItem(state),
    indexOf: (item) => indexOf(state, item),
    has: (item) => indexOf(state, item) >= 0,
    subscribe(cb) { listeners.add(cb); return () => listeners.delete(cb); },
  };
}

// ---- gestures

// The order a box adds one layer's hits in: screen reading order of each feature's center, top to bottom then left to
// right (screen space, so a rotated map reads as it looks). Centers within `rowTolerance` px of a row's first center are
// one row. points: [{ x, y, oid }] (x or y null: geometry not loaded yet; those go last, by object id). Returns the
// indices of `points` in reading order.
export function readingOrder(points, { rowTolerance = SELECTION.BOX.ROW_TOLERANCE_PX } = {}) {
  const placed = [], missing = [];
  points.forEach((p, i) => (p && Number.isFinite(p.x) && Number.isFinite(p.y) ? placed : missing).push(i));
  placed.sort((a, b) => points[a].y - points[b].y || points[a].x - points[b].x || a - b);
  const out = [];
  for (let i = 0; i < placed.length;) {
    const top = points[placed[i]].y;
    let j = i;
    while (j < placed.length && points[placed[j]].y - top <= rowTolerance) j++;
    out.push(...placed.slice(i, j).sort((a, b) => points[a].x - points[b].x || points[a].y - points[b].y || a - b));
    i = j;
  }
  const oidOf = (i) => points[i]?.oid;
  missing.sort((a, b) => (oidOf(a) ?? Infinity) - (oidOf(b) ?? Infinity) || a - b);
  return [...out, ...missing];
}

// The order a box adds its layers in, and the feature it makes active (section 62). hitsByLayer: [{ layerKey, oids }]
// with each layer's hits in reading order (all of the box's hits on that layer, already selected ones too); mapOrder:
// the layer keys top-most first. "most": the layers by their number of hits, most first, a tie to the upper layer in map
// order; the active item is the biggest layer's first hit (even when it was already selected). "first": map order, and
// no active item (the old behaviour: the active feature stays). Layers without hits are left out.
export function boxLayerOrder(hitsByLayer, mapOrder, { mode = SELECTION.BOX.ACTIVE_LAYER } = {}) {
  const rank = new Map(mapOrder.map((k, i) => [k, i]));
  const at = (k) => (rank.has(k) ? rank.get(k) : Infinity);
  const layers = hitsByLayer.filter((l) => l.oids?.length);
  const byMap = [...layers].sort((a, b) => at(a.layerKey) - at(b.layerKey));
  if (mode !== "most") return { order: byMap.map((l) => l.layerKey), active: null };
  const sorted = [...byMap].sort((a, b) => b.oids.length - a.oids.length || at(a.layerKey) - at(b.layerKey));
  const top = sorted[0];
  return { order: sorted.map((l) => l.layerKey), active: top ? { layerKey: top.layerKey, oid: top.oids[0] } : null };
}

// Ctrl+click and Shift+click (the sticky rule): with features already selected, a hit on a layer that already has
// selected features wins (the top one of those); otherwise the top hit. hits: [{ layerKey }] top first. Returns the
// index of the hit to use, or -1 with no hits.
export function pickToggleHit(hits, selectedLayerKeys, { sticky = SELECTION.STICKY_LAYER } = {}) {
  if (!hits?.length) return -1;
  if (sticky && selectedLayerKeys?.size) {
    const i = hits.findIndex((h) => selectedLayerKeys.has(h.layerKey));
    if (i >= 0) return i;
  }
  return 0;
}

// What a left-button gesture on the map does: "replace" (a click), "toggle" (Ctrl+click), "add" (Shift+click), "boxAdd"
// (Shift+drag), "boxRemove" (Ctrl+Shift+drag) or "none". On macOS Cmd (metaKey) is Ctrl, and Ctrl+click there is the
// right-click, so it does nothing here. A press that moved less than minDragPx is a click. While the panel is suspended
// (Measure, the workspace, the mosaic, Print), nothing.
export function gestureFor({ button = 0, ctrlKey = false, metaKey = false, shiftKey = false, dragPx = 0, isMac = false, suspended = false } = {},
  { minDragPx = SELECTION.BOX.MIN_DRAG_PX } = {}) {
  if (suspended || button !== 0) return "none";
  if (isMac && ctrlKey && !metaKey) return "none";
  const ctrl = isMac ? metaKey : ctrlKey;
  const drag = dragPx >= minDragPx;
  if (drag) return shiftKey ? (ctrl ? "boxRemove" : "boxAdd") : "none";
  if (shiftKey) return ctrl ? "toggle" : "add";
  return ctrl ? "toggle" : "replace";
}

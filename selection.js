import { SELECTION } from "./config.js";
import { createSelectionStore, itemKey } from "./selectionStore.js";
import { stableLayerKey } from "./tableGridLogic.js";
import { featureLayer } from "./popupSelection.js";

// The app's one selection (section 61): the store (selectionStore.js) plus what it needs from the map. Created before the
// panel; the panel, the attribute table, the drawing (selectionDraw.js), the gestures (mapSelect.js) and the chip read
// and change the selection only through `store`.
//
//   keyOf(layer)       the stable layer key (service URL plus layer id, never the title)
//   layerOf(key)       the layer on the map with that key (null when it left the map)
//   itemOf(graphic)    { layerKey, oid } for a feature (a click hit, a search result), or null
//   hint(item, g)      remember a feature's graphic (the click hit or the search result), so the panel shows it without
//                      reading it again; hintOf(item) reads it back. At most HINTS kept.
export function createSelection(map) {
  const store = createSelectionStore({ max: () => SELECTION.MAX_SELECT });
  const keys = new WeakMap();
  const keyOf = (layer) => {
    if (!layer) return null;
    if (!keys.has(layer)) keys.set(layer, stableLayerKey(layer));
    return keys.get(layer);
  };
  let byKey = null; // key -> layer, rebuilt after the map's layers change
  map?.allLayers?.on?.("change", () => { byKey = null; });
  const layerOf = (key) => {
    if (!byKey) {
      byKey = new Map();
      for (const layer of map?.allLayers ?? []) {
        const k = keyOf(layer);
        if (k && !byKey.has(k)) byKey.set(k, layer);
      }
    }
    return byKey.get(key) ?? null;
  };
  const oidOf = (graphic, layer = featureLayer(graphic)) =>
    graphic?.getObjectId?.() ?? (layer?.objectIdField ? graphic?.attributes?.[layer.objectIdField] : null) ?? null;
  const itemOf = (graphic) => {
    const layer = featureLayer(graphic);
    const layerKey = keyOf(layer), oid = oidOf(graphic, layer);
    if (!layerKey) return null;
    // a feature without an object id (rare: a layer that can't be queried by id) is kept by its graphic's uid
    return { layerKey, oid: oid ?? `uid:${graphic.uid}` };
  };
  const HINTS = 200;
  const hints = new Map();
  const hint = (item, graphic) => {
    if (!item || !graphic) return;
    const k = itemKey(item);
    hints.delete(k);
    hints.set(k, graphic);
    if (hints.size > HINTS) hints.delete(hints.keys().next().value);
  };
  const hintOf = (item) => (item ? hints.get(itemKey(item)) ?? null : null);
  // The active feature's look (SELECTION.ACTIVE.CANDIDATE, A to D): switchable for the session from the console
  // (viewer.selection.candidate = "B") to compare; the outline and the drawing follow.
  const lookListeners = new Set();
  let candidate = SELECTION.ACTIVE.CANDIDATE;
  const look = {
    get candidate() { return candidate; },
    set candidate(c) { if (!["A", "B", "C", "D"].includes(c) || c === candidate) return; candidate = c; lookListeners.forEach((cb) => cb(c)); },
    onChange: (cb) => lookListeners.add(cb),
  };
  // dragging: a box selection is being drawn (mapSelect.js); the panel's follow-on-page never pans then
  return { store, keyOf, layerOf, itemOf, oidOf, hint, hintOf, look, dragging: false };
}

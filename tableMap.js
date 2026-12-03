import { perf } from "./perf.js";
import { HIGHLIGHT, TABLE } from "./config.js";
import { outlineSymbols } from "./selectionMode.js";
import { highlightColor } from "./highlightColor.js";

// The attribute table on the map (attributeTable.js): the hovered row. The selection itself, every layer's, is drawn by
// selectionDraw.js (selection-set, section 61). Never the SDK's highlight (HighlightOptions are never touched on a live
// view; section 44).
//
//   table-hover      one feature emphasized while the pointer is over its row: directly under selection-outline (the
//                    selection outline's own symbols); selection-set goes directly under it.
//
// Geometry is queried by object id, generalized to the view (maxAllowableOffset = the view's resolution), and cached
// per tab (TABLE.HOVER.CACHE ids); the selection's own cache (selectionDraw.js) is used first.
export async function setupTableMap({ mapEl, selection = null }) {
  const [GraphicsLayer, Graphic] = await $arcgis.import(["@arcgis/core/layers/GraphicsLayer.js", "@arcgis/core/Graphic.js"]);
  const map = mapEl.map, view = mapEl.view;
  const hover = new GraphicsLayer({ id: "table-hover", title: "Table hover", listMode: "hide" });
  map.add(hover);

  // directly under selection-outline (selectionOutline.js keeps that one under the edge lengths); selectionDraw.js puts
  // selection-set directly under this one. (map.reorder(layer, i): i counts from the bottom; moving a layer that sits
  // below the target goes to target - 1, as in selectionOutline.js)
  let placing = false;
  function place() {
    if (placing) return;
    placing = true;
    try {
      const at = map.layers.indexOf(hover);
      const outline = map.layers.find((l) => l.id === "selection-outline");
      if (outline) {
        const r = map.layers.indexOf(outline);
        if (at >= 0 && r >= 0 && at !== r - 1) map.reorder(hover, at < r ? r - 1 : r);
      } else if (at !== map.layers.length - 1) map.reorder(hover, map.layers.length - 1);
    } finally { placing = false; }
  }
  map.layers.on("change", () => perf.time("layers-change:table-hover", place));
  place();

  async function fetchGeometry(layer, ids, offset, { signal, onRequest } = {}) {
    onRequest?.("geometry");
    const q = { objectIds: ids, outFields: [layer.objectIdField], returnGeometry: true, outSpatialReference: view.spatialReference };
    if (offset > 0) q.maxAllowableOffset = offset;
    const { features } = await layer.queryFeatures(q, { signal });
    const out = new Map();
    for (const f of features) out.set(f.attributes[layer.objectIdField], f.geometry);
    return out;
  }
  const fromSelection = (tab, oid) => selection?.draw?.cachedGeometry({ layerKey: tab.key, oid }) ?? null;
  let enabled = true; // false while the pane is hidden or the tab's layer is off
  let onRequestFn = null;

  // a new highlight color: the hovered feature's new symbols
  highlightColor.onChange(() => { if (hoverGraphics.length) setHover(hoverOid.tab, hoverOid.oid, true); });

  // ---- hover: one feature, its geometry cached per tab (TABLE.HOVER.CACHE ids, least recently used dropped)
  const hoverCaches = new WeakMap();
  let hoverGraphics = [];
  let hoverOid = { tab: null, oid: null };
  let hoverCtl = null;
  async function setHover(tab, oid, force = false) {
    if (!force && hoverOid.tab === tab && hoverOid.oid === oid) return;
    hoverOid = { tab, oid };
    hoverCtl?.abort();
    if (oid === null || oid === undefined || !tab || !enabled) { hover.removeAll(); hoverGraphics = []; return; }
    if (!hoverCaches.has(tab)) hoverCaches.set(tab, new Map());
    const cache = hoverCaches.get(tab);
    let geometry = cache.get(oid) ?? fromSelection(tab, oid);
    if (!geometry) {
      const ctl = (hoverCtl = new AbortController());
      try {
        geometry = (await fetchGeometry(tab.layer, [oid], view.resolution, { signal: ctl.signal, onRequest: onRequestFn })).get(oid) ?? null;
      } catch (err) {
        if (err?.name !== "AbortError") console.warn("Attribute table: couldn't read the hovered row's geometry:", err);
        return;
      }
      if (ctl.signal.aborted || hoverOid.oid !== oid) return;
      if (geometry) {
        cache.set(oid, geometry);
        if (cache.size > TABLE.HOVER.CACHE) cache.delete(cache.keys().next().value);
      }
    } else { cache.delete(oid); cache.set(oid, geometry); }
    if (!geometry) return;
    const fresh = outlineSymbols(geometry.type, { color: highlightColor.get(), outline: HIGHLIGHT.OUTLINE }).map((symbol) => new Graphic({ geometry, symbol }));
    const old = hover.graphics.toArray();
    hover.addMany(fresh);
    hover.removeMany(old);
    hoverGraphics = fresh;
  }

  // A feature's geometry for zooming (from the caches, else the layer).
  async function geometryOf(tab, oid) {
    const cached = fromSelection(tab, oid) ?? hoverCaches.get(tab)?.get(oid);
    if (cached) return cached;
    return (await fetchGeometry(tab.layer, [oid], 0)).get(oid) ?? null;
  }

  return {
    setHover,
    geometryOf,
    // hover off (the pane is hidden, or the tab's layer is switched off) and back on
    setEnabled(on) {
      enabled = on;
      if (!on) { hover.removeAll(); hoverGraphics = []; hoverOid = { tab: null, oid: null }; hoverCtl?.abort(); }
    },
    setOnRequest(fn) { onRequestFn = fn; },
    forget(tab) { hoverCaches.delete(tab); if (hoverOid.tab === tab) setHover(null, null); },
    layers: { hover },
  };
}

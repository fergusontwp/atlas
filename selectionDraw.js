import { perf } from "./perf.js";
import { SELECTION } from "./config.js";
import { outlineSymbols, setOutline } from "./selectionMode.js";
import { highlightColor } from "./highlightColor.js";
import { itemKey } from "./selectionStore.js";
import { layerVisibility, popupOrigins, visibleInMap } from "./popupSelection.js";

// The whole selection on the map (section 61), every layer, whether a table is open or not. Never the SDK's highlight
// (HighlightOptions are never touched on a live view; section 44).
//
//   selection-set  a list-hidden group directly under table-hover (attributeTable's, when it exists) and so under
//                  selection-outline, re-placed when the map's layers change. Two graphics layers, the casings under the
//                  lines, so neighbouring features never cover each other's line: the highlight color, thinner than the
//                  active outline (SELECTION.SET_SYMBOL), on the contrasting casing (casingColor); no fill; points as
//                  small rings. A layer that is switched off draws nothing (its items stay selected).
//
// Geometry is read by object id in batches per layer, generalized to the view (maxAllowableOffset = the view's
// resolution), and cached for the session by (layerKey, oid) (SELECTION.GEOMETRY_CACHE, least recently used dropped);
// past SELECTION.FULL_PRECISION_SCALE the selected features in view are read again at full precision. Only changes are
// drawn: graphics are added and removed by difference, never rebuilt wholesale, so a Ctrl+click on a selection of
// thousands adds or removes one pair. At most SELECTION.MAX_DRAWN are drawn, the first in selection order.
export async function setupSelectionDraw({ mapEl, selection }) {
  const [GraphicsLayer, GroupLayer, Graphic, reactiveUtils] = await $arcgis.import([
    "@arcgis/core/layers/GraphicsLayer.js", "@arcgis/core/layers/GroupLayer.js", "@arcgis/core/Graphic.js", "@arcgis/core/core/reactiveUtils.js",
  ]);
  const map = mapEl.map, view = mapEl.view, store = selection.store;
  const casings = new GraphicsLayer({ id: "selection-set-casing", title: "Selection (casing)", listMode: "hide" });
  const lines = new GraphicsLayer({ id: "selection-set-line", title: "Selection (line)", listMode: "hide" });
  const group = new GroupLayer({ id: "selection-set", title: "Selection", listMode: "hide", layers: [casings, lines] });
  map.add(group);

  // directly under table-hover if there is one, else under selection-outline (map.reorder(layer, i): i counts from the
  // bottom; moving a layer that sits below the target goes to target - 1, as in selectionOutline.js)
  let placing = false;
  function place() {
    if (placing) return;
    placing = true;
    try {
      const ref = map.layers.find((l) => l.id === "table-hover") ?? map.layers.find((l) => l.id === "selection-outline");
      const at = map.layers.indexOf(group), r = ref ? map.layers.indexOf(ref) : -1;
      if (at >= 0 && r >= 0 && at !== r - 1) map.reorder(group, at < r ? r - 1 : r);
    } finally { placing = false; }
  }
  map.layers.on("change", () => perf.time("layers-change:selection-set", place));
  place();

  // SELECTION.SET_SYMBOL, or muted for look candidate B (selectionMode.setOutline)
  const symbols = (type) => outlineSymbols(type, { color: highlightColor.get(), outline: setOutline(selection.look?.candidate) });

  // ---- geometry: itemKey -> { geometry, offset }, least recently used first
  const cache = new Map();
  const touch = (k, entry) => { cache.delete(k); cache.set(k, entry); if (cache.size > SELECTION.GEOMETRY_CACHE) cache.delete(cache.keys().next().value); };
  const wantOffset = () => (view.scale <= SELECTION.FULL_PRECISION_SCALE ? 0 : view.resolution);
  let requests = 0;
  async function fetchGeometry(layer, ids, offset, { signal, extent = null } = {}) {
    const batch = Math.max(1, Math.min(SELECTION.BATCH, layer.capabilities?.query?.maxRecordCount ?? SELECTION.BATCH));
    const out = new Map();
    for (let i = 0; i < ids.length; i += batch) {
      requests++;
      const q = { objectIds: ids.slice(i, i + batch), outFields: [layer.objectIdField], returnGeometry: true, outSpatialReference: view.spatialReference };
      if (offset > 0) q.maxAllowableOffset = offset;
      if (extent) { q.geometry = extent; q.spatialRelationship = "intersects"; }
      const { features } = await layer.queryFeatures(q, { signal });
      for (const f of features) out.set(f.attributes[layer.objectIdField], f.geometry);
    }
    return out;
  }
  // a feature kept by its graphic's uid (no object id) has only the geometry it was clicked with
  const isUid = (item) => String(item.oid).startsWith("uid:");

  // ---- what is drawn: itemKey -> [casing graphic, line graphic]
  let drawn = new Map();
  let want = []; // the items to draw now, in selection order
  let controller = null;
  let lastStats = { requested: 0, drawn: 0, ms: 0, capped: false, added: 0, removed: 0 };
  const listeners = new Set();

  // the selection's items whose layer is on the map and switched on, the first MAX_DRAWN of them
  function wanted() {
    const out = [];
    const on = new Map();
    let all = 0;
    for (const item of store.state.items) {
      if (!on.has(item.layerKey)) { const layer = selection.layerOf(item.layerKey); on.set(item.layerKey, !!layer && visibleInMap(layer)); }
      if (!on.get(item.layerKey)) continue;
      all++;
      if (out.length < SELECTION.MAX_DRAWN) out.push(item);
    }
    return { items: out, capped: all > out.length, visible: all };
  }
  function graphicsFor(geometry) {
    const [c, l] = symbols(geometry.type);
    return [new Graphic({ geometry, symbol: c }), new Graphic({ geometry, symbol: l })];
  }
  // Draw what is cached for `want`: graphics added and removed by difference.
  function sync() {
    const keys = new Set(want.map(itemKey));
    const removeC = [], removeL = [];
    for (const [k, [c, l]] of drawn) {
      const entry = cache.get(k);
      if (!keys.has(k) || !entry || c.geometry !== entry.geometry) { removeC.push(c); removeL.push(l); drawn.delete(k); }
    }
    if (removeC.length) { casings.removeMany(removeC); lines.removeMany(removeL); }
    const addC = [], addL = [];
    for (const item of want) {
      const k = itemKey(item);
      if (drawn.has(k)) continue;
      let entry = cache.get(k);
      if (!entry && isUid(item)) {
        const g = selection.hintOf(item)?.geometry;
        if (g) { entry = { geometry: g, offset: 0 }; touch(k, entry); }
      }
      if (!entry?.geometry) continue;
      const pair = graphicsFor(entry.geometry);
      drawn.set(k, pair);
      addC.push(pair[0]); addL.push(pair[1]);
    }
    if (addC.length) { casings.addMany(addC); lines.addMany(addL); }
    return { added: addC.length, removed: removeC.length };
  }

  // Draw the store as it is now; resolves with the stats when drawn.
  async function draw() {
    controller?.abort();
    const ctl = (controller = new AbortController());
    const t0 = performance.now();
    const w = wanted();
    want = w.items;
    const first = sync(); // what is cached already shows (and what left goes) at once
    let added = first.added, removed = first.removed;
    try {
      const offset = wantOffset();
      const missing = new Map(); // layerKey -> oids
      for (const item of want) {
        if (isUid(item) || cache.has(itemKey(item))) continue;
        if (!missing.has(item.layerKey)) missing.set(item.layerKey, []);
        missing.get(item.layerKey).push(item.oid);
      }
      if (missing.size) {
        await Promise.all([...missing].map(async ([layerKey, oids]) => {
          const layer = selection.layerOf(layerKey);
          if (!layer?.queryFeatures) return;
          const got = await fetchGeometry(layer, oids, offset, { signal: ctl.signal });
          for (const [oid, geometry] of got) touch(itemKey({ layerKey, oid }), { geometry, offset });
        }));
        if (ctl.signal.aborted) return lastStats;
        const more = sync();
        added += more.added; removed += more.removed;
      }
      await refine(ctl.signal);
    } catch (err) {
      if (err?.name === "AbortError") return lastStats;
      console.warn("Selection: couldn't draw the selection on the map:", err);
    }
    lastStats = { requested: w.visible, drawn: drawn.size, ms: Math.round(performance.now() - t0), capped: w.capped, added, removed };
    listeners.forEach((cb) => cb(lastStats));
    return lastStats;
  }
  // Zoomed in past what the cached geometry was generalized for: the selected features in view, read again finer (only
  // those in view are asked for, so a draw on a selection of thousands sends nothing when nothing in view is coarse).
  async function refine(signal) {
    if (!want.length) return;
    const offset = wantOffset();
    const coarse = new Map();
    const ext = view.extent;
    // only coarse features whose cached shape is in view (the others stay generalized until they come into view)
    const inView = (g) => !!ext && (g.type === "point" ? ext.contains(g) : !!g.extent && ext.intersects(g.extent));
    for (const item of want) {
      const e = cache.get(itemKey(item));
      if (!e || isUid(item) || !(e.offset > Math.max(offset * 1.5, 0)) || !inView(e.geometry)) continue;
      if (!coarse.has(item.layerKey)) coarse.set(item.layerKey, []);
      coarse.get(item.layerKey).push(item.oid);
    }
    if (!coarse.size) return;
    await Promise.all([...coarse].map(async ([layerKey, oids]) => {
      const layer = selection.layerOf(layerKey);
      if (!layer?.queryFeatures) return;
      const got = await fetchGeometry(layer, oids, offset, { signal, extent: view.extent });
      if (signal?.aborted) return;
      for (const [oid, geometry] of got) touch(itemKey({ layerKey, oid }), { geometry, offset });
    }));
    if (!signal?.aborted) sync();
  }

  // one draw per frame however many store changes come in it
  let scheduled = null;
  const schedule = () => {
    if (!scheduled) scheduled = new Promise((resolve) => requestAnimationFrame(() => { scheduled = null; resolve(draw()); }));
    return scheduled;
  };
  store.subscribe((state, change) => { if (change.added.length || change.removed.length) schedule(); });
  reactiveUtils.when(() => view.stationary, () => {
    perf.count("watch:selection:stationary");
    if (!want.length) return;
    controller?.abort();
    const ctl = (controller = new AbortController());
    refine(ctl.signal).catch((err) => { if (err?.name !== "AbortError") console.warn("Selection: couldn't refine the selection's geometry:", err); });
  });
  // a layer switched on or off (through any parent), or added or removed: draw again
  reactiveUtils.watch(() => popupOrigins(map.layers).flatMap((layer) => layerVisibility(layer)), () => schedule());
  map.allLayers.on("change", () => perf.time("layers-change:selection-redraw", schedule));

  // a new highlight color (or a candidate's style): the same graphics, new symbols
  function restyle() {
    for (const [, [c, l]] of drawn) {
      const [sc, sl] = symbols(c.geometry.type);
      c.symbol = sc;
      l.symbol = sl;
    }
  }
  highlightColor.onChange(restyle);
  selection.look?.onChange(restyle);

  const api = {
    layer: group, layers: { selection: group, casings, lines },
    draw: schedule,
    // a feature's geometry from the cache (null when not read yet)
    cachedGeometry: (item) => cache.get(itemKey(item))?.geometry ?? null,
    // the geometry of a layer's features is stale (an edit): read again on the next draw
    forgetLayer(layerKey) {
      for (const k of [...cache.keys()]) if (k.startsWith(`${layerKey}\n`)) cache.delete(k);
      schedule();
    },
    // the geometries of a layer's features, read into the cache when missing (the box orders its hits with them, and
    // the drawing then has them): Map(oid -> geometry or null)
    async ensure(layerKey, oids, { signal } = {}) {
      const layer = selection.layerOf(layerKey);
      const missing = oids.filter((oid) => !cache.has(itemKey({ layerKey, oid })));
      if (missing.length && layer?.queryFeatures) {
        const offset = wantOffset();
        const got = await fetchGeometry(layer, missing, offset, { signal });
        for (const [oid, geometry] of got) touch(itemKey({ layerKey, oid }), { geometry, offset });
      }
      return new Map(oids.map((oid) => [oid, cache.get(itemKey({ layerKey, oid }))?.geometry ?? null]));
    },
    onDraw: (cb) => listeners.add(cb),
    get stats() { return { ...lastStats, graphics: casings.graphics.length + lines.graphics.length, cached: cache.size, requests }; },
  };
  selection.draw = api;
  return api;
}

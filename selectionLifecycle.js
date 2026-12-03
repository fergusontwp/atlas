import { perf } from "./perf.js";
import { SELECTION } from "./config.js";
import { popupOrigins, visibleInMap, layerVisibility } from "./popupSelection.js";
import { andWhere } from "./tableGridLogic.js";
import { setStatus } from "./ui.js";

// The selection through the map's changes (section 61):
//   a layer's definitionExpression changes (the parcel filter's Apply and Clear): its selected features that no longer
//     pass are removed (queryObjectIds with their ids and the new where, in chunks); the active one follows the removal
//     rule (the next, else the previous, else none). The table's own row filters only mark ids "not shown"; unchanged.
//   a layer is switched off: its items stay (not drawn, the pager skips them, the chip says "(off)"); when the active
//     item's layer goes off, the panel moves to the next item on a layer that is on (else the previous; else it closes).
//     The hits of a plain click keep their own rule (panel.js: the next hit at that point).
//   a layer leaves the map: its items are dropped.
const CHUNK = 1000;
export async function setupSelectionLifecycle({ mapEl, selection, panel }) {
  const reactiveUtils = await $arcgis.import("@arcgis/core/core/reactiveUtils.js");
  const map = mapEl.map, store = selection.store;

  // ---- definition expressions
  const expressions = new WeakMap();
  const running = new Map(); // layerKey -> AbortController
  async function recheck(layer) {
    const key = selection.keyOf(layer);
    const oids = store.byLayer().get(key);
    if (!oids?.length || typeof layer.queryObjectIds !== "function") return;
    running.get(key)?.abort();
    const ctl = new AbortController();
    running.set(key, ctl);
    try {
      const where = andWhere(layer.definitionExpression);
      const passing = new Set();
      for (let i = 0; i < oids.length; i += CHUNK) {
        const got = await layer.queryObjectIds({ objectIds: oids.slice(i, i + CHUNK), where }, { signal: ctl.signal });
        for (const oid of got ?? []) passing.add(oid);
      }
      if (ctl.signal.aborted) return;
      const gone = (store.byLayer().get(key) ?? []).filter((oid) => !passing.has(oid) && !String(oid).startsWith("uid:"));
      if (gone.length) store.remove(gone.map((oid) => ({ layerKey: key, oid })), { origin: "toggle" });
    } catch (err) {
      if (err?.name === "AbortError") return;
      console.warn(`Selection: couldn't check "${layer.title}"'s selected features against its new filter:`, err);
      setStatus("warning", SELECTION.TEXT.FILTER_FAILED, SELECTION.TEXT.FILTER_FAILED_MSG(layer.title));
    } finally {
      if (running.get(key) === ctl) running.delete(key);
    }
  }
  function syncExpressions() {
    for (const layer of popupOrigins(map.layers)) {
      const now = layer.definitionExpression ?? null;
      if (!expressions.has(layer)) { expressions.set(layer, now); continue; }
      if (expressions.get(layer) === now) continue;
      expressions.set(layer, now);
      recheck(layer);
    }
  }
  reactiveUtils.watch(() => popupOrigins(map.layers).map((l) => l.definitionExpression), syncExpressions);
  syncExpressions();

  // ---- layers switched off: the panel moves off the active item when its layer goes off
  const itemOn = (item) => { const l = selection.layerOf(item.layerKey); return !!l && visibleInMap(l); };
  function syncActive() {
    if (panel.hits) return; // a plain click's hits: panel.js shows the next hit at that point
    const st = store.state;
    if (st.active === null || itemOn(st.items[st.active])) return;
    for (let j = st.active + 1; j < st.items.length; j++) if (itemOn(st.items[j])) { store.setActive(j); return; }
    for (let j = st.active - 1; j >= 0; j--) if (itemOn(st.items[j])) { store.setActive(j); return; }
    panel.close();
  }
  reactiveUtils.watch(() => popupOrigins(map.layers).flatMap((l) => layerVisibility(l)), syncActive);

  // ---- layers removed from the map: their items go
  map.allLayers.on("change", () => perf.time("layers-change:selection-lifecycle", () => {
    const gone = store.state.items.filter((it) => !selection.layerOf(it.layerKey));
    if (gone.length) store.remove(gone, { origin: "toggle" });
  }));

  return { recheck };
}

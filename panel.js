import { perf } from "./perf.js";
import { PARCEL_PANEL, SELECTION } from "./config.js";
import { openLightbox } from "./lightbox.js";
import { h } from "./dom.js";
import { createSelectableLayers, featureLayer, orderPopupFeatures, popupOrigins, visibleInMap } from "./popupSelection.js";
import { activeItem, itemKey } from "./selectionStore.js";
import { createSelection } from "./selection.js";

const DEFAULT_HEADING = "Selected parcel";
const LOADER_DELAY_MS = 250; // quick loads never flash the loading indicator

// All Web Map popup content uses the full-height, resizable right panel. It shows the app's selection (selection.js,
// section 61): the store's active item, and with two or more items a pager through them in store order ("3 of 15
// selected"); after a plain click, the hits at that point ("1 of 3 here"), each page replacing the selection.
// Returns { clearSelection, close, selectedObjectId, selectedValue, selectedFeature, selectByObjectId, fetchHits, showHits,
// setSuspended(on, owner), suspendedBy, suspended, onSuspendedChange(cb), setHighlightOff(off) (kept for Print; the
// selection is never filled), onSelectionChange, selection } for other parts of the UI. onSelectionChange(cb) calls
// cb(selectedFeature()) for every feature shown (a click, paging, search, ?parcel=, the attribute table) and when the
// panel empties.
export async function setupParcelPanel(mapEl, parcel, { selection = createSelection(mapEl.map) } = {}) {
  const store = selection.store;
  const initialFeatureEl = document.getElementById("parcel-feature");
  let featureEl = initialFeatureEl;
  const shellPanel = document.getElementById("parcel-shell-panel");
  const card = document.getElementById("parcel-card");
  const emptyEl = document.getElementById("parcel-empty");
  const loadingEl = document.getElementById("parcel-loading");
  const errorEl = document.getElementById("parcel-error");
  const bodyEl = document.getElementById("parcel-body");
  featureEl.map = mapEl.map; // needed because the Arcade expressions use $map
  featureEl.spatialReference = mapEl.spatialReference;
  featureEl.autoDestroyDisabled = true; // cached renderers are released explicitly when the selection changes
  const renderedFeatures = new Map();

  function watchFeature(renderer) {
    renderer.addEventListener("arcgisPropertyChange", (event) => {
      if (renderer === featureEl && event.detail.name === "state") {
        updateView();
        if (renderer.state === "ready" && pageSpan) { pageSpan({ content: "rendered" }); pageSpan = null; }
      }
    });
  }
  watchFeature(featureEl);

  // Keep the SDK's evaluated Web Map content, including Arcade and attachments, alongside each hit.
  // Hidden renderers load in the background; paging only changes which one is visible.
  function cacheFeature(hit) {
    perf.count(renderedFeatures.has(hit) ? "page:content:cached" : "page:content:new");
    if (renderedFeatures.has(hit)) return renderedFeatures.get(hit);
    const renderer = renderedFeatures.size ? h("arcgis-feature", {
      map: mapEl.map, spatialReference: mapEl.spatialReference, autoDestroyDisabled: true, hidden: true,
    }) : initialFeatureEl;
    if (renderer !== initialFeatureEl) {
      watchFeature(renderer);
      renderer.addEventListener("arcgisReady", () => {
        if (renderedFeatures.get(hit) === renderer && renderer.shadowRoot) watchShadow(renderer.shadowRoot);
      }, { once: true });
      bodyEl.append(renderer);
    }
    renderer.hidden = true;
    renderer.graphic = hit;
    renderedFeatures.set(hit, renderer);
    return renderer;
  }

  function releaseFeature(renderer) {
    if (renderer === initialFeatureEl) renderer.graphic = null;
    else {
      renderer.destroy();
      renderer.remove();
    }
  }

  function clearFeatureCache() {
    featureEl.removeAttribute("id");
    renderedFeatures.forEach(releaseFeature);
    renderedFeatures.clear();
    featureEl = initialFeatureEl;
    featureEl.id = "parcel-feature";
    featureEl.graphic = null;
    featureEl.hidden = false;
  }

  const previous = h("calcite-action", { icon: "chevron-left", text: "Previous feature", title: "Previous feature", scale: "s" });
  const next = h("calcite-action", { icon: "chevron-right", text: "Next feature", title: "Next feature", scale: "s" });
  const counter = h("span", { class: "popup-counter", ariaLive: "polite" });
  const pager = h("div", { class: "popup-pager", slot: "header-actions-end", hidden: true }, previous, counter, next);
  card.append(pager);
  // The hits at one click point, while the selection is the one hit shown: { graphics, items, keys, index }. The pager
  // then pages the hits ("1 of 3 here"), each page replacing the selection with that hit. Otherwise, with two or more
  // items selected, it pages the selection in store order ("3 of 15 selected").
  let hits = null;
  // The selection's features, read by object id when shown (itemKey -> Promise of the graphic), and the ones resolved.
  const listGraphics = new Map(), listResolved = new Map();
  let source = null; // the store's origin when the shown feature was shown: "click" | "search" | "table" | "box" | "toggle"
  let latestClick = 0;
  let inflight;
  const selectableListeners = new Set();
  // Changing the click scope cancels an earlier click's pending response; it removes nothing already selected.
  const selectable = createSelectableLayers(mapEl.map, () => {
    ++latestClick;
    inflight?.abort();
    selectableListeners.forEach((cb) => cb());
  });

  // An item's layer is on (through every parent); the pager skips items on layers that are off.
  const itemVisible = (item) => { const layer = selection.layerOf(item.layerKey); return !!layer && visibleInMap(layer); };
  // Where the pager goes from here (-1: nowhere).
  function stepTarget(delta) {
    if (hits) { const j = hits.index + delta; return j >= 0 && j < hits.graphics.length ? j : -1; }
    const st = store.state;
    if (st.active === null) return -1;
    for (let j = st.active + delta; j >= 0 && j < st.items.length; j += delta) if (itemVisible(st.items[j])) return j;
    return -1;
  }
  function updatePager() {
    const st = store.state;
    const [at, count, label] = hits ? [hits.index, hits.graphics.length, SELECTION.TEXT.HITS_PAGER] : [st.active ?? 0, st.items.length, SELECTION.TEXT.LIST_PAGER];
    pager.hidden = count < 2 || st.active === null;
    counter.textContent = label((at + 1).toLocaleString("en-US"), count.toLocaleString("en-US"));
    previous.disabled = suspendedBy.size > 0 || stepTarget(-1) < 0;
    next.disabled = suspendedBy.size > 0 || stepTarget(1) < 0;
  }

  let pendingPage = false, paged = false; // the next feature shown comes from the pager (the outline flashes)
  let followNext = false; // the next feature shown comes from paging the selection: pan to it when it is out of view
  let selected = null; // the graphic shown in the panel, if any
  let selectedKey = null; // its store item's key
  const selectionListeners = new Set();
  const notifySelection = () => perf.time("panel:selection-listeners", () => {
    const feature = selectedFeature();
    selectionListeners.forEach((cb) => cb(feature));
  });
  // the performance measurer (section 67; nothing while it is off): a page's time from the click on next or previous (or
  // a row, or a map click) to its content drawn
  let pageSpan = null;
  // The selection is always an outline (selectionOutline.js), never the SDK's fill highlight; Print still says when it
  // hides the selection, and reads it back to restore it.
  let highlightOff = false;
  let loaderTimer;

  // Exactly one of: empty state, loading, error, or the pop-up content.
  // The content only shows once the component reports "ready", so a previous
  // parcel's content (or a half-evaluated one) is never visible.
  function updateView() {
    clearTimeout(loaderTimer);
    const state = selected ? featureEl.state : "none";
    emptyEl.hidden = state !== "none";
    errorEl.hidden = state !== "error";
    bodyEl.hidden = state !== "ready";
    loadingEl.hidden = true;
    if (state === "loading" || state === "disabled") {
      loaderTimer = setTimeout(() => (loadingEl.hidden = false), LOADER_DELAY_MS);
    }
  }

  function setHeader(graphic) {
    const layer = graphic?.layer ?? graphic?.sourceLayer;
    if (graphic && layer !== parcel) {
      card.heading = layer?.title ?? "Selected feature";
      card.description = "";
      return;
    }
    const values = graphic
      ? PARCEL_PANEL.TITLE_FIELDS.map((f) => graphic.attributes?.[f]).filter((v) => v != null && String(v).trim() !== "")
      : [];
    if (graphic && values.length === 0) {
      console.warn(`PARCEL_PANEL.TITLE_FIELDS: none of ${PARCEL_PANEL.TITLE_FIELDS.join(", ")} has a value on this parcel's pop-up attributes.`);
    }
    card.heading = values.length ? String(values[0]) : DEFAULT_HEADING;
    card.description = graphic ? [layer?.title ?? DEFAULT_HEADING, ...values.slice(1)].join(" · ") : "";
  }

  // Nothing in the panel (the selection is empty, or the panel was closed and the selection kept): the empty state, and
  // the panel collapses. Clicking empty map, Esc and the panel's close button all end here.
  function showNothing() {
    ++latestClick;
    inflight?.abort();
    hits = null;
    source = null;
    selected = null;
    selectedKey = null;
    listGraphics.clear();
    listResolved.clear();
    updatePager();
    clearFeatureCache();
    setHeader(null);
    updateView();
    notifySelection();
    shellPanel.collapsed = true;
    card.closed = false; // the panel's own close button hides its content; undo that so it can reopen
  }
  // The whole selection cleared (a click on empty map, Esc).
  function clearSelection() {
    if (store.count) store.clear({ origin: "click" });
    else showNothing();
  }
  // Closing the panel without clearing: no item is active any more; the selection and its drawing stay. Kept for code
  // paths; the user's ✕ clears (closeByUser).
  function close() {
    if (store.state.active !== null) store.setActive(null);
    else showNothing();
  }

  // While a measurement is in progress, or the georeferencing workspace is open, map clicks must not select parcels.
  // Each caller suspends under its own owner name ("measure", "georef"), so one finishing can't re-enable clicks
  // while another still needs them off. Selection resumes when no owner is left.
  const suspendedBy = new Set();
  const suspendListeners = new Set();
  const setSuspended = (on, owner = "measure") => {
    const was = suspendedBy.size > 0;
    if (on) {
      suspendedBy.add(owner);
      ++latestClick;
      inflight?.abort();
    }
    else suspendedBy.delete(owner);
    updatePager();
    if (was !== suspendedBy.size > 0) suspendListeners.forEach((cb) => cb(suspendedBy.size > 0));
  };

  // Show a feature in the panel (selectionOutline.js outlines it). `request` is the change that asked for it: a newer
  // one wins, so a slower earlier one never overwrites it.
  async function showFeature(hit, request, from, key) {
    if (request !== latestClick) return;
    selected = hit;
    selectedKey = key;
    source = from;
    paged = pendingPage;
    pendingPage = false;
    card.closed = false;
    setHeader(hit);
    featureEl.hidden = true;
    featureEl.removeAttribute("id");
    const wasCached = renderedFeatures.has(hit);
    featureEl = cacheFeature(hit);
    featureEl.id = "parcel-feature";
    if (wasCached && featureEl.state === "ready" && pageSpan) { pageSpan({ content: "cached" }); pageSpan = null; }
    featureEl.hidden = false;
    updateView();
    notifySelection();
    shellPanel.collapsed = false;
    updatePager();
  }

  // One selected feature, by object id, with all its fields and its geometry in the view's spatial reference (once);
  // a click hit or a search result is used as it is (selection.hint).
  function graphicOf(item) {
    const k = itemKey(item);
    const known = listResolved.get(k) ?? selection.hintOf(item);
    if (known) return Promise.resolve(known);
    if (!listGraphics.has(k)) {
      const layer = selection.layerOf(item.layerKey);
      if (!layer?.queryFeatures || String(item.oid).startsWith("uid:")) return Promise.resolve(null);
      listGraphics.set(k, layer.queryFeatures({ objectIds: [item.oid], outFields: ["*"], returnGeometry: true, outSpatialReference: mapEl.spatialReference })
        .then(({ features }) => {
          const hit = features[0] ?? null;
          if (hit && !hit.layer && !hit.sourceLayer) hit.layer = layer;
          if (hit) listResolved.set(k, hit);
          return hit;
        })
        .catch((err) => { listGraphics.delete(k); throw err; }));
    }
    return listGraphics.get(k);
  }
  const knownGraphic = (item) => (item ? listResolved.get(itemKey(item)) ?? selection.hintOf(item) : null);
  // Keep the renderers of the shown feature and its two neighbours in the selection (or every hit at the click point);
  // release the others, so a selection of thousands keeps three at most. Neighbours preload in hidden renderers.
  function nearGraphics() {
    if (hits) return new Set(hits.graphics);
    const st = store.state, out = new Set(selected ? [selected] : []);
    for (const j of [stepTarget(-1), stepTarget(1)]) { const g = j < 0 ? null : knownGraphic(st.items[j]); if (g) out.add(g); }
    return out;
  }
  function prune() {
    const keep = nearGraphics();
    for (const [g, renderer] of renderedFeatures) {
      if (!keep.has(g)) { releaseFeature(renderer); renderedFeatures.delete(g); }
    }
    if (listGraphics.size > 64) { // drop what was read for features no longer selected
      const sel = new Set(store.state.items.map(itemKey));
      for (const k of [...listGraphics.keys()]) if (!sel.has(k)) { listGraphics.delete(k); listResolved.delete(k); }
    }
  }
  function preload() {
    if (hits) return;
    const st = store.state;
    for (const j of [stepTarget(-1), stepTarget(1)]) {
      if (j < 0) continue;
      const item = st.items[j];
      perf.tag("panel-preload", () => graphicOf(item)).then((g) => {
        const now = store.state;
        if (g && now.active !== null && Math.abs(now.items.findIndex((it) => itemKey(it) === itemKey(item)) - now.active) <= 2 && nearGraphics().has(g)) cacheFeature(g);
      }).catch(() => {});
    }
  }

  // The panel follows the store: its active item is shown (read by object id unless a click or search already has it).
  let showing = Promise.resolve(null);
  function render() {
    const st = store.state;
    const item = activeItem(st);
    if (hits && !(item && st.items.length === 1 && itemKey(item) === hits.keys[hits.index])) hits = null;
    if (!item) { showNothing(); return (showing = Promise.resolve(null)); }
    const key = itemKey(item);
    if (key === selectedKey) { source = st.origin; updatePager(); prune(); preload(); return showing; }
    const request = ++latestClick;
    inflight?.abort();
    updatePager();
    pageSpan = perf.span("page:to-drawn");
    return (showing = (async () => {
      let g = hits ? hits.graphics[hits.index] : knownGraphic(item);
      perf.count(g ? "page:feature:known" : listGraphics.has(key) ? "page:feature:reading" : "page:feature:read");
      if (!g) {
        try { g = await perf.tag("panel-paging", () => perf.time("page:feature-read", () => graphicOf(item))); } catch (err) {
          if (request === latestClick) console.warn("Couldn't read the feature for the panel:", err);
          return null;
        }
        if (request !== latestClick) return null;
        if (!g) { store.remove([item], { origin: st.origin }); return null; } // gone from its layer
      }
      if (request !== latestClick) return null;
      await showFeature(g, request, st.origin, key);
      if (followNext) { followNext = false; follow(g); }
      prune();
      preload();
      return g;
    })());
  }
  store.subscribe(() => { render(); });

  // Follow (SELECTION.FOLLOW_ON_PAGE): a feature paged to that is fully outside the view is brought to the middle at the
  // same scale (no zoom change); never while a box is being drawn.
  function follow(graphic) {
    const view = mapEl.view, g = graphic?.geometry;
    if (!SELECTION.FOLLOW_ON_PAGE || !g || !view?.extent || selection.dragging) return;
    const ext = g.type === "point" ? null : g.extent;
    const outside = ext ? !view.extent.intersects(ext) : !view.extent.contains(g);
    if (!outside) return;
    view.goTo({ target: ext ? ext.center : g, scale: view.scale }).catch((err) => { if (err?.name !== "AbortError") console.warn("Couldn't pan to the feature:", err); });
  }

  function stepFeature(delta) {
    if (suspendedBy.size) return;
    const j = stepTarget(delta);
    if (j < 0) return;
    pendingPage = true;
    if (hits) { // paging the hits replaces the selection with the paged hit
      hits.index = j;
      store.replace([hits.items[j]], 0, { origin: "click" });
      return;
    }
    followNext = true;
    store.setActive(j);
  }
  previous.addEventListener("click", () => stepFeature(-1));
  next.addEventListener("click", () => stepFeature(1));

  // No fill to switch: the flag is only recorded, so Print's hide-and-restore keeps working (it hides the outline layer).
  async function setHighlightOff(off) {
    highlightOff = !!off;
  }

  // The features at a map point in map / layer-list order (popupSelection.js), "Selecting only" respected. Null when a
  // newer click or selection superseded this one.
  async function fetchHits(screenPoint, pointerType) {
    selectable.sync();
    const click = ++latestClick;
    inflight?.abort();
    const controller = (inflight = new AbortController());
    try {
      const generator = await mapEl.fetchPopupFeatures(screenPoint, { pointerType, signal: controller.signal });
      const features = await Array.fromAsync(generator);
      if (click !== latestClick) return null;
      let ordered = orderPopupFeatures(features, mapEl.map.layers);
      if (selectable.only) ordered = ordered.filter((g) => featureLayer(g) === selectable.only);
      ordered.forEach((g) => selection.hint(selection.itemOf(g), g));
      return ordered;
    } catch (err) {
      if (click !== latestClick || err?.name === "AbortError") return null;
      console.warn("Couldn't fetch popup features:", err);
      return [];
    }
  }
  // (map clicks and their modifiers: mapSelect.js)
  // A plain click's hits: the selection becomes the top hit, and the pager pages the hits. No hits: the selection clears.
  function showHits(features) {
    if (!features.length) { clearSelection(); return; }
    const items = features.map((g) => selection.itemOf(g));
    clearFeatureCache();
    selected = null;
    selectedKey = null;
    hits = { graphics: features, items, keys: items.map(itemKey), index: 0 };
    const change = store.replace([items[0]], 0, { origin: "click" });
    if (!change.added.length && !change.removed.length && !change.activeChanged) render();
    // Give the top feature a head start; don't wait for underlying details before showing it.
    setTimeout(() => { if (hits?.graphics === features) features.slice(1).forEach(cacheFeature); }, 0);
  }

  // Select a parcel the way a click on it would (search and ?parcel=). Resolves to the parcel's geometry in the
  // view's spatial reference, or null if it no longer exists or a newer selection superseded this one.
  // selectFeature(layer, oid, { origin }): any layer's feature the same way (a notes badge's feature, section 62).
  async function selectByObjectId(objectId, layer = parcel, { origin = "search" } = {}) {
    const request = ++latestClick;
    inflight?.abort();
    if (!layer?.queryFeatures) return null;
    const { features } = await layer.queryFeatures({
      objectIds: [objectId],
      outFields: ["*"], // the pop-up's Arcade expressions read whatever fields they need
      returnGeometry: true,
      outSpatialReference: mapEl.spatialReference,
    });
    if (request !== latestClick || features.length === 0) return null;
    const hit = features[0];
    if (!hit.layer && !hit.sourceLayer) hit.layer = layer;
    const item = selection.itemOf(hit);
    selection.hint(item, hit);
    clearFeatureCache();
    selected = null;
    selectedKey = null;
    hits = null;
    const change = store.replace([item], 0, { origin });
    if (!change.added.length && !change.removed.length && !change.activeChanged) render();
    const shown = await showing;
    return shown && selectedKey === itemKey(item) ? hit.geometry ?? null : null;
  }

  // The panel's ✕ (section 69): the user's clear, exactly as the app's Esc and a click on empty map (clearSelection: the
  // whole selection, the drawing, ?parcel=, the table's selections, the chip). While a tool suspends the panel (Measure,
  // the workspaces, the Print editor) it closes as before, the selection kept, as the app's Esc does nothing then.
  function closeByUser() {
    if (suspendedBy.size) close();
    else clearSelection();
  }
  card.addEventListener("calcitePanelClose", closeByUser);

  // Pop-up images (in arcgis-feature's shadow DOM, from the web map's own PopupTemplate media/attachments) open in a
  // full-screen lightbox. composedPath() finds the <img> itself; event.target would be retargeted to arcgis-feature.
  // preventDefault stops a click on an <img> inside a pop-up Link element from navigating.
  bodyEl.addEventListener("click", (event) => {
    const target = event.composedPath().find((node) => node?.tagName === "IMG");
    if (!target?.src) return;
    event.preventDefault();
    openLightbox(target.src, target.alt);
  });

  // Pop-up <img>s get a zoom-in cursor so they read as clickable. The pop-up content lives in (possibly nested)
  // shadow roots the SDK attaches lazily, so a single tagging pass isn't enough: watch every shadow root we find,
  // including ones that show up later, and re-tag whenever it changes.
  // Shadow roots attached after the first pass can be missed, so also tag an image the moment the pointer enters it.
  bodyEl.addEventListener("mouseover", (event) => {
    const img = event.composedPath().find((node) => node?.tagName === "IMG");
    if (img) img.style.cursor = "zoom-in";
  });
  const watchedRoots = new WeakSet();
  function tagImages(root) {
    for (const el of root.querySelectorAll("img")) el.style.cursor = "zoom-in";
    for (const el of root.querySelectorAll("*")) {
      if (el.shadowRoot) watchShadow(el.shadowRoot);
    }
  }
  function watchShadow(root) {
    if (watchedRoots.has(root)) return;
    watchedRoots.add(root);
    tagImages(root);
    new MutationObserver(() => tagImages(root)).observe(root, { childList: true, subtree: true });
  }
  (function waitForShadowRoot() {
    if (featureEl.shadowRoot) watchShadow(featureEl.shadowRoot);
    else setTimeout(waitForShadowRoot, 50);
  })();

  const { watch } = await $arcgis.import("@arcgis/core/core/reactiveUtils.js");
  // Hits at the click point whose layer was hidden, lost its pop-up or left the map drop out of the pager. When the shown
  // hit went, the next one is shown (the selection replaced with it); with none left, the hit leaves the selection.
  function syncFeatures() {
    selectable.sync();
    if (!hits) return;
    const features = orderPopupFeatures(hits.graphics, mapEl.map.layers);
    if (features.length === hits.graphics.length && features.every((g, i) => g === hits.graphics[i])) return;
    const shownItem = hits.items[hits.index];
    if (!features.length) { hits = null; store.remove([shownItem], { origin: "click" }); return; }
    const index = features.indexOf(hits.graphics[hits.index]);
    const items = features.map((g) => hits.items[hits.graphics.indexOf(g)]);
    hits = { graphics: features, items, keys: items.map(itemKey), index: index < 0 ? 0 : index };
    for (const [g, renderer] of renderedFeatures) {
      if (features.includes(g)) continue;
      releaseFeature(renderer);
      renderedFeatures.delete(g);
    }
    if (index < 0) store.replace([items[0]], 0, { origin: "click" });
    else updatePager();
  }
  watch(() => popupOrigins(mapEl.map.layers).flatMap((layer) => {
    const values = [layer.popupEnabled, layer.popupTemplate];
    for (let parent = layer; parent; parent = parent.parent) values.push(parent.visible);
    return values;
  }), syncFeatures);
  mapEl.map.allLayers.on("change", () => perf.time("layers-change:panel", syncFeatures));
  updateView();

  // Object id of the selected parcel, or null when nothing (or another layer's feature) is selected.
  function selectedObjectId() {
    if (!selected || (selected.layer ?? selected.sourceLayer) !== parcel) return null;
    return selected.getObjectId?.() ?? selected.attributes?.[parcel.objectIdField] ?? null;
  }

  // The feature shown in the panel (the selection's active item), whatever its layer: { graphic, layer, oid, isParcel,
  // source (the store's origin), paged (shown by the pager), item ({ layerKey, oid }) }, or null. isParcel is the same check as
  // the parcel-only buttons use (the feature's layer is the parcel layer). searchSubject.js turns it into the Plans subject.
  function selectedFeature() {
    if (!selected) return null;
    const layer = featureLayer(selected);
    const oid = selected.getObjectId?.() ?? (layer?.objectIdField ? selected.attributes?.[layer.objectIdField] : null) ?? null;
    return { graphic: selected, layer, oid, isParcel: !!parcel && layer === parcel, source, paged, item: selection.itemOf(selected) };
  }

  // An attribute of the selected parcel as the pop-up fetched it, or null (also when another layer's feature is selected).
  function selectedValue(field) {
    if (!selected || (selected.layer ?? selected.sourceLayer) !== parcel) return null;
    return selected.attributes?.[field] ?? null;
  }

  return {
    clearSelection, close, selectedObjectId, selectedValue, selectedFeature, selectByObjectId, setSuspended, suspendedBy, setHighlightOff,
    fetchHits, showHits, selection,
    selectFeature: (layer, oid, opts) => selectByObjectId(oid, layer, opts),
    // the hits at the last click point being paged ("1 of 3 here"), or null
    get hits() { return hits && { count: hits.graphics.length, index: hits.index }; },
    get highlightOff() { return highlightOff; },
    // whether any owner holds map clicks off (read-only), and a callback when that changes (What's here? stands down)
    get suspended() { return suspendedBy.size > 0; },
    onSuspendedChange: (cb) => suspendListeners.add(cb),
    selectable, onSelectableChange: (cb) => selectableListeners.add(cb),
    onSelectionChange: (cb) => selectionListeners.add(cb),
  };
}

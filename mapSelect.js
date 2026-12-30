import { SELECTION } from "./config.js";
import { boxLayerOrder, gestureFor, pickToggleHit, readingOrder } from "./selectionStore.js";
import { eligibleLayers, featureLayer } from "./popupSelection.js";
import { andWhere } from "./tableGridLogic.js";
import { highlightColor } from "./highlightColor.js";
import { casingColor } from "./selectionMode.js";
import { h } from "./dom.js";
import { toast } from "./toast.js";
import { setStatus } from "./ui.js";
import { CURSOR_PRIORITY, mapCursor } from "./mapCursor.js";

// Map gestures on the app's one selection (section 61), the ArcGIS Pro way:
//   click             a new selection: the top hit (the panel pages the hits at that point, "1 of 3 here")
//   click empty map   clears the selection
//   Ctrl+click        toggles the top hit (the sticky rule: a hit on a layer already selected wins); Cmd on macOS
//   Shift+click       adds the top hit (never removes)
//   Shift+drag        adds every feature in the box
//   Ctrl+Shift+drag   removes the selected features in the box
//   Esc               clears the selection (the app's Esc: only when nothing else took the key)
// The SDK's zoom box (Shift+drag zooms in, Ctrl+Shift+drag zooms out: views/2d/navigation/ZoomBox.js, drag handlers on
// ["Shift"] and ["Shift", "Control"] at the INTERNAL priority) never runs: handlers on the same drags at the default
// priority run first and stop propagation. Plain drag (pan), right-drag (rotate), the wheel and the zoom buttons are
// untouched. While the panel is suspended (Measure, the workspace, the mosaic, Print) no gesture changes the selection,
// and Shift+drag does nothing at all (no zoom box, no pan).
export function setupMapSelect({ mapEl, panel, selection }) {
  const view = mapEl.view, store = selection.store;
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
  const capped = () => toast(SELECTION.TEXT.CAPPED(SELECTION.MAX_SELECT), "", { kind: "warning" });

  // Ctrl+click and Shift+click: the hit chosen by the sticky rule, as a store item (null with no hit)
  async function pickAt(screenPoint, pointerType) {
    const hits = await panel.fetchHits(screenPoint, pointerType);
    if (!hits?.length) return null;
    const selectedLayers = new Set(store.countByLayer().keys());
    const i = pickToggleHit(hits.map((g) => ({ layerKey: selection.keyOf(featureLayer(g)) })), selectedLayers);
    return i < 0 ? null : selection.itemOf(hits[i]);
  }
  async function act(gesture, screenPoint, pointerType) {
    if (gesture === "replace") {
      const hits = await panel.fetchHits(screenPoint, pointerType);
      if (hits) panel.showHits(hits);
      return;
    }
    if (gesture !== "toggle" && gesture !== "add") return;
    const item = await pickAt(screenPoint, pointerType);
    if (!item || panel.suspended) return; // Ctrl+click or Shift+click on empty map does nothing
    const change = gesture === "toggle" ? store.toggle(item, { origin: "toggle" }) : store.add([item], { active: item, origin: "toggle" });
    if (change.capped) capped();
  }

  // A plain click on something that takes the click itself (a notes badge, section 62: setClickHandler) goes there first;
  // Ctrl, Shift and boxes ignore it and select the features underneath as usual.
  // clickFirst (the activity search, section 103) is asked before it; escFirst before the app's Esc clears the selection.
  let clickHandler = null, clickFirst = null, escFirst = null;
  mapEl.addEventListener("arcgisViewClick", async (event) => {
    const d = event.detail, n = d.native ?? {};
    const gesture = gestureFor({ button: d.button, ctrlKey: !!n.ctrlKey, metaKey: !!n.metaKey, shiftKey: !!n.shiftKey, isMac, suspended: panel.suspended });
    if (gesture === "replace") for (const take of [clickFirst, clickHandler]) {
      try { if (take && await take(d.screenPoint)) return; } catch (err) { console.warn("Couldn't handle the click:", err?.message ?? String(err)); }
    }
    act(gesture, d.screenPoint, d.pointerType).catch((err) => console.warn("Couldn't change the selection:", err));
  });

  // ---- Shift+drag: never the zoom box; the box selection. A press that moved less than BOX.MIN_DRAG_PX is a
  // Shift+click. While dragging, a dashed rectangle in the highlight color (a div in #map-host: smooth, no map redraw).
  // On release the query shape is the polygon of the four screen corners in map coordinates (view.toMap), so a rotated
  // map selects what the box shows; never an extent. Esc during the drag cancels the box (a capture listener only while
  // dragging), keeping the selection.
  const host = document.getElementById("map-host") ?? mapEl.parentElement;
  const boxEl = h("div", { class: "select-box", hidden: true, ariaHidden: "true" });
  host.append(boxEl);
  let box = null; // the drag in progress: { origin, removing, moved }
  let boxRun = null; // the box query running: an AbortController
  const clampX = (x) => Math.max(0, Math.min(view.width, x)), clampY = (y) => Math.max(0, Math.min(view.height, y));
  function rectOf(a, b) {
    const x0 = clampX(Math.min(a.x, b.x)), x1 = clampX(Math.max(a.x, b.x)), y0 = clampY(Math.min(a.y, b.y)), y1 = clampY(Math.max(a.y, b.y));
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }
  function showBox(rect) {
    const m = mapEl.getBoundingClientRect(), hr = host.getBoundingClientRect();
    const color = highlightColor.get();
    const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)).join(", ");
    const [cr, cg, cb, ca] = casingColor(color, 0.7); // the selection's casing rule: dark under a light color, light under a dark one
    Object.assign(boxEl.style, {
      left: `${m.left - hr.left + rect.x}px`, top: `${m.top - hr.top + rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px`,
      borderColor: color, backgroundColor: `rgba(${rgb}, ${SELECTION.BOX.FILL_ALPHA})`, outlineColor: `rgba(${cr}, ${cg}, ${cb}, ${ca})`,
    });
    boxEl.hidden = false;
  }
  const hideBox = () => { boxEl.hidden = true; };
  function onBoxEscape(e) {
    if (e.key !== "Escape" || !box) return;
    e.stopPropagation();
    e.preventDefault();
    box = null;
    selection.dragging = false;
    mapCursor(view).release("box");
    hideBox();
    window.removeEventListener("keydown", onBoxEscape, true);
  }

  const dragHandler = (removing) => (event) => {
    event.stopPropagation(); // the zoom box (and the pan) never see it
    if (event.button !== 0 && event.button !== undefined) return;
    if (event.action === "start") {
      box = panel.suspended ? null : { origin: { x: event.origin.x, y: event.origin.y }, removing, moved: false };
      selection.dragging = !!box;
      if (box) mapCursor(view).request("box", "crosshair", CURSOR_PRIORITY.BOX);
      if (box) window.addEventListener("keydown", onBoxEscape, true);
      return;
    }
    if (!box) return;
    const dragPx = Math.hypot(event.x - box.origin.x, event.y - box.origin.y);
    if (event.action === "update") {
      if (dragPx >= SELECTION.BOX.MIN_DRAG_PX) { box.moved = true; showBox(rectOf(box.origin, event)); }
      return;
    }
    // end
    window.removeEventListener("keydown", onBoxEscape, true);
    hideBox();
    selection.dragging = false;
    mapCursor(view).release("box");
    const n = event.native ?? {};
    const gesture = gestureFor({ button: 0, ctrlKey: removing && !isMac || !!n.ctrlKey, metaKey: removing && isMac || !!n.metaKey, shiftKey: true, dragPx, isMac, suspended: panel.suspended });
    const origin = box.origin;
    box = null;
    if (gesture === "boxAdd" || gesture === "boxRemove") runBox(rectOf(origin, event), gesture === "boxRemove" ? "remove" : "add", { origin }).catch(() => {});
    else if (gesture === "add" || gesture === "toggle") act(gesture, { x: origin.x, y: origin.y }, event.pointerType).catch(() => {});
  };
  view.on("drag", ["Shift"], dragHandler(false));
  view.on("drag", ["Shift", "Control"], dragHandler(true));
  view.on("drag", ["Shift", "Meta"], dragHandler(true)); // macOS: Cmd+Shift+drag removes

  // The layers a box reads (SELECTION.BOX.LAYERS): "eligible", every layer a click can return ("Selecting only": that
  // one); "sticky", the layers already selected, else the top hit's layer at the drag start, else every eligible layer.
  async function boxLayers(origin) {
    const eligible = eligibleLayers(mapEl.map.layers, { only: panel.selectable.only, scale: view.scale });
    if (SELECTION.BOX.LAYERS !== "sticky") return eligible;
    const selected = new Set(store.countByLayer().keys());
    const sticky = eligible.filter((l) => selected.has(selection.keyOf(l)));
    if (sticky.length) return sticky;
    const hits = origin ? await panel.fetchHits(origin, "mouse") : null;
    const top = hits?.[0] ? featureLayer(hits[0]) : null;
    return top && eligible.includes(top) ? [top] : eligible;
  }
  // The polygon of a screen rectangle's four corners in the view's spatial reference (clockwise in map coordinates, the
  // SDK's outer ring order).
  async function polygonOf(rect) {
    const [Polygon] = await $arcgis.import(["@arcgis/core/geometry/Polygon.js"]);
    const corners = [[rect.x, rect.y], [rect.x + rect.width, rect.y], [rect.x + rect.width, rect.y + rect.height], [rect.x, rect.y + rect.height]]
      .map(([x, y]) => view.toMap({ x, y }));
    let ring = corners.map((p) => [p.x, p.y]);
    let area = 0;
    for (let i = 0; i < ring.length; i++) { const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length]; area += (x2 - x1) * (y2 + y1); }
    if (area < 0) ring = ring.reverse(); // the shoelace sum is positive for a clockwise ring
    ring.push(ring[0]);
    return new Polygon({ rings: [ring], spatialReference: view.spatialReference });
  }
  // Add (or remove) every feature of the box's layers that intersects it. Layers run in parallel; one failing shows one
  // notice and the others still count. A new box aborts the one running. Each layer's hits are added in screen reading
  // order of their centers. Resolves to { added, removed, perLayer: { title: n }, capped, failed }.
  async function runBox(rect, mode = "add", { origin = null } = {}) {
    boxRun?.abort();
    const ctl = (boxRun = new AbortController());
    const signal = ctl.signal;
    const result = { added: 0, removed: 0, perLayer: {}, capped: false, failed: [] };
    if (panel.suspended || rect.width < 1 || rect.height < 1) return result;
    const shape = await polygonOf(rect);
    let layers = await boxLayers(origin);
    if (mode === "remove") { const selected = new Set(store.countByLayer().keys()); layers = layers.filter((l) => selected.has(selection.keyOf(l))); }
    const found = await Promise.all(layers.map(async (layer) => {
      try {
        const oids = await layer.queryObjectIds({ geometry: shape, spatialRelationship: SELECTION.BOX.RELATIONSHIP, where: andWhere(layer.definitionExpression) }, { signal });
        return { layer, oids: oids ?? [] };
      } catch (err) {
        if (err?.name === "AbortError") throw err;
        console.warn(`Selection: the box couldn't read "${layer.title}":`, err);
        result.failed.push(layer.title);
        return { layer, oids: [] };
      }
    })).catch((err) => { if (err?.name !== "AbortError") throw err; return null; });
    if (!found || signal.aborted) return result;
    if (result.failed.length) setStatus("warning", SELECTION.TEXT.BOX_FAILED, SELECTION.TEXT.BOX_FAILED_MSG(result.failed.join(", ")));
    if (mode === "remove") {
      const items = found.flatMap(({ layer, oids }) => { const k = selection.keyOf(layer); return oids.map((oid) => ({ layerKey: k, oid })).filter((it) => store.has(it)); });
      for (const { layer, oids } of found) { const k = selection.keyOf(layer); const n = oids.filter((oid) => store.has({ layerKey: k, oid })).length; if (n) result.perLayer[layer.title] = n; }
      result.removed = store.remove(items, { origin: "box" }).removed.length;
      return result;
    }
    // reading order per layer (screen space), from the geometries the drawing needs anyway; then the layers by their
    // number of hits (boxLayerOrder): the biggest layer goes first and its first feature becomes the active one
    const perLayer = [];
    for (const { layer, oids } of found) {
      if (!oids.length) continue;
      const k = selection.keyOf(layer);
      let geometries = new Map();
      try { geometries = (await selection.draw?.ensure(k, oids, { signal })) ?? new Map(); } catch (err) { if (err?.name === "AbortError") return result; }
      if (signal.aborted) return result;
      const points = oids.map((oid) => {
        const g = geometries.get(oid);
        const c = g ? (g.type === "point" ? g : g.extent?.center) : null;
        const sp = c ? view.toScreen(c) : null;
        return { x: sp?.x ?? null, y: sp?.y ?? null, oid };
      });
      perLayer.push({ layerKey: k, oids: readingOrder(points).map((i) => oids[i]) });
      result.perLayer[layer.title] = oids.length;
    }
    const { order, active } = boxLayerOrder(perLayer, found.map(({ layer }) => selection.keyOf(layer)));
    const byKey = new Map(perLayer.map((l) => [l.layerKey, l.oids]));
    const items = order.flatMap((k) => byKey.get(k).map((oid) => ({ layerKey: k, oid })));
    result.order = order.map((k) => selection.layerOf(k)?.title ?? k);
    const change = store.add(items, { origin: "box", active });
    result.added = change.added.length;
    result.capped = change.capped;
    if (change.capped) capped();
    return result;
  }

  // ---- the app's Esc: clears the selection, unless something else took the key (the components with their own Esc
  // stop it in the capture phase: Measure, the table pane, dialogs, the lightbox, What's here?) or it was typed in a field
  // or a menu.
  const OWN_ESC = /^(INPUT|TEXTAREA|SELECT|CALCITE-(INPUT|INPUT-TEXT|INPUT-NUMBER|TEXT-AREA|COMBOBOX|DROPDOWN|POPOVER|DIALOG|MODAL|SHEET|SELECT|AUTOCOMPLETE))$/;
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || panel.suspended) return;
    if (e.composedPath().some((node) => OWN_ESC.test(node?.tagName ?? "") || node?.isContentEditable || node?.id === "table-pane")) return;
    if (escFirst?.()) { e.preventDefault(); return; }
    if (!store.count && store.state.active === null) return;
    panel.clearSelection();
  });

  // ---- the console's viewer.selection
  const findLayer = (layerOrTitle) => (typeof layerOrTitle === "string" ? mapEl.map.allLayers.find((l) => l.title === layerOrTitle) ?? null : layerOrTitle ?? null);
  const consoleApi = {
    // { count, byLayer: { title: n }, active: { title, oid } | null, origin }
    get state() {
      const byLayer = {};
      for (const [k, n] of store.countByLayer()) byLayer[selection.layerOf(k)?.title ?? k] = n;
      const a = store.activeItem();
      return { count: store.count, byLayer, active: a && { title: selection.layerOf(a.layerKey)?.title ?? a.layerKey, oid: a.oid }, origin: store.state.origin };
    },
    // mode: "replace" | "add" | "remove" | "toggle"
    select(layerOrTitle, oids, mode = "replace") {
      const layer = findLayer(layerOrTitle);
      const k = selection.keyOf(layer);
      if (!k) { console.warn("viewer.selection.select: no such layer", layerOrTitle); return consoleApi.state; }
      const items = oids.map((oid) => ({ layerKey: k, oid }));
      if (mode === "add") store.add(items, { origin: "toggle" });
      else if (mode === "remove") store.remove(items, { origin: "toggle" });
      else if (mode === "toggle") items.forEach((it) => store.toggle(it, { origin: "toggle" }));
      else store.replace(items, 0, { origin: "click" });
      return consoleApi.state;
    },
    clear() { panel.clearSelection(); return consoleApi.state; },
    // a box in view pixels { x, y, width, height }; mode "add" | "remove"
    box: (rect, mode = "add") => runBox(rect, mode),
    get drawing() { return selection.draw?.stats ?? null; },
    // the active feature's look for this session: "A" | "B" | "C" | "D" (SELECTION.ACTIVE.CANDIDATE)
    get candidate() { return selection.look.candidate; },
    set candidate(c) { selection.look.candidate = c; },
    store,
  };
  return { runBox, get dragging() { return !!box; }, boxEl, console: consoleApi, setClickHandler: (fn) => { clickHandler = fn; }, setFirst: ({ click, esc }) => { clickFirst = click; escFirst = esc; } };
}

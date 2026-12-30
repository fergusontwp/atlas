import { ACTIVITY_SEARCH, MAP_HOVER, NOTES } from "./config.js";
import { mapHover } from "./mapHover.js";
import { badgeBox, inBox } from "./mapHoverLogic.js";
import { markSymbol } from "./notesMapSymbols.js";
import { highlightColor } from "./highlightColor.js";
import { casingColor } from "./selectionMode.js";
import { inScale, visibleInMap } from "./popupSelection.js";
import { sidebarSettled } from "./sidebar.js";

// The activity search's results on the map (section 103): which markers belong to a result (the badges of its entries, a
// request's own point), the marks around them (the selected result's in the highlight color, the pointed-at one's thin
// and dark), what is under the pointer, and moving the map to them. The marks are a list-hidden graphics layer of their
// own, never selected or printed in the legend; which badges and requests show is not decided here (logFilters.js,
// layerFilter.js).
//
// opts: { mapEl, notesMap (or null), requests (requests.js, or null), onHover (key | null): the marker under the pointer,
// onDouble (screenPoint): a double-click on a marker, which then doesn't zoom the map; onDrawn (): the markers changed }.
// A place: { key, entries: Set of object ids, request: { oid, point } | null }; its key is "<source>|<id>".
export async function createSearchMap({ mapEl, notesMap = null, requests = null, onHover = () => {}, onDouble = () => {}, onDrawn = () => {} }) {
  const M = ACTIVITY_SEARCH.MARK, view = mapEl.view, map = mapEl.map;
  const [GraphicsLayer, Graphic, Point, Extent, SpatialReference, reactiveUtils] = await $arcgis.import(["@arcgis/core/layers/GraphicsLayer.js", "@arcgis/core/Graphic.js",
    "@arcgis/core/geometry/Point.js", "@arcgis/core/geometry/Extent.js", "@arcgis/core/geometry/SpatialReference.js", "@arcgis/core/core/reactiveUtils.js"]);
  const sr = () => new SpatialReference({ wkid: view.spatialReference.wkid }); // by wkid only (section 46)
  const pointAt = ([x, y]) => new Point({ x, y, spatialReference: sr() });
  let layer = null, on = false, places = new Map(), picked = null, hover = null;

  const keyOf = (r) => `${r.sourceLayer}|${r.sourceId}`;
  const requestShows = () => !!requests && visibleInMap(requests.layer) && inScale(requests.layer, view.scale);
  // a place's markers now: [{ point, box (its size and offset, in points), shows (its layer is on) }]
  function markersOf(key) {
    const p = places.get(key);
    if (!p) return [];
    const badges = (notesMap?.records ?? []).filter((r) => p.entries.size && keyOf(r) === key && r.objectIds.some((id) => p.entries.has(id)))
      .map((r) => ({ point: r.point, box: notesMap.boxOf(r), shows: notesMap.shows(r) }));
    return p.request?.point ? [...badges, { point: p.request.point, box: { w: M.REQUEST_PT, h: M.REQUEST_PT }, shows: requestShows() }] : badges;
  }
  function draw() {
    if (!on) { layer?.removeAll(); return; }
    if (!layer) {
      layer = new GraphicsLayer({ id: ACTIVITY_SEARCH.MARKS_ID, title: ACTIVITY_SEARCH.TEXT.LABEL, listMode: "hide", popupEnabled: false });
      const above = map.layers.findIndex((l) => l.id === "selection-set"); // over the badges, under the selection (notesMap.js place)
      map.add(layer, above < 0 ? undefined : above);
    }
    const [r, g, b] = casingColor(highlightColor.get(), 1);
    const looks = [[hover === picked ? null : hover, { color: M.HOVER, casing: M.HOVER_CASING, width: M.HOVER_PT, gap: M.GAP_PT }],
      [picked, { color: highlightColor.get(), casing: [r, g, b], width: M.PICKED_PT, gap: M.GAP_PT }]];
    layer.removeAll();
    layer.addMany(looks.flatMap(([key, look]) => (key ? markersOf(key) : []).filter((m) => m.shows).map((m) => new Graphic({ geometry: pointAt(m.point), symbol: markSymbol(m.box, look) }))));
  }
  const points = () => [...places.keys()].flatMap((key) => markersOf(key).map((m) => m.point));
  const inView = (list) => { const e = view.extent?.clone().expand(0.95); return !!e && list.some((p) => e.contains(pointAt(p))); }; // one cut off by the map's edge isn't
  let settling = 0, settled = true; // settled: the places' badges are drawn, so how many show is known
  const drawn = () => { if (on) { draw(); if (settled) onDrawn(); } }; // the markers changed
  highlightColor.onChange(draw);
  notesMap?.onBadgesChange(drawn);
  reactiveUtils.watch(() => [view.scale > NOTES.MAP.DOT_SCALE, requestShows()], drawn);

  // ---- the pointer over a result's marker
  const requestKey = (g) => [...places.values()].find((p) => p.request && p.request.oid === g?.getObjectId?.())?.key ?? null;
  notesMap?.onHover((r) => { if (on) onHover(r && places.has(keyOf(r)) ? keyOf(r) : null); });
  let over = null;
  const tellRequest = (key) => { if (key === over) return; over = key; if (on) onHover(key); };
  if (requests) mapHover(view).add({
    priority: MAP_HOVER.PRIORITY.REQUESTS,
    include: () => (on && requestShows() ? [requests.layer] : []),
    owns: (l) => l === requests.layer,
    hit: (own) => tellRequest(own?.length ? requestKey(own[0].graphic) : null),
    leave: () => tellRequest(null),
  });
  // no "click" comes with a double-click; whether it is on a marker has to be known at once, so by position, not a hit test
  const requestAt = (at) => (requestShows() ? [...places.values()].find((p) => p.request?.point && inBox(at, badgeBox(view.toScreen(pointAt(p.request.point)), [0, 0], { w: M.REQUEST_PT, h: M.REQUEST_PT }))) ?? null : null);
  view.on("double-click", (e) => {
    const at = { x: e.x, y: e.y };
    if (!on || !(notesMap?.badgeAt(at) || requestAt(at))) return;
    e.stopPropagation();
    onDouble(at);
  });

  return {
    keyOf, markersOf,
    // the places listed (null: the search is over), and which one is selected or pointed at
    // Called after the map's filters were set for them: the rest waits until their badges are drawn. fit: then move the
    // map when none of them is in view.
    async setPlaces(list, { fit: asked = false } = {}) {
      const mine = ++settling;
      on = !!list;
      places = new Map((list ?? []).map((p) => [p.key, p]));
      if (!on) picked = hover = null;
      draw();
      if (!on) return;
      settled = false;
      await Promise.all([notesMap?.settled(), sidebarSettled()]); // the map has its size, for what is in view
      if (mine !== settling) return;
      settled = true;
      drawn();
      const at = asked ? points() : [];
      if (at.length && !inView(at)) fit(at);
    },
    // how many of the places have a marker on the map (in view or not)
    shown: () => [...places.keys()].filter((key) => markersOf(key).some((m) => m.shows)).length,
    get canFit() { return points().length > 0; },
    fitAll: () => fit(points()),
    mark(next) { ({ picked = picked, hover = hover } = next); draw(); },
    // the badge ({ badge }) or request point ({ request: object id }) at a click: by hit test, and a badge or a result's
    // request also by its position, as the double-click above (right after a move they aren't drawn yet)
    async at(screenPoint) {
      const include = [...(notesMap ? [notesMap.layers.badges, notesMap.layers.rings] : []), ...(requestShows() ? [requests.layer] : [])];
      const g = include.length ? (await view.hitTest(screenPoint, { include })).results[0]?.graphic : null;
      const key = g?.attributes?.badge_key;
      const badge = g ? key && notesMap.records.find((r) => r.badgeKey === key) : notesMap?.badgeAt(screenPoint);
      if (badge) return { badge };
      const request = g ? !key && g.getObjectId?.() : requestAt(screenPoint)?.request.oid;
      return request ? { request } : null;
    },
    inView,
    // move the map to a point, the scale kept
    pan: (point) => go({ target: Array.isArray(point) ? pointAt(point) : point, scale: view.scale }),
  };
  // show every point, with room around them (never closer than FIT_MIN_FT across)
  function fit(list) {
    if (!list.length) return;
    const xs = list.map((p) => p[0]), ys = list.map((p) => p[1]);
    const ext = new Extent({ xmin: Math.min(...xs), ymin: Math.min(...ys), xmax: Math.max(...xs), ymax: Math.max(...ys), spatialReference: sr() });
    const min = (ACTIVITY_SEARCH.FIT_MIN_FT * 0.3048) / (view.spatialReference.metersPerUnit || 1);
    const { x, y } = ext.center, w = Math.max(ext.width * ACTIVITY_SEARCH.FIT_EXPAND, min) / 2, t = Math.max(ext.height * ACTIVITY_SEARCH.FIT_EXPAND, min) / 2;
    go({ target: new Extent({ xmin: x - w, ymin: y - t, xmax: x + w, ymax: y + t, spatialReference: sr() }) });
  }
  function go(target) {
    view.goTo(target).catch((err) => { if (err?.name !== "AbortError") console.warn("Activity search: couldn't move the map:", err?.message ?? String(err)); });
  }
}

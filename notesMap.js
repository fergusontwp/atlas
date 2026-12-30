import { perf } from "./perf.js";
import { ACTIVITY_SEARCH, MAP_HOVER, NOTES } from "./config.js";
import { dotRingSize, pillWidth, renderersFor, setIcons, iconSource } from "./notesMapSymbols.js";
import { cimRings, pathRings } from "./svgPath.js";
import { CURSOR_PRIORITY, mapCursor } from "./mapCursor.js";
import { mapHover } from "./mapHover.js";
import { badgeBox, inBox, tipPosition } from "./mapHoverLogic.js";
import { quote } from "./filterSql.js";

// A Calcite icon's outline as CIM rings: a hidden calcite-icon (16 px) loads it the way every icon in the app does,
// and its path data is read from the shadow DOM. null when it doesn't come within READ_MS.
export async function calciteIconRings(name, { readMs = NOTES.MAP.ICONS.READ_MS } = {}) {
  const icon = document.createElement("calcite-icon");
  icon.icon = name;
  icon.scale = "s";
  icon.setAttribute("aria-hidden", "true");
  // in view but invisible: calcite-icon loads its path only once it is on screen (an intersection observer)
  icon.style.cssText = "position:fixed;left:0;top:0;width:16px;height:16px;opacity:0;pointer-events:none;z-index:-1";
  document.body.append(icon);
  try {
    const until = performance.now() + readMs;
    while (performance.now() < until) {
      const paths = [...(icon.shadowRoot?.querySelectorAll("path") ?? [])].map((p) => p.getAttribute("d")).filter(Boolean);
      if (paths.length) return cimRings(paths.flatMap((d) => pathRings(d)), { box: 16 });
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  } catch (err) {
    console.info(`Notes and contacts: couldn't read the "${name}" icon; drawing a plain shape instead.`, err?.message ?? err);
    return null;
  } finally {
    icon.remove();
  }
}

// Notes and contacts on the map (section 62): one badge per feature with active notes or contacts.
//
// The layers: a top-level group NOTES.MAP.GROUP_TITLE ("Records", room for Plans later) holding LAYER_TITLE ("Notes and
// contacts", list mode "hide-children"), which holds two client-side FeatureLayers built from the badge records:
// `rings` (only badges with a follow-up; never faded) under `badges` (faded by age). Both have no pop-up template and
// popupEnabled false: map clicks and boxes never select a badge (they reach the feature under it through the usual
// rules), the attribute table offers no "Open table" and "Make only selectable layer" doesn't apply. The group's ids are
// stable (GROUP_ID, LAYER_ID: section 53 remembers the user's switching by them), and it is added before the Layers list
// fixes the set of remembered layers. Its default is on (DEFAULT_VISIBLE).
//
// Draw order: above the operational layers and plans, directly below the selection's layers (selection-set, table-hover,
// selection-outline) and the edge lengths, so a selected feature's outline draws over its badge. Re-placed whenever the
// map's layers change.
export const BADGE_FIELDS = [
  { name: "oid", type: "oid" },
  { name: "badge_key", type: "string", length: 400 },
  { name: "source_key", type: "string", length: 200 }, // NOTES.SOURCES key (or the fallback key): visibility follows it
  { name: "kind", type: "string", length: 10 }, // notes | contacts | both
  { name: "total", type: "integer" },
  { name: "count_text", type: "string", length: 8 },
  { name: "fade", type: "double" },
  { name: "followup", type: "string", length: 10 }, // none | open | overdue
  { name: "found", type: "small-integer" }, // 1: a result of the activity search (section 103), or no search
  { name: "dx", type: "double" }, { name: "dy", type: "double" }, // a point feature's badge offset, in points
];

export async function addNotesMapLayers(mapEl) {
  const M = NOTES.MAP;
  if (!M.ENABLED) return null;
  const [FeatureLayer, GroupLayer] = await $arcgis.import(["@arcgis/core/layers/FeatureLayer.js", "@arcgis/core/layers/GroupLayer.js"]);
  const map = mapEl.map;
  const spatialReference = mapEl.view?.spatialReference ?? mapEl.spatialReference;
  const first = renderersFor("light", "badge");
  const make = (id, title, renderer, legendEnabled = true) => new FeatureLayer({
    id, title, source: [], fields: BADGE_FIELDS, objectIdField: "oid", geometryType: "point", spatialReference,
    popupEnabled: false, popupTemplate: null, outFields: ["*"], listMode: "hide", renderer, legendEnabled,
  });
  // The drawing layers stay out of the legend; two empty legend-only layers show its five entries with one swatch size
  // (notesMapSymbols.legendFrame): the kinds (no title of their own, so they sit straight under "Notes and contacts")
  // and "Follow-ups". All four renderers swap together at DOT_SCALE.
  const rings = make(M.RINGS_ID, M.RINGS_TITLE, first.rings, false);
  const badges = make(M.BADGES_ID, M.LAYER_TITLE, first.badges, false);
  const legendKinds = make(`${M.BADGES_ID}-legend`, "", first.legendKinds);
  const legend = make(`${M.RINGS_ID}-legend`, M.RINGS_TITLE, first.legendFollowups);
  const layer = new GroupLayer({ id: M.LAYER_ID, title: M.LAYER_TITLE, listMode: "hide-children", visible: M.DEFAULT_VISIBLE, layers: [legend, legendKinds, rings, badges] });
  const group = new GroupLayer({ id: M.GROUP_ID, title: M.GROUP_TITLE, visible: true, layers: [layer] });
  map.add(group); // on top for now; place() puts it under the selection's layers once they exist

  const ABOVE = [ACTIVITY_SEARCH.MARKS_ID, "selection-set", "table-hover", "selection-outline", "edge-lengths"];
  let placing = false;
  function place() {
    if (placing) return;
    placing = true;
    try {
      const idx = (l) => map.layers.indexOf(l);
      const refs = ABOVE.map((id) => map.layers.find((l) => l.id === id)).filter(Boolean).map(idx).filter((i) => i >= 0);
      const at = idx(group);
      if (at < 0 || !refs.length) return;
      const r = Math.min(...refs);
      if (at !== r - 1) map.reorder(group, at < r ? r - 1 : r);
    } finally { placing = false; }
  }
  map.layers.on("change", () => perf.time("layers-change:badges", place));
  place();
  return { group, layer, badges, rings, legend, legendKinds, place };
}

// ---- the badges: refresh, resolution, visibility (section 62)
//
// opts: { mapEl, layers (addNotesMapLayers), notesLayer, followups (followups.js: its shared read), notes (notes.js:
// onChanged), parcel, roadLayer, roadWhere (name) -> Promise of Road search's where for that street, or null }.
// Returns viewer.notesMap: { refresh(), state, layers, records }.
// interaction: { panel, mapSelect } for hover and click (without them the badges only show).
// logFilters (logFilters.js, section 69): the Log's filters, which the badges follow (mapFilters: with the activity
// search's results over them, section 103); user () -> username (for "Mine").
export async function setupNotesMap({ mapEl, layers, notesLayer, followups = null, notes = null, parcel = null, roadLayer = null, roadWhere = null, theme = null, panel = null, mapSelect = null, logFilters = null, user = () => null }) {
  const M = NOTES.MAP, F = NOTES.FIELDS;
  if (!layers || !M.ENABLED) return null;
  const [reactiveUtils, Graphic, Point, SpatialReference] = await $arcgis.import(["@arcgis/core/core/reactiveUtils.js", "@arcgis/core/Graphic.js",
    "@arcgis/core/geometry/Point.js", "@arcgis/core/geometry/SpatialReference.js"]);
  const { aggregateEntries, badgePoint, entriesWhere, entryMatches, fadeFor, filterText, followupCounts, inLists, isFound, filtersNarrow, countText, tooltipText, urgentEntry } = await import("./notesMapLogic.js");
  const { popupOrigins, visibleInMap, inScale, layerVisibility } = await import("./popupSelection.js");
  const { andWhere } = await import("./tableGridLogic.js");
  const { latestText, sortRecent } = await import("./recentLogic.js");
  const { noteFrom } = await import("./notesLogic.js");
  const { contactFrom } = await import("./contactLogic.js");
  const { quote } = await import("./filterSql.js");
  const excluded = (await import("./requestsLogic.js")).badgeExcludedKeys();
  const map = mapEl.map, view = mapEl.view;
  // the view's spatial reference, by wkid only (never the view's own object as an out spatial reference; section 46)
  const outSR = () => new SpatialReference({ wkid: view.spatialReference.wkid });
  // map units per foot on the ground (Web Mercator stretches by 1 / cos(latitude))
  const unitsPerFoot = () => {
    const sr = view.spatialReference;
    const lat = view.center?.latitude ?? 40.8;
    return 0.3048 / (sr.metersPerUnit || 1) / (sr.isWebMercator ? Math.cos((lat * Math.PI) / 180) : 1);
  };
  const st = { badges: 0, bySource: {}, unmatched: 0, followups: { open: 0, overdue: 0 }, lastRefresh: null, path: null, requests: 0, ms: 0, scaleMode: "badge", error: null };
  let records = []; // the badges drawn: aggregate records with { point, offsetPt, featureOid, layer }
  let entriesCache = null; // the last entries read: { entries, roadKeys, creators }
  let placeAt = new Map(); // badgeKey -> { point, offsetPt, featureOid, layer, sourceKey }: every badge's place, unfiltered (section 69)
  let drawing = Promise.resolve(); // draws run one after another (a filter change can come during a refresh's draw)
  let seq = 0, controller = null;
  let running = 0, entriesReadAt = 0; // refreshes in flight; when the entries were last read (section 68)
  let warnedMax = false;

  // ---- the sources in the map: [{ key, layer, idField, road, kind }]
  function sources() {
    const out = [];
    const used = new Set();
    const wanted = (key) => !M.SOURCES || M.SOURCES.includes(key);
    const fieldOf = (layer, name) => (name === "OBJECTID" ? layer.objectIdField : (layer.fields ?? []).find((f) => f.name.toLowerCase() === name.toLowerCase())?.name ?? null);
    const kindOf = (layer) => (layer.geometryType === "polygon" ? "polygon" : layer.geometryType === "polyline" ? "line" : "point");
    for (const s of NOTES.SOURCES) {
      const layer = s.parcel ? parcel : s.road ? (s.title ? map.allLayers.find((l) => l.title === s.title) : roadLayer) : s.title ? map.allLayers.find((l) => l.title === s.title && l.type === "feature") : null;
      // no badges on request points while REQUESTS.ENABLED (section 76: the layer's own renderer colors them by status);
      // the layer is marked used, so it isn't taken as a fallback source either
      if (excluded.includes(s.key)) { if (layer) used.add(layer); continue; }
      if (!wanted(s.key)) continue;
      if (!layer || NOTES.EXCLUDE_TITLES.includes(layer.title) || used.has(layer)) continue;
      const idField = s.road ? null : s.idFields.map((n) => fieldOf(layer, n)).find(Boolean);
      if (!s.road && !idField) continue;
      used.add(layer);
      out.push({ key: s.key, layer, idField, numeric: !s.road && idField === layer.objectIdField, road: !!s.road, kind: kindOf(layer) });
    }
    // the fallback keys: any other layer with a pop-up, by its portal item id and layer id
    if (NOTES.FALLBACK?.ENABLED && NOTES.SOURCES.every((s) => s.parcel || s.title || (s.road && roadLayer))) {
      for (const layer of popupOrigins(map.layers)) {
        if (used.has(layer) || !layer.popupTemplate || !layer.portalItem?.id || layer.layerId === undefined || layer.layerId === null) continue;
        if (NOTES.EXCLUDE_TITLES.includes(layer.title) || (NOTES.MAP.SOURCES && !NOTES.MAP.SOURCES.includes(`${layer.portalItem.id}:${layer.layerId}`))) continue;
        const idField = NOTES.FALLBACK.PREFER.map((n) => fieldOf(layer, n)).find(Boolean);
        if (!idField) continue;
        out.push({ key: `${layer.portalItem.id}:${layer.layerId}`, layer, idField, numeric: idField === layer.objectIdField, road: false, kind: kindOf(layer) });
      }
    }
    return out;
  }

  // ---- reading the entries: one row per entry (section 69: the badges follow the Log's filters, which need each entry's
  // date, type and creator; before, plain features were read as statistics per source, id and type); road entries as points
  async function readEntries(state, srcs, signal) {
    const layer = state.layer, edit = state.edit ?? {};
    const has = { entryType: !!state.activity, origin: !!state.activity };
    const roadKeys = new Set(srcs.filter((s) => s.road).map((s) => s.key));
    const plainKeys = srcs.filter((s) => !s.road).map((s) => s.key);
    const out = [];
    const created = edit.creationDateField;
    // detail (the road entries): also what the tooltip's latest line shows (latestDetail), so a road badge needs no read
    // on hover; never the contact's name, phone or email
    const names = new Set((layer.fields ?? []).map((f) => f.name));
    const detailFields = [F.TEXT, F.AUTHOR_NAME, F.CONTACT.METHOD, F.CONTACT.CUSTOMER_TYPE, edit.creatorField].filter((n) => n && names.has(n));
    const page = async (where, { geometry = false, detail = false } = {}) => {
      const fields = [...new Set([layer.objectIdField, F.SOURCE_LAYER, F.SOURCE_ID, ...(has.entryType ? [F.ENTRY_TYPE, F.EVENT_DATE, F.ORIGIN] : []), ...(created ? [created] : []),
        ...(edit.creatorField ? [edit.creatorField] : []), ...(detail ? detailFields : [])])];
      const max = layer.capabilities?.query?.maxRecordCount ?? 1000;
      const rows = [];
      for (let start = 0; ; start += max) {
        st.requests++;
        const { features, exceededTransferLimit } = await layer.queryFeatures({ where, outFields: fields, returnGeometry: geometry, ...(geometry ? { outSpatialReference: outSR() } : {}), start, num: max }, { signal });
        rows.push(...features);
        if (!features.length || (features.length < max && !exceededTransferLimit)) break;
      }
      return rows.map((f) => {
        const a = f.attributes;
        return { sourceLayer: a[F.SOURCE_LAYER], sourceId: a[F.SOURCE_ID], entryType: has.entryType ? a[F.ENTRY_TYPE] ?? null : null, origin: has.origin ? a[F.ORIGIN] ?? null : null,
          eventDate: has.entryType ? toMs(a[F.EVENT_DATE]) : null, created: created ? toMs(a[created]) : null, objectId: a[layer.objectIdField],
          creator: edit.creatorField ? a[edit.creatorField] ?? "" : null,
          anchor: geometry && f.geometry ? [f.geometry.x, f.geometry.y] : null,
          ...(detail ? { detail: { ...noteFrom(a, layer.objectIdField, edit, F), ...contactFrom(a, F, null) } } : {}) };
      });
    };
    if (plainKeys.length) {
      st.path = "entries";
      out.push(...(await page(entriesWhere({ has, sourceKeys: plainKeys }))));
    }
    if (roadKeys.size) out.push(...(await page(entriesWhere({ has, sourceKeys: [...roadKeys] }), { geometry: true, detail: true })));
    return { entries: out, roadKeys, creators: !!edit.creatorField };
  }
  const toMs = (v) => (v instanceof Date ? v.getTime() : Number.isFinite(v) ? v : typeof v === "string" && v ? Date.parse(v) || null : null);

  // ---- resolving keys to features on the map now (their layer's filter applied): the badge points
  async function resolve(recs, srcs, signal) {
    const bySource = new Map(srcs.map((s) => [s.key, s]));
    const placed = [];
    let unmatched = 0;
    const perSource = new Map();
    for (const r of recs) {
      const s = bySource.get(r.sourceLayer);
      if (!s) { unmatched += r.total; continue; }
      if (!perSource.has(s.key)) perSource.set(s.key, []);
      perSource.get(s.key).push(r);
    }
    const ft = unitsPerFoot();
    await Promise.all([...perSource].map(async ([key, list]) => {
      const s = bySource.get(key);
      const own = s.layer.definitionExpression || null;
      if (s.road) {
        // the stored anchor point, on a segment of that street within ROAD_MATCH_FT (Road search's where clause)
        const byStreet = new Map();
        for (const r of list) { if (!byStreet.has(r.sourceId)) byStreet.set(r.sourceId, []); byStreet.get(r.sourceId).push(r); }
        for (const [street, rs] of byStreet) {
          const where = roadWhere ? await roadWhere(street).catch(() => null) : null;
          if (!where) { unmatched += rs.reduce((n, r) => n + r.total, 0); continue; }
          st.requests++;
          const { features } = await s.layer.queryFeatures({ where: andWhere(where, own === where ? null : own), returnGeometry: true, outFields: [s.layer.objectIdField], outSpatialReference: outSR(), maxAllowableOffset: M.GENERALIZE_FT * ft }, { signal });
          for (const r of rs) {
            let best = null;
            for (const f of features) {
              const d = distanceToLine(r.anchor, f.geometry?.paths ?? []);
              if (d <= M.ROAD_MATCH_FT * ft && (!best || d < best.d)) best = { d, oid: f.attributes[s.layer.objectIdField] };
            }
            if (!best) { unmatched += r.total; continue; }
            placed.push({ ...r, point: r.anchor, offsetPt: [0, 0], featureOid: best.oid, layer: s.layer, sourceKey: key });
          }
        }
        return;
      }
      const ids = list.map((r) => (s.numeric ? Number(r.sourceId) : r.sourceId)).filter((v) => !s.numeric || Number.isFinite(v));
      const found = new Map();
      for (const clause of inLists(s.idField, ids)) {
        st.requests++;
        const { features } = await s.layer.queryFeatures({ where: andWhere(clause, own), returnGeometry: true, outFields: [s.layer.objectIdField, s.idField], outSpatialReference: outSR(), maxAllowableOffset: M.GENERALIZE_FT * ft }, { signal });
        for (const f of features) {
          const id = String(f.attributes[s.idField]);
          if (!found.has(id)) found.set(id, f);
        }
      }
      for (const r of list) {
        const f = found.get(String(r.sourceId));
        const p = f?.geometry && badgePoint(s.kind, f.geometry.toJSON());
        if (!p) { unmatched += r.total; continue; }
        placed.push({ ...r, point: p.point, offsetPt: p.offsetPt, featureOid: f.attributes[s.layer.objectIdField], layer: s.layer, sourceKey: key });
      }
    }));
    return { placed, unmatched };
  }

  // ---- drawing: both client-side layers rebuilt from the records (a few hundred; not on pan or zoom)
  async function draw(placed) {
    const now = Date.now();
    const sr = outSR();
    const attrs = (r) => ({ badge_key: r.badgeKey, source_key: r.sourceKey, kind: r.kind, total: r.total, count_text: countText(r.total), fade: fadeFor(r.latest, now),
      followup: r.followup, found: isFound(r, logFilters?.mapFilters) ? 1 : 0, dx: r.offsetPt[0], dy: r.offsetPt[1] });
    // the activity search with "Only these on the map" off (section 103): the badges that aren't results are greyed
    const effect = logFilters?.mapFilters.also ? { filter: { where: "found = 1" }, excludedEffect: ACTIVITY_SEARCH.OTHERS_EFFECT } : null;
    for (const layer of [layers.badges, layers.rings]) if (effect || layer.featureEffect) layer.featureEffect = effect;
    const build = (list) => list.map((r) => new Graphic({ geometry: new Point({ x: r.point[0], y: r.point[1], spatialReference: sr }), attributes: attrs(r) }));
    for (const [layer, list] of [[layers.badges, placed], [layers.rings, placed.filter((r) => r.followup !== "none")]]) {
      const { features: old } = await layer.queryFeatures({ where: "1=1", returnGeometry: false, outFields: [layer.objectIdField] });
      await layer.applyEdits({ deleteFeatures: old, addFeatures: build(list) });
    }
  }

  // ---- the refresh: entries (when asked), follow-ups (the shared read), resolution, drawing. A newer one aborts it.
  // timed and tagged for the performance measurer (section 67; nothing while it is off)
  let latest = null; // the newest refresh
  function refresh({ reread = true } = {}) { return (latest = perf.tag("badges", () => perf.time("badges:refresh", () => refreshNow({ reread })))); }
  async function refreshNow({ reread = true } = {}) {
    const mine = ++seq;
    controller?.abort();
    const ctl = (controller = new AbortController());
    const t0 = performance.now();
    st.requests = 0;
    running++;
    let fuUsed;
    try {
      const state = await notesLayer.ensure();
      if (state.status !== "ready" || !state.layer) return st;
      const srcs = sources();
      if (reread || !entriesCache) { entriesReadAt = Date.now(); entriesCache = await readEntries(state, srcs, ctl.signal); }
      if (mine !== seq) return st;
      const fu = followups?.last ?? null;
      fuUsed = fu;
      // every badge placed once, unfiltered, so a filter change needs no query (section 69); then the filters' badges drawn
      const all = aggregateEntries(entriesCache.entries, fu, { roadKeys: entriesCache.roadKeys, roadTol: M.ROAD_POINT_TOL_FT * unitsPerFoot(), now: Date.now() });
      const { placed, unmatched } = await resolve(all, srcs, ctl.signal);
      if (mine !== seq) return st;
      placeAt = new Map(placed.map((r) => [r.badgeKey, { point: r.point, offsetPt: r.offsetPt, featureOid: r.featureOid, layer: r.layer, sourceKey: r.sourceKey }]));
      if (unmatched) console.info(M.TEXT.UNMATCHED(unmatched));
      await showFiltered(() => mine === seq);
      if (mine !== seq) return st;
      Object.assign(st, { unmatched, lastRefresh: Date.now(), ms: Math.round(performance.now() - t0), error: null });
      syncVisibility();
    } catch (err) {
      if (err?.name === "AbortError" || mine !== seq) return st;
      st.error = err?.message ?? String(err);
      console.warn(M.TEXT.FAILED, st.error); // the badges are a help: no notice, the last ones stay
    } finally {
      running--;
      // the follow-ups came in after this refresh had read them: place the badges again with them (no entry read)
      if (mine === seq && fuUsed !== undefined && followups && followups.last !== fuUsed) queueMicrotask(() => refresh({ reread: false }));
    }
    return st;
  }

  // The badges for the Log's filters (section 69), from the entries and places on hand: aggregated again with the filters
  // (entryMatches; NOTES.MAP.MAX_AGE_DAYS on top), joined to their places, drawn. No query. still() -> false drops it
  // (a newer refresh or filter change). Also the legend's line under "Notes and contacts".
  function showFiltered(still = () => true) {
    if (!entriesCache) return Promise.resolve();
    const filters = logFilters?.mapFilters ?? null, now = Date.now();
    const filtered = filtersNarrow(filters) || Number.isFinite(M.MAX_AGE_DAYS); // section 94: the default 90 days narrows too
    const match = filtered ? (e) => entryMatches(e, filters ?? undefined, { user: user(), now, creators: entriesCache.creators }) : null;
    const recs = aggregateEntries(entriesCache.entries, followups?.last ?? null, { roadKeys: entriesCache.roadKeys, roadTol: M.ROAD_POINT_TOL_FT * unitsPerFoot(), now, match });
    let placed = recs.filter((r) => placeAt.has(r.badgeKey)).map((r) => ({ ...r, ...placeAt.get(r.badgeKey) }));
    placed.sort((a, b) => (b.latest ?? -Infinity) - (a.latest ?? -Infinity));
    if (placed.length > M.MAX_BADGES) {
      if (!warnedMax) { console.warn(M.TEXT.OVER_MAX(placed.length, M.MAX_BADGES)); warnedMax = true; }
      placed = placed.slice(0, M.MAX_BADGES);
    }
    drawing = drawing.catch(() => {}).then(async () => {
      if (!still()) return;
      await draw(placed);
      if (!still()) return;
      records = placed;
      badgesChanged(); // the plan dots (section 73)
      latestCache.clear(); // the tooltip's latest lines are read again after each refresh or filter change
      Object.assign(st, { badges: placed.length, followups: followupCounts(placed), filters: filters ? { ...filters } : null,
        bySource: placed.reduce((o, r) => ((o[r.sourceKey] = (o[r.sourceKey] ?? 0) + 1), o), {}) });
      setLegendLine();
    });
    return drawing;
  }
  let filterSeq = 0;
  logFilters?.onMapChange(() => { const mine = ++filterSeq; perf.time("badges:filter", () => showFiltered(() => mine === filterSeq)); });

  // ---- visibility follows the sources: a source that is off (through any parent) or out of scale shows no badges
  let shownKeys = null;
  // ---- which features show a visible badge (section 73: the plan dots sit beside a badge, or on the feature)
  const badgeListeners = new Set();
  function badgedFeatures() {
    if (!visibleInMap(layers.layer)) return new Set();
    const shown = new Set((shownKeys ?? "").split("\n").filter(Boolean));
    return new Set(records.filter((r) => shown.has(r.sourceKey) && r.layer).map((r) => `${r.layer.uid}\n${r.sourceId}`));
  }
  let badgesTimer = 0;
  function badgesChanged() { clearTimeout(badgesTimer); badgesTimer = setTimeout(() => { for (const fn of badgeListeners) fn(); }, 0); }
  function syncVisibility() {
    const keys = sources().filter((s) => visibleInMap(s.layer) && inScale(s.layer, view.scale)).map((s) => s.key).sort();
    const id = keys.join("\n");
    if (id === shownKeys) return;
    shownKeys = id;
    badgesChanged();
    const where = keys.length ? `source_key IN (${keys.map((k) => quote(k)).join(", ")})` : "1=0";
    layers.badges.definitionExpression = where;
    layers.rings.definitionExpression = where;
  }
  reactiveUtils.watch(() => [view.scale, ...popupOrigins(map.layers).flatMap((l) => [...layerVisibility(l), l.minScale, l.maxScale])], () => perf.time("watch:badges:scale+visibility", syncVisibility));

  // ---- hover and click. Hover: after HOVER_MS on the same badge (the map's one hover, mapHover.js: one hit test at a time for the badges and the plans) a
  // small tooltip in #map-host (so never over the right panel): counts, the newest date, the follow-up and who, on a
  // road the segment's and the street's counts; never note text or customer details. A plain click on a badge selects
  // its feature (as a search result is shown) and opens its Notes dialog, at the most urgent follow-up when there is
  // one; it is handled before the map's own click (mapSelect.setClickHandler), so the feature under it isn't picked
  // twice. Ctrl, Shift and boxes ignore the badges. While the panel is suspended (Measure, the workspaces, the Print
  // editor) nothing happens and no tooltip shows. Badges are not focusable: the Follow-ups block and the Notes button
  // stay the keyboard path.
  const host = document.getElementById("map-host") ?? mapEl.parentElement;
  const tip = document.createElement("div");
  tip.className = "notes-badge-tip";
  tip.hidden = true;
  tip.setAttribute("role", "tooltip");
  host.append(tip);
  const dayFormat = new Intl.DateTimeFormat(undefined, M.DAY_FORMAT), dueFormat = new Intl.DateTimeFormat(undefined, M.DUE_FORMAT);
  const live = () => visibleInMap(layers.layer) && !panel?.suspended;
  async function badgeAt(screenPoint) {
    if (!live()) return null;
    const { results } = await perf.time("hitTest:badge-click", () => view.hitTest(screenPoint, { include: [layers.badges, layers.rings] }));
    const key = results.find((r) => r.graphic?.attributes?.badge_key)?.graphic.attributes.badge_key;
    return key ? records.find((r) => r.badgeKey === key) ?? null : null;
  }
  // The hover (sections 63, 68): the map's one hover (mapHover.js) asks one hit test at a time, at the latest pointer
  // position, for the badges and the plans together; the badges win where both are under the pointer. A hovered badge's
  // box on screen (badgeBoxFor: its anchor, offset and size) does the rest without hit tests: while the pointer stays
  // inside it the hover holds (keep), the moment it leaves the hover ends and the tooltip hides (move), and a hit test's
  // late answer for a badge the pointer has already left counts as a miss. A shown tooltip follows the pointer on every
  // frame. When a badge's box doesn't contain the point its own hit test found (the estimate is off), that badge is hovered
  // as before: ended after HOVER_EXIT_MISSES misses in a row. The cursor goes through the map's one cursor owner
  // (mapCursor.js). The tooltip never takes the pointer (pointer-events: none) and sits beside it, never under it.
  const cursor = mapCursor(view);
  let lastAt = null, hoverKey = null, hoverRec = null, hoverPoint = null, hoverBoxOk = false, hoverTimer = 0, misses = 0;
  function hideTip() { tip.hidden = true; clearTimeout(hoverTimer); }
  let hoverTold = null;
  const hoverListeners = new Set(); // onHover(fn): fn(record | null) when the hovered badge changes (section 103)
  function tellHover() { if (hoverKey === hoverTold) return; hoverTold = hoverKey; for (const fn of hoverListeners) fn(hoverRec); }
  function endHover() { hoverKey = null; hoverRec = null; hoverPoint = null; hoverBoxOk = false; misses = 0; hideTip(); cursor.release("badge"); tellHover(); }
  function placeTip(at) {
    const p = tipPosition(at, mapEl.getBoundingClientRect(), host.getBoundingClientRect(), { width: tip.offsetWidth, height: tip.offsetHeight });
    tip.style.left = `${p.left}px`;
    tip.style.top = `${p.top}px`;
  }
  // a badge's size now, in points: the pill and its ring, or the dot past DOT_SCALE
  function badgeSize(r) {
    const ring = r.followup && r.followup !== "none" ? 2 * (M.RING.GAP_PT + M.RING.WIDTH_PT) : 2 * M.BADGE.OUTLINE_PT;
    return scaleMode === "dot" ? { w: dotRingSize(), h: dotRingSize() } : { w: pillWidth(r.kind) + ring, h: M.BADGE.HEIGHT_PT + ring };
  }
  // a badge's box on screen now (the view can move under a still pointer): the pill and its ring, or the dot past DOT_SCALE
  function badgeBoxFor(r, point = null) {
    const pt = point ?? new Point({ x: r.point[0], y: r.point[1], spatialReference: outSR() });
    return badgeBox(view.toScreen(pt), scaleMode === "dot" ? [0, 0] : r.offsetPt, badgeSize(r));
  }
  const hoverBox = () => (hoverRec && hoverBoxOk ? badgeBoxFor(hoverRec, hoverPoint) : null);
  // The tooltip's last line (section 63): "Latest: Phone call · Developer · 'Asked about…' · Nov 12, Jo", the newest
  // entry's kind, first line (cut at TOOLTIP.LATEST_CHARS) and date and author's first name; never customer details
  // (their fields are never read). Read on the first hover of a badge (its entries by the badge rule; a road segment's
  // from its entries already read: no query), sorted here as Recent sorts, and kept per badge until the next refresh.
  // Meanwhile the line reads LATEST_WAIT; a failed read leaves it out.
  const latestCache = new Map(); // badgeKey -> the line ("" for none) | Promise of it
  const latestLine = (entries) => latestText(sortRecent(entries)[0], { domains: notesLayer.state.contactDomains ?? {}, day: (ms) => dayFormat.format(ms) });
  // a road segment's entries as read for the badges (with their detail), or null when they weren't read that way
  function readDetail(r) {
    if (!r.objectIds?.length || !entriesCache) return null;
    const ids = new Set(r.objectIds);
    const rows = entriesCache.entries.filter((e) => ids.has(e.objectId) && e.detail);
    return rows.length === ids.size ? rows.map((e) => e.detail) : null;
  }
  async function readLatest(r) {
    const state = await notesLayer.ensure();
    const layer = state.layer, edit = state.edit ?? {};
    if (state.status !== "ready" || !layer) return "";
    const has = { entryType: !!state.activity, origin: !!state.activity };
    const names = new Set((layer.fields ?? []).map((f) => f.name));
    const outFields = [layer.objectIdField, F.TEXT, F.AUTHOR_NAME, F.ENTRY_TYPE, F.EVENT_DATE, F.ORIGIN, F.CONTACT.METHOD, F.CONTACT.CUSTOMER_TYPE,
      edit.creatorField, edit.creationDateField].filter((n) => n && names.has(n));
    const where = r.objectIds?.length
      ? `${entriesWhere({ has })} AND ${layer.objectIdField} IN (${r.objectIds.join(", ")})`
      : `${entriesWhere({ has, sourceKeys: [r.sourceLayer] })} AND ${F.SOURCE_ID} = ${quote(r.sourceId)}`;
    const order = has.entryType ? `${F.EVENT_DATE} DESC` : edit.creationDateField ? `${edit.creationDateField} DESC` : null;
    const { features } = await layer.queryFeatures({ where, outFields, returnGeometry: false, ...(order ? { orderByFields: [order] } : {}), num: M.TOOLTIP.LATEST_READ });
    return latestLine(features.map((f) => ({ ...noteFrom(f.attributes, layer.objectIdField, edit, F), ...contactFrom(f.attributes, F, null) })));
  }
  function latestFor(r) {
    const known = latestCache.has(r.badgeKey) ? null : readDetail(r);
    if (known) latestCache.set(r.badgeKey, latestLine(known));
    if (!latestCache.has(r.badgeKey)) {
      latestCache.set(r.badgeKey, readLatest(r).then(
        (line) => { latestCache.set(r.badgeKey, line); return line; },
        (err) => { console.warn(M.TEXT.LATEST_FAILED, err?.message ?? err); latestCache.set(r.badgeKey, ""); return ""; }));
    }
    return latestCache.get(r.badgeKey);
  }
  const tipLine = (text, cls = "") => { const d = document.createElement("div"); d.textContent = text; if (cls) d.className = cls; return d; };
  function showTip(r, at) {
    const lines = tooltipText(r, { day: (ms) => dayFormat.format(ms), dueDay: (ms) => dueFormat.format(ms) }).map((line) => tipLine(line));
    const latest = latestFor(r);
    let wait = null;
    if (typeof latest === "string") { if (latest) lines.push(tipLine(latest, "notes-badge-tip-latest")); }
    else {
      wait = tipLine(M.TEXT.LATEST_WAIT, "notes-badge-tip-latest");
      lines.push(wait);
      latest.then((line) => {
        if (!wait.isConnected || hoverKey !== r.badgeKey || tip.hidden) return; // another badge, or the tooltip closed
        if (line) wait.textContent = line; else wait.remove();
        placeTip(lastAt ?? at);
      });
    }
    tip.replaceChildren(...lines);
    tip.hidden = false;
    placeTip(at);
  }
  function onHit(own, { at, now }) {
    if (own === null) return; // still inside the hovered badge's box (keep): nothing changes
    const key = live() ? own.find((x) => x.graphic?.attributes?.badge_key)?.graphic.attributes.badge_key : null;
    let r = key ? records.find((x) => x.badgeKey === key) ?? null : null;
    let point = null, boxOk = false;
    if (r) {
      point = new Point({ x: r.point[0], y: r.point[1], spatialReference: outSR() });
      const box = badgeBoxFor(r, point);
      boxOk = inBox(at, box);
      if (boxOk && !inBox(now, box)) r = null; // the pointer left this badge while the hit test ran
    }
    if (!r) { if (hoverKey && !hoverBoxOk && ++misses < M.HOVER_EXIT_MISSES) return; endHover(); return; }
    misses = 0;
    cursor.request("badge", "pointer", CURSOR_PRIORITY.BADGE);
    if (r.badgeKey === hoverKey) return;
    hoverKey = r.badgeKey;
    hoverRec = r;
    hoverPoint = point;
    hoverBoxOk = boxOk;
    tellHover();
    hideTip();
    hoverTimer = setTimeout(() => { if (hoverKey === r.badgeKey && lastAt) showTip(r, lastAt); }, M.HOVER_MS);
  }
  if (panel) {
    mapHover(view).add({
      priority: MAP_HOVER.PRIORITY.BADGES,
      include: () => (live() ? [layers.badges, layers.rings] : []),
      owns: (l) => l === layers.badges || l === layers.rings,
      keep: (at) => !!hoverRec && live() && inBox(at, hoverBox()),
      move: (at) => {
        perf.count("pointer-move:badges");
        lastAt = at;
        const box = hoverBox();
        if (box && !inBox(at, box)) endHover(); // left the hovered badge: hide now, not after a hit test
        else if (!tip.hidden) placeTip(at);
      },
      hit: onHit,
      leave: () => { lastAt = null; endHover(); },
    });
    panel.onSuspendedChange?.((on) => { if (on) endHover(); });
  }
  // Select a feature (as a search result is shown), zoom to it when asked, and open its Notes dialog at `entry` (an
  // object id) or at its top. The one path for a badge click and the Activity block's Recent rows (section 63).
  async function selectAndOpen(layer, oid, entry = null, { zoom = false, from = null } = {}) {
    const geometry = await panel.selectFeature(layer, oid, { origin: "click" });
    if (!panel.selectedFeature()) return false;
    if (zoom && geometry) {
      const target = geometry.type === "point" ? { target: geometry, scale: Math.min(view.scale, 1200) } : { target: geometry.extent?.clone().expand(1.6) ?? geometry };
      view.goTo(target).catch((err) => { if (err?.name !== "AbortError") console.warn("Notes and contacts: couldn't zoom to the feature:", err?.message ?? String(err)); });
    }
    await notes?.open({ entry, from });
    return true;
  }
  const openBadge = (r, opts) => selectAndOpen(r.layer, r.featureOid, urgentEntry(r), opts);
  mapSelect?.setClickHandler(async (screenPoint) => {
    const r = await badgeAt(screenPoint);
    if (!r || !r.layer || r.featureOid === null || r.featureOid === undefined) return false;
    endHover();
    await openBadge(r);
    return true;
  });
  // An entry's feature (the Call log and For you rows): the source by its key; parcels, pipes, inlets and fallback layers
  // by their id field; a road, the segment of that street nearest the entry's own point (Road search's where). The
  // layer's filter is tried first, then (section 82) the feature is found even when the filter hides it: a row the user
  // clicked always opens. findFeature(entry) -> { layer, oid } or null; openEntry: found, then selectAndOpen (with a zoom,
  // unless zoom is false). Resolves to { ok, reason: "not-found" }.
  async function openEntry(e, { zoom = true, from = null } = {}) {
    const f = await findFeature(e);
    return f && (await selectAndOpen(f.layer, f.oid, e.objectId, { zoom, from })) ? { ok: true } : { ok: false, reason: "not-found" };
  }
  async function findFeature(e) {
    const s = sources().find((x) => x.key === e?.source?.layerKey);
    const id = e?.source?.idValue;
    if (!s || id === null || id === undefined || id === "") return null;
    const own = s.layer.definitionExpression || null;
    let oid = null;
    if (s.road) {
      const state = await notesLayer.ensure();
      const { features: pts } = await state.layer.queryFeatures({ objectIds: [e.objectId], returnGeometry: true, outFields: [], outSpatialReference: outSR() });
      const at = pts[0]?.geometry;
      const where = roadWhere ? await roadWhere(String(id)).catch(() => null) : null;
      if (!at || !where) return null;
      const segments = async (w) => (await s.layer.queryFeatures({ where: w, returnGeometry: true, outFields: [s.layer.objectIdField], outSpatialReference: outSR() })).features;
      let features = await segments(andWhere(where, own === where ? null : own));
      if (!features.length && own && own !== where) features = await segments(where); // hidden by the filter: opened all the same
      let best = null;
      for (const f of features) { const d = distanceToLine([at.x, at.y], f.geometry?.paths ?? []); if (!best || d < best.d) best = { d, oid: f.attributes[s.layer.objectIdField] }; }
      if (!best) return null;
      oid = best.oid;
    } else {
      const value = s.numeric ? Number(id) : String(id);
      if (s.numeric && !Number.isFinite(value)) return null;
      const [clause] = inLists(s.idField, [value]);
      const ask = async (where) => (await s.layer.queryFeatures({ where, outFields: [s.layer.objectIdField], returnGeometry: false, num: 1 })).features[0]?.attributes[s.layer.objectIdField] ?? null;
      oid = await ask(andWhere(clause, own));
      if (oid === null && own) oid = await ask(clause); // hidden by the filter: opened all the same (section 82)
      if (oid === null) return null;
    }
    return { layer: s.layer, oid };
  }

  // ---- the look (notesMapSymbols.js): the mode's colors; past DOT_SCALE plain dots. The renderers are swapped once when
  // the scale crosses the threshold (not every frame) or the light / dark mode changes.
  let mode = theme?.state?.resolved === "dark" ? "dark" : "light";
  let scaleMode = view.scale > M.DOT_SCALE ? "dot" : "badge";
  function applyLook() {
    const r = renderersFor(mode, scaleMode);
    layers.badges.renderer = r.badges;
    layers.rings.renderer = r.rings;
    layers.legendKinds.renderer = legendKindsWithLine(r.legendKinds);
    layers.legend.renderer = r.legendFollowups;
    st.scaleMode = scaleMode;
    st.mode = mode;
  }
  applyLook();
  // the legend's line under "Notes and contacts" when the Log's filters aren't the defaults ("Last 7 days · Contacts ·
  // Mine", section 69): the kinds' renderer title, which the legend shows above their swatches, muted
  function legendKindsWithLine(renderer) {
    const line = filterText(logFilters?.mapFilters ?? null);
    return { ...renderer, legendOptions: { title: line || null } };
  }
  function setLegendLine() {
    const line = filterText(logFilters?.mapFilters ?? null) || null;
    if ((layers.legendKinds.renderer?.legendOptions?.title ?? null) === line) return;
    layers.legendKinds.renderer = legendKindsWithLine(renderersFor(mode, scaleMode).legendKinds);
  }
  // the Calcite icons as vector rings (sharp at any pixel ratio and in Print); the drawn shapes until they arrive
  Promise.all([calciteIconRings(M.ICONS.NOTES), calciteIconRings(M.ICONS.CONTACTS)]).then(([notesIcon, contactsIcon]) => {
    setIcons(notesIcon && contactsIcon ? { notes: notesIcon, contacts: contactsIcon } : null);
    st.icons = iconSource();
    applyLook();
  });
  reactiveUtils.watch(() => view.scale > M.DOT_SCALE, (dot) => { const next = dot ? "dot" : "badge"; if (next !== scaleMode) { scaleMode = next; perf.time("scale-swap:badges", applyLook); } });
  theme?.onChange?.(() => { const next = theme.state?.resolved === "dark" ? "dark" : "light"; if (next !== mode) { mode = next; applyLook(); } });

  // ---- when to refresh
  notesLayer.onChange?.(() => refresh());
  notes?.onChanged?.(() => refresh());
  // the follow-ups' read (startup, then every poll, section 51): while a refresh is in flight it reads them itself (and
  // places the badges again if they came in after it read them); otherwise the entries are read again too, unless they
  // were read less than REREAD_MIN_MS ago (at startup both reads run at once: the entries were read twice, section 68)
  followups?.onRefresh?.(() => { if (!running) refresh({ reread: Date.now() - entriesReadAt > M.REREAD_MIN_MS }); });
  // a source's filter changed (the parcel filter's Apply and Clear): resolve again, no new entry read
  const defs = new WeakMap();
  reactiveUtils.watch(() => sources().map((s) => s.layer.definitionExpression), () => {
    let changed = false;
    for (const s of sources()) { const d = s.layer.definitionExpression ?? null; if (defs.has(s.layer) && defs.get(s.layer) !== d) changed = true; defs.set(s.layer, d); }
    if (changed) refresh({ reread: false });
  });
  for (const s of sources()) defs.set(s.layer, s.layer.definitionExpression ?? null);
  // switched on after being off: refresh when the last one is older than the follow-up poll
  reactiveUtils.watch(() => visibleInMap(layers.layer), () => badgesChanged());
  reactiveUtils.watch(() => visibleInMap(layers.layer), (on) => {
    if (on && (!st.lastRefresh || Date.now() - st.lastRefresh > NOTES.CONTACT.FOLLOWUP.POLL_MINUTES * 60000)) refresh();
  });
  refresh();

  return {
    refresh: () => refresh(),
    openEntry, findFeature,
    // the activity search (section 103): a badge opened as a click does; the one at a point; the hovered one; a badge's size and offset on
    // the map now, in points, with its ring; whether badges of its source show
    openBadge,
    // resolves when the badges asked for so far are drawn (at startup: once they are placed for the first time)
    async settled() {
      for (let seen = null; !st.lastRefresh && latest !== seen;) { seen = latest; await Promise.resolve(seen).catch(() => {}); }
      await drawing.catch(() => {});
    },
    badgeAt(at) { return visibleInMap(layers.layer) ? records.find((r) => inBox(at, badgeBoxFor(r))) ?? null : null; }, // at a screen point, without a hit test
    onHover(fn) { hoverListeners.add(fn); return () => hoverListeners.delete(fn); },
    boxOf(r) {
      const size = badgeSize(r);
      return { ...size, dx: scaleMode === "dot" ? 0 : r.offsetPt[0], dy: scaleMode === "dot" ? 0 : r.offsetPt[1] };
    },
    shows: (r) => visibleInMap(layers.layer) && (shownKeys ?? "").split("\n").includes(r.sourceKey),
    // section 73: the features showing a visible badge now ("<layer uid>\n<feature id>": after the Log filters and the
    // cutoff, with the "Notes and contacts" layer on and its source shown), and a listener for when that changes
    badgedFeatures,
    onBadgesChange(fn) { badgeListeners.add(fn); return () => badgeListeners.delete(fn); },
    get state() { return { ...st, followups: { ...st.followups }, bySource: { ...st.bySource } }; },
    layers: { badges: layers.badges, rings: layers.rings, legend: layers.legend, legendKinds: layers.legendKinds, group: layers.group, layer: layers.layer },
    get records() { return records; },
    // the hovered badge (section 68): its key, whether its box on screen is used, and the box now
    get hover() { return { key: hoverKey, boxOk: hoverBoxOk, box: hoverBox() }; },
  };
}

// The distance from a point to a polyline's paths (plain coordinates).
function distanceToLine([x, y], paths) {
  let best = Infinity;
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const [ax, ay] = path[i - 1], [bx, by] = path[i];
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
      best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
    }
  }
  return best;
}

import { ACTIVITY_SEARCH, NOTES, REQUESTS } from "./config.js";
import { alsoWhere, isDefaultRequestFilters, listFields, parseRequestParam, requestFrom, onlyWhere, requestsWhere, requestWhere, whoAmI } from "./requestsLogic.js";
import { combinedWhere, layerFilter } from "./layerFilter.js";
import { getParam, setParam } from "./urlParams.js";
import { setStatus } from "./ui.js";

// The Citizen Requests layer for the Activity block's Requests tab and For you (section 81; the To-Do's, sections 76 to
// 80), the map filter and ?request= (section 76). The layer is the web map's own
// (NOTES.SOURCES requests title); it keeps its own renderer, and Atlas draws nothing over it.
//
// Reads (never the personal fields: requestsLogic.listFields): the active requests, at startup and with every follow-up
// refresh (For you's new requests and the Requests tab's default list), and, for the tab's other statuses, the requests
// its where clause finds (requestsWhere). A query with explicit parameters doesn't carry the layer's definitionExpression (only createQuery()
// does: FeatureLayer.d.ts, 5.1), so these reads see every request whatever the map filter shows.
//
// opts: { mapEl, panel, notes (notes.js: open, close, staff, fullName), user () -> my username }. Returns { layer,
// me(), refresh(), list(filters, ctx), open(oid, { entry, zoom }), oidOf(id), openFromUrl(), applyMapFilter(filters,
// { mineIds }), setSearch(ids), filtered, onFilterChange(cb), onChange(cb), active, state } or null when the
// map has no requests layer.
export function setupRequests({ mapEl, panel, notes, user = () => null }) {
  const src = NOTES.SOURCES.find((s) => s.key === REQUESTS.SOURCE_KEY);
  const layer = src?.title ? mapEl.map.allLayers.find((l) => l.type === "feature" && l.title === src.title) ?? null : null;
  if (!layer) { if (REQUESTS.ENABLED) console.info(REQUESTS.TEXT.LAYER_MISSING); return null; }
  const view = mapEl.view;
  const F = REQUESTS.FIELDS;
  let active = [], status = "idle", message = "", reads = 0, at = null, reading = null;
  const listeners = new Set();
  const outFields = () => {
    const names = new Set((layer.fields ?? []).map((f) => f.name));
    const edit = layer.editFieldsInfo ?? {};
    return [layer.objectIdField, ...listFields(), edit.editorField, edit.editDateField].filter((n) => n && names.has(n));
  };
  const toRequest = (f) => requestFrom(f.attributes, { oidField: layer.objectIdField, edit: layer.editFieldsInfo ?? {} });

  // every row of a where clause, paged by the layer's maxRecordCount, up to TAB.MAX_READ
  async function readAll(where, signal) {
    await layer.load();
    const max = layer.capabilities?.query?.maxRecordCount || 1000;
    const rows = [];
    for (let start = 0; rows.length < REQUESTS.TAB.MAX_READ; start += max) {
      reads++;
      const { features, exceededTransferLimit } = await layer.queryFeatures({ where: where ?? "1=1", outFields: outFields(), returnGeometry: false, start, num: Math.min(max, REQUESTS.TAB.MAX_READ - rows.length) }, { signal });
      rows.push(...features.map(toRequest));
      if (!features.length || (features.length < max && !exceededTransferLimit)) break;
    }
    return rows;
  }

  // the active requests (For you's new requests, and the Requests tab's default list)
  function refresh() {
    reading ??= (async () => {
      try {
        active = await readAll(requestsWhere({ status: "active", mine: false }));
        status = "ready";
        at = Date.now();
        listeners.forEach((cb) => { try { cb(active); } catch (err) { console.warn("Requests: a listener failed:", err?.message ?? String(err)); } });
      } catch (err) {
        status = "error";
        message = err?.message ?? String(err);
        console.warn("Requests: couldn't read the active requests:", message);
      } finally {
        reading = null;
      }
      return active;
    })();
    return reading;
  }
  // the requests for the Requests tab's filters: the active ones on hand, else one read (a status, or closed lately)
  async function list(filters, ctx = {}) {
    if (filters.status === "active") return status === "ready" ? active : refresh();
    return readAll(requestsWhere({ ...filters, mine: false }, ctx)); // Mine only is applied in the browser (requestGroups), with the follow-ups
  }

  // who I am for requests: my name in the follow-ups' staff list, else my portal full name (requestsLogic.whoAmI)
  let meCache = null;
  function me() {
    meCache ??= (async () => {
      const [fullName, staff] = await Promise.all([notes.fullName?.().catch(() => null) ?? null, notes.staff?.().then((r) => r.list ?? []).catch(() => []) ?? []]);
      return whoAmI({ username: user(), fullName }, staff);
    })();
    return meCache;
  }

  // Select a request on the map, zoom to it, open its dialog (at `entry`, an object id, when given). The same path as a
  // badge click (panel.selectFeature, which reads the feature by object id), so a request the map filter hides opens
  // too: a link or a row the user pressed always opens (section 82; ?request= used to stop at "hidden by filters").
  // from: the element the focus goes back to (notes.open). Resolves to { ok, reason: "not-found" }.
  async function open(oid, { entry = null, zoom = true, from = null } = {}) {
    if (oid === null || oid === undefined) return { ok: false, reason: "not-found" };
    notes.close();
    const geometry = await panel.selectFeature(layer, oid, { origin: "click" });
    if (!panel.selectedFeature()) return { ok: false, reason: "not-found" };
    if (zoom && geometry) {
      const target = geometry.type === "point" ? { target: geometry, scale: Math.min(view.scale, 2400) } : { target: geometry.extent?.clone().expand(1.6) ?? geometry };
      view.goTo(target).catch((err) => { if (err?.name !== "AbortError") console.warn("Requests: couldn't zoom to the request:", err?.message ?? String(err)); });
    }
    await notes.open({ entry, from });
    return { ok: true };
  }
  // the object id of a request by its reqid (every request, whatever the map filter shows), or null
  async function oidOf(id) {
    await layer.load();
    const { features } = await layer.queryFeatures({ where: requestWhere(id), outFields: [layer.objectIdField], returnGeometry: false, num: 1 });
    return features[0]?.attributes[layer.objectIdField] ?? null;
  }

  // ?request=<reqid> (the new-request email's link): after sign-in (app.js runs it after setup, as ?entry=), the request
  // is found by reqid (quotes doubled; every request, whatever the filters show), selected, zoomed to and its dialog
  // opened (the request dialog with the switch on, else the plain Notes dialog), even when the Requests tab's filters
  // hide it on the map (section 82). Not found: a notice "Request CR-… not found", and the parameter removed. Once
  // opened, the parameter follows the selection like ?parcel= (section 85, search.js): it stays while the request is
  // selected. Resolves to whether the link was taken.
  async function openFromUrl() {
    const P = REQUESTS.URL_PARAM, T = REQUESTS.TEXT;
    const asked = parseRequestParam(getParam(location.search, P));
    if (!asked) return false;
    if (asked.error) { console.warn(T.BAD_PARAM(P)); setParam(P, null); return false; }
    let oid = null;
    try { oid = await oidOf(asked.id); } catch (err) { console.warn("Requests: couldn't look the request up:", err?.message ?? String(err)); }
    if (oid === null) { setStatus("warning", T.NOT_FOUND(asked.id), T.NOT_FOUND_DETAIL); setParam(P, null); return true; }
    const r = await open(oid).catch(() => ({ ok: false, reason: "not-found" }));
    if (!r.ok) { setStatus("warning", T.NOT_FOUND(asked.id), T.NOT_FOUND_DETAIL); setParam(P, null); return true; }
    return true;
  }

  // The map follows the Requests tab's filters (section 81; the To-Do's in section 76): Status and Mine only as the layer
  // filter's "activity" part (layerFilter.js, beside the filter tool's and the table's), so selection, the table and Print
  // follow the filtered layer as they do other filters. mineIds: the requests with an open follow-up to me. Only while
  // REQUESTS.ENABLED; off, the part is never set.
  // The activity search (section 103): while searchIds is set, the part shows those requests instead (only), or beside the
  // tab's with the others greyed; the tab's own part (tabWhere, kept up to date) comes back with setSearch(null). Never saved.
  let mapFilters = null, tabWhere = null, searchIds = null, searchOnly = true;
  const filterListeners = new Set();
  function setPart({ keep = false } = {}) {
    // a search never drops the selected request: let through at once, until checkActive has looked whether it is hidden
    const f = keep && panel?.selectedFeature?.(), id = f && f.layer === layer ? f.graphic?.attributes?.[F.id] ?? null : null;
    if (id !== null) layerFilter(layer).setException({ field: F.id, id });
    layerFilter(layer).setActivity(!searchIds ? tabWhere : searchOnly ? onlyWhere(searchIds) : alsoWhere(tabWhere, searchIds));
    const effect = searchIds && !searchOnly ? { filter: { where: onlyWhere(searchIds) }, excludedEffect: ACTIVITY_SEARCH.OTHERS_EFFECT } : null;
    if (effect || layer.featureEffect) layer.featureEffect = effect;
    filterListeners.forEach((cb) => { try { cb(); } catch (err) { console.warn("Requests: a listener failed:", err?.message ?? String(err)); } });
  }
  function setSearch(ids, { only = true } = {}) {
    if (!REQUESTS.ENABLED || (!ids && !searchIds)) return;
    searchIds = ids ? [...ids] : null;
    searchOnly = only;
    setPart({ keep: true });
  }
  async function applyMapFilter(filters, { mineIds = [] } = {}) {
    if (!REQUESTS.ENABLED) return;
    mapFilters = { ...filters };
    const who = filters.mine ? await me() : null;
    if (mapFilters !== null && JSON.stringify(mapFilters) !== JSON.stringify(filters)) return; // a newer one is on its way
    tabWhere = requestsWhere(filters, { myName: who?.name, mineIds, now: Date.now() });
    setPart();
  }

  // Section 94: the active request when the Requests tab's filters hide it on the map (opened from For you, a Call log row,
  // a badge, ?request=, the table or search): that one request is let through the activity part (layerFilter's
  // exception) while it is the active feature, and the request dialog says so with a Show all link. Checked with one
  // count query on the activity part (explicit where: no definitionExpression); removed when the active feature changes
  // or the selection clears. hiddenActive: its reqid, or null.
  let hiddenActive = null, checkSeq = 0;
  const hiddenListeners = new Set();
  async function checkActive() {
    const mine = ++checkSeq;
    const f = panel?.selectedFeature?.();
    const activity = layerFilter(layer).activity;
    let id = null, hidden = false;
    if (f && f.layer === layer && f.oid !== null && f.oid !== undefined && activity) {
      try {
        id = f.graphic?.attributes?.[F.id] ?? null;
        if (id === null) id = (await layer.queryFeatures({ objectIds: [f.oid], outFields: [F.id], returnGeometry: false })).features[0]?.attributes[F.id] ?? null;
        if (id !== null) hidden = (await layer.queryFeatureCount({ where: combinedWhere(activity, requestWhere(id)) })) === 0;
      } catch (err) { console.warn("Requests: couldn't check the request against the filters:", err?.message ?? String(err)); }
    }
    if (mine !== checkSeq) return; // a newer selection or filter
    layerFilter(layer).setException(hidden ? { field: F.id, id } : null);
    const next = hidden ? String(id) : null;
    if (next === hiddenActive) return;
    hiddenActive = next;
    hiddenListeners.forEach((cb) => { try { cb(next); } catch (err) { console.warn("Requests: a listener failed:", err?.message ?? String(err)); } });
  }
  panel?.onSelectionChange?.(() => { checkActive(); });
  filterListeners.add(() => { checkActive(); });

  // closedby is optional (section 83): one console line when the layer lacks it
  layer.when?.(() => { if (REQUESTS.ENABLED && REQUESTS.FIELDS.closedBy && !(layer.fields ?? []).some((f) => f.name.toLowerCase() === REQUESTS.FIELDS.closedBy.toLowerCase())) console.info(REQUESTS.TEXT.CLOSED_BY_MISSING); }).catch?.(() => {});
  refresh();
  return {
    layer, me, refresh, list, open, oidOf, openFromUrl, applyMapFilter, setSearch,
    // the Layers entry: "Citizen Requests · filtered" while the Requests tab's filters aren't the defaults
    get filtered() { return (!!searchIds && searchOnly) || (!!mapFilters && !isDefaultRequestFilters(mapFilters)); },
    onFilterChange(cb) { filterListeners.add(cb); return () => filterListeners.delete(cb); },
    // section 94: the active request let through the Requests filters (its reqid), or null; onHiddenChange(cb): cb(id)
    get hiddenActive() { return hiddenActive; },
    onHiddenChange(cb) { hiddenListeners.add(cb); return () => hiddenListeners.delete(cb); },
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    get active() { return active; },
    get state() { return { status, message, active: active.length, reads, at, filter: layer.definitionExpression ?? null }; },
  };
}

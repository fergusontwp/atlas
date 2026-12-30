import { h, fill } from "./dom.js";
import { perf } from "./perf.js";
import { ACTIVITY_SEARCH, NOTES, REQUESTS } from "./config.js";
import * as words from "./activitySearchWords.js";
import { buildIndex, parseQuery, search } from "./activitySearchLogic.js";
import { applyRows, entryTarget, leaveOut, mapPlaces, noteExtras, noteFields, notesReadWhere, outFieldsOf, placesOf, readAs, recordsOf, requestFields, requestsReadWhere, sectionsOf, sinceDays } from "./activitySearchRecords.js";
import { createSearchMap } from "./activitySearchMap.js";
import { methodIcon } from "./contactLogic.js";
import { coverSidebar, uncoverSidebar } from "./sidebar.js";

// The activity search (section 103): one search over the notes, contacts, emails and Citizen Requests. It is the Activity
// mode of the map's search control (search.js, a live mode), with its results in the left sidebar. The matching is
// activitySearchLogic.js, the words it knows activitySearchWords.js, what is read activitySearchRecords.js; this file
// reads the layers and draws the results.
//
// Reading: when the box is first used in the Activity mode, never at startup; each layer whole, paged, without geometry.
// After that only the rows edited since (their edit date): when something was added or changed in this browser (at once
// while the box or the results are in use, else at the next use) and with the follow-ups' poll while the results are
// open. A failed read is one line with Retry; what did load is searched. A row deleted in ArcGIS stays until a reload.
//
// The results lie over the sidebar's blocks while the box has text (sidebar.js coverSidebar: the blocks stay as they
// were underneath): places by section (the matches; Related; the ones with some of the words, closed while there is
// anything else), each with its best records. Every part of a record is drawn with textContent. The first press on a
// place (its result or its marker) selects it, the next opens it.
//
// Only these on the map (on at the start of every search): the badges and the request points show only the places listed,
// through their own filter owners (logFilters.setSearch, requests.setSearch); off, the other ones show too, greyed. Never
// saved: with the search left, the filters in use before are back. The marks, and moving the map: activitySearchMap.js.
//
// Privacy: the text typed is never saved, logged or put in the URL, and the index and misses() live in memory only
// (stop() drops them at sign-out). Error lines carry the layer's message, never the text: the reads don't contain it.
//
// opts: { mapEl, search (search.js), panel, mapSelect (setFirst), notes (selectedTarget, setEntryHint, onChanged),
// notesLayer, followups (onRefresh; or null), requests (requests.js, or null), logFilters, notesMap (or null) }. Returns
// { active, leave(), stop(), onMap (only the results show), setMap(on), api (viewer.activitySearch) }.
export async function createActivitySearch({ mapEl, search: box, panel, mapSelect, notes, notesLayer, followups = null, requests = null, logFilters = null, notesMap = null }) {
  const C = ACTIVITY_SEARCH, T = C.TEXT;
  const NO_FILTERS = { kind: "all", days: null, exactOnly: false, without: "" };
  const options = { ...NO_FILTERS, sort: "best" };
  // the two layers read: rows by object id, the newest edit, the last failure
  const half = () => ({ rows: new Map(), newest: null, read: false, error: null });
  let notesHalf = half(), requestsHalf = half();
  let noteMap = noteFields(), requestMap = requestFields();
  let index = null, reading = null, again = false, outdated = true, reads = 0, gone = false;
  let text = "", result = null, sections = sectionsOf(null), active = false, onlyThese = true;
  let partialOpen = null, limits = {}; // "some of your words", opened or closed by hand; places shown per section
  let filteredOut = false; // nothing found, and the filters are the reason
  let timer = 0, missTimer = 0, misses = [];
  const placeNotes = new Map(); // a place's key -> its one-line note (it couldn't be shown)
  let picked = null, hover = null; // the place whose feature is selected, and the one pointed at (their keys)
  let requestRows = new Map(); // a request's id -> its row; what `points` holds by object id: where it is
  const points = new Map();
  let last = ""; // the last search left, for "Search again"

  // ---- the results' panel: the way back, always in view; the header; the list, which scrolls
  const back = h("button", { type: "button", class: "as-back", onclick: () => close() }, h("calcite-icon", { icon: "chevron-left", scale: "s" }), h("span", {}, T.BACK), h("span", { class: "as-back-key", ariaHidden: "true" }, T.BACK_KEY));
  const heading = h("h2", { class: "as-heading" });
  const chips = Object.keys(T.KINDS).filter((k) => k !== "request" || requests).map((k) => h("calcite-chip", { scale: "s", value: k, label: T.KINDS[k], selected: k === "all", appearance: "outline-fill" }, T.KINDS[k]));
  const chipGroup = h("calcite-chip-group", { label: T.KINDS_LABEL, scale: "s", selectionMode: "single-persist", class: "as-kinds",
    oncalciteChipGroupSelect: () => { const k = chipGroup.selectedItems[0]?.value ?? "all"; if (k !== options.kind) change({ kind: k }); } }, ...chips);
  const choice = (label, list, now, cls, onPick) => { const s = h("calcite-select", { label, scale: "s", class: cls, oncalciteSelectChange: () => onPick(s.value) }, ...list.map(([value, text]) => h("calcite-option", { value, selected: value === now }, text))); s.title = label; return s; };
  const time = choice(T.TIME, C.TIME.map((d) => [String(d ?? ""), d === null ? T.TIME_ALL : T.TIME_DAYS(d)]), "", "as-time", (v) => change({ days: v === "" ? null : Number(v) }));
  const sort = choice(T.SORT, Object.entries(T.SORTS), "best", "as-sort", (v) => change({ sort: v }));
  const check = (text, checked, cls, onChange) => { const c = h("calcite-checkbox", { scale: "s", checked, oncalciteCheckboxChange: () => onChange(c.checked) }); return { box: c, el: h("calcite-label", { layout: "inline", scale: "s", class: cls }, c, text) }; };
  const only = check(T.ONLY, true, "as-only", (on) => setMap(on));
  const exact = check(T.EXACT, false, "as-exact", (on) => change({ exactOnly: on }));
  let leaveTimer = 0;
  const without = h("calcite-input-text", { scale: "s", placeholder: T.LEAVE_OUT_HINT, label: T.LEAVE_OUT, clearable: true, autocomplete: "off",
    oncalciteInputTextInput: () => { clearTimeout(leaveTimer); leaveTimer = setTimeout(() => { if (without.value !== options.without) change({ without: without.value ?? "" }); }, C.DEBOUNCE_MS); } });
  const more = h("div", { class: "as-more", hidden: true }, exact.el, h("calcite-label", { scale: "s", class: "as-without" }, T.LEAVE_OUT, without));
  const moreButton = h("button", { type: "button", class: "as-link as-more-button", ariaExpanded: "false", onclick: () => { more.hidden = !more.hidden; drawFilters(); } });
  // the controls as the options are: the button's number is of the two filters behind it
  function drawFilters() {
    const n = Number(options.exactOnly) + Number(!!options.without.trim());
    moreButton.textContent = more.hidden ? T.MORE_FILTERS(n) : T.FEWER_FILTERS;
    moreButton.ariaExpanded = String(!more.hidden);
    for (const c of chips) if (c.selected !== (c.value === options.kind)) c.selected = c.value === options.kind;
    if (time.value !== String(options.days ?? "")) time.value = String(options.days ?? "");
    if (sort.value !== options.sort) sort.value = options.sort;
    if (exact.box.checked !== options.exactOnly) exact.box.checked = options.exactOnly;
    if (only.box.checked !== onlyThese) only.box.checked = onlyThese;
    if ((without.value ?? "") !== options.without) without.value = options.without;
  }
  function change(next) { Object.assign(options, next); limits = {}; drawFilters(); run(); }
  const filtered = () => options.kind !== "all" || options.days !== null || options.exactOnly || !!options.without.trim();
  drawFilters();
  const failures = h("div", { class: "as-failures" });
  const note = h("div", { class: "plan-note as-note", role: "status" });
  const list = h("div", { class: "as-list" });
  list.setFocus = () => cardOf(picked)?.querySelector(".as-press").focus({ preventScroll: true }); // a dialog opened from here gives the focus back
  // the row under the box: the last search, while the box is empty; else what the map shows
  const under = h("div", { class: "as-under" });
  const marks = await createSearchMap({ mapEl, notesMap, requests, onHover: (key) => setHover(key), onDouble: (at) => pressMarker(at, { both: true }), onDrawn: () => { if (active) drawUnder(); } });
  const notice = h("div");
  notice.dataset.notice = "";
  const el = h("section", { class: "as", ariaLabel: T.LABEL }, back, notice,
    h("div", { class: "as-head" }, heading, note, chipGroup, h("div", { class: "as-tools" }, time, sort, only.el), moreButton, more, failures), list);

  // ---- reading
  const wantsRequests = () => !!requests && REQUESTS.ENABLED;
  // one layer's rows into its half: everything the first time (or without an edit date), then what was edited since
  async function readInto(into, layer, map, { extra, editDateField, where, points = null }) {
    const oidField = layer.objectIdField;
    const outFields = outFieldsOf(map, (layer.fields ?? []).map((f) => f.name), extra);
    const max = layer.capabilities?.query?.maxRecordCount || 1000;
    const rows = [];
    for (let start = 0; ; start += max) {
      reads++;
      const { features, exceededTransferLimit } = await layer.queryFeatures({ where, outFields, returnGeometry: !!points, ...(points ? { outSpatialReference: { wkid: mapEl.view.spatialReference.wkid } } : {}), orderByFields: [`${oidField} ASC`], start, num: max });
      rows.push(...features.map((f) => f.attributes));
      if (points) for (const { attributes, geometry } of features) if (geometry) points.set(attributes[oidField], [geometry.x, geometry.y]);
      if (!features.length || (features.length < max && !exceededTransferLimit)) break;
    }
    if (gone) return false;
    const r = applyRows(into.rows, rows, { oidField, editDateField, newest: into.newest });
    Object.assign(into, { newest: r.newest, read: true, error: null });
    return r.changed;
  }
  async function readNotes() {
    const state = await notesLayer.ensure();
    if (state.status !== "ready" || !state.layer) throw new Error(state.message || state.status);
    const edit = state.edit ?? {}, layer = state.layer;
    noteMap = noteFields({ oidField: layer.objectIdField, edit });
    return readInto(notesHalf, layer, noteMap, { extra: noteExtras(edit), editDateField: edit.editDateField ?? null,
      where: notesReadWhere({ has: { entryType: !!state.activity, origin: !!state.activity }, editDateField: edit.editDateField, since: notesHalf.newest }) });
  }
  async function readRequests() {
    const layer = requests.layer;
    await layer.load();
    const editDateField = layer.editFieldsInfo?.editDateField ?? null;
    requestMap = requestFields({ oidField: layer.objectIdField });
    return readInto(requestsHalf, layer, requestMap, { extra: [editDateField], editDateField, points, where: requestsReadWhere({ editDateField, since: requestsHalf.newest }) });
  }
  // Both layers, then the index again when a row changed, then the results. One at a time; asked again meanwhile, it
  // reads once more.
  function load() {
    if (gone) return Promise.resolve();
    if (reading) { again = true; return reading; }
    outdated = false;
    reading = (async () => {
      const attempt = (into, fn) => fn().catch((err) => { into.error = err?.message ?? String(err); outdated = true; console.warn("Activity search: a read failed:", into.error); return false; });
      const changed = await perf.tag("activity-search", () => Promise.all([attempt(notesHalf, readNotes), wantsRequests() ? attempt(requestsHalf, readRequests) : false]));
      if (gone) return;
      if ((!index || changed.some(Boolean)) && (notesHalf.read || requestsHalf.read)) {
        index = perf.time("activity-search:index", () => buildIndex(recordsOf({ notes: [...notesHalf.rows.values()], requests: [...requestsHalf.rows.values()], noteMap, requestMap, domains: notesLayer.state.contactDomains ?? {} }), words, C.ENGINE));
        requestRows = new Map([...requestsHalf.rows.values()].map((a) => [String(a[requestMap.id]), a]));
        run();
      } else render();
    })().finally(() => { reading = null; if (again) { again = false; load(); } });
    render();
    return reading;
  }

  // ---- searching
  // "Search again": the search left, or, when it was wiped out letter by letter, the last one of KEEP_CHARS or more
  const KEEP_CHARS = 3;
  let kept = "";
  function drawUnder() {
    if (!active) { fill(under, last ? h("button", { type: "button", class: "as-again", onclick: () => { box.setText(last); box.focus(); } }, h("calcite-icon", { icon: "reset", scale: "s" }), span("", T.AGAIN(last))) : null); return; }
    const all = result?.terms.length ? listed().length : 0, shown = all ? marks.shown() : 0;
    fill(under, all ? h("div", { class: "as-on-map", role: "status" }, span("", T.ON_MAP(shown, all)), marks.canFit ? h("button", { type: "button", class: "as-link as-zoom-all", onclick: () => marks.fitAll() }, T.ZOOM_ALL) : null) : null);
  }
  function typed(value) {
    clearTimeout(timer);
    clearTimeout(missTimer);
    if (!String(value ?? "").startsWith(text)) noteMiss(); // still being typed: not left standing
    if (active && !value.trim()) last = text.trim().length >= KEEP_CHARS ? text.trim() : kept || text.trim();
    text = String(value ?? "");
    setActive(text.trim() !== "");
    if (!active) return;
    timer = setTimeout(() => { limits = {}; partialOpen = null; placeNotes.clear(); run({ typing: true }); }, C.DEBOUNCE_MS);
  }
  function setActive(on) {
    if (on === active) return;
    active = on;
    if (!on) {
      for (const t of [timer, mapTimer, leaveTimer]) clearTimeout(t);
      result = null; sections = sectionsOf(null); picked = null; hover = null; picking = 0; filteredOut = false;
      Object.assign(options, NO_FILTERS, { sort: "best" });
      onlyThese = true; more.hidden = true;
      drawFilters();
      syncMap();
      fill(list); fill(note);
      uncoverSidebar();
      return;
    }
    kept = "";
    drawUnder();
    coverSidebar(el, { width: C.WIDTH, leave: () => close() });
    render();
    syncPicked();
  }
  // Leaving, by any way (the bar, the box's own clear, Esc, another mode, a block asked for by name): the sidebar and the
  // map's filters come back as they were. close() empties the box too; a switch to another mode keeps its text.
  function leave() { if (active) typed(""); }
  function close() { box.setText(""); }
  const find = (o) => search(index, leaveOut(text, o.without), { kinds: o.kind === "all" ? null : [o.kind], exactOnly: o.exactOnly, sort: o.sort, from: sinceDays(o.days), limit: Infinity });
  function run({ typing = false } = {}) {
    clearTimeout(timer);
    if (!active || !index) { render(); return; }
    result = perf.time("activity-search:search", () => find(options));
    sections = sectionsOf(result);
    filteredOut = filtered() && !sections.matches.length && !sections.related.length && result.terms.length > 0 && sectionsOf(find({ ...NO_FILTERS, sort: "best" })).matches.length > 0;
    if (text.trim().length >= KEEP_CHARS) kept = text.trim();
    render();
    clearTimeout(mapTimer);
    mapTimer = setTimeout(() => syncMap({ fit: typing }), typing ? C.MAP_DELAY_MS : 0);
    clearTimeout(missTimer);
    if (!sections.matches.length) missTimer = setTimeout(noteMiss, C.MISS_AFTER_MS);
  }
  // a search with no match that was left standing, for misses(): in memory, on request only
  function noteMiss() {
    clearTimeout(missTimer);
    const asked = text.trim();
    if (!active || !result?.terms.length || sections.matches.length || misses.includes(asked)) return;
    if (filtered()) return; // left out by a filter, not by the words
    misses = [...misses, asked].slice(-C.MISSES_KEPT);
  }

  // ---- Only these on the map. fit: while typing, the map moves when none of the matches is in view
  let mapTimer = 0, onMapNow = "";
  const isOpen = (name) => name !== "partial" || (partialOpen ?? !(sections.matches.length || sections.related.length));
  function syncMap({ fit = false } = {}) {
    clearTimeout(mapTimer);
    const searching = active && !!result?.terms.length; // only words like "the" so far: no search yet
    const shown = searching ? placesOf(listed(), noteMap) : [];
    const places = searching ? mapPlaces(shown) : null;
    const now = JSON.stringify(places && [onlyThese, [...places.entries], places.requests]);
    if (now !== onMapNow) { // the same places: nothing to draw again
      onMapNow = now;
      logFilters?.setSearch(places ? places.entries : null, { only: onlyThese });
      if (wantsRequests()) requests.setSearch(places ? places.requests : null, { only: onlyThese });
    }
    marks.setPlaces(active ? shown.map((p) => ({ ...p, request: p.request === null ? null : requestPlace(p.request) })) : null, { fit });
    marks.mark({ picked, hover });
    if (!shown.length) drawUnder(); // else when they are drawn
  }
  const requestPlace = (id) => { const oid = requestRows.get(id)?.[requestMap.oid] ?? null; return { oid, point: points.get(oid) ?? null }; };
  function setMap(on) {
    if (on === onlyThese) return;
    onlyThese = on;
    drawFilters();
    syncMap();
  }

  // ---- a place: its feature, and the two presses
  const F = NOTES.FIELDS, SOURCE = REQUESTS.SOURCE_KEY;
  const placeOf = (key) => result?.groups.find((g) => g.key === key) ?? null;
  const requestId = (g) => (g.key.startsWith(`${SOURCE}|`) ? g.key.slice(SOURCE.length + 1) : null);
  const listed = () => Object.entries(sections).flatMap(([name, groups]) => (isOpen(name) ? groups : []));
  // the feature a place is on, { layer, oid }, or null
  async function featureOf(g) {
    const id = requestId(g);
    if (id === null) return notesMap ? notesMap.findFeature(entryTarget(g.hits[0].doc, noteMap)) : null;
    if (!requests) return null;
    const oid = requestRows.get(id)?.[requestMap.oid] ?? await requests.oidOf(id);
    return oid === null ? null : { layer: requests.layer, oid };
  }
  const failed = (what, err) => { console.warn(`Activity search: couldn't ${what} a result:`, err?.message ?? String(err)); return null; };
  function say(key, note) {
    if (note) placeNotes.set(key, note); else if (!placeNotes.delete(key)) return;
    repaint(key);
  }
  // The first press: the feature is selected as any map selection, its marker marked, the result shown whole. The map
  // moves only when the place isn't in view, and never its scale. The next press on it opens it.
  let picking = 0;
  async function pick(key) {
    const mine = ++picking, g = placeOf(key);
    if (!g) return;
    noteMiss();
    setPicked(key);
    const f = await featureOf(g).catch((err) => failed("find", err));
    if (mine !== picking || !active) return;
    const geometry = f && await panel.selectFeature(f.layer, f.oid, { origin: "click" }).catch((err) => failed("select", err));
    if (mine !== picking) return;
    picking = 0;
    say(key, f ? null : T.NOT_FOUND);
    if (!f || !active) return;
    const at = marks?.markersOf(key).map((m) => m.point) ?? [];
    if (at.length ? !marks.inView(at) : geometry && !mapEl.view.extent?.intersects(geometry)) marks?.pan(at[0] ?? geometry.extent?.center ?? geometry);
  }
  // Open it: the dialog at one record (id), else at the best match; the map stays as it is
  async function openPlace(key, id = null) {
    const g = placeOf(key);
    if (!g) return;
    noteMiss();
    const hit = g.hits.find((h) => h.doc.id === id) ?? g.hits[0], request = requestId(g), entry = hit.doc.kind === "request" ? null : entryTarget(hit.doc, noteMap);
    const res = await (async () => {
      if (request === null) return notesMap ? notesMap.openEntry(entry, { zoom: false, from: list }) : null;
      const f = await featureOf(g);
      return f && requests.open(f.oid, { entry: entry?.objectId ?? null, zoom: false, from: list });
    })().catch((err) => failed("open", err));
    say(key, res?.ok ? null : T.NOT_FOUND);
  }
  const press = (key, id = null) => (picked === key ? openPlace(key, id) : pick(key));
  function setPicked(key) {
    if (key === picked) return;
    const was = picked;
    picked = key;
    repaint(was);
    repaint(key);
    marks?.mark({ picked });
  }
  function setHover(key) {
    if (key === hover) return;
    hover = key;
    for (const el of list.querySelectorAll(".as-place")) el.classList.toggle("pointed", el.dataset.key === key);
    marks?.mark({ hover });
  }
  // The selected result is the one whose feature is selected, however it was: the map, the pager, another part of Atlas
  let synced = 0;
  async function syncPicked() {
    const mine = ++synced;
    if (!active || picking) return;
    const f = panel.selectedFeature();
    if (outside !== `${f?.layer?.id}|${f?.oid}`) outside = null;
    const oid = f && f.layer === requests?.layer ? f.oid : null;
    const row = oid === null ? null : requestsHalf.rows.get(oid);
    const target = !f ? null : row ? { layerKey: SOURCE, idValue: row[requestMap.id] } : await notes.selectedTarget().catch(() => null);
    if (mine !== synced || picking || !active) return;
    const key = target ? `${target.layerKey}|${target.idValue}` : null;
    if (key === picked) return;
    setPicked(key);
    if (key) reveal(key);
  }
  // bring a place's result into the list's view (more of its section shown, if it has to be)
  function reveal(key) {
    for (const [name, groups] of Object.entries(sections)) {
      const at = groups.findIndex((g) => g.key === key);
      if (at < 0 || !isOpen(name)) continue;
      if (at >= (limits[name] ?? C.PLACES_PER_PAGE)) { limits[name] = at + 1; render(); }
    }
    cardOf(key)?.scrollIntoView({ block: "nearest" });
  }
  // A marker pressed during a search: its result's press; one without a result the same way (it selects, then opens). A
  // request's first press is left to the map, which selects it and pages what else is there. both: a double-click.
  let outside = null; // the marker without a result pressed last, "layerKey|object id"
  async function pressMarker(screenPoint, { both = false } = {}) {
    if (!active) return false;
    const m = await marks.at(screenPoint);
    if (!m || !active) return false;
    const layer = m.badge ? m.badge.layer : requests.layer, oid = m.badge ? m.badge.featureOid : m.request;
    const request = m.badge ? null : requestsHalf.rows.get(oid);
    const key = m.badge ? marks.keyOf(m.badge) : request ? `${SOURCE}|${request[requestMap.id]}` : null;
    if (key && listed().some((g) => g.key === key)) {
      if (both || picked === key) { if (picked !== key) pick(key); openPlace(key); }
      else if (m.badge) pick(key);
      else return false;
      reveal(key);
      return true;
    }
    const now = panel.selectedFeature(), id = `${layer.id}|${oid}`;
    if (both || outside === id || (now?.layer === layer && now.oid === oid)) {
      outside = id;
      (m.badge ? notesMap.openBadge(m.badge, { from: list }) : requests.open(oid, { zoom: false, from: list })).catch((err) => failed("open", err));
      return true;
    }
    outside = id;
    if (!m.badge) return false;
    panel.selectFeature(layer, oid, { origin: "click" }).catch((err) => failed("select", err));
    return true;
  }

  // ---- drawing (text only: every value through textContent)
  const span = (cls, value) => { const s = h("span", { class: cls }); s.textContent = value ?? ""; return s; };
  const partsOf = (parts) => parts.map((p) => { const s = document.createElement(p.hit ? "mark" : "span"); s.textContent = p.text; return s; });
  const dayFormat = new Intl.DateTimeFormat(undefined, NOTES.ACTIVITY_BLOCK.DAY_FORMAT);

  function row(hit) {
    const { doc } = hit, a = doc.data, kind = doc.kind;
    const who = kind === "request" ? a[requestMap.status] : (kind === "email" ? a[F.EMAIL_FROM_NAME] : null) || a[F.AUTHOR_NAME] || a[notesLayer.state.edit?.creatorField];
    const label = (field) => (field === "caller" ? (kind === "request" ? T.FROM : T.CALLER) : T.ALSO[field] ?? field);
    const el = h("span", { class: "as-row" },
      h("span", { class: "as-row-head" }, h("calcite-icon", { icon: kind === "contact" ? methodIcon(a[F.CONTACT.METHOD]) : C.ICONS[kind], scale: "s", textLabel: T.KINDS[kind] }),
        span("as-date", Number.isFinite(doc.date) ? dayFormat.format(doc.date) : ""), span("as-who", who)),
      ...hit.also.map((x) => h("span", { class: `as-also as-also-${x.field}` }, span("as-also-label", T.FIELD(label(x.field))), ...partsOf(x.parts))),
      hit.snippet.length ? h("span", { class: "as-snippet" }, ...partsOf(hit.snippet)) : null);
    el.dataset.id = doc.id;
    return el;
  }
  const link = (label, onclick, cls = "") => { const b = h("button", { type: "button", class: `table-link ${cls}`.trim(), onclick }); b.textContent = label; return b; };
  // the notes, contacts and emails on a place, whatever the search
  const notesOn = (g) => [...notesHalf.rows.values()].filter((a) => `${a[F.SOURCE_LAYER]}|${a[F.SOURCE_ID]}` === g.key && a[F.STATUS] === NOTES.STATUS.ACTIVE).length;
  // One result: a button (press) with the place and its best records; the selected one has every matching record and,
  // under it, the button that opens it.
  function place(g) {
    const on = picked === g.key, id = requestId(g), shown = on ? g.hits : g.hits.slice(0, C.HITS_PER_PLACE);
    const button = h("button", { type: "button", class: "as-press", ariaPressed: String(on), onclick: (ev) => press(g.key, ev.target.closest("[data-id]")?.dataset.id ?? null) },
      h("span", { class: "as-place-head" }, span("as-place-name", g.label || g.key.slice(g.key.indexOf("|") + 1) || T.NO_PLACE), span("as-where", id === null ? "" : requestRows.get(id)?.[requestMap.location])),
      ...shown.map(row), g.hits.length > shown.length ? span("as-more-here", T.MORE_HERE(g.hits.length - shown.length)) : null);
    const el = h("div", { class: `as-place${on ? " picked" : ""}${hover === g.key ? " pointed" : ""}` }, button,
      placeNotes.has(g.key) ? span("as-place-note", placeNotes.get(g.key)) : null,
      on ? h("div", { class: "as-open" }, h("calcite-button", { scale: "s", onclick: () => openPlace(g.key) }, id === null ? T.OPEN_NOTES(notesOn(g)) : T.OPEN_REQUEST)) : null);
    el.dataset.key = g.key;
    return el;
  }
  const cardOf = (key) => (key === null ? null : [...list.querySelectorAll(".as-place")].find((el) => el.dataset.key === key) ?? null);
  // one result drawn again, where it is, with the focus kept
  function repaint(key) {
    const el = cardOf(key), g = el && placeOf(key);
    if (!g) return;
    const had = el.contains(document.activeElement), next = place(g);
    el.replaceWith(next);
    if (had) next.querySelector(".as-press").focus({ preventScroll: true });
  }
  function section(name, groups) {
    const limit = limits[name] ?? C.PLACES_PER_PAGE;
    return [...groups.slice(0, limit).map(place),
      groups.length > limit ? h("calcite-button", { appearance: "outline", scale: "s", width: "full", class: "as-more-places", onclick: () => { limits[name] = limit + C.PLACES_PER_PAGE; render({ focus: groups[limit].key }); } }, T.MORE_PLACES) : null];
  }
  // the last section: quiet, opened and closed by its own line
  function partialSection(groups) {
    if (!groups.length) return [];
    const on = isOpen("partial");
    const head = h("button", { type: "button", class: "as-fold", ariaExpanded: String(on), onclick: () => { partialOpen = !on; render({ focus: "partial" }); syncMap(); } },
      h("calcite-icon", { icon: on ? "chevron-down" : "chevron-right", scale: "s" }), span("", on ? T.PARTIAL_HIDE : T.PARTIAL_SHOW(groups.length)));
    head.dataset.key = "partial";
    return [head, ...(on ? section("partial", groups) : [])];
  }
  function failure(message) {
    return h("div", { class: "plan-note ws-note-bad as-failure" }, span("", message), " ", link(T.RETRY, () => load(), "as-retry"));
  }
  // focus: the key of the place (or the section) to focus after drawing; else the one that had it keeps it
  function render({ focus = null } = {}) {
    if (!active) return;
    heading.textContent = T.HEADING(text.trim());
    const had = focus ?? (list.contains(document.activeElement) ? document.activeElement.closest("[data-key]")?.dataset.key ?? null : null);
    fill(failures, ...[[notesHalf, T.FAILED_NOTES], [requestsHalf, T.FAILED_REQUESTS]].filter(([x]) => x.error).map(([x, say]) => failure((x.read ? T.FAILED_NEW : say)(x.error))));
    const counts = result?.counts ?? {}, all = Object.values(counts).reduce((s, n) => s + n, 0);
    for (const c of chips) c.textContent = result ? T.KIND(T.KINDS[c.value], c.value === "all" ? all : counts[c.value] ?? 0) : T.KINDS[c.value];
    if (!index) { fill(note, reading ? T.LOADING : null); fill(list); return; }
    const { matches, related, partial } = sections, corrected = (result?.corrected ?? []).map((c) => c.to);
    const lines = !result?.terms.length ? [] : [
      filteredOut ? [`${T.FILTERED_OUT} `, link(T.REMOVE_FILTERS, () => change(NO_FILTERS), "as-link as-remove-filters")] : matches.length ? null : `${T.NOTHING} ${T.NOT_SEARCHED}`,
      matches.length || related.length ? T.PLACES(matches.length, related.length) : null, corrected.length ? T.CORRECTED(corrected) : null];
    fill(note, ...lines.filter(Boolean).map((line) => h("div", {}, ...[line].flat())));
    fill(list, section("matches", matches), related.length ? h("h3", { class: "as-title" }, T.RELATED) : null, section("related", related), partialSection(partial));
    if (had) (cardOf(had)?.querySelector(".as-press") ?? list.querySelector(`.as-fold[data-key="${CSS.escape(had)}"]`))?.focus({ preventScroll: focus === null });
  }

  // ---- the pointer and the keyboard. Down from the box to the first result, Up and Down between them, Up from the first
  // back to the box; Enter presses the result (in the box: the first one); Esc leaves, from the box and the results
  list.addEventListener("pointerover", (ev) => setHover(ev.target.closest(".as-place")?.dataset.key ?? null));
  list.addEventListener("pointerleave", () => setHover(null));
  const stops = () => [...list.querySelectorAll(".as-press, .as-fold")];
  const goTo = (stop) => { stop.focus(); stop.scrollIntoView({ block: "nearest" }); setHover(stop.closest(".as-place")?.dataset.key ?? null); };
  const took = (ev) => { ev.preventDefault(); ev.stopPropagation(); return true; };
  function boxKey(ev) {
    if (!active) return false;
    if (ev.key === "Escape") { close(); return took(ev); }
    if (ev.key === "Enter") { if (index) { run(); const first = listed()[0]; if (first) press(first.key); } return took(ev); }
    if (ev.key === "ArrowDown") { const first = stops()[0]; if (first) goTo(first); return took(ev); }
    return false;
  }
  el.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") { close(); box.focus(); took(ev); return; }
    const all = stops(), at = all.indexOf(document.activeElement);
    if (at < 0 || (ev.key !== "ArrowDown" && ev.key !== "ArrowUp")) return;
    ev.preventDefault();
    const next = all[at + (ev.key === "ArrowDown" ? 1 : -1)];
    if (next) goTo(next);
    else if (ev.key === "ArrowUp") box.focus();
  });

  // ---- staying current: something was added or changed in this browser (read now while the search is in use, else at its
  // next use), and the follow-ups' poll while the results are open
  const use = () => { if (outdated || !index) load(); };
  notes.onChanged(() => { outdated = true; if (index && active) load(); });
  panel.onSelectionChange(syncPicked);
  notes.setEntryHint(() => { const hit = active && picked ? placeOf(picked)?.hits[0] : null; return hit && hit.doc.kind !== "request" ? hit.doc.data[noteMap.oid] : null; });
  mapSelect.setFirst({ click: pressMarker, esc: () => { if (!active) return false; close(); return true; } });
  followups?.onRefresh?.(() => { if (index && active) load(); });

  // ---- the search control's Activity mode
  box.addMode("activity", { live: true, el: under, handOff: T.HAND_OFF, typed: (value) => { if (value.trim()) use(); typed(value); }, focused: use, key: boxKey, leave });

  return {
    leave, setMap,
    get active() { return active; },
    get onMap() { return active && onlyThese; },
    // sign-out: nothing typed or read stays
    stop() {
      close();
      gone = true;
      clearTimeout(missTimer);
      last = ""; kept = ""; drawUnder(); points.clear(); requestRows.clear();
      index = null; result = null; misses = []; notesHalf = half(); requestsHalf = half();
    },
    // viewer.activitySearch, for finding the words to teach it: explain("text") prints the subjects a search was read
    // as, never its other words; misses() lists this session's searches without a match. Both stay in memory.
    api: {
      explain(asked) { console.info(readAs(parseQuery(index ?? buildIndex([], words, C.ENGINE), asked, { exactOnly: options.exactOnly }))); },
      misses: () => [...misses],
      get state() { return { read: !!index, reads, notes: notesHalf.rows.size, requests: requestsHalf.rows.size, records: index?.rows.length ?? 0, active, onMap: active && onlyThese }; },
    },
  };
}

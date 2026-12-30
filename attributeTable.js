import { perf } from "./perf.js";
import { SELECTION, TABLE } from "./config.js";
import { h } from "./dom.js";
import { tableColumns } from "./tableModel.js";
import { autoWidth, clampWidth, columnPrefs, popupFieldInfos, resolveColumns } from "./tableColumns.js";
import { andWhere, cellDisplay, footerText, nextSort, orderByFields, quickSearchWhere, stableLayerKey, tsv } from "./tableGridLogic.js";
import { clickRow, emptySelection, layerOrder, notShownCount, panelList, rangeTo, selectAll, setActive, toggleRow } from "./tableSelection.js";
import { activeItem } from "./selectionStore.js";
import { cssColor } from "./themeLogic.js";
import { createLayerBackend, createTableSource } from "./tableSource.js";
import { createTablePane, tableHide } from "./tablePane.js";
import { createTableGrid } from "./tableGrid.js";
import { createTableStats } from "./tableStatsView.js";
import { valueWhere } from "./tableStats.js";
import { combinedWhere, layerFilter } from "./layerFilter.js";
import { canOpenTable } from "./layerTools.js";
import { createColumnChooser } from "./tableChooser.js";
import { exportTable } from "./tableExport.js";
import { layerVisibility, visibleInMap } from "./popupSelection.js";
import { setupTableMap } from "./tableMap.js";
import { toast } from "./toast.js";
import { setStatus } from "./ui.js";

// The attribute table (section 50): an "Open table" action in the Layers list opens a layer's attributes in a tab of a
// pane docked under the map (tablePane.js). Read only. One tab per layer; each tab keeps its own sort, filters,
// selection and scroll for the session (nothing about open tabs is saved). Rows come from tableSource.js (the ordered id
// list, then pages by id), columns from tableColumns.js (the user's changes, the Map Viewer setup, the pop-up's fields
// or all fields), cells from tableModel.js (the What's in this parcel table's rules).
//
// opts: { mapEl, panel, parcel, layerList (setupLayerList's return: setOpenTable), extraLayers () => [layers whose edits
// also refresh a tab of the same service] }
export async function setupAttributeTable({ mapEl, panel, parcel = null, layerList = null, extraLayers = () => [] }) {
  if (!TABLE.ENABLED) return null;
  const T = TABLE.TEXT;
  const map = mapEl.map;
  // the app's one selection (selection.js): a tab shows its layer's part and changes only that part
  const store = panel.selection.store;
  function selOf(key) { // a tab's view of the store, as a tableSelection.js state
    const st = store.state, ids = new Set();
    for (const it of st.items) if (it.layerKey === key) ids.add(it.oid);
    const a = activeItem(st);
    return { ids, anchor: st.anchors[key] ?? null, active: a && a.layerKey === key ? a.oid : null };
  }
  const requests = { ids: 0, idPage: 0, orderCheck: 0, rows: 0 }; // queries sent this session (viewer.table.requests)
  const tabs = [];
  let active = -1;

  const view = mapEl.view;
  const reactiveUtils = await $arcgis.import("@arcgis/core/core/reactiveUtils.js");
  const tableMap = await setupTableMap({ mapEl, selection: panel.selection });
  const countRequest = (kind) => { requests[kind] = (requests[kind] ?? 0) + 1; };
  tableMap.setOnRequest(countRequest);
  const pane = createTablePane({ mapEl, onCloseAll: () => closeAll(true), onStateChange: () => redraw() });

  // ---- the body: grid (with its loading / empty / error states) and footer
  const stateEl = h("div", { class: "table-state", hidden: true, role: "status" });
  const grid = createTableGrid({
    onRetry: (i) => { current()?.source.retry(i); },
    onRow: (e, i, oid, part) => rowClicked(e, oid, part),
    onSelectAll: () => toggleAll(),
    onHeader: (e, field) => sortBy(field, e.shiftKey),
    onResizeStart: (e, field) => resizeStart(e, field),
    onFit: (field) => fitColumn(field),
    onHover: (oid) => hovered(oid),
    onContext: (e, i, oid, field) => openMenu(oid, field, { x: e.clientX, y: e.clientY }),
    onKey: (e) => gridKey(e),
    onHeaderMenu: (e, field, cell) => headerMenu(field, cell),
    onHeadRendered: () => stats?.reanchor((f) => grid.headCell(f)),
  });
  const gridWrap = h("div", { class: "table-grid-wrap" }, grid.el, stateEl);
  // the field stats (section 70): a column's menu, "Show stats", and its popover (inside the pane, for its Esc rule)
  const stats = createTableStats({
    host: pane.el, countRequest,
    onFilter: (tab, column, value, label) => addValueFilter(tab, column, value, label),
    // a range from the distribution curve (section 73): the same kind of value filter, so Filter map takes it to the map
    onRange: (tab, column, range) => setValueFilter(tab, { field: column.name, where: range.where, text: range.text, range: { op: range.op, a: range.a, b: range.b } }),
    rangeOf: (tab, field) => tab.valueFilters.find((v) => v.field === field && v.range)?.range ?? null,
    onChange: () => grid.markStats(),
    onFocusBack: (field) => { const i = current()?.columns.findIndex((c) => c.name === field) ?? -1; if (i >= 0) grid.setFocus(-1, i + 1); },
  });
  function headerMenu(field, cell) {
    const tab = current();
    const column = tab?.columns.find((c) => c.name === field);
    if (!column) return;
    if (stats.menuOpen) { stats.closeMenu(); return; }
    const back = () => { const i = tab.columns.indexOf(column); grid.setFocus(-1, i + 1); };
    stats.openMenu(cell, { onShow: () => stats.open(tab, column, { ...statsContext(tab, field), anchor: grid.headCell(field) ?? cell }), onBack: back });
  }
  // the active row's bar and tint (section 61): wider and stronger than the other selected rows
  grid.el.style.setProperty("--tgrid-active-bar", `${SELECTION.ACTIVE.ROW_BAR_PX}px`);
  if (SELECTION.ACTIVE.ROW_TINT) grid.el.style.setProperty("--tgrid-active-tint", cssColor(SELECTION.ACTIVE.ROW_TINT));
  const footEl = h("div", { class: "table-foot", ariaLive: "polite" });
  // a download in progress: "Preparing 400 of 1,204" and Cancel, over the footer
  const progressText = h("span", {});
  const progressEl = h("div", { class: "table-progress", hidden: true, role: "status" },
    h("calcite-loader", { inline: true, scale: "s", label: T.DOWNLOAD }), progressText,
    h("button", { type: "button", class: "table-link", onclick: () => exporting?.abort() }, T.CANCEL));

  // ---- the toolbar (the active tab's): quick search, selection, Map extent, Columns, Download, More; then the filter chips
  const tip = (el, text) => { el.title = text; el.label = text; el.text = text; return el; };
  const searchBox = h("calcite-input-text", { class: "table-search", scale: "s", icon: "search", clearable: true, placeholder: T.SEARCH, label: T.SEARCH,
    oncalciteInputTextInput: () => searchTyped(), onkeydown: (e) => { if (e.key === "Escape" && searchBox.value) { e.stopPropagation(); e.preventDefault(); searchBox.value = ""; searchTyped(true); } } });
  const countChip = h("calcite-chip", { class: "table-count", scale: "s", hidden: true, icon: "check-square" });
  const zoomBtn = tip(h("calcite-action", { icon: "zoom-to-object", scale: "s", onclick: () => { const t = current(); if (t?.sel.ids.size) zoomTo(t, panelList(t.sel, t.source.ids)); } }), T.ZOOM_SELECTED);
  const onlyBtn = tip(h("calcite-action", { icon: "selection-filter", scale: "s", onclick: () => setFilter("selectedOnly", !current()?.filters.selectedOnly) }), T.SELECTED_ONLY);
  const clearBtn = tip(h("calcite-action", { icon: "selection-x", scale: "s", onclick: () => { const t = current(); if (t) store.clearLayer(t.key, { origin: "table" }); } }), T.CLEAR_SELECTION);
  const extentBtn = tip(h("calcite-action", { icon: "extent", scale: "s", onclick: () => setFilter("extent", !current()?.filters.extent) }), T.MAP_EXTENT_TIP);
  // Filter map (section 73): one setting for every tab, saved per browser
  const FM = TABLE.FILTER_MAP;
  let filterMap = (() => { try { const v = localStorage.getItem(FM.STORAGE_KEY); return v === null ? FM.DEFAULT : v === "1"; } catch { return FM.DEFAULT; } })();
  const mapBtn = h("calcite-action", { icon: "map", scale: "s", text: FM.TEXT.TOGGLE, label: FM.TEXT.TOGGLE, onclick: () => setFilterMap(!filterMap) });
  const columnsBtn = tip(h("calcite-action", { icon: "column-settings", scale: "s", onclick: () => { const t = current(); if (!t) return; closeMenus(chooser); chooser.toggle(t); } }), T.COLUMNS);
  // More: row height, stripes, hover emphasis, reset columns. It stays open while you pick (closeOnSelectDisabled).
  // Calcite fires calciteDropdownItemSelect before it toggles the item's own check, so the checks are set again
  // from the saved preferences once it has (otherwise a check set here is flipped straight back).
  const menuItem = (label, onSelect, extra = {}) => h("calcite-dropdown-item", { oncalciteDropdownItemSelect: () => { onSelect(); setTimeout(syncMenu); }, ...extra }, label);
  const compactItem = menuItem(T.COMPACT, () => setPref("density", "compact"));
  const comfortableItem = menuItem(T.COMFORTABLE, () => setPref("density", "comfortable"));
  const stripesItem = menuItem(T.STRIPES, () => setPref("stripes", !prefs.stripes));
  const hoverItem = menuItem(T.HOVER, () => setPref("hover", !prefs.hover));
  const freezeItem = menuItem(T.FREEZE, () => setPref("freeze", !prefs.freeze));
  const moreBtn = tip(h("calcite-action", { icon: "ellipsis", scale: "s" }), T.MORE);
  const moreMenu = h("calcite-dropdown", { scale: "s", placement: "top-end", overlayPositioning: "fixed", referenceElement: moreBtn, widthScale: "m", closeOnSelectDisabled: true },
    h("calcite-dropdown-group", { groupTitle: T.DENSITY, selectionMode: "single" }, compactItem, comfortableItem),
    h("calcite-dropdown-group", { selectionMode: "multiple" }, stripesItem, hoverItem, freezeItem),
    h("calcite-dropdown-group", { selectionMode: "none" }, menuItem(T.RESET_COLUMNS, () => resetColumns())));
  // (the dropdown opens and closes itself from its referenceElement; a click handler toggling `open` as well undid it)
  function syncMenu() {
    compactItem.selected = prefs.density === "compact";
    comfortableItem.selected = prefs.density === "comfortable";
    stripesItem.selected = prefs.stripes;
    hoverItem.selected = prefs.hover;
    freezeItem.selected = prefs.freeze;
  }
  // Download: CSV or Excel, all matching rows or the selected ones (tableExport.js)
  const downloadBtn = tip(h("calcite-action", { icon: "download", scale: "s" }), T.DOWNLOAD);
  const dlItem = (label, format, which) => menuItem(label, () => download(format, which));
  const csvSelItem = dlItem(T.CSV_SELECTED, "csv", "selected"), xlsxSelItem = dlItem(T.XLSX_SELECTED, "xlsx", "selected");
  const downloadMenu = h("calcite-dropdown", { scale: "s", placement: "top-end", overlayPositioning: "fixed", referenceElement: downloadBtn, widthScale: "m" },
    h("calcite-dropdown-group", { selectionMode: "none" }, dlItem(T.CSV_ALL, "csv", "all"), csvSelItem, dlItem(T.XLSX_ALL, "xlsx", "all"), xlsxSelItem));
  downloadMenu.addEventListener("calciteDropdownBeforeOpen", () => {
    csvSelItem.disabled = xlsxSelItem.disabled = !current()?.sel.ids.size;
  });
  // One toolbar menu open at a time (Columns, Download, More). A dropdown with a referenceElement doesn't close itself
  // on an outside click or when another dropdown opens (Calcite 5.1 skips both for it), so it's done here.
  const dropdowns = [downloadMenu, moreMenu];
  function closeMenus(keep) {
    for (const d of dropdowns) if (d !== keep && d.open) d.open = false;
    if (keep !== chooser) chooser.hide();
  }
  for (const d of dropdowns) d.addEventListener("calciteDropdownBeforeOpen", () => closeMenus(d));
  document.addEventListener("pointerdown", (e) => {
    const path = e.composedPath();
    for (const d of dropdowns) if (d.open && !path.includes(d) && !path.includes(d.referenceElement)) d.open = false;
  }, true);
  const toolsEnd = h("div", { class: "table-tools-end" }, columnsBtn, downloadBtn, downloadMenu, moreBtn, moreMenu);
  const toolbar = h("div", { class: "table-toolbar", role: "toolbar", ariaLabel: T.PANE_LABEL },
    searchBox, h("div", { class: "table-tool-group" }, countChip, zoomBtn, onlyBtn, clearBtn), h("div", { class: "table-tool-group" }, extentBtn, mapBtn), toolsEnd);
  const chipsEl = h("div", { class: "table-chips", hidden: true });
  pane.body.append(toolbar, chipsEl, gridWrap, progressEl, footEl);
  const chooser = createColumnChooser({
    anchor: columnsBtn,
    onChange: (cols) => { const t = current(); if (t) setColumns(t, cols); },
    onReset: () => resetColumns(),
    onFreeze: (on) => setPref("freeze", on),
    getFreeze: () => prefs.freeze,
  });

  const current = () => tabs[active] ?? null;
  // view preferences, per browser (TABLE.PREFS_KEY): row height, stripes, hover emphasis, freezing the first column
  const prefs = { density: TABLE.DEFAULT_DENSITY, stripes: TABLE.STRIPES, hover: TABLE.HOVER.ENABLED, freeze: TABLE.COL.FREEZE_FIRST };
  try {
    const saved = JSON.parse(localStorage.getItem(TABLE.PREFS_KEY) ?? "null");
    if (saved && typeof saved === "object") {
      if (saved.density in TABLE.ROW_HEIGHT) prefs.density = saved.density;
      for (const k of ["stripes", "hover", "freeze"]) if (typeof saved[k] === "boolean") prefs[k] = saved[k];
    }
  } catch { /* the defaults */ }
  function setPref(key, value) {
    prefs[key] = value;
    try { localStorage.setItem(TABLE.PREFS_KEY, JSON.stringify(prefs)); } catch { /* applies for this visit */ }
    const tab = current();
    if (!tab) return;
    if (key === "density") {
      const first = Math.floor(grid.scroll.top / grid.model.rowHeight);
      grid.setModel(modelFor(tab), { scrollTop: first * rowHeight(), scrollLeft: grid.scroll.left });
    } else if (key === "hover") { if (!value) tableMap.setHover(null, null); }
    else grid.setModel(modelFor(tab), { keepScroll: true });
    syncMenu();
    chooser.refresh(tab);
  }
  syncMenu();
  const rowHeight = () => TABLE.ROW_HEIGHT[prefs.density] ?? TABLE.ROW_HEIGHT.compact;

  // ---- column setup for a layer
  function loadUserPrefs(key) {
    try { return JSON.parse(localStorage.getItem(TABLE.COL.STORAGE_KEY) ?? "{}")?.[key] ?? null; } catch { return null; }
  }
  function saveUserPrefs(key, value) {
    try {
      const all = JSON.parse(localStorage.getItem(TABLE.COL.STORAGE_KEY) ?? "{}") ?? {};
      if (value) all[key] = value; else delete all[key];
      localStorage.setItem(TABLE.COL.STORAGE_KEY, JSON.stringify(all));
    } catch { /* not saved: the change still applies now */ }
  }
  function columnsFor(tab) {
    const layer = tab.layer;
    const resolved = resolveColumns({
      fields: layer.fields,
      userPrefs: loadUserPrefs(tab.key),
      tableInfo: layer.attributeTableTemplate ?? null,
      popupFieldInfos: popupFieldInfos(layer.popupTemplate),
      objectIdField: layer.objectIdField,
      editFieldsInfo: layer.editFieldsInfo ?? null,
      overrides: TABLE.LAYERS[tab.key] ?? null,
    });
    if (resolved.dropped === "stale") { saveUserPrefs(tab.key, null); tab.notice = T.SHARED_CHANGED; }
    if (resolved.dropped === "bad") saveUserPrefs(tab.key, null);
    tab.resolved = resolved;
    tab.defaultSort = resolved.sort;
  }
  // The visible columns with their cell rules (tableModel.tableColumns) and widths.
  // A TABLE.LAYERS override's `freeze` field goes first (unless the user ordered the columns themselves).
  function visibleColumns(tab) {
    const out = tab.resolved.columns.filter((c) => c.visible && tab.meta.has(c.field)).map((c) => {
      const m = tab.meta.get(c.field);
      const hint = m.domain?.type === "coded-value" ? T.TYPE.coded : T.TYPE[m.kind] ?? T.TYPE.text;
      return { ...m, hint, width: c.width ?? tab.autoWidths.get(c.field) ?? TABLE.COL.DEFAULT_PX };
    });
    const f = tab.resolved.freeze;
    if (f && tab.resolved.source !== "user") {
      const i = out.findIndex((c) => c.name === f);
      if (i > 0) out.unshift(...out.splice(i, 1));
    }
    return out;
  }

  // ---- the user's column changes (chooser, resize): saved per layer with the fingerprint of the setup they change
  function setColumns(tab, columns, { save = true } = {}) {
    tab.resolved = { ...tab.resolved, columns, source: "user" };
    tab.notice = null;
    if (save) saveUserPrefs(tab.key, columnPrefs(columns, tab.resolved.fingerprint));
    applyColumns(tab);
  }
  function resetColumns(tab = current()) {
    if (!tab) return;
    saveUserPrefs(tab.key, null);
    tab.notice = null;
    tab.autoWidths.clear();
    columnsFor(tab);
    applyColumns(tab);
  }
  function applyColumns(tab) {
    tab.columns = visibleColumns(tab);
    tab.source.setOutFields([tab.layer.objectIdField, ...tab.columns.map((c) => c.name)]);
    if (tab === current()) { grid.refresh({ head: true }); updateFooter(tab); }
    chooser.refresh(tab);
  }
  // drag a header's right edge: the width follows (one layout per frame), saved on release
  function resizeStart(e, field) {
    const tab = current();
    if (!tab || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget ?? e.target;
    const start = e.clientX;
    const col = tab.columns.find((c) => c.name === field);
    if (!col) return;
    const w0 = col.width;
    let frame = 0, x = start;
    handle.setPointerCapture?.(e.pointerId);
    const moveTo = () => {
      frame = 0;
      col.width = clampWidth(w0 + (x - start));
      grid.relayout();
    };
    const onMove = (ev) => { x = ev.clientX; if (!frame) frame = requestAnimationFrame(moveTo); };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      cancelAnimationFrame(frame);
      moveTo();
      if (col.width !== w0) setColumns(tab, tab.resolved.columns.map((c) => (c.field === field ? { ...c, width: col.width } : c)));
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  }
  // double-click a header's edge: fit the loaded rows (and the header)
  function fitColumn(field) {
    const tab = current();
    const col = tab?.columns.find((c) => c.name === field);
    if (!col) return;
    const family = getComputedStyle(grid.el).fontFamily || "sans-serif";
    let widest = measure(col.alias, `600 13px ${family}`) + measure(col.hint, `11px ${family}`) + 26;
    for (let i = 0; i < tab.source.total; i++) {
      const r = tab.source.row(i);
      if (r) widest = Math.max(widest, measure(cellDisplay(r[field], col).text, `13px ${family}`));
    }
    const width = clampWidth(widest + TABLE.COL.PAD_PX);
    setColumns(tab, tab.resolved.columns.map((c) => (c.field === field ? { ...c, width } : c)));
  }

  // ---- widths from the data: header and the first loaded page's text, measured once per column per tab
  const canvas = document.createElement("canvas").getContext("2d");
  function measure(text, font) {
    canvas.font = font;
    return canvas.measureText(text).width;
  }
  function measureWidths(tab) {
    const cols = visibleColumns(tab).filter((c) => !tab.autoWidths.has(c.name) && tab.resolved.columns.find((r) => r.field === c.name)?.width == null);
    if (!cols.length) return false;
    const n = Math.min(tab.source.total, TABLE.PAGE_SIZE);
    const rows = [];
    for (let i = 0; i < n; i++) { const r = tab.source.row(i); if (r) rows.push(r); }
    if (!rows.length && tab.source.total) return false;
    const family = getComputedStyle(grid.el).fontFamily || "sans-serif";
    for (const c of cols) {
      const header = measure(c.alias, `600 13px ${family}`) + measure(c.hint, `11px ${family}`) + 26 + TABLE.COL.MENU_PX;
      const cells = rows.map((r) => measure(cellDisplay(r[c.name], c).text, `13px ${family}`));
      tab.autoWidths.set(c.name, autoWidth(header, cells));
    }
    return true;
  }

  // ---- the model the grid draws for the active tab
  function modelFor(tab) {
    const src = tab.source;
    return {
      get columns() { return tab.columns; },
      freeze: prefs.freeze,
      total: src.status === "ready" ? src.total : 0,
      idAt: (i) => src.ids[i],
      row: (i) => src.row(i),
      pageStatus: (i) => src.pageStatus(i),
      ensure: (a, b) => src.ensure(a, b),
      isSelected: (oid) => tab.sel.ids.has(oid),
      get activeOid() { return tab.sel.active; },
      get sort() { return tab.sort.length ? tab.sort : tab.defaultSort; },
      get selectAll() { return selectAllState(tab); },
      rowHeight: rowHeight(),
      stripes: prefs.stripes,
      get statsField() { return stats?.tab === tab ? stats.field : null; },
    };
  }
  function selectAllState(tab) {
    if (!tab.sel.ids.size) return "none";
    const ids = tab.source.ids;
    return ids.length && ids.every((id) => tab.sel.ids.has(id)) ? "all" : "some";
  }

  // ---- tabs
  function tabLabel(tab) {
    const n = tab.source.status === "ready" ? ` (${tab.source.total.toLocaleString("en-US")})` : "";
    return `${tab.layer.title ?? T.PANE_LABEL}${n}`;
  }
  function renderTabs() {
    pane.tabsEl.replaceChildren(...tabs.map((tab, i) => {
      const close = h("calcite-action", { icon: "x", scale: "s", text: T.CLOSE_TAB, label: `${T.CLOSE_TAB}: ${tab.layer.title}`, title: T.CLOSE_TAB,
        onclick: (e) => { e.stopPropagation(); closeTab(tab); } });
      const el = h("div", {
        class: `table-tab${i === active ? " active" : ""}`, role: "tab", tabIndex: i === active ? 0 : -1, ariaSelected: i === active ? "true" : "false",
        title: tab.layer.title, onclick: () => activate(i),
        onauxclick: (e) => { if (e.button === 1) { e.preventDefault(); closeTab(tab); } },
        onmousedown: (e) => { if (e.button === 1) e.preventDefault(); }, // no autoscroll on a middle-click
        onkeydown: (e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            const next = (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
            activate(next);
            pane.tabsEl.children[next]?.focus();
            e.preventDefault();
          } else if (e.key === "Enter" || e.key === " ") { activate(i); e.preventDefault(); }
          else if (e.key === "Delete") { closeTab(tab); e.preventDefault(); }
        },
      }, h("span", { class: "table-tab-text" }, tabLabel(tab)), h("span", { class: "table-tab-dot", hidden: !tab.dot, title: T.FOOT_NOT_IN_ROWS }), close);
      tab.tabEl = el;
      return el;
    }));
    pane.tabsEl.children[active]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function activate(i) {
    if (i === active || !tabs[i]) { if (tabs[i]) renderTabs(); return; }
    const prev = current();
    if (prev) prev.scroll = grid.scroll;
    active = i;
    const tab = current();
    tab.dot = false;
    watchExtraLayers();
    hovered(null);
    closeMenu();
    stats.close();
    chooser.hide();
    renderTabs();
    showTab(tab, { restoreScroll: true });
    watchActiveLayer();
    redraw();
    if (tab.stale) query(tab);
  }

  function showTab(tab, { restoreScroll = false } = {}) {
    tab.columns = visibleColumns(tab);
    grid.setModel(modelFor(tab), restoreScroll ? { scrollTop: tab.scroll.top, scrollLeft: tab.scroll.left } : { keepScroll: true });
    updateState(tab);
    updateFooter(tab);
  }

  // The tab's ordered id list again (where, sort or extent changed).
  // timed and tagged for the performance measurer (section 67; nothing while it is off)
  function query(tab) { return perf.tag("table", () => perf.time("table:query", () => queryNow(tab))); }
  async function queryNow(tab) {
    syncMapFilter(tab); // the map's part first (its change is not a reason to query again: watchTab)
    const q = { ...tabQuery(tab), orderBy: orderByFields(tab.sort, tab.layer.objectIdField, tab.defaultSort) };
    tab.stale = false;
    clearTimeout(tab.loaderTimer);
    tab.loaderTimer = setTimeout(() => { tab.showLoader = true; if (tab === current()) updateState(tab); }, TABLE.LOADER_DELAY_MS);
    const res = await tab.source.setQuery(q);
    if (res.stale) return;
    clearTimeout(tab.loaderTimer);
    tab.showLoader = false;
    if (!tabs.includes(tab)) return;
    renderTabs();
    if (tab === current()) { showTab(tab); redraw(); }
    stats.rowsChanged(tab, (field) => statsContext(tab, field)); // the open stats follow the rows
  }
  // The tab's rows as a query (the grid's and the field stats'): the layer's own filter is always in the where (as
  // filter.js counts: the service applies it anyway, a client-side layer's queryObjectIds doesn't), then the quick
  // search and the value filters from the stats; Map extent; Show selected only.
  function tabQuery(tab, exceptField = null) {
    const f = tab.filters;
    // the layer's expression without the table's own part (section 73): the table's filters are in its where already
    const base = layerFilter(tab.layer).withoutTable();
    tab.baseWhere = base;
    const q = { where: andWhere(base || null, tab.searchWhere ?? null, ...tab.valueFilters.filter((v) => v.field !== exceptField).map((v) => v.where)) };
    if (f.extent && view.extent) q.geometry = (tab.extentNow = view.extent.clone());
    if (f.selectedOnly) { if (tab.sel.ids.size) q.objectIds = [...tab.sel.ids]; else q.where = "1=0"; }
    return q;
  }
  // what the stats popover needs of a tab: the same query as its rows (the extent the rows were read with), the row
  // count, and whether anything narrows the rows
  // A field with a value filter of its own leaves it out of its own stats (section 73: the curve shows the whole
  // distribution with the range shaded, so the range can be moved), and its rows are then counted (total null).
  function statsContext(tab, field = null) {
    const own = field ? tab.valueFilters.find((v) => v.field === field) : null;
    const q = tabQuery(tab, own ? field : null);
    if (tab.filters.extent && tab.extentNow) q.geometry = tab.extentNow;
    return {
      q, total: own ? null : tab.source.status === "ready" ? tab.source.total : 0, ownLeftOut: own ? own.text : null,
      filtersOn: (hasFilters(tab) && !(own && tab.valueFilters.length === 1 && !tab.searchWhere && !tab.filters.extent && !tab.filters.selectedOnly)) || !!layerFilter(tab.layer).withoutTable(),
    };
  }

  function updateState(tab) {
    const src = tab.source;
    let content = null;
    if (src.status === "error") {
      content = [h("strong", {}, T.LAYER_ERROR), h("span", {}, ` ${src.error?.message ?? ""} `), h("button", { type: "button", class: "table-link", onclick: () => query(tab) }, T.RETRY)];
    } else if (src.status === "loading" && tab.showLoader) {
      content = [h("calcite-loader", { inline: true, scale: "s", label: T.LOADING }), h("span", {}, T.LOADING)];
    } else if (src.status === "ready" && src.total === 0) {
      content = [h("span", {}, T.EMPTY)];
      if (hasFilters(tab)) content.push(h("button", { type: "button", class: "table-link", onclick: () => clearFilters(tab) }, T.CLEAR_FILTERS));
    }
    stateEl.hidden = !content;
    if (content) stateEl.replaceChildren(...content);
  }

  function updateFooter(tab) {
    if (!tab) { footEl.textContent = ""; return; }
    const src = tab.source;
    footEl.textContent = footerText({
      total: src.status === "ready" ? src.total : null,
      selected: tab.sel.ids.size,
      notShown: notShownCount(tab.sel, src.ids),
      layerOff: !visibleInMap(tab.layer),
      drawnCap: panel.selection.draw?.stats.capped && tab.sel.ids.size && visibleInMap(tab.layer) ? SELECTION.MAX_DRAWN : null,
      notInRows: !!tab.notInRows,
      sortLocal: src.info.sortUnsupported && (tab.sort.length > 0 || tab.defaultSort.length > 0),
      extent: tab.filters.extent,
      mapFiltered: filterMap && !!tableWhere(tab),
    });
    updateToolbar(tab);
  }

  // ---- filters: Map extent, selected only, quick search; each shows as a chip that removes it
  const hasFilters = (tab) => tab.filters.extent || tab.filters.selectedOnly || !!tab.searchWhere || tab.valueFilters.length > 0;
  // ---- Filter map (section 73): the table's own filters (quick search, value filters; never Map extent or selected only)
  // as the tab layer's table part of its expression (layerFilter.js), while Filter map is on
  const tableWhere = (tab) => combinedWhere(tab.searchWhere, ...tab.valueFilters.map((v) => v.where));
  // with the labels of the chips that make the part, for the Filter block's "Also filtered from the table:" (section 78)
  const mapLabels = (tab) => [...(tab.searchWhere ? [T.CHIP_SEARCH(tab.searchText)] : []), ...tab.valueFilters.map((v) => v.text)];
  function syncMapFilter(tab) { layerFilter(tab.layer).setTable(filterMap ? tableWhere(tab) : null, { labels: mapLabels(tab) }); }
  function setFilterMap(on) {
    filterMap = !!on;
    try { localStorage.setItem(FM.STORAGE_KEY, filterMap ? "1" : "0"); } catch { /* the setting just isn't kept */ }
    for (const t of tabs) syncMapFilter(t);
    const tab = current();
    if (tab) { updateToolbar(tab); updateFooter(tab); }
  }
  function setFilter(name, on, tab = current()) {
    if (!tab || tab.filters[name] === on) return;
    if (name === "selectedOnly" && on && !tab.sel.ids.size) return;
    tab.filters[name] = on;
    updateToolbar(tab);
    query(tab);
  }
  function clearFilters(tab = current()) {
    if (!tab) return;
    tab.filters.extent = false;
    tab.filters.selectedOnly = false;
    tab.searchText = "";
    tab.searchInput = "";
    tab.searchWhere = null;
    tab.valueFilters = [];
    if (tab === current()) searchBox.value = "";
    query(tab);
  }
  // A top value clicked in the stats (section 70): the rows narrow to it, with a chip "Field: value ✕" (the map is not
  // filtered). One per field: a second value on the same field replaces the first.
  function addValueFilter(tab, column, value, label) {
    setValueFilter(tab, { field: column.name, where: valueWhere(column.name, value), text: TABLE.STATS.TEXT.CHIP(column.alias, label) });
  }
  function setValueFilter(tab, filter) {
    tab.valueFilters = [...tab.valueFilters.filter((v) => v.field !== filter.field), filter];
    updateToolbar(tab);
    query(tab);
  }
  function removeValueFilter(tab, field) {
    tab.valueFilters = tab.valueFilters.filter((v) => v.field !== field);
    updateToolbar(tab);
    query(tab);
  }
  let searchTimer = 0;
  function searchTyped(now = false) {
    clearTimeout(searchTimer);
    const tab = current();
    if (!tab) return;
    const text = String(searchBox.value ?? "");
    tab.searchInput = text; // the box's text is kept per tab
    const run = () => {
      const where = quickSearchWhere(text, tab.columns, { minChars: TABLE.SEARCH.MIN_CHARS });
      if (where === tab.searchWhere) return;
      tab.searchText = where ? text.trim() : "";
      tab.searchWhere = where;
      query(tab);
    };
    if (now || !text.trim()) run();
    else searchTimer = setTimeout(run, TABLE.SEARCH.DEBOUNCE_MS);
  }
  function updateToolbar(tab) {
    if (!tab) return;
    const n = tab.sel.ids.size;
    countChip.hidden = !n;
    countChip.textContent = n ? T.SELECTED_CHIP(n) : "";
    for (const b of [zoomBtn, onlyBtn, clearBtn]) {
      b.disabled = !n && !(b === onlyBtn && tab.filters.selectedOnly);
      b.title = b.disabled ? `${b.label}: ${T.NOTHING_SELECTED}` : b.label;
    }
    onlyBtn.active = tab.filters.selectedOnly;
    extentBtn.active = tab.filters.extent;
    onlyBtn.setAttribute("aria-pressed", String(!!tab.filters.selectedOnly));
    extentBtn.setAttribute("aria-pressed", String(!!tab.filters.extent));
    if (searchBox.value !== (tab.searchInput ?? "")) searchBox.value = tab.searchInput ?? "";
    // a chip whose filter also filters the map shows a map icon (Filter map on; even with the layer off)
    const chip = (text, remove, onMap = false) => h("calcite-chip", { scale: "s", closable: true, label: `${T.CHIP_REMOVE}: ${text}`, oncalciteChipClose: remove, ...(onMap && filterMap ? { icon: "map", title: FM.TEXT.CHIP_TIP(text) } : {}) }, text);
    const chips = [];
    if (tab.filters.extent) chips.push(chip(T.CHIP_EXTENT, () => setFilter("extent", false, tab)));
    if (tab.filters.selectedOnly) chips.push(chip(T.CHIP_SELECTED, () => setFilter("selectedOnly", false, tab)));
    if (tab.searchWhere) chips.push(chip(T.CHIP_SEARCH(tab.searchText), () => { tab.searchInput = ""; searchBox.value = ""; tab.searchText = ""; tab.searchWhere = null; query(tab); }, true));
    for (const v of tab.valueFilters) chips.push(chip(v.text, () => removeValueFilter(tab, v.field), true));
    mapBtn.active = filterMap;
    mapBtn.setAttribute("aria-pressed", String(filterMap));
    mapBtn.title = filterMap ? FM.TEXT.TIP_ON : FM.TEXT.TIP_OFF;
    chipsEl.replaceChildren(...chips);
    chipsEl.hidden = !chips.length;
  }

  // Map extent: the tabs with it on follow the view, once it stops moving (debounced); a tab not shown re-queries when
  // it is shown again.
  let extentTimer = 0;
  reactiveUtils.when(() => view.stationary, () => {
    clearTimeout(extentTimer);
    extentTimer = setTimeout(() => {
      for (const t of tabs) {
        if (!t.filters.extent) continue;
        if (t === current() && pane.shown) query(t);
        else t.stale = true;
      }
    }, TABLE.EXTENT_DEBOUNCE_MS);
  });

  // ---- sorting, on the server: a header click cycles ascending, descending, the default order; Shift adds a field
  function sortBy(field, add) {
    const tab = current();
    if (!tab) return;
    const now = tab.sort.length ? tab.sort : tab.defaultSort;
    const next = nextSort(now, field, { add });
    tab.sort = next;
    grid.refresh({ head: true });
    query(tab);
  }

  function onSourceChange(tab, what) {
    if (tab !== current()) { if (what === "ids") renderTabs(); return; }
    if (what === "rows") {
      if (measureWidths(tab)) { tab.columns = visibleColumns(tab); grid.refresh({ head: true }); }
      else grid.refresh();
    }
    if (what === "status") updateState(tab);
  }

  // ---- selection (tableSelection.js): a tab works out its next state and writes its layer's part to the store; the
  // store's listener (below) updates the grid, the footer and the map, and the right panel follows the store.
  // Kept features keep their place in the order; new ones follow in table order. Over SELECTION.MAX_SELECT in all,
  // nothing changes (the message says why).
  function applySelection(tab, next) {
    if (store.count - tab.sel.ids.size + next.ids.size > SELECTION.MAX_SELECT) { tooMany(); grid.refresh(); return false; }
    const oids = layerOrder(store.byLayer().get(tab.key) ?? [], next.ids, tab.source.ids);
    tab.notInRows = false;
    store.replaceLayer(tab.key, oids, next.active ?? undefined, { origin: "table", anchor: next.anchor });
    tab.sel = selOf(tab.key); // an anchor-only change calls no listener
    return true;
  }
  const tooMany = () => toast(T.TOO_MANY(SELECTION.MAX_SELECT), "", { kind: "warning" });
  function rowClicked(e, oid, part) {
    const tab = current();
    if (!tab || part === "link") return;
    if (part === "double") { zoomTo(tab, [oid]); return; }
    const order = tab.source.ids;
    let next;
    if (e.shiftKey) next = rangeTo(tab.sel, oid, order, { add: e.ctrlKey || e.metaKey || part === "check" });
    else if (part === "check" || e.ctrlKey || e.metaKey) next = toggleRow(tab.sel, oid);
    else next = clickRow(tab.sel, oid);
    applySelection(tab, next);
  }
  // The header checkbox (and Ctrl+A): every matching row (up to MAX_SELECT), or none when all are selected.
  function toggleAll(selectOnly = false) {
    const tab = current();
    if (!tab || tab.source.status !== "ready") return;
    if (selectAllState(tab) === "all") { if (!selectOnly) store.clearLayer(tab.key, { origin: "table" }); return; }
    const res = selectAll(tab.sel, tab.source.ids, SELECTION.MAX_SELECT - (store.count - tab.sel.ids.size));
    if (!res.ok) { tooMany(); grid.refresh(); return; }
    applySelection(tab, res.state);
  }

  // The selection is drawn by selectionDraw.js (every layer, whether a tab is open or not); the table only draws the
  // hovered row (tableMap.js), while the pane shows and the layer is on, and keeps its footer in step.
  let lastDraw = null;
  panel.selection.draw?.onDraw((stats) => { lastDraw = stats; const tab = current(); if (tab) updateFooter(tab); });
  function redraw() {
    const tab = current();
    tableMap.setEnabled(!!tab && pane.shown && visibleInMap(tab.layer));
    if (!pane.shown || pane.state === "collapsed") stats.close(); // hidden or collapsed: no stats over the map
    if (tab) updateFooter(tab);
  }
  // the active tab's layer switched on or off (through any parent): draw or stop drawing, and say so in the footer
  let activeWatch = null;
  function watchActiveLayer() {
    activeWatch?.remove();
    const tab = current();
    if (!tab) return;
    activeWatch = reactiveUtils.watch(() => layerVisibility(tab.layer), () => redraw());
  }

  // Zoom to rows: one feature to its own shape (a point to TABLE.POINT_ZOOM_SCALE), several to their extent from the
  // service (queryExtent), expanded by TABLE.ZOOM_EXPAND.
  async function zoomTo(tab, oids) {
    if (!oids.length) return;
    try {
      let target;
      if (oids.length === 1) {
        const g = await tableMap.geometryOf(tab, oids[0]);
        if (!g) return;
        target = g.type === "point" ? { target: g, scale: TABLE.POINT_ZOOM_SCALE } : { target: (g.extent ?? g).clone().expand(TABLE.ZOOM_EXPAND) };
      } else {
        countRequest("extent");
        const { extent } = await tab.layer.queryExtent({ objectIds: oids, outSpatialReference: view.spatialReference });
        if (!extent) return;
        target = extent.width === 0 && extent.height === 0 ? { target: extent.center, scale: TABLE.POINT_ZOOM_SCALE } : { target: extent.clone().expand(TABLE.ZOOM_EXPAND) };
      }
      await view.goTo(target.scale ? { target: target.target, scale: target.scale } : target.target);
    } catch (err) {
      if (err?.name !== "AbortError") console.warn("Attribute table: couldn't zoom:", err);
    }
  }

  // ---- the table follows the store (section 61; replaces section 50's map click sync). A change that touches a layer
  // with an open tab updates its checkboxes, tint and count; an active item in the active tab's layer marks its row and
  // scrolls to it ("Not in the current rows" otherwise). A tab whose layer changed while it was not the active tab gets
  // the dot. "Show selected only" turns off when its layer has nothing selected, and re-queries when a change from
  // elsewhere (the map) changes its layer's part; a row deselected in the table itself stays until the view re-queries.
  store.subscribe((state, change) => {
    const touched = new Set([...change.added, ...change.removed].map((it) => it.layerKey));
    const a = activeItem(state);
    let dots = false;
    for (const t of tabs) {
      t.sel = selOf(t.key);
      if (!touched.has(t.key)) continue;
      if (!t.sel.ids.size && t.filters.selectedOnly) { t.filters.selectedOnly = false; query(t); }
      else if (t.filters.selectedOnly && change.origin !== "table") query(t);
      if (t !== current() && !t.dot) { t.dot = true; dots = true; }
    }
    if (dots) renderTabs();
    const tab = current();
    if (!tab) return;
    if (change.activeChanged) {
      tab.notInRows = false;
      if (a && a.layerKey === tab.key && pane.shown) {
        const i = tab.source.indexOf(a.oid);
        tab.notInRows = i < 0;
        if (i >= 0) grid.scrollToIndex(i);
      }
    }
    grid.refresh();
    updateFooter(tab);
  });

  // ---- hover: the row under the pointer emphasized on the map after HOVER.DELAY_MS on the same row
  let hoverTimer = 0, hoverWant = null;
  function hovered(oid) {
    const tab = current();
    if (oid === hoverWant) return;
    hoverWant = oid;
    clearTimeout(hoverTimer);
    if (oid === null || !tab || !prefs.hover || !pane.shown || !visibleInMap(tab.layer)) { tableMap.setHover(null, null); return; }
    hoverTimer = setTimeout(() => { if (hoverWant === oid && current() === tab) tableMap.setHover(tab, oid); }, TABLE.HOVER.DELAY_MS);
  }

  // ---- copy: a cell's shown value, a row, the selected rows (tab-separated, a header line first)
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast(T.COPIED, "", { kind: "success", duration: "fast" });
    } catch (err) {
      console.warn("Attribute table: couldn't copy:", err);
      setStatus("warning", T.COPY_FAILED, T.COPY_FAILED_MSG);
    }
  }
  const header = (tab) => tab.columns.map((c) => c.alias);
  const rowValues = (tab, attrs) => tab.columns.map((c) => cellDisplay(attrs?.[c.name], c).copy);
  async function rowsFor(tab, oids) { // attributes of rows by id, from the loaded pages, else from the layer
    const out = new Map();
    const missing = [];
    for (const oid of oids) { const i = tab.source.indexOf(oid); const r = i >= 0 ? tab.source.row(i) : undefined; if (r) out.set(oid, r); else missing.push(oid); }
    if (missing.length) {
      const got = await createLayerBackend(tab.layer, { onRequest: countRequest }).fetchRows(missing, [tab.layer.objectIdField, ...tab.columns.map((c) => c.name)]);
      for (const [k, v] of got) out.set(k, v);
    }
    return out;
  }
  async function copyRows(tab, oids) {
    const capped = oids.slice(0, TABLE.COPY_MAX_ROWS);
    try {
      const rows = await rowsFor(tab, capped);
      await copyText(tsv(header(tab), capped.map((oid) => rowValues(tab, rows.get(oid)))));
      if (oids.length > capped.length) toast(T.COPY_CAP(TABLE.COPY_MAX_ROWS), "", { kind: "warning" });
    } catch (err) {
      console.warn("Attribute table: couldn't read the rows to copy:", err);
      setStatus("warning", T.COPY_FAILED, err.message ?? String(err));
    }
  }
  function copyCell(tab, oid, field) {
    const col = tab.columns.find((c) => c.name === field);
    const i = tab.source.indexOf(oid);
    if (!col || i < 0) return;
    copyText(cellDisplay(tab.source.row(i)?.[field], col).copy);
  }

  // ---- the row menu (right-click, Shift+F10, the Menu key): over the map column only, never the browser's own menu
  const menuAction = (icon, text) => { const a = h("calcite-action", { icon, text, textEnabled: true, scale: "s" }); a.setAttribute("role", "menuitem"); return a; };
  const mZoom = menuAction("zoom-to-object", T.MENU_ZOOM), mShow = menuAction("information", T.MENU_SHOW), mSelect = menuAction("check-square", T.MENU_SELECT),
    mCopyValue = menuAction("copy", T.MENU_COPY_VALUE), mCopyRow = menuAction("copy", T.MENU_COPY_ROW), mCopySel = menuAction("copy", T.MENU_COPY_SELECTED);
  const menuEl = h("div", { class: "table-menu", role: "menu", hidden: true, ariaLabel: T.PANE_LABEL }, mZoom, mShow, mSelect, mCopyValue, mCopyRow, mCopySel);
  document.getElementById("map-column").append(menuEl);
  let menuFor = null; // { tab, oid, field }
  function openMenu(oid, field, at) {
    const tab = current();
    if (!tab) return;
    menuFor = { tab, oid, field };
    const selected = tab.sel.ids.has(oid);
    mSelect.text = selected ? T.MENU_DESELECT : T.MENU_SELECT;
    mSelect.icon = selected ? "square" : "check-square";
    mCopyValue.hidden = !field;
    mCopySel.hidden = tab.sel.ids.size < 2;
    menuEl.hidden = false;
    const col = document.getElementById("map-column").getBoundingClientRect(), r = menuEl.getBoundingClientRect();
    menuEl.style.left = `${Math.max(col.left, Math.min(at.x, col.right - r.width)) - col.left}px`;
    menuEl.style.top = `${Math.max(col.top, Math.min(at.y, col.bottom - r.height)) - col.top}px`;
    mZoom.setFocus();
  }
  function closeMenu(focusBack = false) {
    if (menuEl.hidden) return;
    menuEl.hidden = true;
    if (focusBack) grid.setFocus(grid.focus.row, grid.focus.col);
  }
  const fromMenu = (fn) => () => { const m = menuFor; closeMenu(true); if (m && m.tab === current()) fn(m); };
  mZoom.addEventListener("click", fromMenu((m) => zoomTo(m.tab, [m.oid])));
  mShow.addEventListener("click", fromMenu((m) => { const next = m.tab.sel.ids.has(m.oid) ? setActive(m.tab.sel, m.oid) : clickRow(m.tab.sel, m.oid); applySelection(m.tab, next); }));
  mSelect.addEventListener("click", fromMenu((m) => applySelection(m.tab, toggleRow(m.tab.sel, m.oid))));
  mCopyValue.addEventListener("click", fromMenu((m) => copyCell(m.tab, m.oid, m.field)));
  mCopyRow.addEventListener("click", fromMenu((m) => copyRows(m.tab, [m.oid])));
  mCopySel.addEventListener("click", fromMenu((m) => copyRows(m.tab, panelList(m.tab.sel, m.tab.source.ids))));
  menuEl.addEventListener("keydown", (e) => {
    const items = [...menuEl.children].filter((a) => !a.hidden);
    const at = items.findIndex((a) => a === e.target || a.contains(e.target));
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.setFocus(); e.preventDefault(); }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
  });
  document.addEventListener("pointerdown", (e) => { if (!menuEl.hidden && !e.composedPath().includes(menuEl)) closeMenu(); }, true);
  // no browser menu over the table (a right-click on the grid's empty space, the header or the toolbar)
  pane.el.addEventListener("contextmenu", (e) => { if (!e.composedPath().some((n) => n?.tagName === "INPUT" || n?.tagName === "CALCITE-INPUT-TEXT")) e.preventDefault(); });

  // ---- keyboard on the grid (role="grid", one cell in the tab order): arrows, Home / End (Ctrl: first / last row),
  // Page Up / Down, Space toggles, Enter makes the row active (on a header: sorts), Ctrl+A selects all matching rows,
  // Ctrl+C copies the cell, Shift+F10 / Menu opens the row menu. Tab leaves the grid.
  function gridKey(e) {
    const tab = current();
    if (!tab || e.target.closest?.(".tgrid-check") && e.key === " ") return;
    const total = tab.source.total, cols = tab.columns.length + 1;
    const { row, col } = grid.focus;
    const ctrl = e.ctrlKey || e.metaKey;
    const go = (r, c) => { e.preventDefault(); grid.setFocus(Math.max(-1, Math.min(total - 1, r)), Math.max(0, Math.min(cols - 1, c))); };
    const oid = row >= 0 ? tab.source.ids[row] : undefined;
    // Alt+Down on a column header: its menu (section 70)
    if (e.altKey && e.key === "ArrowDown" && row < 0 && col > 0) { e.preventDefault(); const f = tab.columns[col - 1]?.name; const cell = f ? grid.headCell(f) : null; if (cell) headerMenu(f, cell); return; }
    switch (e.key) {
      case "ArrowDown": return go(row + 1, col);
      case "ArrowUp": return go(row - 1, col);
      case "ArrowRight": return go(row, col + 1);
      case "ArrowLeft": return go(row, col - 1);
      case "Home": return ctrl ? go(0, col) : go(row, 0);
      case "End": return ctrl ? go(total - 1, col) : go(row, cols - 1);
      case "PageDown": return go(row + grid.viewRows, col);
      case "PageUp": return go(Math.max(0, row - grid.viewRows), col);
      case " ":
        e.preventDefault();
        if (row < 0) { if (col === 0) toggleAll(); return; }
        if (oid !== undefined) applySelection(tab, e.shiftKey ? rangeTo(tab.sel, oid, tab.source.ids, { add: true }) : toggleRow(tab.sel, oid));
        return;
      case "Enter":
        e.preventDefault();
        if (row < 0) { if (col === 0) toggleAll(); else sortBy(tab.columns[col - 1].name, e.shiftKey); return; }
        if (oid !== undefined) applySelection(tab, tab.sel.ids.has(oid) ? setActive(tab.sel, oid) : toggleRow(tab.sel, oid));
        return;
      case "ContextMenu":
      case "F10":
        if (e.key === "F10" && !e.shiftKey) return;
        if (oid !== undefined) {
          e.preventDefault();
          const r = grid.cellEl(row, col)?.getBoundingClientRect();
          openMenu(oid, col > 0 ? tab.columns[col - 1]?.name : null, r ? { x: r.left + 8, y: r.bottom } : { x: 0, y: 0 });
        }
        return;
      default:
        if (ctrl && (e.key === "a" || e.key === "A")) { e.preventDefault(); toggleAll(true); return; }
        if (ctrl && (e.key === "c" || e.key === "C") && oid !== undefined && col > 0) { e.preventDefault(); copyCell(tab, oid, tab.columns[col - 1].name); }
    }
  }

  // ---- Esc inside the pane is the pane's (a capture listener only while focus is inside it, so the app's own Esc,
  // which clears the whole selection (mapSelect.js), never runs): menus first, then the quick search, then the selection, then a
  // maximized pane goes back to its height.
  function paneEscape(e) {
    if (e.key !== "Escape") return;
    if (!pane.el.contains(document.activeElement) && !menuEl.contains(document.activeElement) && !stats.contains(document.activeElement)) return;
    e.stopPropagation();
    const tab = current();
    if (stats.escape()) { e.preventDefault(); return; } // the column menu, then the stats popover, first
    if (!menuEl.hidden) { e.preventDefault(); closeMenu(true); return; }
    if (moreMenu.open) { moreMenu.open = false; e.preventDefault(); return; }
    if (downloadMenu.open) { downloadMenu.open = false; e.preventDefault(); return; }
    if (chooser.open) return; // the chooser closes itself
    e.preventDefault();
    if (tab && (searchBox.value || tab.searchWhere)) { searchBox.value = ""; searchTyped(true); return; }
    if (tab && tab.sel.ids.size) { store.clearLayer(tab.key, { origin: "table" }); return; } // its layer's part only
    pane.restoreFromMaximized();
  }
  let escOn = false;
  const escListen = (on) => {
    if (on === escOn) return;
    escOn = on;
    if (on) window.addEventListener("keydown", paneEscape, true);
    else window.removeEventListener("keydown", paneEscape, true);
  };
  pane.el.addEventListener("focusin", () => escListen(true));
  pane.el.addEventListener("focusout", (e) => { if (!pane.el.contains(e.relatedTarget) && !menuEl.contains(e.relatedTarget) && !stats.contains(e.relatedTarget)) escListen(false); });
  menuEl.addEventListener("focusin", () => escListen(true));

  // ---- downloads
  let exporting = null; // the AbortController of the download being prepared
  async function download(format, which) {
    const tab = current();
    if (!tab || exporting || tab.source.status !== "ready") return;
    const ids = which === "selected" ? panelList(tab.sel, tab.source.ids) : tab.source.ids;
    if (!ids.length) { toast(T.EXPORT_NOTHING, "", { kind: "warning" }); return; }
    if (ids.length > TABLE.EXPORT_MAX_ROWS) { toast(T.EXPORT_CAP(TABLE.EXPORT_MAX_ROWS), "", { kind: "warning" }); return; }
    const ctl = (exporting = new AbortController());
    downloadBtn.disabled = true;
    progressEl.hidden = false;
    const alias = (f) => tab.meta.get(f)?.alias ?? f;
    const sort = (tab.sort.length ? tab.sort : tab.defaultSort).map((x) => ({ field: alias(x.field), order: x.order }));
    const backend = createLayerBackend(tab.layer, { onRequest: countRequest });
    try {
      await exportTable({
        tab, ids, selected: which === "selected", format, signal: ctl.signal,
        fetchRows: (list, fields, opts) => backend.fetchRows(list, fields, opts),
        info: { where: layerFilter(tab.layer).withoutTable() ?? "", extent: tab.filters.extent, search: [tab.searchText, ...tab.valueFilters.map((v) => v.text)].filter(Boolean).join("; "), selectedOnly: which === "selected" || tab.filters.selectedOnly, sort },
        onProgress: (done, total) => { progressText.textContent = T.PREPARING(done, total); },
      });
    } catch (err) {
      if (err?.name !== "AbortError") {
        console.warn("Attribute table: couldn't prepare the download:", err);
        setStatus("warning", T.EXPORT_FAILED, err.message ?? String(err));
      }
    } finally {
      exporting = null;
      downloadBtn.disabled = false;
      progressEl.hidden = true;
    }
  }

  // ---- lifecycle: the layer's own filter, its title, edits, removal from the map
  // A definitionExpression change (the parcel filter's Apply and Clear, or any layer's) re-queries the tab; a new title
  // renames it; edits through this layer object (applyEdits: the activity log's record editor, for one) reload its rows.
  function watchTab(tab) {
    const layer = tab.layer;
    return [
      // the layer's own filter changed (the filter tool, the web map's): query again; not when only the table's part
      // changed (section 73)
      reactiveUtils.watch(() => layer.definitionExpression, () => { if (layerFilter(layer).withoutTable() !== tab.baseWhere) query(tab); }),
      reactiveUtils.watch(() => layer.title, () => renderTabs()),
      layer.on?.("edits", (event) => edited(tab, event)),
    ];
  }
  // Layer objects that aren't on the map but write to the same service (the Notes and Plans layers): their edits refresh
  // a tab of that service too. Checked when a tab opens or is shown, since those layers load later.
  const watchedExtra = new WeakMap(); // layer -> handle
  function watchExtraLayers() {
    for (const layer of extraLayers() ?? []) {
      if (!layer || watchedExtra.has(layer) || typeof layer.on !== "function") continue;
      const key = stableLayerKey(layer);
      watchedExtra.set(layer, layer.on("edits", (event) => { for (const t of tabs) if (t.key === key && t.layer !== layer) edited(t, event); }));
    }
  }
  // Edits: added or deleted features change the id list (re-queried; the scroll and selection stay); updates reload the
  // rows and the edited features' geometry.
  function edited(tab, event) {
    const added = event?.addedFeatures?.length ?? 0, deleted = event?.deletedFeatures?.length ?? 0;
    tableMap.forget(tab);
    panel.selection.draw?.forgetLayer(tab.key);
    stats.forget(tab); // its stats are read again
    if (added || deleted) query(tab);
    else { tab.source.refresh(); if (tab === current()) redraw(); stats.rowsChanged(tab, (field) => statsContext(tab, field)); }
  }
  // A layer removed from the map: its tab closes and its drawing goes.
  map.allLayers.on("change", () => perf.time("layers-change:table", () => {
    for (const tab of [...tabs]) if (!map.allLayers.includes(tab.layer)) closeTab(tab);
  }));

  // ---- open and close
  const eligible = (layer) => canOpenTable(layer, panel.selectable); // the Labels and Filter pickers share it (section 88)
  const findLayer = (layerOrTitle) => (typeof layerOrTitle === "string"
    ? map.allLayers.find((l) => l.title === layerOrTitle) ?? null
    : layerOrTitle ?? null);

  function open(layerOrTitle) {
    const layer = findLayer(layerOrTitle);
    if (!eligible(layer)) { console.warn("Attribute table: this layer can't open a table (it needs a pop-up and queries).", layerOrTitle); return null; }
    const at = tabs.findIndex((t) => t.layer === layer);
    if (at >= 0) { activate(at); pane.setOpen(true); return tabs[at]; }
    const tab = {
      key: stableLayerKey(layer), layer, sort: [], defaultSort: [], sel: selOf(stableLayerKey(layer)), scroll: { top: 0, left: 0 },
      autoWidths: new Map(), dot: false, notice: null, searchWhere: null, searchText: "", searchInput: "", stale: false,
      filters: { extent: false, selectedOnly: false }, valueFilters: [],
      meta: new Map(tableColumns(layer.fields, { objectIdField: layer.objectIdField, timeZoneOf: (n) => layer.fieldsIndex?.getTimeZone?.(n) ?? null }).map((c) => [c.name, c])),
    };
    tab.source = createTableSource(createLayerBackend(layer, { onRequest: (kind) => { requests[kind] = (requests[kind] ?? 0) + 1; } }),
      { onChange: (what) => onSourceChange(tab, what) });
    columnsFor(tab);
    tab.columns = visibleColumns(tab);
    tab.source.setOutFields([layer.objectIdField, ...tab.columns.map((c) => c.name)]);
    tab.handles = watchTab(tab);
    watchExtraLayers();
    tabs.push(tab);
    pane.setOpen(true);
    if (active >= 0) current().scroll = grid.scroll;
    active = tabs.length - 1;
    renderTabs();
    showTab(tab);
    watchActiveLayer();
    query(tab);
    return tab;
  }

  function closeTab(tab) {
    const i = tabs.indexOf(tab);
    if (i < 0) return;
    if (stats.tab === tab) stats.close();
    layerFilter(tab.layer).setTable(null); // the map's part of this tab goes with it (section 73)
    tab.source.abort();
    clearTimeout(tab.loaderTimer);
    tableMap.forget(tab);
    for (const handle of tab.handles ?? []) handle?.remove?.();
    tabs.splice(i, 1);
    if (!tabs.length) {
      activeWatch?.remove();
      active = -1;
      grid.setModel(null);
      renderTabs();
      updateFooter(null);
      stateEl.hidden = true;
      pane.setOpen(false);
      return;
    }
    const wasActive = i === active;
    if (i < active) active--;
    else if (wasActive) active = Math.min(i, tabs.length - 1);
    renderTabs();
    if (wasActive) { showTab(current(), { restoreScroll: true }); watchActiveLayer(); redraw(); }
  }
  function closeAll(ask = false) {
    if (ask && tabs.length > 1 && !window.confirm(T.CLOSE_ALL_ASK(tabs.length))) return;
    for (const tab of [...tabs]) closeTab(tab);
  }

  layerList?.setOpenTable?.({ open, eligible });

  const api = {
    open: (layerOrTitle) => { open(layerOrTitle); return api.state; },
    // the Filter block's section (section 78): select the layer's tab (Open table); clear the filters that make its map
    // part (Clear: the quick search and the value filters; Map extent and Show selected only stay, they never reach the map)
    show: (layerOrTitle) => { open(layerOrTitle); return api.state; },
    clearMapFilters(layerOrTitle) {
      const layer = findLayer(layerOrTitle);
      const tab = tabs.find((t) => t.layer === layer);
      if (!tab) return;
      tab.searchText = "";
      tab.searchInput = "";
      tab.searchWhere = null;
      tab.valueFilters = [];
      if (tab === current()) searchBox.value = "";
      updateToolbar(tab);
      query(tab);
    },
    close: (layerOrTitle) => { const layer = findLayer(layerOrTitle); const tab = tabs.find((t) => t.layer === layer); if (tab) closeTab(tab); },
    closeAll: () => closeAll(false),
    // the selection chip's layer buttons: open (or select) the layer's tab with "Show selected only" on
    showSelected(layerOrTitle) {
      const tab = open(layerOrTitle);
      if (tab && tab.sel.ids.size) setFilter("selectedOnly", true, tab);
      return api.state;
    },
    eligible,
    get state() {
      return {
        pane: pane.state, height: pane.height, hidden: tableHide.list,
        tabs: tabs.map((t, i) => ({
          key: t.key, title: t.layer.title, count: t.source.status === "ready" ? t.source.total : null, status: t.source.status, path: t.source.info.path,
          sort: t.sort.length ? t.sort : t.defaultSort, source: t.resolved.source, columns: t.columns.map((c) => c.name),
          filters: { search: t.searchText ?? "", extent: t.filters.extent, selectedOnly: t.filters.selectedOnly, values: t.valueFilters.map((v) => v.text) }, selected: t.sel.ids.size, activeRow: t.sel.active, active: i === active,
        })),
      };
    },
    requests,
    pane,
    grid,
    stats, // the field stats (section 70): state, open via the header menu
    // select rows of the active tab by object id (as Ctrl-clicks would), the first one active
    select(oids) {
      const tab = current();
      if (!tab) return;
      let next = emptySelection();
      for (const oid of oids) next = toggleRow(next, oid);
      if (oids.length) next = setActive(next, oids[0]);
      applySelection(tab, next);
    },
    zoomToSelected: () => { const tab = current(); if (tab) return zoomTo(tab, [...tab.sel.ids]); return null; },
    get layers() { return { ...tableMap.layers, ...panel.selection.draw?.layers }; },
    get drawing() { return { ...panel.selection.draw?.stats, last: lastDraw }; },
    get tabs() { return tabs; },
    get active() { return current(); },
  };
  return api;
}

import { TABLE } from "./config.js";
import { fill, h } from "./dom.js";
import { andWhere } from "./tableGridLogic.js";
import { sampleSorted, sortedNumbers } from "./tableStatsCurve.js";
import { createCurveView } from "./tableStatsCurveView.js";
import {
  cacheKey, computeStats, copyText, emptyWhere, fromGroups, fromServer, groupQuery, plan, scopeText, statDefs, statsKind,
  statsLines, topLines, topValues, valuedWhere,
} from "./tableStats.js";

// The attribute table's field stats (section 70): the column menu (one item, "Show stats") and the stats popover,
// anchored to the column's header cell. The numbers always describe the tab's current rows: the same where, extent and
// selected ids as the grid (attributeTable.js's tabQuery). One popover at a time.
//
// Data, on the server first (tableStats.plan decides from capabilities.query):
// - number, date, GlobalID: one statistics query (count, min, max, avg, sum; the median by percentile-continuous when
//   the layer supports percentile statistics). Empty = the rows less the count (count skips nulls), so no second query.
// - text, coded, identifier-like numbers: one group query (a count per value, the most frequent first, ties by value),
//   paged until every value is read or MAX_CLIENT_ROWS values; unique values = the groups. Empty = the rows less the
//   grouped rows, or a count query when the groups were cut off at the cap.
// - anything the layer can't do on the server (no statistics; no median): the field's values read in pages (only that
//   field, no geometry) up to MAX_CLIENT_ROWS and computed here (tableStats.computeStats). Above the cap, what the server
//   gave and a note ("Median not available for this layer").
// Requests in flight are aborted when the popover closes or the rows change; older answers are dropped. Answers are
// cached per tab, field and query for the session; a tab's cache is dropped when its layer's data is edited.
//
// opts: { host (where the popover lives: inside the pane, so the pane's Esc rule sees focus in it), countRequest(kind),
//         onFilter(tab, column, value, label) (a top value clicked), onRange(tab, column, range) (Filter table from the
//         curve: { op, a, b, where, text }), rangeOf(tab, field) (that field's range filter, shown shaded), onChange() (the
//         open field changed: the header redraws),
//         onFocusBack(field) (Esc or ✕: the header cell takes the focus again, through the grid's roving focus) }
export function createTableStats({ host, countRequest = () => {}, onFilter = () => {}, onRange = () => {}, rangeOf = () => null, onChange = () => {}, onFocusBack = () => {} }) {
  const S = TABLE.STATS, T = S.TEXT;
  const caches = new WeakMap(); // tab -> Map(key -> result)
  let at = null; // { tab, column, kind, total, filtersOn, q, key, anchor }
  let seq = 0, controller = null, loaderTimer = 0;

  // ---- the column menu (a header's chevron or Alt+Down): one item for now
  const showItem = h("calcite-action", { icon: "graph-bar", text: T.SHOW, textEnabled: true, scale: "s" });
  showItem.setAttribute("role", "menuitem");
  const menu = h("div", { class: "table-menu tstats-menu", role: "menu", hidden: true, ariaLabel: T.SHOW }, showItem);
  let menuFor = null; // { open() -> void, back() -> void }
  function openMenu(anchor, { onShow, onBack }) {
    menuFor = { onShow, onBack };
    menu.hidden = false;
    // fixed to the viewport (the pane clips its overflow): under the header cell, its right edge on the cell's
    const r = anchor.getBoundingClientRect(), w = menu.getBoundingClientRect().width;
    menu.style.left = `${Math.max(0, Math.min(r.right - w, innerWidth - w))}px`;
    menu.style.top = `${r.bottom}px`;
    showItem.setFocus();
  }
  function closeMenu(back = false) {
    if (menu.hidden) return false;
    menu.hidden = true;
    const m = menuFor;
    menuFor = null;
    if (back) m?.onBack?.();
    return true;
  }
  // after this click is done: the popover's autoClose would take the click that picked the item as one outside it
  showItem.addEventListener("click", () => { const m = menuFor; closeMenu(); setTimeout(() => m?.onShow?.(), 0); });
  menu.addEventListener("keydown", (e) => {
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showItem.click(); }
  });
  document.addEventListener("pointerdown", (e) => { if (!menu.hidden && !e.composedPath().includes(menu)) closeMenu(); }, true);

  // ---- the popover
  const titleEl = h("div", { class: "tstats-title" });
  const nameEl = h("div", { class: "tstats-name" });
  const closeBtn = h("calcite-action", { icon: "x", text: T.CLOSE, label: T.CLOSE, scale: "s", onclick: () => close(true) });
  const scopeEl = h("div", { class: "tstats-scope" });
  const body = h("div", { class: "tstats-body", ariaLive: "polite" });
  const copyBtn = h("calcite-button", { appearance: "transparent", kind: "neutral", scale: "s", iconStart: "copy", title: T.COPY_TIP, hidden: true }, T.COPY);
  const content = h("div", { class: "tstats" },
    h("div", { class: "tstats-head" }, h("div", { class: "tstats-titles" }, titleEl, nameEl), closeBtn),
    scopeEl, body, h("div", { class: "tstats-foot" }, copyBtn));
  content.style.width = `${S.POPOVER_WIDTH_REM}rem`;
  const popover = h("calcite-popover", {
    label: T.SHOW, placement: "bottom-start", overlayPositioning: "fixed", autoClose: true, triggerDisabled: true, pointerDisabled: true,
    // the focus goes back to the header cell by onFocusBack, not to whatever had it before the popover opened
    focusTrapOptions: { setReturnFocus: false },
    // fit() picks the side and the height (section 74), so Calcite doesn't flip it to a side it wasn't sized for
    offsetDistance: 4, flipDisabled: true, scale: "s",
    oncalcitePopoverClose: () => { if (at) close(false); },
  }, content);
  host.append(menu, popover);

  // Always within the window's height (section 74): below the header cell when the content fits there, else above it,
  // else on the side with more room, the content capped to that room (its body scrolls inside).
  const MARGIN = 12;
  function fit() {
    const anchor = at?.anchor;
    if (!anchor || !popover.open) return;
    const r = anchor.getBoundingClientRect();
    const below = innerHeight - r.bottom - MARGIN - 4, above = r.top - MARGIN - 4;
    const bodyEl = content.querySelector(".tstats-body");
    const need = content.offsetHeight - (bodyEl?.clientHeight ?? 0) + (bodyEl?.scrollHeight ?? 0); // the height it wants
    const side = need <= below ? "bottom" : need <= above ? "top" : below >= above ? "bottom" : "top";
    popover.placement = `${side}-start`;
    content.style.maxHeight = `${Math.max(120, Math.floor(side === "bottom" ? below : above))}px`;
    popover.reposition?.();
  }
  window.addEventListener("resize", () => fit());

  let copyPayload = null, curveNow = null;
  copyBtn.addEventListener("click", async () => {
    if (!copyPayload) return;
    try { await navigator.clipboard.writeText(copyText(copyPayload)); copyBtn.textContent = TABLE.TEXT.COPIED; setTimeout(() => { copyBtn.textContent = T.COPY; }, 1500); }
    catch (err) { console.warn("Field stats: couldn't copy:", err?.message ?? err); copyBtn.textContent = TABLE.TEXT.COPY_FAILED; }
  });

  // Open the stats of `column` on `tab`, anchored to its header cell. ctx: { q (the tab's query: where, geometry,
  // objectIds), total (the tab's row count), filtersOn, anchor }.
  function open(tab, column, ctx) {
    const kind = statsKind(column);
    if (!kind) return;
    at = { tab, column, kind, ...ctx, key: cacheKey(column.name, ctx.q) };
    titleEl.textContent = column.alias;
    nameEl.textContent = column.name;
    nameEl.hidden = column.alias === column.name;
    popover.referenceElement = ctx.anchor;
    popover.open = true;
    requestAnimationFrame(fit);
    onChange();
    run();
  }
  // The tab's rows changed (a filter, the layer's own filter, an edit's re-query): the open popover follows them.
  // contextOf(field): the context for the open field (its own value filter left out).
  function rowsChanged(tab, contextOf) {
    if (!at || at.tab !== tab) return;
    const ctx = contextOf(at.column.name);
    Object.assign(at, ctx, { key: cacheKey(at.column.name, ctx.q) });
    run();
  }
  // The header was redrawn: anchor to the new cell (or close when the column went).
  function reanchor(cellOf) {
    if (!at) return;
    const cell = cellOf(at.column.name);
    if (!cell) { close(false); return; }
    at.anchor = cell;
    popover.referenceElement = cell;
    fit();
  }
  function close(focusBack = false) {
    closeMenu();
    if (!at) return;
    const field = at.column.name;
    at = null;
    seq++;
    controller?.abort();
    clearTimeout(loaderTimer);
    copyPayload = null;
    popover.open = false;
    onChange();
    // after the popover's own close (its focus trap lets go first)
    if (focusBack) setTimeout(() => onFocusBack(field), 0);
  }

  async function run() {
    const mine = ++seq;
    curveNow = null;
    controller?.abort();
    clearTimeout(loaderTimer);
    const { tab, column, kind, filtersOn, key, ownLeftOut } = at;
    const scopeOf = (n) => `${scopeText(n, filtersOn)}${ownLeftOut ? ` · ${T.OWN_LEFT_OUT(ownLeftOut)}` : ""}`;
    let total = at.total;
    scopeEl.textContent = total === null ? "" : scopeOf(total);
    copyBtn.hidden = true;
    copyPayload = null;
    const cache = caches.get(tab) ?? caches.set(tab, new Map()).get(tab);
    let result = cache.get(key);
    if (result && total === null) { total = result.total; scopeEl.textContent = scopeOf(total); }
    if (!result) {
      // the rows without the field's own filter: counted first (section 73)
      if (total === null) {
        try { countRequest("stats"); total = await tab.layer.queryFeatureCount({ where: at.q.where, ...(at.q.geometry ? { geometry: at.q.geometry, spatialRelationship: "intersects" } : {}), ...(at.q.objectIds ? { objectIds: at.q.objectIds } : {}) }); }
        catch (err) { if (mine === seq) { console.warn("Field stats: couldn't count the rows:", err?.message ?? err); fill(body, h("div", { class: "tstats-state tstats-bad" }, T.FAILED, " ", h("button", { type: "button", class: "table-link", onclick: () => run() }, T.RETRY))); } return; }
        if (mine !== seq) return;
        scopeEl.textContent = scopeOf(total);
      }
      if (!total) { show({ kind, stats: { total: 0, empty: 0, count: 0, unique: 0 }, top: null, notes: [], none: true }); return; }
      loaderTimer = setTimeout(() => { if (mine === seq) fill(body, h("div", { class: "tstats-state" }, h("calcite-loader", { inline: true, scale: "s", label: T.LOADING }), T.LOADING)); }, S.LOADER_DELAY_MS);
      const ctl = (controller = new AbortController());
      try {
        result = { ...(await compute(tab.layer, column, kind, at.q, total, ctl.signal)), total };
        if (mine !== seq) return;
        cache.set(key, result);
      } catch (err) {
        if (mine !== seq || err?.name === "AbortError") return;
        clearTimeout(loaderTimer);
        console.warn("Field stats: couldn't compute:", err?.message ?? err);
        fill(body, h("div", { class: "tstats-state tstats-bad" }, T.FAILED, " ", h("button", { type: "button", class: "table-link", onclick: () => run() }, T.RETRY)));
        fit();
        return;
      }
    }
    clearTimeout(loaderTimer);
    if (mine === seq) show(result);
  }

  function show(result) {
    const { column, tab } = at;
    if (result.none) { fill(body, h("div", { class: "tstats-state" }, T.NO_ROWS)); fit(); return; }
    const lines = statsLines(result.kind, result.stats, column);
    const rows = h("dl", { class: "tstats-lines" }, lines.map((l) => [h("dt", {}, l.label), h("dd", {}, l.value)]));
    let topEl = null, top = null;
    if (result.top?.top.length) {
      top = topLines(result.top.top, column);
      topEl = h("div", { class: "tstats-top" },
        h("div", { class: "tstats-subtitle" }, T.TOP(top.length)),
        h("ol", { class: "tstats-values" }, top.map((t) => h("li", {},
          h("button", { type: "button", class: "tstats-value", title: T.FILTER_TIP(t.label), style: `--share: ${(t.share * 100).toFixed(2)}%`,
            onclick: () => { onFilter(tab, column, t.value, t.label); } },
          h("span", { class: "tstats-vlabel" }, t.label), h("span", { class: "tstats-vcount" }, t.countText), h("span", { class: "tstats-vshare" }, t.shareText))))),
        result.top.otherRows ? h("div", { class: "tstats-other" }, T.OTHER(result.top.otherRows)) : null);
    }
    const notes = result.notes.length ? h("div", { class: "tstats-notes" }, result.notes.map((n) => h("div", {}, n))) : null;
    // a number field's distribution curve (section 73): above the rows, with its selection; Clear and Filter table under them
    let curve = null;
    if (result.kind === "number" && result.curve?.sorted.length >= 2 && result.stats.max > result.stats.min) {
      curve = createCurveView({ column, data: result.curve, stats: result.stats, existing: rangeOf(tab, column.name), onFilter: (range) => onRange(tab, column, range) });
    }
    fill(body, curve?.el, rows, topEl, notes, curve?.actions);
    curveNow = curve;
    copyPayload = { column, scope: scopeEl.textContent, lines, top, otherRows: result.top?.otherRows ?? 0, notes: result.notes };
    copyBtn.hidden = false;
    fit();
  }

  // ---- the numbers
  async function compute(layer, column, kind, q, total, signal) {
    const caps = layer.capabilities?.query ?? {};
    const p = plan(kind, caps);
    const field = column.name, cap = S.MAX_CLIENT_ROWS;
    const maxRecords = Math.max(1, caps.maxRecordCount ?? layer.maxRecordCount ?? 1000);
    const base = (where = null) => {
      const out = { where: andWhere(q.where, where), returnGeometry: false };
      if (q.geometry) { out.geometry = q.geometry; out.spatialRelationship = "intersects"; }
      if (q.objectIds) out.objectIds = q.objectIds;
      return out;
    };
    const notes = [];
    // the field's own values for the browser path, or null above the cap (or when a page can't be read whole)
    const readValues = async (limit = cap) => {
      if (total > limit) return null;
      const values = [];
      const num = Math.min(maxRecords, cap);
      for (let start = 0; values.length < total; start += num) {
        countRequest("stats");
        const res = await layer.queryFeatures({ ...base(), outFields: [field], ...(p.pages ? { start, num, orderByFields: caps.supportsOrderBy === false ? undefined : [`${layer.objectIdField} ASC`] } : {}) }, { signal });
        for (const f of res.features) values.push(f.attributes?.[field] ?? null);
        if (!p.pages) return res.exceededTransferLimit ? null : values;
        if (res.features.length < num && !res.exceededTransferLimit) break;
        if (!res.features.length) break;
      }
      return values;
    };
    const stats = { total };
    // The curve's values (section 73): every value read (sorted), or above CURVE.MAX_VALUES an even sample of
    // CURVE.SAMPLE rows by object id (one id query, then the field's values of those ids in pages): { sorted, sampled,
    // valued } (valued: rows with a value, for the shares).
    const curveData = async (values, valued) => {
      if (values) { const sorted = sortedNumbers(values); return { sorted, sampled: false, valued: sorted.length }; }
      countRequest("stats");
      const ids = await layer.queryObjectIds(base(valuedWhere(field, kind)), { signal });
      const pick = sampleSorted([...ids].sort((x, y) => x - y), S.CURVE.SAMPLE);
      const out = [];
      for (let i = 0; i < pick.length; i += maxRecords) {
        countRequest("stats");
        const res = await layer.queryFeatures({ objectIds: pick.slice(i, i + maxRecords), outFields: [field], returnGeometry: false }, { signal });
        for (const f of res.features) out.push(f.attributes?.[field] ?? null);
      }
      return { sorted: sortedNumbers(out), sampled: true, valued: valued ?? ids.length };
    };

    if (kind === "number" || kind === "date" || kind === "guid") {
      if (p.stats) {
        countRequest("stats");
        const res = await layer.queryFeatures({ ...base(), outStatistics: statDefs(field, kind, { percentile: p.percentile }) }, { signal });
        Object.assign(stats, fromServer(res.features[0]?.attributes, kind));
        stats.empty = Math.max(0, total - stats.count);
        let values = null;
        if (kind === "number") values = await readValues(Math.min(cap, S.CURVE.MAX_VALUES)); // the median's and the curve's
        if (kind === "number" && !p.percentile) {
          if (values) stats.median = computeStats(values, "number").median;
          else { stats.median = null; notes.push(S.TEXT.NO_MEDIAN); }
        }
        const curve = kind === "number" ? await curveData(values, stats.count) : null;
        return { kind, stats, top: null, notes, curve, path: kind === "number" && !p.percentile ? "server+browser" : "server" };
      }
      const values = await readValues();
      if (!values) {
        countRequest("stats");
        stats.empty = await layer.queryFeatureCount(base(emptyWhere(field, kind)), { signal });
        stats.count = total - stats.empty;
        if (kind === "number") { notes.push(S.TEXT.NO_MEDIAN); }
        return { kind, stats: { ...stats, min: null, max: null, mean: null, sum: null, median: kind === "number" ? null : undefined }, top: null, notes, path: "count" };
      }
      const curve = kind === "number" ? await curveData(values, null) : null;
      return { kind, stats: { ...computeStats(values, kind), total }, top: null, notes, curve, path: "browser" };
    }

    // text, coded, identifier: the values by count
    if (p.groups) {
      const groups = [], seen = new Set();
      const num = Math.min(maxRecords, cap);
      let complete = true;
      for (let start = 0; ; start += num) {
        countRequest("stats");
        const res = await layer.queryFeatures({ ...base(valuedWhere(field, kind)), ...groupQuery(field, { orderBy: p.orderGroups }), ...(p.groupPages ? { start, num } : {}) }, { signal });
        let added = 0;
        for (const g of fromGroups(res.features, field)) if (!seen.has(g.value)) { seen.add(g.value); groups.push(g); added++; }
        if (groups.length >= cap) { complete = false; break; }
        // one request without paging: whole unless the server cut it at its record limit
        if (!p.groupPages) { complete = !res.exceededTransferLimit && res.features.length < maxRecords; break; }
        if (res.features.length < num && !res.exceededTransferLimit) break;
        if (!added) break; // a server that ignored the offset: nothing new, stop
      }
      let valued = groups.reduce((s, g) => s + g.count, 0);
      if (!complete) {
        countRequest("stats");
        stats.empty = await layer.queryFeatureCount(base(emptyWhere(field, kind)), { signal });
        valued = total - stats.empty;
        if (!p.orderGroups) return { kind, stats: { ...stats, unique: null, uniqueCap: cap }, top: null, notes: [S.TEXT.NO_TOP], path: "server" };
      } else stats.empty = Math.max(0, total - valued);
      const top = topValues(groups, { valued, complete });
      return { kind, stats: { ...stats, unique: top.unique, uniqueCap: cap }, top, notes, path: "server" };
    }
    const values = await readValues();
    if (!values) {
      countRequest("stats");
      stats.empty = await layer.queryFeatureCount(base(emptyWhere(field, kind)), { signal });
      return { kind, stats: { ...stats, unique: null, uniqueCap: cap }, top: null, notes: [S.TEXT.NO_TOP], path: "count" };
    }
    const c = computeStats(values, kind);
    const top = topValues(c.groups, { valued: c.count });
    return { kind, stats: { ...c, total, unique: top.unique }, top, notes, path: "browser" };
  }

  return {
    open,
    close,
    rowsChanged,
    reanchor,
    openMenu,
    closeMenu,
    // Esc: the menu, then the popover. True when it closed something.
    escape() { if (closeMenu(true)) return true; if (at) { close(true); return true; } return false; },
    // a tab's data changed (an edit): its cached numbers go
    forget(tab) { caches.delete(tab); },
    contains: (el) => menu.contains(el) || popover.contains(el),
    get field() { return at?.column.name ?? null; },
    get tab() { return at?.tab ?? null; },
    get menuOpen() { return !menu.hidden; },
    get state() { return at ? { field: at.column.name, kind: at.kind, total: at.total, filtersOn: at.filtersOn, cached: !!caches.get(at.tab)?.get(at.key), curve: curveNow?.state ?? null } : null; },
    popover,
    menu,
  };
}

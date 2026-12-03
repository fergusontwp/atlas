import { h } from "./dom.js";
import { REQUESTS } from "./config.js";
import { isDefaultRequestFilters, requestGroups, requestsDefaults, REQUEST_STATUS_KEYS, sanitizeRequestFilters } from "./requestsLogic.js";
import { createRequestRows } from "./requestRows.js";

// The Requests tab (section 81; the To-Do's request half, sections 76 to 80): the Activity block's tab for Citizen
// Requests, shown only while REQUESTS.ENABLED. Filters (small labels above, as the Call log's): Status (Active, Submitted,
// Received, In progress, "Closed, last N days" on resolutiondt (REQUESTS.CLOSED_WINDOW_DAYS), All) and Mine only
// (assignedto is me, or an open follow-up on the request is mine). No Time filter. Saved per browser (TAB.FILTER_KEY;
// the To-Do's keys are removed). They also filter the request points on the map (requests.js, the layer filter's
// activity part): active only by default, "Citizen Requests · filtered" in Layers otherwise, Reset filters.
// The rows in groups by status (requestsLogic.requestGroups: New · needs review, Received, In progress, Completed,
// Canceled), each under a larger bold header; a row is requestRows.js's (the request's own symbol).
//
// opts: { requests (requests.js), openStates () -> everyone's open follow-up states, rows (requestRows.js, shared with
// For you; made here when not given), storage }. Returns { el, refresh(),
// render(), filters, isDefault, set(partial), reset(), onChange(cb), symbolProbe(), state }.
export function createRequestsTab({ requests, openStates = () => [], rows = null, storage = globalThis.localStorage }) {
  const T = REQUESTS.TEXT, K = REQUESTS.TAB.FILTER_KEY;
  // the To-Do's saved filters are dropped (everyone starts once from the defaults)
  try { for (const old of REQUESTS.TAB.OLD_FILTER_KEYS ?? []) storage?.removeItem(old); } catch { /* nothing kept */ }
  const read = () => { try { return JSON.parse(storage?.getItem(K) ?? "null"); } catch { return null; } };
  let filters = sanitizeRequestFilters(read());
  const listeners = new Set();
  const save = () => { try { storage?.setItem(K, JSON.stringify(filters)); } catch { /* this visit only */ } };

  const statusLabel = (k) => { const l = T.STATUS_OPTIONS[k]; return typeof l === "function" ? l(REQUESTS.CLOSED_WINDOW_DAYS) : l; };
  const statusSel = h("calcite-select", { scale: "s", label: T.STATUS, class: "recent-filter rq-filter", oncalciteSelectChange: () => set({ status: statusSel.value }) },
    ...REQUEST_STATUS_KEYS.map((k) => h("calcite-option", { value: k, label: statusLabel(k), selected: filters.status === k }, statusLabel(k))));
  // calcite-checkbox's labelText draws its own label (Calcite 5.1)
  const mineBox = h("calcite-checkbox", { scale: "s", labelText: T.MINE_ONLY, checked: filters.mine, class: "rq-mine", oncalciteCheckboxChange: () => set({ mine: mineBox.checked }) });
  const filterRow = h("div", { class: "rq-filters" },
    h("div", { class: "recent-filter-field" }, h("span", { class: "recent-filter-label", ariaHidden: "true" }, T.STATUS), statusSel),
    h("div", { class: "rq-mine-field" }, mineBox));
  const resetLink = h("button", { type: "button", class: "table-link recent-reset rq-reset", onclick: () => reset() }, T.RESET);
  const note = h("div", { class: "plan-note rq-note", hidden: true });
  const list = h("div", { class: "rq-list", ariaLive: "polite" });
  const el = h("div", { class: "rq-pane" }, filterRow, resetLink, note, list);
  const rowMaker = rows ?? createRequestRows({ requests });

  let requestsList = [], status = "idle", message = "", me = null, seq = 0, groups = [];

  function syncControls() {
    if (statusSel.value !== filters.status) statusSel.value = filters.status;
    if (mineBox.checked !== filters.mine) mineBox.checked = filters.mine;
    resetLink.hidden = isDefaultRequestFilters(filters);
  }
  function set(partial) {
    filters = sanitizeRequestFilters({ ...filters, ...partial });
    save();
    syncControls();
    listeners.forEach((cb) => { try { cb({ ...filters }); } catch (err) { console.warn("Requests tab: a listener failed:", err?.message ?? String(err)); } });
    return refresh();
  }
  const reset = () => set({ ...requestsDefaults() });

  async function refresh() {
    const mine = ++seq;
    status = "loading";
    render();
    try {
      me = await requests.me();
      const found = await requests.list(filters, { myName: me?.name, now: Date.now() });
      if (mine !== seq) return;
      requestsList = found;
      status = "ready";
    } catch (err) {
      if (mine !== seq) return;
      status = "error";
      message = err?.message ?? String(err);
      console.warn("Requests tab: couldn't load the requests:", message);
    }
    render();
  }

  function render() {
    groups = requestGroups({ requests: requestsList, openStates: openStates(), filters, me, now: Date.now() });
    const empty = !groups.length;
    note.hidden = !(status === "loading" && empty) && status !== "error" && !(status === "ready" && empty);
    note.classList.toggle("ws-note-bad", status === "error");
    note.replaceChildren();
    if (status === "loading") note.textContent = T.LOADING;
    else if (status === "error") note.textContent = T.FAILED(message);
    else if (empty) {
      if (isDefaultRequestFilters(filters)) note.append(T.EMPTY);
      else note.append(T.EMPTY_FILTERED, " ", h("button", { type: "button", class: "table-link", onclick: () => reset() }, T.RESET));
    }
    list.replaceChildren(...groups.flatMap((g) => [h("h4", { class: "rq-group-head" }, T.GROUPS[g.key] ?? g.status), ...g.rows.map((r) => rowMaker.row(r, { rerender: render }))]));
  }

  syncControls();
  return {
    el, refresh, render, set, reset,
    symbolProbe: () => rowMaker.symbolProbe(groups.flatMap((g) => g.rows)),
    get filters() { return { ...filters }; },
    get isDefault() { return isDefaultRequestFilters(filters); },
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    get state() { return { status, filters: { ...filters }, requests: requestsList.length, groups: groups.map((g) => ({ key: g.key, ids: g.rows.map((r) => r.id), stale: g.rows.filter((r) => r.stale).map((r) => r.id) })) }; },
  };
}

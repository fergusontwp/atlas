import { copyAction } from "./copyCode.js";
import { perf } from "./perf.js";
import { NOTES } from "./config.js";
import { h } from "./dom.js";
import { openFollowups, recentRow, recentWhere, sortRecent } from "./recentLogic.js";
import { noteFrom } from "./notesLogic.js";
import { badgeExcludedKeys } from "./requestsLogic.js";
import { contactFrom, followupState } from "./contactLogic.js";

// The Activity block's Call log tab (section 63 as Recent; section 69 as the Log; renamed in section 81): the newest notes
// and contacts, newest first, with a click to go to the entry. The badges' rule (active; comment, contact or null
// entry_type; not origin detected), dated by event_date, else the creator date. Filters (one compact row under small
// labels): Show (All, Notes, Contacts), Time (7, 30, 90 days, All) and Mine only (written by me: the creator, ignoring
// case); All, All, unticked by default. They live in logFilters (saved per browser; stored as type, days, who) and the
// map's badges follow them too; "Reset filters" shows when any isn't its default.
// Up to LOG.MAX_READ entries are read for the filters and sorted here (an entry without event_date is dated by its creator
// date, which a server sort can't do); PAGE_SIZE are shown, "Show older" shows the next ones.
//
// A row: the feature label, a kind icon (a contact's method icon) and one line, then the date (with the time inside
// TIME_WITHIN_DAYS; the year only for another year) and the author: one line (a note's first line; a contact's "Phone call · Developer" and its first line); an amber or red
// mark for an open or overdue follow-up; imported entries keep their rule in small form. Never customer details (their
// fields are never read here). Click or Enter: openEntry(entry) (notesMap.js: the same path as a badge click) selects
// the feature, zooms to it and opens the Notes dialog at that entry, even when the map's filters hide the feature
// (section 82); one that can't be found gets a one-line note in its row and nothing opens.
//
// Requests (REQUESTS.ENABLED): nothing on a request is listed (section 84; the badges leave them out the same way,
// requestsLogic.badgeExcludedKeys): requests, their notes and contacts ("Emailed the requester" too) live in the
// Requests tab and the request dialog. Status-change entries are never rows.
//
// opts: { notesLayer, followups (its shared read: the follow-up marks), user () -> username, openEntry (entry) ->
// Promise of { ok, reason: "not-found" }, logFilters (logFilters.js) }.
// Returns { el, refresh(), setFilters(partial), state }.
export function createRecentPane({ notesLayer, followups = null, user = () => null, openEntry = null, logFilters }) {
  const B = NOTES.ACTIVITY_BLOCK, R = B.LOG, T = B.TEXT, F = NOTES.FIELDS;
  let filters = logFilters.filters;

  const option = (value, label, selected) => h("calcite-option", { value, label, selected }, label);
  const select = (label, options, onChange) => {
    const s = h("calcite-select", { scale: "s", label, class: "recent-filter", oncalciteSelectChange: () => onChange(s.value) }, ...options);
    return s;
  };
  const typeSel = select(T.SHOW, [option("all", T.SHOW_ALL, filters.type === "all"), option("notes", T.SHOW_NOTES, filters.type === "notes"), option("contacts", T.SHOW_CONTACTS, filters.type === "contacts"), option("emails", T.SHOW_EMAILS, filters.type === "emails")],
    (v) => setFilters({ type: v }));
  const daysSel = select(T.TIME, R.WINDOWS.map((d) => option(d === null ? "all" : String(d), d === null ? T.TIME_ALL : T.TIME_DAYS(d), filters.days === d)),
    (v) => setFilters({ days: v === "all" ? null : Number(v) }));
  // Mine only (section 81, the Who dropdown before): calcite-checkbox's labelText draws its own label (Calcite 5.1)
  const mineBox = h("calcite-checkbox", { scale: "s", labelText: T.MINE_ONLY, checked: filters.who === "mine", class: "recent-mine", oncalciteCheckboxChange: () => setFilters({ who: mineBox.checked ? "mine" : "all" }) });
  // each select under its small label (aria-hidden: each select carries its own label), the same width; the checkbox
  // beside them; they wrap to two rows when the pane is too narrow for their values (index.html, a container query)
  const field = (text, sel) => h("div", { class: "recent-filter-field" }, h("span", { class: "recent-filter-label", ariaHidden: "true" }, text), sel);
  const filterRow = h("div", { class: "recent-filters" }, field(T.SHOW, typeSel), field(T.TIME, daysSel), h("div", { class: "recent-mine-field" }, mineBox));
  const resetLink = h("button", { type: "button", class: "table-link recent-reset", hidden: logFilters.isDefault, onclick: () => logFilters.reset() }, T.RESET);
  const note = h("div", { class: "plan-note recent-note-line", hidden: true });
  const list = h("div", { class: "recent-list", ariaLive: "polite" });
  const more = h("calcite-button", { appearance: "outline", scale: "s", width: "full", class: "recent-more", hidden: true, onclick: () => { shown += R.PAGE_SIZE; render(); } }, T.SHOW_OLDER);
  const el = h("div", { class: "recent-pane" }, filterRow, resetLink, note, list, more);

  let entries = [], shown = R.PAGE_SIZE, status = "idle", message = "", seq = 0, controller = null, requests_ = 0;
  const rowNotes = new Map(); // objectId -> a one-line note (the feature wasn't found, or the filter hides it)
  const dayFormat = new Intl.DateTimeFormat(undefined, B.DAY_FORMAT), thisYear = new Intl.DateTimeFormat(undefined, B.DAY_FORMAT_THIS_YEAR), timeFormat = new Intl.DateTimeFormat(undefined, B.TIME_FORMAT);
  const day = (ms) => (new Date(ms).getFullYear() === new Date().getFullYear() ? thisYear : dayFormat).format(ms);

  // a change from here or elsewhere (Reset filters, the console): the list reads again while it is shown (a gate: the
  // badges and the legend wait for it, so all three change together), the controls follow
  const setFilters = (partial) => logFilters.set(partial);
  function syncControls() {
    for (const [sel, v] of [[typeSel, filters.type], [daysSel, filters.days === null ? "all" : String(filters.days)]]) if (sel.value !== v) sel.value = v;
    if (mineBox.checked !== (filters.who === "mine")) mineBox.checked = filters.who === "mine";
    resetLink.hidden = logFilters.isDefault;
  }
  logFilters.addGate((next) => { filters = next; syncControls(); return el.hidden || !el.isConnected ? null : refresh(); });
  logFilters.onChange((next) => { filters = next; syncControls(); });

  // the entries for the filters (the newest up to MAX_READ), sorted here
  // timed and tagged for the performance measurer (section 67; nothing while it is off)
  function refresh() { return perf.tag("recent", () => perf.time("recent:refresh", () => refreshNow())); }
  async function refreshNow() {
    const mine = ++seq;
    controller?.abort();
    const ctl = (controller = new AbortController());
    status = "loading";
    render();
    try {
      const state = await notesLayer.ensure();
      if (state.status !== "ready" || !state.layer) { status = "off"; render(); return; }
      const layer = state.layer, edit = state.edit ?? {};
      const has = { entryType: !!state.activity, origin: !!state.activity };
      const fieldNames = new Set((layer.fields ?? []).map((f) => f.name));
      const gid = state.globalIdField ?? layer.globalIdField ?? null;
      // only what a row shows: never the contact's name, phone or email
      const outFields = [layer.objectIdField, F.TEXT, F.AUTHOR_NAME, F.SOURCE_LAYER, F.SOURCE_ID, F.SOURCE_LABEL, F.STATUS, F.ENTRY_TYPE, F.EVENT_DATE, F.ORIGIN,
        F.CONTACT.METHOD, F.CONTACT.CUSTOMER_TYPE, F.ENTRY_CODE, F.EMAIL_FROM_NAME, F.EMAIL_SUBJECT, gid, edit.creatorField, edit.creationDateField].filter((n) => n && fieldNames.has(n));
      // the requests' entries are left out while REQUESTS.ENABLED (section 84): requests live in their own tab
      const where = recentWhere({ kind: filters.type, days: filters.days, mine: filters.who === "mine" ? user() : null, has, creatorField: edit.creatorField, createdField: edit.creationDateField, excludeKeys: badgeExcludedKeys() });
      const order = has.entryType ? `${F.EVENT_DATE} DESC` : edit.creationDateField ? `${edit.creationDateField} DESC` : null;
      const max = layer.capabilities?.query?.maxRecordCount ?? 1000;
      const rows = [];
      for (let start = 0; rows.length < R.MAX_READ; start += max) {
        requests_++;
        const { features, exceededTransferLimit } = await layer.queryFeatures({ where, outFields, returnGeometry: false, ...(order ? { orderByFields: [order] } : {}), start, num: Math.min(max, R.MAX_READ - rows.length) }, { signal: ctl.signal });
        rows.push(...features);
        if (!features.length || (features.length < max && !exceededTransferLimit)) break;
      }
      if (mine !== seq) return;
      entries = sortRecent(rows.map((f) => ({ ...noteFrom(f.attributes, layer.objectIdField, edit, F), ...contactFrom(f.attributes, F, gid) })));
      shown = R.PAGE_SIZE;
      status = "ready";
    } catch (err) {
      if (err?.name === "AbortError" || mine !== seq) return;
      status = "error";
      message = err?.message ?? String(err);
      console.warn("Activity: couldn't load recent notes and contacts:", message);
    }
    render();
  }

  function render() {
    const fu = followups?.last ? openFollowups(followupState([...(followups.last.entries ?? []), ...(followups.last.closings ?? [])])) : new Map();
    const domains = notesLayer.state.contactDomains ?? {};
    const rows = entries.slice(0, shown).map((e) => recentRow(e, { domains, followups: fu, day, time: (ms) => timeFormat.format(ms) }));
    note.hidden = !(status === "loading" && !entries.length) && status !== "error" && !(status === "ready" && !entries.length);
    note.classList.toggle("ws-note-bad", status === "error");
    note.replaceChildren();
    if (status === "loading") note.textContent = T.LOADING;
    else if (status === "error") note.textContent = T.FAILED(message);
    else if (status === "ready" && !entries.length) {
      if (logFilters.isDefault) note.append(T.EMPTY);
      else note.append(T.EMPTY_FILTERED, " ", h("button", { type: "button", class: "table-link", onclick: () => logFilters.reset() }, T.RESET));
    }
    list.replaceChildren(...rows.map((r, i) => row(r, entries[i])));
    more.hidden = entries.length <= shown;
  }

  // Copy email code (section 96): a small action in the row's head, once codes are on
  // section 98: never on an email entry (its code is only in its own menu, so staff don't spread it)
  const codeAction = (e) => (notesLayer.state.email?.codes && e && e.entryType !== NOTES.ENTRY_TYPES.EMAIL ? copyAction(e) : null);
  function row(r, e) {
    const text = (cls, value) => { const d = h("span", { class: cls }); d.textContent = value; return d; };
    const mark = r.followup ? h("span", { class: `recent-fu ${r.followup}`, title: r.followup === "overdue" ? T.FOLLOWUP_OVERDUE : T.FOLLOWUP_OPEN, ariaLabel: r.followup === "overdue" ? T.FOLLOWUP_OVERDUE : T.FOLLOWUP_OPEN }) : null;
    const el = h("div", { class: `recent-row${r.imported ? " imported" : ""}`, role: "button", tabIndex: 0 },
      h("div", { class: "recent-row-head" }, text("recent-label", r.label), mark, codeAction(e)),
      h("div", { class: "recent-row-line" }, h("calcite-icon", { icon: r.icon, scale: "s" }), text("recent-text", r.line)),
      h("div", { class: "recent-row-foot" }, text("recent-date", r.date), text("recent-author", r.author), r.imported ? text("recent-imported", T.IMPORTED) : null),
      rowNotes.has(r.objectId) ? text("recent-row-note", rowNotes.get(r.objectId)) : null);
    const go = async () => {
      if (!openEntry) return;
      const res = await openEntry(e).catch((err) => { console.warn("Activity: couldn't open the entry:", err?.message ?? err); return { ok: false, reason: "not-found" }; });
      if (res?.ok) { rowNotes.delete(r.objectId); return; }
      rowNotes.set(r.objectId, T.NOT_FOUND);
      render();
    };
    el.addEventListener("click", go);
    el.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); go(); } });
    return el;
  }

  return {
    el, refresh, setFilters, render,
    get state() { return { status, filters: { ...filters }, entries: entries.length, shown: Math.min(shown, entries.length), requests: requests_ }; },
  };
}

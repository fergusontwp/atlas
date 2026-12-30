import { copyAction } from "./copyCode.js";
import { markKey, newEmailMarks, seenTimes } from "./emailInboxLogic.js";
import { perf } from "./perf.js";
import { h } from "./dom.js";
import { EMAIL, NOTES, REQUESTS } from "./config.js";
import { revealSidebar } from "./sidebar.js";
import { assigneeName, cleanName, codeLabel, dayValue, dueFromDay, emailCounts, followupState, forYouItems, isExternalFollowup, isOverdue, methodIcon, sortFollowups } from "./contactLogic.js";
import { applyDueChange, dueChangePlan, groupMembers } from "./followupGroups.js";
import { createRecentPane } from "./activity.js";
import { createForYou } from "./forYou.js";
import { createRequestRows } from "./requestRows.js";
import { createRequestsTab } from "./requestsTab.js";
import { forYou as forYouModel, myRequestIds } from "./requestsLogic.js";

// Follow-ups (section 51): telling people about the follow-ups assigned to them, in Atlas, with no backend.
//
// At startup and every FOLLOWUP.POLL_MINUTES, the notes layer is asked for everyone's active follow-ups and for the
// active entries that close any of them (followup_of): one read, shared (section 62) by the header count, the Activity
// block and the notes and contacts badges on the map (onRefresh). The open ones are worked out in the browser
// (contactLogic.followupState: a retracted closing reopens). Volumes are small. After any add or retract in the Notes
// dialog it is asked again.
//
// The Activity block (#followups-block, in the markup, so the one-open rule covers it; laid out again in section 81), top
// to bottom:
//   For you (forYou.js): my open follow-ups from every source, overdue first then by due day, and, when I have the
//     intake role in the roster (REQUESTS.INTAKE_ROLE; notes.hasRole), the requests nobody has reviewed. A row: the due
//     day, the parcel, the customer's name when the contact has one (section 52; shown only here and in the dialog, never
//     in a heading, the console or a URL), the method icon, the customer type and the note's first line. Clicking a row
//     selects the parcel (as ?parcel= does), zooms to it and opens its Notes dialog scrolled to the entry (a request's
//     follow-up: the request dialog).
//   Two tabs: Requests (requestsTab.js; only while REQUESTS.ENABLED with a requests layer; its filters drive the request
//     points on the map) and Call log (activity.js; its filters drive the notes and contacts badges). With one tab there is
//     no tab bar. The last tab used is kept (ACTIVITY_BLOCK.TAB_KEY).
// The count is For you's (requestsLogic.forYou): the header button "For you (3)", in the danger color when any is
// overdue, hidden at 0, and the block's heading "Activity (3)" from the same refresh. The header button opens the block
// at For you; the Layers list's action on "Notes and contacts" opens the Call log tab.
//
// Off (nothing asked) when the notes layer has no follow-up fields or GlobalID, or no one is signed in: For you is hidden
// (unless I have the intake role) and the block is its tabs only.
// opts: { notesLayer, notes (notes.js), user () -> the signed-in username, openParcel (id) -> Promise of whether it was
// found (search.openParcel), logFilters (logFilters.js), requests (requests.js, or null) }. Returns viewer.followups:
// { refresh(), state, activity, forYou, requestsTab, … }.
export function setupFollowups({ notesLayer, notes, user = () => null, openParcel = null, logFilters, requests: requestsApi = null, inbox = null }) {
  const T = NOTES.CONTACT.TEXT;
  const dayFormat = new Intl.DateTimeFormat(undefined, NOTES.CONTACT.DAY_FORMAT);
  const day = (ms) => (Number.isFinite(ms) ? dayFormat.format(new Date(ms)) : "");
  const requests = { mine: 0, all: 0 };
  let mine = [], all = null, overdue = 0, status = "idle", message = "", timer = 0, asking = null, intake = false;
  let model = { items: [], count: 0, overdue: 0 };
  // Emails to file (section 96): inbox ({ mine(), open(item), onChange(cb) }), read with every refresh
  let emails = [], allEmails = []; // my own emails to file; every one, for an email filer (section 98)
  // the New email marker (section 96): my follow-ups with an email filed on their chain since I last opened them
  let marks = new Set();
  const readSeen = () => { try { return seenTimes(localStorage.getItem(EMAIL.SEEN_KEY)); } catch { return {}; } };
  function markSeen(e) {
    const k = markKey(e?.globalId);
    if (!k || !marks.has(k)) return;
    marks.delete(k);
    try { localStorage.setItem(EMAIL.SEEN_KEY, JSON.stringify(seenTimes({ ...readSeen(), [k]: Date.now() }))); } catch { /* this visit only */ }
    update();
  }
  const emailDay = new Intl.DateTimeFormat(undefined, EMAIL.DAY_FORMAT);
  let last = null; // the last read: { entries, closings, at }
  const refreshListeners = new Set();

  // ---- the header button
  const headerButton = h("calcite-button", { id: "followups-button", scale: "s", appearance: "outline-fill", kind: "brand", iconStart: "clock", hidden: true, onclick: () => showBlock() });
  const userEl = document.getElementById("user");
  const headerGroup = h("div", { class: "header-end" });
  userEl.replaceWith(headerGroup);
  headerGroup.append(headerButton, userEl);

  // ---- the block
  const B = NOTES.ACTIVITY_BLOCK;
  const block = document.getElementById("followups-block");
  block.heading = B.TEXT.HEADER(0);
  const requestsOn = !!(REQUESTS.ENABLED && requestsApi);
  try { for (const old of B.OLD_TAB_KEYS ?? []) localStorage.removeItem(old); } catch { /* nothing kept */ }
  const readPane = () => { try { return localStorage.getItem(B.TAB_KEY) === "calllog" ? "calllog" : "requests"; } catch { return "requests"; } };
  let pane = requestsOn ? readPane() : "calllog";
  const topTabs = h("calcite-segmented-control", { scale: "s", width: "full", label: B.TITLE, class: "activity-tabs", hidden: !requestsOn, oncalciteSegmentedControlChange: () => setPane(topTabs.value) },
    requestsOn ? h("calcite-segmented-control-item", { value: "requests", checked: pane === "requests" }, B.TEXT.TAB_REQUESTS) : null,
    h("calcite-segmented-control-item", { value: "calllog", checked: pane === "calllog" }, B.TEXT.TAB_LOG));
  // with one tab (no Requests): its name as a small heading instead of a one-item tab bar
  const singleTab = h("h4", { class: "activity-single-tab", hidden: requestsOn }, B.TEXT.TAB_LOG);
  let goToEntry = null; // notesMap.openEntry, once the badges are set up (setOpenEntry)
  const recent = createRecentPane({ notesLayer, logFilters, followups: { get last() { return last; } }, user, openEntry: (e) => (goToEntry ? goToEntry(e) : Promise.resolve({ ok: false, reason: "not-found" })) });
  const refreshButton = h("calcite-action", { slot: "control", icon: "refresh", text: T.LIST_REFRESH, scale: "s", class: "followups-refresh", onclick: (e) => { e.stopPropagation(); loadPane(); } });
  refreshButton.title = T.LIST_REFRESH;
  const note = h("div", { class: "plan-note followups-note", hidden: true }); // a row that can't be opened
  // the request rows (the request's own symbol), shared by For you and the Requests tab
  const requestRows = requestsOn ? createRequestRows({ requests: requestsApi }) : null;
  const requestsTab = requestsOn ? createRequestsTab({ requests: requestsApi, openStates: () => all ?? [], rows: requestRows }) : null;
  const forYou = createForYou({ followupRow: (st) => row(st), requestRow: requestRows ? requestRows.row : null, emailRow: inbox ? (e) => emailRow(e) : null });
  inbox?.onChange?.(() => refresh());
  // the request points on the map follow the Requests tab's filters (section 81; the To-Do's in section 76), from startup
  // on, whether the block is open or not; again when they change and after each refresh (Mine only's open follow-ups to
  // me may have changed)
  const applyMap = () => requestsTab && requestsApi.applyMapFilter(requestsTab.filters, { mineIds: myRequestIds(all ?? [], user()) });
  if (requestsTab) { requestsTab.onChange(applyMap); applyMap(); }
  block.append(refreshButton, forYou.el, note, topTabs, singleTab, ...(requestsTab ? [requestsTab.el] : []), recent.el);
  block.addEventListener("calciteBlockExpand", (e) => { if (e.target === block) loadPane(); });
  function setPane(p, { load: andLoad = true } = {}) {
    pane = p === "requests" && requestsOn ? "requests" : "calllog";
    if (requestsOn) { try { localStorage.setItem(B.TAB_KEY, pane); } catch { /* this visit only */ } }
    if (topTabs.value !== pane) topTabs.querySelectorAll("calcite-segmented-control-item").forEach((i) => { i.checked = i.value === pane; });
    if (requestsTab) requestsTab.el.hidden = pane !== "requests";
    recent.el.hidden = pane !== "calllog";
    if (andLoad && block.expanded) loadPane();
  }
  // the block's lists: For you (one shared read) and the tab shown
  const loadPane = () => Promise.all([refresh(), pane === "requests" ? requestsTab.refresh() : recent.refresh()]);
  setPane(pane, { load: false });

  // the open follow-ups among { entries, closings }
  const openOf = ({ entries, closings }) => sortFollowups([...followupState([...entries, ...closings]).values()].filter((s) => s.state !== "closed" && entries.includes(s.entry)));

  // the intake role (section 81): asked once (the roster's role column; notes.hasRole says once in the console when the
  // column is missing or nobody has the role)
  let intakeAsked = null;
  const isIntake = () => (intakeAsked ??= requestsOn && user() && notes.hasRole ? notes.hasRole(REQUESTS.INTAKE_ROLE).catch(() => false) : Promise.resolve(false));

  // my count, for the header
  // timed and tagged for the performance measurer (section 67; nothing while it is off)
  function refresh() { return perf.tag("follow-ups", () => perf.time("follow-ups:refresh", () => refreshNow())); }
  async function refreshNow() {
    if (inbox) {
      const got = await inbox.mine().catch((err) => { console.warn(EMAIL.TEXT.INBOX_FAILED(err?.message ?? String(err))); return null; });
      if (got) { emails = got.mine ?? []; allEmails = got.all ?? []; }
    }
    const state = await notesLayer.ensure();
    if (state.status !== "ready") { mine = []; update(); block.hidden = true; return; }
    block.hidden = false;
    const followupsOn = !!state.followups && !!user();
    intake = await isIntake();
    forYou.el.hidden = !followupsOn && !intake && !emails.length && !allEmails.length;
    if (!followupsOn) { // no follow-ups (no fields, no one signed in): For you holds new requests only, for the intake role
      if (requestsOn) await requestsApi.refresh();
      mine = [];
      status = "ready";
      update();
      return;
    }
    if (asking) return asking;
    asking = (async () => {
      try {
        requests.all++;
        if (status !== "ready") { status = "loading"; update(); }
        const read = await state.store.followups({ assignee: null });
        last = { ...read, at: Date.now() };
        all = openOf(read);
        // mine: assigned to me, and (section 91) the external follow-ups I sent (their sender owns them in Atlas)
        mine = forYouItems(all, user());
        if (EMAIL.ENABLED && state.store.emailsOn) {
          const owned = mine.filter((s) => String(s.entry?.followup?.to ?? "").toLowerCase() === String(user() ?? "").toLowerCase());
          const found = owned.length ? await state.store.emailsOn(owned.map((s) => s.entry.source)).catch((err) => { console.warn("Follow-ups: couldn't check for new emails:", err?.message ?? String(err)); return []; }) : [];
          marks = newEmailMarks(owned, found, readSeen());
        }
        if (requestsOn) { await requestsApi.refresh(); if (requestsTab.filters.mine) applyMap(); } // For you's new requests
        status = "ready";
        update();
        if (!block.hidden && block.expanded) { requestsTab?.render(); if (pane === "calllog") recent.refresh(); } // the poll refreshes an open Call log too
        refreshListeners.forEach((cb) => { try { cb(last); } catch (err) { console.warn("Follow-ups: a listener failed:", err?.message ?? String(err)); } });
      } catch (err) {
        status = "error";
        message = err?.message ?? String(err);
        update();
        console.warn("Follow-ups: couldn't check your follow-ups:", message);
      } finally {
        asking = null;
      }
    })();
    return asking;
  }
  // For you's list and the count (section 81: the header and the block's heading show For you's count)
  function update() {
    model = forYouModel({ myFollowups: mine, requests: requestsOn ? requestsApi.active : [], intake, now: Date.now(), isOverdue: (s) => isOverdue(s.due) });
    // the header counts my own emails only (the filers' group has its own count)
    forYou.show(model, { status, message, emails, allEmails });
    const n = model.count + emails.length;
    overdue = model.overdue;
    headerButton.hidden = n === 0;
    headerButton.textContent = B.TEXT.BUTTON(n);
    headerButton.kind = overdue ? "danger" : "brand";
    headerButton.title = B.TEXT.BUTTON_TITLE(n, overdue);
    headerButton.classList.toggle("overdue", overdue > 0);
    // the block's header says the same (section 55): "Activity (2)", no number at 0, the danger color when any is overdue
    block.heading = B.TEXT.HEADER(n);
    block.label = n ? B.TEXT.BUTTON_TITLE(n, overdue) : B.TITLE;
    block.classList.toggle("overdue", overdue > 0);
  }
  if (requestsOn) requestsApi.onChange(() => update()); // a request changed (the dialog's actions): For you's new requests

  function row(s, { showWho = false } = {}) {
    const e = s.entry;
    const domains = notesLayer.state.contactDomains ?? {};
    const late = isOverdue(s.due);
    const first = String(e.text ?? "").split(/\r?\n/).find((l) => l.trim()) ?? "";
    const customer = cleanName(e.contact?.name);
    const forward = e.entryType === NOTES.ENTRY_TYPES.CHANGE && e.source?.layerKey === REQUESTS.SOURCE_KEY;
    const text = (cls, value) => { const d = h("span", { class: cls }); d.textContent = value; return d; };
    const el = h("div", { class: `followups-row${late ? " overdue" : ""}`, role: "button", tabIndex: 0 },
      h("div", { class: "followups-row-head" }, text("followups-due", T.DUE_ON(day(s.due))), text("followups-label", e.source?.label ?? e.source?.idValue ?? "")),
      customer ? text("followups-customer", customer) : null,
      // a request's forward (a change entry with a follow-up, section 76) has no method or customer type: "Forwarded to you"
      h("div", { class: "followups-row-line" }, h("calcite-icon", { icon: forward ? "forward" : methodIcon(e.contact?.method), scale: "s" }),
        text("followups-type", forward ? (isExternalFollowup(e) ? REQUESTS.TEXT.FORWARD_ROW_SENT : REQUESTS.TEXT.FORWARD_ROW) : codeLabel(domains.customerType, e.contact?.customerType) ?? codeLabel(domains.method, e.contact?.method) ?? ""),
        showWho ? text("followups-who", assigneeName(e.followup)) : null),
      // an external follow-up I sent (section 91): who it waits on, "Waiting on Pat Kim (external)"
      // several outside people in one group: one row, waiting on all of them (forYouItems' members)
      isExternalFollowup(e) ? text("followups-waiting", T.WAITING_EXTERNAL((s.members ?? [s]).map((m) => assigneeName(m.entry.followup)).join(NOTES.CONTACT.TEXT.GROUP_NAMES_SEP))) : null,
      first ? text("followups-text", first) : null);
    // "New email" (section 96): cleared once I open the follow-up
    if (marks.has(markKey(e.globalId))) el.querySelector(".followups-row-head").append(h("calcite-chip", { scale: "s", kind: "brand", icon: "envelope", class: "followups-new-email" }, EMAIL.TEXT.NEW_EMAIL));
    const go = () => { markSeen(e); openEntry(e); };
    el.addEventListener("click", (ev) => { if (!ev.target.closest?.(".followups-due-change, .followup-form")) go(); });
    el.addEventListener("keydown", (ev) => { if (ev.target === el && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); go(); } });
    // Copy email code (section 96)
    if (notesLayer.state.email?.codes) el.querySelector(".followups-row-head").append(copyAction(e));
    // Change due date (section 83): a small action in the row's head; its form opens under the row
    if (canChangeDue()) {
      const action = h("calcite-action", { icon: "calendar", text: NOTES.CONTACT.TEXT.CHANGE_DUE, label: NOTES.CONTACT.TEXT.CHANGE_DUE, scale: "s", class: "followups-due-change", onclick: (ev) => { ev.stopPropagation(); dueForm(s, el); } });
      action.title = NOTES.CONTACT.TEXT.CHANGE_DUE;
      el.querySelector(".followups-row-head").append(action);
    }
    return el;
  }
  // an inbox email to file (section 96): its sender's name, subject and received day; "waiting since" once old
  function emailRow(e) {
    const text = (cls, value) => { const d = h("span", { class: cls }); d.textContent = value; return d; };
    const when = Number.isFinite(e.received) ? emailDay.format(new Date(e.received)) : "";
    const el = h("div", { class: `followups-row email-row${e.waiting ? " overdue" : ""}`, role: "button", tabIndex: 0 },
      h("div", { class: "followups-row-head" }, text("followups-due", e.waiting ? EMAIL.TEXT.WAITING_SINCE(when) : when), text("followups-label", e.fromName)),
      h("div", { class: "followups-row-line" }, h("calcite-icon", { icon: "envelope", scale: "s" }), text("followups-type", e.subject)));
    const go = () => inbox.open(e);
    el.addEventListener("click", go);
    el.addEventListener("keydown", (ev) => { if (ev.target === el && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); go(); } });
    return el;
  }
  const canChangeDue = () => notesLayer.state.canAdd && notesLayer.state.canUpdate && !!notesLayer.state.followups;
  // the form under a For you row: the new day, an optional reason, Save; every open member of the group moves to it, and
  // one change entry is added at the follow-up's own point (followupGroups.dueChangePlan, applyDueChange)
  function dueForm(s, rowEl) {
    if (rowEl.querySelector(".followup-form")) return;
    const CT = NOTES.CONTACT.TEXT;
    const msg = h("div", { class: "plan-note ws-note-bad followup-form-note", hidden: true });
    const picker = h("calcite-input-date-picker", { scale: "s", label: CT.DUE_NEW, overlayPositioning: "fixed", class: "followup-due-new", min: dayValue(Date.now()), value: dayValue(Math.max(s.due ?? 0, Date.now())) });
    const reason = h("calcite-input-text", { scale: "s", label: CT.DUE_REASON, placeholder: CT.DUE_REASON, class: "followup-due-reason", maxLength: 500 });
    const yes = h("calcite-button", { scale: "s", kind: "brand", class: "followup-due-save", onclick: () => submit() }, CT.DUE_SAVE);
    const no = h("calcite-button", { scale: "s", appearance: "outline", class: "followup-form-no", onclick: () => form.remove() }, CT.DUE_CANCEL);
    const form = h("div", { class: "followup-form" }, h("calcite-label", { scale: "s" }, CT.DUE_NEW, picker), h("calcite-label", { scale: "s" }, CT.DUE_REASON, reason), msg, h("div", { class: "note-confirm" }, yes, no));
    form.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Escape") form.remove(); });
    rowEl.append(form);
    requestAnimationFrame(() => picker.setFocus?.());
    async function submit() {
      const name = await notes.fullName?.().catch(() => null) ?? null;
      const plan = dueChangePlan(groupMembers(all ?? [], s), s, dueFromDay(picker.value), reason.value, { name }, { day: (t) => new Intl.DateTimeFormat(undefined, NOTES.CONTACT.DAY_FORMAT).format(new Date(t)) });
      if (plan.error) { msg.textContent = plan.error; msg.hidden = false; return; }
      yes.loading = true;
      yes.disabled = no.disabled = true;
      try {
        const st = notesLayer.state, e = s.entry;
        const where = await st.store.pointOf(e.objectId);
        if (!where) throw new Error(T.NOT_PARCEL(e.source?.label ?? ""));
        const target = { layerKey: e.source.layerKey, idValue: e.source.idValue, label: e.source.label, idField: e.source.idField ?? null };
        await applyDueChange(st.store, plan, target, where, { authorName: name, lengths: st.lengths, groupField: !!st.followupGroup, oidField: st.layer.objectIdField });
      } catch (err) {
        console.warn("Follow-ups: couldn't change the due date:", err?.message ?? String(err));
        yes.loading = false;
        yes.disabled = no.disabled = false;
        msg.textContent = CT.DUE_FAILED(err?.message ?? String(err));
        msg.hidden = false;
        return;
      }
      form.remove();
      await refresh(); // the row moves to its new place at once
    }
  }

  // select the entry's parcel, zoom to it, open its Notes dialog at the entry
  async function openEntry(e) {
    const src = NOTES.SOURCES.find((x) => x.key === e.source?.layerKey);
    // a follow-up on a request (a forward, section 76): the request selected, zoomed to, its dialog at the entry
    if (requestsApi && src?.key === REQUESTS.SOURCE_KEY) {
      const oid = await requestsApi.oidOf(String(e.source.idValue)).catch(() => null);
      const r = oid === null ? { ok: false } : await requestsApi.open(oid, { entry: e.objectId });
      if (!r.ok) { note.hidden = false; note.textContent = T.NOT_PARCEL(e.source?.label ?? ""); }
      return;
    }
    if (!src?.parcel || !openParcel) { note.hidden = false; note.textContent = T.NOT_PARCEL(e.source?.label ?? ""); return; }
    notes.close();
    const found = await openParcel(String(e.source.idValue));
    if (!found) return;
    const t = await notes.open({ entry: e.objectId });
    if (t && (t.layerKey !== e.source.layerKey || t.idValue !== String(e.source.idValue))) console.warn("Follow-ups: the selected parcel isn't the entry's parcel.");
  }

  // the header button: the block, scrolled to For you (the tab as it was); the Layers list's action on "Notes and
  // contacts": the Call log tab. which: "foryou" (default), "requests" or "calllog" ("followups" and "recent", the
  // names before section 81, still work from the console).
  function showBlock(which = "foryou") {
    const shell = block.closest("calcite-shell-panel");
    if (shell?.collapsed) shell.collapsed = false;
    block.hidden = false;
    revealSidebar(); // the activity search's results (section 103) lay over the blocks
    const w = which === "recent" ? "calllog" : which === "followups" ? "foryou" : which;
    if (w !== "foryou") setPane(w, { load: false });
    const was = block.expanded;
    block.expanded = true;
    if (was) loadPane(); // already open: no expand event
    (w === "foryou" ? forYou.el : block).scrollIntoView?.({ block: "nearest" });
  }

  // start: the layer (loaded now, not on the first selection), then every POLL_MINUTES; and after any add or retract
  notes.onChanged(() => { refresh(); if (block.expanded) loadPane(); });
  notesLayer.onChange(() => refresh());
  refresh();
  timer = setInterval(refresh, NOTES.CONTACT.FOLLOWUP.POLL_MINUTES * 60000);

  // viewer.followups.emailProbe() (section 57), for Jackson to run as an admin and as a non-admin Editor: how many
  // members the assignee list holds, how many came with an email visible, and whether the signed-in user is an admin.
  // Counts only: never an address or a username. It uses the same staff-list read as the composer (cached).
  async function emailProbe() {
    const r = await notes.staff();
    const counts = { ...emailCounts(r.list), admin: !!r.admin, ok: !!r.ok };
    console.info(T.EMAIL_PROBE(counts));
    return counts;
  }

  return {
    refresh, load: loadPane, emailProbe, button: headerButton, block,
    // the badges (section 62): cb({ entries, closings, at }) after every read; `last` the latest one (or null)
    onRefresh: (cb) => refreshListeners.add(cb),
    get last() { return last; },
    stop: () => clearInterval(timer),
    // viewer.activity (section 63; section 81): show("foryou" | "requests" | "calllog"), the Call log pane (recent);
    // setOpenEntry: notesMap.openEntry
    activity: { show: (which) => showBlock(which), recent: { refresh: () => recent.refresh(), setFilters: (f) => recent.setFilters(f), get state() { return recent.state; } }, get pane() { return pane; } },
    setOpenEntry: (fn) => { goToEntry = fn; },
    forYou, // For you (section 81)
    requestsTab, // the Requests tab (section 81), or null

    get state() { return { mine: mine.length, open: all ? all.length : null, overdue, count: model.count, intake, status, pane, forYou: forYou.state, requests: { ...requests } }; },
  };
}

import { fill, h } from "./dom.js";
import { NOTES, REQUESTS } from "./config.js";
import { actionPlan, addWeekdays, isPublic, publicCodes, publicControl, confirmNoteFor, entryAttributes, isClosedStatus, requestActions, requesterEmail, requestFollowups, requestFrom, statusSteps, stepClick, surveyOffer, whoAmI } from "./requestsLogic.js";
import { sameValue } from "./activityLogic.js";
import { contactHref, dayValue, dueFromDay, followupState, formatPhone, goodEmail, newContactRecord, writeInConfirm } from "./contactLogic.js";
import { toast } from "./toast.js";
import { emailChoices, refEntriesValue } from "./emailInboxLogic.js";
import { createEmailRefs } from "./emailRefs.js";
import { createWriteIn, fillAssignees, multiPickNote } from "./contactComposer.js";
import { groupCc, newGroupKey } from "./followupGroups.js";

// The request dialog (section 76): the Notes dialog, when its subject is a Citizen Request and REQUESTS.ENABLED, shows
// this panel above its timeline. The timeline, the composer ("+ Add note"), Retry logging and the section 49 stale
// check stay the Notes dialog's; this panel replaces the section 49 field-edit composer (editsEnabled stays false).
//
// Top to bottom: a small read-only grid (Location, Details, Requester: name, phone as a tel: link, email as a mailto:
// link; Assigned to, or "Not forwarded"; Public), the status steps (Submitted · Received · In Progress · Completed;
// Canceled crossed; a display, not buttons), then the actions for the status (requestsLogic.requestActions) and, under
// them, the small form of the one chosen. The requester's details are read from the requests layer and only shown here:
// never written to the notes layer, a log entry, a label, the console or a URL; the email only ever in the mailto: link.
//
// Each action, in this order (two services, so not atomic): (1) read the request again; if a field the action changes
// (and the status) differs from what the dialog showed: stop, "This request was changed by <editor> at <time>", the
// new values shown and the panel redrawn for them; (2) update the request (only what changes); (3) add the change entry
// (and one closing comment per further open follow-up), each once more after a pause if it fails, then "The request was
// saved, but its log entry wasn't" with Retry logging (the actions wait meanwhile; the detector also catches it).
//
// opts: { notesLayer, requests (counted: update, add), anchor () -> Promise of the entry's point, authorName () ->
// Promise of my full name, user () -> my username, staff () -> Promise of the follow-ups' staff list (staffDirectory:
// Forward's list, section 77), followupEmail (username) -> Promise of an address or null (the follow-ups' email fill),
// senderEmail () -> Promise of my roster email or null (section 78), onSaved (target) (the dialog reads the request and its list again), when (ms) -> a date and time, day (ms) -> a day }.
// Returns { el, open({ target, activity }), close(), setRecord(record), render(notes), read(names), state }.
export function createRequestPanel({ notesLayer, requests = {}, anchor, authorName = async () => null, user = () => null, staff = async () => ({ list: [] }),
  followupEmail = async () => null, senderEmail = async () => null, previewFor = async () => null, requestsView = () => null, onSaved = () => {},
  when = (t) => new Date(t).toLocaleString(), day = (t) => new Date(t).toLocaleDateString() } = {}) {
  const R = REQUESTS.TEXT, F = REQUESTS.FIELDS, T = NOTES.TEXT;
  const grid = h("dl", { class: "request-grid" });
  const steps = h("ol", { class: "request-steps", ariaLabel: R.STEPS_LABEL });
  const actions = h("div", { class: "request-actions" });
  const form = h("div", { class: "request-form", hidden: true });
  const note = h("div", { class: "plan-note request-note", ariaLive: "polite", hidden: true });
  const retry = h("calcite-button", { scale: "s", appearance: "outline", iconStart: "refresh", class: "request-retry", hidden: true, onclick: () => retryLogging() }, T.RETRY_LOGGING);
  const rights = h("div", { class: "plan-note request-rights", hidden: true }, R.RIGHTS);
  // the question line (section 77): after Email requester opens the mail, "Did you send the email?"; after Mark received,
  // "Let the requester know?". Answering is the only way anything is logged; any other action or closing drops it.
  const ask = h("div", { class: "request-ask", ariaLive: "polite", hidden: true });
  // section 94: "Shown on the map, but hidden by the Requests filters." with Show all, while that is so
  const hiddenNote = h("div", { class: "plan-note request-hidden-note", hidden: true, ariaLive: "polite" });
  const el = h("section", { class: "request-panel", hidden: true }, hiddenNote, grid, steps, rights, actions, form, note, ask, retry);
  function syncHidden() {
    const v = requestsView?.();
    const id = request()?.id ?? target?.idValue ?? null;
    const on = !!v?.hidden && id !== null && String(v.hidden) === String(id);
    hiddenNote.hidden = !on;
    if (on && !hiddenNote.childNodes.length) hiddenNote.append(R.HIDDEN_BY_FILTERS, " ", h("button", { type: "button", class: "table-link request-show-all", onclick: () => v?.showAll?.() }, R.SHOW_ALL));
    if (!on) hiddenNote.replaceChildren();
  }

  let target = null, activity = null, record = null, notes = [], busy = false, pending = null, formKind = null;
  const request = () => (record ? requestFrom({ ...record.values, OBJECTID: activity?.oid }, { personal: true }) : null);
  const say = (text, bad = false) => { note.textContent = text; note.hidden = !text; note.classList.toggle("ws-note-bad", bad); };
  const text = (tag, cls, value) => { const e = h(tag, { class: cls }); e.textContent = value ?? ""; return e; };

  // ---- the grid, the steps, the actions
  function renderGrid(r) {
    const row = (label, ...value) => [text("dt", "request-key", label), h("dd", { class: "request-value" }, ...value)];
    const who = r.requester ?? {};
    const person = [];
    const name = [who.firstName, who.lastName].filter(Boolean).join(" ");
    if (name) person.push(text("span", "request-person", name));
    for (const [kind, value] of [["phone", formatPhone(who.phone)], ["email", who.email]]) {
      if (!value) continue;
      const href = contactHref(kind, value);
      const node = href ? h("a", { class: "request-link", href }) : h("span", {});
      node.textContent = value;
      person.push(node);
    }
    const publicView = r.publicView === null ? "" : /^(yes|y|true|1)$/i.test(r.publicView) ? R.YES : /^(no|n|false|0)$/i.test(r.publicView) ? R.NO : r.publicView;
    // section 94: a switch for users who can update the request (and add its entry), when the field's domain gives the
    // two codes; else the read-only text, as before
    const codes = publicCodes((activity?.editor?.fields?.() ?? []).find((f) => f.name === REQUESTS.FIELDS.publicView));
    const rg = rightsOf(r);
    const canSwitch = publicControl({ codes, canUpdate: rg.canUpdate, canAdd: rg.canAdd }) === "switch";
    const publicNode = canSwitch ? h("calcite-switch", { scale: "s", class: "request-public-switch", label: R.PUBLIC_SWITCH, checked: isPublic(r.publicView, codes),
      labelTextEnd: isPublic(r.publicView, codes) ? R.PUBLIC_ON : R.PUBLIC_OFF,
      disabled: busy || !!pending || formKind !== null, oncalciteSwitchChange: (e) => askPublic(e.target, codes) }) : publicView;
    grid.replaceChildren(
      ...row(R.LOCATION, r.location ?? ""), ...row(R.DETAILS, text("span", "request-details", r.details ?? "")),
      ...(person.length ? row(R.REQUESTER, h("span", { class: "request-person-line" }, ...person)) : []),
      ...row(R.ASSIGNED_TO, r.assignedTo ?? text("span", "request-none", R.NOT_FORWARDED)),
      // who closed it (section 83), once closed
      ...(isClosedStatus(r.status) && r.closedBy ? row(R.CLOSED_BY, r.closedBy) : []), ...row(R.PUBLIC, publicNode));
  }
  // The steps (section 77): every step but the current one is a button (a user who can change the request, no form
  // open): a click opens a small confirm (stepClick), Completed opens the Complete form. Enter and Space press it.
  function renderSteps(r) {
    const { steps: list, canceled } = statusSteps(r.status);
    const rg = rightsOf(r);
    const can = rg.canUpdate && rg.canAdd && !busy && !pending && formKind === null;
    steps.classList.toggle("canceled", canceled);
    steps.replaceChildren(...list.map((s) => {
      const parts = [h("span", { class: "request-step-dot", ariaHidden: "true" }), text("span", "request-step-label", s.code)];
      const click = stepClick(r.status, s.code);
      const inner = can && click.kind !== "none"
        ? [h("button", { type: "button", class: "request-step-button", title: R.STEP_TO(s.code), ariaLabel: R.STEP_TO(s.code), onclick: () => chooseStep(s.code) }, ...parts)]
        : parts;
      const li = h("li", { class: `request-step ${s.state}` }, ...inner);
      if (s.state === "current" || (s.state === "done" && s.code === REQUESTS.STATUS.COMPLETED)) li.setAttribute("aria-current", "step");
      return li;
    }), ...(canceled ? [h("li", { class: "request-step canceled-mark", ariaCurrent: "step" }, text("span", "request-step-label", REQUESTS.STATUS.CANCELED))] : []));
  }
  const openFollowups = () => requestFollowups(followupState(notes).values(), target?.idValue);
  function rightsOf(r) {
    const s = notesLayer.state;
    return { canUpdate: !!activity?.editor?.canUpdate, canAdd: !!s.canAdd, followups: !!s.followups, email: !!goodEmail(r.requester?.email) };
  }
  const LABELS = { receive: R.RECEIVE, progress: R.PROGRESS, forward: R.FORWARD, complete: R.COMPLETE, cancel: R.CANCEL, email: R.EMAIL };
  const ICONS = { receive: "check", progress: "arrow-right", forward: "send", complete: "check-circle", cancel: "x-circle", contact: "phone", email: "envelope" };
  function renderActions(r) {
    const rg = rightsOf(r);
    rights.hidden = rg.canUpdate || !rg.canAdd;
    const list = requestActions(r.status, rg);
    actions.replaceChildren(...list.map((a) => {
      const label = a.key === "forward" && r.status === REQUESTS.STATUS.IN_PROGRESS ? R.FORWARD_AGAIN : LABELS[a.key];
      const b = h("calcite-button", { scale: "s", appearance: a.primary ? "solid" : "outline", kind: a.key === "cancel" ? "neutral" : "brand", iconStart: ICONS[a.key],
        class: `request-action request-${a.key}`, disabled: busy || !!pending || formKind !== null || !!a.disabled, onclick: () => choose(a.key) }, label);
      // no valid requester email (section 85): Email requester shown, disabled, with the reason as its tooltip
      if (a.disabled && a.key === "email") { b.title = EM.TEXT.NO_EMAIL; b.label = EM.TEXT.NO_EMAIL; }
      return b;
    }));
  }
  function render(list = notes) {
    notes = list ?? [];
    const r = request();
    el.hidden = !target || !r;
    if (!r) return;
    syncHidden();
    renderGrid(r);
    renderSteps(r);
    renderActions(r);
  }

  // ---- the actions
  function choose(key) {
    if (busy || pending) return;
    say("");
    clearAsk();
    if (key === "receive") return run("receive", {}).then((ok) => { if (ok) offerEmail("received"); });
    if (key === "progress") return run("progress", {});
    if (key === "email") return emailRequester("blank");
    showForm(key);
  }
  function closeForm() { formKind = null; form.hidden = true; form.replaceChildren(); render(); }
  // The Public switch changed (section 94): put it back until confirmed; one confirm line, then setPublic (the stale
  // check, publicview with the domain's code, a change entry "Public: Yes → No").
  function askPublic(sw, codes) {
    const want = sw.checked;
    sw.checked = !want;
    if (busy || pending || formKind !== null) return;
    say("");
    clearAsk();
    formKind = "public";
    const go = h("calcite-button", { scale: "s", class: "request-public-yes", onclick: async () => {
      go.loading = true;
      go.disabled = no.disabled = true;
      const ok = await run("setPublic", { value: want ? codes.yes : codes.no, names: codes.names });
      go.loading = false;
      go.disabled = no.disabled = false;
      if (ok) closeForm();
    } }, R.PUBLIC_YES);
    const no = h("calcite-button", { scale: "s", appearance: "outline", kind: "neutral", class: "request-public-no", onclick: () => { if (!busy) closeForm(); } }, R.PUBLIC_NO);
    form.replaceChildren(h("div", { class: "request-form-fields" }, text("div", "request-ask-text request-public-ask", want ? R.PUBLIC_ASK_SHOW : R.PUBLIC_ASK_HIDE)), h("div", { class: "note-confirm" }, go, no));
    form.hidden = false;
    render();
    requestAnimationFrame(() => go.setFocus?.());
  }
  // a step clicked (section 77): Complete's form for Completed, else the confirm
  function chooseStep(to) {
    if (busy || pending || formKind !== null) return;
    const r = request();
    const c = stepClick(r?.status, to);
    if (c.kind === "none") return;
    say("");
    clearAsk();
    if (c.kind === "form") return showForm(c.action);
    formKind = "status";
    const note2 = h("calcite-input-text", { scale: "s", label: R.STEP_NOTE, placeholder: R.STEP_NOTE, maxLength: NOTES.MAX_CHARS, class: "request-step-note" });
    const go = h("calcite-button", { scale: "s", class: "request-step-yes", onclick: async () => {
      go.loading = true;
      go.disabled = no.disabled = true;
      const ok = await run("setStatus", { status: c.to, note: String(note2.value ?? "") });
      go.loading = false;
      go.disabled = no.disabled = false;
      if (ok) closeForm();
    } }, R.STEP_YES);
    const no = h("calcite-button", { scale: "s", appearance: "outline", kind: "neutral", class: "request-step-no", onclick: () => { if (!busy) closeForm(); } }, R.STEP_NO);
    form.replaceChildren(h("div", { class: "request-form-fields" }, text("div", "request-ask-text request-step-ask", R.STEP_ASK(r.status, c.to)),
      c.hidden ? text("div", "plan-note request-step-warning", R.STEP_HIDDEN) : null,
      c.clearsDate ? text("div", "plan-note request-step-clears", R.STEP_CLEARS) : null, note2), h("div", { class: "note-confirm" }, go, no));
    form.hidden = false;
    render();
    requestAnimationFrame(() => note2.setFocus?.());
  }
  const refsPicker = () => (notesLayer.state.email?.on && notesLayer.state.email?.has?.REF_ENTRIES ? createEmailRefs(emailChoices(notes), { day }) : { el: null, values: () => [] });
  function showForm(kind) {
    formKind = kind;
    const r = request();
    const bad = h("div", { class: "plan-note ws-note-bad request-form-note", hidden: true });
    const fail = (m) => { bad.textContent = m; bad.hidden = !m; };
    const back = h("calcite-button", { scale: "s", appearance: "outline", kind: "neutral", class: "request-form-back", onclick: () => { if (!busy) closeForm(); } }, R.BACK);
    const length = (field) => activity?.editor?.fields?.().find((f) => f.name === field)?.length || NOTES.MAX_CHARS;
    let fields, yes, read;
    // "Based on an email (optional)" on Complete and Cancel (section 96): the request's email entries
    let refs = { el: null, values: () => [] };
    let confirmed = null; // the write-in confirm line already shown (section 91)
    const confirmEl = h("div", { class: "plan-note writein-confirm", role: "status", hidden: true });
    if (kind === "forward") {
      // several people (section 83): selection-mode multiple; one due day and one message for all
      const who = h("calcite-combobox", { scale: "s", label: R.FORWARD_TO, placeholder: NOTES.CONTACT.TEXT.STAFF_PLACEHOLDER, selectionMode: "multiple", allowCustomValues: false, overlayPositioning: "fixed", class: "request-forward-to" });
      const due = h("calcite-input-date-picker", { scale: "s", label: R.FORWARD_DUE, overlayPositioning: "fixed", class: "request-forward-due", min: dayValue(Date.now()), value: dayValue(addWeekdays(Date.now(), REQUESTS.FORWARD_DAYS)) });
      const message = h("calcite-text-area", { scale: "s", rows: 3, resize: "vertical", label: R.FORWARD_MESSAGE, maxLength: NOTES.MAX_CHARS, class: "request-forward-message" });
      // the follow-ups' own list (section 77): the same read, cache and picker as a follow-up's assignee
      let list = [], writeInsOn = false, rosterSave = null;
      const writeIn = createWriteIn(who, { enabled: () => writeInsOn, people: () => list, saver: () => rosterSave }); // sections 91, 92: someone not on the list
      staff().catch(() => ({ list: [], ok: false })).then((r2) => {
        list = r2.list ?? [];
        writeInsOn = !!r2.writeIns;
        rosterSave = r2.rosterSave ?? null;
        fillAssignees(who, list);
        if (!r2.ok) fail(R.STAFF_FAILED);
      });
      // two or more people: one email each, one CC for the sender (section 87)
      fields = [h("calcite-label", { scale: "s" }, R.FORWARD_TO, who), writeIn.el, multiPickNote(who), h("calcite-label", { scale: "s" }, R.FORWARD_DUE, due), h("calcite-label", { scale: "s" }, R.FORWARD_MESSAGE, message)];
      yes = R.FORWARD_YES;
      read = () => {
        // in pick order (selectedItems keeps the order they were picked in); value is the fallback
        const picked = (who.selectedItems?.length ? who.selectedItems.map((i) => i.value) : [who.value].flat()).filter(Boolean);
        // the name written to assignedto: the person's plain full name in the list, never the title (section 83); the
        // email: the follow-ups' fill at saving
        const to = picked.map((u) => list.find((x) => x.username === u) ?? writeIn.find(u)).filter(Boolean).map((p) => ({ username: p.username, name: p.fullName || p.name, email: null }));
        return { to, due: dueFromDay(due.value), message: String(message.value ?? "") };
      };
      requestAnimationFrame(() => who.setFocus?.());
    } else if (kind === "complete") {
      refs = refsPicker();
      const resolution = h("calcite-text-area", { scale: "s", rows: 3, resize: "vertical", label: R.RESOLUTION, maxLength: length(F.resolution), class: "request-resolution", value: r?.resolution ?? "" });
      const internal = h("calcite-text-area", { scale: "s", rows: 2, resize: "vertical", label: R.INTERNAL_NOTE, maxLength: NOTES.MAX_CHARS, class: "request-internal-note" });
      fields = [h("calcite-label", { scale: "s" }, R.RESOLUTION, resolution), h("calcite-label", { scale: "s" }, R.INTERNAL_NOTE, internal), refs.el];
      yes = R.COMPLETE_YES;
      read = () => ({ resolution: String(resolution.value ?? ""), note: String(internal.value ?? ""), refs: refs.values() });
      requestAnimationFrame(() => resolution.setFocus?.());
    } else {
      const reason = h("calcite-input-text", { scale: "s", label: R.CANCEL_REASON, maxLength: length(F.resolution), class: "request-cancel-reason" });
      refs = refsPicker();
      fields = [h("calcite-label", { scale: "s" }, R.CANCEL_REASON, reason), refs.el];
      yes = R.CANCEL_YES;
      read = () => ({ reason: String(reason.value ?? ""), refs: refs.values() });
      requestAnimationFrame(() => reason.setFocus?.());
    }
    const go = h("calcite-button", { scale: "s", kind: kind === "cancel" ? "danger" : "brand", class: "request-form-yes", onclick: async () => {
      const input = read();
      // a forward's group key (section 83): new for every forward, also for one person
      if (kind === "forward") input.group = newGroupKey(crypto.randomUUID());
      const check = actionPlan(kind, r, input, {}, {});
      if (check.error) { fail(check.error); return; }
      // section 97: the linked emails must all fit ref_entries (never a cut code), before anything is saved
      const refsFit = input.refs?.length ? refEntriesValue(input.refs, notesLayer.state.lengths?.[NOTES.FIELDS.REF_ENTRIES] ?? Infinity) : {};
      if (refsFit.error) { fail(refsFit.error); return; }
      fail("");
      // the typo guard (section 91): a write-in's full address shown once before saving; pressing again saves
      const confirmLine = kind === "forward" ? writeInConfirm(input.to) : null;
      if (confirmLine && confirmed !== confirmLine) { confirmed = confirmLine; confirmEl.textContent = confirmLine; confirmEl.hidden = false; return; }
      go.loading = true;
      go.disabled = back.disabled = true;
      const ok = await run(kind, input);
      go.loading = false;
      go.disabled = back.disabled = false;
      if (ok) closeForm();
      // the feedback survey (section 85): after Complete, and after Cancel when SURVEY_ON lists it
      if (ok && (kind === "complete" || kind === "cancel")) offerEmail("closed");
    } }, yes);
    form.replaceChildren(h("div", { class: "request-form-fields" }, ...fields), bad, confirmEl, h("div", { class: "note-confirm" }, go, back));
    form.hidden = false;
    renderActions(r);
  }
  async function me() {
    const [name, list] = await Promise.all([authorName().catch(() => null), staff().then((r) => r.list ?? []).catch(() => [])]);
    return whoAmI({ username: user(), fullName: name }, list);
  }

  // Run one action: the stale check, the request, the entries. Resolves to whether the request was saved.
  async function run(kind, input) {
    if (busy || pending || !record) return false;
    const asked = target, editor = activity.editor, oid = activity.oid;
    busy = true;
    render();
    say(R.SAVING);
    const done = (message = "", bad = false) => { busy = false; say(message, bad); render(); };
    let shown = request();
    const lengths = Object.fromEntries((editor.fields?.() ?? []).filter((f) => f.length > 0).map((f) => [f.name, f.length]));
    const user0 = await me();
    let plan = actionPlan(kind, shown, input, user0, { now: Date.now(), openFollowups: openFollowups(), lengths, day: dayLabel });
    if (plan.error) { done(plan.error, true); return false; }
    // 1. has anyone changed what this action changes?
    let fresh;
    try {
      requests.read = (requests.read ?? 0) + 1;
      fresh = await editor.read(oid, Object.keys(record.values));
      if (!fresh) throw new Error("the request is no longer in its layer");
    } catch (err) {
      console.warn("Requests: couldn't read the request again:", err?.message ?? String(err)); // the message only
      done(T.REQUEST_FAILED(err?.message ?? String(err)), true);
      return false;
    }
    if (asked !== target) { busy = false; return false; }
    const stale = plan.watch.filter((f) => !sameValue(record.values[f], fresh.values[f]));
    if (stale.length) {
      record = { ...record, ...fresh, values: { ...record.values, ...fresh.values } };
      const labels = { [F.status]: REQUESTS.LABELS.STATUS, [F.assignedTo]: REQUESTS.LABELS.ASSIGNED_TO, [F.resolution]: REQUESTS.LABELS.RESOLUTION, [F.resolutionDate]: REQUESTS.LABELS.RESOLUTION_DATE, [F.closedBy]: REQUESTS.LABELS.CLOSED_BY };
      const value = (f) => { const v = fresh.values[f]; return v === null || v === undefined || v === "" ? T.NONE : f === F.resolutionDate ? day(v) : String(v); };
      done([T.STALE(fresh.editor, when(fresh.edited)), ...stale.map((f) => T.STALE_LINE(labels[f] ?? f, value(f)))].join(" "), true);
      onSaved(asked, { reloadOnly: true, record });
      return false;
    }
    // 2. the request
    try {
      requests.update = (requests.update ?? 0) + 1;
      await editor.update(oid, plan.updates);
    } catch (err) {
      console.warn("Requests: couldn't update the request:", err?.message ?? String(err)); // the message only
      done(T.REQUEST_FAILED(err?.message ?? String(err)), true);
      return false;
    }
    record = { ...record, values: { ...record.values, ...plan.updates } };
    // 3. the entries (the change entry, then any closing comments)
    pending = { target: asked, refs: input?.refs ?? [], entries: plan.entries, forward: kind === "forward" ? plan.entries.map((e) => e.followup).filter(Boolean) : null, status: plan.updates[F.status] ?? shown.status };
    const ok = await logPending(true);
    busy = false;
    if (!ok) { render(); onSaved(asked, { record }); return true; }
    say(R.SAVED(pending?.status ?? plan.updates[F.status] ?? shown.status));
    pending = null;
    render();
    onSaved(asked, { record });
    return true;
  }
  const dayFormat = new Intl.DateTimeFormat("en-US", REQUESTS.DAY_FORMAT);
  const dayLabel = (t) => dayFormat.format(new Date(t));

  // pending.entries, all in one edit (section 83: all or none, so a forward to several people is never half written);
  // a failure is tried once more after a pause (retry: true), then Retry logging
  async function logPending(retryOnce) {
    const p = pending;
    const store = notesLayer.state.store, s = notesLayer.state;
    const changesMax = Math.min(NOTES.ACTIVITY.CHANGES_MAX_CHARS, s.lengths?.[NOTES.FIELDS.CHANGES] || Infinity);
    const once = async () => {
      p.where ??= await anchor();
      p.name ??= await authorName().catch(() => null);
      const eventDate = Date.now();
      // one CC per group (section 85): the sender's email on the forward's first person only
      if (s.followupCc && !p.cc) {
        const sender = { username: user(), email: await senderEmail().catch(() => null) };
        const idx = p.entries.map((e, i) => (e.followup ? i : -1)).filter((i) => i >= 0);
        const withCc = groupCc(idx.map((i) => p.entries[i].followup), sender);
        idx.forEach((i, k) => { p.entries[i] = { ...p.entries[i], followup: withCc[k] }; });
        p.cc = true;
      }
      const adds = [];
      for (let i = 0; i < p.entries.length; i++) {
        let entry = p.entries[i];
        // each forwarded person's email for the follow-up flow: the follow-ups' own fill (section 57: the staff list's,
        // then the roster's); never logged
        if (entry.followup && s.followupEmail && !entry.followup.toEmail) entry = p.entries[i] = { ...entry, followup: { ...entry.followup, toEmail: await followupEmail(entry.followup.to, entry.followup.toName).catch(() => null) } };
        // the sender's email (section 78: my roster row) on a forward; never logged
        if (entry.followup && s.followupFromEmail && entry.followup.fromEmail === undefined) entry = p.entries[i] = { ...entry, followup: { ...entry.followup, fromEmail: await senderEmail().catch(() => null) } };
        const a = entryAttributes(entry, p.target, { authorName: p.name, lengths: s.lengths, followups: !!s.followups, emailField: !!s.followupEmail, fromEmailField: !!s.followupFromEmail, groupField: !!s.followupGroup, ccField: !!s.followupCc, externalField: !!s.followupExternal, changesMax, eventDate });
        if (a.error) throw new Error(a.error);
        // the change entry (the first) carries the emails it is based on (section 96)
        if (i === 0 && p.refs?.length && s.email?.has?.REF_ENTRIES) {
          const v = refEntriesValue(p.refs, s.lengths?.[NOTES.FIELDS.REF_ENTRIES] ?? Infinity).value; // checked before saving
          if (v) a.attributes[NOTES.FIELDS.REF_ENTRIES] = v;
        }
        adds.push({ attributes: a.attributes, point: p.where.point, wkid: p.where.wkid });
      }
      requests.add = (requests.add ?? 0) + adds.length;
      await store.edits({ adds, image: await previewFor(adds.map((a) => a.attributes)) }); // section 93: the map preview on external entries
    };
    try {
      await once();
    } catch (err) {
      if (retryOnce) {
        console.warn("Requests: the log entries failed; trying once more:", err?.message ?? String(err));
        await new Promise((r) => setTimeout(r, NOTES.ACTIVITY.RETRY_DELAY_MS));
        try { await once(); } catch (again) { return failed(again); }
      } else return failed(err);
    }
    p.entries = [];
    return true;
    function failed(err) {
      console.warn("Requests: couldn't add the log entry:", err?.message ?? String(err)); // the message only
      say(T.LOG_FAILED(err?.message ?? String(err)), true);
      retry.hidden = false;
      return false;
    }
  }
  async function retryLogging() {
    if (!pending || busy) return;
    busy = true;
    retry.loading = true;
    render();
    const ok = await logPending(false);
    busy = false;
    retry.loading = false;
    if (ok) {
      const p = pending;
      pending = null;
      retry.hidden = true;
      say(R.SAVED(p.status));
      onSaved(p.target, { record });
    }
    render();
  }

  // The requester emails (section 77; templated in section 85, requestsLogic.requesterEmail): a mailto: link to the
  // requester's email (the address and first name only there), opened in the user's mail program, then the question
  // "Did you send the email?" with a note: Yes logs a contact entry (method Email, the customer named by
  // REQUESTER_NAME) with the note; No, another action or closing the dialog logs nothing. kind: "blank" (the Email
  // requester button: the subject only), "received" (after Mark received), "closed" (the feedback survey, after
  // Complete). A template's note is prefilled ("Received email sent. ", the cursor at its end, a hint under it); the
  // blank email's is empty. A link past MAX_MAILTO still opens, with a one-line warning.
  const EM = REQUESTS.EMAIL;
  function clearAsk() { ask.hidden = true; ask.replaceChildren(); ask.classList.remove("request-ask-stack"); }
  let warnedUnknown = false, warnedSurvey = false;
  function emailRequester(kind = "blank") {
    const r = request();
    const mail = requesterEmail(kind, r, r?.requester?.email);
    if (!mail) return;
    if (mail.unknown.length && !warnedUnknown) { warnedUnknown = true; console.warn(EM.TEXT.UNKNOWN(mail.unknown)); }
    clearAsk();
    const a = h("a", { href: mail.url, hidden: true });
    el.append(a);
    a.click();
    a.remove();
    const asked = target;
    const n = confirmNoteFor(kind);
    const noteInput = h("calcite-input-text", { scale: "s", label: R.EMAIL_NOTE, placeholder: n.placeholder, value: n.value, maxLength: NOTES.MAX_CHARS, class: "request-email-note" });
    const yes = h("calcite-button", { scale: "s", class: "request-email-yes", onclick: async () => {
      yes.loading = true;
      yes.disabled = no.disabled = true;
      const ok = await logEmail(asked, String(noteInput.value ?? "").trim());
      if (ok && asked === target) clearAsk();
      else { yes.loading = false; yes.disabled = no.disabled = false; }
    } }, R.EMAIL_YES);
    const no = h("calcite-button", { scale: "s", appearance: "outline", kind: "neutral", class: "request-email-no", onclick: clearAsk }, R.EMAIL_NO);
    // fill, not replaceChildren: the parts left out (no warning, no hint) are null, which replaceChildren writes as "null"
    // (section 86). Stacked: the question, the note box across the line, the hint under it, then the buttons.
    fill(ask,
      mail.tooLong ? h("div", { class: "plan-note request-email-long" }, EM.TEXT.TOO_LONG) : null,
      h("span", { class: "request-ask-text" }, R.EMAIL_ASK), noteInput,
      n.hint ? h("div", { class: "request-email-hint" }, n.hint) : null,
      h("div", { class: "note-confirm" }, yes, no));
    ask.classList.add("request-ask-stack");
    ask.hidden = false;
    // a prefilled note: the cursor at its end, ready for more (the input inside calcite-input-text)
    if (n.value) requestAnimationFrame(async () => {
      await noteInput.setFocus?.();
      const inner = noteInput.shadowRoot?.querySelector("input");
      inner?.setSelectionRange?.(n.value.length, n.value.length);
    });
  }
  // After Mark received ("received": "Send the received email?") or Complete / Cancel ("closed": "Send the feedback
  // survey?", only when surveyOffer says so): the offer, with Send and Not now. Nothing without a valid email.
  function offerEmail(kind) {
    const r = request();
    if (!r || !rightsOf(r).email || !rightsOf(r).canAdd) return;
    if (kind === "closed") {
      const s = surveyOffer(r.status);
      if (!s.offer) { if (s.reason === "no-url" && !warnedSurvey) { warnedSurvey = true; console.info(EM.TEXT.SURVEY_URL_MISSING); } return; }
    }
    const go = h("calcite-button", { scale: "s", appearance: "outline", iconStart: "envelope", class: `request-notify-email request-offer-${kind}`, onclick: () => emailRequester(kind) }, kind === "closed" ? EM.TEXT.SEND_SURVEY : EM.TEXT.SEND_EMAIL);
    const later = h("calcite-button", { scale: "s", appearance: "transparent", kind: "neutral", class: "request-notify-later", onclick: clearAsk }, EM.TEXT.NOT_NOW);
    ask.replaceChildren(h("span", { class: "request-ask-text" }, kind === "closed" ? EM.TEXT.SURVEY_ASK : EM.TEXT.RECEIVED_ASK), h("div", { class: "note-confirm" }, go, later));
    ask.hidden = false;
  }
  async function logEmail(asked, typed) {
    const s = notesLayer.state;
    busy = true;
    render();
    try {
      const where = await anchor();
      const name = await authorName().catch(() => null);
      const input = { method: REQUESTS.EMAIL_METHOD, customerType: REQUESTS.REQUESTER_CUSTOMER_TYPE, topics: [], name: R.REQUESTER_NAME, staff: name, text: typed || R.EMAIL_LOGGED, eventDate: Date.now() };
      const rec = newContactRecord(input, asked, { authorName: name, lengths: s.lengths, followups: !!s.followups, emailField: !!s.followupEmail, require: [] });
      if (rec.error) throw new Error(rec.error);
      requests.add = (requests.add ?? 0) + 1;
      await s.store.add({ attributes: rec.attributes, point: where.point, wkid: where.wkid });
      toast(R.EMAIL_ADDED, asked.label, { kind: "success", duration: "fast" });
      busy = false;
      onSaved(asked, {});
      render();
      return true;
    } catch (err) {
      console.warn("Requests: couldn't log the email:", err?.message ?? String(err));
      busy = false;
      say(T.ADD_FAILED(err?.message ?? String(err)), true);
      render();
      return false;
    }
  }

  return {
    el, render, syncHidden,
    open({ target: t, activity: a }) {
      target = t; activity = a; record = null; notes = []; busy = false; pending = null; formKind = null;
      form.hidden = true; form.replaceChildren(); retry.hidden = true; say(""); clearAsk();
      el.hidden = true;
    },
    close() { target = null; activity = null; record = null; el.hidden = true; clearAsk(); },
    setRecord(rec) { record = rec; render(); },
    get request() { return request(); },
    // Esc (section 77): closes the open form or question, if any; true when it did
    escape() {
      if (formKind !== null && !busy) { closeForm(); return true; }
      if (!ask.hidden) { clearAsk(); return true; }
      return false;
    },
    get state() { return { open: !!target, busy, pending: !!pending, form: formKind, status: request()?.status ?? null, asking: ask.hidden ? null : ask.querySelector(".request-ask-text")?.textContent ?? null, actions: [...actions.querySelectorAll("calcite-button")].map((b) => b.textContent) }; },
  };
}

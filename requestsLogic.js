// Citizen Requests in the activity system (section 76): the pure parts, tested. No DOM and no SDK imports.
//
// Two layers, one job each, joined by reqid: the requests layer is the current state, the notes layer its history
// (source_layer "requests", source_id = reqid). Atlas changes a request with one-click actions (Mark received, Forward,
// Complete, Cancel); each saves the request first, then one change entry in the notes layer. The requester's personal
// fields (name, phone, email) never reach anything built here: no plan, entry, label, where clause or row reads them.
import { NOTES, REQUESTS } from "./config.js";
import { quote } from "./filterSql.js";
import { encodeChanges, normValue, sameValue } from "./activityLogic.js";
import { gidKey, cleanName, externalFlag, goodEmail, isExternalFollowup, isMyFollowup, taggedName } from "./contactLogic.js";
import { newNoteRecord } from "./notesLogic.js";
import { timestampLiteral } from "./recentLogic.js";
import { inLists } from "./notesMapLogic.js";

const DAY_MS = 86400000;
const present = (v) => v !== null && v !== undefined && String(v).trim() !== "";
const lower = (v) => String(v ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const ms = (v) => (v instanceof Date ? v.getTime() : Number.isFinite(v) ? v : null);

// ---- a request

// The request as Atlas uses it, from the requests layer's attributes. `values` holds the fields actions change and
// compare (by field name). The personal fields are kept apart, in r.requester, and only when asked (the dialog shows them);
// every other reader leaves them out. edit: editor tracking's field names ({ editorField, editDateField }).
export function requestFrom(attributes, { oidField = "OBJECTID", edit = {}, personal = false } = {}, cfg = REQUESTS) {
  const a = attributes ?? {}, F = cfg.FIELDS;
  const text = (v) => (present(v) ? String(v).trim() : null);
  const values = {};
  for (const name of [F.status, F.assignedTo, F.resolution, F.resolutionDate]) values[name] = name === F.resolutionDate ? ms(a[name]) : a[name] ?? null;
  // closedby (section 83) only when it was read: its key in values says the layer has the field
  if (F.closedBy && F.closedBy in a) values[F.closedBy] = a[F.closedBy] ?? null;
  // publicview (section 94: the dialog changes it) only when it was read
  if (F.publicView && F.publicView in a) values[F.publicView] = a[F.publicView] ?? null;
  const r = {
    oid: a[oidField] ?? null,
    id: text(a[F.id]),
    status: text(a[F.status]),
    assignedTo: text(a[F.assignedTo]),
    resolution: text(a[F.resolution]),
    resolutionDate: ms(a[F.resolutionDate]),
    closedBy: F.closedBy ? text(a[F.closedBy]) : null,
    created: ms(a[F.created]),
    category: text(a[F.category]),
    type: text(a[F.type]),
    details: text(a[F.details]),
    location: text(a[F.location]),
    publicView: text(a[F.publicView]),
    legacyNotes: text(a[F.legacyNotes]),
    editor: edit.editorField ? text(a[edit.editorField]) : null,
    edited: edit.editDateField ? ms(a[edit.editDateField]) : null,
    values,
  };
  if (personal) r.requester = { firstName: text(a[F.firstName]), lastName: text(a[F.lastName]), phone: text(a[F.phone]), email: text(a[F.email]) };
  return r;
}

// The requests layer's fields Atlas reads for lists, the map and the Log: never the personal ones.
export function listFields(cfg = REQUESTS) {
  const F = cfg.FIELDS;
  return [F.id, F.status, F.assignedTo, F.resolution, F.resolutionDate, F.closedBy, F.created, F.category, F.type, F.location, F.publicView].filter(Boolean);
}
// The fields the request dialog reads: the list's, details and the legacy notes, and (shown only there) the personal ones.
export function dialogFields(cfg = REQUESTS) {
  const F = cfg.FIELDS;
  return [...listFields(cfg), F.details, F.legacyNotes, F.firstName, F.lastName, F.phone, F.email];
}

export const isClosedStatus = (status, cfg = REQUESTS) => cfg.CLOSED.some((c) => String(c) === String(status ?? ""));
export const isActiveStatus = (status, cfg = REQUESTS) => !isClosedStatus(status, cfg);

// The steps shown in the dialog: Submitted · Received · In Progress · Completed, each "done", "current" or "todo";
// Canceled crosses the path (every step "canceled" after the last one reached is unknown, so all are shown crossed).
// A status outside the codes (typed in the Instant App) marks none. Returns { steps: [{ code, state }], canceled }.
export function statusSteps(status, cfg = REQUESTS) {
  const S = cfg.STATUS;
  const path = [S.SUBMITTED, S.RECEIVED, S.IN_PROGRESS, S.COMPLETED];
  const canceled = String(status ?? "") === S.CANCELED;
  const at = path.indexOf(String(status ?? ""));
  const steps = path.map((code, i) => ({ code, state: canceled ? "canceled" : at < 0 ? "todo" : i < at ? "done" : i === at ? (code === S.COMPLETED ? "done" : "current") : "todo" }));
  return { steps, canceled };
}

// A click on a status step (section 77): { kind: "none" } on the current step; { kind: "form", action: "complete" } on
// Completed (going forward to it needs its resolution, so the Complete form opens); otherwise { kind: "confirm", to,
// back, clearsDate, hidden }: a small confirm, then the status written with a change entry. back: an earlier step (or
// any step from Canceled); clearsDate: leaving Completed or Canceled clears resolutiondt (the resolution text stays);
// hidden: going back to Submitted, which the public view doesn't show. Canceled isn't a step: it stays the Cancel…
// action.
export function stepClick(current, to, cfg = REQUESTS) {
  const S = cfg.STATUS;
  const path = [S.SUBMITTED, S.RECEIVED, S.IN_PROGRESS, S.COMPLETED];
  if (!path.includes(to) || String(current ?? "") === to) return { kind: "none" };
  if (to === S.COMPLETED) return { kind: "form", action: "complete" };
  const at = path.indexOf(String(current ?? ""));
  return { kind: "confirm", to, back: current === S.CANCELED || at > path.indexOf(to), clearsDate: isClosedStatus(current, cfg), hidden: to === S.SUBMITTED };
}

// The actions offered for a status, in order, the first one the main one. Log contact isn't one of them (section 77: it
// is the dialog's "+ Add note or contact", as for any feature). rights: { canUpdate (the requests layer), canAdd (the
// notes layer), followups (the notes layer has follow-up fields: Forward needs
// them), email (the request has a valid requester email) }. A user who can't update the request gets none; a closed
// request gets no status action (an email with its resolution is still allowed).
// Returns [{ key, primary, disabled }]: keys receive, progress (Received -> In Progress without forwarding, section 77),
// forward, complete, cancel, email (disabled when the request has no valid email, section 85).
export function requestActions(status, rights = {}, cfg = REQUESTS) {
  const S = cfg.STATUS;
  const { canUpdate = false, canAdd = false, followups = false, email = false } = rights;
  if (!canAdd || !canUpdate) return [];
  const extra = ["email"]; // section 85: shown without an address too, disabled (TEXT.NO_EMAIL)
  let keys;
  if (isClosedStatus(status, cfg)) keys = extra;
  else if (status === S.RECEIVED) keys = [followups ? "forward" : null, "progress", "complete", ...extra, "cancel"];
  else if (status === S.IN_PROGRESS) keys = ["complete", followups ? "forward" : null, ...extra, "cancel"];
  else keys = ["receive", ...extra, "cancel"]; // Submitted, or a status outside the codes (the first step is offered)
  return keys.filter(Boolean).map((key, i) => ({ key, primary: i === 0 && ["receive", "progress", "forward", "complete"].includes(key), disabled: key === "email" && !email }));
}

// ---- weekdays

const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };
// Weekdays (Mon to Fri, no holiday list) from a's day to b's: each weekday stepped into after a's day, up to and
// including b's. Same day 0, Friday to Monday 1, Friday to Tuesday 2; b before a: 0.
export function weekdaysBetween(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  const d = dayStart(a), end = dayStart(b).getTime();
  let n = 0;
  for (let i = 0; i < 3700; i++) {
    d.setDate(d.getDate() + 1);
    if (d.getTime() > end) break;
    const w = d.getDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}
// The day `n` weekdays after `t` (the same time of day), for a forward's default due day.
export function addWeekdays(t, n) {
  const d = new Date(t);
  for (let left = n; left > 0;) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) left--;
  }
  return d.getTime();
}
// A new request nobody has marked received for `limit` weekdays or more.
export function isStale(request, now = Date.now(), limit = REQUESTS.NEW_STALE_WEEKDAYS, cfg = REQUESTS) {
  return request?.status === cfg.STATUS.SUBMITTED && Number.isFinite(request.created) && weekdaysBetween(request.created, now) >= limit;
}

// "Open for N days" / "Resolved in N days": { state, days } or null. A closed request with resolutiondt is timed to it
// (also when the Instant App closed it); without, to the latest logged closing (activityLogic.openDuration, passed in
// as `fallback`), else days null.
export function durationOf(request, now = Date.now(), fallback = null, cfg = REQUESTS) {
  if (!request || !Number.isFinite(request.created)) return fallback;
  if (isActiveStatus(request.status, cfg)) return request.created > now ? null : { state: "open", days: Math.floor((now - request.created) / DAY_MS) };
  if (Number.isFinite(request.resolutionDate) && request.resolutionDate >= request.created) return { state: "closed", days: Math.floor((request.resolutionDate - request.created) / DAY_MS) };
  return fallback ?? { state: "closed", days: null };
}

// ---- the people

// Who I am for requests: my name in the follow-ups' staff list (section 77: the one list Forward picks from too, so
// assignedto, Complete's fill and Mine all use the same names), else my portal full name. me: { username, fullName };
// staff: the staff list ([{ username, fullName, name }], staffDirectory). Returns { username, name }.
export function whoAmI(me, staff = []) {
  const u = lower(me?.username);
  const row = u ? (staff ?? []).find((p) => lower(p.username) === u) : null;
  return { username: me?.username ?? null, name: cleanName(row?.fullName ?? row?.name) || cleanName(me?.fullName) || null };
}

// The names in assignedto (section 83): split on REQUESTS.ASSIGNEE_SEP, trimmed, empty parts dropped.
export function assigneeNames(value, cfg = REQUESTS) {
  if (!present(value)) return [];
  const sep = String(cfg.ASSIGNEE_SEP ?? ",").trim() || ",";
  return String(value).split(sep).map((n) => n.replace(/\s+/g, " ").trim()).filter(Boolean);
}

// Mine: assignedto is my name (case and extra spaces ignored), or an open follow-up on the request is assigned to me
// (followup_to, my username). followups: the open follow-up states on this request ([{ entry }]).
// assignedto may hold several names (section 83, a forward to several: REQUESTS.ASSIGNEE_SEP); each is compared.
export function mineRequest(request, me, followups = []) {
  if (!request || !me) return false;
  if (present(me.name) && assigneeNames(request.assignedTo).some((n) => lower(n) === lower(me.name))) return true;
  // an open follow-up of mine on it: assigned to me, or (section 91) an external one I sent
  return !!lower(me.username) && (followups ?? []).some((s) => isMyFollowup(s.entry, me.username));
}

// ---- the actions

// publicview's codes (section 94), read from the field's coded-value domain (never hard-coded): { yes, no, names: { code:
// name } }, the codes whose code or name reads yes or no. null without such a domain (the dialog then keeps the text).
export function publicCodes(field) {
  const coded = field?.domain?.type === "coded-value" || field?.domain?.codedValues ? field.domain.codedValues ?? [] : [];
  const is = (re) => coded.find((c) => re.test(String(c.code)) || re.test(String(c.name ?? "")));
  const yes = is(/^(yes|y|true|1)$/i), no = is(/^(no|n|false|0)$/i);
  if (!yes || !no || yes === no) return null;
  return { yes: yes.code, no: no.code, names: Object.fromEntries(coded.map((c) => [c.code, c.name ?? String(c.code)])) };
}
// The dialog's Public row (section 94): "switch" for a user who can update the request and add its change entry, when
// the domain gives the two codes; "text" (read only) otherwise.
export const publicControl = ({ codes = null, canUpdate = false, canAdd = false } = {}) => (codes && canUpdate && canAdd ? "switch" : "text");
// Whether a publicview value is the yes code (or reads yes when there is no domain)
export const isPublic = (value, codes = null) => (codes ? value === codes.yes : /^(yes|y|true|1)$/i.test(String(value ?? "")));

// What an action writes. request: requestFrom(...). input: per action (below). user: { username, name } (whoAmI).
// opts: { now, openFollowups (this request's open follow-up states: [{ entry: { globalId, entryType, followup } }]),
// lengths (the requests layer's field lengths by name), day (ms -> "Dec 1, 2026") }.
//   receive   {}                                    status Received
//   progress  {}                                    status In Progress (section 77: no one assigned, no follow-up)
//   forward   { to: { username, name, email }, due, message }
//             assignedto = the person's name; Received -> In Progress; a follow-up to them (the follow-up email); the
//             earlier forwards' open follow-ups closed (the first by this entry's followup_of, as Reassign does)
//   complete  { resolution (required), note }       Completed, resolution, resolutiondt now, assignedto = me only if
//                                                    empty; every open follow-up closed
//   cancel    { reason (required) }                  Canceled, resolution = the reason, resolutiondt now; the same closing
//   setStatus { status, note }                       a status step clicked (section 77; stepClick): the status, and,
//             leaving Completed or Canceled, resolutiondt cleared (the resolution text kept); no follow-up closed or
//             reopened; the note as the entry's text. Never to a closed status (those need their own form).
// Returns { updates: { field: value }, watch: [fields] (the stale check), entries: [{ entryType, text, changes,
// followup, followupOf }] (the change entry first, then one closing comment per further follow-up), closes: [gid] } or
// { error }. The entry's changes are exactly the updates (from the request as read, to as written), so the detector
// finds the last logged value equal to the layer's and never logs Atlas's own edit again.
export function actionPlan(action, request, input = {}, user = {}, { now = Date.now(), openFollowups = [], lengths = {}, day = defaultDay } = {}, cfg = REQUESTS) {
  if (!request) return { error: "No request." };
  const F = cfg.FIELDS, S = cfg.STATUS, L = cfg.LABELS, T = cfg.TEXT;
  const labels = { [F.status]: L.STATUS, [F.assignedTo]: L.ASSIGNED_TO, [F.resolution]: L.RESOLUTION, [F.resolutionDate]: L.RESOLUTION_DATE, [F.closedBy]: L.CLOSED_BY, [F.publicView]: L.PUBLIC };
  // section 94: setPublic's labels are the domain's names (input.names: { code: name })
  const names = action === "setPublic" ? input.names ?? {} : {};
  // closedby (section 83) is written only when the request was read with it (the layer has the field)
  const closedByField = !!F.closedBy && F.closedBy in (request.values ?? {});
  const closer = cleanName(user?.name) || null;
  const cut = (field, v) => (typeof v === "string" && lengths[field] > 0 ? v.slice(0, lengths[field]) : v);
  const updates = {};
  const set = (field, v) => { updates[field] = cut(field, v); };
  const stamp = Math.floor(now / 1000) * 1000; // whole seconds: the detector compares dates at that precision
  const line = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
  const open = (openFollowups ?? []).filter((s) => s?.entry?.globalId);
  let text = "", followups = [], closing = [];
  const text_ = (v) => (present(v) ? String(v).trim() : null);
  if (action === "receive") {
    set(F.status, S.RECEIVED);
  } else if (action === "progress") {
    set(F.status, S.IN_PROGRESS);
  } else if (action === "forward") {
    // one or several people (section 83), in pick order, each once
    const seen = new Set();
    const people = (Array.isArray(input.to) ? input.to : input.to ? [input.to] : [])
      .filter((p) => present(p?.username) && present(p?.name) && !seen.has(lower(p.username)) && seen.add(lower(p.username)));
    if (!people.length || !Number.isFinite(input.due)) return { error: T.FORWARD_NEEDED };
    set(F.assignedTo, people.map((p) => cleanName(p.name)).join(cfg.ASSIGNEE_SEP));
    if (request.status === S.RECEIVED || request.status === S.SUBMITTED) set(F.status, S.IN_PROGRESS);
    text = String(input.message ?? "").trim();
    // the same due day, message and group for everyone; the group key comes in (followupGroups.newGroupKey)
    followups = people.map((p) => ({ to: String(p.username).trim(), toName: cleanName(p.name), toEmail: p.email ?? null, due: input.due, group: text_(input.group) }));
    closing = open.filter((s) => s.entry.entryType === NOTES.ENTRY_TYPES.CHANGE);
  } else if (action === "complete") {
    const resolution = String(input.resolution ?? "").trim();
    if (!resolution) return { error: T.RESOLUTION_NEEDED };
    set(F.status, S.COMPLETED);
    set(F.resolution, resolution);
    set(F.resolutionDate, stamp);
    // who closed it (section 83; replaces section 76's "fill assignedto when empty": assignedto is left as it is)
    if (closedByField && closer) set(F.closedBy, closer);
    text = String(input.note ?? "").trim();
    closing = open;
  } else if (action === "setStatus") {
    const to = String(input.status ?? "");
    if (![S.SUBMITTED, S.RECEIVED, S.IN_PROGRESS].includes(to)) return { error: `Not a status to set here: ${to}` };
    set(F.status, to);
    if (isClosedStatus(request.status, cfg)) { set(F.resolutionDate, null); if (closedByField) set(F.closedBy, null); }
    text = String(input.note ?? "").trim();
  } else if (action === "setPublic") {
    // section 94: publicview to one of its domain's codes (publicCodes); nothing else changes, no follow-up touched
    const to = input.value;
    if (!F.publicView || to === null || to === undefined || !Object.prototype.hasOwnProperty.call(names, to)) return { error: `Not a public visibility value: ${to}` };
    set(F.publicView, to);
    text = String(input.note ?? "").trim();
  } else if (action === "cancel") {
    const reason = line(input.reason);
    if (!reason) return { error: T.REASON_NEEDED };
    set(F.status, S.CANCELED);
    set(F.resolution, reason);
    set(F.resolutionDate, stamp);
    if (closedByField && closer) set(F.closedBy, closer);
    closing = open;
  } else {
    return { error: `Unknown action: ${action}` };
  }
  const label = (field, v) => (v === null ? null : field === F.resolutionDate ? day(v) : field === F.publicView && names[v] ? String(names[v]) : String(v));
  const changes = Object.entries(updates).filter(([field, to]) => !sameValue(request.values?.[field], to)).map(([field, to]) => {
    const from = field === F.resolutionDate ? ms(request.values?.[field]) : normValue(request.values?.[field]);
    const t = normValue(to);
    return { field, label: labels[field] ?? field, from, to: t, fromLabel: label(field, from), toLabel: label(field, t) };
  });
  // only what differs is written (an unchanged field is no update and no change line)
  for (const k of Object.keys(updates)) if (!changes.some((c) => c.field === k)) delete updates[k];
  const closes = closing.map((s) => s.entry.globalId);
  const groupOfGid = new Map(closing.map((s) => [s.entry.globalId, s.entry.followup?.group ?? null]));
  const status = updates[F.status] ?? request.status;
  const CHANGE = NOTES.ENTRY_TYPES.CHANGE;
  // the closings of earlier follow-ups (section 83: change entries, so a group's summary reads "closed with the request's
  // change"; one per open member, each with its group)
  const closingEntry = (gid) => ({ entryType: CHANGE, text: T.CLOSING_NOTE(status), changes: [], followup: null, followupOf: gid, group: groupOfGid.get(gid) ?? null });
  let entries;
  if (followups.length) {
    // a forward: one entry per person (the same changes, message, due day and group), then the closings
    // forwarding again to the same people with no message changes no field: the entry says who it went to instead
    const body = text || (changes.length ? "" : T.FORWARDED(followups.map((f) => f.toName).join(cfg.ASSIGNEE_SEP), day(followups[0].due)));
    entries = [...followups.map((f) => ({ entryType: CHANGE, text: body, changes, followup: f, followupOf: null, group: f.group })), ...closes.map(closingEntry)];
  } else {
    // the change entry closes the first open follow-up; one closing entry for each further one
    entries = [{ entryType: CHANGE, text, changes, followup: null, followupOf: closes[0] ?? null, group: closes.length ? groupOfGid.get(closes[0]) ?? null : null }, ...closes.slice(1).map(closingEntry)];
  }
  return { updates, watch: [...new Set([F.status, ...Object.keys(updates)])], entries, closes };
}
const dayFormat = new Intl.DateTimeFormat("en-US", REQUESTS.DAY_FORMAT);
const defaultDay = (t) => dayFormat.format(new Date(t));

// The notes layer attributes for one planned entry (actionPlan's entries), or { error }. target: the request's Notes
// target (source requests, id reqid). opts: { authorName, lengths (the notes layer's), followups (the layer has the
// follow-up fields), emailField (and followup_to_email), changesMax, eventDate }.
// groupField (section 83): the layer has FOLLOWUP.GROUP; written from entry.followup.group, else entry.group (a closing,
// a due date change).
// ccField (section 85): the layer has FOLLOWUP.CC; written from entry.followup.cc (followupGroups.groupCc), else empty
// (a closing or a due date change never carries it).
export function entryAttributes(entry, target, { authorName = null, lengths = {}, followups = true, emailField = false, fromEmailField = false, groupField = false, ccField = false, externalField = false, changesMax = NOTES.ACTIVITY.CHANGES_MAX_CHARS, eventDate = Date.now() } = {}, cfg = NOTES) {
  const U = cfg.FIELDS.FOLLOWUP;
  const changesJson = encodeChanges(entry.changes, changesMax);
  if (entry.changes?.length && !changesJson) return { error: "The changes don't fit the log entry." };
  const base = newNoteRecord(entry.text, target, { authorName, lengths, entry: { entryType: entry.entryType, eventDate, origin: cfg.ORIGINS.APP, changesJson } }, cfg);
  if (base.error) return base;
  if (!followups) return entry.followup || entry.followupOf ? { error: "The notes layer has no follow-up fields." } : base;
  const cut = (field, v) => (v === null || v === undefined ? null : lengths[field] > 0 ? String(v).slice(0, lengths[field]) : v);
  const f = entry.followup;
  return {
    attributes: {
      ...base.attributes,
      [U.DUE]: f ? f.due : null,
      [U.TO]: f ? cut(U.TO, f.to) : null,
      [U.TO_NAME]: f ? cut(U.TO_NAME, cleanName(f.toName)) : null,
      [U.OF]: entry.followupOf ? cut(U.OF, String(entry.followupOf).trim()) : null,
      ...(emailField && U.TO_EMAIL ? { [U.TO_EMAIL]: f ? cut(U.TO_EMAIL, goodEmail(f.toEmail, cfg)) : null } : {}),
      // the sender's email (section 78) on a forward only (an entry that creates a follow-up)
      ...(fromEmailField && U.FROM_EMAIL ? { [U.FROM_EMAIL]: f ? cut(U.FROM_EMAIL, goodEmail(f.fromEmail, cfg)) : null } : {}),
      ...(groupField && U.GROUP ? { [U.GROUP]: cut(U.GROUP, (present(f?.group) ? String(f.group).trim() : null) ?? (present(entry.group) ? String(entry.group).trim() : null)) } : {}),
      ...(ccField && U.CC ? { [U.CC]: f ? cut(U.CC, goodEmail(f.cc, cfg)) : null } : {}),
      ...externalFlag(f, externalField, cfg), // section 91: 1 or 0 on a forward's entries only
    },
  };
}

// The open follow-ups on one request (followupState's values, everyone's), newest first.
export function requestFollowups(states, reqid, cfg = REQUESTS) {
  return [...(states ?? [])].filter((s) => s.state !== "closed" && s.entry?.source?.layerKey === cfg.SOURCE_KEY && String(s.entry.source.idValue) === String(reqid))
    .sort((a, b) => (b.entry.created ?? 0) - (a.entry.created ?? 0));
}

// ---- the requester emails (section 85; the address and the first name only ever in the mailto: link)

// the first name's placeholder is its field's name (REQUESTS.FIELDS.firstName), from the config's field map
const PLACEHOLDERS = (cfg = REQUESTS) => [cfg.FIELDS.firstName, "reqcategory", "reqtype", "reqid", "dashboardUrl", "surveyUrl", "signature"];
const escapeRe = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A template ({ subject, body }) filled for a request: {pocfirstname} (r.requester.firstName; empty, the space before it
// goes too, so "Hello {pocfirstname}," reads "Hello,"), {reqcategory}, {reqtype}, {reqid}, {dashboardUrl},
// {surveyUrl}, {signature} (from the email config); an empty value is empty text. An unknown placeholder stays as
// written and is listed in `unknown` (the caller warns once). Returns { subject, body, unknown }.
export function fillTemplate(template, request, emailCfg = REQUESTS.EMAIL, cfg = REQUESTS) {
  const r = request ?? {};
  const first = cfg.FIELDS.firstName, names = PLACEHOLDERS(cfg);
  const values = {
    [first]: r.requester?.firstName ?? "", reqcategory: r.category ?? "", reqtype: r.type ?? "", reqid: r.id ?? "",
    dashboardUrl: emailCfg?.DASHBOARD_URL ?? "", surveyUrl: emailCfg?.SURVEY_URL ?? "", signature: emailCfg?.SIGNATURE ?? "",
  };
  const unknown = new Set();
  const firstRe = new RegExp(` ?\\{${escapeRe(first)}\\}`, "g");
  const fill = (text) => String(text ?? "")
    .replace(firstRe, (m) => (present(values[first]) ? `${m.startsWith(" ") ? " " : ""}${String(values[first]).trim()}` : ""))
    .replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (m, name) => {
      if (!names.includes(name)) { unknown.add(name); return m; }
      return String(values[name] ?? "").trim();
    });
  return { subject: fill(template?.subject), body: fill(template?.body), unknown: [...unknown] };
}

// The mailto: URL: the address as given (checked by goodEmail first), subject and body percent-encoded
// (encodeURIComponent), every line break as %0D%0A (CRLF, as RFC 6068 asks). Returns { url, length } or null for a bad
// address.
export function mailtoUrl(to, subject, body) {
  const address = goodEmail(to);
  if (!address) return null;
  const enc = (v) => encodeURIComponent(String(v ?? "").replace(/\r?\n/g, "\r\n"));
  const parts = [present(subject) ? `subject=${enc(subject)}` : null, present(body) ? `body=${enc(body)}` : null].filter(Boolean);
  const url = `mailto:${address}${parts.length ? `?${parts.join("&")}` : ""}`;
  return { url, length: url.length };
}

// The email a kind opens: "received" and "closed" (TEMPLATES), "blank" (Email requester: TEXT.BLANK_SUBJECT only).
// Returns { url, length, tooLong, unknown } or null without a valid address.
export function requesterEmail(kind, request, email, emailCfg = REQUESTS.EMAIL) {
  const template = kind === "blank" ? { subject: emailCfg.TEXT.BLANK_SUBJECT, body: "" } : emailCfg.TEMPLATES?.[kind];
  if (!template) return null;
  const filled = fillTemplate(template, request, emailCfg);
  const m = mailtoUrl(email, filled.subject, filled.body);
  return m ? { ...m, tooLong: m.length > (emailCfg.MAX_MAILTO ?? Infinity), unknown: filled.unknown } : null;
}

// The confirm line's note after an email opens: a template's note with a space after it (the cursor goes at the end)
// and the hint under the box; the blank email: empty, with the placeholder only. Returns { value, placeholder, hint }.
export function confirmNoteFor(kind, emailCfg = REQUESTS.EMAIL, cfg = REQUESTS) {
  const note = kind === "blank" ? null : emailCfg.TEMPLATES?.[kind]?.note;
  return present(note) ? { value: `${String(note).trim()} `, placeholder: cfg.TEXT.EMAIL_NOTE, hint: emailCfg.TEXT.HINT } : { value: "", placeholder: cfg.TEXT.EMAIL_NOTE, hint: null };
}

// Whether the feedback survey is offered after a request reaches `status` (Complete; Cancel when listed): the status is
// in SURVEY_ON and SURVEY_URL is set. Returns { offer, reason: null | "status" | "no-url" }.
export function surveyOffer(status, emailCfg = REQUESTS.EMAIL) {
  if (!(emailCfg.SURVEY_ON ?? []).includes(String(status ?? ""))) return { offer: false, reason: "status" };
  if (!present(emailCfg.SURVEY_URL)) return { offer: false, reason: "no-url" };
  return { offer: true, reason: null };
}

// ---- the Requests tab (section 81; the To-Do's request half until then)

// The tab's two filters: Status (REQUEST_STATUS_KEYS: Active, each open status, "closed": closed in the last
// CLOSED_WINDOW_DAYS, All) and Mine only. Defaults from config (REQUESTS.TAB.DEFAULTS).
const STATUS_KEYS = { submitted: "SUBMITTED", received: "RECEIVED", inprogress: "IN_PROGRESS" };
export const REQUEST_STATUS_KEYS = Object.freeze(["active", ...Object.keys(STATUS_KEYS), "closed", "all"]);
export const requestsDefaults = (cfg = REQUESTS) => Object.freeze({ status: cfg.TAB.DEFAULTS.STATUS, mine: !!cfg.TAB.DEFAULTS.MINE });
export function sanitizeRequestFilters(saved, cfg = REQUESTS) {
  const s = saved && typeof saved === "object" ? saved : {}, D = requestsDefaults(cfg);
  return { status: REQUEST_STATUS_KEYS.includes(s.status) ? s.status : D.status, mine: typeof s.mine === "boolean" ? s.mine : D.mine };
}
export const isDefaultRequestFilters = (f, cfg = REQUESTS) => { const D = requestsDefaults(cfg); return !f || (f.status === D.status && !!f.mine === D.mine); };
// The status code of a filter key, or null for "active", "closed" and "all".
export const statusCode = (key, cfg = REQUESTS) => (STATUS_KEYS[key] ? cfg.STATUS[STATUS_KEYS[key]] : null);
// "Closed, last N days" starts here: resolutiondt, else (a closed request without one) its submission.
const closedSince = (now, cfg) => now - cfg.CLOSED_WINDOW_DAYS * DAY_MS;

// Does a request pass the tab's filters (the browser's side of requestsWhere)? followups: the open follow-up states on
// this request (Mine only: one assigned to me).
export function requestMatches(r, f, { me = null, followups = [], now = Date.now() } = {}, cfg = REQUESTS) {
  if (!r) return false;
  if (f.status === "active" && !isActiveStatus(r.status, cfg)) return false;
  const code = statusCode(f.status, cfg);
  if (code !== null && String(r.status ?? "") !== code) return false;
  if (f.status === "closed") {
    if (!isClosedStatus(r.status, cfg)) return false;
    const t = Number.isFinite(r.resolutionDate) ? r.resolutionDate : r.created;
    if (!Number.isFinite(t) || t < closedSince(now, cfg)) return false;
  }
  return !f.mine || mineRequest(r, me, followups);
}

// assignedto holds my name, alone or among several (section 83: "A, B, C"): equal, first, last or in the middle, case
// ignored (UPPER). A name with LIKE's own characters (% or _) only matches a little more widely.
export function assignedWhere(name, cfg = REQUESTS) {
  const F = cfg.FIELDS, S = String(cfg.ASSIGNEE_SEP ?? ", ").toUpperCase();
  const n = String(name).replace(/\s+/g, " ").trim().toUpperCase();
  const like = (pattern) => `UPPER(${F.assignedTo}) LIKE ${quote(pattern)}`;
  return `(UPPER(${F.assignedTo}) = ${quote(n)} OR ${like(`${n}${S}%`)} OR ${like(`%${S}${n}`)} OR ${like(`%${S}${n}${S}%`)})`;
}

// The requests layer's where clause for the tab's filters (its list's read and the map's filter), or null for none
// (All, everyone's). Mine only: assignedto is my name (UPPER, case ignored) or the request's id is one with an open
// follow-up to me (mineIds); neither known: nothing ("1=0"). created: the editor tracking creation date field.
export function requestsWhere(f, { myName = null, mineIds = [], now = Date.now() } = {}, cfg = REQUESTS) {
  if (!f) return null;
  const F = cfg.FIELDS;
  const parts = [];
  if (f.status === "active") parts.push(`(${F.status} IS NULL OR ${F.status} NOT IN (${cfg.CLOSED.map(quote).join(", ")}))`);
  else if (statusCode(f.status, cfg) !== null) parts.push(`${F.status} = ${quote(statusCode(f.status, cfg))}`);
  else if (f.status === "closed") {
    const t = timestampLiteral(closedSince(now, cfg));
    parts.push(`${F.status} IN (${cfg.CLOSED.map(quote).join(", ")})`, `(${F.resolutionDate} >= ${t} OR (${F.resolutionDate} IS NULL AND ${F.created} >= ${t}))`);
  }
  if (f.mine) {
    const mine = [];
    if (present(myName)) mine.push(assignedWhere(myName, cfg));
    const ids = [...new Set((mineIds ?? []).filter(present).map(String))];
    if (ids.length) mine.push(`${F.id} IN (${ids.map(quote).join(", ")})`);
    parts.push(mine.length ? (mine.length === 1 ? mine[0] : `(${mine.join(" OR ")})`) : "1=0");
  }
  return parts.length ? parts.join(" AND ") : null;
}

// Only these requests (what the activity search found, section 103), by id; none: nothing. alsoWhere: beside the ones a
// where clause finds (null: every request, so these too).
export const alsoWhere = (where, ids, cfg = REQUESTS) => (where && (ids ?? []).filter(present).length ? `(${where}) OR ${onlyWhere(ids, cfg)}` : where);
export function onlyWhere(ids, cfg = REQUESTS) {
  const list = (ids ?? []).filter(present).map(String);
  return list.length ? inLists(cfg.FIELDS.id, list).join(" OR ") : "1=0";
}

// A request's row (the Requests tab and For you). forward: its newest open follow-up state, or null. Never a personal
// field. stale: Submitted and unreviewed for NEW_STALE_WEEKDAYS weekdays or more (red).
// assignedto as shown in a row: each name tagged when an open follow-up on the request sends to that name outside the
// organization (section 91); null when assignedto is empty
export function assignedLabel(assignedTo, followups = [], cfg = REQUESTS) {
  const names = assigneeNames(assignedTo, cfg);
  if (!names.length) return null;
  const ext = new Map((followups ?? []).filter((s) => isExternalFollowup(s.entry)).map((s) => [lower(s.entry.followup?.toName), s.entry.followup?.to]));
  return names.map((n) => (ext.has(lower(n)) ? taggedName(n, ext.get(lower(n)) || "external:") : n)).join(cfg.ASSIGNEE_SEP);
}
// followups: the request's open follow-ups; a name in assignedto that one of them sends outside the organization shows
// tagged (section 91: assignedLabel "Dana Lee, Pat Kim (external)"; assignedto itself stays plain names).
export function requestRow(r, { forward = null, followups = [], now = Date.now(), staleAfter = REQUESTS.NEW_STALE_WEEKDAYS } = {}, cfg = REQUESTS) {
  const staleDays = r.status === cfg.STATUS.SUBMITTED && Number.isFinite(r.created) ? weekdaysBetween(r.created, now) : 0;
  return {
    oid: r.oid, id: r.id, status: r.status,
    label: [r.type, r.category].filter(present).join(cfg.TEXT.SEP),
    daysOpen: isActiveStatus(r.status, cfg) && Number.isFinite(r.created) ? Math.max(0, Math.floor((now - r.created) / DAY_MS)) : null,
    assignedTo: r.assignedTo,
    assignedLabel: assignedLabel(r.assignedTo, followups, cfg),
    due: forward?.due ?? null, overdue: forward?.state === "overdue",
    stale: staleDays >= staleAfter && r.status === cfg.STATUS.SUBMITTED, staleDays,
    attributes: symbolAttributes(r, cfg), // for the row's symbol (section 80)
  };
}

// The open follow-up states on each request, by reqid, newest first.
function followupsByRequest(openStates, cfg) {
  const by = new Map();
  for (const s of openStates ?? []) {
    if (s.entry?.source?.layerKey !== cfg.SOURCE_KEY) continue;
    const k = String(s.entry.source.idValue);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(s);
  }
  for (const list of by.values()) list.sort((a, b) => (b.entry.created ?? 0) - (a.entry.created ?? 0));
  return by;
}

// The Requests tab's groups, in status order: new (Submitted: "New · needs review"), received, inprogress, completed,
// canceled, each only when it has rows (a status no group names, if the domain gains one, goes under its own key).
// requests: requestFrom's (read with requestsWhere; filtered again here). openStates: every open follow-up (everyone's).
// Open requests oldest first; closed ones newest closed first. Returns [{ key, status, rows }].
export function requestGroups({ requests = [], openStates = [], filters, me = null, now = Date.now() } = {}, cfg = REQUESTS) {
  const f = sanitizeRequestFilters(filters, cfg), S = cfg.STATUS;
  const by = followupsByRequest(openStates, cfg);
  const order = [["new", S.SUBMITTED], ["received", S.RECEIVED], ["inprogress", S.IN_PROGRESS], ["completed", S.COMPLETED], ["canceled", S.CANCELED]];
  const groups = new Map(order.map(([key, status]) => [status, { key, status, items: [] }]));
  for (const r of requests) {
    const fu = by.get(String(r.id)) ?? [];
    if (!requestMatches(r, f, { me, followups: fu, now }, cfg)) continue;
    const st = String(r.status ?? "");
    if (!groups.has(st)) groups.set(st, { key: st || "none", status: st, items: [] });
    groups.get(st).items.push(r);
  }
  const t = (v) => (Number.isFinite(v) ? v : 0);
  return [...groups.values()].filter((g) => g.items.length).map((g) => {
    const closed = isClosedStatus(g.status, cfg);
    g.items.sort((a, b) => (closed ? t(b.resolutionDate) - t(a.resolutionDate) : t(a.created) - t(b.created)));
    return { key: g.key, status: g.status, rows: g.items.map((r) => requestRow(r, { forward: (by.get(String(r.id)) ?? [])[0] ?? null, followups: by.get(String(r.id)) ?? [], now }, cfg)) };
  });
}

// ---- For you (section 81): what is mine to do, at the top of the Activity block

// My open follow-ups from every source (contacts, request forwards, any other) and, when I have the intake role
// (REQUESTS.INTAKE_ROLE in the roster), the requests nobody has reviewed (Submitted). Each item has a due time: a
// follow-up's due day; a new request's NEW_STALE_WEEKDAYS weekdays after it came in (it is red from then: overdue).
// Order: overdue first, then by due (then the older first). A new request that also has a follow-up of mine is listed
// once, as the follow-up. myFollowups: my open follow-up states ({ entry, due, state }); requests: requestFrom's (any;
// only Submitted ones are taken). Returns { items: [{ kind: "followup", state, overdue, due } | { kind: "request", row,
// overdue, due }], count, overdue }: the count is the block's header count.
export function forYou({ myFollowups = [], requests = [], intake = false, now = Date.now(), isOverdue = (s) => s.state === "overdue" } = {}, cfg = REQUESTS) {
  const items = (myFollowups ?? []).map((s) => ({ kind: "followup", state: s, overdue: !!isOverdue(s), due: Number.isFinite(s.due) ? s.due : Infinity, created: s.entry?.created ?? 0 }));
  if (intake) {
    const mineOn = new Set((myFollowups ?? []).filter((s) => s.entry?.source?.layerKey === cfg.SOURCE_KEY).map((s) => String(s.entry.source.idValue)));
    for (const r of requests ?? []) {
      if (r?.status !== cfg.STATUS.SUBMITTED || mineOn.has(String(r.id))) continue;
      const row = requestRow(r, { now }, cfg);
      items.push({ kind: "request", row, overdue: row.stale, due: Number.isFinite(r.created) ? addWeekdays(r.created, cfg.NEW_STALE_WEEKDAYS) : Infinity, created: r.created ?? 0 });
    }
  }
  items.sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.due - b.due || a.created - b.created);
  return { items, count: items.length, overdue: items.filter((i) => i.overdue).length };
}

// The Requests tab's Mine only on the map: the requests with an open follow-up to me (their reqids).
export function myRequestIds(openStates, username, cfg = REQUESTS) {
  const u = lower(username);
  if (!u) return [];
  return [...new Set((openStates ?? []).filter((s) => s.entry?.source?.layerKey === cfg.SOURCE_KEY && isMyFollowup(s.entry, u)).map((s) => String(s.entry.source.idValue)))];
}

// A request row's dot (sections 77, 79, 80; the Requests tab and For you since section 81): the requests layer's own symbol for a request, found once per key (symbolKey; each
// row draws its own preview of it). make(renderer, key, arg) -> Promise of what to keep (the symbol; null when the
// renderer gives none); get(renderer, key, arg) returns the same promise for the same key, and starts over when the
// layer's renderer object changes. A failure is null (the row then shows the plain gray dot).
export function createSymbolCache(make) {
  let owner, cache = new Map();
  return {
    get(renderer, key, arg) {
      if (renderer !== owner) { owner = renderer; cache = new Map(); }
      const k = key === null || key === undefined ? "" : String(key);
      if (!cache.has(k)) cache.set(k, Promise.resolve().then(() => make(renderer, key, arg)).catch(() => null));
      return cache.get(k);
    },
    get size() { return cache.size; },
  };
}

// What decides a request's symbol (section 80): the values of the fields the renderer reads (a unique-value renderer's
// field, field2 and field3; a class-breaks renderer's field; visual variables' fields), so requests that look the same
// share one symbol. A renderer driven by an Arcade value expression may read any field: then all of the attributes.
// A simple renderer with nothing else: "" (one symbol). The field names are matched ignoring case.
export function symbolKey(renderer, attributes = {}) {
  if (!renderer) return "";
  const a = attributes ?? {};
  const pick = (name) => { const k = Object.keys(a).find((x) => x.toLowerCase() === String(name).toLowerCase()); return k === undefined ? null : a[k] ?? null; };
  const expressions = [renderer.valueExpression, ...(renderer.visualVariables ?? []).map((v) => v?.valueExpression)].filter(Boolean);
  if (expressions.length) return JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k] ?? null]));
  const fields = [renderer.field, renderer.field2, renderer.field3, ...(renderer.visualVariables ?? []).map((v) => v?.field)].filter(Boolean);
  return JSON.stringify(fields.map((f) => [f, pick(f)]));
}

// The attributes a request row's symbol is looked up with (section 80): the request's own fields the rows read, never
// the personal ones. r: requestFrom(...).
export function symbolAttributes(r, cfg = REQUESTS) {
  const F = cfg.FIELDS;
  return { [F.id]: r.id, [F.status]: r.status, [F.category]: r.category, [F.type]: r.type, [F.assignedTo]: r.assignedTo, [F.publicView]: r.publicView,
    [F.location]: r.location, [F.resolution]: r.resolution, [F.resolutionDate]: r.resolutionDate, [F.created]: r.created };
}

// ---- ?request=<reqid>

// The parameter: null when absent or empty; { id } (trimmed) for a plausible request id (at most 64 printable
// characters); { error } otherwise.
export function parseRequestParam(value) {
  const v = value === null || value === undefined ? "" : String(value).trim();
  if (!v) return null;
  if (v.length > 64 || /[\u0000-\u001f\u007f]/.test(v)) return { error: "not a request id" };
  return { id: v };
}
// One request by id, quotes doubled.
export const requestWhere = (id, cfg = REQUESTS) => `${cfg.FIELDS.id} = ${quote(String(id))}`;

// The source keys the notes and contacts badges leave out (section 76: no badges on request points while on).
export const badgeExcludedKeys = (cfg = REQUESTS) => (cfg.ENABLED ? [cfg.SOURCE_KEY] : []);

// GlobalIDs of closings, for comparing (re-export, so the DOM side needs one import).
export { gidKey };

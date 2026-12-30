import { EMAIL, NOTES } from "./config.js";
import { normalizeCode, stripTag } from "./emailCode.js";
import { compactShortLines, joinMessages, previewText } from "./emailChain.js";
import { photoPlan } from "./emailPhotos.js";
import { fitList, fitText, safeText } from "./textFit.js";
import { newNoteRecord } from "./notesLogic.js";

// The inbox and filing an email (section 96): the pure rules, tested (emailInboxLogic.test.mjs). No DOM, no SDK.
// A sender's address (from_email) is read only to match the roster here; it is never in a model, the UI, the console
// or a URL.

const DAY_MS = 86400000;
const lower = (v) => String(v ?? "").trim().toLowerCase();
const present = (v) => v !== null && v !== undefined && String(v).trim() !== "";
const ms = (v) => (v instanceof Date ? v.getTime() : Number.isFinite(v) ? v : null);

// codes_found as the flow writes it: JSON { "codes": ["E-…"], "requests": ["CR-…"], "parcels": ["…"] }. A plain array of
// strings is read too (E- codes picked out). Anything unreadable: nothing found. Each list unique, codes normalized.
export function parseCodesFound(text) {
  const out = { codes: [], requests: [], parcels: [] };
  let v;
  try { v = typeof text === "string" ? JSON.parse(text) : text; } catch { return out; }
  const list = (x) => (Array.isArray(x) ? x : x === null || x === undefined ? [] : [x]).map((s) => String(s ?? "").trim()).filter(Boolean);
  if (Array.isArray(v)) out.codes = list(v).map((s) => normalizeCode(s)).filter(Boolean);
  else if (v && typeof v === "object") {
    out.codes = list(v.codes ?? v.entries).map((s) => normalizeCode(s)).filter(Boolean);
    out.requests = list(v.requests);
    out.parcels = list(v.parcels);
  }
  for (const k of Object.keys(out)) out[k] = [...new Set(out[k])];
  return out;
}

// Section 98: who sees which emails. Everyone: only their own (unfiled rows whose from_email is their roster email, case
// ignored; nobody's when they have no roster email). Email filers (EMAIL.FILER_ROLE): also every unfiled row
// (inboxAll), senders not on the roster included. Oldest first (waiting longest). Rows: the table's attributes; F:
// EMAIL.INBOX.FIELDS. Returns the rows (still with the address: inboxItem drops it).
const unfiledRow = (a, F, S) => lower(a?.[F.STATUS] || S.UNFILED) === S.UNFILED;
const oldestFirst = (F) => (a, b) => (ms(a[F.RECEIVED]) ?? Infinity) - (ms(b[F.RECEIVED]) ?? Infinity);
export function inboxMine(rows, { myEmail = null } = {}, F = EMAIL.INBOX.FIELDS, S = EMAIL.INBOX.STATUS) {
  const me = lower(myEmail);
  if (!me) return [];
  return (rows ?? []).filter((a) => unfiledRow(a, F, S) && lower(a?.[F.FROM_EMAIL]) === me).sort(oldestFirst(F));
}
export const inboxAll = (rows, F = EMAIL.INBOX.FIELDS, S = EMAIL.INBOX.STATUS) => (rows ?? []).filter((a) => unfiledRow(a, F, S)).sort(oldestFirst(F));

// Whether the signed-in user may open an inbox row (?inbox=): their own (from_email is their roster email), or any row
// for an email filer.
export const mayOpenRow = (row, { myEmail = null, filer = false } = {}, F = EMAIL.INBOX.FIELDS) => !!filer || (!!lower(myEmail) && lower(row?.[F.FROM_EMAIL]) === lower(myEmail));

// One For you item: { objectId, globalId, fromName, subject (without the tag), received, waiting } (waiting: older than
// REMIND_DAYS). Never the address.
export function inboxItem(a, { oidField = "OBJECTID", gidField = "GlobalID", now = Date.now() } = {}, cfg = EMAIL) {
  const F = cfg.INBOX.FIELDS;
  const received = ms(a?.[F.RECEIVED]);
  return {
    objectId: a?.[oidField] ?? null,
    globalId: a?.[gidField] ?? null,
    fromName: String(a?.[F.FROM_NAME] ?? "").trim(),
    subject: stripTag(a?.[F.SUBJECT]),
    received,
    waiting: Number.isFinite(received) && now - received > cfg.REMIND_DAYS * DAY_MS,
    // section 100: the first sentence of its text (body_text, when read; the Add email list)
    preview: a?.[F.BODY] ? previewText(compactShortLines(String(a[F.BODY]).replace(/\r\n?/g, "\n")), cfg.PREVIEW_CHARS, 1) : "",
  };
}

// The Where list's first part (section 96): what codes_found names that was found, in this order: entries by code,
// requests by number, parcels by tax ID, each once. lookups: { entries, requests, parcels }: Maps from the found value
// to what the caller looked up ({ label, … }; a value not found is not in its Map). Returns [{ kind, key, label, ...the
// lookup }].
export function matchSuggestions(codesFound, lookups = {}) {
  const found = parseCodesFound(codesFound);
  const out = [];
  const add = (kind, keys, map) => {
    for (const key of keys) {
      const hit = map?.get?.(key);
      if (hit && !out.some((o) => o.kind === kind && o.key === key)) out.push({ kind, key, ...hit, label: hit.label ?? key });
    }
  };
  // section 98: parcels by tax ID first, then requests, then entries by code
  add("parcel", found.parcels, lookups.parcels);
  add("request", found.requests, lookups.requests);
  add("entry", found.codes, lookups.entries);
  return out;
}

// The new email entry's attributes, or { error }. messages: emailChain.splitChain's; picks: the ticked indexes; target:
// the place (a notes target: layerKey, idValue, idField, label). note_text: the ticked messages in order, each under its
// header line (emailChain.joinMessages), cut to NOTES.MAX_CHARS with "(cut)". email_from_name, email_subject (without
// the tag) and event_date: the newest ticked message's (event_date: else `received`). entry_type and origin email. The
// entry's code is written by the store after the add (entryCodes.js). No follow-up field: an email never opens or closes
// a follow-up (followup_of on an entry closes the follow-up it names, contactLogic.followupState).
export function buildEmailEntry(messages, picks, target, { authorName = null, lengths = {}, received = null } = {}, cfg = { NOTES, EMAIL }) {
  const N = cfg.NOTES, E = cfg.EMAIL, F = N.FIELDS;
  const ticked = new Set(picks ?? []);
  const picked = (messages ?? []).filter((_, i) => ticked.has(i));
  if (!picked.length) return { error: E.TEXT.PICK_ONE };
  if (!target) return { error: E.TEXT.PICK_PLACE };
  // cut to the layer's note_text length by newNoteRecord (safeText, fitText with EMAIL.CUT_MARKER)
  const text = joinMessages(picked);
  const newest = picked[0];
  const eventDate = Number.isFinite(newest.date) ? newest.date : Number.isFinite(received) ? received : Date.now();
  const base = newNoteRecord(text, target, { authorName, lengths, entry: { entryType: N.ENTRY_TYPES.EMAIL, eventDate, origin: N.ORIGINS.EMAIL, changesJson: null } }, N);
  if (base.error) return base;
  const cut = (field, v) => (!present(v) ? null : fitText(safeText(String(v)), lengths[field], E.CUT_MARKER));
  return {
    attributes: {
      ...base.attributes,
      [F.EMAIL_FROM_NAME]: cut(F.EMAIL_FROM_NAME, newest.from),
      [F.EMAIL_SUBJECT]: cut(F.EMAIL_SUBJECT, stripTag(newest.subject)),
    },
  };
}

// What filing an inbox email adds (section 97): parsed: { messages (splitChain's), attachments (parseEmail's, decoration
// left out) }; choices: { messages: the ticked message indexes, attachments: the ticked attachment indexes, code: the
// new entry's code }. Returns { noteText: the ticked messages in order under their header lines (joinMessages; the
// entry's own cut to the field happens in buildEmailEntry), attachmentsToAdd: the stored email first ({ kind:
// "original" }), then the ticked photos (resized) and files in the email's order (emailPhotos.photoPlan's steps),
// skipped: ticked ones that stay in the original email only ({ name, reason: "type" | "size" }) }.
export function filingPlan(parsed, { messages = [], attachments = [], code = null } = {}, cfg = EMAIL) {
  const m = new Set(messages), a = new Set(attachments);
  const picked = (parsed?.messages ?? []).filter((_, i) => m.has(i));
  const steps = photoPlan(parsed?.attachments, code, cfg).filter((st) => a.has(st.index));
  return {
    noteText: picked.length ? joinMessages(picked) : "",
    attachmentsToAdd: [{ kind: "original" }, ...steps.filter((st) => st.kind !== "skip")],
    skipped: steps.filter((st) => st.kind === "skip").map((st) => ({ name: st.name, reason: st.reason })),
  };
}

// The inbox row's update once filed (status filed, filed_entry the new entry's GlobalID) or dismissed (Not needed).
export const inboxUpdate = (objectId, oidField, { filedEntry = null, dismissed = false } = {}, cfg = EMAIL.INBOX) => ({
  [oidField]: objectId,
  [cfg.FIELDS.STATUS]: dismissed ? cfg.STATUS.DISMISSED : cfg.STATUS.FILED,
  ...(dismissed ? {} : { [cfg.FIELDS.FILED_ENTRY]: filedEntry }),
});

// ---- "Based on an email" (section 96, the close dialogs) and Move

// The email entries a closing can be based on: the active email entries among `entries` (the feature's or request's
// loaded timeline), newest first, as { globalId, objectId, from, time }.
export function emailChoices(entries, cfg = NOTES) {
  const t = (e) => (Number.isFinite(e.eventTime) ? e.eventTime : Number.isFinite(e.eventDate) ? e.eventDate : e.created ?? null);
  return (entries ?? [])
    .filter((e) => e && e.entryType === cfg.ENTRY_TYPES.EMAIL && e.status !== cfg.STATUS.RETRACTED && present(e.globalId))
    .sort((a, b) => (t(b) ?? -Infinity) - (t(a) ?? -Infinity))
    .map((e) => ({ globalId: e.globalId, objectId: e.objectId, from: e.emailFromName || "", time: t(e) }));
}

// ref_entries' value (section 97: never a cut code): { value } with every ticked GlobalID, comma separated (null for
// none), or { error: "Too many linked entries." } when they don't all fit the field; nothing is saved then.
export const refEntriesValue = (gids, max = Infinity, cfg = EMAIL) => fitList(gids, max, ",", cfg.TEXT.TOO_MANY_REFS);

// What a closing entry's "Based on" line links to: each of its refEntries that is an email entry among `entries`
// (GlobalIDs compared without braces and case), as { objectId, from, time }.
export function basedOn(note, entries, cfg = NOTES) {
  const key = (g) => String(g ?? "").replace(/[{}]/g, "").toLowerCase();
  const byKey = new Map((entries ?? []).filter((e) => e?.entryType === cfg.ENTRY_TYPES.EMAIL).map((e) => [key(e.globalId), e]));
  const t = (e) => (Number.isFinite(e.eventTime) ? e.eventTime : Number.isFinite(e.eventDate) ? e.eventDate : e.created ?? null);
  return (note?.refEntries ?? []).map((g) => byKey.get(key(g))).filter(Boolean).map((e) => ({ objectId: e.objectId, from: e.emailFromName || "", time: t(e) }));
}

// Who may move an email entry: its own author (the creator, case ignored) or an email filer (EMAIL.FILER_ROLE); an active
// email entry only.
export function canMoveEmail(note, user, admin, cfg = NOTES) {
  if (!note || note.entryType !== cfg.ENTRY_TYPES.EMAIL || note.status === cfg.STATUS.RETRACTED) return false;
  if (admin) return true;
  return present(user) && present(note.creator) && lower(note.creator) === lower(user);
}

// ---- the "New email" marker on For you (section 96)

// Which of my open follow-ups get "New email": an active email entry filed on the follow-up's chain (the same feature
// or request: source_layer and source_id) after the follow-up was logged, by someone other than its owner (the
// assignee, case ignored), and after the owner last opened it in this browser (seen: { [gidKey]: ms }). states: For
// you's follow-up states ({ entry }); emails: email entries ({ status, creator, created, source }). Returns a Set of
// the follow-ups' gid keys (no braces, lower case).
export const markKey = (g) => String(g ?? "").trim().replace(/[{}]/g, "").toLowerCase();
export function newEmailMarks(states, emails, seen = {}, cfg = NOTES) {
  const key = markKey;
  const src = (e) => `${e?.source?.layerKey ?? ""}\n${e?.source?.idValue ?? ""}`;
  const bySource = new Map();
  for (const m of emails ?? []) {
    if (m?.entryType !== undefined && m.entryType !== cfg.ENTRY_TYPES.EMAIL) continue;
    if (m?.status === cfg.STATUS.RETRACTED || !Number.isFinite(m?.created)) continue;
    if (!bySource.has(src(m))) bySource.set(src(m), []);
    bySource.get(src(m)).push(m);
  }
  const out = new Set();
  for (const s of states ?? []) {
    const e = s?.entry, k = key(e?.globalId);
    if (!k) continue;
    const owner = lower(e.followup?.to);
    const since = Math.max(Number.isFinite(e.created) ? e.created : -Infinity, Number.isFinite(seen?.[k]) ? seen[k] : -Infinity);
    if ((bySource.get(src(e)) ?? []).some((m) => m.created > since && lower(m.creator) !== owner)) out.add(k);
  }
  return out;
}

// The last seen times kept per browser, by follow-up GlobalID only (EMAIL.SEEN_KEY): read safely, newest kept, at most
// `max` (the oldest dropped).
export function seenTimes(stored, max = 500) {
  let v;
  try { v = typeof stored === "string" ? JSON.parse(stored) : stored; } catch { v = null; }
  const pairs = Object.entries(v && typeof v === "object" && !Array.isArray(v) ? v : {}).filter(([k, t]) => /^[0-9a-f-]{36}$/.test(k) && Number.isFinite(t));
  return Object.fromEntries(pairs.sort((a, b) => b[1] - a[1]).slice(0, max));
}

// Whether an email entry's files are still to be added from its stored email (section 97): it has a stored email
// ("_email.txt") and no other attachment. (The brief's rule is "no _photo_ attachment"; any other file counts here, so
// an email whose only file is a PDF isn't added again on every open.)
// Only the flow's "<code>_email.txt" counts: an email filed from the inbox keeps the inbox's "email_<timestamp>_email.txt",
// so the attachments its sender left unticked are never added later.
export function emailNeedsFiles(files, cfg = EMAIL) {
  const list = files ?? [];
  const stored = (f) => String(f?.name ?? "").toLowerCase().endsWith(cfg.ORIGINAL_SUFFIX.toLowerCase());
  const coded = (f) => new RegExp(`^${cfg.CODE.PREFIX}[0-9a-f]{${cfg.CODE.HEX_LENGTH}}${cfg.ORIGINAL_SUFFIX.replace(/\./g, "\\.")}$`, "i").test(String(f?.name ?? ""));
  return list.some(coded) && list.every(stored);
}

// ---- filed_under: one code per thread (section 98)

// The email entries filed under an entry's code: active email entries whose filed_under is that code (any case), in
// the given order. code: the entry's own code (emailCode.codeOf).
export function emailsFiledUnder(code, entries, cfg = NOTES) {
  const c = String(code ?? "").trim().toUpperCase();
  if (!c) return [];
  return (entries ?? []).filter((e) => e?.entryType === cfg.ENTRY_TYPES.EMAIL && e.status !== cfg.STATUS.RETRACTED && String(e.filedUnder ?? "").toUpperCase() === c);
}

// What filed_under gets when an email is filed on (or moved to) a place: the code of an entry place, null for a feature.
export const filedUnderFor = (place, codeOfEntry) => (place?.kind === "entry" && place.entry ? codeOfEntry(place.entry) ?? null : null);

// How an entry is named in "Filed under …": a follow-up by its assignee, an email by its sender, else the first line of
// its text (at most `max` characters), else its feature's label.
export function entryLabel(e, { max = 60 } = {}, cfg = { NOTES, EMAIL }) {
  const T = cfg.EMAIL.TEXT;
  if (!e) return "";
  if (e.entryType === cfg.NOTES.ENTRY_TYPES.EMAIL) return T.ENTRY_LABEL_EMAIL(e.emailFromName);
  const first = String(e.text ?? "").split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";
  if (Number.isFinite(e.followup?.due) && (e.followup?.toName || e.followup?.to)) return T.ENTRY_LABEL_FOLLOWUP(e.followup.toName || e.followup.to);
  if (first) return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
  return e.source?.label || "";
}

// ---- the Activity Log's email actions (section 100)

// The code people should use for a feature's thread (Copy email code beside Add note). entries: the feature's loaded
// entries; open: the gid keys (contactLogic.gidKey) of its open follow-ups (contactLogic.followupState). In order:
//   1. the newest open follow-up (not retracted, not done);
//   2. when the newest entry is an email: its filed_under, if set (the entry it names, when loaded);
//   3. otherwise the newest entry that isn't an email and isn't retracted;
// never an email entry's own code. codeOf: emailCode.codeOf. Returns { code, entry } or null (nothing to copy).
export function threadCode(entries, { open = new Set(), codeOf, gidKey = (g) => String(g ?? "").replace(/[{}]/g, "").toUpperCase() } = {}, cfg = NOTES) {
  const t = (e) => (Number.isFinite(e?.eventTime) ? e.eventTime : Number.isFinite(e?.eventDate) ? e.eventDate : Number.isFinite(e?.created) ? e.created : -Infinity);
  const live = (entries ?? []).filter((e) => e && e.status !== cfg.STATUS.RETRACTED).sort((a, b) => t(b) - t(a) || (b.objectId ?? 0) - (a.objectId ?? 0));
  const isEmail = (e) => e.entryType === cfg.ENTRY_TYPES.EMAIL;
  const pick = (e) => { const code = e ? codeOf(e) : null; return code ? { code, entry: e } : null; };
  const openOne = live.find((e) => !isEmail(e) && open.has(gidKey(e.globalId)));
  if (openOne) return pick(openOne);
  const newest = live[0];
  if (newest && isEmail(newest) && newest.filedUnder) {
    const code = String(newest.filedUnder).toUpperCase();
    return { code, entry: live.find((e) => !isEmail(e) && codeOf(e) === code) ?? null };
  }
  return pick(live.find((e) => !isEmail(e)));
}

// The Add email list (section 100): the waiting inbox items (emailInbox.mine's: my own, or all for an email filer),
// newest first, narrowed by a search over the subject and the sender's name (case ignored, every word must match).
export function waitingEmails({ mine = [], all = [], filer = false } = {}, query = "") {
  const words = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const list = (filer ? all : mine).slice().sort((a, b) => (b.received ?? -Infinity) - (a.received ?? -Infinity));
  return words.length ? list.filter((i) => { const hay = `${i.subject ?? ""} ${i.fromName ?? ""}`.toLowerCase(); return words.every((w) => hay.includes(w)); }) : list;
}

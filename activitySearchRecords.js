// The records the activity search reads (section 103): the pure parts between the layers and activitySearchLogic.js,
// tested. No DOM and no SDK imports. The field names come from config (NOTES.FIELDS, REQUESTS.FIELDS).
//
// What is read: only the fields the search uses. The caller's name is read (Jackson, 2026-12-22); the phone and email
// fields never are. A generated closing ("Closed by … for the group") and the further entries of a follow-up sent to
// several people are left out, so one message is one result.
import { ACTIVITY_SEARCH, EMAIL, NOTES, REQUESTS } from "./config.js";
import { BAND, entryDoc, requestDoc } from "./activitySearchLogic.js";
import { codeLabel } from "./contactLogic.js";
import { compactShortLines, dropEmptyForward, ownWords, splitChain } from "./emailChain.js";
import { quote } from "./filterSql.js";
import { timestampLiteral } from "./recentLogic.js";

const DAY_MS = 86400000;
const present = (v) => v !== null && v !== undefined && String(v).trim() !== "";
const lower = (v) => String(v ?? "").trim().toLowerCase();

// ---- the fields

// The notes layer's field names under activitySearchLogic's keys (its ENTRY_FIELDS). edit: editor tracking's names.
export function noteFields({ oidField = "OBJECTID", edit = {} } = {}, cfg = NOTES) {
  const F = cfg.FIELDS;
  return {
    oid: oidField, type: F.ENTRY_TYPE, origin: F.ORIGIN, status: F.STATUS, text: F.TEXT, author: F.AUTHOR_NAME,
    eventDate: F.EVENT_DATE, created: edit?.creationDateField ?? null, sourceLayer: F.SOURCE_LAYER, sourceId: F.SOURCE_ID, sourceLabel: F.SOURCE_LABEL,
    code: F.ENTRY_CODE, filedUnder: F.FILED_UNDER, subject: F.EMAIL_SUBJECT, fromName: F.EMAIL_FROM_NAME,
    customerType: F.CONTACT.CUSTOMER_TYPE, method: F.CONTACT.METHOD, topics: F.CONTACT.TOPICS, staffContact: F.CONTACT.STAFF,
    followupName: F.FOLLOWUP.TO_NAME, caller: [F.CONTACT.NAME],
  };
}
// The requests layer's, under its REQUEST_FIELDS.
export function requestFields({ oidField = "OBJECTID" } = {}, cfg = REQUESTS) {
  const F = cfg.FIELDS;
  return {
    oid: oidField, id: F.id, category: F.category, type: F.type, details: F.details, location: F.location, resolution: F.resolution,
    legacyNotes: F.legacyNotes, assignedTo: F.assignedTo, closedBy: F.closedBy, status: F.status, created: F.created, caller: [F.firstName, F.lastName],
  };
}
// The outFields of a read: the mapped fields the layer has, and `extra` (the last edit's date, what tells a generated
// closing). names: the layer's field names.
export function outFieldsOf(map, names, extra = []) {
  const has = new Set(names ?? []);
  return [...new Set([...Object.values(map).flat(), ...extra])].filter((n) => n && has.has(n));
}
// Read with the notes' fields: the creator (who wrote an entry without an author's name), a closing's and a group's keys (generated closings, one message to several people)
export const noteExtras = (edit = {}, cfg = NOTES) => [cfg.FIELDS.FOLLOWUP.OF, cfg.FIELDS.FOLLOWUP.GROUP, edit?.creatorField ?? null, edit?.editDateField ?? null];

// ---- the where clauses

// The notes to read: every status (a retracted entry replaces its older copy), not the snapshots and detected edits,
// which are never searched. has: { entryType, origin } (optional fields). since: only rows edited from then on (ms).
export function notesReadWhere({ has = { entryType: true, origin: true }, editDateField = null, since = null } = {}, cfg = NOTES) {
  const F = cfg.FIELDS, parts = [];
  if (has.entryType) parts.push(`(${F.ENTRY_TYPE} IS NULL OR ${F.ENTRY_TYPE} <> ${quote(cfg.ENTRY_TYPES.SNAPSHOT)})`);
  if (has.origin) parts.push(`(${F.ORIGIN} IS NULL OR ${F.ORIGIN} <> ${quote(cfg.ORIGINS.DETECTED)})`);
  return [...parts, ...sinceWhere(editDateField, since)].join(" AND ") || "1=1";
}
export const requestsReadWhere = ({ editDateField = null, since = null } = {}) => sinceWhere(editDateField, since).join("") || "1=1";
// From the newest edit on hand (the server's clock, never this computer's), its own second included: applyRows drops
// what is held already.
const sinceWhere = (field, since) => (field && Number.isFinite(since) ? [`${field} >= ${timestampLiteral(since)}`] : []);

// Rows read (attributes) into `held` (Map: object id -> attributes), by object id. Returns { changed, newest }: whether
// any row is new or was edited since, and the newest edit's date. Without an edit date every row counts as changed.
export function applyRows(held, rows, { oidField = "OBJECTID", editDateField = null, newest = null } = {}) {
  let changed = false;
  for (const a of rows ?? []) {
    const id = a[oidField], t = editDateField ? ms(a[editDateField]) : null, old = held.get(id);
    if (t !== null && (newest === null || t > newest)) newest = t;
    if (old && t !== null && ms(old[editDateField]) === t) continue;
    held.set(id, a);
    changed = true;
  }
  return { changed, newest };
}
const ms = (v) => (v instanceof Date ? v.getTime() : Number.isFinite(v) ? v : null);

// ---- what a note or an email says

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Whether a text is one a config template writes, whatever its one value is
const madeBy = (template) => {
  const [before, after] = template("\u0001").split("\u0001");
  const re = new RegExp(`^${escape(before)}.+${escape(after ?? "")}$`);
  return (text) => re.test(String(text ?? "").trim());
};

// A closing with only the text Atlas writes (Mark done for a group; a request's Complete or Cancel). One with a written
// answer, a reason or a note is not.
export function isGeneratedClosing(a, cfg = NOTES, requests = REQUESTS) {
  const F = cfg.FIELDS;
  if (!present(a?.[F.FOLLOWUP.OF])) return false;
  return madeBy(cfg.CONTACT.TEXT.GROUP_CLOSED)(a[F.TEXT]) || madeBy(requests.TEXT.CLOSING_NOTE)(a[F.TEXT]);
}

// A follow-up to several people is one entry per person, the same message in each: only the first is kept, with every
// name in it. A member with words of its own stays. rows: active or not; a retracted one is left as it is.
export function mergeGroups(rows, cfg = NOTES) {
  const F = cfg.FIELDS, U = F.FOLLOWUP, T = cfg.CONTACT.TEXT;
  const memberNote = madeBy(T.GROUP_MEMBER_NOTE), plainNote = T.GROUP_MEMBER_NOTE("");
  const text = (a) => String(a[F.TEXT] ?? "").trim();
  const groups = new Map();
  for (const a of rows ?? []) {
    if (!present(a[U.GROUP]) || present(a[U.OF]) || lower(a[F.STATUS]) === lower(cfg.STATUS.RETRACTED)) continue;
    const k = lower(a[U.GROUP]);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  const drop = new Set(), names = new Map();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const [lead, ...rest] = list; // the layer's order: object ids rise with each person
    const same = rest.filter((a) => !text(a) || text(a) === text(lead) || text(a) === plainNote || memberNote(text(a)));
    for (const a of same) drop.add(a);
    names.set(lead, [...new Set([lead, ...same].map((a) => a[U.TO_NAME]).filter(present))].join(T.GROUP_NAMES_SEP));
  }
  return (rows ?? []).filter((a) => !drop.has(a)).map((a) => (names.get(a) ? { ...a, [U.TO_NAME]: names.get(a) } : a));
}

// An email's own words (activitySearchLogic's cleanEmail): each message of the chain without its banners, its
// signature and its sign-off, and the names in the chain. Without this every "Traffic Engineer" in a signature is about traffic.
export function emailWords(text, a, cfg = NOTES, email = EMAIL) {
  const F = cfg.FIELDS;
  const subject = a?.[F.EMAIL_SUBJECT];
  const messages = dropEmptyForward(splitChain(compactShortLines(String(text ?? "").replace(/\r\n?/g, "\n")), { from: a?.[F.EMAIL_FROM_NAME], subject }), subject);
  return {
    text: messages.map((m) => ownWords(m.body)).filter(present).join("\n\n"),
    people: [...new Set(messages.map((m) => m.from).filter((n) => present(n) && n !== email.CHAIN.NO_NAME))],
  };
}

// activitySearchLogic's labelOf: topics from config, method and customer type from the layer's domains.
export const labelOf = (domains = {}, cfg = NOTES) => (field, code) =>
  (field === "topics" ? cfg.CONTACT.TOPICS.find((t) => t.code === code)?.label : codeLabel(domains?.[field], code)) ?? code;

// Every record to search: the notes' rows and the requests' (attributes, any order).
export function recordsOf({ notes = [], requests = [], noteMap = noteFields(), requestMap = requestFields(), domains = {} } = {}) {
  const byId = [...notes].sort((a, b) => (a[noteMap.oid] ?? 0) - (b[noteMap.oid] ?? 0));
  const label = labelOf(domains);
  return [
    ...mergeGroups(byId.filter((a) => !isGeneratedClosing(a))).map((a) => entryDoc(a, noteMap, { cleanEmail: emailWords, labelOf: label })),
    ...requests.map((a) => requestDoc(a, requestMap)),
  ].filter(Boolean);
}

// ---- the results

// A result's places by section: the matches, the related ones, and the ones with only some of the words.
export const sectionsOf = (result) => {
  const of = (band) => (result?.groups ?? []).filter((g) => g.band === band);
  return { matches: of(BAND.MATCH), related: of(BAND.RELATED), partial: of(BAND.PARTIAL) };
};

// The text searched with the words to leave out: each as "-word" (or -"word" when it doesn't start with a letter, which the
// engine takes only in quotes), before the text, whose last word may still be half typed.
export function leaveOut(text, words) {
  const list = String(words ?? "").split(/[\s,;]+/).map((w) => w.replace(/^-+|"/g, "")).filter(Boolean);
  return [...list.map((w) => (/^\p{L}+$/u.test(w) ? `-${w}` : `-"${w}"`)), text].join(" ");
}

// The results' places for the map: [{ key, request: its id or null, entries: the object ids of what was found there }].
// Entries on a request are on the map as its point, so they aren't counted as a badge's.
export const placesOf = (groups, noteMap = noteFields(), key = REQUESTS.SOURCE_KEY) => (groups ?? []).map((g) => {
  const request = g.key.startsWith(`${key}|`) ? g.key.slice(key.length + 1) : null;
  return { key: g.key, request, entries: new Set(request === null ? g.hits.map((h) => h.doc.data[noteMap.oid]) : []) };
});
// All of them together, for the map's filters: { entries: a Set, requests: ids }.
export const mapPlaces = (places) => ({ entries: new Set(places.flatMap((p) => [...p.entries])), requests: places.map((p) => p.request).filter((id) => id !== null) });

// A found note, contact or email as notesMap.openEntry and the request dialog take it.
export const entryTarget = (doc, map = noteFields()) => ({
  objectId: doc.data[map.oid],
  source: { layerKey: doc.data[map.sourceLayer], idValue: doc.data[map.sourceId], label: doc.data[map.sourceLabel] },
});

// How a search was read, for viewer.activitySearch.explain: the subjects only, never the other words (they can be names).
export function readAs({ terms = [], soft = [] } = {}, T = ACTIVITY_SEARCH.TEXT) {
  const subjects = [...new Set(terms.map((t) => t.label).filter(Boolean))];
  return T.READ_AS(subjects, terms.filter((t) => !t.label).length, soft.length);
}

// The Time option's start (ms), or null for All.
export const sinceDays = (days, now = Date.now()) => (Number.isFinite(days) && days > 0 ? now - days * DAY_MS : null);

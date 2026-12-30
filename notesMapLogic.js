// Notes and contacts on the map (section 62): the pure parts, tested. No DOM and no SDK imports.
//
// A badge stands for one feature with active notes or contacts (roads: one anchor point, the segment the note was
// written on). It carries counts, dates and the follow-up state only: never note text or customer details.
import { ACTIVITY_SEARCH, NOTES } from "./config.js";
import { quote } from "./filterSql.js";
import { anchorPoint } from "./notesLogic.js";
import { assigneeName, followupState } from "./contactLogic.js";

const DAY_MS = 86400000;
const M = NOTES.MAP;

// ---- the where clauses

// The entries that count: active, a comment or contact (null entry_type: a comment), not an automatic origin. has:
// { entryType, origin } (the activity fields are optional on the layer: without them every active entry is a note).
// sourceKeys: the source_layer keys to read (null: all).
export function entriesWhere({ has = { entryType: true, origin: true }, sourceKeys = null } = {}, cfg = NOTES) {
  const F = cfg.FIELDS, m = cfg.MAP;
  const parts = [`${F.STATUS} = ${quote(cfg.STATUS.ACTIVE)}`];
  if (has.entryType) {
    const types = m.ENTRY_TYPES.map(quote).join(", ");
    parts.push(m.ENTRY_TYPES.includes(cfg.ENTRY_TYPES.COMMENT) ? `(${F.ENTRY_TYPE} IN (${types}) OR ${F.ENTRY_TYPE} IS NULL)` : `${F.ENTRY_TYPE} IN (${types})`);
  }
  if (has.origin && m.EXCLUDE_ORIGINS.length) parts.push(`(${F.ORIGIN} IS NULL OR ${F.ORIGIN} NOT IN (${m.EXCLUDE_ORIGINS.map(quote).join(", ")}))`);
  if (sourceKeys) parts.push(sourceKeys.length ? `${F.SOURCE_LAYER} IN (${sourceKeys.map(quote).join(", ")})` : "1=0");
  return parts.join(" AND ");
}

// `field IN (...)` clauses for these values, `chunk` at a time, quotes doubled (numbers as numbers).
export function inLists(field, values, chunk = M.QUERY_CHUNK) {
  const unique = [...new Set(values)];
  const out = [];
  for (let i = 0; i < unique.length; i += chunk) {
    const part = unique.slice(i, i + chunk).map((v) => (typeof v === "number" ? String(v) : quote(v)));
    out.push(`${field} IN (${part.join(", ")})`);
  }
  return out;
}

// ---- the Call log's filters (section 69; the Log until section 81): the Activity block's Call log tab and the badges
// use the same ones. Show is stored as type, Mine only as who ("mine" or "all").

const L = NOTES.ACTIVITY_BLOCK.LOG;
// The defaults: every type, the last LOG.DEFAULTS.DAYS days (section 94: 90; All until then), everyone.
const defaultDays = (d = L.DEFAULTS?.DAYS) => (d === null || L.WINDOWS.includes(d) ? d ?? null : null);
export const DEFAULT_FILTERS = Object.freeze({ type: "all", days: defaultDays(), who: "all" });

// Saved filters made safe: an unknown or missing value becomes its default (the Log's "requests" type, sections 76 to 80,
// too: requests have their own tab since section 81).
export function sanitizeFilters(saved, windows = L.WINDOWS) {
  const s = saved && typeof saved === "object" ? saved : {};
  return {
    type: ["all", "notes", "contacts", "emails"].includes(s.type) ? s.type : DEFAULT_FILTERS.type,
    days: s.days === null || windows.includes(s.days) ? (s.days === undefined ? DEFAULT_FILTERS.days : s.days) : DEFAULT_FILTERS.days,
    who: s.who === "mine" ? "mine" : DEFAULT_FILTERS.who,
  };
}

// Whether the filters leave anything out (the default 90 days does): the badges apply them, and the legend says so.
export const filtersNarrow = (f) => !!f && (!!f.only || f.type !== "all" || f.days != null || f.who === "mine");
export const isDefaultFilters = (f) => !f || (f.type === DEFAULT_FILTERS.type && (f.days ?? null) === DEFAULT_FILTERS.days && f.who === DEFAULT_FILTERS.who);

// An entry's date: event_date (eventDate, or a follow-up's eventTime), else the creator date.
const timeOf = (e) => (Number.isFinite(e?.eventDate) ? e.eventDate : Number.isFinite(e?.eventTime) ? e.eventTime : Number.isFinite(e?.created) ? e.created : null);

// Does an entry pass the filters? type: notes (a comment or no type) or contacts; days: its date within the last `days`
// (an entry with no date never is), as the Log's where clause; who "mine": its creator is `user` (case ignored; with no
// user, or no creator field on the layer (`creators` false), Mine leaves every entry in, as the Log does without editor
// tracking). maxAgeDays (NOTES.MAP.MAX_AGE_DAYS, null: none) applies on top.
export function entryMatches(e, filters = DEFAULT_FILTERS, { user = null, now = Date.now(), maxAgeDays = M.MAX_AGE_DAYS, creators = true } = {}, cfg = NOTES) {
  const f = filters ?? DEFAULT_FILTERS;
  // the activity search (section 103): what it found, of any age; alone (only), or beside what the filters show (also)
  if (f.only) return f.only.has(e?.objectId);
  if (f.also?.has(e?.objectId)) return true;
  const contact = (e?.entryType ?? cfg.ENTRY_TYPES.COMMENT) === cfg.ENTRY_TYPES.CONTACT;
  if (f.type === "notes" && contact) return false;
  if (f.type === "contacts" && !contact) return false;
  if (f.type === "emails" && e?.entryType !== cfg.ENTRY_TYPES.EMAIL) return false;
  for (const days of [f.days, maxAgeDays]) {
    if (!Number.isFinite(days) || days <= 0) continue;
    const t = timeOf(e);
    if (!Number.isFinite(t) || t < now - days * DAY_MS) return false;
  }
  if (f.who === "mine" && user && creators) return String(e?.creator ?? "").trim().toLowerCase() === String(user).trim().toLowerCase();
  return true;
}

// The legend's line and the Layers entry's suffix for non-default filters: "Last 7 days · Contacts · Mine" ("" at the
// defaults), and "Notes and contacts · filtered".
export function filterText(f, T = L.TEXT) {
  if (!filtersNarrow(f)) return "";
  if (f.only) return ACTIVITY_SEARCH.TEXT.MAP_LINE;
  return [Number.isFinite(f.days) ? T.LAST_DAYS(f.days) : null, f.type === "notes" ? T.TYPE_NOTES : f.type === "contacts" ? T.TYPE_CONTACTS : f.type === "emails" ? T.TYPE_EMAILS : null,
    f.who === "mine" ? T.WHO_MINE : null].filter(Boolean).join(T.SEP);
}
// Is a badge one of the search's results ({ only } or { also })? Without a search every badge counts as one.
export const isFound = (r, f) => { const ids = f?.only ?? f?.also; return !ids || (r?.objectIds ?? []).some((id) => ids.has(id)); };
export const filteredTitle = (title, f, T = L.TEXT) => (filtersNarrow(f) ? T.FILTERED_TITLE(title) : title);

// ---- aggregating

export const badgeKind = (notes, contacts) => (notes > 0 && contacts > 0 ? "both" : contacts > 0 ? "contacts" : "notes");

// Is this entry one that counts (an entry that slipped past the where: retracted, another type, an automatic origin)?
function counts(e, cfg) {
  if (e.status !== undefined && e.status !== null && e.status !== cfg.STATUS.ACTIVE) return false;
  const type = e.entryType ?? cfg.ENTRY_TYPES.COMMENT;
  if (!cfg.MAP.ENTRY_TYPES.includes(type)) return false;
  return !(e.origin && cfg.MAP.EXCLUDE_ORIGINS.includes(e.origin));
}
const latestOf = (e) => (Number.isFinite(e.eventDate) ? e.eventDate : Number.isFinite(e.created) ? e.created : null);

// One record per badge. entries: [{ sourceLayer, sourceId, entryType, origin?, status?, count? (a statistics row's;
// default 1), eventDate, created, objectId?, anchor? ([x, y], roads) }]. followups: { entries, closings } (the notes
// store's follow-up read: everyone's). opts: { roadKeys (Set of source keys that are roads), roadTol (map units), now }.
// Returns [{ badgeKey, sourceLayer, sourceId, kind, notes, contacts, total, latest, followup: "none" | "open" | "overdue",
// nextDue, assignee, followupEntry (its object id), anchor, streetTotal, objectIds }], newest first.
//
// match (section 69): the Log's filters as a predicate (entryMatches). Badges are keyed by every counted entry, so a road
// badge's key doesn't change with the filters; only matching entries count, a badge with none is left out, and its
// latest date and object ids are the matching entries'. ringsFollow: a follow-up's ring shows only when the entry that
// carries it matches too (NOTES.MAP.RINGS_FOLLOW_FILTER).
export function aggregateEntries(entries, followups = null, { roadKeys = new Set(), roadTol = 1, now = Date.now(), match = null, ringsFollow = M.RINGS_FOLLOW_FILTER } = {}, cfg = NOTES) {
  const byKey = new Map();
  const streets = new Map(); // road "layer\nid" -> [badge records]
  for (const e of entries ?? []) {
    if (!counts(e, cfg) || e.sourceLayer === null || e.sourceLayer === undefined || e.sourceId === null || e.sourceId === undefined) continue;
    const id = String(e.sourceId);
    const base = `${e.sourceLayer}\n${id}`;
    let key = base;
    if (roadKeys.has(e.sourceLayer)) {
      if (!e.anchor) continue; // a road entry without its point can't be placed
      if (!streets.has(base)) streets.set(base, []);
      const list = streets.get(base);
      let hit = list.find((r) => Math.hypot(r.anchor[0] - e.anchor[0], r.anchor[1] - e.anchor[1]) <= roadTol);
      if (!hit) {
        hit = { badgeKey: `${base}\n${list.length}`, anchor: [e.anchor[0], e.anchor[1]] };
        list.push(hit);
      }
      key = hit.badgeKey;
    }
    if (!byKey.has(key)) {
      const road = roadKeys.has(e.sourceLayer);
      byKey.set(key, { badgeKey: key, sourceLayer: e.sourceLayer, sourceId: id, kind: "notes", notes: 0, contacts: 0, total: 0, latest: null,
        followup: "none", nextDue: null, assignee: "", followupEntry: null, anchor: road ? streets.get(base).find((r) => r.badgeKey === key).anchor : null,
        streetTotal: null, objectIds: [] });
    }
    const r = byKey.get(key);
    if (match && !match(e)) continue;
    const n = Number.isFinite(e.count) ? e.count : 1;
    if ((e.entryType ?? cfg.ENTRY_TYPES.COMMENT) === cfg.ENTRY_TYPES.CONTACT) r.contacts += n;
    else r.notes += n;
    r.total += n;
    const t = latestOf(e);
    if (Number.isFinite(t) && (!Number.isFinite(r.latest) || t > r.latest)) r.latest = t;
    if (Number.isFinite(e.objectId)) r.objectIds.push(e.objectId);
  }
  const records = [...byKey.values()].filter((r) => r.total > 0); // a badge with no matching entry is left out
  for (const r of records) r.kind = badgeKind(r.notes, r.contacts);
  // a street's total on each of its badges
  for (const [base, list] of streets) {
    const total = list.reduce((sum, b) => sum + (byKey.get(b.badgeKey)?.total ?? 0), 0);
    for (const b of list) { const r = byKey.get(b.badgeKey); if (r) r.streetTotal = total; }
  }
  // follow-ups: everyone's open ones (followupState: closed ones, and retracted ones, drop out; due today is open)
  if (followups) {
    const states = followupState([...(followups.entries ?? []), ...(followups.closings ?? [])], now, cfg);
    const byOid = new Map();
    for (const r of records) for (const oid of r.objectIds) byOid.set(oid, r);
    const t = (v) => (Number.isFinite(v) ? v : Infinity);
    for (const s of states.values()) {
      if (s.state === "closed" || !(followups.entries ?? []).includes(s.entry)) continue;
      if (match && ringsFollow && !match(s.entry)) continue; // the entry carrying it is outside the filters: no ring
      const src = s.entry.source ?? {};
      const r = byOid.get(s.entry.objectId) ?? (roadKeys.has(src.layerKey) ? null : byKey.get(`${src.layerKey}\n${String(src.idValue)}`));
      if (!r) continue;
      const rank = (x) => (x === "overdue" ? 2 : x === "open" ? 1 : 0);
      // the most urgent: overdue beats open; then the earliest due
      if (rank(s.state) > rank(r.followup) || (rank(s.state) === rank(r.followup) && t(s.due) < t(r.nextDue))) {
        r.followup = s.state;
        r.nextDue = s.due;
        r.assignee = assigneeName(s.entry.followup);
        r.followupEntry = s.entry.objectId ?? null;
      }
    }
  }
  return records.sort((a, b) => (b.latest ?? -Infinity) - (a.latest ?? -Infinity) || a.badgeKey.localeCompare(b.badgeKey));
}

// ---- placing

// Where a feature's badge goes. kind: "polygon" (inside the polygon, the rule a new note's point uses), "line" (halfway
// along its paths) or "point" (the point itself; the badge is drawn offset by cfg.MAP.POINT_OFFSET_PT so the layer's
// own symbol stays visible). Returns { point: [x, y], offsetPt: [dx, dy] } or null.
export function badgePoint(kind, geometry, cfg = NOTES) {
  const p = anchorPoint(kind, geometry);
  if (!p) return null;
  return { point: p, offsetPt: kind === "point" ? [...cfg.MAP.POINT_OFFSET_PT] : [0, 0] };
}

// ---- the look

// The badge's opacity from its newest entry's age: the first FADE step whose MAX_DAYS it is within (null: any age).
// A future date counts as today; no date at all, as the oldest.
export function fadeFor(latest, now = Date.now(), steps = M.FADE) {
  if (!Number.isFinite(latest)) return steps.at(-1).ALPHA;
  const days = Math.max(0, Math.floor((now - latest) / DAY_MS));
  return (steps.find((s) => s.MAX_DAYS === null || days <= s.MAX_DAYS) ?? steps.at(-1)).ALPHA;
}

// The number on a badge: "99+" above MAX_COUNT.
export const countText = (total, b = M.BADGE, T = M.TEXT) => (total > b.MAX_COUNT ? T.MORE(b.MAX_COUNT) : String(total));

// The tooltip's lines for a badge record: counts and the newest date, the follow-up (due or overdue, and who), and on a
// road the segment's count against the street's. Only counts, dates and the assignee's name: never text or customer
// details (the record doesn't hold them). day(ms) and dueDay(ms) format dates; now for overdue.
export function tooltipText(r, { day = (ms) => new Date(ms).toDateString(), dueDay = day, now = Date.now() } = {}, T = M.TEXT) {
  const lines = [];
  const what = [r.notes ? T.NOTES(r.notes) : null, r.contacts ? T.CONTACTS(r.contacts) : null].filter(Boolean).join(", ");
  lines.push([what, Number.isFinite(r.latest) ? T.LATEST(day(r.latest)) : null].filter(Boolean).join(T.SEP));
  if (r.followup === "open" || r.followup === "overdue") {
    const head = r.followup === "overdue" ? T.OVERDUE(dueDay(r.nextDue)) : T.DUE(dueDay(r.nextDue));
    lines.push([head, r.assignee || null].filter(Boolean).join(T.SEP));
  }
  if (r.streetTotal !== null && r.streetTotal !== undefined && r.anchor) {
    const here = r.kind === "notes" ? T.NOTES(r.total) : r.kind === "contacts" ? T.CONTACTS(r.total) : T.ENTRIES(r.total);
    lines.push(T.SEGMENT(here, r.sourceId, r.streetTotal));
  }
  return lines;
}

// The follow-up to open a badge at (the most urgent one's entry), or null.
export const urgentEntry = (r) => (r?.followup === "open" || r?.followup === "overdue" ? r.followupEntry : null);

// How many badges have an open and an overdue follow-up (viewer.notesMap.state).
export const followupCounts = (records) => ({
  open: records.filter((r) => r.followup === "open").length,
  overdue: records.filter((r) => r.followup === "overdue").length,
});

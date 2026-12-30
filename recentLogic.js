// The Activity block's Log tab (Recent until section 69) and the badge tooltip's latest line (section 63): the pure
// parts, tested. No DOM and no SDK imports. Never customer details (contact name, phone, email): only counts, dates,
// codes' labels, the author and the note's first line.
import { EMAIL, NOTES } from "./config.js";
import { quote } from "./filterSql.js";
import { codeLabel, gidKey, methodIcon } from "./contactLogic.js";

const DAY_MS = 86400000;
const A = NOTES.ACTIVITY_BLOCK;

// The first line of a text, cut at `n` characters with an ellipsis ("" for none).
export function firstLine(text, n = A.LOG.LINE_CHARS) {
  const line = String(text ?? "").split(/\r?\n/).map((l) => l.trim()).find(Boolean) ?? "";
  return line.length > n ? `${line.slice(0, Math.max(1, n - 1)).trimEnd()}…` : line;
}

// The window's start (epoch ms) for `days` before `now`, or null for all.
export const windowStart = (days, now = Date.now()) => (Number.isFinite(days) && days > 0 ? now - days * DAY_MS : null);

// An SQL timestamp literal in UTC (stored dates are UTC), as the Query docs write them.
export function timestampLiteral(ms) {
  const d = new Date(ms), p = (n) => String(n).padStart(2, "0");
  return `TIMESTAMP '${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}'`;
}

// The where clause for the Log: the badges' rule (active; comment, contact or null entry_type; origin not detected),
// the kind ("all" | "notes" | "contacts"), the window (event_date within it, or no event_date and a creator date within
// it), and "Mine" (the creator, ignoring case, as the Retract check compares). has: { entryType, origin } (the activity
// fields are optional); creatorField, createdField: editor tracking's (the window and Mine need them).
// excludeKeys (section 84): source keys whose entries are never listed (the requests' while REQUESTS.ENABLED: they have
// their own tab, as the badges leave them out).
export function recentWhere({ kind = "all", days = null, mine = null, has = { entryType: true, origin: true }, creatorField = null, createdField = null, excludeKeys = [], now = Date.now() } = {}, cfg = NOTES) {
  const F = cfg.FIELDS;
  const parts = [`${F.STATUS} = ${quote(cfg.STATUS.ACTIVE)}`];
  const skip = [...new Set((excludeKeys ?? []).filter(Boolean).map(String))];
  if (skip.length) parts.push(`(${F.SOURCE_LAYER} IS NULL OR ${F.SOURCE_LAYER} NOT IN (${skip.map(quote).join(", ")}))`);
  if (has.entryType) {
    const types = cfg.MAP.ENTRY_TYPES;
    if (kind === "notes") parts.push(`(${F.ENTRY_TYPE} = ${quote(cfg.ENTRY_TYPES.COMMENT)} OR ${F.ENTRY_TYPE} IS NULL)`);
    else if (kind === "contacts") parts.push(`${F.ENTRY_TYPE} = ${quote(cfg.ENTRY_TYPES.CONTACT)}`);
    else if (kind === "emails") parts.push(`${F.ENTRY_TYPE} = ${quote(cfg.ENTRY_TYPES.EMAIL)}`);
    else parts.push(`(${F.ENTRY_TYPE} IN (${types.map(quote).join(", ")}) OR ${F.ENTRY_TYPE} IS NULL)`);
  } else if (kind === "contacts" || kind === "emails") parts.push("1=0"); // without the activity fields every entry is a note
  if (has.origin && cfg.MAP.EXCLUDE_ORIGINS.length) parts.push(`(${F.ORIGIN} IS NULL OR ${F.ORIGIN} NOT IN (${cfg.MAP.EXCLUDE_ORIGINS.map(quote).join(", ")}))`);
  const start = windowStart(days, now);
  if (start !== null) {
    const t = timestampLiteral(start);
    const byCreated = createdField ? ` OR (${has.entryType ? `${F.EVENT_DATE} IS NULL AND ` : ""}${createdField} >= ${t})` : "";
    parts.push(has.entryType ? `(${F.EVENT_DATE} >= ${t}${byCreated})` : createdField ? `${createdField} >= ${t}` : "1=1");
  }
  if (mine && creatorField) parts.push(`UPPER(${creatorField}) = ${quote(String(mine).trim().toUpperCase())}`);
  return parts.join(" AND ");
}

// An entry's date: event_date, else the creator date.
export const entryTime = (e) => (Number.isFinite(e?.eventDate) ? e.eventDate : Number.isFinite(e?.created) ? e.created : null);

// Newest first (then the newest logged, then the larger object id).
export const sortRecent = (entries) => [...entries].sort((a, b) => (entryTime(b) ?? -Infinity) - (entryTime(a) ?? -Infinity)
  || (b.created ?? -Infinity) - (a.created ?? -Infinity) || (b.objectId ?? 0) - (a.objectId ?? 0));

const isContact = (e, cfg) => (e.entryType ?? cfg.ENTRY_TYPES.COMMENT) === cfg.ENTRY_TYPES.CONTACT;
// "Phone call · Developer" for a contact (method and customer type labels), "" for a note
const contactHead = (e, domains) => [codeLabel(domains.method, e.contact?.method), codeLabel(domains.customerType, e.contact?.customerType)].filter(Boolean).join(" · ");

// A Recent row's model. e: an entry (notesStore's: noteFrom + contactFrom). opts: { now, domains ({ method,
// customerType }), followups (Map: gidKey -> "open" | "overdue", the open ones), day(ms), time(ms) }. Returns { objectId,
// sourceKey, sourceId, label, author, date, icon, line, followup, imported, kind }.
export function recentRow(e, { now = Date.now(), domains = {}, followups = new Map(), day = (ms) => new Date(ms).toDateString(), time = (ms) => new Date(ms).toTimeString().slice(0, 5) } = {}, cfg = NOTES) {
  const A2 = cfg.ACTIVITY_BLOCK;
  const t = entryTime(e);
  const recent = Number.isFinite(t) && now - t < A2.LOG.TIME_WITHIN_DAYS * DAY_MS;
  const contact = isContact(e, cfg);
  const head = contact ? contactHead(e, domains) : "";
  // an email (section 96): "Email from Person 2 · <subject>"
  const text = e.entryType === cfg.ENTRY_TYPES.EMAIL ? [EMAIL.TEXT.FROM(e.emailFromName), e.emailSubject || firstLine(e.text, A2.LOG.LINE_CHARS)].filter(Boolean).join(A2.TEXT.SEP) : firstLine(e.text, A2.LOG.LINE_CHARS);
  return {
    objectId: e.objectId ?? null,
    sourceKey: e.source?.layerKey ?? null,
    sourceId: e.source?.idValue ?? null,
    label: e.source?.label || (e.source?.idValue !== null && e.source?.idValue !== undefined ? String(e.source.idValue) : ""),
    author: e.authorName || e.creator || "",
    date: Number.isFinite(t) ? (recent ? A2.TEXT.DATE_TIME(day(t), time(t)) : day(t)) : "",
    icon: contact ? methodIcon(e.contact?.method) : e.entryType === cfg.ENTRY_TYPES.EMAIL ? "envelope" : "speech-bubble",
    line: [head, text].filter(Boolean).join(A2.TEXT.SEP),
    followup: followups.get(gidKey(e.globalId)) ?? null,
    imported: e.origin === cfg.ORIGINS.IMPORT,
    kind: contact ? "contact" : e.entryType === cfg.ENTRY_TYPES.EMAIL ? "email" : "note",
  };
}

// The badge tooltip's latest line: "Latest: Phone call · Developer · 'Asked about the setback…' · Nov 12, Jo". Note text:
// its first line cut at TOOLTIP.LATEST_CHARS; the author's first name; never customer details.
export function latestText(e, { domains = {}, day = (ms) => new Date(ms).toDateString() } = {}, cfg = NOTES) {
  if (!e) return "";
  const M = cfg.MAP, T = M.TEXT;
  const head = isContact(e, cfg) ? contactHead(e, domains) : "";
  const text = firstLine(e.text, M.TOOLTIP.LATEST_CHARS);
  const t = entryTime(e);
  const who = String(e.authorName || e.creator || "").trim().split(/\s+/)[0] ?? "";
  const when = [Number.isFinite(t) ? day(t) : "", who].filter(Boolean).join(", ");
  return T.LATEST_LINE([head, text ? T.QUOTE(text) : "", when].filter(Boolean));
}

// The open follow-ups by entry: Map(gidKey -> "open" | "overdue") from followupState's map.
export function openFollowups(states) {
  const out = new Map();
  for (const [key, s] of states ?? []) if (s.state === "open" || s.state === "overdue") out.set(key, s.state);
  return out;
}

import { EMAIL } from "./config.js";
import { quote } from "./filterSql.js";

// The email code (section 96): "E-" + 8 hex characters of an entry's GlobalID, unique across the notes layer. An email
// whose subject carries "[Atlas E-3F9A21C7]" is filed on that entry. Pure, tested (emailCode.test.mjs); the store
// writes and checks codes (entryCodes.js).

const hexOf = (globalId) => {
  const hex = String(globalId ?? "").replace(/[{}-]/g, "").toUpperCase();
  return /^[0-9A-F]{32}$/.test(hex) ? hex : null;
};

// The code at `offset` (0, 8, 16 or 24) in the GlobalID's 32 hex characters (braces and dashes removed, upper case);
// null for a value that isn't a GlobalID or an offset past its end.
export function entryCode(globalId, offset = 0, cfg = EMAIL.CODE) {
  const hex = hexOf(globalId);
  const n = cfg.HEX_LENGTH;
  if (!hex || !Number.isInteger(offset) || offset < 0 || offset + n > hex.length) return null;
  return `${cfg.PREFIX}${hex.slice(offset, offset + n)}`;
}

// The first code of the GlobalID that isn't taken: offset 0, then 8, 16, 24. isTaken(code) may return a promise (a
// layer query). All four taken (practically never): throws. A GlobalID that isn't one: throws.
export async function uniqueCode(globalId, isTaken, cfg = EMAIL.CODE) {
  if (!hexOf(globalId)) throw new Error("Email codes: not a GlobalID.");
  for (let offset = 0; offset + cfg.HEX_LENGTH <= 32; offset += cfg.HEX_LENGTH) {
    const code = entryCode(globalId, offset, cfg);
    if (!(await isTaken(code))) return code;
  }
  throw new Error("Email codes: every code of this GlobalID is taken.");
}

const CODE_RE = (cfg) => new RegExp(`^${cfg.PREFIX.replace(/[-]/g, "\\-")}[0-9A-F]{${cfg.HEX_LENGTH}}$`, "i");

// A stored or typed code in its one form (upper case), or null when it isn't one.
export function normalizeCode(value, cfg = EMAIL.CODE) {
  const v = String(value ?? "").trim().replace(/\s+/g, "");
  return CODE_RE(cfg).test(v) ? v.toUpperCase() : null;
}

// What an entry shows and copies: its stored code, else the one computed from its GlobalID (a flow entry whose code
// isn't written yet), else null.
export const codeOf = (entry, cfg = EMAIL.CODE) => normalizeCode(entry?.code, cfg) ?? entryCode(entry?.globalId, 0, cfg);

// What goes in a subject: "[Atlas E-3F9A21C7]".
export const tagText = (code, cfg = EMAIL.CODE) => cfg.TAG(code);

// The code in an email subject: "[Atlas E-XXXXXXXX]", any case, spaces tolerated inside the brackets, 8 hex
// characters; FW:/RE: and anything else around it don't matter. Two tags: the first wins. Anything else (a request
// number "[Atlas CR-1234]", a short code, junk): null. Returns { code } or null. The flow uses the same rule.
export function parseTag(subject, cfg = EMAIL.CODE) {
  const p = cfg.PREFIX.replace(/-$/, "");
  const re = new RegExp(`\\[\\s*${cfg.TAG_WORD}\\s+(${p}\\s*-\\s*[0-9a-f]{${cfg.HEX_LENGTH}})\\s*\\]`, "gi");
  for (const m of String(subject ?? "").matchAll(re)) {
    const code = normalizeCode(m[1], cfg);
    if (code) return { code };
  }
  return null;
}

// The where clause for one code (stored in upper case; matched as given after normalizing).
export const codeWhere = (code, field) => `${field} = ${quote(code)}`;

// ?entry= as a code: { code } for "E-3F9A21C7" in any case, null for anything else (the GlobalID parser takes over).
export function parseCodeParam(value, cfg = EMAIL.CODE) {
  const code = normalizeCode(value, cfg);
  return code ? { code } : null;
}

// The duplicate check (section 96): rows of entries sharing a code, or with none, as { objectId, globalId, code,
// created }. In each group of one code the oldest keeps it (by created, then object id) and the newer ones need a new
// one; an entry with no code needs one. Returns [{ objectId, globalId }] in that order, oldest groups first.
export function codesToFix(rows, cfg = EMAIL.CODE) {
  const groups = new Map(), out = [];
  for (const r of rows ?? []) {
    const code = normalizeCode(r?.code, cfg);
    if (!code) { out.push(r); continue; }
    if (!groups.has(code)) groups.set(code, []);
    groups.get(code).push(r);
  }
  const t = (v) => (Number.isFinite(v) ? v : Infinity);
  for (const list of groups.values()) {
    list.sort((a, b) => t(a.created) - t(b.created) || (a.objectId ?? 0) - (b.objectId ?? 0));
    out.push(...list.slice(1));
  }
  return out.filter((r) => hexOf(r.globalId)).map(({ objectId, globalId }) => ({ objectId, globalId }));
}

// A subject without its "[Atlas …]" tags (email_subject, section 96), spaces tidied; cut to CHAIN.LINE_MAX characters.
export function stripTag(subject, cfg = EMAIL.CODE) {
  const re = new RegExp(`\\[\\s*${cfg.TAG_WORD}\\s[^\\]]*\\]`, "gi");
  return String(subject ?? "").slice(0, EMAIL.CHAIN.LINE_MAX).replace(re, " ").replace(/\s+/g, " ").trim();
}

// The codes an email names (section 97), from its parsed subject and text, each once, in order of appearance: entry
// codes ("E-3F9A21C7", tagged or not), request numbers (EMAIL.FIND.REQUEST) and parcel IDs (EMAIL.FIND.PARCEL, ended
// with "-" as the parcel layer stores them). Replaces the flow's codes_found, which is kept for old rows only.
export function findCodes(subject, text, cfg = EMAIL) {
  const all = `${subject ?? ""}\n${text ?? ""}`;
  const uniq = (xs) => [...new Set(xs)];
  const re = (r) => new RegExp(r.source, r.flags.includes("g") ? r.flags : `${r.flags}g`);
  const p = cfg.CODE.PREFIX.replace(/-$/, "");
  const codes = uniq([...all.matchAll(new RegExp(`\\b${p}\\s*-\\s*[0-9a-f]{${cfg.CODE.HEX_LENGTH}}\\b`, "gi"))].map((m) => normalizeCode(m[0], cfg.CODE)).filter(Boolean));
  const requests = uniq([...all.matchAll(re(cfg.FIND.REQUEST))].map((m) => m[0].toUpperCase()));
  const parcels = uniq([...all.matchAll(re(cfg.FIND.PARCEL))].map((m) => (m[0].endsWith("-") ? m[0] : `${m[0]}-`)));
  return { codes, requests, parcels };
}

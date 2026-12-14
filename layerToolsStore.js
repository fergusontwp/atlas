// Saving the Labels and Filter blocks' settings in this browser (revisions item 4): the pure rules. No DOM, no SDK and
// no storage access here: labels.js and filter.js read and write localStorage (in try/catch) and pass the text in.
//
// The choice: LAYER_TOOLS.SAVE.KEYS.CHOICE holds { labels: bool, filters: bool }; each block has its own, default
// LAYER_TOOLS.SAVE.DEFAULT (Session only).
// What is stored, each under its own key and keyed by the stable layer key (section 50), never a title:
//   labels:  { version, picked, layers: { [key]: { show, settings, placement } } }
//   filters: { version, picked, layers: { [key]: { match, conditions, rawSql, types } } }
//     (types: the SDK type of each field a condition names, when it was saved: a field whose type changed is dropped)
// Never stored: the table's part and the activity part of a filter, counts, distinct-value caches.
import { FILTER, LABELS, LAYER_TOOLS } from "./config.js";
import { OPERATORS } from "./filterSql.js";
import { BEST_POSITION, LINE_SIDES, POINT_PLACEMENTS } from "./labelLayers.js";

const S = LAYER_TOOLS.SAVE;
const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
const isBool = (v) => typeof v === "boolean";
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const str = (v, max = 200) => (typeof v === "string" && v.length <= max ? v : null);
const parse = (raw) => {
  if (isObj(raw)) return raw;
  if (typeof raw !== "string") return null;
  try { return JSON.parse(raw); } catch { return null; }
};
// a stable layer key as section 50 makes them (a service URL plus a layer id, or the layer's id): text, not too long
const goodKey = (k) => typeof k === "string" && k.length > 0 && k.length <= 600;

// ---- the choice
export function parseChoice(raw, def = S.DEFAULT) {
  const o = parse(raw);
  return { labels: isBool(o?.labels) ? o.labels : !!def, filters: isBool(o?.filters) ? o.filters : !!def };
}
export const serializeChoice = (c) => JSON.stringify({ labels: !!c?.labels, filters: !!c?.filters });

// ---- one stored object: { version, picked, layers }; null for garbage or another version (then it is removed)
function readStored(raw, version, sanitizeEntry) {
  const o = parse(raw);
  if (!isObj(o) || o.version !== version || !isObj(o.layers)) return null;
  const layers = {};
  for (const [key, entry] of Object.entries(o.layers)) {
    if (!goodKey(key)) continue;
    const clean = sanitizeEntry(entry);
    if (clean) layers[key] = clean;
  }
  return { version, picked: goodKey(o.picked) ? o.picked : null, layers };
}
const writeStored = (version, picked, layers) => JSON.stringify({ version, picked: goodKey(picked) ? picked : null, layers });

// ---- filters
const OPS = new Set(Object.values(OPERATORS).flat().map((o) => o.id));
const MAX_CONDITIONS = 50, MAX_LIST = 500, MAX_SQL = 4000;
const scalar = (v) => (typeof v === "string" ? v.length <= 1000 : isNum(v) || isBool(v));
function cleanValue(v) {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.length <= MAX_LIST && v.every(scalar) ? v : null;
  return scalar(v) ? v : null;
}
// one filter entry, or null when nothing worth keeping is left
export function sanitizeFilterEntry(entry) {
  if (!isObj(entry)) return null;
  const rawSql = typeof entry.rawSql === "string" && entry.rawSql.length <= MAX_SQL ? entry.rawSql : null;
  const conditions = [];
  for (const c of Array.isArray(entry.conditions) ? entry.conditions.slice(0, MAX_CONDITIONS) : []) {
    if (!isObj(c)) continue;
    const field = str(c.field, 128), op = str(c.op, 40);
    if (field === null || op === null) continue;
    if (op && !OPS.has(op)) continue;
    const value = cleanValue(c.value), value2 = cleanValue(c.value2);
    if (value === null || value2 === null) continue;
    conditions.push({ field, op, value, value2 });
  }
  const used = conditions.filter((c) => c.field && c.op);
  if (!rawSql?.trim() && used.length === 0) return null;
  const types = {};
  if (isObj(entry.types)) for (const [f, t] of Object.entries(entry.types)) if (str(f, 128) && str(t, 40)) types[f] = t;
  return { match: entry.match === "OR" ? "OR" : entry.match === "AND" ? "AND" : FILTER.DEFAULT_MATCH, conditions: conditions.length ? conditions : [{ field: "", op: "", value: "", value2: "" }], rawSql, types };
}
// what to store for a layer's applied filter: its state and the types of the fields it names
export function filterEntry(state, fieldInfoByName = {}) {
  const types = {};
  for (const c of state?.conditions ?? []) if (c.field && fieldInfoByName[c.field]) types[c.field] = fieldInfoByName[c.field].type;
  return sanitizeFilterEntry({ match: state?.match, conditions: state?.conditions, rawSql: state?.rawSql ?? null, types });
}
export const parseFilters = (raw, version = S.VERSION) => readStored(raw, version, sanitizeFilterEntry);
export const serializeFilters = (picked, layers, version = S.VERSION) => writeStored(version, picked, layers);
// Whether a saved filter can still be applied to the layer as it is now: every field a condition names exists with the
// type it had (fieldInfoByName: filter.js's per-layer field info, { name: { type } }). Raw SQL names no field we can
// check: the count before applying (as Apply does) catches a broken one. { ok, reason: null | "field" | "type", field }
export function checkFilter(entry, fieldInfoByName = {}) {
  for (const c of entry?.conditions ?? []) {
    if (!c.field || !c.op || typeof entry.rawSql === "string") continue;
    const f = fieldInfoByName[c.field];
    if (!f) return { ok: false, reason: "field", field: c.field };
    if (entry.types?.[c.field] && entry.types[c.field] !== f.type) return { ok: false, reason: "type", field: c.field };
  }
  return { ok: true, reason: null, field: null };
}

// ---- labels
const D = LABELS.DEFAULTS;
const HEX = /^#[0-9a-f]{6}$/i;
const num = (v, lo, hi, fallback, int = false) => (isNum(v) && v >= lo && v <= hi && (!int || Number.isInteger(v)) ? v : fallback);
function cleanFormat(f) {
  if (!isObj(f)) return null;
  return {
    decimals: num(f.decimals, 0, 4, 0, true),
    thousands: isBool(f.thousands) ? f.thousands : true,
    prefix: str(f.prefix, 40) ?? "",
    suffix: str(f.suffix, 40) ?? "",
  };
}
function cleanPlacement(p) {
  if (!isObj(p)) return {};
  const out = {};
  if (p.position === "along" || p.position === BEST_POSITION || POINT_PLACEMENTS.includes(p.position)) out.position = p.position;
  if (p.side in LINE_SIDES) out.side = p.side;
  return out;
}
// one layer's label settings: every key LABELS.DEFAULTS has, and the sources and their formats, with bad values replaced
// by the defaults and unknown keys dropped. Which sources exist is the layer's business (labelSourcesOk).
export function sanitizeLabelSettings(raw) {
  const o = isObj(raw) ? raw : {};
  const halo = isObj(o.halo) ? o.halo : {};
  return {
    field: str(o.field, 300) ?? "", // a source key ("field:NAME", "geom:…"); one the layer lacks is replaced by labelSourcesOk
    field2: str(o.field2, 300) ?? "",
    fontFamily: LABELS.FONTS.includes(o.fontFamily) ? o.fontFamily : D.fontFamily,
    fontSize: num(o.fontSize, 8, 24, D.fontSize, true),
    bold: isBool(o.bold) ? o.bold : D.bold,
    italic: isBool(o.italic) ? o.italic : D.italic,
    color: typeof o.color === "string" && HEX.test(o.color) ? o.color : D.color,
    halo: {
      on: isBool(halo.on) ? halo.on : D.halo.on,
      color: typeof halo.color === "string" && HEX.test(halo.color) ? halo.color : D.halo.color,
      size: num(halo.size, 0, 4, D.halo.size),
    },
    xoffset: num(o.xoffset, -100, 100, D.xoffset),
    yoffset: num(o.yoffset, -100, 100, D.yoffset),
    minScale: num(o.minScale, 0, 1e9, D.minScale),
    deconflict: isBool(o.deconflict) ? o.deconflict : D.deconflict,
    fmt1: cleanFormat(o.fmt1),
    fmt2: cleanFormat(o.fmt2),
  };
}
export function sanitizeLabelEntry(entry) {
  if (!isObj(entry)) return null;
  return { show: entry.show === true, settings: sanitizeLabelSettings(entry.settings), placement: cleanPlacement(entry.placement) };
}
export const parseLabels = (raw, version = S.VERSION) => readStored(raw, version, sanitizeLabelEntry);
export const serializeLabels = (picked, layers, version = S.VERSION) => writeStored(version, picked, layers);
// The saved sources against the layer's own now (sourceKeys: the keys labels.js offers for it). A first line whose
// source is gone takes the layer's default (fallback; its format too); a gone second line is dropped. Gives the settings
// to use and the sources that went missing (for one console line).
export function labelSourcesOk(settings, sourceKeys, fallback) {
  const has = (k) => sourceKeys.includes(k);
  const out = { ...settings };
  const missing = [];
  if (!has(out.field)) { missing.push(out.field); out.field = fallback.field; out.fmt1 = fallback.fmt1 ?? null; }
  if (out.field2 && !has(out.field2)) { missing.push(out.field2); out.field2 = ""; out.fmt2 = null; }
  return { settings: out, missing };
}

// ---- both: the entries of layers still offered; the others to drop from storage
export function keepOffered(layers, offeredKeys) {
  const kept = {}, dropped = [];
  for (const [key, entry] of Object.entries(layers ?? {})) (offeredKeys.includes(key) ? (kept[key] = entry) : dropped.push(key));
  return { kept, dropped };
}

// ---- one block's storage (labels.js, filter.js): the choice and the block's own key, with the session-only rule.
// Every read and write is in try/catch: storage failing (full, blocked, private mode) never breaks a block; onError gets
// the error once per failing call. `storage` is localStorage in the app, a stand-in in the tests.
//   name: "labels" | "filters"
export function createSaveSlot(name, { storage, keys = S.KEYS, onError = () => {} } = {}) {
  const key = name === "labels" ? keys.LABELS : keys.FILTERS;
  const safe = (fn, fallback = null) => { try { return fn(); } catch (err) { onError(err); return fallback; } };
  const choice = () => parseChoice(safe(() => storage?.getItem(keys.CHOICE)));
  const slot = {
    key,
    get on() { return choice()[name]; },
    // Save on: the choice kept and the block's state written at once. Session only: the block's stored entries removed
    // at once (what is on the map now stays).
    setOn(on, text = null) {
      const c = choice();
      c[name] = !!on;
      safe(() => storage.setItem(keys.CHOICE, serializeChoice(c)));
      if (on) slot.write(text);
      else safe(() => storage.removeItem(key));
    },
    // only while saving is on
    write(text) {
      if (!slot.on || typeof text !== "string") return false;
      return safe(() => { storage.setItem(key, text); return true; }, false);
    },
    read: () => (slot.on ? safe(() => storage?.getItem(key)) : null),
    remove: () => safe(() => storage.removeItem(key)),
  };
  return slot;
}

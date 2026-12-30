// Plans linked to the features they are about (section 64): the pure parts, tested. No DOM and no SDK imports.
//
// A plan's records carry source_layer (a key of PLANS.LINKS.SOURCES: parcels, developments, roads) and source_id (the
// linked features' IDs, ";ID;ID;": a leading and trailing separator, no spaces, so one ID matches exactly with
// LIKE '%;ID;%'). Parcels: TAXIDNUM exactly as stored; developments: NAME exactly as stored (section 66). Roads: the
// GlobalID normalized (no braces, upper case: contactLogic.gidKey), so "{abc…}" and "ABC…" are one ID. Which rule a
// source follows is its `gid` flag, never its key. Every piece of a plan carries the same values.
import { PLANS } from "./config.js";
import { quote } from "./filterSql.js";
import { gidKey } from "./contactLogic.js";
import { streetName } from "./roadSearchLogic.js";

const L = PLANS.LINKS;
const present = (v) => v !== null && v !== undefined && String(v).trim() !== "";

// One ID as stored for a source: a GlobalID normalized, anything else as it is (a parcel ID exactly as stored).
export const normalizeId = (id, source) => (source?.gid ? gidKey(id) : present(id) ? String(id) : "");

// The IDs as source_id: ";A;B;" (duplicates dropped, order kept). Returns { value, ids, error }: value null for none; an
// ID that contains the separator, or more than `max` IDs, is refused with a message (value null).
export function encodeIds(ids, { sep = L.SEP, max = L.MAX_IDS, text = L.TEXT } = {}) {
  const out = [];
  for (const raw of ids ?? []) {
    if (!present(raw)) continue;
    const id = String(raw);
    if (id.includes(sep)) return { value: null, ids: [], error: text.BAD_ID(id, sep) };
    if (!out.includes(id)) out.push(id);
  }
  if (out.length > max) return { value: null, ids: [], error: text.TOO_MANY(max) };
  return { value: out.length ? `${sep}${out.join(sep)}${sep}` : null, ids: out, error: "" };
}

// source_id as a list of IDs ([] for none).
export const decodeIds = (value, sep = L.SEP) => (present(value) ? String(value).split(sep).filter((s) => s !== "") : []);

// Whether source_id holds this ID exactly (a prefix of another ID is no match).
export const hasId = (value, id, sep = L.SEP) => present(id) && decodeIds(value, sep).includes(String(id));

// The query for the records linked to one feature: source_layer = 'parcels' AND source_id LIKE '%;ID;%' (quotes doubled).
// A % or _ inside an ID is a wildcard to LIKE, so callers check the answer again with hasId.
export function linkWhere({ sourceKey, id, F = PLANS.FIELDS, sep = L.SEP }) {
  return `${F.SOURCE_LAYER} = ${quote(sourceKey)} AND ${F.SOURCE_ID} LIKE ${quote(`%${sep}${id}${sep}%`)}`;
}

// The link source of a layer, or null. layer: { isParcel (the panel's parcel check), title, parentTitle (its group's
// title, or ""), roadTitle (the layer Road search found, or "") }. Parcels by the parcel check; developments by title
// inside their group; roads by title, or while that is null the layer Road search found.
export function linkSourceOf(layer, sources = L.SOURCES) {
  if (!layer) return null;
  for (const [key, s] of Object.entries(sources)) {
    if (s.parcelLayer) { if (layer.isParcel) return key; continue; }
    if (layer.isParcel) continue;
    const title = s.title ?? (s.road ? layer.roadTitle || null : null);
    if (!title || layer.title !== title) continue;
    if (s.group && (layer.parentTitle ?? "") !== s.group) continue;
    return key;
  }
  return null;
}

// The links a selection gives. layers: the selection by layer, in the store's order:
// [{ layerKey, title, sourceKey (null: not a link layer), oids }].
//   subjectKey: the subject's layer key (the workspace: the subject's layer decides, and only its features join);
//   otherwise ("Use current selection", "Link to selection") the active item's layer when it is a link layer, else the
//   link layer with the most selected features (a tie: the first in the store's order).
// Returns { sourceKey, layerKey, oids, ignored: [{ title, count }] } or { reason } (nothing on a link layer).
export function linksFromSelection(layers, { subjectKey = null, activeKey = null, text = L.TEXT } = {}) {
  const list = (layers ?? []).filter((l) => l.oids?.length);
  let pick = null;
  if (subjectKey !== null) {
    pick = list.find((l) => l.layerKey === subjectKey && l.sourceKey) ?? null;
  } else {
    const active = list.find((l) => l.layerKey === activeKey && l.sourceKey);
    pick = active ?? list.filter((l) => l.sourceKey).reduce((best, l) => (!best || l.oids.length > best.oids.length ? l : best), null);
  }
  if (!pick) return { reason: text.NOTHING_TO_LINK };
  const ignored = list.filter((l) => l !== pick).map((l) => ({ title: l.title, count: l.oids.length }));
  return { sourceKey: pick.sourceKey, layerKey: pick.layerKey, oids: [...pick.oids], ignored };
}

// One feature's ID and label for a source, from its attributes (field names matched without regard to case).
// Returns { id, label } (id "" when the feature has no usable ID). nameField: a development's display field.
export function featureLink(attributes, source, { nameField = null } = {}) {
  const get = (name) => {
    if (!attributes || !name) return undefined;
    if (name in attributes) return attributes[name];
    const k = Object.keys(attributes).find((x) => x.toLowerCase() === String(name).toLowerCase());
    return k === undefined ? undefined : attributes[k];
  };
  const id = normalizeId(get(source.idField), source);
  let label = "";
  if (source.road) label = streetName((source.nameFields ?? []).map(get));
  else if (source.parcelLayer) label = present(get(source.idField)) ? String(get(source.idField)) : "";
  else { const field = source.labelField ?? nameField; label = present(get(field)) ? String(get(field)).trim() : ""; }
  return { id, label };
}

// A GlobalID as stored or normalized: 32 hex digits, with or without the dashes and braces.
const GUID = /^\{?[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}\}?$/i;
export const looksLikeGlobalId = (id) => present(id) && GUID.test(String(id).trim());

// The plans to relink (section 66): plans on a source that no longer links by GlobalID (gid false, e.g. developments
// by NAME) whose stored IDs are GlobalIDs, so the link no longer matches. plans: [{ sourceKey, ids, name }]. Returns
// Map(sourceKey -> [name]) (names once each, in order).
export function plansToRelink(plans, sources = L.SOURCES) {
  const out = new Map();
  for (const p of plans ?? []) {
    const src = sources[p?.sourceKey];
    if (!src || src.gid || !(p.ids ?? []).some(looksLikeGlobalId)) continue;
    if (!out.has(p.sourceKey)) out.set(p.sourceKey, []);
    const name = String(p.name ?? "").trim() || "(no name)";
    if (!out.get(p.sourceKey).includes(name)) out.get(p.sourceKey).push(name);
  }
  return out;
}

// source_label: "12-345-,678-,0000- and 2 more"; roads "Main St (4 segments)", two streets "Main St and College Ave
// (5 segments)"; one feature its own label. Cut at SOURCE_LABEL_MAX. labels: one per linked feature ("" when unknown).
export function sourceLabel(labels, source, { max = L.SOURCE_LABEL_MAX, text = L.TEXT } = {}) {
  const all = (labels ?? []).map((l) => String(l ?? "").trim());
  if (!all.length) return null;
  let out;
  if (source?.road) {
    const streets = [...new Set(all.filter(Boolean))];
    const names = streets.length > 2 ? `${streets[0]} ${text.MORE(streets.length - 1)}` : streets.join(" and ");
    out = all.length === 1 && names ? names : `${names || text.COUNT(all.length, source)}${names ? ` (${text.SEGMENTS(all.length)})` : ""}`;
  } else {
    const named = all.filter(Boolean);
    if (!named.length) out = text.COUNT(all.length, source);
    else out = all.length === 1 ? named[0] : `${named[0]} ${text.MORE(all.length - 1)}`;
  }
  return out.length > max ? `${out.slice(0, max - 1)}…` : out;
}

// What a link names in a confirm: "4 road segments on Main St" (or "on Main St and College Ave"), "parcel 12-345-…",
// "3 parcels (12-345-…, 12-346-… and 1 more)". items: [{ id, label }].
export function linkWhat(items, source, { text = L.TEXT, shown = 2 } = {}) {
  const n = items?.length ?? 0;
  if (!n || !source) return "";
  const labels = items.map((x) => String(x.label || x.id));
  if (source.road) {
    const streets = [...new Set(labels)];
    const on = streets.length > 2 ? `${streets.slice(0, 2).join(", ")} ${text.MORE(streets.length - 2)}` : streets.join(" and ");
    return `${text.COUNT(n, source)} on ${on}`;
  }
  if (n === 1) return `${source.noun} ${labels[0]}`;
  const head = labels.slice(0, shown).join(", ");
  return `${text.COUNT(n, source)} (${n > shown ? `${head} ${text.MORE(n - shown)}` : head})`;
}

// A plan's links from one of its records' attributes: { sourceKey, ids, label } (sourceKey null and ids [] when it has
// none, or the key isn't a link source).
export function planLinks(attributes, F = PLANS.FIELDS, { sources = L.SOURCES, sep = L.SEP } = {}) {
  const key = attributes?.[F.SOURCE_LAYER];
  const ids = decodeIds(attributes?.[F.SOURCE_ID], sep);
  if (!present(key) || !sources[key] || !ids.length) return { sourceKey: null, ids: [], label: null };
  return { sourceKey: key, ids, label: present(attributes?.[F.SOURCE_LABEL]) ? String(attributes[F.SOURCE_LABEL]) : null };
}

// The attributes that write a plan's links (the same on every piece); clearing writes nulls.
export function linkAttributes(links, F = PLANS.FIELDS) {
  if (!links?.sourceKey || !links.value) return { [F.SOURCE_LAYER]: null, [F.SOURCE_ID]: null, [F.SOURCE_LABEL]: null };
  return { [F.SOURCE_LAYER]: links.sourceKey, [F.SOURCE_ID]: links.value, [F.SOURCE_LABEL]: links.label ?? null };
}

// How the Plans button searches for a selected feature (sections 64, 65), from its link source key (null: any other
// layer): parcels, developments and road segments by link (a segment lists only the plans linked to it: no axis), anything
// else by footprint as before. Returns { mode: "link" | "footprint", groups: { linked? } } with the group title.
export function planSearchMode(sourceKey, { text = L.TEXT, enabled = true } = {}) {
  if (!enabled || !sourceKey) return { mode: "footprint", groups: {} };
  if (sourceKey === "parcels") return { mode: "link", groups: { linked: text.GROUP_PARCEL } };
  if (sourceKey === "developments") return { mode: "link", groups: { linked: text.GROUP_DEVELOPMENT } };
  if (sourceKey === "roads") return { mode: "link", groups: { linked: text.GROUP_SEGMENT } };
  return { mode: "footprint", groups: {} };
}

// What the map draws for one link source (section 65): every linked feature found, once, whole (never clipped), with the
// keys of every plan linked to it; and the IDs not found. plans: [{ key, sourceKey, ids }]; found: [{ id, geometry }] (the
// source layer's answer, IDs normalized). Returns { items: [{ id, keys, geometry }], missing: [ids] }, items in the order
// the IDs were first linked.
export function linkedFeatures(plans, sourceKey, found) {
  const byId = new Map();
  for (const p of plans ?? []) {
    if (p.sourceKey !== sourceKey) continue;
    for (const id of p.ids ?? []) { if (!byId.has(id)) byId.set(id, []); if (!byId.get(id).includes(p.key)) byId.get(id).push(p.key); }
  }
  const geometry = new Map();
  for (const f of found ?? []) if (f?.geometry && !geometry.has(f.id)) geometry.set(f.id, f.geometry);
  const items = [], missing = [];
  for (const [id, keys] of byId) (geometry.has(id) ? items.push({ id, keys, geometry: geometry.get(id) }) : missing.push(id));
  return { items, missing };
}

// Whether a Plans layer can hold links: it has source_layer and source_id (field names matched without regard to case).
export function linksAvailable(fieldNames, F = PLANS.FIELDS) {
  const has = new Set((fieldNames ?? []).map((n) => String(n).toLowerCase()));
  return !!(F.SOURCE_LAYER && F.SOURCE_ID && has.has(F.SOURCE_LAYER.toLowerCase()) && has.has(F.SOURCE_ID.toLowerCase()));
}

// The Plans block's tabs (section 64): the pure parts, tested. No DOM and no SDK imports.
//
// Tabs: "feature" (This feature: the selected feature's plans, only while something is selected), "recent", "featured",
// "onMap". A plan is one group of records (or one record): planGroup.groupRecords.
import { PLANS } from "./config.js";
import { groupRecords } from "./planGroup.js";
import { planLinks } from "./planLinks.js";

export const TABS = ["feature", "recent", "featured", "onMap"];

// The tabs shown: This feature first while a feature is selected.
export const tabsFor = ({ selection = false } = {}) => (selection ? TABS : TABS.slice(1));

// Which tab opens. via: "button" (the panel's Plans button: This feature), "heading" (the block's own heading: the last
// tab used), or anything else (the first time: Recent). A remembered This feature with nothing selected opens Recent.
export function openTab({ via = "heading", selection = false, lastTab = null } = {}) {
  if (via === "button") return selection ? "feature" : "recent";
  const ok = tabsFor({ selection });
  return ok.includes(lastTab) ? lastTab : "recent";
}

// A plan counts as featured when any of its records has SPOTLIGHT = 1 (Jackson may flag only piece 1, or another).
export const isFeatured = (records, F = PLANS.FIELDS) => !!F.SPOTLIGHT && (records ?? []).some((r) => Number(r.attributes?.[F.SPOTLIGHT]) === 1);

const superseded = (r, F) => r.attributes?.[F.STATUS] === "superseded";

// The plans in records, newest first by the date each was added: the creator date of its earliest record (a chain plan
// counts once, by its first save; an edit later doesn't move it). Superseded plans are left out. createdField: editor
// tracking's creation date field (null: the plan date, then the object id, as the order).
// Returns [{ key, groupId, pieces, first, added }].
export function recentPlans(records, { F = PLANS.FIELDS, createdField = null } = {}) {
  const groups = groupRecords((records ?? []).filter((r) => !superseded(r, F)), F);
  const added = (g) => {
    const dates = g.pieces.map((r) => Number(createdField ? r.attributes?.[createdField] : NaN)).filter(Number.isFinite);
    return dates.length ? Math.min(...dates) : null;
  };
  const planDate = (g) => (Number.isFinite(g.first.attributes?.[F.DATE]) ? g.first.attributes[F.DATE] : -Infinity);
  return groups.map((g) => ({ ...g, added: added(g) }))
    .sort((a, b) => (b.added ?? -Infinity) - (a.added ?? -Infinity) || planDate(b) - planDate(a) || Math.min(...b.pieces.map((r) => r.objectId)) - Math.min(...a.pieces.map((r) => r.objectId)));
}

// The featured plans among records (whole groups), newest first as recentPlans orders them.
export const featuredPlans = (records, opts = {}) => recentPlans(records, opts).filter((g) => isFeatured(g.pieces, opts.F ?? PLANS.FIELDS));

// A row's model, the same for Recent, Featured and This feature. plan: { attributes, pieces, pieceCount }.
// opts: { tab, rights: { canEdit, canDelete, canLink }, linksOn, onMap (shown on the map), date(ms) -> text, F }.
// Returns { name, date, pieces, link: { label } | { chip: true } | null, star, onMap, actions: [...] } with actions in
// order: "show" | "hide", "zoom", "copyPath", and in the menu "link", "unlink", "edit", "delete".
export function rowModel(plan, { tab = "recent", rights = {}, linksOn = false, onMap = false, date = (ms) => String(ms), F = PLANS.FIELDS, text = PLANS.LINKS.TEXT } = {}) {
  const a = plan?.attributes ?? {};
  const pieces = plan?.pieceCount ?? plan?.pieces?.length ?? 1;
  const l = planLinks(a, F);
  const link = !linksOn ? null : l.sourceKey ? { label: l.label ?? text.COUNT(l.ids.length, PLANS.LINKS.SOURCES[l.sourceKey]) } : { chip: true };
  const actions = [onMap ? "hide" : "show", "zoom"];
  if (F.SERVER_LOCATION && String(a[F.SERVER_LOCATION] ?? "").trim()) actions.push("copyPath");
  // link and unlink: administrators only (rights.canLink, section 69), besides the right to edit the Plans layer
  if (linksOn && rights.canEdit && rights.canLink) { actions.push("link"); if (l.sourceKey) actions.push("unlink"); }
  if (tab === "feature") { if (rights.canEdit) actions.push("edit"); if (rights.canDelete) actions.push("delete"); }
  return {
    name: a[F.NAME] ?? "",
    date: Number.isFinite(a[F.DATE]) ? date(a[F.DATE]) : "",
    pieces: pieces > 1 ? pieces : null,
    link,
    star: isFeatured(plan?.pieces?.length ? plan.pieces : [plan], F),
    onMap: !!onMap,
    actions,
  };
}

// One page more: the plans shown after "Show older" (PAGE_SIZE at a time) and whether there are more.
export const pageOf = (list, shown, size = PLANS.BLOCK.PAGE_SIZE) => ({ items: list.slice(0, shown), more: list.length > shown, next: shown + size });

// ---- The All tab's filters (section 69): a plan type and a search, kept for the session, applied in the browser to the
// plans already read (no query per keystroke).

// The Type dropdown's values: the plan type field's coded-value domain (its order; the description shown, the code
// matched) when it has one, else the distinct values on the layer (sorted). [{ code, label }]; blanks left out.
export function typeOptions({ domain = null, distinct = [] } = {}) {
  const coded = domain?.type === "coded-value" || domain?.type === "codedValue" ? domain.codedValues ?? [] : null;
  const blank = (v) => v === null || v === undefined || String(v).trim() === "";
  if (coded?.length) return coded.filter((c) => !blank(c.code)).map((c) => ({ code: c.code, label: blank(c.name) ? String(c.code) : String(c.name) }));
  return [...new Set((distinct ?? []).filter((v) => !blank(v)))].sort((a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: "base" }))
    .map((v) => ({ code: v, label: String(v) }));
}

// The search as it applies: trimmed, lower case; "" below `minChars` (no search yet).
export const searchTerm = (text, minChars = PLANS.BLOCK.ALL.SEARCH_MIN_CHARS) => { const t = String(text ?? "").trim().toLowerCase(); return t.length >= minChars ? t : ""; };

// The plans that pass: the type (a plan with no type passes only "All types": type null or "") and the search ("contains",
// case ignored, on the plan's name or its source_label: a parcel ID, a road name or a development name). plans:
// [{ attributes, pieces? }] (a chain plan matches on any piece's label).
export function filterPlans(plans, { type = null, search = "" } = {}, { F = PLANS.FIELDS, minChars = PLANS.BLOCK.ALL.SEARCH_MIN_CHARS } = {}) {
  const term = searchTerm(search, minChars);
  const typed = type !== null && type !== undefined && type !== "";
  return (plans ?? []).filter((p) => {
    const a = p.attributes ?? {};
    if (typed && String(a[F.TYPE] ?? "") !== String(type)) return false;
    if (!term) return true;
    const texts = [a[F.NAME], a[F.SOURCE_LABEL], ...(p.pieces ?? []).map((r) => r.attributes?.[F.SOURCE_LABEL])];
    return texts.some((t) => t !== null && t !== undefined && String(t).toLowerCase().includes(term));
  });
}

// Whether any filter applies, and the count line: "22 plans" or "8 of 22 plans".
export const filtersOn = ({ type = null, search = "" } = {}, minChars = PLANS.BLOCK.ALL.SEARCH_MIN_CHARS) => (type !== null && type !== undefined && type !== "") || !!searchTerm(search, minChars);
export const countLine = (shown, total, on, T = PLANS.BLOCK.TEXT) => (on ? T.COUNT_OF(shown, total) : T.COUNT(total));

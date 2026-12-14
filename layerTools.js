// Labels and Filter for every layer with a table (section 88): which layers the two blocks offer, and the model of the
// layer picker at the top of each block. Pure: no DOM and no SDK imports (layers are plain objects in the tests).
//
// A layer is eligible when (layerToolsEligible):
//   - the table's own check is true (ctx.tableEligible: a pop-up template, queries, the original popupEnabled, so the
//     "Selecting only" restriction never removes a layer; and queryObjectIds; attributeTable.js, section 50),
//   - it is a FeatureLayer (layer.type "feature"; the web map has only feature layers),
//   - it is not the Notes, Plans or Citizen Requests layer, matched by item ID (ctx.excluded.itemIds), by the stable
//     layer key of its service (ctx.excluded.keys: service URL plus layer id) or by the app's own map layer ids
//     (ctx.excluded.ids: the badges' and plans' layers on the map, and their groups); never by title,
//   - its title is not in LAYER_LIST.HIDE (ctx.hideTitles), and neither it nor a parent is list-hidden (listMode "hide",
//     or a parent's "hide-children").
// A switched-off layer is eligible (as for tables). A layer removed from the map is simply no longer in the list.

const ancestors = (layer) => {
  const out = [];
  // only group layers: a top-level layer's parent is the map itself, which is not a group
  for (let p = layer?.parent; p && p.type === "group" && p !== layer; p = p.parent) out.push(p);
  return out;
};

// The attribute table's own check (section 50): a pop-up template, queries and the original popupEnabled (the selectable
// layers' eligible, so "Selecting only" never removes a layer), and queryObjectIds. `selectable` is panel.selectable.
// attributeTable.js and the layer pickers share it.
export const canOpenTable = (layer, selectable) => !!layer && !!selectable?.eligible(layer) && typeof layer.queryObjectIds === "function";

export function layerToolsEligible(layer, ctx = {}) {
  if (!layer || layer.type !== "feature") return false;
  if (!(ctx.tableEligible?.(layer) ?? false)) return false;
  const ex = ctx.excluded ?? {};
  const chain = [layer, ...ancestors(layer)];
  if (layer.portalItem?.id && (ex.itemIds ?? []).includes(layer.portalItem.id)) return false;
  const key = ctx.keyOf ? ctx.keyOf(layer) : null;
  if (key && (ex.keys ?? []).includes(key)) return false;
  if (chain.some((l) => l.id !== undefined && (ex.ids ?? []).includes(l.id))) return false;
  if ((ctx.hideTitles ?? []).includes(layer.title)) return false;
  if (layer.listMode === "hide") return false;
  if (chain.slice(1).some((p) => p.listMode === "hide" || p.listMode === "hide-children")) return false;
  return true;
}

// The group layers a layer sits in, top down (the outermost first).
export const groupsOf = (layer) => ancestors(layer).reverse();

// The picker's items: the eligible layers in Layers-list order (top to bottom: `origins` is popupSelection.popupOrigins
// of the map's layers), each { key, layer, label, groups, hidden, marked }.
//   opts.eligible(layer)  the rule above, bound to its context
//   opts.keyOf(layer)     the stable layer key (selection.keyOf)
//   opts.parcel, opts.parcelLabel  the parcel layer shows as PARCEL_LAYER_LABEL
//   opts.visible(layer)   whether it draws (it and every parent group on); `hidden` otherwise (revisions item 2)
//   opts.marked(layer)    a filter (Filter picker) or labels (Labels picker) is on for it
export function pickerItems(origins, opts) {
  const items = [];
  const seen = new Set();
  for (const layer of origins ?? []) {
    if (!opts.eligible(layer)) continue;
    const key = opts.keyOf(layer);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const label = layer === opts.parcel && opts.parcelLabel ? opts.parcelLabel : layer.title || key;
    items.push({ key, layer, label, groups: groupsOf(layer), hidden: opts.visible ? !opts.visible(layer) : false, marked: !!opts.marked?.(layer) });
  }
  return items;
}

// The picker's rows (revisions item 1): the items under group headings, in the same order. A group holding at least one
// listed item gets one heading row just before its first item; a nested group's heading and items sit one depth deeper.
// A group with no listed layer (none eligible, or its only one excluded) gets none. Top-level layers have depth 0.
//   { kind: "group", key: "group:<id>", layer, label, depth, hidden }   a heading: never picked, no actions
//   { kind: "layer", ...item, depth }
// opts.visible(group): whether the group draws (it and its parents on); a hidden group's heading is muted.
export function pickerRows(items, { visible = () => true } = {}) {
  const rows = [];
  let open = []; // the group chain of the previous row
  for (const item of items ?? []) {
    const groups = item.groups ?? [];
    let same = 0;
    while (same < open.length && same < groups.length && open[same] === groups[same]) same++;
    for (let d = same; d < groups.length; d++) {
      const g = groups[d];
      rows.push({ kind: "group", key: `group:${g.id ?? g.uid ?? g.title}`, layer: g, label: g.title || "", depth: d, hidden: !visible(g) });
    }
    open = groups;
    rows.push({ ...item, kind: "layer", depth: groups.length });
  }
  return rows;
}

// The default pick: the parcel layer when it is listed, else the first item, else none.
export function defaultPick(items, parcelKey = null) {
  if (parcelKey && items.some((i) => i.key === parcelKey)) return parcelKey;
  return items[0]?.key ?? null;
}

// After the list changed: the pick stays when it is still listed; otherwise it moves to the default and `moved` says the
// picked layer left (for the one-line notice). Nothing picked yet: the default, not a move.
export function nextPick(items, picked, parcelKey = null) {
  if (picked && items.some((i) => i.key === picked)) return { key: picked, moved: false };
  return { key: defaultPick(items, parcelKey), moved: !!picked };
}

// A layer's title or the layer itself (the console's layerOrTitle): the matching item, or null.
export function findItem(items, layerOrTitle) {
  if (layerOrTitle === undefined || layerOrTitle === null) return null;
  if (typeof layerOrTitle === "string") return items.find((i) => i.key === layerOrTitle || i.label === layerOrTitle || i.layer.title === layerOrTitle) ?? null;
  return items.find((i) => i.layer === layerOrTitle) ?? null;
}

// The Filter block's count line (section 88): FILTER.TEXT.COUNT with the numbers and the layer's name ({name}: the
// parcel layer's COUNT_LABEL, "parcels"; another layer's title), "Counting…" while counting. A number not known yet is a
// dash. A layer hidden in Layers is said once, under the picker ("Hidden in Layers"), not in the count.
export function countText({ visible = null, total = null, counting = false } = {}, name, T) {
  if (counting) return T.COUNTING;
  const n = (v) => (v === null || v === undefined ? "—" : Number(v).toLocaleString());
  return T.COUNT.replace("{visible}", n(visible)).replace("{total}", n(total)).replace("{name}", name ?? "");
}

// The Filter block's other filtered layers (section 88, 2d): every layer with a filter part on the map but the picked one,
// in picker order. entries: [{ key, label, filtered, visible, total }]. Gives { count, names, rows: [{ key, label,
// text }] }: the heading's "+N" and its tooltip's names, and the "Also filtered:" list ("Roads 120 / 900"; a dash for a
// number not counted yet).
export function othersModel(entries, picked) {
  const n = (v) => (v === null || v === undefined ? "—" : Number(v).toLocaleString());
  const rows = (entries ?? []).filter((e) => e.filtered && e.key !== picked).map((e) => ({ key: e.key, label: e.label, text: `${e.label} ${n(e.visible)} / ${n(e.total)}` }));
  return { count: rows.length, names: rows.map((r) => r.label), rows };
}

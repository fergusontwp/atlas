import { CONFIG, LAYER_LIST, LAYER_TOOLS, NOTES, PLANS } from "./config.js";
import { h } from "./dom.js";
import { findItem, layerToolsEligible, nextPick, pickerItems, pickerRows } from "./layerTools.js";
import { layerVisibility, popupOrigins, visibleInMap } from "./popupSelection.js";

// The layers the Labels and Filter blocks offer (section 88), kept current, and the picker at the top of each block.
//
// createLayerSet: the eligible layers (layerTools.layerToolsEligible) in Layers-list order. It follows map.allLayers
// changes and, reactively, every input of the rule (titles, pop-up flags and templates, list modes, visibility through
// every parent), as the Layers list's own syncItems does (section 5). The Notes, Plans and Citizen Requests layers are
// known by item ID from config at once; their service keys and the requests layer join later (setExcluded), as the
// modules that find them are set up.
//   opts: { map, parcel, keyOf (selection.keyOf), tableEligible (the attribute table's check), watch (reactiveUtils.watch),
//           show(layer) (turn a layer on in Layers as the user's own choice: layers.switchLayer; else layer.visible) }
export function createLayerSet({ map, parcel, keyOf, tableEligible, watch, show = (l) => { l.visible = true; } }) {
  // the Notes and Plans items (config), and the app's own layers on the map for them (the badges and the plans' links,
  // with their groups); a placeholder item ID (not 32 characters) is left out
  const itemId = (id) => (typeof id === "string" && /^[0-9a-f]{32}$/i.test(id) ? id : null);
  const excluded = {
    itemIds: [itemId(NOTES.ITEM_ID), itemId(PLANS.ITEM_ID)].filter(Boolean),
    keys: [],
    ids: [NOTES.MAP?.LAYER_ID, NOTES.MAP?.GROUP_ID, PLANS.MAP?.LAYER_ID].filter(Boolean),
  };
  const ctx = { tableEligible, keyOf, hideTitles: LAYER_LIST.HIDE, excluded };
  const eligible = (layer) => layerToolsEligible(layer, ctx);
  const listeners = new Set();
  let items = [];
  let signature = "";
  function refresh() {
    const next = pickerItems(popupOrigins(map.layers), { eligible, keyOf, parcel, parcelLabel: CONFIG.PARCEL_LAYER_LABEL, visible: visibleInMap });
    const sig = next.map((i) => `${i.key}|${i.label}|${i.groups.map((g) => `${g.uid}:${g.title}`).join("/")}|${i.hidden}`).join("\n");
    items = next;
    if (sig === signature) return;
    signature = sig;
    for (const fn of listeners) fn(items);
  }
  map.allLayers.on("change", refresh);
  watch?.(() => popupOrigins(map.layers).flatMap((l) => [l, l.title, l.listMode, l.popupEnabled, l.popupTemplate, ...layerVisibility(l)]), refresh);
  refresh();
  return {
    get items() { return items; },
    eligible,
    keyOf,
    item: (key) => items.find((i) => i.key === key) ?? null,
    find: (layerOrTitle) => findItem(items, layerOrTitle),
    // more layers to leave out, once known: { keys: [stable keys] } (the Notes and Plans layers' services, the requests layer)
    setExcluded({ keys = [], itemIds = [] } = {}) {
      for (const k of keys) if (k && !excluded.keys.includes(k)) excluded.keys.push(k);
      for (const k of itemIds) if (k && !excluded.itemIds.includes(k)) excluded.itemIds.push(k);
      refresh();
    },
    refresh,
    // the picker's Show: the layer and every group above it that is off, on (revisions item 2)
    showInLayers(layer) {
      for (let l = layer; l && l !== map; l = l.parent) if (l.visible === false) show(l);
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    parcelKey: parcel ? keyOf(parcel) : null,
  };
}

// The picker: a calcite-combobox (single-persist: one layer is always picked; it can be typed into to find a layer in a
// long list, and its items carry the filter or label mark in content-end, which calcite-select's plain-text options
// can't). Each block has its own.
// Groups (revisions item 1): each group heading is a calcite-combobox-item-group, nested as the groups are. Calcite
// gives a group's title the heading look, never lets it be picked, indents each item by its depth among the groups, and
// while filtering by typing keeps the heading(s) of a matching item (and hides a group with none). A heading has no
// on/off control and no actions. LAYER_TOOLS.PICKER.INDENT_PX adds to Calcite's own step per depth.
//   opts: { set, label, icon ("filter" | "label": the mark), marked(layer), onPick(key, { moved, previous }) }
// Returns { el, picked, item, pick(key, { focus }), render(), note(text) }.
export function createLayerPicker({ set, label, icon, marked = () => false, onPick = () => {} }) {
  const T = LAYER_TOOLS.TEXT;
  const { parcelKey } = set;
  let picked = nextPick(set.items, null, parcelKey).key;
  const combo = h("calcite-combobox", {
    class: "layer-picker-combo", selectionMode: "single-persist", scale: "s", label, placeholder: T.PICKER_PLACEHOLDER,
    oncalciteComboboxChange: (e) => {
      const key = e.target.value || null;
      if (key && key !== picked) change(key, { moved: false });
    },
  });
  const noteEl = h("div", { class: "layer-picker-note", role: "status", hidden: true });
  // the picked layer is off in Layers (itself or a group above it): one line, with Show (revisions item 2)
  const showLink = h("calcite-link", { onclick: () => { const it = set.item(picked); if (it) set.showInLayers(it.layer); } }, T.SHOW);
  const hiddenEl = h("div", { class: "layer-picker-hidden-line", role: "status", hidden: true },
    h("calcite-icon", { icon: T.HIDDEN_ICON, scale: "s", class: "layer-picker-hidden-icon" }), h("span", {}, T.HIDDEN), showLink);
  const el = h("div", { class: "layer-picker" }, h("calcite-label", { class: "layer-picker-label" }, label, combo), hiddenEl, noteEl);
  let drawn = "";
  // a row inside a group steps in by INDENT_PX from its group (so the steps add up with depth), radio and all
  const step = (el, depth) => {
    const px = Number(LAYER_TOOLS.PICKER?.INDENT_PX) || 0;
    if (depth > 0 && px > 0) el.style.marginInlineStart = `${px}px`;
    return el;
  };
  function render() {
    const cur = set.item(picked);
    hiddenEl.hidden = !cur?.hidden;
    if (cur) showLink.title = T.SHOW_TIP(cur.label);
    const rows = pickerRows(set.items.map((i) => ({ ...i, marked: !!marked(i.layer) })), { visible: visibleInMap });
    const sig = JSON.stringify([picked, rows.map((r) => [r.kind, r.key, r.label, r.depth, r.hidden, r.marked])]);
    if (sig === drawn) return;
    drawn = sig;
    // parents[d]: where a row of depth d goes (the combobox, or the group heading one level up)
    const parents = [combo];
    const top = [];
    const put = (depth, el) => (depth === 0 ? top.push(el) : parents[depth].append(el));
    for (const r of rows) {
      if (r.kind === "group") {
        // a hidden group's heading is muted (it takes no icon: its label is text only); its tooltip says why
        const g = step(h("calcite-combobox-item-group", { label: r.label, class: `layer-picker-group${r.hidden ? " layer-picker-hidden" : ""}` }), r.depth);
        if (r.hidden) g.title = T.HIDDEN;
        put(r.depth, g);
        parents[r.depth + 1] = g;
        continue;
      }
      // hidden: the name muted with the view-hide icon after it (its tooltip and the item's accessible name say "Hidden in
      // Layers"); the filter or label mark is its own icon, so the two never read alike
      const mark = icon === "filter" ? T.MARK_FILTER : T.MARK_LABELS;
      const spoken = [r.label, r.hidden ? T.HIDDEN : null, r.marked ? mark : null].filter(Boolean).join(", ");
      put(r.depth, step(h("calcite-combobox-item", { value: r.key, heading: r.label, selected: r.key === picked, label: spoken, class: r.hidden ? "layer-picker-hidden" : "" },
        r.hidden ? h("calcite-icon", { slot: "content-end", icon: T.HIDDEN_ICON, scale: "s", class: "layer-picker-hidden-icon", title: T.HIDDEN }) : null,
        r.marked ? h("calcite-icon", { slot: "content-end", icon, scale: "s", class: "layer-picker-mark", title: icon === "filter" ? T.MARK_FILTER : T.MARK_LABELS }) : null), r.depth));
    }
    combo.replaceChildren(...top);
  }
  function note(text) {
    noteEl.textContent = text ?? "";
    noteEl.hidden = !text;
  }
  function change(key, { moved, previous = picked }) {
    picked = key;
    note(null);
    render();
    onPick(key, { moved, previous });
  }
  set.onChange((items) => {
    const prev = picked;
    const { key, moved } = nextPick(items, picked, parcelKey);
    if (key !== prev) {
      const name = prev ? (drawnName(prev) ?? "") : "";
      change(key, { moved, previous: prev });
      if (moved) note(T.PICKED_REMOVED(name, set.item(key)?.label ?? ""));
    } else render();
  });
  // the picked layer's name as it was last listed (for the removed notice: it is no longer in the set)
  const names = new Map();
  const drawnName = (key) => names.get(key);
  const remember = () => { for (const i of set.items) names.set(i.key, i.label); };
  set.onChange(remember);
  remember();
  render();
  return {
    el,
    get picked() { return picked; },
    get item() { return set.item(picked); },
    pick(key, { focus = false } = {}) {
      if (key && set.item(key) && key !== picked) change(key, { moved: false });
      if (focus) requestAnimationFrame(() => combo.setFocus?.());
    },
    render,
    note,
  };
}

// The two-option save control at the foot of the Labels and Filter blocks (revisions item 4): Session only · Save in this
// browser. slot: layerToolsStore.createSaveSlot for the block; current(): the block's state to store, serialized.
// Switching to Save writes it at once; to Session only removes the block's stored entries at once.
export function createSaveControl({ slot, current }) {
  const T = LAYER_TOOLS.SAVE.TEXT;
  const tip = h("div", { class: "layer-tools-save-tip" });
  const sync = () => { tip.textContent = slot.on ? T.TIP_SAVE : T.TIP_SESSION; };
  const seg = h("calcite-segmented-control", {
    scale: "s", width: "full", label: T.LABEL,
    oncalciteSegmentedControlChange: (e) => {
      const on = e.target.value === "save";
      slot.setOn(on, on ? current() : null);
      sync();
    },
  },
  h("calcite-segmented-control-item", { value: "session", checked: !slot.on }, T.SESSION),
  h("calcite-segmented-control-item", { value: "save", checked: slot.on }, T.SAVE));
  sync();
  return h("div", { class: "layer-tools-save" }, h("calcite-label", { scale: "s", class: "layer-tools-save-label" }, T.LABEL, seg), tip);
}

import { LAYER_LIST } from "./config.js";

// Popup origins in the Layers list's order: reverse each collection, including nested groups and sublayers.
const array = (layers) => layers?.toArray?.() ?? layers ?? [];
export const featureLayer = (graphic) => graphic?.layer ?? graphic?.sourceLayer;

export function popupOrigins(layers) {
  return [...array(layers)].reverse().flatMap((layer) => {
    const children = layer.layers ?? layer.sublayers;
    return children ? popupOrigins(children) : [layer];
  });
}

// Read every ancestor even when a nearer one is off, so reactive watches track the full chain.
export function layerVisibility(layer) {
  const values = [];
  for (let parent = layer; parent; parent = parent.parent) values.push(parent.visible);
  return values;
}

export function visibleInMap(layer) {
  return layerVisibility(layer).every((visible) => visible !== false);
}

// Keep non-queryable overlays and layers without Web Map popup content out of selection.
export function canSelectLayer(layer) {
  return !!layer?.popupTemplate && typeof layer.queryFeatures === "function"
    && layer.capabilities?.operations?.supportsQuery !== false;
}

export function orderPopupFeatures(features, layers) {
  const origins = popupOrigins(layers);
  const rank = new Map(origins.map((layer, index) => [layer, index]));
  return features.filter((graphic) => {
    const layer = featureLayer(graphic);
    return rank.has(layer) && canSelectLayer(layer) && layer.popupEnabled !== false && visibleInMap(layer);
  }).sort((a, b) => rank.get(featureLayer(a)) - rank.get(featureLayer(b)));
}

// A layer (and every parent) draws at this scale: minScale 0 / maxScale 0 mean no limit.
export function inScale(layer, scale) {
  for (let l = layer; l; l = l.parent) {
    const min = l.minScale ?? 0, max = l.maxScale ?? 0;
    if ((min && scale > min) || (max && scale < max)) return false;
  }
  return true;
}

// The layers a box selection (mapSelect.js) reads: exactly those a map click can return (the same checks as
// orderPopupFeatures: a pop-up, queries, pop-up on, visible through every parent), in scale, able to answer
// queryObjectIds, never a list-hidden helper layer, in map / layer-list order. "Selecting only" (only) leaves that one.
export function eligibleLayers(layers, { only = null, scale = 0 } = {}) {
  return popupOrigins(layers).filter((layer) => canSelectLayer(layer) && layer.popupEnabled !== false && visibleInMap(layer)
    && layer.listMode !== "hide" && typeof layer.queryObjectIds === "function" && (!scale || inScale(layer, scale)) && (!only || layer === only));
}

// A layer that holds other layers (a group, or a map service with sublayers): never a "selectable" layer itself.
export const isContainer = (layer) => !!layer && (layer.type === "group" || !!(layer.layers ?? layer.sublayers));

// The Layers list row's selectable action (sections 62, 66): none on a group row. On a single layer, "Make only
// selectable layer" (disabled when the layer can't be selected or is hidden); on the layer that is the only selectable
// one, a check in the same place instead, enabled, which clears the mode (the same as "Reset selectable layers").
// Returns [] or [{ id, active, disabled, icon, title }]; id "only-selectable" sets the mode, "clear-selectable" clears it.
export function selectableRowAction(layer, { only = null, eligible = false, visible = false, text = LAYER_LIST.TEXT, icons = LAYER_LIST.SELECTABLE_ICONS } = {}) {
  if (!layer || isContainer(layer)) return [];
  if (layer === only) return [{ id: "clear-selectable", active: true, disabled: false, icon: icons.ONLY, title: text.ONLY_SELECTABLE }];
  return [{ id: "only-selectable", active: false, disabled: !eligible || !visible, icon: icons.MAKE, title: text.MAKE_ONLY_SELECTABLE }];
}

// fetchPopupFeatures has no include option in SDK 5.1. Temporarily disabling other origins' popups keeps its
// queries scoped to the chosen layer without hiding layers or replacing their templates. Restore exact flags.
export function createSelectableLayers(map, onChange = () => {}) {
  let only = null;
  const saved = new Map();
  const eligible = (layer) => canSelectLayer(layer) && (saved.has(layer) ? saved.get(layer) : layer.popupEnabled) !== false;
  const restore = () => {
    for (const [layer, enabled] of saved) layer.popupEnabled = enabled;
    saved.clear();
  };
  function reset() {
    if (!only) return;
    only = null;
    restore();
    onChange();
  }
  function sync() {
    const origins = popupOrigins(map.layers);
    if (only && (!origins.includes(only) || !visibleInMap(only) || !eligible(only) || only.popupEnabled === false)) {
      reset();
      return;
    }
    if (!only) return;
    for (const layer of origins) {
      if (layer === only || !("popupEnabled" in layer)) continue;
      if (!saved.has(layer)) saved.set(layer, layer.popupEnabled);
      layer.popupEnabled = false;
    }
  }
  function set(layer) {
    if (layer === only || !eligible(layer) || !visibleInMap(layer) || !popupOrigins(map.layers).includes(layer)) return;
    restore();
    only = layer;
    sync();
    onChange();
  }
  return { set, reset, sync, eligible, get only() { return only; } };
}

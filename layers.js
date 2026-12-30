import { perf } from "./perf.js";
import { CONFIG, LAYER_LIST, LAYER_TOOLS, NOTES, PLANS, TABLE } from "./config.js";
import { h } from "./dom.js";
import { applySaved, recordUserChanges, sanitizeSaved, visibilityOf } from "./layerMemory.js";
import { layerVisibility, popupOrigins, selectableRowAction, visibleInMap } from "./popupSelection.js";
import { toast } from "./toast.js";
import { filteredTitle } from "./notesMapLogic.js";
import { REQUESTS } from "./config.js";

// The web map's layers the user can switch in the Layers list, as a tree for layerMemory.js: list-hidden layers,
// graphics layers and the children of a "hide-children" layer are left out. A key is the layer's id in the web map
// (its operational layer id), never its title; a map image sublayer's is "<layer id>/<sublayer id>" (sublayer ids are
// only unique inside their layer). Built once at startup, so layers the app adds later (plans, the workspaces' layers,
// graphics) are never in it. targets: key -> the layer or sublayer.
function rememberedLayers(map) {
  const targets = new Map();
  const node = (key, target, children) => { targets.set(key, target); return { key, visible: !!target.visible, children }; };
  const subs = (layer, sublayers) => (sublayers?.toArray?.() ?? []).filter((s) => s.listMode !== "hide")
    .map((s) => node(`${layer.id}/${s.id}`, s, s.listMode === "hide-children" ? [] : subs(layer, s.sublayers)));
  // a plan shown on the map (section 65) is never remembered: it is for this session (its id prefix is the marker)
  const shownPlan = (l) => String(l.id ?? "").startsWith(PLANS.MAP.SHOWN_LAYER_ID_PREFIX);
  const walk = (layers) => layers.filter((l) => l.listMode !== "hide" && l.type !== "graphics" && !shownPlan(l)).map((l) => node(l.id, l,
    l.listMode === "hide-children" ? [] : l.type === "group" ? walk(l.layers.toArray()) : l.type === "map-image" ? subs(l, l.sublayers) : []));
  return { tree: walk(map.layers.toArray()), targets };
}

// Layers section: a checkbox list of the web map's layers (tables aren't listed by this component).
export async function setupLayerList(mapEl, parcel, panel) {
  const map = mapEl.map;

  function forTitles(titles, key, apply) {
    for (const title of titles) {
      const matches = map.allLayers.filter((l) => l.title === title);
      if (matches.length === 0) console.warn(`LAYER_LIST.${key}: no layer titled "${title}"`);
      matches.forEach(apply);
    }
  }
  forTitles(LAYER_LIST.HIDE, "HIDE", (l) => (l.listMode = "hide"));
  forTitles(LAYER_LIST.OFF, "OFF", (l) => (l.visible = false));

  // ---- remembered visibility (section 53). The defaults are the web map's with OFF applied; the user's saved choices
  // are applied over them; keys for layers no longer in the map drop out of the saved value quietly.
  const remembered = rememberedLayers(map);
  const defaults = visibilityOf(remembered.tree);
  const readStored = () => { try { return localStorage.getItem(LAYER_LIST.STORAGE_KEY); } catch { return null; } };
  const writeSaved = (value) => {
    try {
      if (Object.keys(value).length) localStorage.setItem(LAYER_LIST.STORAGE_KEY, JSON.stringify(value));
      else localStorage.removeItem(LAYER_LIST.STORAGE_KEY);
    } catch { /* not remembered: this visit only */ }
  };
  const stored = readStored();
  const startup = applySaved(sanitizeSaved(stored), remembered.tree);
  for (const [key, visible] of Object.entries(startup.apply)) remembered.targets.get(key).visible = visible;
  let saved = startup.kept;
  if (stored !== null && stored !== JSON.stringify(saved)) writeSaved(saved); // dropped keys or a bad value: clean it
  const snapshot = () => Object.fromEntries([...remembered.targets].map(([key, target]) => [key, !!target.visible]));

  // Staff see the friendly name, not the service-style web map title.
  if (parcel) parcel.title = CONFIG.PARCEL_LAYER_LABEL;

  const list = document.createElement("arcgis-layer-list");
  const { watch } = await $arcgis.import("@arcgis/core/core/reactiveUtils.js");
  const selectable = panel.selectable;
  const items = new Set();
  let table = null; // { open(layer), eligible(layer) } from attributeTable.js (setOpenTable), once it is set up
  let activity = null; // { show("calllog") } from followups.js (setActivity): the "Notes and contacts" row's Call log action
  let requestsFilter = null; // requests.js (section 76): its layer and whether the Requests tab filters it
  let logFilters = null; // the Log's filters (setLogFilters, section 69): "Notes and contacts · filtered" when not the defaults
  // the Filter and Labels blocks for any layer with a table (section 88, setLayerTools): { eligible(layer), openFilter(layer),
  // openLabels(layer), filtered(layer), labelled(layer), onChange(fn) }
  let tools = null;
  const isNotesMapLayer = (layer) => !!layer && layer.id === NOTES.MAP?.LAYER_ID;
  const resetChip = h("calcite-chip", { class: "selectable-reset", scale: "s", closable: true, hidden: true });
  resetChip.title = "Reset selectable layers";
  resetChip.addEventListener("calciteChipClose", () => selectable.reset());
  // A direct child of the panel: content-top stays visible while the sidebar scrolls or Layers is collapsed.
  document.getElementById("layers-block").before(resetChip);

  function syncItems() {
    resetChip.closed = false; // Calcite closes the chip itself; allow a later restriction to show it again
    resetChip.hidden = !selectable.only;
    if (selectable.only) resetChip.slot = "content-top";
    else resetChip.removeAttribute("slot"); // avoid reserving an empty band when no restriction is active
    resetChip.textContent = selectable.only ? `Selecting only: ${selectable.only.title}` : "";
    for (const item of items) {
      // One SDK action per row, so the SDK shows it as an icon (with two or more it folds them into a "..." menu).
      // Open table is the row's own icon, just left of it (syncRows). On the only selectable layer the action is a check
      // in the same place, which clears the mode (section 66); reset is also on the "Selecting only" chip and in the
      // right-click menu. None on a group row (selectableRowAction): its layers each have their own
      const actions = selectableRowAction(item.layer, { only: selectable.only, eligible: selectable.eligible(item.layer), visible: visibleInMap(item.layer) })
        .map((a) => ({ id: a.id, type: "button", title: a.title, icon: a.icon, disabled: a.disabled }));
      item.actionsSections = actions.length ? [actions] : [];
      // the row's title only (the layer's title stays: the legend, the exclusions and Print read it)
      if (isNotesMapLayer(item.layer)) {
        const title = filteredTitle(item.layer.title, logFilters?.mapFilters ?? null);
        if (item.title !== title) item.title = title;
      }
      // the Citizen Requests layer while the Requests tab's filters aren't the defaults (sections 76, 81)
      if (requestsFilter && item.layer === requestsFilter.layer) {
        const title = requestsFilter.filtered ? REQUESTS.TEXT.FILTERED_TITLE(item.layer.title) : item.layer.title;
        if (item.title !== title) item.title = title;
      }
    }
    syncRows();
  }
  list.listItemCreatedFunction = ({ item }) => {
    items.add(item);
    syncItems();
  };
  // Only the user's switching in the list is saved. arcgis-layer-list has no visibility event, so a click or Enter on a
  // row (its checkbox, a group's checkbox, or the row itself) takes a snapshot first (capture phase, before the SDK's
  // handler) and compares once the SDK has switched the layers (USER_CHANGE_MS). Every other change (Print capture and
  // framing, the workspaces, plans, the table, the selectable reset) happens outside the list and is never compared.
  // Our own row actions (Open table, Make only selectable) never switch a layer and are skipped.
  let before = null, settle = 0;
  function userGesture(event) {
    if (event.type === "keydown" && event.key !== "Enter" && event.key !== " ") return;
    const path = event.composedPath();
    if (!path.some((el) => el?.tagName === "CALCITE-LIST-ITEM")) return;
    if (path.some((el) => el?.tagName === "CALCITE-ACTION" && (el.classList.contains("open-table-action") || el.classList.contains("layer-tool-action") || el.hasAttribute("data-action-id")))) return;
    before ??= snapshot();
    clearTimeout(settle);
    settle = setTimeout(() => {
      const next = recordUserChanges(saved, before, snapshot(), defaults);
      before = null;
      if (JSON.stringify(next) === JSON.stringify(saved)) return;
      saved = next;
      writeSaved(saved);
      syncResetLayers();
    }, LAYER_LIST.USER_CHANGE_MS);
  }
  list.addEventListener("click", userGesture, true);
  list.addEventListener("keydown", userGesture, true);
  // Reset: every remembered layer back to its default, and nothing saved
  const resetLayersAction = h("calcite-action", { slot: "actions-end", icon: "reset", text: LAYER_LIST.TEXT.RESET, scale: "s", class: "reset-layers", hidden: true });
  resetLayersAction.title = LAYER_LIST.TEXT.RESET;
  document.getElementById("layers-block").append(resetLayersAction);
  function resetLayers() {
    clearTimeout(settle);
    before = null;
    for (const [key, visible] of Object.entries(defaults)) remembered.targets.get(key).visible = visible;
    saved = {};
    writeSaved(saved);
    syncResetLayers();
    toast(LAYER_LIST.TEXT.RESET_DONE, "", { kind: "success", duration: "fast" });
  }
  resetLayersAction.addEventListener("click", (event) => { event.stopPropagation(); resetLayers(); });

  list.addEventListener("arcgisTriggerAction", ({ detail }) => {
    if (detail.action.id === "only-selectable") selectable.set(detail.item.layer);
    if (detail.action.id === "clear-selectable") selectable.reset(); // the check on the only selectable layer (section 66)
  });

  // SDK 5.1 renders Calcite list rows with value = layer.uid. Use that identity, never a title or a row index. A group
  // row gives its group layer.
  function layerForRow(row) {
    return popupOrigins(map.layers).find((layer) => layer.uid === row?.value) ?? map.allLayers.find((layer) => layer.uid === row?.value);
  }
  // The rows the SDK renders get our "Open table" icon (any layer with a pop-up and queries, switched on or off, whatever
  // the selectable restriction) just left of the SDK's selectable action (the "Make only selectable layer" icon, or the
  // check on the only selectable layer: one icon in one place, so the table icon never moves; section 66 dropped the
  // separate "only selectable" badge). Re-applied whenever the SDK re-renders a row; each change is made only when
  // needed, so the observer settles.
  function syncRows() {
    for (const row of list.shadowRoot?.querySelectorAll("calcite-list-item") ?? []) {
      const layer = layerForRow(row);
      // "Notes and contacts log" on the "Notes and contacts" row (sections 63, 69), where "Open table" sits on other rows: it opens the
      // Activity block on Log, also while the layer is off
      let recentAction = row.querySelector(":scope > .recent-action");
      if (isNotesMapLayer(layer) && activity) {
        if (!recentAction) {
          const A = NOTES.MAP.LAYER_ACTION;
          recentAction = h("calcite-action", { class: "recent-action", slot: "actions-end", appearance: "transparent", scale: "m", icon: A.ICON, text: A.TEXT });
          recentAction.title = A.TEXT;
          recentAction.addEventListener("click", (event) => { event.stopPropagation(); activity?.show("calllog"); });
          row.append(recentAction);
        }
      } else recentAction?.remove();
      let tableAction = row.querySelector(":scope > .open-table-action");
      if (!table?.eligible(layer)) { tableAction?.remove(); continue; }
      if (!tableAction) {
        tableAction = h("calcite-action", {
          class: "open-table-action", slot: "actions-end", appearance: "transparent", scale: "m", icon: "table", text: TABLE.TEXT.OPEN,
        });
        tableAction.title = TABLE.TEXT.OPEN;
        tableAction.addEventListener("click", (event) => {
          event.stopPropagation(); // not a row click
          table?.open(layerForRow(tableAction.parentElement));
        });
      }
      const sdkAction = row.querySelector(':scope > [slot="actions-end"]:not(.open-table-action):not(.layer-tool-action)');
      // section 88: Filter and Labels just right of Open table (LAYER_TOOLS.ROW_ACTIONS), lit while that layer has a filter
      // on the map or our labels on (with ONLY_WHEN_ON, shown only then); the table icon keeps its place, the SDK's
      // selectable icon stays last
      const wanted = [tableAction, ...toolActions(row, layer)];
      for (let i = wanted.length - 1, next = sdkAction; i >= 0; next = wanted[i], i--) {
        if (wanted[i].parentElement !== row || wanted[i].nextElementSibling !== next) row.insertBefore(wanted[i], next);
      }
    }
  }
  // the Filter and Labels row actions of one row (created once, kept by syncRows; removed when the layer is not offered)
  function toolActions(row, layer) {
    const T = LAYER_TOOLS.TEXT;
    const on = tools?.eligible(layer);
    const kinds = [
      ["filter", LAYER_TOOLS.ROW_ACTIONS?.FILTER && tools?.openFilter, (l) => tools.filtered(l), T.ROW_FILTER, T.ROW_FILTER_ON, (l) => tools.openFilter(l)],
      ["label", LAYER_TOOLS.ROW_ACTIONS?.LABELS && tools?.openLabels, (l) => tools.labelled(l), T.ROW_LABELS, T.ROW_LABELS_ON, (l) => tools.openLabels(l)],
    ];
    const out = [];
    for (const [icon, enabled, active, text, textOn, open] of kinds) {
      let action = row.querySelector(`:scope > .layer-tool-action[data-tool="${icon}"]`);
      const lit = !!(on && enabled && active(layer));
      if (!on || !enabled || (LAYER_TOOLS.ROW_ACTIONS.ONLY_WHEN_ON && !lit)) { action?.remove(); continue; }
      if (!action) {
        action = h("calcite-action", { class: "layer-tool-action", slot: "actions-end", appearance: "transparent", scale: "m", icon });
        action.dataset.tool = icon;
        action.addEventListener("click", (event) => {
          event.stopPropagation(); // not a row click
          const l = layerForRow(action.parentElement);
          if (l) open(l);
        });
      }
      const label = (lit ? textOn : text)(layer.title);
      if (action.active !== lit) action.active = lit;
      if (action.text !== label) { action.text = label; action.title = label; }
      out.push(action);
    }
    return out;
  }
  list.addEventListener("arcgisReady", () => {
    if (list.shadowRoot) new MutationObserver(syncRows).observe(list.shadowRoot, { childList: true, subtree: true });
    syncRows();
  });

  const makeOnly = h("calcite-action", { text: LAYER_LIST.TEXT.MAKE_ONLY_SELECTABLE, textEnabled: true, icon: LAYER_LIST.SELECTABLE_ICONS.MAKE });
  const reset = h("calcite-action", { text: LAYER_LIST.TEXT.RESET_SELECTABLE, textEnabled: true, icon: "reset" });
  const openTable = h("calcite-action", { text: TABLE.TEXT.OPEN, textEnabled: true, icon: "table", hidden: true });
  const resetLayersItem = h("calcite-action", { text: LAYER_LIST.TEXT.RESET, textEnabled: true, icon: "layers", hidden: true });
  // section 88: always offered on a layer the Filter and Labels blocks list, whatever LAYER_TOOLS.ROW_ACTIONS says
  const filterItem = h("calcite-action", { text: LAYER_TOOLS.TEXT.MENU_FILTER, textEnabled: true, icon: "filter", hidden: true });
  const labelsItem = h("calcite-action", { text: LAYER_TOOLS.TEXT.MENU_LABELS, textEnabled: true, icon: "label", hidden: true });
  const recentItem = h("calcite-action", { text: NOTES.MAP?.LAYER_ACTION?.TEXT ?? "", textEnabled: true, icon: NOTES.MAP?.LAYER_ACTION?.ICON ?? "clock", hidden: true });
  // The menu is a manual popover (section 66): shown, it is in the browser's top layer, above everything in the panel
  // whatever their z-index or stacking context (the panel's brand-blue edge line, z-index 401, drew over it before).
  const menu = h("div", { class: "selectable-menu", role: "menu", hidden: true }, makeOnly, reset, openTable, filterItem, labelsItem, recentItem, resetLayersItem);
  menu.setAttribute("popover", "manual");
  const showMenu = () => { menu.hidden = false; if (menu.showPopover && !menu.matches(":popover-open")) menu.showPopover(); };
  const hideMenu = () => { if (menu.hidePopover && menu.matches(":popover-open")) menu.hidePopover(); menu.hidden = true; };
  const menuItems = [makeOnly, reset, openTable, filterItem, labelsItem, recentItem, resetLayersItem];
  for (const item of menuItems) item.setAttribute("role", "menuitem");
  function syncResetLayers() {
    const any = Object.keys(saved).length > 0;
    resetLayersAction.hidden = !any;
    resetLayersItem.hidden = !any;
  }
  syncResetLayers();
  document.getElementById("layer-list-host").append(menu);
  let contextLayer;
  let contextRow;
  const dismiss = (focus = false) => {
    hideMenu();
    if (focus) contextRow?.setFocus?.();
  };
  list.addEventListener("contextmenu", (event) => {
    const row = event.composedPath().find((el) => el?.tagName === "CALCITE-LIST-ITEM");
    if (!row) return;
    event.preventDefault();
    contextRow = row;
    contextLayer = layerForRow(row);
    // a group row has no "Make only selectable layer" item, nor has the only selectable layer's row (it offers "Reset
    // selectable layers"): selectableRowAction
    const [only] = selectableRowAction(contextLayer, { only: selectable.only, eligible: selectable.eligible(contextLayer), visible: visibleInMap(contextLayer) });
    makeOnly.hidden = !only || only.active;
    makeOnly.disabled = !only || only.active || only.disabled;
    reset.hidden = !selectable.only;
    openTable.hidden = !table?.eligible(contextLayer);
    filterItem.hidden = !(tools?.openFilter && tools.eligible(contextLayer));
    labelsItem.hidden = !(tools?.openLabels && tools.eligible(contextLayer));
    recentItem.hidden = !(isNotesMapLayer(contextLayer) && activity);
    if (menuItems.every((a) => a.hidden)) return; // nothing to offer: no menu
    showMenu();
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(0, Math.min(event.clientX, innerWidth - rect.width))}px`;
    menu.style.top = `${Math.max(0, Math.min(event.clientY, innerHeight - rect.height))}px`;
    menuItems.find((a) => !a.hidden && !a.disabled)?.setFocus();
  });
  makeOnly.addEventListener("click", () => { selectable.set(contextLayer); dismiss(true); });
  reset.addEventListener("click", () => { selectable.reset(); dismiss(true); });
  openTable.addEventListener("click", () => { dismiss(false); table?.open(contextLayer); });
  filterItem.addEventListener("click", () => { dismiss(false); tools?.openFilter?.(contextLayer); });
  labelsItem.addEventListener("click", () => { dismiss(false); tools?.openLabels?.(contextLayer); });
  recentItem.addEventListener("click", () => { dismiss(false); activity?.show("calllog"); });
  resetLayersItem.addEventListener("click", () => { dismiss(true); resetLayers(); });
  document.addEventListener("pointerdown", (event) => { if (!event.composedPath().includes(menu)) dismiss(); }, true);
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || event.key === "Tab") { dismiss(event.key === "Escape"); event.stopPropagation(); }
    // up and down move through the enabled items
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const list = menuItems.filter((a) => !a.hidden && !a.disabled);
      const at = list.findIndex((a) => a === event.target || a.contains(event.target));
      const next = list[at + (event.key === "ArrowDown" ? 1 : -1)];
      if (next) next.setFocus();
      event.preventDefault();
    }
  });
  document.addEventListener("scroll", () => dismiss(), true);
  window.addEventListener("resize", () => dismiss());
  panel.onSelectableChange(syncItems);
  // syncItems reads ancestor visibility outside the reactive expression; track those inputs here too.
  watch(() => popupOrigins(map.layers).flatMap((layer) =>
    [layer, layer.title, layer.popupEnabled, layer.popupTemplate, ...layerVisibility(layer)]), syncItems);
  map.allLayers.on("change", () => perf.time("layers-change:layer-list", syncItems));
  list.referenceElement = mapEl;
  list.visibilityAppearance = "checkbox";
  document.getElementById("layer-list-host").append(list);
  document.getElementById("layers-block").hidden = false;

  // A selected feature whose layer is switched off stays selected (not drawn); the panel moves on to the next one on a
  // layer that is on, or closes (selectionLifecycle.js, section 61).

  return {
    // the attribute table's "Open table" row icon and menu item (attributeTable.js calls this once it is set up)
    setOpenTable(handler) { table = handler; syncItems(); },
    // the Filter and Labels blocks (section 88): their row actions, their right-click items and the actions' state
    setLayerTools(handler) { tools = handler; handler?.onChange(syncRows); syncItems(); },
    // the Activity block (followups.js .activity): the "Notes and contacts" row's "Notes and contacts log" action
    setActivity(handler) { activity = handler; syncItems(); },
    // the Log's filters (section 69): the "Notes and contacts" row reads "Notes and contacts · filtered" when not the defaults
    setLogFilters(store) { logFilters = store; store?.onMapChange(syncItems); syncItems(); },
    // the requests layer's Requests tab filter (sections 76, 81): "Citizen Requests · filtered" when not the defaults
    setRequests(api) { requestsFilter = api; api?.onFilterChange(syncItems); syncItems(); },
    // switch a listed layer from elsewhere as the user's own choice (remembered as a checkbox click is): the Plans
    // block's "Switch it on" (section 65)
    switchLayer(layer, visible) {
      const prev = snapshot();
      layer.visible = visible;
      const next = recordUserChanges(saved, prev, snapshot(), defaults);
      if (JSON.stringify(next) === JSON.stringify(saved)) return;
      saved = next;
      writeSaved(saved);
      syncResetLayers();
    },
  };
}

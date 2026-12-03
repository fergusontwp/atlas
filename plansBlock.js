import { perf } from "./perf.js";
import { fill, h } from "./dom.js";
import { GEOREF, PARCEL_PANEL, PLAN, PLANS } from "./config.js";
import { PLANS_TEXT, blockSummary, buttonLabel, coverageText, fillText, groupPlans, plansOffered } from "./plansLogic.js";
import { serverLocationOf } from "./planRecord.js";
import { opacityControl } from "./opacityControl.js";
import { plansForSubject } from "./plansQuery.js";
import { createLayerStore } from "./plansStore.js";
import { createPlansOnMap } from "./plansOnMap.js";
import { searchSubject, subjectText } from "./searchSubject.js";
import { linkAttributes, linkWhat, planLinks, planSearchMode } from "./planLinks.js";
import { collectPlans, groupWhere, groupsWhere } from "./planGroup.js";
import { countLine, filterPlans, filtersOn, openTab, pageOf, recentPlans, featuredPlans, rowModel, tabsFor, typeOptions } from "./plansBlockLogic.js";
import { planKey } from "./planLinkData.js";
import { quote } from "./filterSql.js";

// The Plans block in the left panel (section 64: rebuilt like the Activity block). Always available, with tabs at the top:
// This feature (only while a feature is selected: its plans, plansQuery.plansForSubject, with the search's groups),
// All (section 69, was Recent: every plan, newest first by the date it was added, with a Type filter and a search),
// Featured (spotlight = 1) and On the map (the plans shown on the map). The panel's Plans button opens This feature; the block's own heading the last tab used (PLANS.BLOCK.TAB_KEY).
// The Georeference plan PDF button keeps its place at the top and needs a selected feature. One row for Recent,
// Featured and This feature (plansBlockLogic.rowModel); hovering a row lights its plan on the map (plansMap.light).
// The Plans layer's state (plansLayer.js) decides what the block says and whether the button works.
// access (userAccess.js, section 69): only administrators get Link to selection and Remove links.
export function setupPlansBlock(parcel, panel, actions, plans, mapEl, { links = null, linkData = null, access = null } = {}) {
  const block = document.getElementById("plans-block");
  const body = document.getElementById("plans-body");
  let onMap = null; // plansOnMap.js, made when a plan is first shown
  let plansMap = null; // plansMap.js (setPlansMap): row hover lights the plan on the map
  let layerList = null; // layers.js (setLayerList): "Switch it on" is remembered as the user's choice
  const T = PLANS_TEXT, BT = PLANS.BLOCK.TEXT;

  const status = h("div", { class: "plan-note", ariaLive: "polite" });
  const georeference = h("calcite-button", { id: "georef-open", width: "full", iconStart: "file-pdf", disabled: true }, "Georeference plan PDF");
  const help = h("div", { class: "plan-note" }, T.HELP_PARCEL);
  const listHost = h("div", { id: "plans-list", class: "here-section" });
  const onMapHost = h("div", { id: "plans-on-map" });
  const recentHost = h("div", { id: "plans-recent", class: "here-section" });
  const featuredHost = h("div", { id: "plans-featured", class: "here-section" });
  // the tabs (section 65): Activity's square segmented control. Row 1, only while a feature is selected: This feature, one
  // full-width item (the feature's label). Row 2, always: Recent | Featured | On the map, three equal items. A segmented
  // control always keeps one item checked, so the row that doesn't hold the open tab is marked "inactive" (its checked item
  // drawn as unchecked), and a click (or Enter/Space) on an item opens it even when it's already checked.
  const TAB_LABELS = { feature: BT.TAB_FEATURE, recent: BT.TAB_ALL, featured: BT.TAB_FEATURED, onMap: BT.TAB_ON_MAP }; // "recent" is All's value
  const pick = (e) => { const item = e.target?.closest?.("calcite-segmented-control-item"); if (item?.value && item.value !== tab) setTab(item.value, { remember: true }); };
  const tabRow = (cls, values) => h("calcite-segmented-control", { scale: "s", width: "full", label: BT.HEADING, class: `plans-tabs ${cls}`,
    oncalciteSegmentedControlChange: (e) => { const v = e.target.value; if (v && v !== tab) setTab(v, { remember: true }); },
    onclick: pick, onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") pick(e); } },
  ...values.map((t) => h("calcite-segmented-control-item", { value: t, checked: t === values[0] }, TAB_LABELS[t])));
  const featureTabs = tabRow("plans-tabs-feature", ["feature"]);
  const mainTabs = tabRow("plans-tabs-main", ["recent", "featured", "onMap"]);
  const tabsEl = h("div", { class: "plans-tabs-rows" }, featureTabs, mainTabs);
  const panes = { feature: listHost, recent: recentHost, featured: featuredHost, onMap: onMapHost };
  // ---- All's filters (section 69): a row under the tabs, only on All. Type (the plan type field's domain, else its
  // distinct values; hidden when the field can't be read) and a search (name and source_label, from SEARCH_MIN_CHARS,
  // SEARCH_DELAY_MS after the last key; Esc in the box clears it). Kept for the session; applied in the browser to the
  // plans read once (plansBlockLogic.filterPlans).
  const allFilter = { type: "", search: "" };
  const typeSel = h("calcite-select", { scale: "s", label: BT.TYPE, class: "plans-all-type",
    oncalciteSelectChange: () => { allFilter.type = typeSel.value; lists.recent.shown = PLANS.BLOCK.PAGE_SIZE; renderLists(); } },
  h("calcite-option", { value: "", label: BT.TYPE_ALL, selected: true }, BT.TYPE_ALL));
  let searchTimer = 0;
  const searchBox = h("calcite-input-text", { scale: "s", icon: "search", clearable: true, placeholder: BT.SEARCH_PLACEHOLDER, label: BT.SEARCH, class: "plans-all-search",
    oncalciteInputTextInput: () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => setSearch(searchBox.value), PLANS.BLOCK.ALL.SEARCH_DELAY_MS); },
    onkeydown: (e) => { if (e.key === "Escape" && searchBox.value) { e.preventDefault(); e.stopPropagation(); searchBox.value = ""; clearTimeout(searchTimer); setSearch(""); } } });
  function setSearch(v) { if (allFilter.search === v) return; allFilter.search = v; lists.recent.shown = PLANS.BLOCK.PAGE_SIZE; renderLists(); }
  const typeLabel = h("span", { class: "plans-all-label", ariaHidden: "true" }, BT.TYPE);
  const allBar = h("div", { class: "plans-all-filters" }, typeLabel, h("span", { class: "plans-all-label", ariaHidden: "true" }, BT.SEARCH), typeSel, searchBox);
  const allCount = h("div", { class: "plan-note plans-all-count", ariaLive: "polite" });
  function clearAllFilters() { allFilter.type = ""; allFilter.search = ""; typeSel.value = ""; searchBox.value = ""; lists.recent.shown = PLANS.BLOCK.PAGE_SIZE; renderLists(); }
  // the Type values, read when All first shows and again after a plan change (a new type can appear)
  let typesVersion = -1, warnedType = false;
  async function loadTypes() {
    const layer = plans.state.layer;
    if (!layer || typesVersion === plans.state.version) return;
    typesVersion = plans.state.version;
    const field = layer.fieldsIndex?.get?.(F.TYPE) ?? null;
    let options = [];
    try {
      if (!field) throw new Error("no field");
      const domain = layer.getFieldDomain?.(field.name) ?? field.domain ?? null;
      options = typeOptions({ domain });
      if (!options.length) {
        const { features } = await layer.queryFeatures({ where: "1=1", outFields: [field.name], returnDistinctValues: true, returnGeometry: false });
        options = typeOptions({ distinct: features.map((f) => f.attributes[field.name]) });
      }
    } catch {
      if (!warnedType) { console.info(BT.TYPE_OFF_CONSOLE); warnedType = true; }
      options = [];
    }
    const off = !field;
    typeSel.hidden = typeLabel.hidden = off;
    allBar.classList.toggle("no-type", off);
    if (off) { allFilter.type = ""; return; }
    typeSel.replaceChildren(h("calcite-option", { value: "", label: BT.TYPE_ALL, selected: !allFilter.type }, BT.TYPE_ALL),
      ...options.map((o) => h("calcite-option", { value: String(o.code), label: o.label, selected: String(o.code) === allFilter.type }, o.label)));
    if (allFilter.type && !options.some((o) => String(o.code) === allFilter.type)) { allFilter.type = ""; renderLists(); }
  }
  body.replaceChildren(georeference, status, help, tabsEl, allBar, listHost, recentHost, featuredHost, onMapHost);
  const F = PLANS.FIELDS;
  const ACCURACY = { A: "Class A", B: "Class B", C: "Class C", U: "Class U" };

  let handler = null;
  georeference.addEventListener("click", () => handler?.());

  const render = () => {
    const { status: s, message } = plans.state;
    georeference.disabled = s !== "ready" || !handler;
    status.textContent = s === "unconfigured" ? "The Plans layer isn't configured yet."
      : s === "loading" || s === "idle" ? "Loading the Plans layer…"
      : s === "error" ? `The Plans layer isn't available: ${message}`
      : "";
  };
  plans.onChange(() => { render(); if (plans.state.status === "ready") schedule(); }); // also fires after a save (bump)

  // ---- the subject: the selected feature as the search sees it (searchSubject.js)
  // (a layer in PLANS.EXCLUDE_TITLES is never a subject: no button, no search)
  const subjectNow = () => { const s = searchSubject(panel.selectedFeature(), { titleFields: PARCEL_PANEL.TITLE_FIELDS }); return plansOffered(s, PLANS.EXCLUDE_TITLES) ? s : null; };
  let subject = subjectNow();
  // The header says which feature the list is for, when it isn't a parcel (a parcel's block reads as before).
  function renderHeader() {
    block.description = subject && !subject.isParcel ? fillText(T.HEADER, { subject: subjectText(subject) }) : "";
    help.textContent = subject && !subject.isParcel ? T.HELP_FEATURE : T.HELP_PARCEL;
  }

  // ---- the plans for the selected feature
  let data = null, loadError = "", abort = null, timer = 0, showSuperseded = false, editHandler = null;
  const dateText = (ms) => (Number.isFinite(ms) ? new Date(ms).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : "");
  const mapTools = async () => {
    if (!onMap) {
      // inside Records > Plans when the Plans map layer is there (section 65)
      onMap = await createPlansOnMap({ mapEl, plansLayer: plans.state.layer, group: plansMap?.layers?.proxy ?? null });
      onMap.onChange(() => {
        // a plan shown (and visible) on the map loses its own highlight close in (section 65)
        plansMap?.setShown?.(onMap.list().filter((x) => x.layer.visible).map((x) => planKey(x.plan, F)));
        syncHeading();
        renderList();
        renderLists();
      });
    }
    return onMap;
  };
  const say = (text) => { loadError = text; renderList(); };

  // Delete a plan: every record of it (a plan in pieces is one plan), in one all-or-nothing request, after asking.
  async function remove(plan) {
    const ids = (plan.pieces?.length ? plan.pieces : [plan]).map((p) => p.objectId);
    const name = plan.attributes[F.NAME] || "this plan";
    const ask = ids.length > 1 ? `Delete the whole plan "${name}" (${ids.length} pieces)? Its ${ids.length} records and their files are removed from the Plans layer.` : `Delete the plan "${name}"? Its record and files are removed from the Plans layer.`;
    if (!window.confirm(ask)) return;
    try {
      if (onMap?.isShown(plan.objectId)) onMap.hide(plan.objectId);
      await (await createLayerStore(plans.state.layer)).edit({ deletes: ids });
      plans.bump();
    } catch (err) {
      console.warn("Couldn't delete the plan:", err?.message ?? String(err)); // the message only: an edit's error carries its attributes (section 85's audit)
      say(`Couldn't delete that plan: ${err.message ?? err}`);
    }
  }

  // ---- plan links (section 64): "Link to selection" and "Remove links" in a row's menu, a "Not linked" chip
  const LT = PLANS.LINKS.TEXT;
  const linksOn = () => !!links && !!plans.state.links;
  // every record of a plan, read again (a group's pieces can be missing from a list), then one all-or-nothing update
  // of the link fields only
  async function writeLinks(plan, attributes) {
    const layer = plans.state.layer, oid = layer.objectIdField;
    const gid = F.GROUP_ID ? plan.attributes[F.GROUP_ID] : null;
    const where = gid ? groupWhere(F, gid) : `${oid} = ${Number(plan.objectId)}`;
    const { features } = await layer.queryFeatures({ where, outFields: [oid], returnGeometry: false });
    const ids = features.map((f) => f.attributes[oid]);
    if (!ids.length) throw new Error("The plan's records couldn't be read again.");
    await (await createLayerStore(layer)).edit({ updates: ids.map((objectId) => ({ objectId, attributes })) });
    plans.bump();
  }
  async function linkToSelection(plan) {
    const name = plan.attributes[F.NAME] || "this plan";
    try {
      const res = await links.fromSelection();
      if (res.reason) { say(res.reason); return; }
      const enc = links.encode(res.sourceKey, res.items);
      if (enc.error || !enc.value) { say(enc.error || LT.NOTHING_TO_LINK); return; }
      if (!window.confirm(LT.CONFIRM_LINK(name, linkWhat(res.items, links.source(res.sourceKey))))) return;
      await writeLinks(plan, linkAttributes({ sourceKey: res.sourceKey, value: enc.value, label: enc.label }, F));
    } catch (err) {
      console.warn("Couldn't link the plan:", err?.message ?? String(err)); // the message only: an edit's error carries its attributes (section 85's audit)
      say(LT.SAVE_FAILED(err?.message ?? err));
    }
  }
  async function removeLinks(plan) {
    if (!window.confirm(LT.CONFIRM_REMOVE(plan.attributes[F.NAME] || "this plan"))) return;
    try { await writeLinks(plan, linkAttributes(null, F)); } catch (err) { console.warn("Couldn't remove the plan's links:", err?.message ?? String(err)); /* the message only (section 85's audit) */ say(LT.SAVE_FAILED(err?.message ?? err)); }
  }
  // the row's menu (rowModel's actions after Copy path): Link to selection, Remove links, Edit, Delete; or nothing
  function rowMenu(plan, acts) {
    const MENU = { link: [LT.LINK_TO_SELECTION, "link", linkToSelection], unlink: [LT.REMOVE_LINKS, "unlink", removeLinks],
      edit: ["Edit", "pencil", (p) => editHandler?.(p)], delete: ["Delete", "trash", remove] };
    const items = acts.filter((x) => MENU[x]).map((x) => { const [label, icon, fn] = MENU[x]; return h("calcite-dropdown-item", { iconStart: icon, oncalciteDropdownItemSelect: () => fn(plan) }, label); });
    if (!items.length) return null;
    const btn = h("calcite-action", { icon: "ellipsis", scale: "s", text: BT.MORE, label: BT.MORE });
    const menu = h("calcite-dropdown", { scale: "s", placement: "bottom-end", overlayPositioning: "fixed", referenceElement: btn, widthScale: "m" },
      h("calcite-dropdown-group", { selectionMode: "none" }, ...items));
    return h("span", { class: "plan-row-menu" }, btn, menu);
  }
  // the linked label, or a "Not linked" chip so the remaining backfill shows; then the row's marks (On the map)
  function linkLine(plan, marks = null) {
    const l = planLinks(plan.attributes, F);
    const link = !linksOn() ? null : l.sourceKey ? [h("calcite-icon", { icon: "link", scale: "s" }), h("span", { class: "plan-note" }, l.label ?? LT.COUNT(l.ids.length, links.source(l.sourceKey)))]
      : [h("calcite-chip", { scale: "s", kind: "neutral", appearance: "outline-fill", class: "plan-unlinked" }, LT.NOT_LINKED)];
    if (!link && !marks) return null;
    return h("div", { class: "plan-row-link" }, ...(link ?? []), marks);
  }

  // One row for This feature, Recent and Featured (plansBlockLogic.rowModel): the name (a star when featured), the meta
  // line (type, date, pieces, accuracy, and in This feature the search's detail), the link label or a "Not linked" chip,
  // "On the map" when shown, the server path; Show on map (or Hide), Zoom to, Copy path; the menu: Link to selection,
  // Remove links (accounts that can change plans), and in This feature Edit and Delete. Hover lights the plan on the map.
  function row(plan, quiet, tab = "feature") {
    const a = plan.attributes;
    const shown = !!onMap?.isShown(plan.objectId);
    const m = rowModel(plan, { tab, rights: { canEdit: plans.state.canEdit && !!editHandler, canDelete: plans.state.canDelete, canLink: !!access?.canLink }, linksOn: linksOn(), onMap: shown, date: dateText, F });
    const detail = tab === "feature" ? plan.detail ?? (Number.isFinite(plan.share) ? coverageText(plan.share) : "") : "";
    const meta = [a[F.TYPE], m.date, m.pieces ? `${m.pieces} pieces` : "", ACCURACY[a[F.ACCURACY_CLASS]], detail, a[F.STATUS] === "superseded" ? "superseded" : ""].filter(Boolean).join(" · ");
    const showBtn = h("calcite-button", { scale: "s", appearance: "transparent", iconStart: shown ? "view-hide" : "view-visible",
      onclick: async () => { try { shown ? onMap.hide(plan.objectId) : await (await mapTools()).show(await wholePlan(plan)); } catch (err) { console.warn("Couldn't show the plan:", err); say(`Couldn't show that plan: ${err.message ?? err}`); } renderList(); renderLists(); } }, shown ? "Hide" : "Show on map");
    const zoomBtn = h("calcite-button", { scale: "s", appearance: "transparent", iconStart: "zoom-to-object", onclick: () => zoomTo(plan) }, BT.ZOOM);
    const opacity = shown ? planOpacity(onMap.layerOf(plan.objectId)) : null;
    const name = h("div", { class: "plan-row-name" }, m.star ? h("calcite-icon", { icon: "star-f", scale: "s", class: "plan-star", title: BT.FEATURED_MARK }) : null, a[F.NAME]);
    const marks = m.onMap ? h("calcite-chip", { scale: "s", kind: "brand", appearance: "outline-fill", class: "plan-on-map" }, BT.ON_MAP_MARK) : null;
    const el = h("div", { class: `plan-row${quiet ? " quiet" : ""}` }, name, h("div", { class: "plan-note" }, meta), linkLine(plan, marks), serverPath(a),
      h("div", { class: "plan-row-actions" }, showBtn, zoomBtn, rowMenu(plan, m.actions)), opacity);
    el.addEventListener("mouseenter", () => plansMap?.light(planKey(plan, F)));
    el.addEventListener("mouseleave", () => plansMap?.light(null));
    return el;
  }

  // Where the full PDF is on the local server, with a Copy path button (a browser won't open a local path from the web
  // page: Chrome and Edge block it). Nothing when the record has none, or the layer doesn't have the field yet.
  function serverPath(a) {
    const path = serverLocationOf(a, F);
    if (!path) return null;
    let timer;
    const copy = h("calcite-button", { scale: "s", appearance: "transparent", iconStart: "copy", label: "Copy the server location",
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(path);
          copy.iconStart = "check";
          copy.textContent = "Copied";
          clearTimeout(timer);
          timer = setTimeout(() => { copy.iconStart = "copy"; copy.textContent = "Copy path"; }, 1500);
        } catch (err) {
          console.warn("Couldn't copy the path:", err);
          say("Couldn't copy the path. Select it and copy it instead.");
        }
      } }, "Copy path");
    return h("div", { class: "plan-row-path" }, h("span", { class: "plan-note", title: path }, path), copy);
  }

  // A shown plan's opacity: 10% steps, reset to PLAN.OPACITY (Hide is the way to 0).
  const planOpacity = (layer, disabled = false) => opacityControl({ label: "Opacity", value: layer.opacity, initial: PLAN.OPACITY, min: 0.1, disabled, onInput: (v) => { layer.opacity = v; } }).el;

  // ---- the plans on the map: show or hide, opacity, zoom, remove from the map, and the server path
  function mapRow({ objectId, plan, layer, on }) {
    const a = plan.attributes;
    const meta = [a[F.TYPE], dateText(a[F.DATE]), plan.pieceCount > 1 ? `${plan.pieceCount} pieces` : "", ACCURACY[a[F.ACCURACY_CLASS]]].filter(Boolean).join(" · ");
    const visible = on; // the plan's own switch (its Layers checkbox), whether or not "Plans" is on
    const toggle = h("calcite-button", { scale: "s", appearance: "transparent", iconStart: visible ? "view-hide" : "view-visible", onclick: () => onMap.setVisible(objectId, !visible) }, visible ? "Hide" : "Show");
    const zoomBtn = h("calcite-button", { scale: "s", appearance: "transparent", iconStart: "zoom-to-object", onclick: () => onMap.zoom(plan).catch((err) => console.warn(err)) }, "Zoom");
    const removeBtn = h("calcite-button", { scale: "s", appearance: "transparent", iconStart: "x", onclick: () => onMap.hide(objectId) }, "Remove from map");
    const opacity = planOpacity(layer, !visible);
    return h("div", { class: "plan-row" }, h("div", { class: "plan-row-name" }, a[F.NAME]), meta ? h("div", { class: "plan-note" }, meta) : null, serverPath(a),
      h("div", { class: "plan-row-actions" }, toggle, zoomBtn, removeBtn), opacity);
  }
  // On the map: today's list (Show/Hide, opacity, Zoom, Remove from map, Copy path); empty, one line (the block stays)
  function renderOnMap() {
    const list = onMap?.list() ?? [];
    // "Plans" off hides the shown plans too (they are its children): say so, with a way to switch it on
    const proxy = plansMap?.layers?.proxy;
    if (list.length && proxy && !proxy.visible) {
      onMapHost.replaceChildren(h("div", { class: "plan-note" }, BT.PLANS_OFF, " ",
        h("button", { type: "button", class: "table-link", onclick: () => { if (layerList?.switchLayer) layerList.switchLayer(proxy, true); else proxy.visible = true; } }, BT.TURN_ON)));
      return;
    }
    if (!list.length) { onMapHost.replaceChildren(h("div", { class: "plan-note" }, BT.EMPTY_ON_MAP)); return; }
    onMapHost.replaceChildren(...list.map(mapRow));
  }

  function renderList() {
    listHost.replaceChildren();
    // the Georeference plan PDF button needs a selected feature
    georeference.hidden = help.hidden = !subject;
    renderOnMap();
    renderTabs();
    if (plans.state.status !== "ready" || !subject) return;
    if (loadError) listHost.append(h("div", { class: "plan-note ws-note-bad" }, loadError));
    if (!data) { if (!loadError) listHost.append(h("div", { class: "plan-note" }, "Looking for plans…")); return; }
    const g = groupPlans(data, { min: PLANS.COVER_MIN, F, showSuperseded });
    listHost.append(h("div", { class: "plan-note", id: "plans-summary" }, blockSummary({ on: g.on.length, neighbors: g.neighbors.length }, subject.isParcel ? "parcel" : "feature")));
    if (g.on.length) listHost.append(h("div", { class: "plans-group-title" }, data.groupTitle ?? (subject.isParcel ? T.ON_PARCEL : T.ON_FEATURE)), ...g.on.map((p) => row(p, false)));
    if (g.neighbors.length) listHost.append(h("div", { class: "plans-group-title quiet" }, T.NEIGHBORING), ...g.neighbors.map((p) => row(p, true)));
    if (data.overflow) listHost.append(h("div", { class: "plan-note" }, fillText(T.OVERFLOW, { n: subject.isParcel ? PLANS.LIST_MAX : PLANS.SEARCH.MAX_PLANS })));
    if (data.some((p) => p.attributes[F.STATUS] === "superseded")) {
      listHost.append(h("calcite-label", { layout: "inline", scale: "s" }, h("calcite-switch", { checked: showSuperseded, oncalciteSwitchChange: (e) => { showSuperseded = e.target.checked; renderList(); } }), "Show superseded"));
    }
    const counted = groupPlans(data, { min: PLANS.COVER_MIN, F }); // superseded plans never count
    parcelButton?.setLabel(buttonLabel(counted.on.length));
  }

  // timed and tagged for the performance measurer (section 67; nothing while it is off)
  function refresh() { return perf.tag("plans-count", () => perf.time("plans-count", () => refreshNow())); }
  async function refreshNow() {
    abort?.abort();
    loadError = "";
    const asked = subjectNow();
    if (plans.state.status !== "ready" || !asked) { data = null; parcelButton?.setLabel("Plans"); renderList(); return; }
    const controller = (abort = new AbortController());
    try {
      const link = await linkFor(asked, controller.signal);
      const list = await plansForSubject({ plansLayer: plans.state.layer, parcelLayer: parcel, subject: asked, link, signal: controller.signal });
      // a newer selection (paging through hits quickly) owns the list now
      if (controller.signal.aborted || subjectNow()?.key !== asked.key) return;
      data = list;
    } catch (err) {
      if (err?.name === "AbortError" || controller.signal.aborted) return;
      console.warn("Couldn't read the plans for this feature:", err);
      data = null;
      loadError = fillText(T.LOAD_ERROR, { noun: asked.isParcel ? "parcel" : "feature", message: err.message ?? err });
    }
    renderList();
  }
  // How the selected feature's plans are found (section 64): parcels and developments by their links (the feature's ID
  // read from its layer); anything else, or links off, by footprint as before (null).
  async function linkFor(subject, signal) {
    if (!linksOn()) return null;
    const key = links.keyOf(subject.isParcel ? parcel : subject.layer);
    const mode = planSearchMode(key);
    if (mode.mode === "footprint") return null;
    const [feature] = await links.readFeatures(key, [subject.oid], { signal });
    return feature?.id ? { ...mode, sourceKey: key, id: feature.id } : null;
  }
  // The list and the button's count follow the selection, 300 ms after it settles (as What's in this parcel does).
  function schedule() { clearTimeout(timer); timer = setTimeout(refresh, 300); }
  let parcelButton = null;

  // Load the layer when the block opens or a feature is selected (not at app start).
  const load = () => plans.ensure();
  // the block's own heading opens the last tab used; the panel's Plans button This feature (onOpened, just after)
  let viaButton = false;
  block.addEventListener("calciteBlockExpand", (e) => {
    if (e.target !== block) return;
    load();
    setTimeout(() => { if (!viaButton) setTab(openTab({ via: "heading", selection: !!subject, lastTab: readTab() })); viaButton = false; }, 0);
  });
  panel.onSelectionChange(() => {
    abort?.abort(); // an older search never lands on the new selection
    subject = subjectNow();
    data = null;
    loadError = "";
    if (subject) load();
    if (!subject && tab === "feature") setTab("recent"); // the This feature tab goes with the selection
    renderHeader();
    renderList();
    schedule();
  });

  parcelButton = actions.addBlockAction({
    id: "parcel-plans-button", label: "Plans", icon: "file-text", block, scope: "feature",
    when: (selection) => plansOffered(searchSubject(selection, { titleFields: PARCEL_PANEL.TITLE_FIELDS }), PLANS.EXCLUDE_TITLES),
    onOpened: () => { viaButton = true; setTab(openTab({ via: "button", selection: !!subject })); georeference.setFocus?.(); },
  });

  // ---- the tabs (section 64)
  let tab = "recent";
  const readTab = () => { try { return localStorage.getItem(PLANS.BLOCK.TAB_KEY); } catch { return null; } };
  function renderTabs() {
    const want = tabsFor({ selection: !!subject });
    featureTabs.hidden = !want.includes("feature");
    // This feature reads as the feature's own label ("12-345-,678-,0000-", "Main St") across the whole row; only CSS cuts
    // it, with an ellipsis, when it truly doesn't fit (section 66: no character limit); the full label as its tooltip
    const item = featureTabs.querySelector("calcite-segmented-control-item");
    const text = subject ? subject.label || TAB_LABELS.feature : TAB_LABELS.feature;
    item.replaceChildren(h("span", { class: "plans-tab-label" }, text));
    item.title = subject ? `${TAB_LABELS.feature}: ${subject.label}` : TAB_LABELS.feature;
    for (const i of mainTabs.querySelectorAll("calcite-segmented-control-item")) if (i.value === tab) i.checked = true;
    featureTabs.classList.toggle("inactive", tab !== "feature");
    mainTabs.classList.toggle("inactive", tab === "feature");
    for (const [t, el] of Object.entries(panes)) el.hidden = t !== tab;
    allBar.hidden = tab !== "recent";
  }
  function setTab(next, { remember = false } = {}) {
    if (!tabsFor({ selection: !!subject }).includes(next)) next = "recent";
    tab = next;
    if (remember) { try { localStorage.setItem(PLANS.BLOCK.TAB_KEY, next); } catch { /* this visit only */ } }
    renderTabs();
    if (next === "recent" || next === "featured") loadList(next);
    if (next === "recent") plans.ensure().then(() => loadTypes());
  }
  // the heading: "Plans", and how many are on the map
  function syncHeading() {
    const n = onMap?.count() ?? 0;
    block.heading = n ? `${BT.HEADING} · ${BT.HEADING_ON_MAP(n)}` : BT.HEADING;
  }

  // ---- Recent and Featured: one query each (non-superseded records, the creator date descending; or spotlight = 1
  // with the rest of each group), grouped into plans here; PAGE_SIZE at a time with "Show older". Read when the tab
  // opens and after any plan change (plans.version); a newer read wins.
  const lists = { recent: { data: null, version: -1, shown: PLANS.BLOCK.PAGE_SIZE, error: "", seq: 0 }, featured: { data: null, version: -1, shown: PLANS.BLOCK.PAGE_SIZE, error: "", seq: 0 } };
  let warnedSpotlight = false;
  async function loadList(which, { force = false } = {}) {
    const L = lists[which];
    if (plans.state.status !== "ready") { await plans.ensure(); if (plans.state.status !== "ready") { renderLists(); return; } }
    if (!force && L.version === plans.state.version && L.data) { renderLists(); return; }
    const mine = ++L.seq;
    L.error = "";
    renderLists();
    try {
      const layer = plans.state.layer, created = plans.state.edit?.creationDateField ?? null;
      const SR = await $arcgis.import("@arcgis/core/geometry/SpatialReference.js");
      const workSR = new SR({ wkid: GEOREF.WORKING_WKID });
      const notSuperseded = `(${F.STATUS} IS NULL OR ${F.STATUS} <> ${quote("superseded")})`;
      let records;
      if (which === "featured") {
        if (!plans.state.spotlight) { if (!warnedSpotlight) { console.info(BT.FEATURED_OFF_CONSOLE); warnedSpotlight = true; } L.data = []; L.off = true; L.version = plans.state.version; renderLists(); return; }
        const { features } = await layer.queryFeatures({ where: `${F.SPOTLIGHT} = 1 AND ${notSuperseded}`, outFields: ["*"], returnGeometry: true, outSpatialReference: workSR, num: PLANS.BLOCK.READ_MAX });
        const more = F.GROUP_ID && layer.fieldsIndex?.has(F.GROUP_ID) ? groupsWhere(F, features.map((f) => f.attributes[F.GROUP_ID])) : null;
        const rest = more ? (await layer.queryFeatures({ where: more, outFields: ["*"], returnGeometry: true, outSpatialReference: workSR })).features : [];
        const seen = new Set(features.map((f) => f.attributes[layer.objectIdField]));
        records = [...features, ...rest.filter((f) => !seen.has(f.attributes[layer.objectIdField]))];
      } else {
        const order = created ? [`${created} DESC`] : F.DATE ? [`${F.DATE} DESC`] : undefined;
        ({ features: records } = await layer.queryFeatures({ where: notSuperseded, outFields: ["*"], returnGeometry: true, outSpatialReference: workSR, num: PLANS.BLOCK.READ_MAX, ...(order ? { orderByFields: order } : {}) }));
      }
      if (mine !== L.seq) return;
      const recs = records.map((f) => ({ objectId: f.attributes[layer.objectIdField], attributes: f.attributes, geometry: f.geometry }));
      const groups = (which === "featured" ? featuredPlans : recentPlans)(recs, { F, createdField: created });
      const [unionOperator] = await $arcgis.import(["@arcgis/core/geometry/operators/unionOperator.js"]);
      const byKey = new Map(collectPlans(recs, F, { union: (gs) => unionOperator.executeMany(gs), cover: () => ({ group: "on", detail: "" }) }).map((p) => [planKey(p, F), p]));
      L.data = groups.map((g) => byKey.get(g.key)).filter(Boolean);
      L.off = false;
      L.version = plans.state.version;
    } catch (err) {
      if (mine !== L.seq) return;
      console.warn("Couldn't read the plans:", err);
      L.error = BT.FAILED(err?.message ?? err);
    }
    renderLists();
  }
  function renderLists() {
    for (const which of ["recent", "featured"]) {
      const L = lists[which], host = which === "recent" ? recentHost : featuredHost;
      if (L.error) { host.replaceChildren(h("div", { class: "plan-note ws-note-bad" }, L.error)); continue; }
      if (!L.data) { host.replaceChildren(h("div", { class: "plan-note" }, BT.LOADING)); continue; }
      if (!L.data.length) { host.replaceChildren(h("div", { class: "plan-note" }, which === "recent" ? BT.EMPTY_RECENT : L.off ? BT.FEATURED_OFF : BT.EMPTY_FEATURED)); continue; }
      // All: its Type and search, the count ("8 of 22 plans"), and "No plans match." with Clear filters
      const on = which === "recent" && filtersOn(allFilter);
      const data = which === "recent" ? filterPlans(L.data, allFilter) : L.data;
      const head = which === "recent" ? (allCount.textContent = countLine(data.length, L.data.length, on), allCount) : null;
      if (!data.length) {
        fill(host, head, h("div", { class: "plan-note" }, BT.NO_MATCH, " ", h("button", { type: "button", class: "table-link", onclick: clearAllFilters }, BT.CLEAR_FILTERS)));
        continue;
      }
      const page = pageOf(data, L.shown);
      fill(host, head, ...page.items.map((p) => row(p, false, which)),
        page.more ? h("calcite-button", { appearance: "outline", scale: "s", width: "full", class: "plans-more", onclick: () => { L.shown = page.next; renderLists(); } }, BT.SHOW_OLDER) : null);
    }
  }
  plans.onChange(() => { if (block.expanded && (tab === "recent" || tab === "featured")) loadList(tab); if (block.expanded && tab === "recent") loadTypes(); });

  // A plan's records read whole (Show on map needs every piece's world file and size); the row's own when complete.
  async function wholePlan(plan) {
    if (plan.attributes?.[F.WORLD_FILE] !== undefined && (plan.pieces ?? []).every((r) => r.attributes?.[F.WORLD_FILE] !== undefined)) return plan;
    const layer = plans.state.layer, oid = layer.objectIdField;
    const gid = F.GROUP_ID ? plan.attributes[F.GROUP_ID] : null;
    const { features } = await layer.queryFeatures({ where: gid ? groupWhere(F, gid) : `${oid} = ${Number(plan.objectId)}`, outFields: ["*"], returnGeometry: true });
    const [unionOperator] = await $arcgis.import(["@arcgis/core/geometry/operators/unionOperator.js"]);
    const recs = features.map((f) => ({ objectId: f.attributes[oid], attributes: f.attributes, geometry: f.geometry }));
    return collectPlans(recs, F, { union: (gs) => unionOperator.executeMany(gs), cover: () => ({ group: "on", detail: "" }) })[0] ?? plan;
  }

  // Zoom to: the plan's linked features (parcels, a development, road segments), else its footprint's extent (never
  // drawn), expanded PLANS.BLOCK.ZOOM_EXPAND.
  async function zoomTo(plan) {
    try {
      const [projectOperator, unionOperator] = await $arcgis.import(["@arcgis/core/geometry/operators/projectOperator.js", "@arcgis/core/geometry/operators/unionOperator.js"]);
      if (!projectOperator.isLoaded()) await projectOperator.load();
      const view = mapEl.view;
      let extent = null;
      const p = linksOn() && linkData ? (await linkData.get()).plans.get(planKey(plan, F)) : null;
      if (p) {
        const layer = links.layerFor(p.sourceKey), src = links.source(p.sourceKey);
        const field = (layer?.fields ?? []).find((f) => f.name.toLowerCase() === String(src?.idField).toLowerCase())?.name;
        if (layer && field) {
          const ids = p.ids.map((id) => (src.gid ? `{${id}}` : id));
          const { features } = await layer.queryFeatures({ where: `${field} IN (${ids.map(quote).join(", ")})`, returnGeometry: true, outFields: [], outSpatialReference: view.spatialReference });
          const g = features.map((f) => f.geometry).filter(Boolean);
          if (g.length) extent = (g.length > 1 ? unionOperator.executeMany(g) : g[0]).extent;
        }
      }
      if (!extent) extent = (plan.geometry ?? (await wholePlan(plan)).geometry)?.extent ?? null;
      if (!extent) return;
      const e = extent.spatialReference?.wkid === view.spatialReference.wkid ? extent : projectOperator.execute(extent, view.spatialReference);
      await mapEl.goTo(e.clone().expand(PLANS.BLOCK.ZOOM_EXPAND));
    } catch (err) {
      if (err?.name !== "AbortError") console.warn("Couldn't zoom to the plan:", err);
    }
  }

  // the user's rights arrive after the block is drawn (the portal user is read once): draw the rows again
  access?.onChange(() => { renderList(); renderLists(); });
  render();
  renderHeader();
  renderTabs();
  syncHeading();
  block.hidden = false;
  return {
    block, list: listHost,
    get subject() { return subject; },
    get tab() { return tab; },
    setTab: (t) => setTab(t, { remember: true }),
    // the Plans map layer (section 64): row hover lights its plan
    setLayerList(ll) { layerList = ll; },
    setPlansMap(pm) {
      plansMap = pm;
      // the On the map tab follows "Plans" being switched on or off
      const proxy = pm?.layers?.proxy;
      if (proxy) $arcgis.import("@arcgis/core/core/reactiveUtils.js").then((ru) => ru.watch(() => proxy.visible, () => renderOnMap()));
    },
    lists,
    // The workspace registers itself here; the button stays disabled until it does.
    onGeoreference(cb) {
      handler = cb;
      render();
    },
    // The workspace registers how a plan is reopened for editing.
    onEdit(cb) { editHandler = cb; renderList(); },
  };
}

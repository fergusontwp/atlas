// the performance measurer first (section 67): with ?perf=1 its "script-start" mark is the earliest; off, it does nothing
import { perf, watchFirstDraw, watchStartup, watchStartupIdle } from "./perf.js";
import { ACTIVITY_SEARCH, CONFIG, REQUESTS } from "./config.js";
import { setupAuth } from "./auth.js";
import { setStatus, fillInventory, disableSymbology, signedInUser } from "./ui.js";
import { setupMapControls } from "./controls.js";
import { setupParcelPanel } from "./panel.js";
import { setupParcelActions } from "./parcelActions.js";
import { setupLayerList } from "./layers.js";
import { setupStyles } from "./styles.js";
import { setupLabels } from "./labels.js";
import { setupFilter } from "./filter.js";
import { createLayerSet } from "./layerPicker.js";
import { canOpenTable } from "./layerTools.js";
import { setupSearch } from "./search.js";
import { setupWhatsHere } from "./whatsHere.js";
import { setupPlansLayer } from "./plansLayer.js";
import { setupPlansBlock } from "./plansBlock.js";
import { setupWorkspace } from "./workspace.js";
import { createLinkSources } from "./planLinkSources.js";
import { createPlanLinkData } from "./planLinkData.js";
import { addPlansMapLayers, setupPlansMap } from "./plansMap.js";
import { setupMeasure } from "./measure.js";
import { setupPrintBlock } from "./printBlock.js";
import { setupPrintEditor } from "./printEditor.js";
import { setupBasemap } from "./basemap.js";
import { revealSidebar, setupSidebar } from "./sidebar.js";
import { setupSelectionOutline } from "./selectionOutline.js";
import { createSelection } from "./selection.js";
import { setupSelectionDraw } from "./selectionDraw.js";
import { setupMapSelect } from "./mapSelect.js";
import { setupSelectionChip } from "./selectionChip.js";
import { setupSelectionLifecycle } from "./selectionLifecycle.js";
import { addNotesMapLayers, setupNotesMap } from "./notesMap.js";
import { setupHighlightColor } from "./highlightColor.js";
import { setupPointInfo } from "./pointInfo.js";
import { setupRoadSearch } from "./roadSearch.js";
import { setupLocationSearch } from "./locationSearch.js";
import { setupNotesLayer } from "./notesLayer.js";
import { setupEmailInbox } from "./emailInbox.js";
import { createEmailFile } from "./emailFile.js";
import { setupNotes } from "./notes.js";
import { setupAttributeTable } from "./attributeTable.js";
import { setupFollowups } from "./followups.js";
import { setupRequests } from "./requests.js";
import { createLogFilters } from "./logFilters.js";
import { createUserAccess } from "./userAccess.js";
import { setupTheme } from "./theme.js";
import { portalUserForMenu, setupUserMenu } from "./userMenu.js";
import { setupSignOut } from "./signOut.js";
import { setupAbout } from "./about.js";
import { prefetchStartupSdk } from "./sdkPrefetch.js";

function withTimeout(promise, ms, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms)),
  ]);
}

// Light, Dark or Match system (section 59): first, so everything below is built in the right mode
const theme = setupTheme();
// The header's user button and menu (section 59), set up now so its Esc listener comes before the app's own
const userMenu = setupUserMenu({ theme });
setupAbout({ menu: userMenu });

async function main() {
  if (CONFIG.WEBMAP_ITEM_ID.startsWith("PASTE")) {
    setStatus("warning", "No web map set", "Add your web map item ID to config.js, then reload.");
    return;
  }

  await customElements.whenDefined("arcgis-map");
  perf.mark("sdk-ready");
  const esriId = await setupAuth();
  perf.mark("signed-in");

  // Create the map component here so auth is registered before the map loads.
  const mapEl = document.createElement("arcgis-map");
  mapEl.itemId = CONFIG.WEBMAP_ITEM_ID;
  mapEl.popupDisabled = true;
  document.getElementById("map-host").append(mapEl);
  watchStartup(mapEl);

  await withTimeout(
    mapEl.viewOnReady(),
    CONFIG.READY_TIMEOUT_MS,
    "The map didn't become ready. Check the item ID and that the map is shared with you.",
  );

  perf.mark("view-ready");
  // the SDK modules the setup steps below import, fetched now in parallel instead of one step at a time (section 68)
  prefetchStartupSdk();
  const map = mapEl.map;
  perf.attach({ map, view: mapEl.view });
  const mapTitle = map.portalItem?.title ?? "Untitled web map";

  const layers = map.allLayers.toArray();
  const tables = map.tables?.toArray() ?? [];
  await Promise.allSettled([...layers, ...tables].map((l) => l.load()));
  perf.mark("layers-loaded");
  watchFirstDraw(mapEl.view);
  // The Plans and Notes layers (not in the web map, loaded by item ID) start loading now, beside the setup steps, rather
  // than when the plans' map and the badges first ask near the end of them (section 68): their item, service and layer
  // reads were a chain of their own after every setup step, before the Records layers could draw.
  const plansLayer = setupPlansLayer();
  const notesLayer = setupNotesLayer();
  plansLayer.ensure();
  notesLayer.ensure();

  const parcel = layers.find((l) => l.title === CONFIG.PARCEL_LAYER_TITLE);
  fillInventory(
    layers,
    tables,
    `"${mapTitle}": ${layers.length} layers, ${tables.length} tables. Parcel layer ${parcel ? "found" : "NOT found"}.`,
  );
  if (!parcel) {
    setStatus(
      "warning",
      "Parcel layer not found",
      `Loaded "${mapTitle}", but no layer is titled "${CONFIG.PARCEL_LAYER_TITLE}". Check PARCEL_LAYER_TITLE in config.js. Open the app with ?debug=1 to list every layer title.`,
    );
  }

  // what the signed-in user may do (section 69: only administrators link plans); no rights until the portal user is read
  const access = createUserAccess();
  // the signed-in user in the header's button (its full name and picture from the portal; the username until then)
  if (signedInUser(esriId)) {
    userMenu.setUser({ username: signedInUser(esriId) });
    portalUserForMenu().then((u) => { if (u) { userMenu.setUser(u); access.setUser(u); } });
  }

  setupMapControls(mapEl);
  // the app's one selection (section 61): the map, the table, the panel and the drawing read and change it
  const selection = createSelection(mapEl.map);
  const panel = await setupParcelPanel(mapEl, parcel, { selection });
  perf.mark("setup:panel");
  const mapSelect = setupMapSelect({ mapEl, panel, selection });
  const actions = setupParcelActions(panel);
  // the notes and contacts badges' layers (section 62), before the Layers list fixes the remembered layers
  const notesMapLayers = await addNotesMapLayers(mapEl);
  // the Plans map layer's entry in Records and its drawing layers (section 64), also before the Layers list
  const plansMapLayers = await addPlansMapLayers(mapEl, notesMapLayers?.group ?? null);
  const layerList = await setupLayerList(mapEl, parcel, panel);
  perf.mark("setup:layer-list");
  if (parcel) await setupStyles(mapEl, parcel);
  else disableSymbology();
  perf.mark("setup:styles");
  // the layers the Labels and Filter blocks offer (section 88): every layer that can open a table, but the Notes, Plans
  // and Citizen Requests layers and LAYER_LIST.HIDE titles; each block has its own picker over this one set
  const { watch: watchReactive } = await $arcgis.import("@arcgis/core/core/reactiveUtils.js");
  const layerTools = createLayerSet({ map, parcel, keyOf: selection.keyOf, tableEligible: (l) => canOpenTable(l, panel.selectable), watch: watchReactive,
    show: (l) => (layerList?.switchLayer ? layerList.switchLayer(l, true) : (l.visible = true)) }); // the picker's Show: remembered as a Layers click
  const labels = (await setupLabels(mapEl, parcel ?? null, panel, { layers: layerTools })) ?? undefined;
  perf.mark("setup:labels");
  const filter = (await setupFilter(mapEl, parcel ?? null, { selectedObjectId: panel.selectedObjectId, layers: layerTools })) ?? undefined; // the selection follows a filter itself (selectionLifecycle.js)
  const search = parcel ? await setupSearch(mapEl, parcel, panel) : undefined;
  perf.mark("setup:search");
  let outline; // the selection is always an outline (selectionOutline.js), never the SDK's fill highlight
  const here = parcel ? await setupWhatsHere(mapEl, parcel, panel, actions) : undefined;
  perf.mark("setup:whats-here");
  // which layers plans link to (section 64): parcels, developments, roads (Road search's layer, set below)
  const planLinkSources = parcel ? createLinkSources({ mapEl, parcel, selection }) : null;
  // the linked plans, read once and kept until a plan changes (sections 64, 65)
  const planLinkData = planLinkSources ? createPlanLinkData({ plans: plansLayer }) : null;
  const plans = parcel ? setupPlansBlock(parcel, panel, actions, plansLayer, mapEl, { links: planLinkSources, linkData: planLinkData, access }) : undefined;
  perf.mark("setup:plans-block");
  const measure = await setupMeasure(mapEl, panel, { parcel, outline: () => outline, roadLayer: () => roadSearch?.road ?? null, obstacles: () => labels?.edges?.layer ?? null });
  perf.mark("setup:measure");
  const print = await setupPrintBlock(mapEl);
  perf.mark("setup:print");
  const printEditor = setupPrintEditor({ mapEl, panel, print, measure, parcel });
  await setupBasemap(mapEl);
  perf.mark("setup:basemap");
  const georef = parcel ? setupWorkspace({ mapEl, parcel, panel, plans: plansLayer, plansBlock: plans, measure, print, links: planLinkSources, access }) : undefined;
  if (parcel) outline = await setupSelectionOutline({ mapEl, parcel, panel });
  perf.mark("setup:outline");
  await setupSelectionDraw({ mapEl, selection });
  const selectionChip = setupSelectionChip({ mapEl, selection, panel });
  await setupSelectionLifecycle({ mapEl, selection, panel });
  setupHighlightColor();
  // "What's here?" on a right-click (after the panel, whose map-click suspension it follows)
  const pointInfo = await setupPointInfo({ mapEl, parcel, panel, filter });
  perf.mark("setup:point-info");
  const roadSearch = search ? await setupRoadSearch({ mapEl, search, pointInfo }) : null;
  perf.mark("setup:road-search");
  planLinkSources?.setRoadLayer(roadSearch?.road ?? null);
  const locationSearch = search ? await setupLocationSearch({ mapEl, search, parcel, pointInfo }) : null;
  // Notes for any selected feature (after Road search, whose road layer the roads source uses when its title isn't set)
  const notes = setupNotes({ mapEl, panel, actions, notesLayer, parcel, roadLayer: roadSearch?.road ?? null, pointInfo, user: () => signedInUser(esriId) });
  // The follow-ups assigned to you (contact log, section 51): a header count and the Follow-ups block
  // the Call log's filters (section 69; the Log's until section 81): the Activity block's Call log tab and the map's
  // badges follow the same ones
  const logFilters = createLogFilters();
  // the Citizen Requests layer (section 76): the Activity block's Requests tab and For you, the map filter, ?request=
  // (null without the layer)
  const requests = setupRequests({ mapEl, panel, notes, user: () => signedInUser(esriId) });
  // the Citizen Requests layer, and the Notes and Plans layers' services once loaded, leave the Labels and Filter pickers
  // (section 88: matched by service, never by title)
  layerTools.setExcluded({ keys: [selection.keyOf(requests?.layer ?? null)] });
  for (const source of [plansLayer, notesLayer]) source.ensure().then((st) => layerTools.setExcluded({ keys: [selection.keyOf(st?.layer ?? null)] })).catch(() => {});
  // filing emails (section 96; null while EMAIL.ENABLED is false): the inbox table, For you's "Emails to file", the
  // File dialog and ?inbox=
  const inbox = setupEmailInbox({ notes });
  const emailFile = inbox ? createEmailFile({ notes, notesLayer, inbox, requests, search, panel }) : null;
  notes.setEmailFile?.(emailFile); // Move email (section 96)
  notes.setEmailInbox?.(inbox); // Add email (section 100)
  const followups = setupFollowups({ notesLayer, notes, logFilters, requests, user: () => signedInUser(esriId), openParcel: search ? (id) => search.openParcel(id, { anyFilter: true }) : null,
    inbox: inbox ? { mine: () => inbox.mine(), open: (e) => emailFile.open({ gid: e.globalId }), onChange: (cb) => inbox.onChange(cb) } : null });
  let activitySearch = null; // set below, after the panels are ready
  // section 94: the request dialog's "hidden by the Requests filters" line and its Show all
  if (requests) notes.setRequestsView({ get hidden() { return requests.hiddenActive; }, showAll: () => (activitySearch?.onMap ? activitySearch.setMap(false) : followups.requestsTab?.reset()), onHiddenChange: (cb) => requests.onHiddenChange(cb) });
  // the notes and contacts badges on the map (section 62): the follow-ups' shared read, Road search's street where
  const notesMap = await setupNotesMap({ mapEl, layers: notesMapLayers, notesLayer, followups, notes, parcel, logFilters, user: () => signedInUser(esriId),
    roadLayer: roadSearch?.road ?? null, roadWhere: roadSearch?.whereFor ?? null, theme, panel, mapSelect });
  perf.mark("setup:notes-map");
  // the Activity block's Call log rows open entries the way a badge click does (section 63)
  if (notesMap) followups.setOpenEntry(notesMap.openEntry);
  layerList.setActivity?.(followups.activity);
  layerList.setLogFilters?.(logFilters);
  if (requests && REQUESTS.ENABLED) layerList.setRequests?.(requests);
  // the Filter and Labels row actions and right-click items (section 88): open that block (the sidebar keeps one open),
  // pick the layer, focus the picker; lit while the layer has a filter on the map or our labels on
  const openTool = (id, api) => (layer) => {
    const block = document.getElementById(id);
    if (!block) return;
    revealSidebar();
    block.expanded = true;
    api.pick(layer, { focus: true });
    block.scrollIntoView?.({ block: "nearest" });
  };
  layerList.setLayerTools?.({
    eligible: (layer) => !!layer && layerTools.items.some((i) => i.layer === layer),
    openFilter: filter ? openTool("filter-block", filter) : null, // null: no such block, no action or item
    openLabels: labels ? openTool("labels-block", labels) : null,
    filtered: (layer) => !!filter?.filteredOn(layer),
    labelled: (layer) => !!labels?.labelsOn(layer),
    onChange(fn) { filter?.onChange(fn); labels?.onChange(fn); layerTools.onChange(fn); },
  });
  // a selected request puts ?request=<reqid> in the address bar, as a parcel puts ?parcel= (section 85)
  if (requests && REQUESTS.ENABLED) search?.setRequestsLayer?.(requests.layer);
  // Sign out in the user menu (section 59), only when someone can be signed in
  if (signedInUser(esriId)) setupSignOut({ menu: userMenu, esriId, notes, followups, search: () => activitySearch });
  setupSidebar();
  // The attribute table under the map (section 50): "Open table" in the Layers list. Edits made through the Notes and
  // Plans layers (their own layer objects) also refresh a tab of the same service.
  const table = await setupAttributeTable({ mapEl, panel, parcel, layerList, extraLayers: () => [plansLayer.state?.layer, notesLayer.state?.layer].filter(Boolean) });
  perf.mark("setup:table");
  if (table) selectionChip.setTable(table);
  if (table) filter?.setTable?.(table); // the Filter block shows the table's part of the parcels' filter (section 78)

  // Handy for poking around in the browser console.
  // the plans' linked features on the map (section 64), once Road search has found the road layer
  const plansMap = planLinkData ? await setupPlansMap({ mapEl, layers: plansMapLayers, plans: plansLayer, links: planLinkSources, linkData: planLinkData, theme, workspace: georef, panel }) : null;
  perf.mark("setup:plans-map");
  plans?.setPlansMap?.(plansMap); // a Plans block row lights its plan on the map
  plansMap?.setBadges?.(notesMap); // a plan's dot sits beside a visible notes badge, or on its feature (section 73)
  plans?.setLayerList?.(layerList); // its "Switch it on" is remembered like a Layers checkbox
  // the Plans and Notes layers aren't in the map: the measurer names their requests too
  perf.attach({ extraLayers: () => [plansLayer.state?.layer, notesLayer.state?.layer].filter(Boolean) });
  window.viewer = { perf: perf.api, layerTools, access, requests, plansMap, plansBlock: plans, notesMap, inbox, emailFile, activity: followups.activity, get activitySearch() { return activitySearch?.api ?? null; }, selection: mapSelect.console, theme, userMenu, mapEl, map, parcel, filter, labels, search, here, measure, georef, print, printEditor, plans: plansLayer, pointInfo, roadSearch, locationSearch, notes, followups, table, get outline() { return outline; } };

  perf.mark("panels-ready");
  // the search over the notes, contacts, emails and requests (section 103): the search control's Activity mode, its results
  // over the sidebar; loaded only when it is on. Not waited for: its mode shows up when it is ready (section 104).
  const startActivitySearch = async () => {
    try {
      const { createActivitySearch } = await import("./activitySearch.js");
      activitySearch = await createActivitySearch({ mapEl, search, panel, mapSelect, notes, notesLayer, followups, requests: REQUESTS.ENABLED ? requests : null, logFilters, notesMap });
      const sidebarFree = (open) => search.setLive(!open, "georef"); // the workspace has the sidebar meanwhile
      georef?.onOpenChange?.(sidebarFree);
      if (georef?.isOpen) sidebarFree(true); // opened before this was ready
    } catch (err) { console.warn("Activity search: couldn't start:", err?.message ?? String(err)); }
    perf.mark("setup:activity-search");
  };
  if (ACTIVITY_SEARCH.ENABLED && search) startActivitySearch();
  // the Labels and Filter blocks' saved settings (revisions item 4), when the user chose to save them: now that every
  // module has read the layers' own state (the web map's expressions and labels), and before a link opens a feature
  filter?.attachPanel?.(panel);
  try { labels?.restoreSaved?.(); } catch (err) { console.warn("Labels: couldn't restore the saved settings:", err?.message ?? String(err)); }
  try { await filter?.restoreSaved?.(); } catch (err) { console.warn("Filter: couldn't restore the saved filters:", err?.message ?? String(err)); }
  watchStartupIdle(); // with ?perf=1 it also opens the HUD (perf.js, private: section 68)

  // ?entry=<GlobalID> opens that Notes entry (section 57, the follow-up email's link): its parcel selected and the
  // dialog scrolled to it. It wins over ?parcel=, which otherwise opens that parcel (after the style and everything else
  // are set up).
  // (section 82: the entry's parcel opens even when the parcel filter hides it)
  const linked = await notes.openFromUrl({ openParcel: search ? (id) => search.openParcel(id, { anyFilter: true }) : null });
  // ?request=<reqid> (section 76, the new-request email's link): the request selected, zoomed to and its dialog opened
  // (the request dialog with REQUESTS.ENABLED, else the plain Notes dialog), even when the Requests tab's filters hide it
  // (section 82). After ?entry=, before ?parcel=.
  const linkedRequest = !linked && requests ? await requests.openFromUrl() : false;
  // ?inbox=<GlobalID> (section 96, the flow's "Where should this email go?" link): the File dialog, after sign-in
  const linkedInbox = !linked && !linkedRequest && emailFile ? await emailFile.openFromUrl() : false;
  if (!linked && !linkedRequest && !linkedInbox) await search?.openFromUrl();
}

main().catch((err) => {
  console.error(err);
  setStatus("danger", "Couldn't load the map", err.message ?? String(err));
});

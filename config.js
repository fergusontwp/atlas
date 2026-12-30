// All the settings you'll touch for the link test live here.
export const CONFIG = {
  // Item ID of the AGOL web map (the 32-character string in the item URL).
  WEBMAP_ITEM_ID: "6e6d1a2403d64e0d855189d09059805c",

  // OAuth client ID from your AGOL developer credential / registered app.
  // Leave blank if the web map and its layers are public.
  APP_ID: "pHi2gvPG0YZPvmxf",

  PORTAL_URL: "https://www.arcgis.com",

  // Title of the parcel layer inside the web map. A warning shows if it isn't found.
  PARCEL_LAYER_TITLE: "Parcels Enrichment dev_v1_1-rest connection",

  // Friendly name for the parcel layer, shown in the legend and the layer list.
  PARCEL_LAYER_LABEL: "Parcels",

  // Give up waiting for the map after this many milliseconds.
  READY_TIMEOUT_MS: 20000,
};

// ---- Layer list ----
// Titles are the layer titles as they appear in the web map (open the app with
// ?debug=1 to see them). A title that matches nothing logs a console warning.
export const LAYER_LIST = {
  // Layers to leave out of the Layers list (they still draw on the map).
  HIDE: [],
  // Layers that start switched off, whatever the web map says.
  OFF: [],
  // The layers the user switched on or off in the Layers list, remembered per browser (section 53): an object
  // { <layer id in the web map>: true | false }, applied at startup after OFF, so a saved choice beats the config and the
  // web map default. App-driven changes (Print, the workspaces, plans, the table) are never saved.
  STORAGE_KEY: "parcelviewer.layerVisibility",
  // after a click or Enter in the Layers list, how long (ms) to wait for the SDK to switch the layers before comparing
  USER_CHANGE_MS: 250,
  TEXT: {
    RESET: "Reset layers to default", // the Layers block's action and the right-click menu item, shown only when something is saved
    RESET_DONE: "Layers reset to the map's default",
    // "Make only selectable layer" (section 62) and, on the layer that is the only selectable one, the check in its place
    // (section 66): clicking it allows all layers again, as "Reset selectable layers" does
    MAKE_ONLY_SELECTABLE: "Make only selectable layer",
    ONLY_SELECTABLE: "Only this layer is selectable. Click to allow all layers.",
    RESET_SELECTABLE: "Reset selectable layers",
  },
  // the row action's icon: MAKE on any single layer, ONLY (in the same place) on the layer that is the only selectable one
  SELECTABLE_ICONS: { MAKE: "cursor-click", ONLY: "check" },
};

// ---- Labels and Filter for every layer with a table (section 88) ----
// The Labels and Filter blocks work on any layer that can open a table, except the Notes, Plans and Citizen Requests
// layers (matched by item ID and service, not title) and LAYER_LIST.HIDE titles. Each block has its own layer picker.
export const LAYER_TOOLS = {
  // The Filter and Labels icons on a row of Layers, beside Open table (false: none; the right-click items stay).
  // ONLY_WHEN_ON: shown only while that layer has a filter on the map or our labels on (the icon is the state), so rows
  // look as before until then. At 1280 x 720 the left panel (256 px) leaves a title about 91 px beside today's two icons;
  // four icons leave about 30 px and titles break one letter per line (section 88). false: always shown.
  ROW_ACTIONS: { FILTER: true, LABELS: true, ONLY_WHEN_ON: true },
  // Saving the two blocks' settings in this browser (revisions item 4): each block's own choice, Session only by default.
  // Stored per layer by its stable key, with VERSION (another version is dropped, not read).
  SAVE: {
    DEFAULT: false,
    VERSION: 1,
    KEYS: { CHOICE: "parcelviewer.layerTools.save", LABELS: "parcelviewer.layerLabels", FILTERS: "parcelviewer.layerFilters" },
    TEXT: {
      LABEL: "Keep these settings",
      SESSION: "Session only",
      SAVE: "Save in this browser",
      TIP_SESSION: "Settings last until the page is closed or reloaded.",
      TIP_SAVE: "Settings are kept in this browser for next time (not on other computers).",
      // a saved filter that no longer works (a field gone or changed, or the expression fails): dropped, said once
      FILTER_DROPPED: (name) => `A saved filter on ${name} no longer works and was removed.`,
      FILTER_DROPPED_TITLE: "Saved filter removed",
      // the panel: the feature shown is hidden by a filter (a saved one or not); Clear filter removes that layer's
      HIDDEN_BY_FILTER: (name) => `Hidden by a filter on ${name}`,
      CLEAR_FILTER: "Clear filter",
    },
  },
  // the layer picker: group headings, and each depth of group indented by Calcite's own step plus INDENT_PX (0: Calcite's
  // step only)
  PICKER: { INDENT_PX: 8 },
  TEXT: {
    PICKER_LABEL: "Layer",
    PICKER_PLACEHOLDER: "Choose a layer",
    // a layer (or group) that is off in Layers, itself or through a parent group: its name muted with this icon, and
    // under the picker this line with Show (turns the layer and its groups on)
    HIDDEN: "Hidden in Layers",
    HIDDEN_ICON: "view-hide",
    SHOW: "Show",
    SHOW_TIP: (name) => `Turn ${name} and its groups on in Layers`,
    MARK_FILTER: "Filtered",
    MARK_LABELS: "Labels on",
    // the picked layer left the map: the picker moved to the parcels (or the first layer)
    PICKED_REMOVED: (gone, now) => `${gone || "The layer"} left the map; showing ${now || "another layer"}.`,
    // the Filter editor had changes not yet applied when another layer was picked: they are dropped
    UNAPPLIED_DROPPED: (name) => `Unapplied changes to ${name} were dropped.`,
    // the row icons (tooltips) and the right-click items
    ROW_FILTER: (name) => `Filter ${name}`,
    ROW_FILTER_ON: (name) => `Filter ${name} (filtered)`,
    ROW_LABELS: (name) => `Labels for ${name}`,
    ROW_LABELS_ON: (name) => `Labels for ${name} (on)`,
    MENU_FILTER: "Filter…",
    MENU_LABELS: "Labels…",
  },
};

// ---- Legend ----
// The legend lists the map's visible operational layers, in map order (the parcel entry follows the active symbology
// preset). Layers that can't have a legend, and switched-off layers, add nothing.
export const LEGEND = {
  EXCLUDE_TITLES: [], // layer titles to leave out of the legend (as in the Layers list; the parcel layer is "Parcels")
  MAX_HEIGHT_PERCENT: 45, // the legend scrolls inside once it is taller than this share of the map area
  TITLE: "Legend", // the header row's title; its chevron minimizes the legend to just this row
  MINIMIZED_DEFAULT: false, // used until the user has chosen
  STORAGE_KEY: "parcelviewer.legendMinimized", // localStorage key for the choice ("1" minimized, "0" open)
};

// ---- Parcel panel ----
export const PARCEL_PANEL = {
  // Attribute fields for the panel header, by exact field name. The first non-empty
  // value is the title; any others are joined into the subtitle. The pop-up's own
  // title still shows inside the content. The field must be one the pop-up uses.
  TITLE_FIELDS: ["TAXIDNUM"],
};

// The selected feature is always drawn as an outline with no fill (selectionOutline.js; the SDK's highlight isn't used),
// and so is a road search result. OUTLINE: a line in the highlight color (WIDTH px) over a casing just wider underneath
// (CASING_WIDTH px, CASING_ALPHA opaque) in a contrasting color: dark under a light highlight color, light under a dark
// one (printLeader.outlineColor's relative-luminance rule). A selected line gets the same pair as two lines, a point
// two rings RING_SIZE across. Chosen from docs/outline-candidates-1-600.png and -1-2400.png (candidate C; B, 2.5 on 4.5
// with ring 14, is the runner-up).
// The color: "Highlight color" at the top of the Symbology block (highlightColor.js), PRESETS plus Custom, Reset back to
// DEFAULT_COLOR; saved per browser under STORAGE_KEY (a #rrggbb string; anything else falls back to the default). It
// recolors the selection outline and the road search outline at once; markers keep their own colors.
// ---- Sign-out (section 59) ----
// Sign out revokes Atlas's token (IdentityManager.destroyCredentials: each OAuth credential posts to the portal's
// oauth2/revokeToken) and, with SIGNOUT_ENDS_SESSION, sends the browser to the portal's OAuth sign-out (SIGNOUT_PATH,
// with client_id and redirect_uri = the app's base URL, which must be registered on the app's credential) so the next
// sign-in asks for the sign-in details again. That endpoint couldn't be checked against the ArcGIS REST docs from the build
// container: if it fails on the real org, set SIGNOUT_ENDS_SESSION false (then the AGOL session stays, and the next
// sign-in may go straight through).
export const AUTH = {
  SIGNOUT_ENDS_SESSION: true,
  SIGNOUT_PATH: "/sharing/rest/oauth2/signout",
};

// ---- The app: theme, the header's user button and menu, sign-out, About (section 59) ----
export const APP = {
  // Light, Dark or Match system, saved per browser under STORAGE_KEY ("light" | "dark" | "system"; anything else is
  // "system"). The page's mode is the Calcite class on <html> (calcite-mode-light / calcite-mode-dark), set before the
  // first paint by the inline script at the top of index.html, which reads the same key (keep the two in step; a test
  // checks it). The map never changes with the theme.
  THEME: {
    STORAGE_KEY: "parcelviewer.theme",
    DEFAULT: "system",
    VALUES: ["light", "dark", "system"],
  },
  // The header (section 59): title | For you (n) | the user button. Below NAME_MIN_WIDTH of window width the button
  // shows the initials only. THUMBNAIL: use the portal user's picture (fetched with the user's sign-in; initials when
  // there is none or it fails).
  HEADER: { NAME_MIN_WIDTH: 900, THUMBNAIL: true },
  // About (section 59): FILE is written by tools/export_public.py at each export ({ version, commit, built }), read once
  // at startup and again (cache: "no-store") when the menu opens: a different commit means a newer copy is out.
  // RELEASE (section 60): this release's version, the release date YYYY.MM.DD, with .1, .2 for a second release the
  // same day (README, Versioning). The export writes it into FILE with the commit; when FILE can't be read it shows
  // alone (null: "Version unknown"). Set it, and add a CHANGELOG.md entry, for each release.
  // COMMIT_URL: a link for the commit (null: no link; the private repo isn't public, so its commits can't be linked).
  VERSION: { FILE: "version.json", RELEASE: "2026.12.29", COMMIT_URL: null },
  TEXT: {
    THEME: "Theme",
    THEME_LABELS: { light: "Light", dark: "Dark", system: "Match system" },
    USER_BUTTON: (name) => (name ? `Account and settings, ${name}` : "Account and settings"),
    ABOUT: "About Atlas",
    VERSION_LINE: (version, commit) => `Version ${version}${commit ? ` · ${commit}` : ""}`,
    VERSION_UNKNOWN: "Version unknown",
    NEWER: "A newer version is available.",
    RELOAD: "Reload",
    SIGN_OUT: "Sign out",
    SIGN_OUT_ASK: "You have unsaved notes. Sign out anyway?",
    SIGN_OUT_YES: "Sign out",
    SIGN_OUT_CANCEL: "Cancel",
    SIGNING_OUT: "Signing out…",
    MENU_HEADING: "Account and settings",
  },
};

export const HIGHLIGHT = {
  DEFAULT_COLOR: "#ffea00",
  PRESETS: [["Yellow", "#ffea00"], ["Cyan", "#00e5ff"], ["Magenta", "#ff2ec8"], ["Orange", "#ff8a00"], ["Red", "#ff2b2b"], ["Lime", "#7cff00"]],
  STORAGE_KEY: "parcelviewer.highlightColor",
  TEXT: { HEADING: "Highlight color", LABEL: "Highlight color", RESET: "Reset to yellow" },
  OUTLINE: { WIDTH: 3, CASING_WIDTH: 5.5, CASING_ALPHA: 0.85, JOIN: "round", CAP: "round", RING_SIZE: 16 },
};

// ---- Parcel filter ----
export const FILTER = {
  INCLUDE_FIELDS: [], // if non-empty: only these fields, in this order
  EXCLUDE_FIELDS: [], // never offered
  MAX_DISTINCT: 250, // above this a string field gets a plain text value box
  COUNT_LABEL: "parcels",
  DEFAULT_MATCH: "AND", // "AND" (all) or "OR" (any) when several conditions are used
  // section 88: other layers' filters, as "+2" in the heading and an "Also filtered:" list in the block (false: neither)
  SHOW_OTHERS: true,
  // the attribute table's filters on the same layer while its Filter map is on (section 78): read-only chips at the top
  // COUNT (section 88): the count line; {name} is the layer's title (the parcel layer: COUNT_LABEL)
  TEXT: {
    FROM_TABLE: "Also filtered from the table:", OPEN_TABLE: "Open table", CLEAR_TABLE: "Clear",
    COUNT: "{visible} / {total} {name} visible",
    COUNTING: "Counting…",
    EDITOR_TITLE: (name) => `Filter ${name}`,
    ALSO_FILTERED: "Also filtered:",
    OTHERS_CHIP: (n) => `+${n}`,
    OTHERS_TIP: (names) => `Also filtered: ${names.join(", ")}`,
    OTHER_LINK: (name) => `Show the filter on ${name}`,
    NOTHING_TO_ZOOM: (name) => `No ${name} match the current filter.`,
  },
};

// ---- Parcel search (box at the top of the map) and ?parcel=<id> ----
// Matching is case-insensitive "contains" on each field; a field the layer doesn't have is skipped with a warning.
// `normalize: true` is for IDs stored with punctuation (TAXIDNUM looks like 12-345-,678-,0000-): people can type the
// stored format or just the letters and digits. Owner names are searchable: review before any public view.
export const SEARCH = {
  // ?parcel=<id> longer than this is ignored (section 85's audit: a link's value is length-limited, as ?request= is)
  URL_PARAM_MAX: 64,
  URL_PARAM_TOO_LONG: (param, max) => `?${param}= is longer than ${max} characters; it is ignored.`,
  FIELDS: [
    { field: "TAXIDNUM", label: "Parcel ID", normalize: true },
    { field: "Name", label: "Owner" },
    { field: "Location", label: "Address" },
  ],
  ID_FIELD: "TAXIDNUM", // used by ?parcel= and shown as the main text of a result
  MIN_CHARS: 3,
  DEBOUNCE_MS: 250,
  MAX_PER_FIELD: 8,
  MAX_RESULTS: 12,
  CANDIDATES: 50, // rows fetched per field before ranking (starts-with first) and cutting to MAX_PER_FIELD
  NORMALIZED_CANDIDATES: 1000, // same, for normalize fields: the pattern also finds look-alikes that are then dropped
  // Search modes: a segmented control above the box. Parcel is selected on every load; the text is kept on a switch.
  MODES: {
    PARCEL: { LABEL: "Parcel", PLACEHOLDER: "Search Parcel ID, Owner or Address" },
    ROAD: { LABEL: "Road", PLACEHOLDER: "Search street name or intersection" },
    LOCATION: { LABEL: "Location", PLACEHOLDER: "Search any location or place" },
    // the search over the notes, emails and requests (ACTIVITY_SEARCH, section 103); shown only while that is on
    ACTIVITY: { LABEL: "Activity", PLACEHOLDER: "Search notes, emails and requests", INPUT_LABEL: "Search notes, contacts, emails and requests" },
    CONTROL_LABEL: "Search for",
  },
  // Road mode: street names from the road layer (no geocoder), matched in the browser; intersections from the
  // layer's own lines. LAYER_TITLE: the road layer's title in the web map; null finds the one line layer that has all
  // of NAME_FIELDS (the console says which; set the title to make it fixed). The full name is NAME_FIELDS joined in
  // order with single spaces, empty parts skipped ("N Atherton St").
  ROAD: {
    LAYER_TITLE: null,
    NAME_FIELDS: ["St_PreDir", "St_Name", "St_PosTyp"],
    MAX_RESULTS: 12,
    ZOOM_EXPAND: 1.2, // a street's extent is expanded by this factor
    INTERSECTION_TOL_FT: 5, // vertices or ends this close count as meeting
    INTERSECTION_MERGE_FT: 150, // meeting points this close are one intersection (a wide junction, a divided road)
    INTERSECTION_SCALE: 1200, // an intersection is shown at 1:1,200
    INTERSECTION_CANDIDATES: 3, // streets tried for each side of "A & B" (the best matches), so at most 3 x 3 pairs
    // Words matched as one: each abbreviation is read as its full word, in the typed text and in the names.
    ABBREVIATIONS: {
      ST: "STREET", AVE: "AVENUE", AV: "AVENUE", RD: "ROAD", DR: "DRIVE", LN: "LANE", CT: "COURT", BLVD: "BOULEVARD",
      PL: "PLACE", CIR: "CIRCLE", TER: "TERRACE", TERR: "TERRACE", HWY: "HIGHWAY", PKWY: "PARKWAY", WAY: "WAY", ALY: "ALLEY",
      TRL: "TRAIL", PIKE: "PIKE", SQ: "SQUARE", XING: "CROSSING", EXT: "EXTENSION", MT: "MOUNT", HTS: "HEIGHTS",
      N: "NORTH", S: "SOUTH", E: "EAST", W: "WEST", NE: "NORTHEAST", NW: "NORTHWEST", SE: "SOUTHEAST", SW: "SOUTHWEST",
    },
    TEXT: {
      SEGMENTS: (n) => `${n} segment${n === 1 ? "" : "s"}`,
      NO_MATCH: "No street matches.",
      NO_INTERSECTION: "No intersection found",
      TWO_STREETS: "Type two streets, for example College Ave & Atherton St.",
      OF: (i, n) => `${i} of ${n}`,
      LOADING: "Reading street names…",
      FAILED: "Road search failed",
    },
  },
  // Location mode: the World Geocoding Service (POINT_INFO.GEOCODE.URL) with the user's sign-in; results near the
  // township (the centre of the parcel layer's full extent) rank first, any place can be found. forStorage is never set.
  // Pennsylvania only: both requests are limited to STATE_EXTENT (WGS84 lon/lat) and COUNTRY_CODE, and since that box
  // reaches into the neighbouring states, a suggestion whose text names another state is dropped, and a picked result is
  // kept only when its RegionAbbr (asked for with OUT_FIELDS) is STATE_ABBR ("Outside Pennsylvania" otherwise).
  LOCATION: {
    MAX_SUGGESTIONS: 8,
    SCALE: 2400, // a result without an extent is shown at 1:2,400
    STATE_EXTENT: { xmin: -80.52, ymin: 39.72, xmax: -74.69, ymax: 42.27 },
    COUNTRY_CODE: "USA",
    STATE_ABBR: "PA",
    OUT_FIELDS: ["RegionAbbr", "Region"],
    // The ranking point (the parcel layer's extent centre) is sent in WGS84 lon/lat, rounded to this many decimals; one
    // outside STATE_EXTENT, or not a lon/lat at all, is dropped (no ranking point) with one console warning.
    BIAS_DECIMALS: 6,
    // The geocoder is asked for results in this wkid only (outSR {"wkid":3857}); never the view's spatial reference, whose
    // storage parameters from the web map (falseX, xyUnits, tolerances) made findAddressCandidates answer 502.
    OUT_WKID: 3857,
    TEXT: { NO_MATCH: "No place found in Pennsylvania.", FAILED: "Location search unavailable", OUTSIDE: "Outside Pennsylvania" },
  },
  // The road outline and the location marker (list-hidden graphics layers; the marker is point info's when it exists).
  ROAD_OUTLINE_LAYER_ID: "road-search-outline",
  LOCATION_MARKER_LAYER_ID: "location-search-marker",
};

// ---- What's in this parcel ----
// Finds features in other layers that intersect the selected parcel, or lie within a distance of it. It is purely
// spatial: no field of the searched layers is read except their display field (for item labels).
// The "Call log" hosted view of the notes layer (entry_type = 'contact', section 51), added to the web map by Jackson for
// browsing and export through the attribute table. It is never in What's in this parcel, never a Notes subject and
// never a Plans subject (WHATS_HERE, NOTES and PLANS EXCLUDE_TITLES). Change it here if the view's web map title differs.
const CALL_LOG_VIEW_TITLE = "Call log";
// The notes and contacts badges' layers (NOTES.MAP, section 62): the "Records" group, "Notes and contacts" and its two
// client-side layers. Never a What's in this parcel, Plans or Notes subject (they have no pop-up either).
const RECORDS_TITLE = "Records", NOTES_MAP_TITLE = "Notes and contacts", NOTES_MAP_RINGS_TITLE = "Follow-ups";
const NOTES_MAP_TITLES = [RECORDS_TITLE, NOTES_MAP_TITLE, NOTES_MAP_RINGS_TITLE];
// the Plans map layer's titles (section 64): the listed entry and its two drawing layers, never a subject or a list layer
const PLANS_MAP_TITLE = "Plans", PLANS_MAP_HATCH_TITLE = "Plans (hatch)", PLANS_MAP_BAND_TITLE = "Plans (band)";
const PLANS_MAP_TITLES = [PLANS_MAP_TITLE, PLANS_MAP_HATCH_TITLE, PLANS_MAP_BAND_TITLE];

export const WHATS_HERE = {
  EXCLUDE_TITLES: [CALL_LOG_VIEW_TITLE, ...NOTES_MAP_TITLES, ...PLANS_MAP_TITLES], // layer titles that never appear in the checklist
  DEFAULT_ON_TITLES: [], // layer titles that start checked (nothing is checked otherwise)
  RADIUS: { UNIT: "feet", PRESETS: [25, 50, 100, 250], DEFAULT: 50, MAX: 2640 },
  // "Intersects" searches with the parcel shrunk inward by this much, so a neighbouring polygon that only shares an
  // edge isn't counted. 0 turns it off.
  STRICT_TOLERANCE_FT: 1,
  MAX_FEATURES_PER_LAYER: 200,
  MAX_LISTED_ITEMS: 50,
  // Results are shown with each source layer's own symbols and colors, only bolder: thicker outlines, lines and
  // markers (never a color or alpha change). OUTLINE_FACTOR (polygon outlines, at least MIN_OUTLINE_PX points),
  // LINE_FACTOR, POINT_FACTOR (marker size). ACTIVE_FACTOR is the stronger version for the item hovered or picked in the list, and ACTIVE_MIN_PX the thinnest outline or line it is drawn with (so it stands out against the copy's bolder outline).
  EMPHASIS: { OUTLINE_FACTOR: 1.75, LINE_FACTOR: 1.5, POINT_FACTOR: 1.25, MIN_OUTLINE_PX: 1.5, ACTIVE_FACTOR: 2.25, ACTIVE_MIN_PX: 3.5 },
  // The results table (View table): TABLE.HIDE_FIELDS are field names left out of every table (empty: every field but
  // geometry, blob, raster and xml is shown).
  // TABLE.EXPORT_HEADER is what the CSV and Excel header cells say: "alias" (the field's alias, as the table does) or "name".
  TABLE: { HIDE_FIELDS: [], EXPORT_HEADER: "alias" },
  // The dashed outline drawn for "Within" mode (a graphic, not layer symbology).
  DISTANCE_OUTLINE: { COLOR: "#282828", WIDTH: 1.5 },
};

// ---- "What's here?" (right-click on the map: pointInfo.js) ----
// A right-click (down and up with button 2, moved at most CLICK_MAX_MOVE_PX, within CLICK_MAX_MS, the map not rotated)
// opens a small card at the click: lat/long, the parcel's own address (PARCEL) and the nearest reverse-geocoded address
// (GEOCODE), an Open in Google Maps link and copy buttons. A right-drag still rotates the map.
// GEOCODE: the ArcGIS World Geocoding Service with the user's sign-in token; forStorage is never set, so a reverse
// geocode isn't stored and shouldn't use credits. One request per accepted right-click; the last CACHE_SIZE answers are
// kept in memory, keyed by the point rounded to CACHE_ROUND_FT (2271 feet), so a right-click within CACHE_ROUND_FT of
// one already asked sends nothing. TIMEOUT_MS: then "Address unavailable: timed out". The 5.1 parameters have no search
// radius. ENABLED false: coordinates and the parcel address only.
export const POINT_INFO = {
  ENABLED: true,
  CLICK_MAX_MOVE_PX: 5,
  CLICK_MAX_MS: 600,
  LATLON_DECIMALS: 6,
  PARCEL: { ADDRESS_FIELD: "Location", LABEL: "Parcel record" }, // the parcel ID comes from SEARCH.ID_FIELD
  GEOCODE: {
    ENABLED: true,
    LABEL: "Nearest address (geocoder, approximate)",
    URL: "https://geocode-api.arcgis.com/arcgis/rest/services/World/GeocodeServer",
    TIMEOUT_MS: 8000,
    CACHE_SIZE: 20,
    CACHE_ROUND_FT: 10,
  },
  GOOGLE_MAPS_URL: "https://www.google.com/maps/search/?api=1&query={lat}%2C{lon}",
  // the click's marker: a small ring in the highlight colours (yellow over a black halo)
  MARKER: { SIZE: 12, COLOR: [255, 234, 0, 0], OUTLINE: "#ffea00", OUTLINE_WIDTH: 2.5, HALO: "#000000", HALO_WIDTH: 4.5 },
  CARD: { GAP_PX: 14, MARGIN_PX: 8 }, // from the click to the card, and the card to the map's edges
  LOADER_DELAY_MS: 250,
  DISTANCE: { ROUND_FT: 10, MILE_FROM_FT: 1000 }, // "About 40 ft", and miles past 1,000 ft
};

// ---- Basemap selector ----
// The web map's own basemap is always first (cloned at startup, without its labels, and labeled DEFAULT_LABEL), then these.
// ownLabels: the basemap's labels are part of its own style (the vector basemaps), so the Labels switch is disabled for it.
// LABELS: the "Labels (roads and places)" switch at the top of the block. Its labels are the web map basemap's own
// reference layers, taken off it at startup (or, if it has none, FALLBACK_ID's); each basemap gets its own copies. On by
// default; saved per browser under STORAGE_KEY ("on" / "off").
// An entry is either { id, label }, an SDK basemap id (the Esri ones need a token: OAuth sign-in or an API key), or
// { label, url, copyright, thumbnail? }, a public cached map service (TileLayer) shown on its own as the basemap, with no
// reference layer. Its tiles must be in Web Mercator (3857) like the view. copyright is the map's credit line (and the
// print's), for services that publish none. thumbnail: the gallery picture (a tile URL); left out, one is drawn.
// NONE_LABEL: an empty basemap (just the parcels and plans on the background), last in the gallery; null to leave it out.
export const BASEMAPS = {
  DEFAULT_LABEL: "Imagery (Esri)",
  OPACITY: 1, // the base layers' opacity at start (not the labels'); the slider in the Basemap block resets to it
  NONE_LABEL: "No basemap",
  LABELS: {
    FALLBACK_ID: "hybrid",
    DEFAULT_ON: true,
    STORAGE_KEY: "parcelviewer.basemapLabels",
    TEXT: { SWITCH: "Labels (roads and places)", OWN: "This basemap has its own labels" },
  },
  OPTIONS: [
    { id: "streets-vector", label: "Streets", ownLabels: true },
    { id: "topo-vector", label: "Topographic", ownLabels: true },
    { id: "gray-vector", label: "Light gray", ownLabels: true },
    // PEMA Cycle 2 orthoimagery: 0.5 ft, 4-band, leaf-off, flown spring 2021 to 2023 (public, no token; served by PASDA).
    // The thumbnail is the level-15 tile over State College (/tile/{level}/{row}/{col}).
    { label: "PEMA leaf-off 2021–23", copyright: "PEMA / PASDA",
      url: "https://services.pasda.psu.edu/server/rest/services/PEMAImagery2021_2023cache/MapServer",
      thumbnail: "https://services.pasda.psu.edu/server/rest/services/PEMAImagery2021_2023cache/MapServer/tile/15/12310/9297" },
  ],
};

// ---- Parcel labels ----
// Edit FIELDS freely: each entry is { field, label, decimals?, prefix?, suffix? }. The field type comes from the
// layer, numbers get their own default format, and a field the layer doesn't have is skipped with a warning.
export const LABELS = {
  FIELDS: [
    { field: "TAXIDNUM", label: "Parcel ID" },
    { field: "Location", label: "Address" },
    { field: "Name", label: "Owner" }, // owner names: review before any public view of this viewer
    { field: "Lot", label: "Lot" },
    { field: "zoning_district", label: "Zoning" },
    { field: "dom_land_use", label: "Dominant land use" },
    { field: "frontage_road_name", label: "Frontage road" },
    { field: "Cama_acres", label: "Acres (CAMA, assessor record)", decimals: 2, suffix: " ac" },
    { field: "road_frontage_ft", label: "Road frontage", decimals: 0, suffix: " ft" },
    { field: "FMV", label: "Fair market value", decimals: 0, prefix: "$" },
    { field: "AssVal", label: "Assessed value", decimals: 0, prefix: "$" },
    { field: "pct_floodplain", label: "Floodplain %", decimals: 0, suffix: "%" },
    { field: "pct_forested", label: "Forested %", decimals: 0, suffix: "%" },
    { field: "pct_impervious", label: "Impervious %", decimals: 0, suffix: "%" },
  ],
  // Families offered in the font list. 2D labels draw from Esri's hosted glyph files, so a family that service
  // doesn't have falls back to a default font.
  FONTS: ["Arial Unicode MS", "Avenir Next LT Pro", "Noto Sans", "Merriweather"],
  // "Show labels when zoomed in past 1:[scale]" choices (a larger number is more zoomed out).
  SCALES: [2000, 5000, 10000, 24000],
  // GIS area and perimeter come from the layer's own Shape__Area / Shape__Length (meters and square meters in
  // NAD83 / UTM 17N, so planar), divided by a unit divisor. CAMA acres (assessor record) is the Cama_acres field above.
  GEOMETRY_AREA: { field: "Shape__Area", unitDivisors: { acres: 4046.8564224, "square-feet": 0.09290304 } },
  GEOMETRY_LENGTH: { field: "Shape__Length", unitDivisors: { "us-feet": 0.3048006096, feet: 0.3048 } },
  DEFAULTS: {
    field: "TAXIDNUM",
    field2: "", // optional second line (a source key); empty = none
    fontFamily: "Arial Unicode MS",
    fontSize: 10,
    bold: false,
    italic: false,
    color: "#444444",
    halo: { on: true, color: "#ffffff", size: 2 },
    xoffset: 0,
    yoffset: 0,
    minScale: 5000, // 0 = no limit
    deconflict: true, // hide overlapping labels
  },
  // section 88: the block's text for any layer
  TEXT: {
    USE_WEB_MAP: "Use web map labels",
    WEB_MAP_SHOWING: "Showing the web map's own labels. Turn on Show labels to replace them.",
    FOLLOWS_FILTER: "Labels follow the layer's filter and draw only when zoomed in past the chosen scale.",
    NO_SOURCES: "This layer has no fields to label with.",
    // Clear all labels (revisions item 3): our labels off on every layer, each layer's settings kept
    CLEAR_ALL: "Clear all labels",
    ON_COUNT: (n) => `Labels on ${n.toLocaleString()} ${n === 1 ? "layer" : "layers"}`,
    // the geometry sources of any layer but the parcels (their own names stay above), and the note under their format
    AREA_ACRES: "Area, GIS: acres",
    AREA_SQUARE_FEET: "Area, GIS: square feet",
    PERIMETER: "Perimeter, GIS (ft)",
    LENGTH: "Length, GIS (ft)",
    GEOMETRY_HINT: (crs) => `Calculated from the shape (planar, ${crs}).`,
    // placement (lines and points; polygons have none)
    PLACEMENT: "Placement",
    POSITION: "Position",
    SIDE: "Side",
    SIDE_NAMES: { above: "Above", on: "On", below: "Below" },
    LINE_NOTE: "Line labels run along the line.",
    POLYGON_NOTE: "Polygon labels are always centered horizontally; offsets are in points.",
    BEST: "Best fit",
    BEST_TIP: "Each label goes where it fits: upper right first, then the other sides",
    BEST_NOTE: "Best fit: each label takes the first free side (upper right first) and moves to fit as the map moves.",
    BEST_TOO_MANY: (n, max) => `Best fit: ${n.toLocaleString()} points in view (more than ${max.toLocaleString()}); labels use the first position until you zoom in.`,
    GRID_NAMES: {
      "above-left": "Above left", "above-center": "Above", "above-right": "Above right",
      "center-left": "Left", "center-center": "Centered on the point", "center-right": "Right",
      "below-left": "Below left", "below-center": "Below", "below-right": "Below right",
    },
  },
  // section 88: the default placement for line and point layers (Reset puts it back). Lines: side "above" | "on" |
  // "below" (2D draws line labels along the line only); points: one of the nine "above-left" … "below-right".
  PLACEMENT: { LINE: { position: "along", side: "above" }, POINT: { position: "above-center" } },
  // section 90: "Best fit" for point layers: each label goes to the first of ORDER's positions where it overlaps no
  // other label and no point symbol (labelBest.js), recomputed when the map stops moving. OFFSET: the SDK's distance from
  // a point's center to its label, px = PER_MARKER x marker px + BASE_PX (measured on SDK 5.1). MARKER_PT: the symbol size
  // assumed when the renderer doesn't say (size by data, CIM symbols). PAD_PX: kept clear around each label. Above
  // MAX_FEATURES points in view the first position is used for all (and the SDK hides what collides). LINE_HEIGHT: a
  // label line's height for the overlap test, x the font size (the SDK's own collision allows about 1.2).
  BEST: {
    ORDER: ["above-right", "above-left", "below-right", "below-left", "above-center", "below-center", "center-right", "center-left"],
    OFFSET: { PER_MARKER: 0.7, BASE_PX: 6.7 },
    MARKER_PT: 8,
    PAD_PX: 0,
    WIDTH_PAD_PX: 2,
    LINE_HEIGHT: 1.2,
    MAX_FEATURES: 2000,
    DELAY_MS: 150,
  },
  // section 88: date fields of other layers are labelled with this Arcade Text() pattern (MMM = Jan, D = day, Y = year),
  // in the field's time zone when the layer gives one, else the map's
  DATE_FORMAT: "MMM D, Y",
  // the coordinate systems' names for the geometry hint, by WKID (another WKID shows its WKT name, else "WKID n")
  CRS_NAMES: {
    26917: "NAD83 / UTM zone 17N",
    6346: "NAD83(2011) / UTM zone 17N",
    32617: "WGS 84 / UTM zone 17N",
    2271: "NAD83 / Pennsylvania North (ftUS)",
    2272: "NAD83 / Pennsylvania South (ftUS)",
  },
  // Per-edge length labels (a separate overlay; always shown in feet).
  EDGES: {
    UNIT: "us-feet", // "us-feet" (Pennsylvania plans and deeds) or "feet"; labels always read " ft"
    MIN_EDGE_PX: 45, // no label for an edge shorter than this on screen
    MIN_SCALE: 1500, // only draw when zoomed in past 1:1,500 (a larger number is more zoomed out)
    MAX_PARCELS: 400, // draw nothing, and say so, with more parcels than this in view
    MAX_EDGES: 4000,
    DECIMALS: 1, // default; the Labels block offers 0 to 2
    FONT_SIZE: 9,
    // A curve digitized as many short segments gets one label with the summed length (edgeLabels.js explains the rules;
    // the counts of breaks by reason are in viewer.labels.edges.state.breaks, for tuning these on the real parcels).
    CURVE: {
      ENABLED: true, // false: one label per segment, as before
      JUNCTIONS: true, // another parcel's line meeting a vertex (3 or more directions) ends a curve
      JUNCTION_TOL_FT: 0.05, // vertices of neighboring parcels this close are the same vertex
      SAGITTA_MAX_FT: 0.5, // a bend whose sagitta is larger than this is a survey angle point, not a finely digitized arc
      CORNER_MIN_DEG: 25, // a turn is a corner when it exceeds this and CORNER_RATIO x the turns around it
      CORNER_RATIO: 3,
      LENGTH_RATIO: 4, // a segment this many times the median of the others in its run is a straight line, not part of the curve
      MIN_SEGMENTS: 3, // fewer segments than this keep their own labels
    },
  },
};

// ---- Measure (length and area) ----
export const MEASURE = {
  LENGTH_UNIT: "us-feet", // US survey feet for Pennsylvania plans (the international foot is not offered)
  AREA_UNIT: "acres",
  LENGTH_UNITS: ["us-feet", "yards", "miles", "meters"], // offered in the unit dropdown
  AREA_UNITS: ["square-feet", "acres", "square-miles", "square-meters", "hectares"],
  // Each unit in the lists above: its size in meters (or square meters), as the SDK converts (core/units.js), the short
  // name shown after a value, the decimals, and its name in the list's unit menus. A saved unit no longer listed (the
  // international "feet", dropped in section 55) falls back to the default and is removed from storage.
  UNITS: {
    "us-feet": { PER: 1200 / 3937, ABBR: "ft", DECIMALS: 1, NAME: "Feet (US survey)" },
    yards: { PER: 0.9144, ABBR: "yd", DECIMALS: 1, NAME: "Yards" },
    miles: { PER: 1609.344, ABBR: "mi", DECIMALS: 3, NAME: "Miles" },
    meters: { PER: 1, ABBR: "m", DECIMALS: 2, NAME: "Meters" },
    "square-feet": { PER: 0.09290304, ABBR: "sq ft", DECIMALS: 0, NAME: "Square feet" },
    acres: { PER: 4046.8564224, ABBR: "ac", DECIMALS: 2, NAME: "Acres" },
    "square-miles": { PER: 2589988.110336, ABBR: "sq mi", DECIMALS: 4, NAME: "Square miles" },
    "square-meters": { PER: 1, ABBR: "m²", DECIMALS: 1, NAME: "Square meters" },
    hectares: { PER: 10000, ABBR: "ha", DECIMALS: 3, NAME: "Hectares" },
  },
  // Saved per browser (try/catch; the app works without storage). Nothing about the measurements themselves is stored.
  STORAGE: { LENGTH_UNIT: "parcelviewer.measureLengthUnit", AREA_UNIT: "parcelviewer.measureAreaUnit", SNAP: "parcelviewer.measureSnap" },
  MAX_ITEMS: 50, // the scratch list's limit; at it, New measurement and Add selected feature are disabled
  NAME_MAX: 40, // characters in a measurement's optional name
  CONFIRM_CLEAR_AT: 5, // Clear asks first when the list has this many measurements or more
  ZOOM_EXPAND: 1.5, // Zoom to: the measurement's extent times this
  ZOOM_MIN_SCALE: 600, // Zoom to never goes closer than 1:this
  SNAP: {
    DEFAULT: true, // the Snap switch's value until the user changes it
    LAYER_TITLES: [], // more layers to snap to besides the parcels (web map titles), e.g. the road centerlines
    DISTANCE: 5, // pixels (the SDK's SnappingOptions.distance)
  },
  // The measurements on the map: a dashed line in the measurement's own color (section 55: 1 is the highlight color when
  // the first measurement is made, the next go through HIGHLIGHT.PRESETS) over the cased outline (HIGHLIGHT.OUTLINE),
  // so a measurement doesn't read as the selected feature; areas get a light fill. One halo label per measurement.
  STYLE: {
    DASH: "dash",
    FILL_ALPHA: 0.08,
    EMPHASIS_WIDTH: 2, // added to the line and casing widths while its row is hovered or focused
    LABEL: { FAMILY: "Arial Unicode MS", COLOR: "#111111", HALO_COLOR: "#ffffff", HALO_SIZE: 1.5, SIZE: 10, WEIGHT: "bold", OFFSET_Y: 8,
      // a small dot in the measurement's color before the number (the label is then left-aligned after it); off for now
      DOT: { SHOW: false, SIZE: 8, OUTLINE_COLOR: "#ffffff", OUTLINE_WIDTH: 1.25, GAP: 3 } },
  },
  // Measurement labels (section 57): one set of settings for every label at once, saved per browser under STORAGE_KEY
  // (only these settings: never the list, positions, names or values). DEFAULTS are today's look: "2 · north setback ·
  // 1.24 ac", bold, white halo, size STYLE.LABEL.SIZE, at the center. line: "center" (halfway along, OFFSET_Y above,
  // horizontal) or "along" (angled with the line where it sits, upright, following the view's rotation); area: "center"
  // (at the anchor point) or "edge" (riding one edge, angled with it). lineSide above | on | below, areaSide outside | on
  // | inside, offset: pixels between the line and the text. EDGE_PICK: which edge "On the edge" uses (see measureLabels.js):
  // "fewest-overlaps" (ties: the longest), "longest" or "lowest" on screen; the text must fit the edge (FIT_MARGIN_PX
  // each end), else the next edge, else Center. Text widths are estimated from the font size (CHAR_EM, BOLD_CHAR_EM).
  // An edge is a run that stays within MERGE_TOL_PX of its chord on screen and has no turn of CORNER_DEG or more.
  // DRAG_THRESHOLD_PX: a press that moves less is a click.
  LABELS: {
    STORAGE_KEY: "parcelviewer.measureLabels",
    DEFAULTS: { show: true, size: 10, bold: true, halo: true, number: true, name: true, value: true, perimeter: false,
      line: "center", area: "center", lineSide: "above", areaSide: "outside", offset: 6 },
    SIZE_MIN: 8,
    SIZE_MAX: 16,
    OFFSET_MAX: 40,
    LINE_MODES: ["center", "along"],
    AREA_MODES: ["center", "edge"],
    LINE_SIDES: ["above", "on", "below"],
    AREA_SIDES: ["outside", "on", "inside"],
    EDGE_PICK: "fewest-overlaps",
    EDGE_PICKS: ["fewest-overlaps", "longest", "lowest"],
    FIT_MARGIN_PX: 6,
    CHAR_EM: 0.58,
    BOLD_CHAR_EM: 0.62,
    MERGE_TOL_PX: 3,
    CORNER_DEG: 30,
    DRAG_THRESHOLD_PX: 4,
    TEXT: {
      BUTTON: "Label settings",
      HEADING: "Measurement labels",
      SHOW: "Show labels",
      SIZE: "Size (pt)",
      BOLD: "Bold",
      HALO: "Halo",
      CONTENT: "Show",
      NUMBER: "Number",
      NAME: "Name",
      VALUE: "Value",
      PERIMETER: "Perimeter (areas)",
      LINES: "Lines",
      AREAS: "Areas",
      LINE_MODE: { center: "Center", along: "Along the line" },
      AREA_MODE: { center: "Center", edge: "On the edge" },
      SIDE: "Side",
      LINE_SIDE: { above: "Above", on: "On", below: "Below" },
      AREA_SIDE: { outside: "Outside", on: "On", inside: "Inside" },
      OFFSET: "Offset (px)",
      RESET: "Reset labels",
      NOTHING: "Nothing is ticked under Show, so no labels are drawn.",
      DRAG_HINT: "Drag a label to slide it along its line or edge.",
      RESET_POSITION: "Reset label position",
    },
  },
  TEXT: {
    LENGTH: "Length",
    AREA: "Area",
    NEW: "New measurement",
    CLEAR: "Clear",
    CLEAR_CONFIRM: (n) => `Clear all ${n} measurements?`,
    HINT: "Clicks on the map measure instead of selecting while a measurement is in progress. Esc cancels the one being drawn.",
    HEADING: "Measure",
    HEADING_COUNT: (n) => `Measure (${n})`,
    LIMIT: (n) => `The list holds ${n} measurements. Delete some to add more.`,
    ADD_SELECTED: "Add selected feature",
    ADD_SELECTED_NONE: "Select a parcel, road or other line or area first",
    ADD_SELECTED_POINT: "A point has no length or area",
    SNAP: "Snap to parcel edges and corners",
    COPY_ALL: "Copy all",
    LENGTH_UNIT: "Length unit",
    AREA_UNIT: "Area unit",
    COPIED: "Copied",
    COPIED_ALL: (n) => `Copied ${n} measurements`,
    COPY_FAILED: "Couldn't copy",
    COPY_FAILED_MSG: "The browser didn't allow copying. Read the values from the Measure list instead.",
    UNTITLED: "Untitled",
    PERIMETER: "perimeter",
    RENAME: "Rename",
    RENAME_LABEL: "Measurement name",
    ZOOM: "Zoom to",
    COPY: "Copy",
    DELETE: "Delete",
    LIST_LABEL: "Measurements",
    PRINT_INCLUDE: "Include measurements",
    LAYER_TITLE: "Measurements",
    COLOR_HEADING: "Measurement color",
    COLOR_LABEL: (n) => `Color of measurement ${n}`,
  },
};

// ---- Print map ----
export const PRINT = {
  TIMEOUT_MS: { READY: 15000, CAPTURE: 60000, LEGEND: 30000, LAYER: 10000, SWATCH: 7000, ENCODE: 30000 },
  // Section 93: one query per legend layer for the classes inside the print frame; on timeout the full legend stays.
  LEGEND_QUERY_TIMEOUT_MS: 5000,
  PAGE_SIZES: [["Letter", 8.5, 11], ["Legal", 8.5, 14], ["11x17", 11, 17]], // inches, short side first
  MARGIN_IN: 0.25,
  MARGINS_IN: [0, 0.25, 0.5],
  STRIP_HEIGHT_PERCENT: 20, // fixed share of the page inside the margins, reserved before framing
  FRAME_INSET_PX: 24,
  // Mirror SDK 5.1 screenshot internals; the integer multiplier also depends on the FULL view size.
  NATIVE_MAX_PX: 4096,
  MAX_MULTIPLIER: 4,
  MAX_PIXELS: 32000000, // memory guards for the whole output page, not detail targets
  MAX_SIDE_PX: 8192,
  DETAIL_WARN_DPI: 150,
  JPEG_QUALITY: 98, // flatten the native map image onto white before encoding
  SCALE_PRESETS: [25, 50, 100, 200, 400, 1000], // feet per page inch
  DEFAULT_DISCLAIMER: "For reference only. Not a survey or legal document. Parcel boundaries are approximate.",
  OWNER_NAME_FIELDS: ["Name"], // notice when visible parcel labels use these sources
  DEFAULTS: {
    pageSize: "Letter", orientation: "landscape", border: true, format: "pdf",
    elements: { title: false, scaleBar: true, northArrow: true, legend: true, date: false, notes: true },
  },
  TEXT: { MIN_SIZE_PT: 6, MAX_SIZE_PT: 72, LEADING: 1.2, UNDERLINE_OFFSET: 0.14, UNDERLINE_WIDTH: 0.055, MIN_UNDERLINE_PT: 0.5 },
  TEXT_STYLES: {
    title: { size: 16, bold: true, italic: false, underline: false, color: "#000000", align: "left" },
    subtitle: { size: 10, bold: false, italic: false, underline: false, color: "#000000", align: "left" },
    date: { size: 8, bold: false, italic: false, underline: false, color: "#000000", align: "left" },
    notes: { size: 8, bold: false, italic: false, underline: false, color: "#000000", align: "left" },
    callout: { size: 11, bold: false, italic: false, underline: false, color: "#333333", align: "left" },
    legend: { size: 8, bold: false }, scaleBar: { size: 8, bold: false },
  },
  COLOR_PRESETS: [["Black", "#000000"], ["White", "#ffffff"], ["Yellow", "#ffff00"], ["Red", "#ff0000"], ["Blue", "#0000ff"]],
  LEADER: { COLOR: "#000000", WIDTH_PT: 2, MIN_WIDTH_PT: 1, MAX_WIDTH_PT: 8, OUTLINE: true,
    OUTLINE_PADDING_PT: 1.5, CONTRAST_THRESHOLD: 0.179 },
  CALLOUT: { WIDTH_PT: 160, MIN_WIDTH_PT: 48, PADDING_PT: 5, HANDLE_PX: 8,
    RESIZE_STEP_PT: 1, ARROWHEAD: true, BORDER: true, FILL: "#ffffff" },
  SKETCH: { COLOR: "#000000", HIGHLIGHTER_COLOR: "#ffff00", WEIGHT_PT: 3, MIN_WEIGHT_PT: 1, MAX_WEIGHT_PT: 16,
    COLORS: [["Black", "#000000"], ["White", "#ffffff"], ["Yellow", "#ffff00"], ["Red", "#ff0000"], ["Blue", "#0000ff"], ["Green", "#008000"]],
    CURSORS: {"pen": "url(\"data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2016%2016%22%3E%3Cpath%20fill%3D%22white%22%20stroke%3D%22white%22%20stroke-width%3D%222%22%20d%3D%22M15.721%204.007a.965.965%200%200%200-.03-1.385l-1.413-1.414a.965.965%200%200%200-1.385-.03L2.841%2011.23l-1.756%204.097a.371.371%200%200%200%20.488.487L5.67%2014.06l8.607-8.609zM2.624%2014.276l.554-1.294.74.74zm2.338-.924L3.55%2011.937l8.007-8.008%201.414%201.415zm8.716-8.716-1.414-1.414%201.09-1.09a.306.306%200%200%201%20.433%200l.981.98a.306.306%200%200%201%200%20.434z%22%2F%3E%3Cpath%20fill%3D%22%23222%22%20d%3D%22M15.721%204.007a.965.965%200%200%200-.03-1.385l-1.413-1.414a.965.965%200%200%200-1.385-.03L2.841%2011.23l-1.756%204.097a.371.371%200%200%200%20.488.487L5.67%2014.06l8.607-8.609zM2.624%2014.276l.554-1.294.74.74zm2.338-.924L3.55%2011.937l8.007-8.008%201.414%201.415zm8.716-8.716-1.414-1.414%201.09-1.09a.306.306%200%200%201%20.433%200l.981.98a.306.306%200%200%201%200%20.434z%22%2F%3E%3C%2Fsvg%3E\") 1 22, crosshair", "highlighter": "url(\"data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2016%2016%22%3E%3Cpath%20fill%3D%22white%22%20stroke%3D%22white%22%20stroke-width%3D%222%22%20d%3D%22M15.04%202.332%2013.667.961A1%201%200%200%200%2012.34.883L3.033%208.23l-.504%203.533L.574%2013.72l2.561.853%201.1-1.1%203.534-.505%207.348-9.308a1%201%200%200%200-.078-1.327zM3.853%209.561l2.585%202.585-2.262.324-.647-.647zm-.99%203.867-.438-.147.574-.574.293.293zm4.592-1.68L4.25%208.545l8.71-6.876%201.371%201.371z%22%2F%3E%3Cpath%20fill%3D%22%23222%22%20d%3D%22M15.04%202.332%2013.667.961A1%201%200%200%200%2012.34.883L3.033%208.23l-.504%203.533L.574%2013.72l2.561.853%201.1-1.1%203.534-.505%207.348-9.308a1%201%200%200%200-.078-1.327zM3.853%209.561l2.585%202.585-2.262.324-.647-.647zm-.99%203.867-.438-.147.574-.574.293.293zm4.592-1.68L4.25%208.545l8.71-6.876%201.371%201.371z%22%2F%3E%3C%2Fsvg%3E\") 1 22, crosshair", "eraser": "url(\"data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%2224%22%20height%3D%2224%22%20viewBox%3D%220%200%2016%2016%22%3E%3Cpath%20fill%3D%22white%22%20stroke%3D%22white%22%20stroke-width%3D%222%22%20d%3D%22M8.037%2014.625a.705.705%200%200%200%20.778.162l6.738-2.773c.941-.383.173-2.43-.285-3.63l-.22-.576-7.2-6.473a.72.72%200%200%200-.489-.191.6.6%200%200%200-.213.034L.026%203.213%200%203.94a10.4%2010.4%200%200%200%20.889%203.207.7.7%200%200%200%20.154.247zm.58-.838L1.805%206.743l-.125-.33a17%2017%200%200%201-.53-1.556l5.454%205.454a2.19%202.19%200%200%200%202.318.502l5.425-2.034a7.8%207.8%200%200%201%20.659%202.378zM7.29%202.177l6.42%205.773-5.14%201.927a1.19%201.19%200%200%201-1.259-.273l-5.78-5.781z%22%2F%3E%3Cpath%20fill%3D%22%23222%22%20d%3D%22M8.037%2014.625a.705.705%200%200%200%20.778.162l6.738-2.773c.941-.383.173-2.43-.285-3.63l-.22-.576-7.2-6.473a.72.72%200%200%200-.489-.191.6.6%200%200%200-.213.034L.026%203.213%200%203.94a10.4%2010.4%200%200%200%20.889%203.207.7.7%200%200%200%20.154.247zm.58-.838L1.805%206.743l-.125-.33a17%2017%200%200%201-.53-1.556l5.454%205.454a2.19%202.19%200%200%200%202.318.502l5.425-2.034a7.8%207.8%200%200%201%20.659%202.378zM7.29%202.177l6.42%205.773-5.14%201.927a1.19%201.19%200%200%201-1.259-.273l-5.78-5.781z%22%2F%3E%3C%2Fsvg%3E\") 1 22, crosshair"}, // tool icons with a white halo for imagery
    HIGHLIGHTER_OPACITY: 0.4, HIGHLIGHTER_WIDTH_FACTOR: 4, REDUCE_PT: 0.3, SAMPLE_DISTANCE_PX: 1.5,
    MAX_LIVE_POINTS: 2048, HIT_TOLERANCE_PX: 5, HIT_CURVE_STEPS: 12, HISTORY_LIMIT: 80,
  },
  LEGEND: { MIN_COLUMN_PT: 100, GAP_PT: 8, SWATCH_PT: 16 },
  STORAGE_KEY: "parcelviewer.printSettings",
};

// ---- Georeferencing plan PDFs (the workspace) ----
// Everything is fitted, measured and stored in one ground-true working CRS, in US survey feet. The map's Web Mercator
// is for display only. Don't change WORKING_WKID unless the new CRS is projected and in feet; saved plans keep their
// own wkid, so old plans don't move.
export const GEOREF = {
  WORKING_WKID: 2271, // NAD83 / Pennsylvania North (ftUS)
  TOLERANCE_FT: { GOOD: 1, WARN: 3 }, // fit error up to GOOD is class A, up to WARN class B, above that C
  // Render resolution. The page is rendered at its native detail (the ceiling) and the saved image's resolution comes
  // from the byte budget (PLANS.COMPRESSION), not from a fixed size. The ceiling: a page that is embedded images (a scan,
  // a mosaic) at those images' own pixels per inch; a vector page (or one whose images can't be read) at MAX_DPI.
  MAX_DPI: 300,
  MIN_DPI: 100, // a saved image below this gets a warning ("small text may be hard to read"); it still saves
  DPI_CHOICES: [100, 150, 200, 250, 300, 400, 600], // a lower resolution the user can pick in step 2 (only those below the ceiling are offered)
  // A crop at least COVER covered by embedded images is a raster page (ceiling: the images' own resolution). With more
  // than MAX_VECTOR_OPS painted paths and visible text runs on the page as well it is mixed, and its ceiling is the larger
  // of the images' resolution and MAX_DPI. (A scan's OCR text is invisible, so it doesn't count.)
  RASTER: { COVER: 0.9, MAX_VECTOR_OPS: 25 },
  // Browser safety limits only (not a resolution target). The render and every canvas made from it stay within both:
  // Firefox refuses a canvas side over 32,767 px; Chrome and desktop Safari refuse an area over 16,384² (268 MP) and older
  // Firefox about 11,180² (125 MP). MAX_PIXELS also bounds memory (a 100 MP canvas is 400 MB, and the save makes copies).
  // iOS Safari stops at 4,096² (16.8 MP): the workspace is desktop only. A render the browser can't make is reported.
  MAX_CANVAS_SIDE: 32000,
  MAX_PIXELS: 100e6,
  // The working render the sheet is placed on (the sheet pane and the map overlay) is smaller, for speed: close up, both
  // show the PDF itself rendered for the part in view at the screen's detail. The saved image keeps MAX_PIXELS.
  WORKING_MAX_PIXELS: 40e6,
  MIN_CROP_PT: 8, // the smallest crop, in PDF points
  PREVIEW_PX: 3000, // the whole-page preview used for cropping is about this many pixels on its long side
  // pdf.js (loaded from the CDN the first time the workspace opens, never at app start). The legacy build also runs on
  // browsers a little behind current. Bump VERSION only after trying a plan PDF.
  PDFJS: { VERSION: "6.4.299", BASE: "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.4.299/" },
  // Sheet sizes the workspace can name (inches, short side first) and the stated scales offered as presets.
  SHEETS: [
    ["Letter", 8.5, 11], ["Tabloid", 11, 17], ["ANSI C", 17, 22], ["ANSI D", 22, 34], ["ANSI E", 34, 44],
    ["ARCH B", 12, 18], ["ARCH C", 18, 24], ["ARCH D", 24, 36], ["ARCH E1", 30, 42], ["ARCH E", 36, 48],
    ["A4", 8.27, 11.69], ["A3", 11.69, 16.54], ["A2", 16.54, 23.39], ["A1", 23.39, 33.11], ["A0", 33.11, 46.81],
  ],
  SCALE_PRESETS: [10, 20, 30, 40, 50, 60, 100, 200].map((perInch) => ({ perInch, unit: "ft", label: `1 in = ${perInch} ft` })),
  UNDO_STEPS: 80,
  SNAP_PX: 14, // a map click within this many pixels of a parcel corner snaps to it (Alt places freely)
};

// ---- Plans layer (hosted feature layer of georeferenced plans) ----
// The layer is not in the web map: the app loads it by item ID when it is first needed. With no ITEM_ID (empty, or a
// placeholder starting with PLANS_LAYER) the Plans features are off and everything else works.
export const PLANS = {
  ITEM_ID: "bc5d536d70444c7dbe3bf90906883ff4",
  LAYER_INDEX: 0,
  EXCLUDE_TITLES: [CALL_LOG_VIEW_TITLE, ...NOTES_MAP_TITLES, ...PLANS_MAP_TITLES], // layer titles whose features Plans never offers (the Call log view, section 51; the badges)
  COVER_MIN: 0.8, // a plan covering at least this share of the selected parcel is "on" it, otherwise "neighboring"
  // The plans search for a selected feature that isn't a parcel (a parcel keeps its own: shrunk by
  // WHATS_HERE.STRICT_TOLERANCE_FT, coverage COVER_MIN). A polygon is searched shrunk the same way and is "on" when a plan
  // covers COVER_MIN of it or COVER_MIN of the plan is inside it. A line is searched buffered by LINE_BUFFER_FT and is
  // "on" with at least LINE_MIN_OVERLAP_FT of it inside a plan; a point, buffered by POINT_BUFFER_FT, when a plan
  // contains it (digitized centerlines and points sit a little off the plans). The search shape is generalized by
  // QUERY_GENERALIZE_FT; coverage uses the full-precision geometry. At most MAX_PLANS are read.
  SEARCH: { LINE_BUFFER_FT: 15, POINT_BUFFER_FT: 10, LINE_MIN_OVERLAP_FT: 5, MAX_PLANS: 200, QUERY_GENERALIZE_FT: 1 },
  // Where map clicks snap to in the workspace for a subject that isn't a parcel: "selected" (its own vertices) and
  // "parcels_in_view" (parcel corners in view, only while the view is at most MAX_EXTENT_FT across, at most MAX_CORNERS).
  // A parcel keeps today's snapping (the parcel corners in view).
  SNAP: { SOURCES: ["selected", "parcels_in_view"], MAX_EXTENT_FT: 2500, MAX_CORNERS: 5000 },
  // The rough placement of a long sheet along a selected line (lineSeed.js): one whole-sheet placement at the stated
  // scale, fitted through points every SAMPLE_SPACING_FT of the line (internal, never pins). A line within
  // AUTO_START_TOL of the plan's length starts at its own start (or end, flipped) without a click.
  SEED: { SAMPLE_SPACING_FT: 100, AUTO_START_TOL: 0.1 },
  // Long road plans placed as a chain of pieces (chainFit.js): pins along the road cut the sheet, and each piece is fitted
  // rigidly between its two pins. FIT_EXACT_DEFAULT: "Fit pins exactly" (the scale follows the pins) starts ticked;
  // unticked, each piece keeps the stated scale and splits its miss between its pins. Two pins closer than MIN_PIN_PX
  // sheet pixels (columns) can't hold a piece. PIECE_OVERLAP_PX: extra source pixels on the right of each cut, against a
  // hairline gap. The readout is flagged when a piece's scale is off the stated one by more than WARN_SCALE_PCT, a seam
  // jogs at its pin by more than WARN_JOG_FT or at the sheet edges by more than WARN_EDGE_JOG_FT, or kinks by more than
  // WARN_KINK_DEG (guesses, to tune on real plans).
  // CONTENT_MARGIN_PT (section 71): a piece of a plan mosaic shows only the rows its views paint in its columns, plus this
  // margin (room for the line weight's halo), never the whole mosaic's height.
  CHAIN: {
    FIT_EXACT_DEFAULT: true, MIN_PIN_PX: 3, PIECE_OVERLAP_PX: 1, MAX_PINS: 16,
    WARN_SCALE_PCT: 0.5, WARN_JOG_FT: 2, WARN_EDGE_JOG_FT: 5, WARN_KINK_DEG: 0.5,
    CONTENT_MARGIN_PT: 18,
    // section 72: a piece over one canvas's limits at its own ceiling (tall, at a bend) is rendered in bands of at most
    // BAND_MAX_PIXELS (with halo) and saved as tiles, so the canvas limit never lowers it; over its byte budget, the bands
    // go quantized, then the dpi is lowered up to BAND_TRIES times
    BAND_MAX_PIXELS: 40e6, BAND_TRIES: 3,
  },
  // Line weight (thicken.js): darker, thicker lines so a plan reads over imagery, for any plan, in the PNG only (the PDF
  // is never changed). PRESETS: Light / Medium / Heavy in points of added line weight at the plan's print scale (pixels =
  // pt x dpi / 72 at each size the budget search tries; tune by eye). LEVELS: the levels applied with any preset (at or
  // below BLACK goes black, at or above WHITE goes white, GAMMA between; THRESH when "Binarize" is ticked). COLOR false:
  // the image is made grey (smaller); true keeps colours (each channel thickened). DEFAULT: the starting choice.
  THICKEN: {
    PRESETS: { LIGHT: 0.35, MEDIUM: 0.7, HEAVY: 1.2 },
    // Sharpen: an unsharp mask at the saved image's own pixels, for fidelity without width (thicken.sharpenPlane). The
    // amount scales each pixel's difference from the mean around it (1 doubles it). With or without a line weight;
    // DEFAULT_SHARPEN is the amount a new plan starts with (0, off).
    SHARPEN: { LIGHT: 0.5, MEDIUM: 1, STRONG: 2 },
    DEFAULT_SHARPEN: 0,
    LEVELS: { BLACK: 90, WHITE: 225, GAMMA: 1, THRESH: 128 },
    COLOR: false,
    DEFAULT: "off",
  },
  // Field names on the layer, one place to rename them.
  FIELDS: {
    NAME: "plan_name", TYPE: "plan_type", DATE: "plan_date", STATUS: "status", NOTES: "notes", SUPERSEDES: "supersedes",
    SRC_PDF_NAME: "src_pdf_name", SRC_PAGE: "src_page", SHEET_SIZE: "sheet_size", STATED_SCALE: "stated_scale",
    WKID: "wkid", FIT_TYPE: "fit_type", TRANSFORM_JSON: "transform_json", WORLD_FILE: "world_file",
    RMS_FT: "rms_ft", LOO_RMS_FT: "loo_rms_ft", MAX_RES_FT: "max_res_ft", POINT_COUNT: "point_count",
    SNAPPED_COUNT: "snapped_count", ACCURACY_CLASS: "accuracy_class", IMG_WIDTH: "img_width", IMG_HEIGHT: "img_height",
    RENDER_DPI: "render_dpi", SCALE_FACTOR: "scale_factor", COMPRESS_TIER: "compress_tier", ORIG_BYTES: "orig_bytes",
    FINAL_BYTES: "final_bytes", TILE_COUNT: "tile_count", PDF_ATTACHED: "pdf_attached",
    // Added by hand in ArcGIS Online for long road plans; all allow null, and the code works while they don't exist yet
    // (a missing field reads as empty and isn't written). GROUP_ID: String 64, the same GUID on every piece of one plan
    // (empty: a one-piece plan). PIECE_NO: Integer, 1 to N in sheet order. SERVER_LOCATION: String 1,000, the full path of
    // the original PDF on the local server, written to every piece.
    GROUP_ID: "group_id", PIECE_NO: "piece_no", SERVER_LOCATION: "server_location",
    // Links to the features a plan is about (section 64), added by hand in AGOL; all allow null, every piece of a plan
    // carries the same values (like SERVER_LOCATION). SOURCE_LAYER: String 32, a key of PLANS.LINKS.SOURCES.
    // SOURCE_ID: String 4000, the linked features' IDs as ";ID;ID;" (planLinks.encodeIds). SOURCE_LABEL: String 255,
    // readable text for the list and AGOL, never matched on. SPOTLIGHT: Small integer, 1 = featured (set by hand in AGOL;
    // Atlas only reads it). Without SOURCE_LAYER and SOURCE_ID links are off and everything works as before.
    SOURCE_LAYER: "source_layer", SOURCE_ID: "source_id", SOURCE_LABEL: "source_label", SPOTLIGHT: "spotlight",
  },
  // Plans linked to their features (section 64): a plan started from a parcel, a development or a road segment is linked
  // to it (and to the other selected features on that layer), and found by the link instead of its footprint.
  // SOURCES: the three link layers. The KEYS NEVER CHANGE once links exist (they are stored in source_layer).
  //   parcels: the panel's parcel layer, by TAXIDNUM exactly as stored; developments: the layer titled `title` inside
  //   the group titled `group`, by NAME exactly as stored (section 66: NAME must be unique among developments; two with
  //   one name are both linked); roads: `title`, or while it is null the layer Road search found. gid: the ID is a
  //   GlobalID, stored normalized (no braces, upper case, contactLogic.gidKey); gid false: matched exactly as stored.
  //   labelField: the field the readable label comes from (else the layer's display field).
  // SEP: the separator in source_id (";ID;ID;", so one ID matches with LIKE '%;ID;%'). MAX_IDS: the most features one
  // plan can link (4,000 characters hold about 100 GlobalIDs). LABEL_MAX: labels shown in the workspace's "Linked to" row.
  LINKS: {
    ENABLED: true,
    SOURCES: {
      parcels: { parcelLayer: true, idField: SEARCH.ID_FIELD, gid: false, noun: "parcel", nouns: "parcels" },
      developments: { title: "Developments", group: "Boundaries", idField: "NAME", gid: false, labelField: "NAME", noun: "development", nouns: "developments" },
      roads: { title: SEARCH.ROAD.LAYER_TITLE, road: true, idField: "GlobalID", gid: true, nameFields: SEARCH.ROAD.NAME_FIELDS, noun: "road segment", nouns: "road segments" },
    },
    SEP: ";",
    MAX_IDS: 100,
    LABEL_MAX: 5,
    SOURCE_LABEL_MAX: 255,
    TEXT: {
      OFF: "Plans: the Plans layer has no source_layer and source_id fields yet, so plan links are off (add them in ArcGIS Online, section 64).",
      LINKED_TO: "Linked to",
      NOT_LINKED: "Not linked",
      NOT_LINKED_FROM: (layer) => `Not linked. Plans started from ${layer} are found by location.`,
      USE_SELECTION: "Use current selection",
      LINK_TO_SELECTION: "Link to selection",
      REMOVE_LINKS: "Remove links",
      REMOVE_ONE: (label) => `Remove ${label}`,
      COUNT: (n, src) => `${n} ${n === 1 ? src.noun : src.nouns}`,
      MORE: (n) => `and ${n} more`,
      SEGMENTS: (n) => `${n} segment${n === 1 ? "" : "s"}`,
      // "3 road segments linked; 2 features on Parcels were not linked." parts: [{ count, title }]
      IGNORED: (linked, parts) => `${linked} linked; ${parts.map((p) => `${p.count} feature${p.count === 1 ? "" : "s"} on ${p.title}`).join(", ")} ${parts.length === 1 && parts[0].count === 1 ? "was" : "were"} not linked.`,
      TOOK: (what) => `Took ${what} from the selection.`,
      NOTHING_TO_LINK: "Nothing in the selection is on a parcel, development or road layer.",
      UNLINKED_REVIEW: "This plan isn't linked. It will only be found by location.",
      TOO_MANY: (max) => `A plan can link at most ${max} features.`,
      BAD_ID: (id, sep) => `The ID "${id}" contains "${sep}", which links can't store.`,
      CONFIRM_LINK: (name, what) => `Link "${name}" to ${what}?`,
      CONFIRM_REMOVE: (name) => `Remove the links of "${name}"? It will then only be found by location.`,
      SAVE_FAILED: (message) => `Couldn't change the links: ${message}`,
      GROUP_PARCEL: "Linked to this parcel",
      GROUP_DEVELOPMENT: "Linked to this development",
      GROUP_SEGMENT: "Linked to this segment",
      // the console, once a session: plans whose stored IDs are GlobalIDs on a source that no longer links by GlobalID
      // (developments link by NAME since section 66); Jackson relinks them with Link to selection
      RELINK: (sourceKey, names) => `Plans: relink: ${names.join("; ")} (linked to ${sourceKey} by GlobalID; ${sourceKey} now link by name. Select the feature and use Link to selection.)`,
    },
  },
  // The Plans block (section 64): tabs like the Activity block. TAB_KEY: the last tab used (per browser).
  BLOCK: {
    TAB_KEY: "parcelviewer.plansTab",
    PAGE_SIZE: 20,
    ZOOM_EXPAND: 1.2,
    READ_MAX: 500, // records read for All and Featured (grouped into plans in the browser)
    // the All tab's filters (section 69: All was Recent): a search starts at SEARCH_MIN_CHARS characters, SEARCH_DELAY_MS
    // after the last key
    ALL: { SEARCH_MIN_CHARS: 2, SEARCH_DELAY_MS: 250 },
    TEXT: {
      TAB_FEATURE: "This feature", TAB_ALL: "All", TAB_FEATURED: "Featured", TAB_ON_MAP: "On the map",
      TYPE: "Type", TYPE_ALL: "All types", SEARCH: "Search", SEARCH_PLACEHOLDER: "Search plans",
      COUNT: (n) => `${n} plan${n === 1 ? "" : "s"}`,
      COUNT_OF: (shown, total) => `${shown} of ${total} plan${total === 1 ? "" : "s"}`,
      NO_MATCH: "No plans match.",
      CLEAR_FILTERS: "Clear filters",
      TYPE_OFF_CONSOLE: "Plans: the Plans layer's plan type field can't be read, so the All tab has no Type filter (search still works).",
      HEADING: "Plans",
      HEADING_ON_MAP: (n) => `${n} on the map`,
      ON_MAP_MARK: "On the map",
      FEATURED_MARK: "Featured",
      EMPTY_RECENT: "No plans yet.",
      EMPTY_FEATURED: "No featured plans yet.",
      FEATURED_OFF: "Featured plans aren't set up yet.",
      FEATURED_OFF_CONSOLE: "Plans: the Plans layer has no spotlight field, so the Featured tab is empty (add it in ArcGIS Online, section 64).",
      EMPTY_ON_MAP: "No plans on the map. Use Show on map from any list.",
      PLANS_OFF: "The Plans layer is off.",
      TURN_ON: "Switch it on",
      SHOW_OLDER: "Show older",
      LOADING: "Loading plans…",
      FAILED: (message) => `Couldn't read the plans: ${message}`,
      ZOOM: "Zoom to",
      MORE: "More actions",
    },
  },
  // The "Plans" layer in Records (plansMap.js, section 64): a hatch on linked parcels and developments, a band behind
  // linked roads along the plan. COLOR per mode (a purple: not a highlight preset, the notes blue, the contacts teal or
  // the follow-up amber and red). HATCH: the line fill style and alpha, its outline width; BAND: width and alpha behind
  // the road line; HOVER: the whole plan drawn stronger while the pointer is on it or on its row.
  MAP: {
    ENABLED: true,
    LAYER_TITLE: PLANS_MAP_TITLE, // inside NOTES.MAP.GROUP_TITLE ("Records")
    HATCH_TITLE: PLANS_MAP_HATCH_TITLE, BAND_TITLE: PLANS_MAP_BAND_TITLE, // the drawing layers (list-hidden)
    LAYER_ID: "atlas-plans-links", // stable; never change once users have saved visibility
    HATCH_ID: "atlas-plans-links-hatch", BAND_ID: "atlas-plans-links-band",
    DEFAULT_VISIBLE: true,
    COLOR: { light: "#7a3fc0", dark: "#b48cf2" },
    // HATCH: 45° lines (a CIM hatch fill, so the spacing can be set): SEPARATION_PT apart, LINE_PT wide, at ALPHA
    HATCH: { STYLE: "forward-diagonal", ALPHA: 0.75, OUTLINE_PT: 1, SEPARATION_PT: 6, LINE_PT: 1 },
    // where a hatch is drawn (section 66): a source listed here has its hatch directly above that source's hatch (so the
    // development hatch sits with the parcel hatch, directly above the parcel layer, never inside "Boundaries", which may
    // draw below the parcel fill); a source not listed, or whose listed source isn't on the map: directly above itself
    HATCH_ABOVE: { developments: "parcels" },
    // BAND (section 65): its width follows the view's scale (a size visual variable on $view.scale, these stops,
    // interpolated between them and held past the first and last); WIDTH_PT is the legend swatch's width
    BAND: { WIDTH_PT: 10, ALPHA: 0.45, WIDTH_BY_SCALE: [{ scale: 1200, pt: 14 }, { scale: 3000, pt: 10 }, { scale: 6000, pt: 6 }, { scale: 24000, pt: 3 }] },
    // HOVER: the lit plan; BAND_EXTRA_PT: how much wider than the band at the current scale
    HOVER: { ALPHA: 0.95, OUTLINE_PT: 2, BAND_EXTRA_PT: 2 },
    // at this scale and closer the linked features are read at full precision (read again once when the scale crosses
    // it); zoomed out they are generalized to the resolution of this scale (never more than a pixel off)
    FULL_PRECISION_SCALE: 2400,
    // zoomed out past DOT_SCALE (the notes badges' threshold) a parcel or development plan is one dot (on its largest
    // linked feature, at the badge's inside point, offset OFFSET_PT screen points so it sits beside the badge, not on
    // it); more plans on one feature step STACK_STEP_PT farther left, up to MAX_STACK dots (the last one names the rest)
    DOT_SCALE: 6000,
    // section 73: the offset only where the feature shows a notes badge (else the first dot sits on the anchor itself);
    // OFFSET_BY_SCALE [[scale, factor], ...] shrinks it zoomed out (straight lines between stops, the ends held), and the
    // dot stays inside the feature's extent on screen; a feature under MIN_FEATURE_PT across keeps the fixed gap
    DOT: { SIZE_PT: 7, OUTLINE_PT: 1, OFFSET_PT: [-9, 0], STACK_STEP_PT: 8, MAX_STACK: 3, HOVER_SIZE_PT: 10,
      OFFSET_BY_SCALE: [[6000, 1], [12000, 0.75], [24000, 0.5]], MIN_FEATURE_PT: 6 },
    // a plan shown on the map (and visible) loses its own hatch and band at this scale and closer (its image says it);
    // zoomed out past it, its dot or thin band is back. Other plans keep theirs.
    SHOWN_HIDE_SCALE: 6000,
    // a plan shown on the map: its image layer (at the map's top level, under Records) and its row inside the "Plans" group
    // have ids with this prefix (the stable marker: never its title), for this session only (never in the remembered visibility)
    SHOWN_LAYER_ID_PREFIX: "atlas-plan-",
    SHOWN_ROW_SUFFIX: "-row", // the listed row of a shown plan in Records > Plans (its image layer stays at the map's top level: a blend mode works only within its own group)
    QUERY_CHUNK: 200,
    GENERALIZE_FT: 1,
    HOVER_MS: 250, // the tooltip shows after the pointer rests this long on a plan's feature
    HOVER_EXIT_MISSES: 2, // the hover ends after this many hit tests in a row find nothing (as the badges')
    DATE_FORMAT: { month: "short", day: "numeric", year: "numeric" }, // the tooltip's plan date
    TEXT: {
      LEGEND_AREA: "Plan (parcel or development)",
      LEGEND_ROAD: "Plan (road)",
      PIECES: (n) => `${n} pieces`,
      FEATURES: (n, src) => `${n} ${n === 1 ? src.noun : src.nouns}`,
      // the hover tooltip, one line per plan: "Lot 12 Land Development · Jul 15, 2026 · 3 parcels" (PIECES when the plan
      // has several pieces); a road plan: its name and date only, no count ("2012 West Whitehall · Jun 3, 2026")
      TIP_LINE: (parts) => parts.filter(Boolean).join(" · "),
      MORE_PLANS: (n) => `+${n} more plan${n === 1 ? "" : "s"}`,
      MISSING: (n) => `Plans: ${n} linked feature${n === 1 ? " no longer exists or isn't" : "s no longer exist or aren't"} on the map (nothing drawn for ${n === 1 ? "it" : "them"}).`,
      FAILED: "Plans: couldn't build the plan links on the map; keeping the last drawing.",
    },
  },
  TYPES: ["Subdivision", "Land development", "As-built", "Survey", "Stormwater", "Utility", "Other", "Capital Project - Paving"], // the plan type list
  NAME_MAX: 200, // field lengths on the layer
  NOTES_MAX: 1000,
  SERVER_LOCATION_MAX: 1000,
  // Whether "Attach source PDF" starts ticked. Off: the PDF stays on the server (SERVER_LOCATION) and the image gets the
  // whole byte budget. A plan being edited keeps the state it was saved with.
  ATTACH_SOURCE_PDF_DEFAULT: false,
  // transform_json longer than this goes in a georef.json attachment instead (the layer's own limit is whatever the field was made with)
  TRANSFORM_JSON_MAX_CHARS: 32000,
  LIST_MAX: 200, // plans read for one parcel
  REVIEW_MAX_PARCELS: 500, // parcels read when the Review step counts what a footprint covers
  // The saved image's resolution comes from this byte budget: the largest that fits, never above the page's native
  // detail. Every same-size form is tried first (as rendered, lossless, a 256-color palette, then JPEG for scans and
  // photos); only then is the size reduced, by a search on the byte ratio. Tiles are the last resort.
  COMPRESSION: {
    TARGET_BYTES: 9500000, // under 10 MB and under 10 MiB
    // "combined": the image gets TARGET_BYTES less the source.pdf when the PDF is attached ("Attach source PDF" ticked; the
    // limit is for both together), and all of TARGET_BYTES when it isn't;
    // "per_file": the image gets all of TARGET_BYTES. A PDF over TARGET_BYTES isn't attached, so then nothing is reserved.
    BUDGET: "combined",
    // The size search: the first step is s * sqrt(budget / bytes) * SAFETY, later ones use the measured byte curve; it
    // stops within TOLERANCE under the budget or after MAX_ATTEMPTS encodes, keeping the largest attempt that fit.
    SEARCH: { MAX_ATTEMPTS: 5, TOLERANCE: 0.03, SAFETY: 0.97 },
    PROBE_MAX_PIXELS: 12e6, // step 2's size estimate renders and encodes two probes of the crop, the larger at most this big
    JPEG_QUALITY_START: 0.95,
    JPEG_QUALITY_FLOOR: 0.85, // also the quality a JPEG is reduced in size at
    TILE_MAX_BYTES: 8000000, // each tile of a tiled plan
    TILE_MAX_SIDE_PX: 8192, // longest side of a tile (tiles only; a single image is shown downscaled to PLAN.MAX_DIM)
    FLAT_SHARE: 0.95, // linework with this share of its pixels in 16 colors counts as flat: it is reduced to a palette, never JPEG
  },
};

// ---- Plan mosaic (several plan views on one page, joined into one sheet: mosaic*.js, joinSeam.js) ----
export const MOSAIC = {
  // joinSeam.js thresholds, as in the prototype (reference/plan-tools/join): ink 0 = paper .. 1 = black. INK: what counts
  // as a line (grey CAD lines are about 0.4); TICK_INK: station ticks, often thin light-grey strokes. Auto join searches
  // views larger than REDUCED_MAX_DIM px on a reduced copy, then refines at full size.
  SEAM: { INK: 0.25, TICK_INK: 0.12, REDUCED_MAX_DIM: 1300 },
  // The clips are rendered for joining at JOIN_DPI (the prototype's 2x is 144 dpi), less where the PDF holds less or a
  // clip would pass JOIN_MAX_PIXELS. Only for the join: the mosaic is rendered from the PDF again for placing and saving.
  JOIN_DPI: 150,
  JOIN_MAX_PIXELS: 16e6,
  // Point pair and tick clicks snap to a corner or a line within this many screen pixels (Alt: no snap).
  SNAP_PX: 10,
};

// ---- Plan display (saved plans on the map, plansOnMap.js) ----
export const PLAN = {
  WKID: GEOREF.WORKING_WKID, // coordinate system of the world file: the one working CRS (2271, NAD83 / Pennsylvania North, ftUS)
  MAX_DIM: 4096, // longest side in pixels; bigger images are scaled down for the GPU
  OPACITY: 1, // a plan shown on the map starts at this, and its opacity slider resets to it
  PLACING_OPACITY: 0.7, // the sheet being placed in the georeferencing workspace (the map shows through it)
  // Zoomed in on a shown plan, the part in view is cut from the full-size saved image (planDetail.js). Full-size images
  // are decoded for that and kept, most recently used first, up to DETAIL_CACHE_MP megapixels (4 bytes each in memory).
  DETAIL_CACHE_MP: 64,
};

// ---- Notes (a historical note log for any selected feature: notesLogic.js, notesLayer.js, notesStore.js, notes.js) ----
// A hosted POINT layer created by hand in AGOL (append only: users add and update, never hard delete), loaded by item ID
// and never added to the map. With no ITEM_ID (empty, or a placeholder starting with NOTES_LAYER) the button is hidden,
// with one console warning.
// A note belongs to a feature by SOURCE_LAYER (a key below) and SOURCE_ID (the feature's ID value, exactly as built),
// never by object id, item ID or layer title, so the pop-up can later join on those two fields in Arcade.
// FIELDS: the app's own fields. The author and time come from editor tracking (the layer's editFieldsInfo), which must
// be on. STATUS: a note is never deleted; Retract sets it to RETRACTED.
// OPTIONAL_FIELDS: keys of FIELDS a layer may lack: without one, Notes works and leaves that part out (URL: no link input),
// with one console warning. URL: one optional link per note (noteUrl.js): at most URL_MAX_CHARS, URL_PROTOCOLS only;
// a link with no scheme that looks like a domain gets https://.
// ENTRY_TYPE, EVENT_DATE, ORIGIN, CHANGES: the activity log's fields (activityLogic.js). Without all four, a source's
// `activity` (field changes) is off and its notes are plain notes, with one warning and one status notice. Old rows
// with nulls read as ENTRY_TYPES.COMMENT, the creation date, ORIGINS.APP and no changes. FIELD_TYPES: a field's type
// when it isn't text.

// Names for the assignee list of the Citizen Requests activity (Jackson fills it). Typing another name stays allowed:
// the layer field is plain text.
export const ASSIGNEES = [];

// ---- Citizen Requests in the activity system (section 76; requestsLogic.js, requestDialog.js, requests.js, requestsTab.js, requestRows.js) ----
// The ArcGIS Instant App stays in use; Atlas works beside it. Two layers, one job each, joined by reqid: the requests
// layer is the current state, the notes layer its history (source_layer "requests", source_id = reqid). Requests are
// never copied into the notes layer. ENABLED false: Atlas is exactly as before this section (Notes on a request is the
// plain activity log of section 49; ?request= still opens it).
// The labels stored in changes_json for the request's fields (Atlas and the detector notebook write the same ones).
const REQUEST_LABELS = { STATUS: "Status", ASSIGNED_TO: "Assigned to", RESOLUTION: "Resolution", RESOLUTION_DATE: "Resolved on", CLOSED_BY: "Closed by", PUBLIC: "Public" };
export const REQUESTS = {
  ENABLED: true,
  SOURCE_KEY: "requests", // the NOTES.SOURCES key
  // the status field's coded values, exactly (Survey123 sets Submitted). Active: not Completed and not Canceled.
  STATUS: { SUBMITTED: "Submitted", RECEIVED: "Received", IN_PROGRESS: "In Progress", COMPLETED: "Completed", CANCELED: "Canceled" },
  ACTIVE: ["Submitted", "Received", "In Progress"],
  CLOSED: ["Completed", "Canceled"],
  // a Submitted request is red (the Requests tab, For you) after this many weekdays (Mon to Fri, no holidays) unreviewed
  NEW_STALE_WEEKDAYS: 2,
  // the roster's Atlas role (NOTES.CONTACT.ROSTER.FIELDS.ATLAS_ROLE, section 83; the role column in section 81) whose
  // people see Submitted requests in For you. A role, never a person; roles never go into a URL, the notes layer or the
  // flow.
  INTAKE_ROLE: "Request intake",
  FORWARD_DAYS: 3, // a forward's default due day: this many weekdays ahead
  // assignedto with several people (section 83: a forward to several): their roster names joined in pick order; "Mine"
  // splits on it (trimmed, case ignored)
  ASSIGNEE_SEP: ", ",
  // The requests layer's fields. The four personal fields (the requester's name, phone and email) are read only to show
  // them in the request dialog and for the requester's mailto: link: never written to the notes layer, a log entry, a
  // label, the console, a URL or the Power Automate flow. created: the Survey123 submission (editor tracking).
  // Not used yet (section 76, later): assetglobalid, assignmentglobalid, source.
  FIELDS: {
    id: "reqid", status: "status", assignedTo: "assignedto", resolution: "resolution", resolutionDate: "resolutiondt",
    created: "created_date", legacyNotes: "notes", category: "reqcategory", type: "reqtype", details: "details",
    location: "locdesc", publicView: "publicview",
    // closedBy (section 83): the roster name of whoever completed or canceled the request (Complete and Cancel write it;
    // going back clears it). Optional: without the field on the layer, nothing is written (one console line).
    closedBy: "closedby",
    firstName: "pocfirstname", lastName: "poclastname", phone: "pocphone", email: "pocemail",
  },
  LABELS: REQUEST_LABELS,
  URL_PARAM: "request", // ?request=<reqid> (the new-request email's link)
  // a contact with the requester: its contact_name is TEXT.REQUESTER (never the real name); EMAIL_METHOD is the
  // contact_method code Email requester logs; REQUESTER_CUSTOMER_TYPE a customer_type code to preset (null: none)
  EMAIL_METHOD: "Email",
  // The requester emails (section 85; plain text, opened with a mailto: link in the user's own mail program).
  // TEMPLATES.received: offered after Mark received ("Send the received email?"); TEMPLATES.closed: the feedback survey,
  // offered after Complete (and after Cancel when "Canceled" is in SURVEY_ON) and only when SURVEY_URL is set. Each has a
  // subject, a body and the note its confirm line starts with. Placeholders: {pocfirstname} (the requester's first name;
  // "Hello {pocfirstname}," reads "Hello," without one), {reqcategory}, {reqtype}, {reqid}, {dashboardUrl},
  // {surveyUrl}, {signature}; an unknown one stays as written (one console warning). The requester's address and first
  // name are only ever in the mailto: link. MAX_MAILTO: past this many characters the link may be cut off by some mail
  // programs (it still opens, with a one-line warning). The Email requester button sends a blank email whose subject
  // is TEXT.BLANK_SUBJECT.
  EMAIL: {
    SIGNATURE: "Ferguson Township\n3147 Research Drive\nState College, PA 16801\n814-238-4651", // Jackson fills
    DASHBOARD_URL: "https://citizen-problem-reporter-fergusontwp.hub.arcgis.com", // the public Citizen Reporter dashboard; Jackson fills
    SURVEY_URL: "https://arcg.is/1PvD142", // the satisfaction survey; Jackson fills (empty: the survey prompt doesn't show)
    SURVEY_ON: ["Completed"], // add "Canceled" to offer the survey on cancel too
    MAX_MAILTO: 2000,
    TEMPLATES: {
      received: {
        subject: "{reqcategory} Request",
        body: "Hello {pocfirstname},\n\nThis is an email generated by the Ferguson Township Citizen Reporter confirming that we have updated the status of your recently submitted request to “Received.”\n\nThe request will now be assigned to the appropriate Department for review. We will contact you promptly if further information is required. You can also use the Citizen Reporter Dashboard to view updates and track the progress of submitted requests at any time:\n\n{dashboardUrl}\n\nThank you for your active participation in this process. We appreciate your valuable input in our efforts to create a safer community.\n\n{signature}",
        note: "Received email sent.",
      },
      closed: {
        subject: "We Value Your Feedback",
        body: "Hello {pocfirstname},\n\nYou are receiving this e-mail because we recently resolved your {reqcategory} - {reqtype} request through the Citizen Request Center. Your feedback is important to us. Please take a moment to complete the survey below about your experience:\n\n{surveyUrl}\n\nThank you in advance for your participation. We appreciate the time you have taken and will actively use your feedback to improve our services.\n\n{signature}",
        note: "Feedback survey sent.",
      },
    },
    TEXT: {
      RECEIVED_ASK: "Send the received email?",
      SEND_EMAIL: "Send email",
      SURVEY_ASK: "Send the feedback survey?",
      SEND_SURVEY: "Send survey",
      NOT_NOW: "Not now",
      BLANK_SUBJECT: "Your request {reqid}", // Email requester (the button): a blank email with only this subject
      HINT: "Add anything else, or leave as is.", // under the prefilled note
      TOO_LONG: "This email may be cut off in some mail apps.",
      NO_EMAIL: "No email on this request", // the email actions' tooltip when the request has no valid address
      UNKNOWN: (names) => `Requester email: unknown placeholder${names.length === 1 ? "" : "s"} left as written: ${names.join(", ")}`,
      SURVEY_URL_MISSING: "Requester email: REQUESTS.EMAIL.SURVEY_URL is empty, so the feedback survey isn't offered.",
    },
  },
  REQUESTER_CUSTOMER_TYPE: null,
  // how a date is written in changes_json's labels ("Dec 1, 2026"; en-US, as the detector writes it)
  DAY_FORMAT: { month: "short", day: "numeric", year: "numeric" },
  // The Requests tab (section 81; the To-Do's request half until then): the requests in groups by status, its own
  // filters, which also filter the request points on the map. FILTER_KEY: its filters, per browser (".v1": a new key, so
  // every browser starts once from the defaults; OLD_FILTER_KEYS, the To-Do's, are removed when it starts). DEFAULTS:
  // STATUS one of active, submitted, received, inprogress, closed, all; MINE: Mine only ticked. MAX_READ: requests read
  // for the list. SYMBOL_PT: a row's dot, the request's own map symbol previewed at this size (points; section 77; 10
  // until section 82, then 50% larger).
  TAB: {
    FILTER_KEY: "parcelviewer.requestsTabFilters.v1", OLD_FILTER_KEYS: ["parcelviewer.todoFilters", "parcelviewer.todoFilters.v2"],
    DEFAULTS: { STATUS: "active", MINE: false },
    MAX_READ: 2000, SYMBOL_PT: 15,
  },
  // the Requests tab's "Closed, last N days" (on resolutiondt; a closed request without one, on its submission)
  CLOSED_WINDOW_DAYS: 30,
  TEXT: {
    // the Requests tab (section 81): its filters, groups and rows
    STATUS: "Status",
    STATUS_OPTIONS: { active: "Active", submitted: "Submitted", received: "Received", inprogress: "In progress", closed: (d) => `Closed, last ${d} days`, all: "All" },
    MINE_ONLY: "Mine only",
    RESET: "Reset filters",
    GROUPS: { new: "New · needs review", received: "Received", inprogress: "In progress", completed: "Completed", canceled: "Canceled" },
    STALE: (n) => `${n} weekday${n === 1 ? "" : "s"} unreviewed`,
    DAYS_OPEN: (n) => (n < 1 ? "opened today" : `${n} day${n === 1 ? "" : "s"} open`),
    DUE: (day) => `due ${day}`,
    NOT_FORWARDED: "Not forwarded",
    EMPTY: "No active requests.",
    EMPTY_FILTERED: "No requests match these filters.",
    LOADING: "Loading requests…",
    FAILED: (why) => `Couldn't load the requests: ${why}`,
    LAYER_MISSING: "Citizen Requests: no layer of that title in the map; the Activity block has no Requests tab.",
    SEP: " · ",
    // the request dialog
    HEADING: (id) => `Request ${id}`,
    // section 94: under the header while the Requests tab's filters would hide this request on the map (it is shown
    // anyway while it is the active feature); Show all resets the Requests filters
    HIDDEN_BY_FILTERS: "Shown on the map, but hidden by the Requests filters.",
    SHOW_ALL: "Show all",
    LOCATION: "Location",
    DETAILS: "Details",
    REQUESTER: "Requester",
    ASSIGNED_TO: "Assigned to",
    CLOSED_BY: "Closed by", // the dialog's header grid, once closed (section 83)
    CLOSED_BY_MISSING: "Citizen Requests: the layer has no closedby field (REQUESTS.FIELDS.closedBy), so Complete and Cancel don't record who closed it.",
    PUBLIC: "Public",
    // section 94 (replaces section 76's decision 5, read only): staff who can update the requests layer change publicview
    // from the dialog, with one confirm line; saved with the domain's own codes and a change entry ("Public: Yes → No")
    PUBLIC_SWITCH: "Shown on the public dashboard",
    // the switch's visible label, by its state (section 94, after Jackson's review)
    PUBLIC_ON: "Shown on the public dashboard",
    PUBLIC_OFF: "Hidden from the public dashboard",
    PUBLIC_ASK_SHOW: "Show this request on the public dashboard?",
    PUBLIC_ASK_HIDE: "Hide this request from the public dashboard?",
    PUBLIC_YES: "Confirm",
    PUBLIC_NO: "Cancel",
    YES: "Yes",
    NO: "No",
    STEPS_LABEL: "Status",
    // a status step clicked (section 77): every step but the current one is a button
    STEP_TO: (status) => `Change status to ${status}`,
    STEP_ASK: (from, to) => `Change status from ${from} to ${to}?`,
    STEP_NOTE: "Note (optional)",
    STEP_YES: "Change",
    STEP_NO: "Cancel",
    STEP_HIDDEN: "Submitted requests are hidden from the public view.",
    STEP_CLEARS: "The resolution date is cleared; the resolution text stays in the history.",
    RECEIVE: "Mark received",
    PROGRESS: "Mark in progress", // Received -> In Progress without forwarding (section 77)
    FORWARD: "Forward…",
    FORWARD_AGAIN: "Forward again…",
    COMPLETE: "Complete…",
    CANCEL: "Cancel…",
    EMAIL: "Email requester",
    FORWARD_TO: "Forward to",
    FORWARD_DUE: "Due by",
    FORWARD_MESSAGE: "Message",
    FORWARD_YES: "Forward",
    FORWARD_NEEDED: "Choose a person and a day.",
    RESOLUTION: "Resolution (shown to the public)",
    RESOLUTION_NEEDED: "Type the resolution first.",
    INTERNAL_NOTE: "Internal note (optional)",
    COMPLETE_YES: "Complete request",
    CANCEL_REASON: "Reason (shown to the public)",
    REASON_NEEDED: "Type the reason first.",
    CANCEL_YES: "Cancel request",
    BACK: "Cancel", // closes an action's form (section 77; it read "Back")
    SAVING: "Saving…",
    SAVED: (status) => `Saved: ${status}.`,
    RIGHTS: "Your account can't change this request. You can read its history and log a contact.",
    STAFF_FAILED: "Couldn't load the staff list. You can forward to yourself.",
    // the timeline
    FORWARDED: (name, day) => `Forwarded to ${name}${day ? ` · due ${day}` : ""}`,
    // a forward to several people (section 83): one line for the group, then each person's state
    FORWARDED_GROUP: (who, names, day) => `${who ? `${who} forwarded` : "Forwarded"} to ${names}${day ? ` · due ${day}` : ""}`,
    FORWARD_ROW: "Forwarded to you", // a forward's row in For you (section 81)
    FORWARD_ROW_SENT: "Forwarded by you", // a forward I sent outside the organization (section 91: its sender owns it)
    SUBMITTED_ROW: "Request submitted (public form)",
    TAG_DETECTED: "Detected",
    CLOSING_NOTE: (status) => `Follow-up closed: the request is ${String(status).toLowerCase()}.`,
    // Email requester: the address only ever in the mailto: link; the contact entry names the requester by REQUESTER_NAME
    REQUESTER_NAME: "Requester",
    EMAIL_LOGGED: "Emailed the requester.",
    EMAIL_ADDED: "Email logged",
    // after the mail opens, nothing is logged until the answer is Yes (section 77)
    EMAIL_ASK: "Did you send the email?",
    EMAIL_YES: "Yes, log it",
    EMAIL_NO: "No",
    EMAIL_NOTE: "Note (optional)",
    // ?request=
    NOT_FOUND: (id) => `Request ${id} not found`,
    NOT_FOUND_DETAIL: "The link may be old, or the request was removed.",
    BAD_PARAM: (param) => `?${param}= isn't a request ID; it is ignored.`,
    // the Layers entry when the Requests tab's filters aren't the defaults
    FILTERED_TITLE: (title) => `${title} · filtered`,
  },
};

export const NOTES = {
  ENABLED: true,
  ITEM_ID: "359b860d4ee54f9192124232591ce590",
  LAYER_INDEX: 0,
  FIELDS: {
    TEXT: "note_text", AUTHOR_NAME: "author_name", SOURCE_LAYER: "source_layer",
    SOURCE_ID: "source_id", SOURCE_ID_FIELD: "source_id_field",
    SOURCE_LABEL: "source_label", STATUS: "status", URL: "note_url",
    ENTRY_TYPE: "entry_type", EVENT_DATE: "event_date", ORIGIN: "origin", CHANGES: "changes_json",
    // The contact log (section 51). All nullable: old rows keep null. CONTACT: a logged phone call, email or visit
    // (entry_type contact); NAME, PHONE and EMAIL are personal: never in source_label, the dialog heading, the console or
    // a URL. LEGACY_ID: the Call Log record's GlobalID (the backfill only). FOLLOWUP: reaching back out to the customer;
    // DUE a date, TO the assignee's portal username, TO_NAME their full name (for display), OF on a closing entry: the
    // GlobalID of the entry whose follow-up it closes. Checked separately (contactLogic.checkContactFields): a missing
    // CONTACT field turns Log contact off, a missing FOLLOWUP field (or no GlobalID) turns follow-ups off.
    CONTACT: {
      METHOD: "contact_method", CUSTOMER_TYPE: "customer_type", TOPICS: "topics", PERMIT: "permit_submitted",
      NAME: "contact_name", PHONE: "contact_phone", EMAIL: "contact_email", STAFF: "staff_contact", LEGACY_ID: "legacy_id",
    },
    // TO_EMAIL (section 57): the assignee's email for a Power Automate flow, written when Atlas can find a valid one,
    // else null; never shown, logged or read back. Optional: without it on the layer, nothing is written and follow-ups
    // work as before.
    // FROM_EMAIL (section 78): the sender's email (the signed-in user's, from the roster), written on every entry that
    // creates a follow-up, for the flow's CC and Reply To. Optional, like TO_EMAIL; never shown, logged or read back.
    // GROUP (section 83): the shared key (a GUID without braces) of the follow-ups created together (a forward or a
    // contact to several people); Mark done by any member closes them all. Optional: without it every follow-up is a
    // group of one, with one console line.
    // CC (section 85): the sender's email on the FIRST member of a group only (pick order; a group of one on its only
    // member; empty when the sender is that first recipient), so the flow's CC is this field and the sender gets one
    // copy, not one per recipient. FROM_EMAIL stays on every member (Reply To). Never on a closing or a due date
    // change. Optional, like the emails.
    // EXTERNAL (section 91, small integer): 1 when the follow-up's recipient is outside the organization (the flow mails
    // them without an Atlas link). Optional: without it, people outside the organization can't be picked.
    FOLLOWUP: { DUE: "followup_due", TO: "followup_to", TO_NAME: "followup_to_name", OF: "followup_of", TO_EMAIL: "followup_to_email", FROM_EMAIL: "followup_from_email", GROUP: "followup_group", CC: "followup_cc", EXTERNAL: "followup_external",
      // section 94: the follow-up's place in WGS84 degrees (Double), for the flow's "View on map" link; optional
      LAT: "followup_lat", LON: "followup_lon" },
    // Filing emails (EMAIL, section 96). ENTRY_CODE: "E-" + 8 hex characters, unique (emailCode.js), the code an email
    // subject carries ("[Atlas E-3F9A21C7]"). EMAIL_FROM_NAME: an email entry's sender's display name (never the
    // address); EMAIL_SUBJECT: its subject without the tag. REF_ENTRIES: a closing entry's comma list of the GlobalIDs it
    // is based on. RETRACTED_DATE (a date): when the entry was retracted; written by every Retract, read for the retract
    // time (the last edited date when empty). All optional: without one, its part is off, with one console line.
    ENTRY_CODE: "entry_code", EMAIL_FROM_NAME: "email_from_name", EMAIL_SUBJECT: "email_subject", REF_ENTRIES: "ref_entries", RETRACTED_DATE: "retracted_date",
    // section 98: the code an email entry is filed under (the one the sender used, or the entry it was filed on from the
    // inbox or moved to; empty on a feature), so one thread keeps one code
    FILED_UNDER: "filed_under",
  },
  OPTIONAL_FIELDS: ["URL", "ENTRY_TYPE", "EVENT_DATE", "ORIGIN", "CHANGES", "ENTRY_CODE", "EMAIL_FROM_NAME", "EMAIL_SUBJECT", "REF_ENTRIES", "RETRACTED_DATE", "FILED_UNDER"],
  ACTIVITY_FIELDS: ["ENTRY_TYPE", "EVENT_DATE", "ORIGIN", "CHANGES"],
  // optional fields checked by email filing (notesLogic.emailFields), not with a warning of the layer check
  EMAIL_FIELDS: ["ENTRY_CODE", "EMAIL_FROM_NAME", "EMAIL_SUBJECT", "REF_ENTRIES", "RETRACTED_DATE", "FILED_UNDER"],
  FIELD_TYPES: { EVENT_DATE: "date", RETRACTED_DATE: "date" },
  // section 102: marks a closing that holds a written answer (Mark done on a request's forward) as one item of its
  // changes_json, { field: ANSWER_FIELD }, so it is told from a generated closing by data. Not a field of the layer;
  // entryOf reads it into entry.answer and leaves it out of entry.changes. Never change it: stored entries hold it.
  ANSWER_FIELD: "followup_answer",
  ENTRY_TYPES: { COMMENT: "comment", CHANGE: "change", SNAPSHOT: "snapshot", CONTACT: "contact", EMAIL: "email" },
  ORIGINS: { APP: "app", IMPORT: "import", DETECTED: "detected", EMAIL: "email" },
  // How imported entries (origin import: the Call Log backfill and the requests snapshots) stand out in the timeline,
  // beyond their "Imported" tag (section 55): a rule down the left edge and a faint tint behind the whole entry. Any CSS
  // color, ideally a Calcite token so dark mode follows. Retracted entries are greyed on top of this; detected entries
  // keep the plain look. The candidates compared are in docs/notes-imported-candidates.png.
  STYLE: {
    IMPORTED: { RULE_WIDTH: "3px", RULE_COLOR: "var(--calcite-color-status-info)",
      TINT: "color-mix(in srgb, var(--calcite-color-status-info) 7%, var(--calcite-color-foreground-1))" },
  },
  // Files on an entry (section 55): every Notes source, Note and Contact mode. The notes layer's attachments (it must
  // support them; without, no file controls and one console warning). MAX_FILES per entry; MAX_BYTES per file (hosted
  // attachments are capped near 10 MB). ACCEPT: the extensions allowed and the content types each may carry (the browser
  // may give none, or application/octet-stream, which is fine); kept conservative, AGOL blocks some types. Only
  // INLINE_TYPES are ever shown inline (thumbnails, the lightbox), decided by the stored content type, never the name;
  // every other file (SVG and HTML among them) is download only. RESIZE: a photo (RESIZABLE_TYPES) larger than
  // ABOVE_BYTES whose long side is over MAX_SIDE is redrawn on a canvas as a JPEG at QUALITY, its orientation kept; this
  // also drops its EXIF data (location included). Other files are never changed. THUMB_PX: a thumbnail's box.
  ATTACH: {
    MAX_FILES: 5,
    MAX_BYTES: 9.5 * 1024 * 1024,
    ACCEPT: {
      png: ["image/png"], jpg: ["image/jpeg"], jpeg: ["image/jpeg"], gif: ["image/gif"], webp: ["image/webp"],
      pdf: ["application/pdf"],
      docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
      xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
      msg: ["application/vnd.ms-outlook"], eml: ["message/rfc822"],
      csv: ["text/csv", "application/vnd.ms-excel"], txt: ["text/plain"],
    },
    INLINE_TYPES: ["image/png", "image/jpeg", "image/gif", "image/webp"],
    RESIZABLE_TYPES: ["image/png", "image/jpeg", "image/webp"],
    RESIZE: { ENABLED: true, MAX_SIDE: 2048, QUALITY: 0.85, ABOVE_BYTES: 1.5 * 1024 * 1024 },
    THUMB_PX: 96,
    // a file chip's Calcite icon by extension (any other: "file")
    ICONS: { pdf: "file-pdf", docx: "file-word", xlsx: "file-excel", csv: "file-csv", txt: "file-text", msg: "envelope", eml: "envelope",
      png: "file-image", jpg: "file-image", jpeg: "file-image", gif: "file-image", webp: "file-image" },
    TEXT: {
      REJECT_TYPE: "This kind of file can't be attached. Images, PDF, Word, Excel, Outlook email, CSV and text files can.",
      REJECT_MISMATCH: "The file's type doesn't match its name.",
      REJECT_EMPTY: "The file is empty.",
      REJECT_SIZE: (max) => `Too large: a file can be at most ${max}.`,
      REJECT_COUNT: (n) => `An entry can have at most ${n} files.`,
      HAS_FILES: (n) => `${n} file${n === 1 ? "" : "s"} attached`,
      OPEN_IMAGE: (name) => `Open ${name || "image"}`,
      DOWNLOAD: (name) => `Download ${name || "file"}`,
      LOAD_FAILED: "Couldn't load",
      RETRY: "Retry",
      UNNAMED: "file",
      // the composer's Files row and the upload
      FILES_LABEL: "Files (optional)",
      ADD_FILES: "Add files",
      FILES_HINT: (n, max) => `Up to ${n}, ${max} each. Drop files here or paste a screenshot into the note.`,
      REMOVE: (name) => `Remove ${name}`,
      PREPARING: "Preparing…",
      RESIZED: (px) => `Resized to ${px} px`,
      NOT_UPLOADED: "Didn't upload",
      // section 94: a Call log follow-up for someone outside the organization takes no files (the flow sends the entry's
      // attachment, and outside people get no internal files); the map image (map.jpg) is still added
      EXTERNAL_BLOCKED: "Attachments aren't sent to people outside the organization.",
      EXTERNAL_REMOVED: (n) => `${n === 1 ? "The file was" : `${n} files were`} removed: attachments aren't sent to people outside the organization.`,
      PASTED_NAME: (stamp, ext) => `Screenshot ${stamp}.${ext}`,
      UPLOADING: (i, n) => `Uploading ${i} of ${n}…`,
      UPLOAD_FAILED: (failed, total, names) => `Entry saved. ${failed} of ${total} file${total === 1 ? "" : "s"} did not upload: ${names}.`,
      RETRY_UPLOAD: "Retry",
      CLOSE_FAILED_ASK: "Some files didn't upload. Close anyway? The entry is saved without them.",
      CLOSE_FAILED_YES: "Close without them",
    },
  },
  // The activity timeline: at most TIMELINE_MAX entries of a feature are read (sorted in the app by event date, else the
  // creation date, since old rows have no event date); "logged <time>" shows when an entry's event and creation dates
  // differ by more than LATE_LOG_MS. CHANGES_MAX_CHARS: changes_json is cut to fit (long values shortened, flagged), or
  // to the layer field's length if that is shorter. A failed log entry is tried again once after RETRY_DELAY_MS.
  ACTIVITY: { TIMELINE_MAX: 500, LATE_LOG_MS: 86400000, CHANGES_MAX_CHARS: 10000, RETRY_DELAY_MS: 1000 },
  URL_MAX_CHARS: 1000,
  URL_PROTOCOLS: ["https:", "http:"],
  // Layer titles that are never a Notes subject (checked before the fallback): the "Call log" view of the notes layer
  // itself (section 51), so a logged contact can't get notes of its own.
  EXCLUDE_TITLES: [CALL_LOG_VIEW_TITLE, ...NOTES_MAP_TITLES, ...PLANS_MAP_TITLES],
  // ---- The contact log (section 51): Log contact in the Notes dialog, follow-ups, and the Follow-ups block.
  // SOURCES: the NOTES.SOURCES keys that offer Log contact (the composer is source-neutral: another source is a config
  // change). The codes and labels of contact_method, customer_type and permit_submitted come from the notes layer's
  // domains, read on every load (Jackson edits them in AGOL; a stored code no longer in a domain shows as the raw code).
  // METHOD_ICONS: a Calcite icon per contact_method code (DEFAULT_ICON for any other). TOPICS: topics is a comma list,
  // so it can't carry a domain: its codes and labels, in form order (codes as the Call Log stores them; the backfill's
  // dry run prints the real ones). REQUIRE: field names that must be set before Add contact (the note is optional).
  // STAFF_SOURCE.GROUP_ID: an AGOL group whose members are the follow-up assignees, instead of the organization's
  // members (null). STAFF_PAGE: users per portal query page. FOLLOWUP: DEFAULT_DAYS from today for a new follow-up's
  // due day; POLL_MINUTES between checks for my follow-ups; DUE_HOUR: the hour of the due day stored (noon, so the day
  // reads the same in any time zone). No usernames or names here: the repo is public.
  CONTACT: {
    SOURCES: ["parcels"],
    METHOD_ICONS: { "Phone Call": "phone", Email: "envelope", "In-person": "walking", "Citizen Request Center": "speech-bubbles" },
    DEFAULT_ICON: "speech-bubble",
    TOPICS: [
      { code: "Zoning Residential", label: "Zoning residential" },
      { code: "Zoning Commercial", label: "Zoning commercial" },
      { code: "Economic Development", label: "Economic development" },
      { code: "Enforcement", label: "Enforcement" },
      { code: "Other", label: "Other" },
    ],
    REQUIRE: ["contact_method"],
    STAFF_SOURCE: { GROUP_ID: "b458fc405d4840a985cca02194282ea8" },
    STAFF_PAGE: 100,
    // Where a new follow-up's followup_to_email comes from (section 57), in order; the first valid address wins, else
    // null (never guessed, never built from a username). "portal": the assignee's PortalUser.email from the staff list's
    // own search (an org admin sees everyone's; others see only their own). "roster": the table below.
    EMAIL_SOURCES: ["portal", "roster"],
    // A hosted table Jackson keeps (one row per staff member), read once per session with the user's own sign-in and
    // matched on the username exactly (case ignored), never on a name. ITEM_ID (and LAYER_INDEX) or URL; both null: no
    // roster. FIELDS: the table's field names.
    // EXTERNAL (section 91): 1 = outside the organization (other agencies, police): a name, an email, an optional title,
    // no username. Optional: without the column no one is external.
    ROSTER: { ITEM_ID: "9dac20e1151042c1b27fbeb3fb013268", LAYER_INDEX: 0, URL: null, FIELDS: { USERNAME: "username", NAME: "full_name", EMAIL: "email", ATLAS_ROLE: "atlas_role", TITLE: "role", EXTERNAL: "external_role" } },
    // ATLAS_ROLE (section 83): comma-separated Atlas roles, the only roster field Atlas logic reads (REQUESTS.INTAKE_ROLE).
    // TITLE: the person's official title ("Township Manager"), shown only in staff pickers ("Name - Title"); never
    // stored, never used for logic. Both optional: a missing column turns its part off.
    FOLLOWUP: { DEFAULT_DAYS: 2, POLL_MINUTES: 10, DUE_HOUR: 12 },
    MODE_KEY: "parcelviewer.notesComposerMode", // the last composer mode (Note | Contact), per browser
    DAY_FORMAT: { month: "short", day: "numeric" }, // a follow-up's day ("Nov 6"), Intl.DateTimeFormat options
    // What the composer accepts in the customer's phone and email (empty is always fine). PHONE: a US number, 10 digits
    // (+1 or 1 may come first) with spaces, dots or dashes and the area code optionally in brackets, then an optional
    // extension ("x12", "ext. 12"). EMAIL: name@domain.tld, no spaces, no dot at either end of the name or two in a row.
    PATTERNS: {
      PHONE: /^(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?:\s*(?:x|ext\.?|extension)\s*\d{1,6})?$/i,
      EMAIL: /^[A-Za-z0-9%+_-]+(?:\.[A-Za-z0-9%+_-]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/,
    },
    TEXT: {
      MODE_NOTE: "Note",
      MODE_CONTACT: "Contact",
      MODE_LABEL: "What to add",
      NEW: "Add note or contact",
      ADDED: "Contact added",
      WHEN: "When",
      WHEN_DATE: "Date of the contact",
      WHEN_TIME: "Time of the contact",
      METHOD: "Method",
      CUSTOMER_TYPE: "Customer type",
      TOPICS: "Topics",
      WHO: "Add customer details",
      NAME: "Name",
      PHONE: "Phone",
      EMAIL: "Email",
      PHONE_EXAMPLE: "814-555-0123",
      // how a valid phone number is shown and stored (contactLogic.formatPhone, section 58): "(area) exchange-line",
      // then " ext. N" for an extension
      PHONE_FORMAT: (area, exchange, line) => `(${area}) ${exchange}-${line}`,
      PHONE_EXT: (ext) => ` ext. ${ext}`,
      EMAIL_EXAMPLE: "name@example.com",
      EMAIL_BAD: "Enter an email address like name@example.com.",
      PHONE_BAD: "Enter a 10-digit number, like 814-555-0123.",
      PERMIT: "Permit or application submitted",
      PERMIT_UNASKED: "Not asked",
      STAFF: "Staff contact",
      STAFF_HINT: "Who spoke with the customer",
      NOTE_LABEL: "What was discussed",
      NOTE_PLACEHOLDER: "Optional",
      NEEDS_FOLLOWUP: "Needs a follow-up",
      ASSIGNEE: "Assign to",
      DUE: "Due by",
      STAFF_ME: (name) => `Me (${name})`,
      // a person in a staff picker (section 83): "Name - Title", the name alone without a title (pickers only)
      PICKER_LABEL: (name, title) => (title ? `${name} - ${title}` : name),
      // under a staff picker once two or more people are picked (section 87): one email each, one CC for the sender
      MULTI_PICK_NOTE: (n) => `Each of the ${n} people gets their own email. You're CC'd on only one of them.`,
      STAFF_FAILED: "Couldn't load the staff list. You can assign to yourself.",
      EMAIL_FIELD_MISSING: "The notes layer has no followup_to_email field (NOTES.FIELDS.FOLLOWUP.TO_EMAIL), so follow-ups are saved without the assignee's email.",
      FROM_EMAIL_FIELD_MISSING: "The notes layer has no followup_from_email field (NOTES.FIELDS.FOLLOWUP.FROM_EMAIL), so follow-ups are saved without the sender's email.",
      // the signed-in user has no row in the roster (section 78): the username, never an address
      // roster roles (section 81): one console line each, never a person's name or address
      ROLE_FIELD_MISSING: (field) => `Roster roles: the roster has no "${field}" column; features that use a role are off for everyone.`,
      ROLE_NOBODY: (role) => `Roster roles: nobody in the roster has the role "${role}"; features that use it are off for everyone.`,
      SENDER_NOT_FOUND: (user) => `Follow-up sender: ${user || "the signed-in user"} has no row in the staff roster; followup_from_email is left empty.`,
      ROSTER_FAILED: "Couldn't read the staff roster (NOTES.CONTACT.ROSTER); follow-up emails come from the portal only this session:",
      STAFF_FOUND: (n) => `Assignee list: ${n} members found; members with a private profile are not listed.`,
      STAFF_FOUND_GROUP: (n) => `Assignee list: ${n} members of NOTES.CONTACT.STAFF_SOURCE.GROUP_ID.`,
      // viewer.followups.emailProbe() (section 57): counts only, never an address or a username
      EMAIL_PROBE: ({ members, withEmail, admin, ok }) => `Email probe: ${members} member${members === 1 ? "" : "s"} in the assignee list, ${withEmail} with an email visible (you included); signed in as an admin: ${admin ? "yes" : "no"}${ok ? "" : "; the staff list couldn't be read"}.`,
      STAFF_PLACEHOLDER: "Type a name",
      ADD: "Add contact",
      SHORTCUT: "Ctrl+Enter adds the contact.",
      REQUIRED: (labels) => `Choose ${labels.join(" and ").toLowerCase()} first.`,
      FOLLOWUP_INCOMPLETE: "A follow-up needs a person and a day.",
      SPOKE_WITH: (name) => `Spoke with: ${name}`,
      CUSTOMER: "Customer",
      PERMIT_LINE: (label) => `Permit or application submitted: ${label}`,
      FOLLOW_UP_BY: (day, who) => `Follow up by ${day}${who ? ` · ${who}` : ""}`,
      STATE_OPEN: "Open",
      STATE_OVERDUE: "Overdue",
      STATE_DONE: (day, who) => `Done ${day}${who ? ` by ${who}` : ""}`,
      STATE_CLOSED: (day, who) => `Closed ${day}${who ? ` by ${who}` : ""}`,
      CLOSES: (day) => `Closed follow-up from ${day}`,
      CLOSES_LINK: "Show it",
      MARK_DONE: "Mark done",
      CLOSE_NO_CONTACT: "Close without contact",
      REASSIGN: "Reassign",
      FOLLOWUP_MENU: "Follow-up actions",
      CLOSE_REASON: "Why it's closed (one line)",
      CLOSE_REASON_NEEDED: "Type a reason first.",
      CLOSE_YES: "Close follow-up",
      CLOSE_NO: "Cancel",
      REASSIGN_TO: "Reassign to",
      REASSIGN_YES: "Reassign",
      REASSIGNED: (name) => `Reassigned to ${name}`,
      // follow-ups to several people (section 83): one entry per person, sharing followup_group; closing is shared
      GROUP_CLOSED: (name) => `Closed by ${name || "a colleague"} for the group`, // the note on each closing entry
      GROUP_DONE_LINE: (name, n) => `${name || "Someone"} marked done · closed for all ${n}`, // the timeline, once per group
      GROUP_CLOSED_WITH_REQUEST: (n) => `Closed with the request's change · closed for all ${n}`,
      FOLLOW_UP_BY_MANY: (day, names) => `Follow up by ${day} · ${names}`,
      GROUP_NAMES_SEP: ", ",
      // the form of Mark done on a request's forward (section 102): everything in it is optional
      ANSWER_ASK: "What was the answer? (optional)",
      ANSWER_ASK_EXTERNAL: (name) => `What did ${name} say? (optional)`, // the only open member is outside the organization
      ANSWER_EMAIL: "Is their reply in an email?",
      ANSWER_RETRACT: "Retract answer", // under the answer; the forward has its own Retract
      ANSWER_CLOSE_ASK: "Your answer isn't saved yet. Close anyway? It won't be kept.",
      ANSWER_MARK: "Written answer", ANSWER_MARK_VALUE: "Yes", // stored in changes_json; an Atlas older than section 102 shows it as a change
      GROUP_STATE_OPEN: "open", GROUP_STATE_DONE: "done",
      // the text of a further person's entry when the contact itself has none (the contact's entry is the first person's)
      GROUP_MEMBER_NOTE: (summary) => (summary ? `Follow-up on the contact: ${summary}` : "Follow-up on the contact"),
      // a due date change (section 83; anyone who can add notes): the action, its form, the change line's label, checks
      CHANGE_DUE: "Change due date", DUE_NEW: "New due date", DUE_REASON: "Reason (optional)", DUE_SAVE: "Save", DUE_CANCEL: "Cancel",
      DUE_FAILED: (why) => `Couldn't change the due date: ${why}`,
      DUE_LABEL: "Due date", DUE_NEEDED: "Choose the new due date.", DUE_SAME: "That is already the due date.", DUE_CLOSED: "This follow-up is closed.",
      CC_FIELD_MISSING: "The notes layer has no followup_cc field (NOTES.FIELDS.FOLLOWUP.CC), so a follow-up group's sender isn't CC'd once through it.",
      // people outside the organization (section 91)
      EXTERNAL_TAG: "(external)",
      // For you, on an external follow-up its sender owns (who: the name with its tag)
      WAITING_EXTERNAL: (who) => `Waiting on ${who}`,
      WRITEIN_TAG: "(write-in)",
      // a write-in: someone not on the list (section 91, item 5); the last option in every staff picker
      WRITEIN_OPTION: "Someone not on the list…",
      // the staff pickers' second group (section 93): staff first, then this header and the people outside the organization
      PICKER_EXTERNAL_HEADER: "Outside the organization",
      WRITEIN_EMAIL: "Email",
      WRITEIN_NAME: "Name (optional)",
      WRITEIN_ADD: "Add",
      WRITEIN_CANCEL: "Cancel",
      WRITEIN_ON_LIST: (name) => `${name} is on the list; using that entry.`,
      // saving a write-in to the roster (section 92): outside the organization only (staff need an ArcGIS account)
      WRITEIN_SAVE: "Save to the roster",
      WRITEIN_SAVE_HINT: "Adds them as someone outside the organization, so they're on the list next time. Staff must have an ArcGIS account, contact GIS Administrator with any questions.",
      WRITEIN_TITLE: "Title",
      WRITEIN_NAME_SAVING: "Name",
      WRITEIN_SAVE_NAME_NEEDED: "Enter a name to save them to the roster.",
      WRITEIN_SAVE_TITLE_NEEDED: "Enter a title to save them to the roster.",
      WRITEIN_SAVE_OFF: "The roster can't take new people (NOTES.CONTACT.ROSTER.FIELDS).",
      WRITEIN_SAVE_FAILED: (message) => `Couldn't save to the roster: ${message}. Uncheck "Save to the roster" to add them for this time only.`,
      WRITEIN_SAVED: (name) => `${name} saved to the roster.`,
      // before saving: the full address(es) to check for a typo; the same button again saves
      WRITEIN_CONFIRM: (addresses) => `Not on the list: check ${addresses.length === 1 ? "the address" : "the addresses"} before saving: ${addresses.join(", ")}. Press again to save.`,
      EXTERNAL_FIELD_MISSING: "The notes layer has no followup_external field (NOTES.FIELDS.FOLLOWUP.EXTERNAL, small integer): people outside the organization can't be picked.",
      LATLON_FIELDS_MISSING: "The notes layer has no followup_lat and followup_lon fields (NOTES.FIELDS.FOLLOWUP.LAT, LON, Double): follow-ups are saved without their place in degrees.",
      EXTERNAL_ROSTER_MISSING: (field) => `The staff roster has no "${field}" column: no one outside the organization is offered in the staff pickers.`,
      EXTERNAL_FOUND: (n) => `Staff pickers: ${n} people outside the organization from the roster.`,
      EXTERNAL_DUPES: (n) => `Staff pickers: ${n} external roster row(s) share an email with a staff member; the staff entry is used.`,
      EXTERNAL_BY_OID: (n) => `Staff pickers: ${n} external roster row(s) have no GlobalID; their key is the object id, which can change if the table is overwritten.`,
      GROUP_FIELD_MISSING: "The notes layer has no followup_group field (NOTES.FIELDS.FOLLOWUP.GROUP), so follow-ups to several people are saved one per person but not linked: Mark done closes only that person's.",
      CLOSING_FOR: (day) => `Closing the follow-up from ${day}`,
      CLOSING_CANCEL: "Don't close it",
      CONTACT_OFF: "The notes layer lacks contact fields, so Log contact is off. Notes still work.",
      // the header button, the block's heading and For you: NOTES.ACTIVITY_BLOCK.TEXT (section 81)
      LIST_REFRESH: "Refresh",
      DUE_ON: (day) => `Due ${day}`,
      NOT_PARCEL: (label) => `${label} can't be opened from here.`,
    },
  },
  STATUS: { ACTIVE: "Active", RETRACTED: "Retracted" },
  MAX_CHARS: 4000,
  PAGE_SIZE: 50,
  COUNT_DEBOUNCE_MS: 300, // the count is asked this long after the selection settles
  LOADER_DELAY_MS: 250,
  // Which layers take notes, matched in this order. THE KEYS NEVER CHANGE ONCE NOTES EXIST: they are stored in every
  // note's source_layer. A parcel is matched as the panel's parcel (the parcel layer's title is renamed for the session);
  // roads by SEARCH.ROAD.LAYER_TITLE, or, while that is null, the layer Road search found; the others by their web map
  // title. idFields: the ID, as stored. With `join`, all of them are parts of one ID joined with it, empty and null parts
  // skipped (a road's full street name: every segment of a street shares its notes, `group`); without, the first one the
  // layer has ("OBJECTID" stands for the layer's object id field, flagged as able to change on an overwrite).
  // `title: null` is unconfirmed: that source takes no notes, and FALLBACK stays off, so a note is never written under
  // the wrong key before the title is set. noun: "No notes yet for this {noun}."
  // label: how the dialog names the feature and what is stored in source_label: prefix + the first non-empty value of
  // `fields`. Never a personal field (a requester's name): source_label is stored in the notes layer. Without a rule, the
  // layer's display field is the last fallback; anything empty or with a brace becomes "#<object id>".
  SOURCES: [
    { key: "parcels", parcel: true, idFields: [SEARCH.ID_FIELD], label: { fields: PARCEL_PANEL.TITLE_FIELDS, prefix: "" }, noun: "parcel" },
    { key: "roads", road: true, title: SEARCH.ROAD.LAYER_TITLE, idFields: SEARCH.ROAD.NAME_FIELDS, join: " ", group: true, noun: "street" },
    { key: "stormpipes", title: 'Storm Pipes', idFields: ["GlobalID", "OBJECTID"], noun: "pipe" }, // title: Jackson confirms
    { key: "inlets", title: 'Storm Structures', idFields: ["GlobalID", "OBJECTID"], noun: "inlet" },
    // activity: notes with field changes (the activity log). edits: the fields staff change from the dialog, each with a
    // key (for chips), the layer field, its label and input ("domain": the field's coded values, every one always
    // available; "list": `list` names plus free typing; "text"), public: shown to the public (a "Public" tag), collapsed:
    // hidden behind a link unless it has a value, a chip expands it or the status is set to a closed one. A field name
    // starting with REQUESTS_ would be a placeholder (none is left since section 76): while any is, field changes are off
    // for this layer (its notes still work), with one console warning listing the layer's real fields.
    // closedStatuses: status codes that mean closed ("Resolved in 5 days"); receivedField: the Survey123 submission time
    // ("Request received"); legacyNotesField: the layer's own notes text. chips: one click sets fields (never submits);
    // "@me" is the signed-in user's full name; expand opens a collapsed field.
    // editsEnabled: false turns the field changes off (no status, assignee or resolution rows, no chips, no stale check:
    // the composer is the plain note box). The timeline, its change lines, "Open for N days" and "Request received" stay.
    // Since section 76 (REQUESTS.ENABLED) the request dialog's one-click actions replace this composer; editsEnabled
    // stays false. The real field names and codes (Jackson's schema, 2026-11-30); resolutiondt is tracked for the
    // detector and the stale check ("date": never offered as an input here).
    { key: "requests", title: 'Citizen Requests', idFields: ["reqid"], label: { fields: ["reqid"], prefix: "Request " }, noun: "request",
      activity: {
        editsEnabled: false, // watch, don't edit (Jackson, 2026-11-04); the code stays for later
        edits: [
          { key: "status", field: "status", label: REQUEST_LABELS.STATUS, input: "domain" },
          { key: "assignedTo", field: "assignedto", label: REQUEST_LABELS.ASSIGNED_TO, input: "list", list: ASSIGNEES },
          { key: "resolution", field: "resolution", label: REQUEST_LABELS.RESOLUTION, input: "text", public: true, collapsed: true },
          { key: "resolutionDate", field: "resolutiondt", label: REQUEST_LABELS.RESOLUTION_DATE, input: "date" },
        ],
        closedStatuses: ["Completed", "Canceled"],
        receivedField: "created_date",
        legacyNotesField: "notes",
        chips: [
          { label: "Assigned to me", set: { assignedTo: "@me" } },
          { label: "Resolved", set: { status: "Completed" }, expand: "resolution" },
        ],
      } },
  ],
  // Any other layer (the weaker fallback): key "<portal item id>:<layerId>", ID the first of PREFER the layer has.
  FALLBACK: { ENABLED: true, PREFER: ["GlobalID", "OBJECTID"], NOUN: "feature" },
  // Notes and contacts on the map (section 62): one badge per feature with active notes or contacts, in a client-side
  // layer "Notes and contacts" inside a top-level group "Records". The badge shows the kinds present (icons), the total
  // and, as a ring, an open (amber) or overdue (red) follow-up of anyone's; older activity fades. A badge is drawn only
  // for a feature that is on the map now (and passes its layer's filter); roads get one per anchor point (the segment
  // the note was written on). Never note text or customer details in a badge, its attributes or its tooltip.
  MAP: {
    ENABLED: true,
    GROUP_TITLE: RECORDS_TITLE,
    GROUP_ID: "atlas-records", // stable; never change once users have saved visibility
    LAYER_TITLE: NOTES_MAP_TITLE,
    RINGS_TITLE: NOTES_MAP_RINGS_TITLE,
    LAYER_ID: "atlas-notes-badges", // stable; never change once users have saved visibility
    BADGES_ID: "atlas-notes-badges-pills", RINGS_ID: "atlas-notes-badges-rings",
    DEFAULT_VISIBLE: true,
    ENTRY_TYPES: ["comment", "contact", "email"], // a null entry_type counts as comment; change, snapshot never count; email (section 96) counts as a note
    EXCLUDE_ORIGINS: ["detected"],
    SOURCES: null, // null: every NOTES.SOURCES entry whose layer is in the map (plus fallback keys); a list of keys narrows it
    QUERY_CHUNK: 200, // ids per IN (...) list
    ROAD_POINT_TOL_FT: 1, // a street's entries this close are one badge (notes written on the same segment)
    ROAD_MATCH_FT: 5, // a road anchor finds its segment within this distance
    GENERALIZE_FT: 1, // maxAllowableOffset for the features read to place badges
    POINT_OFFSET_PT: [10, 8], // a point feature's badge sits beside it, not on its symbol
    DOT_SCALE: 6000, // zoomed out past 1:6,000 a badge is a plain dot
    MAX_BADGES: 5000, // the newest first; past it, one console warning
    HOVER_MS: 150,
    HOVER_EXIT_MISSES: 2, // the hover ends after this many misses in a row (or when the pointer leaves the map)
    REREAD_MIN_MS: 30000, // a follow-ups read this soon after the badges read their entries places them again without a new entry read
    // LEGEND_WIDTH_PT: the empty badge a legend ring is drawn around
    BADGE: { HEIGHT_PT: 14, FONT_PT: 8, ICON_PT: 9, ICON_EDGE_PT: 0.6, OUTLINE_PT: 1, MAX_COUNT: 99, PAD_PT: 4, LEGEND_WIDTH_PT: 30 },
    // the Calcite icons drawn in the badges (their outlines read from a hidden calcite-icon, 16 px)
    ICONS: { NOTES: "speech-bubble", CONTACTS: "phone", READ_MS: 5000 },
    DOT: { SIZE_PT: 7, OUTLINE_PT: 1, RING_WIDTH_PT: 1.5, RING_GAP_PT: 1 },
    RING: { WIDTH_PT: 2, GAP_PT: 1.5 },
    // fills carry white text and icons (contrast checked in notesMapLogic.test.mjs); rings are never faded
    COLORS: {
      NOTES: { LIGHT: "#1d64b0", DARK: "#2a72c0" },
      CONTACTS: { LIGHT: "#0d7469", DARK: "#127f73" },
      BOTH: { LIGHT: "#3d3d3d", DARK: "#4d4d4d" },
      OPEN: { LIGHT: "#e3a008", DARK: "#f5b81c" },
      OVERDUE: { LIGHT: "#d32f2f", DARK: "#ff5a4f" },
      OUTLINE: { LIGHT: "#ffffff", DARK: "#ffffff" },
    },
    // the badge's opacity from the age of its newest entry (days since event_date, else the creator date)
    FADE: [{ MAX_DAYS: 30, ALPHA: 1 }, { MAX_DAYS: 180, ALPHA: 0.85 }, { MAX_DAYS: 365, ALPHA: 0.7 }, { MAX_DAYS: null, ALPHA: 0.5 }],
    DAY_FORMAT: { month: "short", day: "numeric", year: "numeric" },
    DUE_FORMAT: { month: "short", day: "numeric" },
    TEXT: {
      LEGEND: { NOTES: "Notes", CONTACTS: "Contacts", BOTH: "Notes and contacts", OPEN: "Open follow-up", OVERDUE: "Overdue follow-up" },
      MORE: (max) => `${max}+`,
      NOTES: (n) => `${n} note${n === 1 ? "" : "s"}`,
      CONTACTS: (n) => `${n} contact${n === 1 ? "" : "s"}`,
      ENTRIES: (n) => `${n} entr${n === 1 ? "y" : "ies"}`,
      LATEST: (day) => `latest ${day}`,
      DUE: (day) => `Follow-up due ${day}`,
      OVERDUE: (day) => `Follow-up overdue since ${day}`,
      SEGMENT: (here, street, total) => `${here} on this segment · ${total} on ${street}`,
      SEP: " · ",
      UNMATCHED: (n) => `Notes and contacts: ${n} entr${n === 1 ? "y matches" : "ies match"} no feature on the map (no badge).`,
      OVER_MAX: (n, max) => `Notes and contacts: ${n} badges; drawing the newest ${max}.`,
      FAILED: "Notes and contacts: couldn't refresh the badges; keeping the last ones.",
      // the tooltip's latest entry (section 63): "Latest: Phone call · Developer · 'Asked about the setback…' · Nov 12, Jo"
      LATEST_LINE: (parts) => `Latest: ${parts.join(" · ")}`,
      LATEST_WAIT: "Latest: …",
      QUOTE: (text) => `'${text}'`,
      LATEST_FAILED: "Notes and contacts: couldn't read a badge's latest entry; the tooltip leaves that line out:",
    },
    // LATEST_READ: how many of a badge's entries the hover reads (newest first by event_date) to pick its latest one
    TOOLTIP: { LATEST_CHARS: 60, LATEST_READ: 50 },
    // the Layers list action on "Notes and contacts" (opens Activity on Log)
    LAYER_ACTION: { ICON: "clock", TEXT: "Notes and contacts log" },
    // the badges follow the Log's filters (section 69). RINGS_FOLLOW_FILTER: a follow-up's ring shows only when the entry
    // that carries it passes the filters too (false: rings on a shown badge always show). MAX_AGE_DAYS: entries older
    // than this never make a badge, whatever the filters (null: no cutoff).
    RINGS_FOLLOW_FILTER: true,
    MAX_AGE_DAYS: null,
  },
  // The Activity block (section 63; laid out again in section 81): For you at the top (my open follow-ups, and new
  // requests for the intake role), then two tabs, Requests (REQUESTS.ENABLED) and Call log (the Log until section 81:
  // the newest notes and contacts, the badges' rule: active, comment or contact, not detected; dated by event_date, else
  // the creator date). FILTER_KEY: the Call log's filters (Show, Time, Mine only; stored as type, days, who), per browser,
  // which the map's badges follow too. (ACTIVITY_BLOCK, not ACTIVITY: NOTES.ACTIVITY is the requests activity log's,
  // section 49.) LOG.WINDOWS in days (null: all); MAX_READ entries are read for the filters and sorted here (an entry
  // without event_date is dated by its creator date, which a server sort can't do), PAGE_SIZE shown at a time;
  // TIME_WITHIN_DAYS: rows this recent show the time too; LINE_CHARS: a row's line is cut there. APPLY_WAIT_MS: on a
  // filter change, how long the badges and the legend wait at most for the Call log's list, so all three change together.
  ACTIVITY_BLOCK: {
    TITLE: "Activity",
    // the tab last used (requests or calllog; ".v2" since section 81, the tabs changed; OLD_TAB_KEYS are removed, with
    // section 81's For you open or folded state: For you no longer folds, section 82), and the Call log's filters
    // (".v1": a new key, so every browser starts once from the defaults; the Log's old key is removed)
    TAB_KEY: "parcelviewer.activityTab.v2", OLD_TAB_KEYS: ["parcelviewer.activityTab", "parcelviewer.forYouOpen"],
    // ".v2" (section 94): the default Time became 90 days (it was All), so every browser starts once from it
    FILTER_KEY: "parcelviewer.callLogFilters.v2", OLD_FILTER_KEYS: ["parcelviewer.activityLogFilters", "parcelviewer.callLogFilters.v1"],
    LOG: {
      // DEFAULTS.DAYS: the Call log's default Time (section 94): one of WINDOWS (7, 30, 90, or null for All)
      DEFAULTS: { DAYS: 90 },
      WINDOWS: [7, 30, 90, null], PAGE_SIZE: 50, MAX_READ: 2000, TIME_WITHIN_DAYS: 7, LINE_CHARS: 90, APPLY_WAIT_MS: 3000,
      // what the map says when the filters aren't the defaults: the legend's line under "Notes and contacts" and the
      // Layers entry ("Notes and contacts · filtered")
      TEXT: { LAST_DAYS: (d) => `Last ${d} days`, TYPE_NOTES: "Notes", TYPE_CONTACTS: "Contacts", TYPE_EMAILS: "Emails", WHO_MINE: "Mine", SEP: " · ", FILTERED_TITLE: (title) => `${title} · filtered` },
    },
    DAY_FORMAT: { month: "short", day: "numeric", year: "numeric" },
    DAY_FORMAT_THIS_YEAR: { month: "short", day: "numeric" }, // a date in the current year leaves the year out
    TIME_FORMAT: { hour: "numeric", minute: "2-digit" },
    TEXT: {
      // section 81: For you at the top, then the tabs Requests (REQUESTS.ENABLED only) and Call log
      TAB_REQUESTS: "Requests",
      TAB_LOG: "Call log",
      // the block's heading and the header button: the For you count (no number at 0); the danger color when overdue
      HEADER: (n) => (n ? `Activity (${n})` : "Activity"),
      BUTTON: (n) => `For you (${n})`,
      BUTTON_TITLE: (n, overdue) => `${n} item${n === 1 ? "" : "s"} for you${overdue ? `, ${overdue} overdue` : ""}`,
      FOR_YOU_HEAD: (n, overdue) => ["For you", n ? String(n) : null, overdue ? `${overdue} overdue` : null].filter(Boolean).join(" · "),
      FOR_YOU_EMPTY: "Nothing for you",
      FOR_YOU_LOADING: "Loading…",
      FOR_YOU_FAILED: (why) => `Couldn't load your follow-ups: ${why}`,
      // the Call log's filters
      SHOW: "Show", SHOW_ALL: "All", SHOW_NOTES: "Notes", SHOW_CONTACTS: "Contacts", SHOW_EMAILS: "Emails",
      TIME: "Time", TIME_DAYS: (d) => `${d} days`, TIME_ALL: "All",
      MINE_ONLY: "Mine only",
      EMPTY: "No notes or contacts yet.",
      SHOW_OLDER: "Show older",
      RESET: "Reset filters",
      EMPTY_FILTERED: "No notes or contacts match these filters.",
      LOADING: "Loading the log…",
      FAILED: (why) => `Couldn't load the log: ${why}`,
      NOT_FOUND: "Feature not found",
      IMPORTED: "Imported",
      FOLLOWUP_OPEN: "Open follow-up",
      FOLLOWUP_OVERDUE: "Overdue follow-up",
      DATE_TIME: (day, time) => `${day}, ${time}`,
      SEP: " · ",
    },
  },
  DATE_FORMAT: { dateStyle: "medium", timeStyle: "short" }, // Intl.DateTimeFormat options, in the user's locale
  // The entry list as a vertical timeline, newest first (section 56): a date column, a rail (one line with a dot per
  // entry, year pills where the year changes, "Newest" at the top, "Oldest" or "Show older notes" at the bottom) and a
  // card per entry. Widths and spaces are CSS lengths. Below STACK_BELOW of list-pane width the date moves above its
  // card ("Nov 9, 2026 · 2:14 PM") and the rail stays on the left edge. DAY, TIME, LOGGED: Intl.DateTimeFormat options.
  TIMELINE: {
    DATE_WIDTH: "7.5rem",
    // RAIL_WIDTH, DOT_SIZE and HOLLOW_SIZE odd and LINE_WIDTH odd (section 60): the rail's middle is then on a half pixel,
    // as are the dots' and a 3px line's, so line and dots sit on whole pixels and line up exactly
    RAIL_WIDTH: "29px",
    GAP: "14px", // between entries
    CARD_PADDING: "8px 12px",
    DOT_SIZE: "13px", // a filled dot (app, detected, comments, changes, contacts) in the accent color
    HOLLOW_SIZE: "11px", // an imported entry's hollow dot, with a RING_WIDTH ring in the secondary text color
    RING_WIDTH: "2px",
    // the rail leads (section 60): the thickest and darkest line on the timeline, near black in light mode and near white
    // in dark mode. A Calcite token or #rrggbb.
    LINE_WIDTH: "3px",
    RAIL_COLOR: "--calcite-color-text-1",
    STACK_BELOW: "30rem",
    // Follow-up brackets (section 57): a second, smaller rail between the main rail and the cards that joins a
    // follow-up chain (a contact, its closings, a Reassign and its call back), with a tick to each member's card. Lane 0
    // is nearest the cards; the lanes take room only when the loaded list has a chain. A chain that gets no lane (more
    // than MAX_LANES overlapping) has no bracket; its cards keep their text lines.
    FOLLOWUP: {
      SHOW: true,
      MAX_LANES: 3,
      LANE_WIDTH: "10px", // per lane used
      // the bracket line, its ticks and the stub (square corners): thinner than the rail (LINE_WIDTH above). 1px, placed on
      // whole pixels, is one device pixel on an ordinary screen; 1.5px drew two there, as thick as the rail (section 58)
      LINE_WIDTH: "1px",
      TICK_GAP: "0px", // between a tick's end and the card's edge
      OPEN_STUB: "1.5rem", // the dashed line up from an open follow-up's tick (it stops at the "Newest" row)
      DASH: "4px", // the dash and gap of the stub and of an end that runs on to "Show older notes"
      // A chain's line, ticks and open stub take its lane's color, so overlapping brackets (always in different lanes)
      // are easy to trace. Soft on purpose (section 60), so the rail leads: muted blue, sage green and ochre, told apart
      // from each other, from the rail and from OVERDUE_COLOR, each at least 3:1 against the list's background in both
      // modes (the table in section 60). Each is a Calcite token, a #rrggbb, or { LIGHT, DARK } for one per mode. The state
      // is not the line's color: an open follow-up's stub is in the lane color, an overdue one's in OVERDUE_COLOR (the
      // Follow-ups count's warning color), and a done chain has no stub.
      LANE_COLORS: [
        { LIGHT: "#5b84ad", DARK: "#86a9cc" },
        { LIGHT: "#4f8a66", DARK: "#79b08f" },
        { LIGHT: "#94763a", DARK: "#c4a66a" },
      ],
      OVERDUE_COLOR: "--calcite-color-status-danger",
    },
    DAY: { month: "short", day: "numeric", year: "numeric" },
    TIME: { hour: "numeric", minute: "2-digit" },
    LOGGED: { month: "short", day: "numeric" }, // "logged Nov 2"; the year is added when it differs from the event's
    TEXT: {
      NEWEST: "Newest",
      OLDEST: "Oldest",
      LIST_LABEL: "Entries, newest first",
      YEAR_LABEL: (year) => `${year}`,
      LOGGED: (day) => `logged ${day}`,
      SEPARATOR: " · ",
    },
  },
  // A link that opens one entry (section 57): <app URL>?entry=<GlobalID>, for the follow-up email. The GlobalID only:
  // nothing else about the entry goes in the URL.
  LINK: {
    PARAM: "entry",
    TEXT: {
      NOT_FOUND: "Couldn't find that entry.",
      NOT_FOUND_DETAIL: "The link may be old, or you may not have access to the activity log.",
      BAD: (param) => `?${param}= isn't a GlobalID; it is ignored.`,
    },
  },
  DIALOG_WIDTH: "40rem", // never wider than the window less 32px (38rem until section 60)
  // with the composer open beside the list (section 52; 76rem since section 60): two panes, and the height they share
  DIALOG_WIDTH_SPLIT: "76rem",
  // the two panes in the split view (section 60): each with its own background, a full-height divider between them,
  // and a small heading at the top of each (TEXT.PANE_COMPOSE, TEXT.PANE_LIST). Calcite tokens or #rrggbb.
  SPLIT: {
    COMPOSE_BACKGROUND: "--calcite-color-foreground-2",
    LIST_BACKGROUND: "--calcite-color-foreground-1",
    DIVIDER_COLOR: "--calcite-color-border-1",
    DIVIDER_WIDTH: "1px",
  },
  DIALOG_HEIGHT_SPLIT: "calc(100vh - 64px)",
  TEXT: {
    BUTTON: "Activity Log",
    PANE_COMPOSE: "New entry", // the split view's pane headings (section 60)
    PANE_LIST: "History",
    BUTTON_COUNT: (n) => `Activity Log (${n})`,
    HEADING: (label) => `Activity Log: ${label}`,
    ALL_SEGMENTS: (street) => `${street}, all segments`,
    PLACEHOLDER: "Add a note",
    NEW: "Add note",
    ADD: "Add note",
    CANCEL: "Cancel",
    CANCEL_ASK: "Discard what you've typed?",
    CANCEL_YES: "Discard",
    ADDING: "Adding…",
    SHORTCUT: "Ctrl+Enter adds the note.",
    EMPTY_TEXT: "Type a note first.",
    TOO_LONG: (max) => `A note can have at most ${max.toLocaleString()} characters.`,
    CUT_MARKER: "[Cut to fit.]", // ends a typed note cut to the layer's note_text length (section 97; only if it is shorter than MAX_CHARS)
    ADD_FAILED: (message) => `Couldn't add the note: ${message}`,
    READ_ONLY: "You can read notes. Your account can't add them.",
    LOADING: "Loading notes…",
    LOAD_FAILED: (message) => `Couldn't load the notes: ${message}`,
    EMPTY: (noun) => `No notes yet for this ${noun}.`,
    SHOW_OLDER: "Show older notes",
    SHOW_RETRACTED: (n) => `Show retracted (${n})`,
    RETRACTED_TAG: "Retracted",
    RETRACTED_AT: (when) => `Retracted ${when}`,
    RETRACT: "Retract",
    RETRACT_ASK: "Retract this note? It stays in the history, greyed, and leaves the count.",
    RETRACT_YES: "Retract",
    RETRACT_NO: "Keep",
    RETRACT_FAILED: (message) => `Couldn't retract the note: ${message}`,
    UNKNOWN_AUTHOR: "Unknown author",
    DISCARD_ASK: "You have a note that isn't added yet. Close anyway? It is kept as a draft until you reload the page.",
    DISCARD_YES: "Close",
    DISCARD_NO: "Keep writing",
    CLOSE: "Close",
    LAYER_UNAVAILABLE: "Notes layer unavailable",
    LINK_LABEL: "Link (optional)",
    LINK_PLACEHOLDER: "https://...",
    LINK_SPACES: "A link can't contain spaces.",
    LINK_PATH: "File and network paths can't be links (work PCs block them). Use a web address.",
    LINK_SCHEME: "Only http and https links are allowed.",
    LINK_CREDENTIALS: "A link can't contain a user name or password.",
    LINK_TOO_LONG: (max) => `A link can have at most ${max.toLocaleString()} characters.`,
    LINK_INVALID: "This isn't a web address.",
    // the activity log
    NONE: "(none)",
    HINT_NO_NOTE: "Add a sentence for context.",
    PREVIEW: (text) => `Will record: ${text}`,
    CURRENT: (value) => `Now: ${value}`,
    CHANGED: "Changed",
    UNDO_FIELD: "Undo",
    PUBLIC_TAG: "Public",
    PUBLIC_TITLE: "Shown to the public",
    SHOW_FIELD: (label) => `Edit ${label.toLowerCase()}`,
    HAPPENED_ON: "Happened on",
    HAPPENED_LINK: "Happened earlier?",
    RECEIVED: "Request received",
    SNAPSHOT: "State when the log started",
    LEGACY_NOTES: "The request's notes field",
    TAG_IMPORTED: "Call Log Import",
    TAG_DETECTED: "Detected change",
    OPEN_FOR: (days) => (days < 1 ? "Open for less than a day" : `Open for ${days} day${days === 1 ? "" : "s"}`),
    RESOLVED_IN: (days) => (days < 1 ? "Resolved the same day" : `Resolved in ${days} day${days === 1 ? "" : "s"}`),
    STALE: (who, when) => `This request was changed by ${who || "someone"} at ${when}. Review and try again.`,
    STALE_LINE: (label, value) => `${label} is now ${value}.`,
    REQUEST_FAILED: (message) => `Couldn't save the request: ${message}`,
    LOG_FAILED: (message) => `The request was saved, but its log entry wasn't: ${message}`,
    RETRY_LOGGING: "Retry logging",
    RETRACT_ASK_CHANGE: "Retract this entry? This hides the entry. It does not undo the change.",
    ACTIVITY_READ_ONLY: "Your account can add notes but can't change this request.",
    BAD_CHANGES: "Changes recorded in a form this app can't read:",
    EDITS_OFF: (title) => `${title}: field edits are off (NOTES activity.editsEnabled).`,
    ACTIVITY_FIELDS_MISSING: "The notes layer has no activity log fields yet (entry_type, event_date, origin, changes_json), so notes can't record field changes. Notes still work.",
  },
};

// ---- Smart search over the notes, contacts, emails and requests (section 103): the Activity mode of the map's search
// control (SEARCH.MODES.ACTIVITY), its results in the left sidebar.
// The subjects and their words are in activitySearchWords.js (edit that file to teach it new ones).
// ENABLED false: no Activity mode, no "Search activity for" row, nothing read. WIDTH: the results' width in px, and
// SIDEBAR_WIDTH the sidebar's own (with or without the search; index.html's fallback is the same). DEBOUNCE_MS: the wait
// after typing. HITS_PER_PLACE: a place's records shown before "N more here"; PLACES_PER_PAGE: places per section before
// "Show more". TIME: the Time options in days (null: Any time, the default). MISS_AFTER_MS: a search left this long without a match is listed by viewer.activitySearch.misses()
// (in memory only), at most MISSES_KEPT. ENGINE: overrides of activitySearchLogic's SEARCH_DEFAULTS. The search text is
// never saved, logged or put in the URL: people type names.
export const ACTIVITY_SEARCH = {
  ENABLED: true,
  WIDTH: 450,
  SIDEBAR_WIDTH: 340,
  SLIDE_MS: 220, // from one width to the other; at once where the system asks for less motion
  DEBOUNCE_MS: 150,
  HITS_PER_PLACE: 2,
  PLACES_PER_PAGE: 25,
  TIME: [null, 90, 365, 1095],
  MISS_AFTER_MS: 1500,
  MISSES_KEPT: 100,
  ENGINE: {},
  // the marks around the markers of the result that is selected (the highlight color) and pointed at, in points; a
  // request's own symbol is taken to be REQUEST_PT across. FIT: the map showing every result, with this much room
  MARKS_ID: "activity-search-marks",
  MARK: { REQUEST_PT: 20, GAP_PT: 1.5, PICKED_PT: 3, HOVER_PT: 1.5, HOVER: "#151515", HOVER_CASING: "#ffffff" },
  OTHERS_EFFECT: "grayscale(100%) opacity(35%)", // the other markers with "Only these on the map" off
  MAP_DELAY_MS: 250, // the map follows the typing this much after the list does
  FIT_EXPAND: 1.35,
  FIT_MIN_FT: 1500,
  // a record's icon by kind (a contact: its method's, NOTES.CONTACT.METHOD_ICONS)
  ICONS: { request: "clipboard", note: "speech-bubble", email: "envelope" },
  TEXT: {
    LABEL: "Search results",
    HAND_OFF: (text) => `Search activity for “${text}”`, // the last row of the other modes' lists
    BACK: "Back to layers and tools",
    BACK_KEY: "Esc",
    HEADING: (text) => `“${text}”`,
    LOADING: "Loading the records…",
    // the filters, each with its count
    KINDS: { all: "All", request: "Requests", contact: "Contacts", note: "Notes", email: "Emails" },
    KINDS_LABEL: "Show",
    KIND: (label, n) => `${label} ${n}`,
    TIME: "Time",
    TIME_ALL: "Any time",
    TIME_DAYS: (d) => (d % 365 === 0 ? `Last ${d === 365 ? "year" : `${d / 365} years`}` : `Last ${d} days`),
    SORT: "Sort",
    SORTS: { best: "Best match", newest: "Newest" },
    ONLY: "Only these on the map",
    MORE_FILTERS: (n) => (n ? `More filters (${n})` : "More filters"),
    FEWER_FILTERS: "Fewer filters",
    EXACT: "Exact words only",
    LEAVE_OUT: "Leave out",
    LEAVE_OUT_HINT: "radar, study",
    // on the map, under the box: the places with a marker, of all listed (a layer that is off or out of scale has none)
    ON_MAP: (n, of) => `Showing ${n === of ? "" : `${n} of `}${of} matching place${of === 1 ? "" : "s"}`,
    ZOOM_ALL: "Zoom to all",
    // the results
    PLACES: (n, related) => [n || !related ? `${n} place${n === 1 ? "" : "s"}` : null, related ? `${related} related` : null].filter(Boolean).join(" and "),
    RELATED: "Related",
    PARTIAL_SHOW: (n) => `Show ${n} that match${n === 1 ? "es" : ""} some of your words`,
    PARTIAL_HIDE: "Some of your words",
    MORE_HERE: (n) => `${n} more here`,
    OPEN_NOTES: (n) => `Open all notes (${n})`, // on the selected result
    OPEN_REQUEST: "Open request and notes",
    AGAIN: (text) => `Search again: “${text}”`,
    MORE_PLACES: "Show more",
    CORRECTED: (words) => `Showing results for ${words.map((w) => `“${w}”`).join(", ")}.`,
    FILTERED_OUT: "Nothing matches with these filters.", // a filter is the reason, and its way out
    REMOVE_FILTERS: "Remove filters",
    NOTHING: "No record matches every word.",
    NOT_SEARCHED: "Attachments and scans aren't searched.",
    NOT_FOUND: "It isn't on the map: the feature or the request wasn't found.",
    NO_PLACE: "No place",
    // the small print of a record: the other fields that matched
    ALSO: { subject: "Subject", category: "Category", type: "Type", location: "Location", people: "People", details: "Details", resolution: "Resolution", text: "Notes" },
    CALLER: "Caller", // the name of who called, on a contact; FROM: of who sent the request
    FROM: "From",
    FIELD: (label) => `${label}: `,
    // a read that failed: what is missing, and Retry
    FAILED_NOTES: (why) => `Couldn't read the notes, contacts and emails: ${why}`,
    FAILED_REQUESTS: (why) => `Couldn't read the requests: ${why}`,
    FAILED_NEW: (why) => `Couldn't check for new records: ${why}`,
    RETRY: "Retry",
    // the legend's line under "Notes and contacts" while only the results are on the map (never the search text: Print draws it)
    MAP_LINE: "Search results",
    READ_AS: (subjects, other, soft) => `Activity search: read as ${subjects.length ? subjects.join("; ") : "no known subject"}; ${other} other word${other === 1 ? "" : "s"}, ${soft} that only help${soft === 1 ? "s" : ""} the order.`,
  },
};

// ---- Filing emails into Atlas (section 96; emailCode.js, emailChain.js, emailInbox.js, emailFile.js) ----
// Staff file Outlook emails onto entries. With an entry's code in the subject ("[Atlas E-3F9A21C7]"), the Power
// Automate flow files the email at once; without one, it waits in the inbox table until its sender chooses where it
// goes. ENABLED false: Atlas is exactly as before (no codes, no Copy email code, no inbox). Never an email address,
// email text or file name in the console or a URL.
export const EMAIL = {
  ENABLED: true,
  // the code: PREFIX + HEX_LENGTH hex characters of the entry's GlobalID; TAG: what goes in a subject (the flow's rule:
  // "[Atlas " + code + "]", any case, spaces tolerated)
  CODE: { PREFIX: "E-", HEX_LENGTH: 8, TAG: (code) => `[Atlas ${code}]`, TAG_WORD: "Atlas" },
  // the inbox table (Jackson's, 2026-12-16): attachments on, editor tracking on, no deletes
  INBOX: {
    ITEM_ID: "f6513952e0724773967657dc54955bc2", TABLE_INDEX: 0,
    FIELDS: { RECEIVED: "received", FROM_EMAIL: "from_email", FROM_NAME: "from_name", SUBJECT: "subject", BODY: "body_text",
      CODES: "codes_found", STATUS: "status", FILED_ENTRY: "filed_entry" },
    STATUS: { UNFILED: "unfiled", FILED: "filed", DISMISSED: "dismissed" },
    PARAM: "inbox", // ?inbox=<GlobalID> opens the File dialog
  },
  // section 98: email filers (roster atlas_role) see "All emails to file" (every unfiled row, senders off the roster
  // included), can open any inbox row and move any email entry. ADMIN_ROLE is the name until section 98; read as well
  // for one release (both roles are filers), then removed.
  FILER_ROLE: "email_filer",
  ADMIN_ROLE: "email_admin",
  REMIND_DAYS: 7, // an inbox row older than this shows "waiting since {date}"
  // section 99: Defender's attachment-scan placeholder, matched in a stored email's text (phrases, case ignored) or an
  // attachment's name. Empty until Jackson has the exact text from a failed test: the check is off.
  SCAN_PLACEHOLDERS: [],
  SCAN_PLACEHOLDER_NAMES: [],
  SHORT_LINE: 60,
  // section 100, display only (the stored text never changes): an email's forward with no text of its own is left out
  // (FORWARD_PREFIXES, after any "RE:"); a signature (SIGNOFFS then at most SIG_MAX_LINES short lines, or a "-- " line)
  // is shown folded; BANNERS lines (and the scan placeholders) are left out
  FORWARD_PREFIXES: ["FW:", "Fwd:", "FWD:"],
  SIGNOFFS: ["Best", "Best regards", "Thanks", "Thank you", "Regards", "Kind regards", "Sincerely", "Cheers", "Respectfully"],
  SIG_MAX_LINES: 8,
  BANNERS: ["CAUTION: This email originated from outside"], // section 99: a plain-text line under this many characters is "short" (compactShortLines)
  PREVIEW_CHARS: 180, // the email card's preview: the first two sentences of the newest message, at most this long
  MAX_THUMBS: 4, // photo thumbnails on a compact email card
  // Email v2 (section 97): the flow stores only the original email, "<code>_email.txt" (the whole .eml text); Atlas
  // parses it in the browser (emailParse.js, the vendored postal-mime), shows it, and saves resized photos.
  ORIGINAL_SUFFIX: "_email.txt",
  MAX_ATTACH_BYTES: 9961472, // 9.5 MB: a file at or over this isn't saved as an attachment (it stays in the email)
  PHOTO_MAX_PX: 2000, // a photo with a longer side over this is resized to it
  PHOTO_KEEP_BYTES: 500000, // a photo over this is resized (re-encoded) even when small enough in pixels
  PHOTO_QUALITY: 0.8, // JPEG quality of a resized photo
  PHOTO_TYPES: ["image/jpeg", "image/png", "image/webp"], // the photos Atlas resizes; any other image stays in the email
  // the images shown as pictures; any other type is a file with Download. Never image/svg+xml: an SVG can hold a script,
  // which runs as Atlas when the picture is opened in its own tab (section 106)
  SHOW_IMAGE_TYPES: ["image/jpeg", "image/jpg", "image/pjpeg", "image/png", "image/gif", "image/webp", "image/bmp", "image/avif", "image/heic", "image/heif", "image/tiff"],
  SKIP_IMAGE_BYTES: 20000, // an image under this is decoration (signature logos, icons), not an attachment
  // the text fields Atlas cuts to the layer's field length (section 97): what ends a cut text
  CUT_MARKER: "[Cut. Full text is in the original email.]",
  // codes Atlas finds in an email's subject and text (findCodes): request numbers and parcel IDs as the layers store them
  FIND: {
    REQUEST: /\bCR-\d{4}-\d{3,6}\b/gi,
    PARCEL: /\b\d{2}-\d{3}-,\d{3}[A-Z]?-,\d{4}-?/g,
  },
  // An email chain's header labels (emailChain.js): a FROM line followed within LOOKAHEAD lines by SENT (Sent or
  // Date), then SUBJECT (TO and CC allowed between). LOOKAHEAD: how many lines after FROM the SENT and SUBJECT lines may be; SEPARATOR_MIN: a line of this many
  // underscores or dashes just before a cut belongs to the cut; ORIGINAL and FORWARDED: lines that start a quoted message
  // (their header block, when one follows, is read too); WROTE: "On <date>, <name> wrote:" (Gmail, Apple Mail), on one
  // line or two. MONTHS: month names for the dates ("Wednesday, December 16, 2026 12:35 PM", "Wed, Dec 16, 2026 at
  // 12:35 PM"). NO_NAME: a sender with only an address (never shown).
  CHAIN: {
    HEADERS: { FROM: ["From"], SENT: ["Sent", "Date"], TO: ["To"], CC: ["Cc", "Bcc"], SUBJECT: ["Subject"] },
    ORIGINAL: /^-{2,}\s*Original Message\s*-{2,}$/i,
    FORWARDED: /^-{2,}\s*Forwarded message\s*-{2,}$/i,
    WROTE: /^On\s+(.+?)\s+wrote:$/i,
    LOOKAHEAD: 5, SEPARATOR_MIN: 10,
    LINE_MAX: 1000, // a longer line is never a header line, and a longer name, date or subject is cut to it (section 106)
    // the header line Atlas writes before each message it files (section 96: "--- Wednesday, December 16, 2026 at
    // 12:35 PM · Person 2 ---"), read back as a cut, so a filed entry splits into the same messages
    ATLAS_LINE: /^-{3} (.+) · (.+) -{3}$/,
    ATLAS_FORMAT: (when, from) => `--- ${when} · ${from} ---`,
    ATLAS_DATE: { weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" },
    MONTHS: ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"],
    NO_NAME: "Unknown sender",
  },
  MOVE_PARAM: "move", // ?entry=<code>&move=1 opens Move
  SEEN_KEY: "parcelviewer.emailSeen", // the New email marker's last seen times, by entry GlobalID
  DAY_FORMAT: { month: "short", day: "numeric", year: "numeric" },
  TIME_FORMAT: { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" },
  TEXT: {
    // an email entry on the timeline (section 96)
    FROM: (name) => `Email from ${name || "an unknown sender"}`,
    ORIGINAL: "Original email",
    SHOW_ALL: "Show all",
    // the inbox and the File dialog (section 96)
    TO_FILE: (n) => `Emails to file (${n})`,
    ALL_TO_FILE: (n) => `All emails to file (${n})`,
    NOT_YOURS: "This email was sent by someone else. Ask an email filer to file it.",
    WAITING_SINCE: (day) => `waiting since ${day}`,
    INBOX_FAILED: (why) => `Couldn't load the emails to file: ${why}`,
    DIALOG_HEADING: "File this email",
    MOVE_HEADING: "Move this email",
    WHERE: "Where",
    MATCH_ENTRY: (code, label) => (label ? `Entry ${code} on ${label}` : `Entry ${code}`),
    MATCH_REQUEST: (label) => label,
    MATCH_PARCEL: (label) => `Parcel ${label}`,
    // the File dialog's Where (section 98)
    USE_SELECTED: (noun, label) => (label ? `Use the selected ${noun || "feature"}: ${label}` : `Use the selected ${noun || "feature"}`),
    FILES_TO: (label) => (label ? `Files to: ${label}` : "Files to the chosen place"),
    CHANGE_PLACE: "Change",
    PICK_ON_MAP: "Pick on the map",
    PICK_BAR: "Click a feature on the map to file this email",
    PICK_CANCEL: "Cancel",
    SEARCH_PLACE: "Search",
    MORE_WAYS: "More ways",
    ENTER_CODE: "Enter a code",
    CODE_PLACEHOLDER: "E-3F9A21C7 or CR-2026-0401",
    SEARCH_FIND: "Find",
    CODE_NONE: "Nothing has that code.",
    NO_PLACE: "Choose where this email goes.",
    // the File dialog's sections (section 100)
    PLACE_HEADING: "Place",
    MESSAGES_HEADING: "Messages",
    FILES_HEADING: "Files",
    ORIGINAL_HEADING: "Original email",
    MESSAGES_OF: (n, total) => `${n} of ${total} message${total === 1 ? "" : "s"}`,
    FILES_OF: (n, total) => `${n} of ${total} file${total === 1 ? "" : "s"}`,
    SELECT_ALL: "Select all",
    SELECT_NONE: "Select none",
    MESSAGE_FALLBACK: (n) => `Message ${n}`,
    READ: "Read",
    READ_LESS: "Hide message",
    KEEP_ORIGINAL: "Keep the original email",
    KEEP_ORIGINAL_HINT: "Ticked while every message is kept, so parts left out don't come back through it.",
    MOVE_WHAT: (messages, files) => `The whole email moves: ${messages} message${messages === 1 ? "" : "s"}${files ? ` and ${files} file${files === 1 ? "" : "s"}` : ""}. The old entry is retracted once the new one is saved.`,
    FILE: "File email",
    NOT_NEEDED: "Not needed",
    FILING: "Filing…",
    LOADING: "Loading the email…",
    LOAD_FAILED: (why) => `Couldn't load the email: ${why}`,
    ALREADY: (status) => `This email is already ${status}.`,
    PICK_ONE: "Tick at least one message.",
    PICK_PLACE: "Choose where it goes first.",
    // section 99: one toast at the end of filing; what failed is said in the dialog
    FILED_OK: "Email filed.",
    FILED_SOME: (n) => `Email filed. ${n} file${n === 1 ? "" : "s"} couldn't be added.`,
    MOVED_OK: "Email moved.",
    MOVED_SOME: (n) => `Email moved. ${n} file${n === 1 ? "" : "s"} couldn't be added.`,
    FILES_FAILED: (names) => `Not added: ${names.length ? names.join(", ") : "some files"}. Use Add missing files on the entry to try again.`,
    ALREADY_FILED: "This email was already filed.",
    ALREADY_MOVED: "This email was already moved.",
    OPEN_ENTRY: "Open the entry",
    INBOX_NOT_UPDATED: "The email was filed, but the inbox couldn't be updated. Dismiss it from the inbox.",
    MOVE_NOT_RETRACTED: "The email was moved, but the old entry couldn't be retracted. Retract it by hand.",
    // Add missing files (an email entry's menu)
    ADD_MISSING: "Add missing files",
    ALL_THERE: "All files are already on this entry.",
    MISSING_ADDED: (n) => `${n} missing file${n === 1 ? "" : "s"} added.`,
    MISSING_SOME: (added, failed) => `${added} added; ${failed} couldn't be added.`,
    MISSING_FAILED: "Couldn't read the original email to add its files.",
    DISMISSED: "Marked as not needed.",
    // one error line per failed step; the entry stays and the inbox row stays unfiled
    SAVE_FAILED: (why) => `Couldn't file the email: ${why}`,
    INBOX_OFF: "The email inbox table couldn't be loaded, so emails to file aren't listed:",
    INBOX_FIELDS: (names) => `The email inbox table lacks ${names}; emails to file aren't listed.`,
    // Move and "Based on an email" (section 96)
    MOVE: "Move email",
    NEW_EMAIL: "New email", // For you, on a follow-up with an email filed on its chain (section 8)
    BASED_ON_ASK: "Based on an email (optional)",
    BASED_ON_CHOICE: (name, day) => [name || "Unknown sender", day].filter(Boolean).join(", "),
    BASED_ON: "Based on:",
    BASED_ON_LINK: (name, day) => `email from ${[name || "an unknown sender", day].filter(Boolean).join(", ")}`,
    // email v2 (section 97)
    PARSE_FAILED: "This email couldn't be read. You can still download it.",
    SCAN_NOTE: "Some attachments may be missing because they were still being scanned. Check the original in Outlook.",
    SCAN_CONSOLE: (n) => `Email: ${n} sign${n === 1 ? "" : "s"} of attachments still being scanned when the email was stored.`,
    UNNAMED_FILE: "attachment",
    ADDRESS_HIDDEN: "[address]", // an email address in an email's text, hidden (section 97)
    VIEWER_HEADING: "Original email",
    VIEWER_LOADING: "Reading the email…",
    VIEWER_FROM: (name, day) => [name || "Unknown sender", day].filter(Boolean).join(" · "), // callers pass fmtName / fmtDate values
    VIEWER_MESSAGES: "Messages",
    VIEWER_FILES: "Attachments",
    VIEWER_NO_FILES: "No attachments.",
    VIEWER_DECORATION: (n) => `${n} small image${n === 1 ? "" : "s"} (logos, icons) not shown.`,
    DOWNLOAD_ORIGINAL: "Download original",
    DOWNLOAD: "Download",
    VIEWER_CLOSE: "Close",
    ADDING_PHOTOS: "Adding photos from the email…",
    PHOTOS_ADDED: (n) => `${n} file${n === 1 ? "" : "s"} added from the email.`,
    PHOTOS_FAILED: "Couldn't add the photos from the email. They are still in the original email.",
    PHOTO_SKIPPED: "This image can't be shown here. Download it to open it.",
    TOO_BIG_FILE: "Over 9.5 MB: in the original email only.",
    TOO_MANY_REFS: "Too many linked entries.",
    PHOTO_SKIPPED_FILING: "This image can't be resized here: it stays in the original email.",
    KEPT_IN_EMAIL: (names) => `In the original email only: ${names}.`,
    // the compact email card (section 98)
    SHOW_FULL: "Show full exchange",
    SIGNATURE_SHOW: "Show signature",
    SIGNATURE_HIDE: "Hide signature",
    HIDE_FULL: "Hide",
    OPEN_WINDOW: "Open in a window",
    COUNTS: (messages, photos, files) => [`${messages} message${messages === 1 ? "" : "s"}`, photos ? `${photos} photo${photos === 1 ? "" : "s"}` : null, files ? `${files} file${files === 1 ? "" : "s"}` : null].filter(Boolean).join(" · "),
    // the Activity Log's email actions (section 100)
    COPIED_THREAD: (code, label) => (label ? `Copied ${code} · ${label}` : `Copied ${code}`),
    ADD_EMAIL: "Add email",
    WAITING_HEADING: "Emails waiting to be filed",
    WAITING_SEARCH: "Search subject or sender",
    WAITING_NONE: "No emails waiting to be filed.",
    WAITING_NO_MATCH: "No waiting email matches.",
    WAITING_HOW: "To file one here, send or forward it to the Atlas mailbox, then choose it here.",
    // grouping by filed_under (section 98)
    FILED_UNDER: "Filed under",
    FILED_UNDER_CODE: (code) => `another entry (${code})`,
    FILED_COUNT: (n) => `${n} email${n === 1 ? "" : "s"}`,
    FILED_COUNT_TITLE: "Show only the emails filed under this entry",
    FILTER_BAR: (n, label) => `Showing ${n} email${n === 1 ? "" : "s"} filed under ${label}.`,
    FILTER_CLEAR: "Show all entries",
    ENTRY_LABEL_FOLLOWUP: (name) => `Follow-up for ${name || "someone"}`,
    ENTRY_LABEL_EMAIL: (name) => `Email from ${name || "an unknown sender"}`,
    // the Activity Log's email actions (section 100)
    COPIED_THREAD: (code, label) => (label ? `Copied ${code} · ${label}` : `Copied ${code}`),
    ADD_EMAIL: "Add email",
    WAITING_HEADING: "Emails waiting to be filed",
    WAITING_SEARCH: "Search subject or sender",
    WAITING_NONE: "No emails waiting to be filed.",
    WAITING_NO_MATCH: "No waiting email matches.",
    WAITING_HOW: "To file one here, send or forward it to the Atlas mailbox, then choose it here.",
    COPY_CODE: "Copy email code",
    COPIED: "Email code copied. Paste it in the subject.",
    COPY_FAILED: "Couldn't copy. The email code is:",
    ENTRY_MENU: "Entry actions",
    NO_CODE: "This entry has no email code yet.",
    // console lines: counts only
    CODES_FIXED: (n) => `Email codes: ${n} entr${n === 1 ? "y" : "ies"} given a new or missing code.`,
    CODE_FAILED: "Email codes: couldn't write an entry's code; the next load writes it:",
    CHECK_FAILED: "Email codes: the duplicate check couldn't run this time:",
    OFF: "Email filing is off (EMAIL.ENABLED).",
  },
};

// ---- Attribute table (attributeTable.js; section 50) ----
// A table pane docked under the map for any layer with a pop-up (the "Open table" action in Layers). Read only. Open
// tables are session only; the pane height, column changes and the view preferences are kept per browser.
// Rows: the layer's ordered object id list (queried once per where / sort / extent), then pages of PAGE_SIZE rows by id,
// at most PAGE_CACHE pages kept per tab. OVERSCAN rows are drawn above and below the view.
// Selection: the app's one selection (SELECTION, section 61): its cap, drawing and symbols are there. HOVER: the row under the pointer emphasized on the
// map after DELAY_MS (CACHE geometries kept per tab). Zoom to selected: the extent times ZOOM_EXPAND; one point at
// POINT_ZOOM_SCALE.
// Columns (section 8 of the brief): the user's own changes, else the shared setup saved in Map Viewer (the layer's
// attributeTableTemplate), else the pop-up's fields, else all fields. AUTO_HIDE (regular expressions, case-insensitive,
// matched against field names) are hidden in the last two cases, with the object id, guid fields and editor tracking.
// LAYERS: rare overrides by stable layer key ("<service url>/<layer id>"): { widths: { field: px }, freeze: "field" }.
export const TABLE = {
  ENABLED: true,
  PAGE_SIZE: 100,
  PAGE_CACHE: 20,
  OVERSCAN: 10,
  ROW_HEIGHT: { compact: 28, comfortable: 36 },
  DEFAULT_DENSITY: "compact",
  STRIPES: true,
  // the selection's cap, drawing and symbol moved to SELECTION (section 61): MAX_SELECT, MAX_DRAWN, FULL_PRECISION_SCALE,
  // BATCH, SET_SYMBOL
  HOVER: { ENABLED: true, DELAY_MS: 150, CACHE: 200 },
  ZOOM_EXPAND: 1.2,
  POINT_ZOOM_SCALE: 1200,
  EXTENT_DEBOUNCE_MS: 400,
  SEARCH: { MIN_CHARS: 2, DEBOUNCE_MS: 300 },
  ID_PAGE: 2000, // ids per request when the id list has to be read in pages (a server that ignores the sort for ids)
  ORDER_CHECK_ROWS: 50, // rows compared once per layer to learn whether the server sorts the id list
  COPY_MAX_ROWS: 500,
  EXPORT_MAX_ROWS: 20000,
  EXPORT_PAGE: 1000, // rows per request while preparing a download
  LOADER_DELAY_MS: 250,
  PANE: { DEFAULT_PERCENT: 40, MIN_PX: 120, MIN_MAP_PX: 160, COLLAPSED_PX: 40, KEY_STEP_PX: 10, KEY_STEP_BIG_PX: 50, STORAGE_KEY: "parcelviewer.tablePaneHeight" },
  // MENU_PX: the header's column menu button (section 70), counted in a column's measured width
  COL: { MIN_PX: 60, MAX_PX: 480, DEFAULT_PX: 140, PAD_PX: 24, AUTO_WIDTH_PERCENTILE: 0.9, CHECK_PX: 34, MENU_PX: 24, FREEZE_FIRST: true, STORAGE_KEY: "parcelviewer.tableColumns" },
  AUTO_HIDE: ["^Shape__", "^GlobalID$", "^Shape_Length$", "^Shape_Area$", "^Shape\\.(STArea|STLength)\\(\\)$"], // plus the object id, guid fields and editFieldsInfo fields
  LAYERS: {}, // rare overrides by stable layer key: { widths: { field: px }, freeze: "field" } (section 8c)
  PREFS_KEY: "parcelviewer.tablePrefs", // density, stripes, hover
  // Filter map (section 73): the map follows each tab's table filters (its quick search and the value filters from field
  // stats; not Map extent or Show selected only). One setting for every tab, saved per browser; off by default.
  FILTER_MAP: {
    DEFAULT: false,
    STORAGE_KEY: "parcelviewer.tableFilterMap",
    TEXT: {
      TOGGLE: "Filter map",
      TIP_OFF: "Filter map: the map also shows only the rows the table's search and value filters leave",
      TIP_ON: "Filter map is on: the table's search and value filters also filter the map. Click to stop.",
      FOOTER: "Map filtered",
      CHIP_TIP: (text) => `${text} (also filters the map)`,
    },
  },
  // Field stats (section 70): a column's menu, "Show stats". TOP_N values listed; DECIMALS shown (trimmed); up to
  // MAX_CLIENT_ROWS values read for the browser path when the layer can't compute a stat on the server; the popover's
  // width; LOADER_DELAY_MS before its loader shows.
  STATS: {
    TOP_N: 10,
    DECIMALS: 2,
    MAX_CLIENT_ROWS: 20000,
    POPOVER_WIDTH_REM: 18,
    LOADER_DELAY_MS: 250,
    // The distribution curve of a number field (section 73): a smoothed density (Gaussian kernel, Silverman's bandwidth)
    // on GRID points, HEIGHT_PX tall. Values: the ones the stats read, else one paged read up to MAX_VALUES; the density
    // from a deterministic sample of SAMPLE. Always a log 10 scale (section 74: nearly every field is skewed): drawn from
    // the positive values, zeros and negatives left off the curve (and said) but counted in a selection. Median and mean labels whose text would come within
    // LABEL_GAP_PX of each other: the mean's goes a row higher (section 75). A selection snaps to SNAP_DIGITS significant digits on the drawn
    // scale; the arrow keys move a handle by KEY_STEP of the range (Shift: KEY_STEP_BIG).
    CURVE: {
      HEIGHT_PX: 90, GRID: 100, SAMPLE: 5000, MAX_VALUES: 20000, LABEL_GAP_PX: 6, SNAP_DIGITS: 2, LABEL_CHAR_PX: 5.6,
      KEY_STEP: 0.01, KEY_STEP_BIG: 0.1,
      TEXT: {
        LABEL: (alias) => `Distribution of ${alias}`,
        OPERATORS: { le: "≤", ge: "≥", between: "Between" },
        OPERATOR_LABEL: "Select values",
        RULE: (alias, op, a, b) => (op === "between" ? `${alias} ${a} to ${b}` : `${alias} ${op === "le" ? "≤" : "≥"} ${a}`),
        READOUT: (rule, n, pct, about) => `${rule} · ${about ? "about " : ""}${n} rows (${pct})`,
        HINT: "Drag on the curve to select values",
        LOG_SCALE: "log scale",
        NOT_DRAWN: (n) => `${n.toLocaleString("en-US")} value${n === 1 ? "" : "s"} ≤ 0 not on the curve`,
        SAMPLE: "from a sample",
        MEDIAN: "median",
        MEAN: "mean",
        CLEAR: "Clear",
        FILTER: "Filter table",
        HANDLE: (which, value) => `${which === "a" ? "Lower" : "Upper"} bound: ${value}`,
      },
    },
    TEXT: {
      MENU_BUTTON: (alias) => `Column menu: ${alias}`,
      SHOW: "Show stats",
      CLOSE: "Close stats",
      SCOPE: (n) => `Based on ${n.toLocaleString("en-US")} row${n === 1 ? "" : "s"}`,
      FILTERS_ON: "filters on",
      LABELS: { scope: "Rows", count: "Count", empty: "Empty", min: "Minimum", max: "Maximum", mean: "Mean", median: "Median", sum: "Sum", unique: "Unique values", earliest: "Earliest", latest: "Latest" },
      TOP: (n) => `Top ${n} value${n === 1 ? "" : "s"}`,
      OTHER: (n) => `Other values: ${n.toLocaleString("en-US")}`,
      OTHER_LABEL: "Other values",
      FILTER_TIP: (label) => `Show only rows with ${label}`,
      NOT_AVAILABLE: "not available",
      MORE_THAN: (n) => `more than ${n.toLocaleString("en-US")}`,
      NO_MEDIAN: "Median not available for this layer",
      NO_TOP: "Top values not available for this layer",
      NO_ROWS: "No rows to compute.",
      LOADING: "Computing stats…",
      FAILED: "Couldn't compute stats.",
      RETRY: "Retry",
      COPY: "Copy",
      COPY_TIP: "Copy these stats as text",
      CHIP: (alias, label) => `${alias}: ${label}`,
      OWN_LEFT_OUT: (chip) => `without "${chip}"`, // a field's own value filter, left out of its own stats (section 73)
    },
  },
  TEXT: {
    OPEN: "Open table",
    PANE_LABEL: "Attribute table",
    TABS_LABEL: "Open tables",
    CLOSE_TAB: "Close this table",
    COLLAPSE: "Collapse the table",
    RESTORE: "Restore the table",
    MAXIMIZE: "Maximize the table",
    UNMAXIMIZE: "Restore the table's height",
    CLOSE_ALL: "Close all tables",
    CLOSE_ALL_ASK: (n) => `Close all ${n} tables?`,
    SPLITTER: "Resize the table",
    SEARCH: "Search this table",
    ZOOM_SELECTED: "Zoom to selected",
    SELECTED_ONLY: "Show selected only",
    CLEAR_SELECTION: "Clear selection",
    NOTHING_SELECTED: "Select rows first",
    SELECTED_CHIP: (n) => `${n.toLocaleString("en-US")} selected`,
    MAP_EXTENT_TIP: "Only rows in the map's current extent",
    COLUMNS: "Columns",
    DOWNLOAD: "Download",
    MORE: "More",
    DENSITY: "Row height",
    COMPACT: "Compact",
    COMFORTABLE: "Comfortable",
    STRIPES: "Striped rows",
    HOVER: "Highlight on hover",
    RESET_COLUMNS: "Reset columns",
    CHIP_EXTENT: "Map extent",
    CHIP_SELECTED: "Selected only",
    CHIP_SEARCH: (text) => `Search: ${text}`,
    CHIP_REMOVE: "Remove this filter",
    ROWS: (n) => `${n.toLocaleString("en-US")} row${n === 1 ? "" : "s"}`,
    FOOT_SELECTED: (n, hidden) => `${n.toLocaleString("en-US")} selected${hidden ? `, ${hidden.toLocaleString("en-US")} not shown` : ""}`,
    FOOT_EXTENT: "Map extent on",
    FOOT_LAYER_OFF: "Layer is off: nothing drawn on the map",
    FOOT_DRAWN: (n) => `Drawing the first ${n.toLocaleString("en-US")} selected`,
    FOOT_NOT_IN_ROWS: "Not in the current rows",
    FOOT_SORT_LOCAL: "This layer can't sort on the server; shown in the default order",
    LOADING: "Loading rows…",
    LOAD_FAILED: "Couldn't load rows.",
    RETRY: "Retry",
    EMPTY: "No rows match",
    CLEAR_FILTERS: "Clear filters",
    LAYER_ERROR: "Couldn't read this layer",
    SELECT_ROW: "Select row",
    SELECT_ALL: "Select all matching rows",
    TOO_MANY: (max) => `Only ${max.toLocaleString("en-US")} rows can be selected at once. Narrow the rows with a search, Map extent or the filter first.`,
    TYPE: { text: "text", number: "number", date: "date", "date-only": "date", coded: "coded" },
    HEADER_TIP: (name, type) => `${name} (${type}). Click to sort, Shift+click to add a sort.`,
    RESIZE_COLUMN: "Resize the column (double-click to fit)",
    CHOOSER_TITLE: "Columns",
    CHOOSER_FILTER: "Find a field",
    SHOW_ALL: "Show all",
    RESET: "Reset to default",
    MOVE_UP: "Move up",
    MOVE_DOWN: "Move down",
    FREEZE: "Freeze first column",
    SOURCE: { user: "Your changes", map: "Shared setup from the map", popup: "From the pop-up", all: "All fields" },
    SHARED_CHANGED: "The shared setup for this layer changed. Your changes were reset.",
    MENU_ZOOM: "Zoom to",
    MENU_SHOW: "Show in panel",
    MENU_SELECT: "Select",
    MENU_DESELECT: "Deselect",
    MENU_COPY_VALUE: "Copy value",
    MENU_COPY_ROW: "Copy row",
    MENU_COPY_SELECTED: "Copy selected rows",
    COPIED: "Copied",
    COPY_FAILED: "Couldn't copy",
    COPY_FAILED_MSG: "The browser didn't allow copying. Select the text and press Ctrl+C.",
    COPY_CAP: (max) => `Only the first ${max.toLocaleString("en-US")} selected rows were copied.`,
    CSV_ALL: "CSV: all rows",
    CSV_SELECTED: "CSV: selected rows",
    XLSX_ALL: "Excel: all rows",
    XLSX_SELECTED: "Excel: selected rows",
    PREPARING: (done, total) => `Preparing ${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`,
    CANCEL: "Cancel",
    EXPORT_CAP: (max) => `Downloads are limited to ${max.toLocaleString("en-US")} rows. Narrow the rows first.`,
    EXPORT_FAILED: "Couldn't prepare the download",
    EXPORT_NOTHING: "There are no rows to download.",
    INFO_SHEET: "Export info",
    INFO: { LAYER: "Layer", TIME: "Exported", ROWS: "Rows", WHERE: "Layer filter", EXTENT: "Map extent", SEARCH: "Search", SELECTED: "Selected rows only", SORT: "Sort", NONE: "None", YES: "Yes", DEFAULT_SORT: "Default (object id)" },
  },
};

// ---- The map's cursor (mapCursor.js, section 63): one owner; the highest priority shown, then the latest ----
export const MAP_CURSOR = {
  PRIORITY: { BADGE: 10, MEASURE_LABEL: 20, WORKSPACE: 30, BOX: 40 },
};

// ---- The map hover (section 68): one pointer listener and one hit test at a time for the badges and the plans ----
// PRIORITY: who wins where both are under the pointer (the badges' tooltip shows, the plans' doesn't). A hovered badge's
// box on screen (its size plus BOX_MARGIN_PX) keeps the hover without a hit test while the pointer stays inside, and ends
// it the moment the pointer leaves. PX_PER_PT: CSS pixels per point (symbol sizes are in points). The tooltips sit TIP_GAP_PX
// right and below the pointer, TIP_FLIP_GAP_PX left or above it near the host's edge, never closer than TIP_EDGE_PX to it.
export const MAP_HOVER = {
  PRIORITY: { BADGES: 20, REQUESTS: 15, PLANS: 10 }, // REQUESTS: only while the activity search is open (section 103)
  BOX_MARGIN_PX: 2,
  PX_PER_PT: 4 / 3,
  TIP_GAP_PX: { x: 14, y: 16 },
  TIP_FLIP_GAP_PX: 10,
  TIP_EDGE_PX: 4,
};

// ---- One selection for the map, the table and the panel (section 61) ----
// selectionStore.js holds it: an ordered list of { layerKey, oid } (layerKey: the stable key, service URL plus layer id,
// never the title), the active item (the one in the right panel) and the last change's origin. The order is the panel's
// paging order: layers in the order they got their first selected feature, inside a layer the order features were added.
export const SELECTION = {
  MAX_SELECT: 10000, // the whole selection (was TABLE.MAX_SELECT, removed)
  MAX_DRAWN: 7000, // drawn on the map, the first in selection order (was TABLE.MAX_DRAWN, removed)
  FULL_PRECISION_SCALE: 2400, // past this scale the selected features in view are read again at full precision
  BATCH: 2000, // ids per geometry query (never above the layer's maxRecordCount)
  GEOMETRY_CACHE: 12000, // geometries kept for the session by (layerKey, oid), least recently used dropped
  STICKY_LAYER: true, // Ctrl+click and Shift+click prefer a hit on a layer that already has selected features
  FOLLOW_ON_PAGE: true, // paging pans to the active feature when it is fully outside the view (no zoom change)
  BOX: {
    MIN_DRAG_PX: 5, // a Shift press that moves less is a Shift+click
    RELATIONSHIP: "intersects",
    LAYERS: "eligible", // "eligible": every layer a click can return ("Selecting only": that one); "sticky": the layers already selected
    ROW_TOLERANCE_PX: 8, // centers this close vertically are one row of the reading order
    FILL_ALPHA: 0.08,
    // which layer a box opens the panel on: "most", the layer with the most hits in the box (a tie: the upper layer in
    // map order), its first feature in reading order; "first", the old behaviour (the active feature stays)
    ACTIVE_LAYER: "most",
  },
  SET_SYMBOL: { WIDTH: 2, CASING_WIDTH: 3.5, CASING_ALPHA: 0.7, RING_SIZE: 12, LINE_ALPHA: 1 }, // was TABLE.SELECTION_SYMBOL
  ACTIVE: {
    CANDIDATE: "C", // A today, B muted set, C glow, D glow and a light fill (docs/active-candidates-*.png)
    MIN_COUNT: 2, // the active look (and its flash) only with at least this many selected: one feature is outlined as before
    GLOW_WIDTH: 8, GLOW_ALPHA: 0.25, // C and D: a soft band of the highlight color under the active outline (was 14 px at 0.35)
    FILL_ALPHA: 0.12, // D only: a light fill of the highlight color on the active polygon
    // B: the set muted, the active wider
    MUTED: { WIDTH: 2, LINE_ALPHA: 0.55, CASING_ALPHA: 0.5, ACTIVE_WIDTH: 4, ACTIVE_CASING_WIDTH: 7 },
    FLASH: { ENABLED: true, GROW_PX: 1.5, PULSES: 1, MS: 320 }, // one short breath (was two pulses of 4 px over 600 ms)
    ROW_BAR_PX: 5,
    // the active row's tint, stronger than the other selected rows' (light, dark)
    ROW_TINT: { LIGHT: "color-mix(in srgb, var(--calcite-color-brand) 26%, transparent)", DARK: "color-mix(in srgb, var(--calcite-color-brand) 40%, transparent)" },
  },
  CHIP: { MIN_COUNT: 2 },
  TEXT: {
    HITS_PAGER: (at, n) => `${at} of ${n} here`,
    LIST_PAGER: (at, n) => `${at} of ${n} selected`,
    CAPPED: (max) => `Selection limited to ${max.toLocaleString("en-US")} features.`,
    BOX_FAILED: "Couldn't select in a layer",
    BOX_FAILED_MSG: (title) => `"${title}" didn't answer the box selection. The other layers were selected.`,
    FILTER_FAILED: "Couldn't update the selection",
    FILTER_FAILED_MSG: (title) => `The selected features of "${title}" couldn't be checked against its new filter. They stay selected.`,
    CHIP_LABEL: "Selection",
    CHIP_COUNT: (n) => `${n.toLocaleString("en-US")} selected`,
    CHIP_LAYER: (title, n) => `${title} ${n.toLocaleString("en-US")}`,
    CHIP_OFF: "(off)",
    CHIP_LAYER_TIP: (title) => `Open the ${title} table with the selected rows`,
    CHIP_LAYER_NO_TABLE: (title) => `${title}: no table for this layer`,
    CHIP_CLEAR: "Clear the selection",
    CHIP_DRAWN: (n) => `Drawing the first ${n.toLocaleString("en-US")}`,
    PRINT_INCLUDE: "Include selection",
  },
};

// ---- Symbology presets ----
const OUTLINE = { color: [110, 110, 110, 0.5], width: 0.4 };
const fill = (color) => ({ type: "simple-fill", color, outline: OUTLINE });
const NO_DATA = [200, 200, 200, 0.2]; // the default symbol for null values, under "No data" in the legend
const EPS = 0.000001;

// None / up to 25% / 26 to 50% / over 50% of the parcel
function percentStyle(field, title, colors) {
  const labels = ["None", "Up to 25%", "26 to 50%", "Over 50%"];
  const ranges = [[0, 0], [EPS, 25], [25 + EPS, 50], [50 + EPS, 100]];
  return {
    type: "class-breaks",
    field,
    legendOptions: { title },
    defaultSymbol: fill(NO_DATA),
    defaultLabel: "No data",
    classBreakInfos: ranges.map(([minValue, maxValue], i) => ({
      minValue,
      maxValue,
      label: labels[i],
      symbol: fill(colors[i]),
    })),
  };
}

const BLUE = [[225, 225, 225, 0.35], [198, 219, 239, 0.85], [107, 174, 214, 0.9], [8, 81, 156, 0.95]];
const GREEN = [[225, 225, 225, 0.35], [199, 233, 192, 0.85], [116, 196, 118, 0.9], [0, 109, 44, 0.95]];
const ORANGE = [[225, 225, 225, 0.35], [253, 208, 162, 0.85], [253, 141, 60, 0.9], [166, 54, 3, 0.95]];
const BROWN = [[225, 225, 225, 0.35], [237, 224, 190, 0.85], [196, 160, 100, 0.9], [120, 78, 30, 0.95]];
const GREY = [[225, 225, 225, 0.35], [205, 205, 205, 0.85], [135, 135, 135, 0.9], [50, 50, 50, 0.95]];
// Five classes, light to dark, for the natural-breaks presets (no "None" class, so no neutral first color)
const PURPLE = [[242, 240, 247, 0.85], [203, 201, 226, 0.85], [158, 154, 200, 0.9], [117, 107, 177, 0.9], [84, 39, 143, 0.95]];

export const DEFAULT_STYLE = "original";

export const STYLES = {
  original: { label: "Original" },
  assessed: {
    label: "Assessed Value",
    field: "AssVal",
    breaks: { classes: 5, colors: PURPLE, format: "currency", title: "Assessed value ($)" },
  },
  floodplain: {
    label: "% in Floodplain",
    field: "pct_floodplain",
    renderer: percentStyle("pct_floodplain", "Floodplain share of parcel", BLUE),
  },
  ag: {
    label: "% with Ag. Soils",
    field: "total_pct_ag_soil",
    renderer: percentStyle("total_pct_ag_soil", "Ag soil share of parcel", BROWN),
  },
  forested: {
    label: "% Forested",
    field: "pct_forested",
    renderer: percentStyle("pct_forested", "Forested share of parcel", GREEN),
  },
  slope: {
    label: "% with Steep Slopes",
    field: "pct_slope_25_plus",
    renderer: percentStyle("pct_slope_25_plus", "Share of parcel over 25% slope", ORANGE),
  },
  impervious: {
    label: "% with Impervious",
    field: "pct_impervious",
    renderer: percentStyle("pct_impervious", "Impervious surface share of parcel", GREY),
  },
  karst: {
    label: "Karst Geology Density",
    field: "interpolated_karst_density",
    breaks: { classes: 5, colors: PURPLE, format: "number", title: "Interpolated karst density" },
  },
};

// Natural-breaks presets (`breaks`): the SDK computes the breaks once over the whole parcel layer the first time the
// preset is used; give up after this long and go back to what is drawn.
export const STYLE_BREAKS = { TIMEOUT_MS: 20000 };

// Used by classBreaks.js to build the natural-breaks renderers with the same look as the percent presets.
export const fillSymbol = fill;
export const NO_DATA_COLOR = NO_DATA;

// Section 93: the map preview image saved on a follow-up for someone outside the organization (followup_external 1),
// as the attachment ATTACHMENT_NAME, for the follow-up email flow to place in the email (mapPreview.js). Never shown in
// Atlas. BASEMAP: an SDK 5.1 basemap id (its reference layers, the place labels, are left off: no text in the image),
// or { TILE_URL } for a tiled map service. The parcels are drawn as thin gray outlines from the parcel layer's own URL;
// the one feature in ACCENT. Framing: the feature's extent times EXPAND, at a scale between MIN_SCALE (1:2,400, the
// closest) and MAX_SCALE (1:12,000). WIDTH × HEIGHT CSS pixels at PIXEL_RATIO; JPEG QUALITY, then RETRY_QUALITY, then
// RETRY_QUALITY at 1×, until the image is at most MAX_BYTES (else no image). TIMEOUT_MS: the whole render; the hidden
// view is kept for IDLE_DESTROY_MS after its last use. A preview that fails or times out never stops the save.
export const MAP_PREVIEW = {
  BASEMAP: "gray-vector",
  EXPAND: 1.6,
  MIN_SCALE: 2400,
  MAX_SCALE: 12000,
  WIDTH: 560,
  HEIGHT: 260,
  PIXEL_RATIO: 2,
  QUALITY: 0.75,
  RETRY_QUALITY: 0.6,
  MAX_BYTES: 150 * 1024,
  TIMEOUT_MS: 8000,
  IDLE_DESTROY_MS: 60000,
  ATTACHMENT_NAME: "map.jpg",
  CONTENT_TYPE: "image/jpeg",
  ACCENT: [0, 122, 194],
  PARCEL_OUTLINE: [150, 150, 150, 0.9],
  // the email's caption under the image (built by the flow; takeScreenshot leaves the view's attribution out)
  CAPTION: "Basemap: Esri · View on map",
  // Section 94: more to find the place by. BASEMAP_LABELS (section 94, after Jackson's review): the basemap's own label
  // (reference) layers, Esri's road and place names, are kept, and drawn under the feature and the callout. ROADS: the
  // township's road centerline layer (the road layer Road search uses, SEARCH.ROAD; its URL from the map, its name from
  // NAME_FIELDS joined with spaces) as thin gray lines labeled with their names (FONT_SIZE points at 1x, dark gray with a
  // white halo). ENABLED "auto": only when the basemap has no label layers (a tiled BASEMAP, or BASEMAP_LABELS false), so
  // names are never doubled; true: always; false: never. LABEL: the address callout (a white box, a thin border, dark
  // text, FONT_SIZE points at 1x), in the image's top left corner (MARGIN_PX at 1x; PAD_PX: the box's padding; CHAR_EM:
  // a character's average width, for the box's size). GEOCODE_TIMEOUT_MS: the nearest address (point info's reverse
  // geocode, never forStorage); a timeout gives no label, the image is still made.
  BASEMAP_LABELS: true,
  ROADS: { ENABLED: "auto", LINE: [150, 150, 150, 1], WIDTH: 1, LABEL_COLOR: [55, 55, 55], HALO_COLOR: [255, 255, 255], HALO_SIZE: 1.5, FONT_SIZE: 9, REPEAT_PT: 160 },
  LABEL: { FONT_SIZE: 8, COLOR: [35, 35, 35], BACKGROUND: [255, 255, 255, 0.92], BORDER: [140, 140, 140], BORDER_SIZE: 0.5,
    PAD_PX: 3, MARGIN_PX: 6, CHAR_EM: 0.56 },
  GEOCODE_TIMEOUT_MS: 4000,
  TEXT: { NEAR: (address) => `near ${address}` },
};

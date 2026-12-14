import { perf } from "./perf.js";
import { MAP_HOVER, NOTES, PLANS } from "./config.js";
import { quote } from "./filterSql.js";
import { andWhere } from "./tableGridLogic.js";
import { gidKey } from "./contactLogic.js";
import { inScale, layerVisibility, visibleInMap } from "./popupSelection.js";
import { createPlansExplain } from "./plansExplain.js";
import { linkedFeatures } from "./planLinks.js";
import { bandSizeVariable, dotOffset, dotSlots, highlightVisible, offsetFor, planDotAnchor, pointsPerUnit, precisionAt, tipLine, widthAtScale } from "./plansMapLogic.js";
import { anchorPoint } from "./notesLogic.js";
import { legendFrame } from "./notesMapSymbols.js";
import { mapHover } from "./mapHover.js";
import { badgeBox, distanceToPaths, inBox, pointInRings, stillHere, tipPosition } from "./mapHoverLogic.js";

// The "Plans" layer in Records (section 64): the features plans are linked to, drawn on the map. A hatch on linked
// parcels and developments, directly above their own layer (over the parcel fill, under the selection outlines, the
// badges and the edge lengths); a wide translucent band behind each road plan's linked segments, directly below the road layer
// (the road line draws on top). No footprints (decision 1).
//
// The Layers list has one entry, "Plans" inside "Records": a group (list mode hide-children) that holds one empty
// legend-only layer (the hatch and band swatches, two values of one renderer: section 68) and nothing else. Its own
// visibility is what the Layers list switches and remembers (section 53); the drawing layers are list-hidden, placed
// by the draw-order rules beside their source layers, and shown only while the entry is on, their source layer is
// visible and nothing hides them (the georeferencing workspace, a hide reason that section 53 never records).
//
// The drawing layers have no pop-up and take no part in clicks, boxes, the selection, What's in this parcel, Plans or
// Notes subjects or the attribute table (their titles are in the EXCLUDE_TITLES lists).

const FIELDS = [
  { name: "oid", type: "oid" }, { name: "plan_keys", type: "string", length: 4000 }, { name: "source_key", type: "string", length: 32 },
  { name: "fid", type: "string", length: 255 }, { name: "hover", type: "integer" },
  { name: "dx", type: "double" }, { name: "dy", type: "double" }, { name: "extra", type: "integer" }, { name: "badged", type: "small-integer" }, // the dots' offset, "+N", beside a badge (section 73)
];
const AREA_KEYS = ["parcels", "developments"];

// [r, g, b] from "#rrggbb"
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(String(hex).slice(i, i + 2), 16));
export const plansMapColor = (mode) => rgb(PLANS.MAP.COLOR[mode === "dark" ? "dark" : "light"]);

// The hatch: 45° lines (CIM hatch fill, so their spacing is set) and a thin outline, both in the plan color.
export function hatchSymbolJson(color, { alpha = PLANS.MAP.HATCH.ALPHA, separation = PLANS.MAP.HATCH.SEPARATION_PT, line = PLANS.MAP.HATCH.LINE_PT, outline = PLANS.MAP.HATCH.OUTLINE_PT } = {}) {
  const c = [...color, Math.round(alpha * 255)];
  return {
    type: "CIMSymbolReference",
    symbol: {
      type: "CIMPolygonSymbol",
      symbolLayers: [
        ...(outline > 0 ? [{ type: "CIMSolidStroke", enable: true, width: outline, color: c, capStyle: "Round", joinStyle: "Round" }] : []),
        { type: "CIMHatchFill", enable: true, rotation: 45, separation, lineSymbol: { type: "CIMLineSymbol", symbolLayers: [{ type: "CIMSolidStroke", enable: true, width: line, color: c }] } },
        // an all but invisible fill (alpha 1/255), so the whole area answers a hit test (a hatch only does on its lines)
        { type: "CIMSolidFill", enable: true, color: [...color, 1] },
      ],
    },
  };
}
export const bandSymbolJson = (color, { alpha = PLANS.MAP.BAND.ALPHA, width = PLANS.MAP.BAND.WIDTH_PT } = {}) => ({
  type: "simple-line", color: [...color, alpha], width, cap: "round", join: "round",
});
// The dot (zoomed out past DOT_SCALE, section 65): a plan-colored circle with a white outline, moved by the feature's dx,
// dy (screen points) so it sits beside the notes badge at the same inside point; `at` [x, y] bakes an offset in instead
// (an overlay graphic). A frame of `frame` points keeps the legend's swatch column as wide as the badges'.
export function dotSymbolJson(color, { size = PLANS.MAP.DOT.SIZE_PT, outline = PLANS.MAP.DOT.OUTLINE_PT, at = null, frame = null } = {}) {
  const ring = Array.from({ length: 33 }, (_, i) => { const a = (i / 32) * 2 * Math.PI; return [+(Math.cos(a) * 8).toFixed(4), +(Math.sin(a) * 8).toFixed(4)]; });
  const dot = {
    type: "CIMVectorMarker", enable: true, primitiveName: "dot", anchorPoint: { x: 0, y: 0 }, anchorPointUnits: "Relative", size,
    frame: { xmin: -8, ymin: -8, xmax: 8, ymax: 8 }, scaleSymbolsProportionally: true, respectFrame: true, offsetX: at?.[0] ?? 0, offsetY: at?.[1] ?? 0,
    markerGraphics: [{ type: "CIMMarkerGraphic", geometry: { rings: [ring] }, symbol: { type: "CIMPolygonSymbol", symbolLayers: [
      { type: "CIMSolidStroke", enable: true, width: (outline * 16) / size, color: [255, 255, 255, 255] },
      { type: "CIMSolidFill", enable: true, color: [...color, 255] },
    ] } }],
  };
  // the legend's transparent backing (as the badges' legend: one swatch column for the group)
  const backing = frame ? [{ type: "CIMVectorMarker", enable: true, anchorPoint: { x: 0, y: 0 }, anchorPointUnits: "Relative", size: frame[1],
    frame: { xmin: -frame[0] / 2, ymin: -frame[1] / 2, xmax: frame[0] / 2, ymax: frame[1] / 2 }, respectFrame: true,
    markerGraphics: [{ type: "CIMMarkerGraphic", geometry: { rings: [[[-frame[0] / 2, -frame[1] / 2], [-frame[0] / 2, frame[1] / 2], [frame[0] / 2, frame[1] / 2], [frame[0] / 2, -frame[1] / 2], [-frame[0] / 2, -frame[1] / 2]]] },
      symbol: { type: "CIMPolygonSymbol", symbolLayers: [{ type: "CIMSolidFill", enable: true, color: [0, 0, 0, 0] }] } }] }] : [];
  return {
    type: "CIMSymbolReference",
    symbol: { type: "CIMPointSymbol", symbolLayers: [dot, ...backing] },
    ...(at || frame ? {} : { primitiveOverrides: [
      { type: "CIMPrimitiveOverride", primitiveName: "dot", propertyName: "OffsetX", valueExpressionInfo: { type: "CIMExpressionInfo", expression: "$feature.dx", returnType: "Numeric" } },
      { type: "CIMPrimitiveOverride", primitiveName: "dot", propertyName: "OffsetY", valueExpressionInfo: { type: "CIMExpressionInfo", expression: "$feature.dy", returnType: "Numeric" } },
    ] }),
  };
}

// A legend swatch drawn inside the badges' legend frame (notesMapSymbols.legendFrame), so the Plans entries' swatch
// column lines up with "Notes and contacts" at both scales: the hatch as a small hatched square, the band as a short
// thick line (the legend-only layers are point layers for this).
export function legendSwatchJson(kind, color) {
  const { w, h } = legendFrame();
  const graphic = kind === "area"
    ? { type: "CIMMarkerGraphic", geometry: { rings: [[[-10, -6.5], [-10, 6.5], [10, 6.5], [10, -6.5], [-10, -6.5]]] }, symbol: hatchSymbolJson(color).symbol }
    : { type: "CIMMarkerGraphic", geometry: { paths: [[[-13, 0], [13, 0]]] }, symbol: { type: "CIMLineSymbol", symbolLayers: [{ type: "CIMSolidStroke", enable: true, width: PLANS.MAP.BAND.WIDTH_PT, capStyle: "Round", joinStyle: "Round", color: [...color, Math.round(PLANS.MAP.BAND.ALPHA * 255)] }] } };
  const backing = { type: "CIMMarkerGraphic", geometry: { rings: [[[-w / 2, -h / 2], [-w / 2, h / 2], [w / 2, h / 2], [w / 2, -h / 2], [-w / 2, -h / 2]]] },
    symbol: { type: "CIMPolygonSymbol", symbolLayers: [{ type: "CIMSolidFill", enable: true, color: [0, 0, 0, 0] }] } };
  return { type: "CIMSymbolReference", symbol: { type: "CIMPointSymbol", symbolLayers: [{ type: "CIMVectorMarker", enable: true, anchorPoint: { x: 0, y: 0 }, anchorPointUnits: "Relative",
    size: h, frame: { xmin: -w / 2, ymin: -h / 2, xmax: w / 2, ymax: h / 2 }, respectFrame: true, scaleSymbolsProportionally: true, markerGraphics: [graphic, backing] }] } };
}

// The layers, added before the Layers list fixes the remembered layers (as the badges are). records: the "Records" group
// (addNotesMapLayers' group), or null to make one.
export async function addPlansMapLayers(mapEl, records = null) {
  const M = PLANS.MAP;
  if (!M.ENABLED || !PLANS.LINKS.ENABLED) return null;
  const [FeatureLayer, GroupLayer, GraphicsLayer] = await $arcgis.import(["@arcgis/core/layers/FeatureLayer.js", "@arcgis/core/layers/GroupLayer.js", "@arcgis/core/layers/GraphicsLayer.js"]);
  const map = mapEl.map;
  const spatialReference = mapEl.view?.spatialReference ?? mapEl.spatialReference;
  const color = plansMapColor("light");
  // (symbols autocast from plain objects, as the badges' are). area and road: the legend's and the drawing layers';
  // hoverArea and hoverRoad: the stronger look of a lit plan (the whole plan under the pointer, or its row in the Plans
  // block), drawn in an overlay right above each drawing layer, so lighting never changes the drawing layers themselves
  // (a layer view that is updating answers no hit test, which made a lit plan flicker)
  const H = M.HOVER;
  const renderers = (c) => ({
    area: { type: "simple", symbol: { type: "cim", data: hatchSymbolJson(c) } },
    road: { type: "simple", symbol: bandSymbolJson(c) },
    // the legend (point layers): the swatches in the badges' legend frame
    // the legend (one empty point layer, section 68): the area swatch (the hatch, or past DOT_SCALE the dot) and the road
    // swatch, as two values of one renderer (it was two layers, each a layer view of its own that updated with every view change)
    legend: (dot) => ({ type: "unique-value", field: "source_key", legendOptions: { title: "" }, uniqueValueInfos: [
      { value: "area", label: M.TEXT.LEGEND_AREA, symbol: { type: "cim", data: dot ? dotSymbolJson(c, { frame: [legendFrame().w, legendFrame().h] }) : legendSwatchJson("area", c) } },
      { value: "roads", label: M.TEXT.LEGEND_ROAD, symbol: { type: "cim", data: legendSwatchJson("road", c) } },
    ] }),
    // the band is one graphic per segment (section 65): drawn opaque, its alpha on the layer (the overlay's on the
    // overlay), so the round caps where segments meet don't overlap into darker spots
    // its width follows the view's scale (BAND.WIDTH_BY_SCALE), so zoomed out it doesn't cover the land beside the road
    roadDraw: { type: "simple", symbol: bandSymbolJson(c, { alpha: 1 }), visualVariables: [bandSizeVariable()] },
    hoverArea: { type: "cim", data: hatchSymbolJson(c, { alpha: H.ALPHA, outline: H.OUTLINE_PT }) },
    dotDraw: { type: "simple", symbol: { type: "cim", data: dotSymbolJson(c) } },
    hoverDot: (at) => ({ type: "cim", data: dotSymbolJson(c, { size: M.DOT.HOVER_SIZE_PT, at }) }),
    // the lit band: BAND_EXTRA_PT wider than the band at the scale it is drawn at (a graphic's own symbol has no
    // visual variable, so it is drawn again when the scale changes)
    hoverRoad: (scale) => bandSymbolJson(c, { alpha: 1, width: widthAtScale(scale) + H.BAND_EXTRA_PT }),
  });
  const r = renderers(color);
  const make = (id, title, geometryType, renderer, legendEnabled) => new FeatureLayer({
    id, title, source: [], fields: FIELDS, objectIdField: "oid", geometryType, spatialReference,
    popupEnabled: false, popupTemplate: null, outFields: ["*"], listMode: "hide", renderer, legendEnabled,
  });
  // the listed entry: one empty legend-only layer (no title of its own, so its swatches sit right under "Plans"); zoomed
  // out (section 65) its area swatch is the dot, on the badges' legend frame, so the swatches line up
  const legend = make(`${M.LAYER_ID}-legend`, "", "point", r.legend(false), true);
  // the dots: in the entry's own group (at the Records position, under "Notes and contacts", so beside the badges),
  // list-hidden, shown only zoomed out past DOT_SCALE (the hatch only at it and closer)
  const dots = make(`${M.LAYER_ID}-dots`, M.HATCH_TITLE, "point", r.dotDraw, false);
  dots.maxScale = M.DOT_SCALE;
  // listed with its children (section 65): the plans shown on the map; its own layers are list-hidden (the legend layer
  // keeps its legend entries, which listMode doesn't affect)
  const proxy = new GroupLayer({ id: M.LAYER_ID, title: M.LAYER_TITLE, listMode: "show", visible: M.DEFAULT_VISIBLE, layers: [legend, dots] });
  let group = records;
  if (!group) {
    group = new GroupLayer({ id: NOTES.MAP.GROUP_ID, title: NOTES.MAP.GROUP_TITLE, visible: true, layers: [] });
    map.add(group);
  }
  group.layers.add(proxy, 0); // under "Notes and contacts" in the list
  // the drawing layers, list-hidden; placed beside their sources by setupPlansMap
  const hatch = new Map(AREA_KEYS.map((key) => [key, make(`${M.HATCH_ID}-${key}`, M.HATCH_TITLE, "polygon", r.area, false)]));
  const band = make(M.BAND_ID, M.BAND_TITLE, "polyline", r.roadDraw, false);
  band.opacity = M.BAND.ALPHA;
  // a lit plan's overlay above each drawing layer (same title, list-hidden)
  const overlays = new Map([...hatch.values(), band, dots].map((l) => [l, new GraphicsLayer({ id: `${l.id}-lit`, title: l.title, listMode: "hide", visible: false })]));
  overlays.get(band).opacity = H.ALPHA;
  for (const l of hatch.values()) { l.minScale = M.DOT_SCALE; overlays.get(l).minScale = M.DOT_SCALE; }
  overlays.get(dots).maxScale = M.DOT_SCALE;
  for (const l of [...hatch.values(), band]) { l.visible = false; map.add(l); map.add(overlays.get(l)); }
  dots.visible = false;
  proxy.layers.add(overlays.get(dots));
  return { proxy, group, hatch, band, dots, overlays, legend, renderers };
}

// The drawing: placement, visibility, the build and the refreshes. Returns viewer.plansMap: { refresh(), state, layers }.
// opts: { mapEl, layers (addPlansMapLayers), plans (plansLayer.js), links (planLinkSources.js), linkData
// (planLinkData.js), theme, workspace (its onOpenChange hides the drawing while it is open) }.
export async function setupPlansMap({ mapEl, layers, plans, links, linkData, theme = null, workspace = null, panel = null }) {
  const M = PLANS.MAP;
  if (!layers) return null;
  const [reactiveUtils, Graphic, SpatialReference, projectOperator, areaOperator, Point] = await $arcgis.import(["@arcgis/core/core/reactiveUtils.js", "@arcgis/core/Graphic.js",
    "@arcgis/core/geometry/SpatialReference.js", "@arcgis/core/geometry/operators/projectOperator.js", "@arcgis/core/geometry/operators/areaOperator.js",
    "@arcgis/core/geometry/Point.js"]);
  const map = mapEl.map, view = mapEl.view;
  const outSR = () => new SpatialReference({ wkid: view.spatialReference.wkid });
  const st = { status: "idle", plans: 0, linked: 0, unlinked: null, features: 0, bands: 0, missing: 0, lastBuild: null, ms: null, error: null, hidden: [] };
  const hiders = new Set();
  let lit = [], litKeys = ""; // the plans drawn stronger now (hover or a Plans block row)

  // ---- draw order: a hatch directly above its source layer, the band directly below the road layer, each in its
  // source's own parent (a group or the map). Done again when layers change.
  const sourceOf = (key) => links.layerFor(key);
  let placing = false;
  function put(layer, src, above) {
    const parent = src?.parent;
    if (!parent?.layers) return;
    const list = parent.layers;
    if (layer.parent === parent && list.indexOf(layer) === list.indexOf(src) + (above ? 1 : -1)) return;
    layer.parent?.layers?.remove(layer);
    const at = list.indexOf(src);
    list.add(layer, above ? at + 1 : at);
  }
  function place() {
    if (placing) return;
    placing = true;
    try {
      // a hatch, then its lit overlay, above the source (or, HATCH_ABOVE, above another source's hatch and overlay: the
      // development hatch with the parcel hatch, out of "Boundaries"); the band's lit overlay, then the band, below the road
      for (const [key, layer] of layers.hatch) {
        const other = layers.hatch.get(M.HATCH_ABOVE?.[key]);
        const otherLit = other?.parent && sourceOf(M.HATCH_ABOVE[key]) ? layers.overlays.get(other) : null;
        put(layer, otherLit?.parent ? otherLit : sourceOf(key), true);
        if (layer.parent) put(layers.overlays.get(layer), layer, true);
      }
      const bandLit = layers.overlays.get(layers.band);
      put(bandLit, sourceOf("roads"), false);
      if (bandLit.parent) put(layers.band, bandLit, false);
    } finally { placing = false; }
    sync();
  }

  // ---- visibility: the entry on (with its parents), the source layer drawing (visible through every parent and in the
  // scale range of it and every parent, at the current scale: so a source out of its range hides the hatch only until
  // the view is back in range), nothing hiding it
  const entryOn = () => visibleInMap(layers.proxy);
  const sourceDrawing = (src) => !!src && visibleInMap(src) && inScale(src, view.scale);
  function sync() {
    const on = entryOn() && !hiders.size;
    for (const [key, layer] of layers.hatch) layer.visible = on && sourceDrawing(sourceOf(key));
    layers.band.visible = on && sourceDrawing(sourceOf("roads"));
    // the dots of the plans whose source is drawing (a dot is a parcel's or a development's plan)
    const areaOn = AREA_KEYS.filter((k) => sourceDrawing(sourceOf(k)));
    layers.dots.visible = on && areaOn.length > 0;
    const dotsWhere = areaOn.length ? `source_key IN (${areaOn.map(quote).join(", ")})` : "1=0";
    if (layers.dots.definitionExpression !== dotsWhere) layers.dots.definitionExpression = dotsWhere;
    for (const [layer, overlay] of layers.overlays) overlay.visible = layer.visible;
    st.hidden = [...hiders];
    if (on && st.status === "idle") refresh();
  }
  const watched = () => [layers.proxy, ...AREA_KEYS.map(sourceOf), sourceOf("roads")].filter(Boolean);
  // the parents' switches and scale ranges, and whether each source is in range now (a string, so zooming within a range
  // doesn't sync on every frame)
  reactiveUtils.watch(() => watched().map((l) => [...layerVisibility(l), inScale(l, view.scale)].join(",")).join("|"), () => perf.time("watch:plans:visibility", sync));
  map.allLayers.on("change", () => perf.time("layers-change:plans", place));

  // ---- the build: linked features (current geometry from their layers, with their filters)
  async function features(key, ids) {
    const layer = sourceOf(key), src = links.source(key);
    const field = (layer?.fields ?? []).find((f) => f.name.toLowerCase() === String(src?.idField).toLowerCase())?.name;
    if (!layer || !field || !ids.length) return [];
    const own = layer.definitionExpression || null;
    const out = [];
    for (let i = 0; i < ids.length; i += M.QUERY_CHUNK) {
      const part = ids.slice(i, i + M.QUERY_CHUNK).map((id) => (src.gid ? `{${id}}` : id));
      const { features: fs } = await layer.queryFeatures({ where: andWhere(`${field} IN (${part.map(quote).join(", ")})`, own), outFields: [layer.objectIdField, field], returnGeometry: true,
        outSpatialReference: outSR(), maxAllowableOffset: offsetFor(readPrecision, { resolution: view.resolution, scale: view.scale }) });
      out.push(...fs.map((f) => ({ id: src.gid ? gidKey(f.attributes[field]) : String(f.attributes[field]), oid: f.attributes[layer.objectIdField], geometry: f.geometry })));
    }
    return out;
  }
  const drawn = new Map(); // drawing layer -> the graphics it was given (the overlays copy from these)
  async function replace(layer, graphics) {
    const { features: old } = await layer.queryFeatures({ where: "1=1", returnGeometry: false, outFields: [layer.objectIdField] });
    await layer.applyEdits({ deleteFeatures: old, addFeatures: graphics });
    drawn.set(layer, graphics);
  }
  let seq = 0, data = null;
  // ---- the dots' places (section 73): beside a visible notes badge or on the feature, the offset shrunk zoomed out and
  // kept inside the feature on screen. Recomputed (dx, dy in screen points) when the build, the badges or the scale
  // change, from the anchors on hand; the symbol reads dx and dy as before.
  let dotAnchors = null, badges = null, dotScale = null, dotLayoutSeq = 0;
  const badgeKeyOf = (a) => { const src = sourceOf(a.sourceKey); return src ? `${src.uid}\n${a.item.id}` : null; };
  async function layoutDots(buildSeq = null) {
    if (!dotAnchors) return;
    const mineLayout = ++dotLayoutSeq;
    const { anchors, anchorOf } = dotAnchors;
    const seen = badges?.badgedFeatures?.() ?? new Set();
    const badged = new Set([...anchorOf].filter(([, a]) => seen.has(badgeKeyOf(a))).map(([id]) => id));
    const scale = view.scale, ppu = pointsPerUnit(view.resolution);
    dotScale = scale;
    const dotGraphics = [];
    for (const slot of dotSlots(anchors, { badged })) {
      const a = anchorOf.get(slot.anchorId);
      const pt = a.point;
      if (!pt) continue;
      const ext = a.item.geometry?.extent;
      // room from the anchor to the feature's extent on screen, in points at this scale
      const room = ext ? { left: (pt[0] - ext.xmin) * ppu, right: (ext.xmax - pt[0]) * ppu, up: (ext.ymax - pt[1]) * ppu, down: (pt[1] - ext.ymin) * ppu } : null;
      const [dx, dy] = dotOffset(slot, { scale, room });
      dotGraphics.push(new Graphic({ geometry: new Point({ x: pt[0], y: pt[1], spatialReference: outSR() }),
        attributes: { plan_keys: slot.keys.join("\n"), source_key: a.sourceKey, fid: a.item.id, hover: 0, dx, dy, extra: slot.extra, badged: slot.badged ? 1 : 0 } }));
    }
    if (buildSeq !== null && buildSeq !== seq) return;
    await replace(layers.dots, dotGraphics);
    if (mineLayout !== dotLayoutSeq) return;
    st.dots = dotGraphics.length;
    st.dotsBadged = dotGraphics.filter((g) => g.attributes.badged).length;
  }
  // the scale changed (once the view settles): lay the dots out again, only while they show (past DOT_SCALE)
  reactiveUtils.when(() => view.stationary, () => {
    if (!dotAnchors || view.scale === dotScale) return;
    if (view.scale < M.DOT_SCALE && (dotScale ?? 0) < M.DOT_SCALE) { dotScale = view.scale; return; }
    layoutDots();
  });
  // ---- a plan shown on the map (section 65): its own hatch and band hidden at SHOWN_HIDE_SCALE and closer
  const builtItems = new Map(); // sourceKey -> the linked features read (planLinks.linkedFeatures' items)
  let shownKeys = new Set();
  // a source's graphics: each feature with the keys of the plans whose highlight shows now; a feature with none is left out
  async function drawSource(key) {
    const scale = view.scale;
    const graphics = [];
    for (const x of builtItems.get(key) ?? []) {
      const keys = x.keys.filter((k) => highlightVisible({ planKey: k, shownKeys, scale }));
      if (keys.length) graphics.push(new Graphic({ geometry: x.geometry, attributes: { plan_keys: keys.join("\n"), source_key: key, fid: x.id, hover: 0 } }));
    }
    await replace(key === "roads" ? layers.band : layers.hatch.get(key), graphics);
  }
  async function redrawShown() {
    if (st.status !== "ready") return;
    for (const key of builtItems.keys()) await drawSource(key);
    const keep = lit; litKeys = ""; if (keep.length) light(keep);
  }
  // the plans shown (and visible) on the map, by key (plansBlock: the On the map list)
  function setShown(keys) {
    const next = new Set(keys ?? []);
    if ([...next].join("\n") === [...shownKeys].join("\n")) return;
    shownKeys = next;
    redrawShown();
  }
  // full precision at FULL_PRECISION_SCALE and closer, generalized farther out (read again once when the scale crosses it)
  let readPrecision = precisionAt(view.scale);
  async function refresh({ hatchOnly = false, keepData = false } = {}) {
    const mine = ++seq;
    const t0 = performance.now();
    st.status = "building";
    readPrecision = precisionAt(view.scale);
    try {
      if ((!hatchOnly && !keepData) || !data) data = await linkData.get();
      if (mine !== seq) return st;
      let missing = 0, drawn = 0;
      // the hatch and the band: each linked feature once and whole (never clipped: section 65), one graphic each, with the
      // keys of every plan linked to it; round caps and joins make a road plan's neighbouring segments read as one band
      const plansList = [...data.plans.values()];
      const areaItems = new Map(); // sourceKey -> the linked features drawn (the dots' anchors)
      for (const key of hatchOnly ? AREA_KEYS : [...AREA_KEYS, "roads"]) {
        const ids = [...new Set(plansList.filter((p) => p.sourceKey === key).flatMap((p) => p.ids))];
        const found = await features(key, ids);
        if (mine !== seq) return st;
        const { items, missing: gone } = linkedFeatures(plansList, key, found);
        missing += gone.length;
        drawn += items.length;
        const oidById = new Map(found.map((f) => [f.id, f.oid]));
        if (key !== "roads") areaItems.set(key, items.map((x) => ({ ...x, oid: oidById.get(x.id) })));
        builtItems.set(key, items);
        await drawSource(key);
        if (key === "roads") st.bands = items.length;
      }
      // zoomed out: one dot per parcel or development plan, on its largest linked feature, beside the notes badge
      const anchors = new Map(); // anchorId -> [planKey]
      const anchorOf = new Map(); // anchorId -> { item, sourceKey }
      for (const p of plansList.filter((x) => AREA_KEYS.includes(x.sourceKey)).sort((a, b) => a.key.localeCompare(b.key))) {
        const mine = (areaItems.get(p.sourceKey) ?? []).filter((x) => p.ids.includes(x.id))
          .map((x) => ({ id: `${p.sourceKey}\n${x.id}`, oid: x.oid, area: Math.abs(areaOperator.execute(x.geometry) || 0), item: x, sourceKey: p.sourceKey,
            // the badge's own inside point (any part of a multipart polygon); null for an empty geometry: not an anchor
            point: anchorPoint("polygon", x.geometry?.toJSON?.() ?? x.geometry) }));
        const a = planDotAnchor(mine);
        if (!a) continue;
        if (!anchors.has(a.id)) anchors.set(a.id, []);
        anchors.get(a.id).push(p.key);
        anchorOf.set(a.id, a);
      }
      // kept for laying the dots out again (section 73: when the badges or the scale change) without a query
      dotAnchors = { anchors, anchorOf };
      await layoutDots(mine);
      if (missing) console.info(M.TEXT.MISSING(missing));
      // the new features start unlit: light again what was lit
      const keep = lit;
      litKeys = "";
      if (keep.length) light(keep);
      Object.assign(st, { status: "ready", precision: readPrecision, plans: data.plans.size, linked: data.plans.size, unlinked: data.unlinked ?? null, features: drawn, missing,
        lastBuild: Date.now(), ms: Math.round(performance.now() - t0), error: null });
    } catch (err) {
      if (mine !== seq) return st;
      st.status = "ready";
      st.error = err?.message ?? String(err);
      console.warn(M.TEXT.FAILED, st.error); // a failed build keeps the last drawing, no notice
    }
    return st;
  }

  // ---- when to rebuild: a plan saved, edited, linked or deleted (plans.version); a parcel or development filter (the
  // hatch only). Never on pan or zoom. Only while the entry is on; switched on later, it builds then.
  plans.onChange?.(() => { if (entryOn() && st.status !== "idle") refresh(); else if (st.status !== "idle") st.status = "idle"; });
  reactiveUtils.watch(() => AREA_KEYS.map((k) => sourceOf(k)?.definitionExpression ?? null).join("\n"), () => { if (entryOn() && st.status !== "idle") refresh({ hatchOnly: true }); });
  reactiveUtils.watch(() => view.scale <= M.SHOWN_HIDE_SCALE, () => { perf.count("watch:plans:shown-scale"); if (shownKeys.size) redrawShown(); });
  // the scale settled across FULL_PRECISION_SCALE: the features again at the other precision (the same plans); and the lit
  // band drawn again at the new width
  reactiveUtils.watch(() => (view.stationary ? Math.round(view.scale) : null), (scale) => {
    perf.count("watch:plans:stationary-scale");
    if (scale === null) return;
    if (entryOn() && st.status === "ready" && precisionAt(scale) !== readPrecision) refresh({ keepData: true });
    if (lit.length) { const keep = lit; litKeys = ""; light(keep); }
  });

  // ---- the look per light or dark mode
  let mode = theme?.state?.resolved === "dark" ? "dark" : "light";
  function applyLook() {
    const r = layers.renderers(plansMapColor(mode));
    for (const l of layers.hatch.values()) l.renderer = r.area;
    layers.legend.renderer = r.legend(view.scale > M.DOT_SCALE); // the legend shows what the map draws
    layers.dots.renderer = r.dotDraw;
    layers.band.renderer = r.roadDraw;
    const keep = lit;
    litKeys = "";
    if (keep.length) light(keep);
  }
  applyLook();
  // the legend swaps the hatch and the dot when the scale crosses DOT_SCALE (as the notes badges' legend does)
  reactiveUtils.watch(() => view.scale > M.DOT_SCALE, () => perf.time("scale-swap:plans", applyLook));
  theme?.onChange?.(() => { const next = theme.state?.resolved === "dark" ? "dark" : "light"; if (next !== mode) { mode = next; applyLook(); } });

  // ---- hidden while the georeferencing workspace (and its mosaic) is open: a hide reason, not a visibility change
  const setHidden = (on, reason) => { if (on) hiders.add(reason); else hiders.delete(reason); sync(); };
  workspace?.onOpenChange?.((open) => setHidden(open, "georef"));

  // ---- hover (sections 64, 68): over a hatched feature or a band (the map's one hover, mapHover.js: one hit test at a
  // time for the plans and the badges together, the latest position asked next), the whole plan lights (all its hatched features or its whole band drawn
  // stronger) and a tooltip names it: "Lot 12 Land Development · Jul 15, 2026 · 3 parcels", one line per plan on that
  // feature. No click of its own (a click selects the feature underneath as usual) and no cursor change. Not while a
  // badge is under the pointer (the badges' tooltip wins: `covered`) or the panel is suspended (Measure, the workspaces,
  // Print). A shown tooltip follows the pointer on every frame, with no hit test.
  const host = document.getElementById("map-host") ?? mapEl.parentElement;
  const tip = document.createElement("div");
  tip.className = "notes-badge-tip plans-map-tip";
  tip.hidden = true;
  tip.setAttribute("role", "tooltip");
  host.append(tip);
  const dateFormat = new Intl.DateTimeFormat(undefined, { ...M.DATE_FORMAT, timeZone: "UTC" });
  const drawing = () => [...layers.hatch.values(), layers.band, layers.dots];
  const ownLayer = (l) => drawing().includes(l) || [...layers.overlays.values()].includes(l);
  // draw these plans stronger (null or []: none); also the Plans block's row hover
  function light(keys) {
    const want = [...new Set((keys ?? []).filter(Boolean))].sort();
    const id = want.join("\n");
    lit = want;
    if (id === litKeys) return;
    litKeys = id;
    const r = layers.renderers(plansMapColor(mode));
    for (const layer of drawing()) {
      const overlay = layers.overlays.get(layer);
      const on = want.length ? (drawn.get(layer) ?? []).filter((g) => String(g.attributes?.plan_keys ?? "").split("\n").some((k) => want.includes(k))) : [];
      overlay.removeAll();
      const symbol = (g) => (layer === layers.band ? r.hoverRoad(view.scale) : layer === layers.dots ? r.hoverDot([g.attributes.dx ?? 0, g.attributes.dy ?? 0]) : r.hoverArea);
      overlay.addMany(on.map((g) => new Graphic({ geometry: g.geometry, attributes: { ...g.attributes }, symbol: symbol(g) })));
    }
  }
  function tipLines(keys) {
    return keys.map((k) => data?.plans.get(k)).filter(Boolean).map((p) => {
      const a = p.attributes, F = PLANS.FIELDS;
      return tipLine({ name: a[F.NAME], dateText: Number.isFinite(a[F.DATE]) ? dateFormat.format(a[F.DATE]) : "", sourceKey: p.sourceKey, pieceCount: p.pieceCount, idCount: p.ids.length }, links.source(p.sourceKey));
    });
  }
  function placeTip(at) {
    const p = tipPosition(at, mapEl.getBoundingClientRect(), host.getBoundingClientRect(), { width: tip.offsetWidth, height: tip.offsetHeight });
    tip.style.left = `${p.left}px`;
    tip.style.top = `${p.top}px`;
  }
  let lastAt = null, misses = 0, hoverId = "", hoverKeys = [], hoverLocal = false, tipTimer = 0;
  const live = () => drawing().some((l) => l.visible) && !panel?.suspended;
  function endHover() { hoverId = ""; hoverKeys = []; hoverLocal = false; misses = 0; tip.hidden = true; clearTimeout(tipTimer); if (!rowKeys) light(null); }
  // The plans' keys under a screen point, among `keys`, from the drawn shapes themselves (no hit test, section 68): a
  // hatch's polygon, a band's line within half its width at this scale, a dot's box on screen. Only layers drawn now.
  function keysHere(at, keys) {
    const found = new Set(), want = new Set(keys);
    const pt = view.toMap(at);
    if (!pt) return found;
    const xy = [pt.x, pt.y], scale = view.scale, bandReach = ((widthAtScale(scale) * MAP_HOVER.PX_PER_PT) / 2 + MAP_HOVER.BOX_MARGIN_PX) * view.resolution;
    for (const layer of drawing()) {
      if (!layer.visible || !inScale(layer, scale)) continue;
      for (const g of drawn.get(layer) ?? []) {
        const ks = String(g.attributes?.plan_keys ?? "").split("\n").filter((k) => want.has(k));
        if (!ks.length || !g.geometry) continue;
        const on = layer === layers.band ? distanceToPaths(xy, g.geometry.paths) <= bandReach
          : layer === layers.dots ? inBox(at, badgeBox(view.toScreen(g.geometry), [g.attributes.dx ?? 0, g.attributes.dy ?? 0], { w: M.DOT.HOVER_SIZE_PT, h: M.DOT.HOVER_SIZE_PT }))
          : pointInRings(xy, g.geometry.rings);
        if (on) for (const k of ks) found.add(k);
      }
    }
    return found;
  }
  // every plan under the pointer, the top one first (section 66: the development hatch sits with the parcel hatch, so a
  // lot inside a development can show a parcel plan and a development plan at once)
  async function keysOf(own) {
    const hits = own.filter((r) => ownLayer(r.layer) && r.graphic?.attributes);
    const all = [];
    for (const hit of hits) {
      let found = hit.graphic.attributes.plan_keys;
      // a hit's attributes can be partial: read the feature's keys by its object id
      if (found === undefined && hit.layer.queryFeatures) {
        const oid = hit.graphic.attributes[hit.layer.objectIdField];
        found = (await hit.layer.queryFeatures({ objectIds: [oid], outFields: ["plan_keys"], returnGeometry: false })).features[0]?.attributes?.plan_keys;
      }
      for (const k of found ? String(found).split("\n") : []) if (k && !all.includes(k)) all.push(k);
    }
    return all.length ? { keys: all, extra: Number(hits[0].graphic.attributes.extra) || 0 } : null;
  }
  async function onHit(own, { at, now, covered }) {
    let found = null;
    try { found = !covered && live() && own?.length ? await keysOf(own) : null; } catch { found = null; }
    if (lastAt === null) return; // the pointer left meanwhile
    // the drawn shapes agree with the hit test where it asked (else only hit tests decide this hover); then a late answer
    // for plans the pointer has already left counts as a miss
    let local = false;
    if (found) {
      local = stillHere(found.keys, keysHere(at, found.keys)) === "keep";
      if (local && stillHere(found.keys, keysHere(lastAt ?? now, found.keys)) === "left") found = null;
    }
    if (!found) { if (hoverId && !hoverLocal && ++misses < M.HOVER_EXIT_MISSES) return; endHover(); return; }
    misses = 0;
    const { keys, extra } = found;
    const id = keys.join("\n");
    if (id === hoverId) return;
    hoverId = id;
    hoverKeys = keys;
    hoverLocal = local;
    tip.hidden = true;
    light(keys);
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => {
      if (hoverId !== id || !lastAt) return;
      // a dot standing for more plans than it shows (the stack cap): its first plan, then "+N more plans"
      const lines = extra > 0 ? [...tipLines(keys).slice(0, 1), M.TEXT.MORE_PLANS(extra)] : tipLines(keys);
      tip.replaceChildren(...lines.map((line) => { const d = document.createElement("div"); d.textContent = line; return d; }));
      tip.hidden = !tip.childElementCount;
      placeTip(lastAt);
    }, M.HOVER_MS);
  }
  mapHover(view).add({
    priority: MAP_HOVER.PRIORITY.PLANS,
    include: () => (live() ? [...drawing(), ...layers.overlays.values()] : []),
    owns: ownLayer,
    move: (at) => {
      perf.count("pointer-move:plans");
      lastAt = at;
      // off every hovered plan's drawn shapes: end now (dim and hide), not after the hit tests' misses
      if (hoverId && hoverLocal && stillHere(hoverKeys, keysHere(at, hoverKeys)) === "left") endHover();
      else if (!tip.hidden) placeTip(at);
    },
    hit: onHit,
    leave: () => { lastAt = null; endHover(); },
  });
  panel?.onSuspendedChange?.((on) => { if (on) endHover(); });
  // a row in the Plans block lights its plan while the pointer is on the row (null when it leaves)
  let rowKeys = null;
  const lightRow = (key) => { rowKeys = key ? [key] : null; light(rowKeys ?? (hoverId ? hoverId.split("\n") : null)); };

  // the debug view (section 65): viewer.plansMap.explain("2012 West Whitehall"); explain() clears its graphics
  const explain = createPlansExplain({ mapEl, plans, links, linkData,
    drawnFor: (key) => (key === "roads" ? drawn.get(layers.band) : drawn.get(layers.hatch.get(key))) ?? [],
    // where the drawing layer sits and why it shows or not (section 66), and the dots drawn for one plan
    describe: (key, planKey) => {
      const layer = key === "roads" ? layers.band : layers.hatch.get(key), src = sourceOf(key);
      const list = layer?.parent?.layers, at = list ? list.indexOf(layer) : -1;
      const titleOf = (l) => (!l ? null : l === map ? "(the map)" : l.title || l.id);
      return {
        layer: layer?.id ?? null, visible: !!layer?.visible, parent: titleOf(layer?.parent), layerBelow: titleOf(list?.getItemAt?.(at - 1)), layerAbove: titleOf(list?.getItemAt?.(at + 1)),
        minScale: layer?.minScale ?? 0, viewScale: Math.round(view.scale), source: src?.title ?? null, sourceParent: titleOf(src?.parent),
        sourceVisible: !!src && visibleInMap(src), sourceInScale: !!src && inScale(src, view.scale), entryOn: entryOn(), hiddenBy: [...hiders],
        dots: AREA_KEYS.includes(key) ? (drawn.get(layers.dots) ?? []).filter((g) => String(g.attributes?.plan_keys ?? "").split("\n").includes(planKey)).map((g) => ({ fid: g.attributes.fid, dx: g.attributes.dx, dy: g.attributes.dy })) : null,
        dotsVisible: !!layers.dots.visible, dotScale: M.DOT_SCALE,
      };
    } });

  place();
  return {
    refresh: () => refresh(),
    explain,
    setShown,
    get shown() { return [...shownKeys]; },
    light: lightRow,
    get lit() { return [...lit]; },
    get hover() { return hoverId; },
    // the hovered plans (section 68): their keys and whether their drawn shapes end the hover on leaving
    get hoverState() { return { keys: [...hoverKeys], local: hoverLocal }; },
    setHidden,
    // the notes badges (section 73): a dot sits beside a feature's visible badge, or on the feature
    setBadges(notesMap) { badges = notesMap; notesMap?.onBadgesChange?.(() => layoutDots()); layoutDots(); },
    get dots() { return (drawn.get(layers.dots) ?? []).map((g) => ({ fid: g.attributes.fid, dx: g.attributes.dx, dy: g.attributes.dy, badged: !!g.attributes.badged, x: g.geometry.x, y: g.geometry.y })); },
    get state() { return { ...st }; },
    layers,
    get data() { return data; },
  };
}

// Notes and contacts on the map (section 62): the badges' symbols and renderers as plain JSON (CIM for the badge and its
// ring, simple markers for the zoomed-out dots). Pure: no DOM and no SDK imports, so the shapes are tested.
//
// A badge is a CIM point symbol: a pill (rounded rectangle, the kind's fill, a white outline), the kind's icon(s) in
// white (drawn here as plain shapes: a speech bubble for notes, a handset for contacts) and the total in white bold
// text, whose string comes from the feature's count_text field through a CIM primitive override (TextString, an
// Arcade value expression). Every part is shifted by the feature's dx, dy (a point feature's badge sits beside its
// symbol) through OffsetX / OffsetY overrides. The ring is a separate symbol on the rings layer: a rounded outline just
// outside the pill, never faded. Sizes in points (NOTES.MAP.BADGE, RING, DOT).
import { NOTES } from "./config.js";

const M = NOTES.MAP;
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(String(hex).slice(i, i + 2), 16));
export const rgba = (hex, a = 255) => [...hexRgb(hex), a];

// The pill's width for a kind (points): padding, one icon (two for both), a gap, the count's slot (two digits; "99+"
// overflows into the padding), padding.
export function pillWidth(kind, b = M.BADGE) {
  const icons = kind === "both" ? 2 : 1;
  return b.PAD_PT + icons * b.ICON_PT + (icons - 1) + 2 + b.FONT_PT * 1.25 + b.PAD_PT;
}

// A rounded rectangle centred on 0, 0 as one CIM ring: w × h with corner radius r, `n` points per corner.
export function roundedRect(w, h, r = h / 2, n = 6) {
  const rr = Math.min(r, w / 2, h / 2);
  const corners = [[w / 2 - rr, h / 2 - rr, 0], [-w / 2 + rr, h / 2 - rr, 90], [-w / 2 + rr, -h / 2 + rr, 180], [w / 2 - rr, -h / 2 + rr, 270]];
  const ring = [];
  for (const [cx, cy, start] of corners) {
    for (let k = 0; k <= n; k++) {
      const a = ((start + (90 * k) / n) * Math.PI) / 180;
      ring.push([+(cx + rr * Math.cos(a)).toFixed(3), +(cy + rr * Math.sin(a)).toFixed(3)]);
    }
  }
  ring.push(ring[0]);
  return ring.reverse(); // clockwise (CIM outer rings, as the SDK's)
}

// The icons, in a 16 × 16 box centred on 0, 0 (y up). By default plain shapes drawn here; once the app has read Calcite's
// own icon outlines (notesMap.js reads the path data from a hidden calcite-icon, so nothing of Esri's is copied into this
// repository), setIcons() swaps them in as vector rings: sharp at any pixel ratio and in Print.
const BUBBLE = [[[-7, 5], [7, 5], [7, -3], [0, -3], [-4, -7], [-4, -3], [-7, -3], [-7, 5]].reverse()];
const HANDSET = [[[-4.5, 6.5], [-6.2, 4.4], [-6.3, 1], [-4.6, -2.6], [-1.5, -5.4], [1.8, -6.6], [4.6, -6.4], [6.5, -4.6]]];
let ICONS = { notes: { rings: BUBBLE }, contacts: { paths: HANDSET }, source: "drawn" };
// icons: { notes: rings, contacts: rings } (CIM rings in the 16-unit box), or null for the drawn shapes
export function setIcons(icons) {
  ICONS = icons?.notes?.length && icons?.contacts?.length
    ? { notes: { rings: icons.notes }, contacts: { rings: icons.contacts }, source: "calcite" }
    : { notes: { rings: BUBBLE }, contacts: { paths: HANDSET }, source: "drawn" };
}
export const iconSource = () => ICONS.source;

const fill = (color) => ({ type: "CIMSolidFill", enable: true, color });
const stroke = (color, width) => ({ type: "CIMSolidStroke", enable: true, color, width, capStyle: "Round", joinStyle: "Round" });
// a vector marker drawing `graphics` in a frame of `w` × `h` units centred on 0, 0, `size` points tall (default: one unit
// is one point)
function marker(name, graphics, w, h, offsetX = 0, offsetY = 0, size = h) {
  return {
    type: "CIMVectorMarker", enable: true, primitiveName: name, anchorPoint: { x: 0, y: 0 }, anchorPointUnits: "Relative",
    size, frame: { xmin: -w / 2, ymin: -h / 2, xmax: w / 2, ymax: h / 2 }, markerGraphics: graphics, scaleSymbolsProportionally: true,
    respectFrame: true, offsetX, offsetY,
  };
}
const polygonSymbol = (layers) => ({ type: "CIMPolygonSymbol", symbolLayers: layers });
const lineSymbol = (layers) => ({ type: "CIMLineSymbol", symbolLayers: layers });
// the overrides that move a part by the feature's dx, dy (points), and set the count's text
const offsetOverrides = (name, x, y) => [
  { type: "CIMPrimitiveOverride", primitiveName: name, propertyName: "OffsetX", valueExpressionInfo: { type: "CIMExpressionInfo", expression: `$feature.dx + ${x}`, returnType: "Numeric" } },
  { type: "CIMPrimitiveOverride", primitiveName: name, propertyName: "OffsetY", valueExpressionInfo: { type: "CIMExpressionInfo", expression: `$feature.dy + ${y}`, returnType: "Numeric" } },
];

// The badge for a kind ("notes" | "contacts" | "both") in a fill color (#rrggbb); sample: the count the legend shows.
export function badgeSymbol(kind, fillHex, { outlineHex = "#ffffff", sample = "3", b = M.BADGE } = {}) {
  const w = pillWidth(kind, b), h = b.HEIGHT_PT;
  const white = rgba("#ffffff");
  const icon = (which, x) => {
    const g = ICONS[which];
    const shape = g.rings
      // a thin white edge gives Calcite's outline icons (strokes about 1/16 of the icon) some weight at 8 to 9 pt
      ? { type: "CIMMarkerGraphic", geometry: { rings: g.rings }, symbol: polygonSymbol([stroke(white, b.ICON_EDGE_PT ?? 0), fill(white)]) }
      : { type: "CIMMarkerGraphic", geometry: { paths: g.paths }, symbol: lineSymbol([stroke(white, 3.4)]) };
    return { layer: marker(`icon-${which}`, [shape], 16, 16, 0, 0, b.ICON_PT), x }; // the 16-unit icon drawn ICON_PT tall
  };
  let x = -w / 2 + b.PAD_PT + b.ICON_PT / 2;
  const icons = [];
  if (kind !== "contacts") { icons.push(icon("notes", x)); x += b.ICON_PT + 1; }
  if (kind !== "notes") { icons.push(icon("contacts", x)); x += b.ICON_PT + 1; }
  const textX = w / 2 - b.PAD_PT - (b.FONT_PT * 1.25) / 2 - 0.5;
  const text = {
    layer: marker("count", [{
      type: "CIMMarkerGraphic", primitiveName: "count-text", geometry: { x: 0, y: 0 }, textString: sample,
      symbol: { type: "CIMTextSymbol", fontFamilyName: "Arial Unicode MS", fontStyleName: "Bold", height: b.FONT_PT, horizontalAlignment: "Center", verticalAlignment: "Center",
        symbol: polygonSymbol([fill(white)]) },
    }], 10, 10),
    x: textX,
  };
  const pill = { layer: marker("pill", [{ type: "CIMMarkerGraphic", geometry: { rings: [roundedRect(w, h)] }, symbol: polygonSymbol([stroke(rgba(outlineHex), b.OUTLINE_PT), fill(rgba(fillHex))]) }], w, h), x: 0 };
  const parts = [text, ...icons.reverse(), pill]; // the first layer draws on top
  const layers = parts.map((p) => ({ ...p.layer, offsetX: p.x }));
  const overrides = [
    ...parts.flatMap((p) => offsetOverrides(p.layer.primitiveName, +p.x.toFixed(3), 0)),
    { type: "CIMPrimitiveOverride", primitiveName: "count-text", propertyName: "TextString", valueExpressionInfo: { type: "CIMExpressionInfo", expression: "$feature.count_text", returnType: "String" } },
  ];
  return { type: "cim", data: { type: "CIMSymbolReference", symbol: { type: "CIMPointSymbol", symbolLayers: layers }, primitiveOverrides: overrides } };
}

// The ring around a kind's badge: a rounded outline RING.GAP_PT outside the pill, RING.WIDTH_PT wide, never faded.
export function ringSymbol(kind, colorHex, { b = M.BADGE, r = M.RING } = {}) {
  const w = pillWidth(kind, b) + 2 * (r.GAP_PT + r.WIDTH_PT / 2), h = b.HEIGHT_PT + 2 * (r.GAP_PT + r.WIDTH_PT / 2);
  const ring = marker("ring", [{ type: "CIMMarkerGraphic", geometry: { rings: [roundedRect(w, h)] }, symbol: polygonSymbol([stroke(rgba(colorHex), r.WIDTH_PT)]) }], w + r.WIDTH_PT, h + r.WIDTH_PT);
  // the frame is the outline's size plus its width, so the ring's centre line sits where it should
  ring.frame = { xmin: -(w + r.WIDTH_PT) / 2, ymin: -(h + r.WIDTH_PT) / 2, xmax: (w + r.WIDTH_PT) / 2, ymax: (h + r.WIDTH_PT) / 2 };
  return { type: "cim", data: { type: "CIMSymbolReference", symbol: { type: "CIMPointSymbol", symbolLayers: [ring] }, primitiveOverrides: offsetOverrides("ring", 0, 0) } };
}

// The activity search's mark around a marker (section 103): a rounded outline gap points outside a box w × h (its corners
// round, as a pill's), moved dx, dy; over a wider casing, so it reads on any basemap. Colors: #rrggbb or [r, g, b].
export function markSymbol({ w, h, dx = 0, dy = 0 }, { color, casing, width, gap }) {
  const W = w + 2 * gap + width, H = h + 2 * gap + width, room = width + 2;
  const line = (name, hex, thick) => marker(name, [{ type: "CIMMarkerGraphic", geometry: { rings: [roundedRect(W, H)] }, symbol: polygonSymbol([stroke(Array.isArray(hex) ? [...hex, 255] : rgba(hex), thick)]) }], W + room, H + room, dx, dy);
  return { type: "cim", data: { type: "CIMSymbolReference", symbol: { type: "CIMPointSymbol", symbolLayers: [line("mark", color, width), line("mark-casing", casing, width + 1.5)] } } };
}

// Zoomed out: a plain dot in the kind's color, and a thin ring sized to the dot (DOT.RING_WIDTH_PT, RING_GAP_PT).
export const dotSymbol = (fillHex, { d = M.DOT, outlineHex = "#ffffff" } = {}) =>
  ({ type: "simple-marker", style: "circle", size: d.SIZE_PT, color: rgba(fillHex, 1), outline: { color: rgba(outlineHex, 1), width: d.OUTLINE_PT } });
export const dotRingSize = (d = M.DOT) => d.SIZE_PT + 2 * d.OUTLINE_PT + 2 * d.RING_GAP_PT + d.RING_WIDTH_PT;
export const dotRingSymbol = (colorHex, { d = M.DOT } = {}) =>
  ({ type: "simple-marker", style: "circle", size: dotRingSize(d), color: [0, 0, 0, 0], outline: { color: rgba(colorHex, 1), width: d.RING_WIDTH_PT } });

// ---- the legend: every swatch the same size, so the labels of both groups (the kinds, the follow-ups) start at one x
// at either scale. The SDK legend sizes a layer's swatch column from its symbols, so each legend symbol is a CIM point
// symbol on a transparent backing of one shared frame (legendFrame), the drawing centred in it. These symbols live only
// on the two legend-only layers: the backing never makes a badge on the map bigger to hover or click.
export function legendFrame(b = M.BADGE, r = M.RING) {
  const ring = 2 * (r.GAP_PT + r.WIDTH_PT);
  return { w: Math.ceil(Math.max(pillWidth("both", b), b.LEGEND_WIDTH_PT) + ring + 2), h: Math.ceil(b.HEIGHT_PT + ring + 2) };
}
function withBacking(symbol, frame = legendFrame()) {
  const backing = marker("backing", [{ type: "CIMMarkerGraphic", geometry: { rings: [[[-frame.w / 2, -frame.h / 2], [-frame.w / 2, frame.h / 2], [frame.w / 2, frame.h / 2], [frame.w / 2, -frame.h / 2], [-frame.w / 2, -frame.h / 2]]] },
    symbol: polygonSymbol([fill([0, 0, 0, 0])]) }], frame.w, frame.h);
  const data = symbol.data;
  return { type: "cim", data: { ...data, symbol: { ...data.symbol, symbolLayers: [...data.symbol.symbolLayers, backing] } } };
}
// a circle as one CIM ring (n points), centred on 0, 0
const circle = (radius, n = 32) => {
  const ring = Array.from({ length: n + 1 }, (_, k) => { const a = (-2 * Math.PI * k) / n; return [+(radius * Math.cos(a)).toFixed(3), +(radius * Math.sin(a)).toFixed(3)]; });
  return ring;
};
const cimOf = (layers) => ({ type: "cim", data: { type: "CIMSymbolReference", symbol: { type: "CIMPointSymbol", symbolLayers: layers } } });
// The legend's swatches. kinds: the badge with a sample count (badge scale) or the dot (dot scale); follow-ups: the ring
// around an empty badge of BADGE.LEGEND_WIDTH_PT (badge scale) or around an empty dot (dot scale).
export function legendKindSymbol(kind, fillHex, scaleMode, { outlineHex = "#ffffff", d = M.DOT } = {}) {
  if (scaleMode !== "dot") {
    const s = badgeSymbol(kind, fillHex, { outlineHex });
    return withBacking({ type: "cim", data: { type: s.data.type, symbol: s.data.symbol } }); // the sample count, no overrides
  }
  const dot = marker("dot", [{ type: "CIMMarkerGraphic", geometry: { rings: [circle(d.SIZE_PT / 2)] }, symbol: polygonSymbol([stroke(rgba(outlineHex), d.OUTLINE_PT), fill(rgba(fillHex))]) }], d.SIZE_PT, d.SIZE_PT);
  return withBacking(cimOf([dot]));
}
export function legendRingSymbol(colorHex, scaleMode, { b = M.BADGE, r = M.RING, d = M.DOT } = {}) {
  if (scaleMode !== "dot") {
    const w = b.LEGEND_WIDTH_PT + 2 * (r.GAP_PT + r.WIDTH_PT / 2), h = b.HEIGHT_PT + 2 * (r.GAP_PT + r.WIDTH_PT / 2);
    const ring = marker("ring", [{ type: "CIMMarkerGraphic", geometry: { rings: [roundedRect(w, h)] }, symbol: polygonSymbol([stroke(rgba(colorHex), r.WIDTH_PT)]) }], w + r.WIDTH_PT, h + r.WIDTH_PT);
    return withBacking(cimOf([ring]));
  }
  const size = dotRingSize(d) - d.RING_WIDTH_PT;
  const ring = marker("ring", [{ type: "CIMMarkerGraphic", geometry: { rings: [circle(size / 2)] }, symbol: polygonSymbol([stroke(rgba(colorHex), d.RING_WIDTH_PT)]) }], size + d.RING_WIDTH_PT, size + d.RING_WIDTH_PT);
  return withBacking(cimOf([ring]));
}

// The colors for a mode ("light" | "dark"): { NOTES, CONTACTS, BOTH, OPEN, OVERDUE, OUTLINE } as #rrggbb.
export const colorsFor = (mode, C = M.COLORS) => Object.fromEntries(Object.entries(C).map(([k, v]) => [k, mode === "dark" ? v.DARK : v.LIGHT]));

// The renderers for a mode and a scale mode ("badge" | "dot"):
//   badges: unique values on kind (Notes, Contacts, Notes and contacts), faded by an opacity visual variable on `fade`
//           (left out of the legend);
//   rings:  badge mode: unique values on followup + kind (each kind's ring fits its pill), out of the legend; dot mode:
//           unique values on followup;
//   legendKinds, legendFollowups: the two legend-only layers' entries at this scale (one swatch size for all five).
// The drawing layers (badges, rings) stay out of the legend; all four swap together when the scale crosses DOT_SCALE.
export function renderersFor(mode = "light", scaleMode = "badge", { T = M.TEXT.LEGEND, fade = true } = {}) {
  const c = colorsFor(mode);
  const kinds = [["notes", c.NOTES, T.NOTES], ["contacts", c.CONTACTS, T.CONTACTS], ["both", c.BOTH, T.BOTH]];
  const states = [["open", c.OPEN, T.OPEN], ["overdue", c.OVERDUE, T.OVERDUE]];
  const opacity = fade ? [{ type: "opacity", field: "fade", stops: [{ value: 0, opacity: 0 }, { value: 1, opacity: 1 }], legendOptions: { showLegend: false } }] : [];
  const badges = {
    type: "unique-value", field: "kind",
    uniqueValueInfos: kinds.map(([value, color, label]) => ({ value, label, symbol: scaleMode === "dot" ? dotSymbol(color, { outlineHex: c.OUTLINE }) : badgeSymbol(value, color, { outlineHex: c.OUTLINE }) })),
    visualVariables: opacity,
  };
  const rings = scaleMode === "dot"
    ? { type: "unique-value", field: "followup", uniqueValueInfos: states.map(([value, color, label]) => ({ value, label, symbol: dotRingSymbol(color) })) }
    : { type: "unique-value", field: "followup", field2: "kind", fieldDelimiter: "|",
      uniqueValueInfos: states.flatMap(([state, color, label]) => kinds.map(([kind]) => ({ value: `${state}|${kind}`, label, symbol: ringSymbol(kind, color) }))) };
  const legendKinds = { type: "unique-value", field: "kind", uniqueValueInfos: kinds.map(([value, color, label]) => ({ value, label, symbol: legendKindSymbol(value, color, scaleMode, { outlineHex: c.OUTLINE }) })) };
  const legendFollowups = { type: "unique-value", field: "followup", uniqueValueInfos: states.map(([value, color, label]) => ({ value, label, symbol: legendRingSymbol(color, scaleMode) })) };
  return { badges, rings, legendKinds, legendFollowups };
}

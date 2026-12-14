// Labels for any layer with a table (section 88): the pure rules the Labels block (labels.js) builds on. No DOM and no
// SDK imports.
import { kindOf } from "./filterSql.js";

// ---- the web map's own labels (decision 10): leave a layer's labels alone until the user turns our labels on
// The first time our labels go on for a layer, its labelingInfo (a deep copy) and labelsVisible are captured. Show labels
// off puts both back exactly, so a layer whose web map has labels shows them again, and one without gets its
// labelsVisible back as it was. "Use web map labels" (offered when the captured labelingInfo is not empty) does the same.
// clone: how one label class is copied (an SDK LabelClass has clone(); the tests use plain objects).
const defaultClone = (c) => (c && typeof c.clone === "function" ? c.clone() : JSON.parse(JSON.stringify(c)));
const copyInfo = (info, clone) => (Array.isArray(info) ? info.map(clone) : info ?? null);

export function createLabelMemory(clone = defaultClone) {
  const saved = new Map(); // layer key -> { info, visible }
  return {
    // before our labels go on: the web map's state, once per layer (later calls keep the first capture)
    capture(key, layer) {
      if (!saved.has(key)) saved.set(key, { info: copyInfo(layer.labelingInfo, clone), visible: layer.labelsVisible });
      return saved.get(key);
    },
    captured: (key) => saved.has(key),
    // whether the layer has web map labels: the captured labelingInfo, or (not captured yet: nothing has changed it) the
    // layer's own
    webMapLabels(key, layer) {
      const info = saved.has(key) ? saved.get(key).info : layer?.labelingInfo;
      return Array.isArray(info) && info.length > 0;
    },
    // put the captured state back exactly (a fresh copy each time, so it can be restored again); false when nothing
    // was captured (our labels never went on: nothing to put back)
    restore(key, layer) {
      const s = saved.get(key);
      if (!s) return false;
      layer.labelingInfo = copyInfo(s.info, clone);
      layer.labelsVisible = s.visible;
      return true;
    },
    forget: (key) => saved.delete(key),
  };
}

// ---- label sources of any layer but the parcels (decision 8; the parcels keep LABELS.FIELDS)
// Every field the filter offers (filterSql.kindOf: the same types left out), in layer field order, by alias; `name` is
// the field name, shown in small text, when the alias differs. A coded-value field is labelled by its description
// (Arcade DomainName), a date by Text(date, pattern) in the field's time zone (ChangeTimeZone; without one, the map's
// time zone, as pop-ups do); a date-only field has no time zone. Numbers get the default number format.
//   opts: { timeZoneOf(fieldName) (layer.fieldsIndex.getTimeZone), dateFormat (LABELS.DATE_FORMAT) }
const zoneName = (tz) => (typeof tz === "string" && tz && tz.toLowerCase() !== "unknown" ? tz : null);
export function fieldSources(fields, { timeZoneOf = () => null, dateFormat = "MMM D, Y" } = {}) {
  const out = [];
  for (const f of fields ?? []) {
    const kind = kindOf(f);
    if (!kind) continue;
    const base = { key: `field:${f.name}`, field: f.name, label: f.alias || f.name, name: f.alias && f.alias !== f.name ? f.name : "" };
    if (f.domain?.type === "coded-value") out.push({ ...base, kind: "domain", codes: Object.fromEntries((f.domain.codedValues ?? []).map((c) => [c.code, c.name])) });
    else if (kind === "numeric") out.push({ ...base, kind: "number", format: { decimals: 0, thousands: true, prefix: "", suffix: "" } });
    else if (kind === "date") out.push({ ...base, kind: "date", pattern: dateFormat, timeZone: f.type === "date" ? zoneName(timeZoneOf(f.name)) : null });
    else out.push({ ...base, kind: "text" });
  }
  return out;
}

// ---- geometry sources (area, perimeter, length) by the layer's spatial reference (3d)
// Shape__Area and Shape__Length are planar, in the layer's own spatial reference: offered only when it is projected,
// not Web Mercator (lengths there are about 1.3 times too long at this latitude), and its linear unit is one of these.
export const METERS_PER_UNIT = { meters: 1, "us-feet": 1200 / 3937, feet: 0.3048 };
const SQ_M_PER_ACRE = 4046.8564224;
const SQ_M_PER_SQ_FT = 0.09290304;
// sr: { isWebMercator, isGeographic, unit } (an SDK SpatialReference). { offer, reason: null | "unknown" | "web-mercator"
// | "geographic" | "unit", unit }
export function geometryOffer(sr) {
  if (!sr) return { offer: false, reason: "unknown", unit: null };
  if (sr.isWebMercator) return { offer: false, reason: "web-mercator", unit: sr.unit ?? null };
  if (sr.isGeographic || sr.unit === "degrees") return { offer: false, reason: "geographic", unit: sr.unit ?? null };
  if (!(sr.unit in METERS_PER_UNIT)) return { offer: false, reason: "unit", unit: sr.unit ?? null };
  return { offer: true, reason: null, unit: sr.unit };
}
// what one acre, one square foot and one foot (lengthUnit: "us-feet" | "feet", as LABELS.EDGES.UNIT) are in the
// layer's unit (squared for areas): the number to divide Shape__Area or Shape__Length by
export function geometryDivisors(unit, lengthUnit = "us-feet") {
  const m = METERS_PER_UNIT[unit];
  if (!m) throw new Error(`No divisor for the unit "${unit}".`);
  return { acres: SQ_M_PER_ACRE / (m * m), squareFeet: SQ_M_PER_SQ_FT / (m * m), feet: METERS_PER_UNIT[lengthUnit] / m };
}
// the coordinate system's name for the hint: config's names by WKID (latest WKID too), else the WKT's PROJCS name,
// else "WKID n"
export function crsName(sr, names = {}) {
  if (!sr) return "";
  for (const id of [sr.wkid, sr.latestWkid]) if (id != null && names[id]) return names[id];
  const wkt = typeof sr.wkt === "string" ? /^\s*PROJCS\["([^"]+)"/.exec(sr.wkt) : null;
  if (wkt) return wkt[1].replace(/_/g, " ");
  return sr.wkid != null ? `WKID ${sr.wkid}` : "";
}
// The sources for a geometry type: polygons Area (acres, square feet) and Perimeter; lines Length; points none.
// fields: { area, length } (the layer's field names, or null when it has none: that source is left out).
// text: { AREA_ACRES, AREA_SQUARE_FEET, PERIMETER, LENGTH } (LABELS.TEXT), hint: the note under the format controls.
export function geometrySources(geometryType, { fields, divisors, text, hint }) {
  const out = [];
  const add = (key, label, field, divisor, decimals, suffix) => {
    if (field) out.push({ key, label, kind: "scaled", field, divisor, hint, format: { decimals, thousands: true, prefix: "", suffix } });
  };
  if (geometryType === "polygon") {
    add("geom:area:acres", text.AREA_ACRES, fields.area, divisors.acres, 2, " ac");
    add("geom:area:square-feet", text.AREA_SQUARE_FEET, fields.area, divisors.squareFeet, 0, " sq ft");
    add("geom:perimeter", text.PERIMETER, fields.length, divisors.feet, 0, " ft");
  } else if (geometryType === "polyline") {
    add("geom:length", text.LENGTH, fields.length, divisors.feet, 0, " ft");
  }
  return out;
}

// ---- placement for lines and points (decision 9, 3e): only the placements the SDK 5.1 supports in 2D
// (LabelClass.labelPlacement; layers/support/types.d.ts): polygons "always-horizontal" only; polylines "above-along",
// "center-along", "below-along" only (no horizontal line placement in 2D, so lines have no Position choice: along); points
// the nine "*-*" values.
export const LINE_SIDES = { above: "above-along", on: "center-along", below: "below-along" };
// the 3 x 3 grid, row by row (top row: above)
export const POINT_PLACEMENTS = [
  "above-left", "above-center", "above-right",
  "center-left", "center-center", "center-right",
  "below-left", "below-center", "below-right",
];
// "Best fit" (section 90): a point layer's position chosen per label (labelBest.js, labelBestFit.js), not one placement
export const BEST_POSITION = "best";

// "polygon" | "line" | "point" | null (a multipoint is labelled as points)
export function placementKind(geometryType) {
  if (geometryType === "polygon") return "polygon";
  if (geometryType === "polyline") return "line";
  if (geometryType === "point" || geometryType === "multipoint") return "point";
  return null;
}
// the default placement of a geometry type, from config LABELS.PLACEMENT ({ LINE: { position, side }, POINT: { position } });
// a value 2D doesn't support falls back to Along, Above / above-center
export function placementDefaults(geometryType, config = {}) {
  const kind = placementKind(geometryType);
  if (kind === "line") return { position: "along", side: config.LINE?.side in LINE_SIDES ? config.LINE.side : "above" };
  if (kind === "point") {
    const p = config.POINT?.position;
    return { position: POINT_PLACEMENTS.includes(p) || (p === BEST_POSITION && geometryType === "point") ? p : "above-center" };
  }
  return {};
}
// { position, side } -> the SDK labelPlacement value for that geometry type
export function placementFor(geometryType, { position, side } = {}) {
  const kind = placementKind(geometryType);
  if (kind === "line") return LINE_SIDES[side] ?? LINE_SIDES.above;
  if (kind === "point") return POINT_PLACEMENTS.includes(position) ? position : "above-center";
  return "always-horizontal";
}
// the grid's arrow keys: the placement one step away (wraps within the row or column), or the same one for another key
export function gridStep(position, key) {
  const i = Math.max(0, POINT_PLACEMENTS.indexOf(position));
  const row = Math.floor(i / 3), col = i % 3;
  const at = (r, c) => POINT_PLACEMENTS[((r + 3) % 3) * 3 + ((c + 3) % 3)];
  if (key === "ArrowUp") return at(row - 1, col);
  if (key === "ArrowDown") return at(row + 1, col);
  if (key === "ArrowLeft") return at(row, col - 1);
  if (key === "ArrowRight") return at(row, col + 1);
  return POINT_PLACEMENTS[i];
}

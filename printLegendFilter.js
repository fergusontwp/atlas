// Section 93: the print legend lists only the classes drawn inside the print frame. Print builds its own legend from
// the on-screen arcgis-legend (printLegend.js), so the filter runs on that print copy: renderers and the on-screen
// legend are never changed. The pure part (legendClassesInExtent, keepLegendInfo) is tested with node --test; the
// query part (legendPresence) asks the layer for the values inside the frame, honoring its definitionExpression
// (the Filter tool and table filters live there, layerFilter.js).

const text = (value) => (value == null ? null : String(value));
const NULLS = new Set(["", "<Null>", "null"]);
const same = (a, b) => (a == null ? b == null || NULLS.has(String(b)) : b == null ? NULLS.has(String(a)) : String(a) === String(b));

// The fields a unique value renderer reads, in the order its classes list them. The SDK legend joins a class's
// values the same way (field delimiter between fields, ", " between values), so a class key equals its legend value.
function uniqueShape(renderer) {
  const fields = [renderer.field, renderer.field2, renderer.field3].filter(Boolean);
  const multi = fields.length > 1;
  const delimiter = renderer.fieldDelimiter ?? "";
  const tuples = (values) => (values ?? []).map((v) => (typeof v === "object" && v
    ? [v.value, v.value2, v.value3].slice(0, fields.length)
    : multi ? String(v).split(delimiter) : [v]));
  const classes = [];
  if (renderer.uniqueValueGroups?.length) {
    for (const group of renderer.uniqueValueGroups) for (const item of group.classes ?? []) classes.push(tuples(item.values));
  } else for (const info of renderer.uniqueValueInfos ?? []) classes.push(tuples([info.value]));
  const key = (values) => values.map((t) => (multi ? t.map((v) => text(v) ?? "").join(delimiter) : text(t[0]))).join(", ");
  return { fields, classes: classes.map((values) => ({ values, key: key(values) })) };
}

// Which of a renderer's classes the frame holds. present is { values: [[v1, v2…], …] } (distinct field values in the
// frame, fields in renderer order) for unique values, or { min, max, count } for class breaks. Returns null when the
// legend stays as it is (simple renderers, Arcade expressions, normalized breaks, anything else), otherwise
// { keep, other, empty }: keep lists class keys (unique values) or [min, max] pairs (class breaks), other says
// whether the "Other" (default symbol) row stays, and empty means the frame holds none of the layer's features.
export function legendClassesInExtent(renderer, present) {
  if (!renderer || !present) return null;
  if (renderer.type === "unique-value") {
    // An Arcade expression's values cannot be queried as field values: keep every class.
    if (renderer.valueExpression || !renderer.field) return null;
    const { fields, classes } = uniqueShape(renderer);
    const rows = (present.values ?? []).map((row) => (Array.isArray(row) ? row : fields.map((f) => row?.[f])));
    if (!rows.length) return { keep: [], other: false, empty: true };
    const matches = (row, tuple) => fields.every((_, i) => same(row[i], tuple[i]));
    const keep = new Set(); let other = false;
    for (const row of rows) {
      const hit = classes.filter((c) => c.values.some((tuple) => matches(row, tuple)));
      hit.forEach((c) => keep.add(c.key));
      if (!hit.length) other = true;
    }
    return { keep: [...keep], other: other && !!renderer.defaultSymbol, empty: false };
  }
  if (renderer.type === "class-breaks") {
    // Breaks on an expression or a normalized value differ from the raw field statistics: keep every class.
    if (renderer.valueExpression || !renderer.field || (renderer.normalizationType && renderer.normalizationType !== "none") || renderer.normalizationField) return null;
    if (present.count === 0) return { keep: [], other: false, empty: true };
    const { min, max } = present;
    if (min == null || max == null) return { keep: [], other: !!renderer.defaultSymbol, empty: !present.count };
    const infos = renderer.classBreakInfos ?? [];
    // The SDK gives a value on a shared edge to the first class that lists it, so a later class only starts above it.
    const keep = infos.filter((info, i) => {
      const lowOpen = infos.slice(0, i).some((prior) => prior.maxValue === info.minValue);
      const above = lowOpen ? max > info.minValue : max >= info.minValue;
      return above && min <= info.maxValue;
    }).map((info) => [info.minValue, info.maxValue]);
    const low = Math.min(...infos.map((info) => info.minValue)), high = Math.max(...infos.map((info) => info.maxValue));
    return { keep, other: !!renderer.defaultSymbol && (!infos.length || min < low || max > high), empty: false };
  }
  return null;
}

// Whether one legend row (an info inside a symbol table) stays. Rows carry the SDK legend's value: the class key for
// unique values, [min, max] for class breaks; the "Other" row has no value.
export function keepLegendInfo(info, result) {
  if (!result) return true;
  if (Array.isArray(info?.value)) return result.keep.some(([a, b]) => a === info.value[0] && b === info.value[1]);
  if (info?.value != null) return result.keep.includes(String(info.value));
  return result.other;
}

// The legend elements with rows outside the frame taken out. Symbol tables that end up empty leave; ramps and other
// visual-variable elements stay as they are.
export function filterLegendElements(elements, result) {
  if (!result) return elements;
  const walk = (element) => {
    if (element?.type !== "symbol-table") return element;
    const infos = (element.infos ?? []).map((info) => (info?.type === "symbol-table" ? walk(info) : keepLegendInfo(info, result) ? info : null)).filter(Boolean);
    return infos.length ? { ...element, infos } : null;
  };
  return (elements ?? []).map(walk).filter(Boolean);
}

// The print frame's corners on the map, closed ring, from the frame rectangle in view pixels. toMap(x, y) gives a
// map point; null when any corner is off the map (the legend then stays full).
export function frameRing(frame, toMap) {
  if (!frame || !(frame.width > 0 && frame.height > 0)) return null;
  const { x, y, width: w, height: h } = frame;
  // Top-left, top-right, bottom-right: clockwise as drawn, so an outer ring on the map, not a hole.
  const points = [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]].map(([px, py]) => toMap(px, py));
  return points.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y)) ? points.map((p) => [p.x, p.y]) : null;
}

// One query per layer for what the frame holds: distinct renderer field values (unique values) or min/max/count
// (class breaks), no geometry. Layers that cannot be queried, and renderers the filter leaves alone, give null.
export async function legendPresence(layer, extent, { signal, timeoutMs }) {
  const renderer = layer?.renderer;
  if (!renderer || !extent || typeof layer.queryFeatures !== "function" || typeof layer.createQuery !== "function") return null;
  // Rasters keep their legend; so do map image sublayers the service does not let us query.
  if (/imagery|tile/.test(layer.type ?? "") || layer.capabilities?.operations?.supportsQuery === false || layer.queryable === false) return null;
  if (!legendClassesInExtent(renderer, renderer.type === "unique-value" ? { values: [[]] } : { count: 1, min: 0, max: 0 })) return null;
  const controller = new AbortController();
  const stop = () => controller.abort(signal.reason);
  signal?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(() => controller.abort(new Error("Legend query timed out.")), timeoutMs);
  try {
    const query = layer.createQuery(); // carries the layer's definitionExpression
    query.geometry = extent; query.spatialRelationship = "intersects"; query.returnGeometry = false;
    if (renderer.type === "unique-value") {
      const fields = [renderer.field, renderer.field2, renderer.field3].filter(Boolean);
      query.outFields = fields; query.returnDistinctValues = true;
      const { features } = await layer.queryFeatures(query, { signal: controller.signal });
      return legendClassesInExtent(renderer, { values: features.map((f) => fields.map((name) => f.attributes[name])) });
    }
    query.outStatistics = [
      { statisticType: "min", onStatisticField: renderer.field, outStatisticFieldName: "lo" },
      { statisticType: "max", onStatisticField: renderer.field, outStatisticFieldName: "hi" },
      { statisticType: "count", onStatisticField: layer.objectIdField ?? renderer.field, outStatisticFieldName: "n" },
    ];
    const { features } = await layer.queryFeatures(query, { signal: controller.signal });
    const row = features[0]?.attributes ?? {};
    const pick = (name) => row[name] ?? row[name.toUpperCase()];
    return legendClassesInExtent(renderer, { min: pick("lo"), max: pick("hi"), count: Number(pick("n") ?? 0) });
  } finally { clearTimeout(timer); signal?.removeEventListener("abort", stop); }
}

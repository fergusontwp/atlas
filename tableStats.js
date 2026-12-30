// Field stats for the attribute table (section 70): the column menu's "Show stats". Pure (no DOM, no SDK): which kind of
// stats a column gets, the statistics definitions and where clauses the queries send, the same numbers computed in the
// browser when a capability is missing, and every line the popover shows or copies. The cells' own rules come from
// tableModel.js (coded descriptions, dates in the field's time zone, numbers with separators, identifiers raw).
import { TABLE } from "./config.js";
import { cellText, domainLabel } from "./tableModel.js";
import { quote } from "./filterSql.js";
import { tsv } from "./tableGridLogic.js";

// A column (tableModel.tableColumns: { name, alias, type, domain, kind, idLike, timeZone }) -> what its stats are:
// "guid" (count and empty only), "coded" (top values by description, any type), "date" (earliest and latest),
// "identifier" (an identifier-like number: top values, never a sum), "number" (min to sum), "text" (top values).
export function statsKind(column) {
  if (!column) return null;
  if (column.type === "global-id" || column.type === "guid") return "guid";
  if (column.domain?.type === "coded-value") return "coded";
  if (column.kind === "date" || column.kind === "date-only") return "date";
  if (column.kind === "number") return column.idLike ? "identifier" : "number";
  return "text";
}
const groupsOf = (kind) => kind === "text" || kind === "coded" || kind === "identifier";

// The out field names the statistics query asks for (read back case-insensitively: some services change their case).
export const OUT = { count: "st_count", min: "st_min", max: "st_max", avg: "st_avg", sum: "st_sum", median: "st_median", n: "st_n" };

// The outStatistics of the one statistics query (SDK 5.1 StatisticDefinition: statisticType "count", "min", "max",
// "avg", "sum", "percentile-continuous" with statisticParameters { value: 0.5 }). Null for kinds that read groups only.
export function statDefs(field, kind, { percentile = false } = {}) {
  const def = (statisticType, out, extra = {}) => ({ statisticType, onStatisticField: field, outStatisticFieldName: out, ...extra });
  if (kind === "number") {
    const list = [def("count", OUT.count), def("min", OUT.min), def("max", OUT.max), def("avg", OUT.avg), def("sum", OUT.sum)];
    if (percentile) list.push(def("percentile-continuous", OUT.median, { statisticParameters: { value: 0.5 } }));
    return list;
  }
  if (kind === "date") return [def("count", OUT.count), def("min", OUT.min), def("max", OUT.max)];
  if (kind === "guid") return [def("count", OUT.count)];
  return null;
}

// The group query of the top values: one row per value (nulls and blanks left out by `valuedWhere`), the most frequent
// first, ties by value. orderBy only when the layer sorts statistics on the server.
export function groupQuery(field, { orderBy = true } = {}) {
  return {
    groupByFieldsForStatistics: [field],
    outStatistics: [{ statisticType: "count", onStatisticField: field, outStatisticFieldName: OUT.n }],
    ...(orderBy ? { orderByFields: [`${OUT.n} DESC`, `${field} ASC`] } : {}),
  };
}

// Where clauses (ANDed with the tab's own by the caller). Empty: null, or for text also blank (= '': a value of only
// spaces counts as a value on the server; the browser path trims, as the cells do).
export const emptyWhere = (field, kind) => (kind === "text" ? `(${field} IS NULL OR ${field} = '')` : `${field} IS NULL`);
export const valuedWhere = (field, kind) => (kind === "text" ? `(${field} IS NOT NULL AND ${field} <> '')` : `${field} IS NOT NULL`);

// The table filter a clicked top value adds: an exact match on the stored value (a code for coded values).
export function valueWhere(field, value) {
  if (value === null || value === undefined) return `${field} IS NULL`;
  if (typeof value === "number" && Number.isFinite(value)) return `${field} = ${value}`;
  return `${field} = ${quote(String(value))}`;
}

const pick = (attrs, name) => {
  if (!attrs) return undefined;
  if (name in attrs) return attrs[name];
  const k = Object.keys(attrs).find((x) => x.toLowerCase() === name.toLowerCase());
  return k === undefined ? undefined : attrs[k];
};
const num = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

// The statistics query's one row -> { count, min, max, mean, sum, median } (dates: min and max as they came).
export function fromServer(attrs, kind) {
  const count = num(pick(attrs, OUT.count)) ?? 0;
  if (kind === "date") return { count, min: pick(attrs, OUT.min) ?? null, max: pick(attrs, OUT.max) ?? null };
  if (kind !== "number") return { count };
  const median = pick(attrs, OUT.median);
  return { count, min: num(pick(attrs, OUT.min)), max: num(pick(attrs, OUT.max)), mean: num(pick(attrs, OUT.avg)), sum: num(pick(attrs, OUT.sum)), median: median === undefined ? undefined : num(median) };
}

// The group query's rows -> [{ value, count }] (nulls and blanks dropped, in case the where didn't).
export function fromGroups(features, field) {
  const out = [];
  for (const f of features ?? []) {
    const a = f.attributes ?? f;
    const value = pick(a, field);
    if (isEmptyValue(value)) continue;
    out.push({ value, count: num(pick(a, OUT.n)) ?? 0 });
  }
  return out;
}

export const isEmptyValue = (v) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

// The median of numbers sorted ascending (the mean of the middle two for an even count); null for none.
export function median(sorted) {
  const n = sorted.length;
  if (!n) return null;
  const m = n >> 1;
  return n % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

const byValue = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" }));

// Every stat from the values themselves (the browser path): { total, empty, count, min, max, mean, median, sum, groups }.
// Dates compare as instants (epoch ms) or "YYYY-MM-DD" strings; text and coded values give groups only.
export function computeStats(values, kind) {
  const total = values.length;
  const kept = values.filter((v) => !isEmptyValue(v));
  const out = { total, empty: total - kept.length, count: kept.length };
  if (kind === "number") {
    const nums = kept.map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    const sum = nums.reduce((s, v) => s + v, 0);
    Object.assign(out, { count: nums.length, min: nums.length ? nums[0] : null, max: nums.length ? nums[nums.length - 1] : null, sum: nums.length ? sum : null, mean: nums.length ? sum / nums.length : null, median: median(nums) });
  } else if (kind === "date") {
    const key = (v) => (v instanceof Date ? v.getTime() : v);
    const sorted = kept.map(key).sort(byValue);
    Object.assign(out, { min: sorted[0] ?? null, max: sorted[sorted.length - 1] ?? null });
  } else if (groupsOf(kind)) {
    const counts = new Map();
    for (const v of kept) counts.set(v, (counts.get(v) ?? 0) + 1);
    out.groups = [...counts].map(([value, count]) => ({ value, count }));
  }
  return out;
}

// The top N of [{ value, count }]: the most frequent first, ties by value; the share of each in the rows with a value;
// what is left as "other" (rows), and the number of distinct values (null when the groups were cut off at a cap).
export function topValues(groups, { n = TABLE.STATS.TOP_N, valued = null, complete = true } = {}) {
  const sorted = [...groups].sort((a, b) => b.count - a.count || byValue(a.value, b.value));
  const rows = valued ?? sorted.reduce((s, g) => s + g.count, 0);
  const top = sorted.slice(0, n).map((g) => ({ ...g, share: rows ? g.count / rows : 0 }));
  const inTop = top.reduce((s, g) => s + g.count, 0);
  return { top, otherRows: Math.max(0, rows - inTop), unique: complete ? sorted.length : null, more: sorted.length > n || rows > inTop };
}

// ---- formatting (the table's cell rules)
const fmtInt = (n) => Math.round(n).toLocaleString("en-US");
export const formatNumber = (v, decimals = TABLE.STATS.DECIMALS) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toLocaleString("en-US", { maximumFractionDigits: decimals }));
export const formatShare = (share) => `${(share * 100).toLocaleString("en-US", { maximumFractionDigits: share > 0 && share < 0.001 ? 2 : 1 })}%`;
const shown = (value, column) => (isEmptyValue(value) ? "–" : cellText(value, column));

// The label of a value in the top list: the domain's description for coded values, else as a cell shows it.
export const valueLabel = (value, column) => domainLabel(column.domain, value) ?? shown(value, column);

// "Based on 1,204 rows", plus "· filters on" when the tab has row filters or the layer a definition expression.
export function scopeText(rows, filtersOn, T = TABLE.STATS.TEXT) {
  return `${T.SCOPE(rows)}${filtersOn ? ` · ${T.FILTERS_ON}` : ""}`;
}

// The popover's two-column lines: [{ key, label, value }]. stats: { total, empty, count, min, max, mean, median, sum,
// unique } (median undefined: not asked; null with medianMissing: not available).
export function statsLines(kind, stats, column, T = TABLE.STATS.TEXT) {
  const line = (key, value) => ({ key, label: T.LABELS[key], value });
  const out = [];
  if (kind === "number") {
    out.push(line("count", fmtInt(stats.count)), line("empty", fmtInt(stats.empty)));
    // section 73's order: min, median, mean, max, sum
    out.push(line("min", formatNumber(stats.min)));
    if (stats.median !== undefined) out.push(line("median", stats.median === null && stats.count ? T.NOT_AVAILABLE : formatNumber(stats.median)));
    out.push(line("mean", formatNumber(stats.mean)), line("max", formatNumber(stats.max)), line("sum", formatNumber(stats.sum)));
  } else if (kind === "date") {
    out.push(line("count", fmtInt(stats.count)), line("empty", fmtInt(stats.empty)));
    out.push(line("earliest", shown(stats.min, column)), line("latest", shown(stats.max, column)));
  } else if (kind === "guid") {
    out.push(line("count", fmtInt(stats.count)), line("empty", fmtInt(stats.empty)));
  } else {
    out.push(line("unique", stats.unique === null || stats.unique === undefined ? T.MORE_THAN(stats.uniqueCap ?? 0) : fmtInt(stats.unique)), line("empty", fmtInt(stats.empty)));
  }
  return out;
}

// The top list's rows: [{ value, label, count, share, countText, shareText }].
export const topLines = (top, column) => top.map((g) => ({ ...g, label: valueLabel(g.value, column), countText: fmtInt(g.count), shareText: formatShare(g.share) }));

// The Copy action's text (tab-separated, the table's clipboard pattern): the field, the scope, each line, then the top
// values with their count and share and the other values.
export function copyText({ column, scope, lines, top = null, otherRows = 0, notes = [] }, T = TABLE.STATS.TEXT) {
  const rows = [[T.LABELS.scope, scope], ...lines.map((l) => [l.label, l.value])];
  if (top?.length) {
    rows.push([T.TOP(top.length), "", ""]);
    for (const t of top) rows.push([t.label, t.countText, t.shareText]);
    if (otherRows) rows.push([T.OTHER_LABEL, fmtInt(otherRows), ""]);
  }
  for (const n of notes) rows.push([n]);
  return tsv([`${column.alias} (${column.name})`], rows);
}

// The cache key of one popover's numbers: the field and the tab's query (where, extent, selected ids).
export function cacheKey(field, q) {
  const g = q.geometry ? JSON.stringify(q.geometry.toJSON?.() ?? q.geometry) : "";
  return [field, q.where ?? "1=1", g, q.objectIds ? q.objectIds.join(",") : ""].join("|");
}

// What the server path can do for a layer's query capabilities (capabilities.query): statistics, the median, sorted
// groups, groups read in pages (supportsPaginationOnAggregatedQueries: set by the SDK at runtime, not in its 5.1
// typings; missing reads as no, and the groups come in one request). Anything missing goes to the browser path.
export function plan(kind, caps = {}) {
  const stats = caps.supportsStatistics !== false;
  return {
    stats,
    percentile: stats && kind === "number" && caps.supportsPercentileStatistics === true,
    groups: stats && groupsOf(kind),
    orderGroups: caps.supportsOrderBy !== false,
    groupPages: caps.supportsPaginationOnAggregatedQueries === true,
    pages: caps.supportsPagination !== false,
  };
}

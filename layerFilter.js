// One owner of a layer's definitionExpression (section 73), shared by the parcel filter tool (filter.js) and the attribute
// table's "Filter map" (attributeTable.js), so neither overwrites the other. No DOM and no SDK imports: it works on any
// object with a definitionExpression (a FeatureLayer, or a stand-in in the tests).
//
// The SDK's own filter on the map is the layer's definitionExpression (the filter tool has always set it there, and
// everything that follows the filter reads it: the selection's pruning, the badges and the plan hatch, What's in this
// parcel, Print). A layer view filter would hide features from the map only, not from those queries, so the table's part
// goes into the same expression, kept as its own part:
//   tool   the filter tool's expression (the web map's own AND the user's filter), or, while the tool has set nothing,
//          the layer's expression when the owner was first made (the web map's own)
//   table  the attribute table's filters for that layer (its quick search and value filters), or null; with them, the
//          labels its chips show (section 78: the Filter block shows them as "Also filtered from the table:")
//   activity  the Requests tab's filters on the Citizen Requests layer (section 81: status, Mine only; the To-Do's in
//             section 76), or null
// definitionExpression = combinedWhere(tool, table, activity). Each part is set and cleared alone.
// Section 94: while the active feature is a request the activity part hides (opened from For you with the Requests
// filters on Closed, say), that one request is let through the activity part only (withActiveException): the filter
// tool's and the table's parts still apply. One exception at a time; the Requests list doesn't use it.

import { quote } from "./filterSql.js"; // the one SQL literal helper (security audit 2026-12-03, L2)

// Where clauses joined with AND, each in parentheses when there are several; empty parts skipped; null for none (a
// layer's definitionExpression with no filter is null, not "1=1").
export function combinedWhere(...parts) {
  const list = parts.filter((p) => typeof p === "string" && p.trim() !== "").map((p) => p.trim());
  if (!list.length) return null;
  return list.length === 1 ? list[0] : list.map((p) => `(${p})`).join(" AND ");
}

// The activity part with one feature let through: "(<activity where>) OR <field> = '<id>'" (quotes doubled). No activity
// part (nothing hides it), or no field or id: the part as it is.
export function withActiveException(activityWhere, field, id) {
  const where = typeof activityWhere === "string" && activityWhere.trim() ? activityWhere.trim() : null;
  if (!where || !field || id === null || id === undefined || String(id).trim() === "") return where;
  return `(${where}) OR ${field} = ${quote(id)}`;
}

// The Filter block's "Also filtered from the table:" section (section 78): shown while the layer has a table part, with
// the table's own chip labels. table: the part's where (or null); info: { labels }.
export function tablePartModel(table, info) {
  const visible = typeof table === "string" && table.trim() !== "";
  return { visible, chips: visible ? (info?.labels ?? []).filter((l) => typeof l === "string" && l.trim()).map((l) => l.trim()) : [] };
}

const owners = new WeakMap();
// every owner's changes, with the layer (section 88: the Filter block's "Also filtered" list and the Layers rows' Filter
// icon follow a table part set on a layer the block hasn't shown yet)
const anyListeners = new Set();
export function onAnyChange(fn) { anyListeners.add(fn); return () => anyListeners.delete(fn); }
// the layer's owner when one was made, else null (never makes one: reading it captures nothing)
export const ownerOf = (layer) => (layer ? owners.get(layer) ?? null : null);

// The owner of a layer's expression (made on first use, capturing the expression it finds as the web map's own).
export function layerFilter(layer) {
  if (!owners.has(layer)) owners.set(layer, makeOwner(layer));
  return owners.get(layer);
}

function makeOwner(layer) {
  const base = layer.definitionExpression ?? null;
  let tool, table = null, activity = null, tableInfo = null, exception = null; // tool undefined: the base; exception: { field, id }
  const listeners = new Set();
  const toolPart = () => (tool === undefined ? base : tool);
  const apply = (what) => {
    const next = combinedWhere(toolPart(), table, withActiveException(activity, exception?.field, exception?.id));
    if ((layer.definitionExpression ?? null) !== next) layer.definitionExpression = next;
    for (const fn of listeners) fn(what);
    for (const fn of anyListeners) fn(layer, what);
  };
  return {
    // the web map's own expression, as first found
    get base() { return base; },
    get tool() { return toolPart(); },
    get table() { return table; },
    get tableInfo() { return tableInfo; },
    get activity() { return activity; },
    // the filter tool's expression (its own combination with the web map's); null or undefined puts the base back
    setTool(where) { tool = where === null || where === undefined ? undefined : where; apply("tool"); },
    // the table's part, with the labels of the chips that make it (info: { labels }); null removes it
    setTable(where, info = null) {
      const next = typeof where === "string" && where.trim() ? where.trim() : null;
      const nextInfo = next ? { labels: [...(info?.labels ?? [])] } : null;
      if (next === table && JSON.stringify(nextInfo) === JSON.stringify(tableInfo)) return;
      table = next;
      tableInfo = nextInfo;
      apply("table");
    },
    // the Requests tab's part (sections 76, 81); null removes it
    setActivity(where) { const next = typeof where === "string" && where.trim() ? where.trim() : null; if (next === activity) return; activity = next; apply("activity"); },
    // the active request let through the activity part (section 94): { field, id }, or null to remove it
    setException(ex) {
      const next = ex?.field && ex?.id !== null && ex?.id !== undefined ? { field: ex.field, id: String(ex.id) } : null;
      if (JSON.stringify(next) === JSON.stringify(exception)) return;
      exception = next; apply("exception");
    },
    get exception() { return exception ? { ...exception } : null; },
    // the expression without the table's part (what the table's own queries start from: its where has its filters); the
    // Requests tab's part stays, so the table follows the filtered layer as it does the filter tool's
    withoutTable: () => combinedWhere(toolPart(), activity),
    // the whole expression, with a tool expression that isn't applied yet (the filter tool counts before it applies)
    full: (toolWhere = toolPart()) => combinedWhere(toolWhere, table, activity),
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

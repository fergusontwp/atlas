import { PLANS } from "./config.js";
import { quote } from "./filterSql.js";
import { encodeIds, featureLink, linkSourceOf, linksFromSelection, sourceLabel } from "./planLinks.js";

// The link sources on the map (section 64): which layer is parcels, developments or roads, the selection by those
// layers, and the IDs and labels of linked features. Shared by the georeferencing workspace (the "Linked to" row) and the
// Plans block ("Link to selection"). Road search's layer is set later (setRoadLayer), as it is found after setup.
//
// opts: { mapEl, parcel (the panel's parcel layer), selection (selection.js) }.
export function createLinkSources({ mapEl, parcel, selection }) {
  const L = PLANS.LINKS;
  let roadLayer = null;
  const parentTitle = (layer) => (layer?.parent && layer.parent.type === "group" ? layer.parent.title ?? "" : "");
  const keyOf = (layer) => (layer ? linkSourceOf({ isParcel: layer === parcel, title: layer.title, parentTitle: parentTitle(layer), roadTitle: roadLayer?.title ?? "" }) : null);
  const layerFor = (key) => (key === "parcels" ? parcel : mapEl.map?.allLayers?.find((l) => l.type === "feature" && keyOf(l) === key) ?? null);
  const fieldOf = (layer, name) => (layer?.fields ?? []).find((f) => f.name.toLowerCase() === String(name).toLowerCase())?.name ?? null;
  const source = (key) => L.SOURCES[key] ?? null;

  // the selection by layer, in the store's order: [{ layerKey, title, sourceKey, oids }]
  function selectionLayers() {
    const out = [];
    for (const [layerKey, oids] of selection?.store?.byLayer?.() ?? []) {
      const layer = selection.layerOf(layerKey);
      out.push({ layerKey, title: layer?.title ?? "", sourceKey: keyOf(layer), oids: oids.filter((o) => typeof o === "number") });
    }
    return out;
  }
  const activeKey = () => selection?.store?.activeItem?.()?.layerKey ?? null;

  // the fields a feature's ID and label are read from
  function outFields(layer, src) {
    const names = [src.idField, ...(src.nameFields ?? []), ...(src.road || src.parcelLayer ? [] : [src.labelField ?? layer.displayField])].filter(Boolean);
    return [...new Set(names.map((n) => fieldOf(layer, n)).filter(Boolean))];
  }
  // [{ id, label }] for features of a link layer by object id, in that order (a feature without an ID is left out)
  async function readFeatures(key, oids, { signal } = {}) {
    const layer = layerFor(key), src = source(key);
    if (!layer || !src || !oids?.length) return [];
    const { features } = await layer.queryFeatures({ objectIds: oids, outFields: [layer.objectIdField, ...outFields(layer, src)], returnGeometry: false }, { signal });
    const byOid = new Map(features.map((f) => [f.attributes[layer.objectIdField] ?? f.getObjectId?.(), f]));
    return oids.map((oid) => byOid.get(oid)).filter(Boolean)
      .map((f) => featureLink(f.attributes, src, { nameField: layer.displayField })).filter((x) => x.id);
  }
  // Map(id -> label) for stored IDs (a plan reopened): read by the ID field, chunks of MAP.QUERY_CHUNK. A GlobalID is
  // asked for in its braced form.
  async function labelsFor(key, ids, { signal } = {}) {
    const layer = layerFor(key), src = source(key), out = new Map();
    const idField = fieldOf(layer, src?.idField ?? "");
    if (!layer || !src || !idField || !ids?.length) return out;
    for (let i = 0; i < ids.length; i += PLANS.MAP.QUERY_CHUNK) {
      const part = ids.slice(i, i + PLANS.MAP.QUERY_CHUNK).map((id) => (src.gid ? `{${id}}` : id));
      const { features } = await layer.queryFeatures({ where: `${idField} IN (${part.map(quote).join(", ")})`, outFields: outFields(layer, src), returnGeometry: false }, { signal });
      for (const f of features) { const x = featureLink(f.attributes, src, { nameField: layer.displayField }); if (x.id) out.set(x.id, x.label); }
    }
    return out;
  }

  // The links the selection gives (the workspace: subject's layer; otherwise the active item's or the biggest link
  // layer), read: { sourceKey, items: [{ id, label }], ignoredText } or { reason }.
  async function fromSelection({ subjectLayer = null, signal } = {}) {
    const layers = selectionLayers();
    const subjectKey = subjectLayer ? selection?.keyOf?.(subjectLayer) ?? null : null;
    const res = linksFromSelection(layers, subjectLayer ? { subjectKey } : { activeKey: activeKey() });
    if (res.reason) return res;
    const items = await readFeatures(res.sourceKey, res.oids, { signal });
    const ignoredCount = res.ignored.reduce((n, x) => n + x.count, 0);
    return { sourceKey: res.sourceKey, items, ignored: res.ignored, ignoredCount };
  }

  // The value written for a list of linked items: { value, label, error } (value null with none).
  function encode(sourceKey, items) {
    const src = source(sourceKey);
    const enc = encodeIds(items.map((x) => x.id));
    return { value: enc.value, error: enc.error, label: enc.value ? sourceLabel(items.map((x) => x.label), src) : null };
  }

  return {
    keyOf, layerFor, source, selectionLayers, activeKey, readFeatures, labelsFor, fromSelection, encode,
    setRoadLayer(layer) { roadLayer = layer ?? null; },
    get roadLayer() { return roadLayer; },
  };
}

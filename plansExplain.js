import { GEOREF, PLANS } from "./config.js";
import { quote } from "./filterSql.js";
import { gidKey } from "./contactLogic.js";
import { decodeIds, looksLikeGlobalId, normalizeId } from "./planLinks.js";
import { groupWhere } from "./planGroup.js";
import { andWhere } from "./tableGridLogic.js";

// viewer.plansMap.explain(nameOrKey) (section 65): why a plan's linked features do or don't draw. It logs, for one plan
// (by its name, or its key "group:{…}" / "oid:12"): its records (group, piece, object id, source_layer), each record's raw
// source_id (length, whether every piece holds the same value), the decoded IDs, the query the map sends for them (the
// where clause, per chunk the IDs asked, returned and not returned), each returned feature (object id, ID, empty
// geometry, path or ring count, full and generalized length or area), and what the map drew for the plan. The found
// features are drawn as debug graphics (a thin cyan line or outline, labelled with the object id) until explain() is
// called again with no argument. Plan names and GlobalIDs only: no personal data.
//
// opts: { mapEl, plans (plansLayer.js), links (planLinkSources.js), linkData, drawnFor(sourceKey) -> the graphics the map
// drew for that source (planKey in attributes.plan_keys), describe(sourceKey, planKey) -> where that source's drawing layer
// sits, whether it shows and why, and the plan's dots (section 66) }.
export function createPlansExplain({ mapEl, plans, links, linkData = null, drawnFor = () => [], describe = () => null }) {
  const F = PLANS.FIELDS, M = PLANS.MAP;
  let debug = null;

  async function explain(which) {
    const [GraphicsLayer, Graphic, SpatialReference, lengthOperator, areaOperator, generalizeOperator, projectOperator] = await $arcgis.import([
      "@arcgis/core/layers/GraphicsLayer.js", "@arcgis/core/Graphic.js", "@arcgis/core/geometry/SpatialReference.js",
      "@arcgis/core/geometry/operators/lengthOperator.js", "@arcgis/core/geometry/operators/areaOperator.js",
      "@arcgis/core/geometry/operators/generalizeOperator.js", "@arcgis/core/geometry/operators/projectOperator.js",
    ]);
    if (!debug) { debug = new GraphicsLayer({ id: "atlas-plans-explain", title: "Plans explain (debug)", listMode: "hide" }); mapEl.map.add(debug); }
    debug.removeAll();
    if (which === undefined || which === null || which === "") { console.log("Plans explain: debug graphics cleared."); return null; }
    const state = await plans.ensure();
    const layer = state.layer;
    if (!layer) { console.warn("Plans explain: the Plans layer isn't loaded."); return null; }
    const oid = layer.objectIdField;
    const w = String(which);
    const where = w.startsWith("group:") ? groupWhere(F, w.slice(6)) : w.startsWith("oid:") ? `${oid} = ${Number(w.slice(4))}` : `${F.NAME} = ${quote(w)}`;
    const { features: recs } = await layer.queryFeatures({ where, outFields: ["*"], returnGeometry: false });
    const out = { plan: w, records: [], sourceIds: {}, ids: [], query: [], features: [], drawn: [] };
    if (!recs.length) { console.warn(`Plans explain: no plan record for "${w}" (${where}).`); return out; }
    // a name can match several plans: keep the first record's group
    const gid = F.GROUP_ID ? recs[0].attributes[F.GROUP_ID] : null;
    const records = gid ? recs.filter((r) => r.attributes[F.GROUP_ID] === gid) : recs.slice(0, 1);
    const key = gid ? `group:${gid}` : `oid:${records[0].attributes[oid]}`;
    out.key = key;
    out.records = records.map((r) => ({ objectId: r.attributes[oid], group: r.attributes[F.GROUP_ID] ?? null, piece: r.attributes[F.PIECE_NO] ?? null, sourceLayer: r.attributes[F.SOURCE_LAYER] ?? null, status: r.attributes[F.STATUS] ?? null }));
    const raws = records.map((r) => String(r.attributes[F.SOURCE_ID] ?? ""));
    out.sourceIds = { lengths: raws.map((s) => s.length), allPiecesSame: raws.every((s) => s === raws[0]) };
    const sourceKey = records[0].attributes[F.SOURCE_LAYER];
    const src = links.source(sourceKey);
    out.ids = decodeIds(raws[0]).map((id) => normalizeId(id, src));
    console.group(`Plans explain: ${records[0].attributes[F.NAME]} (${key})`);
    console.log("records:", out.records);
    console.log("source_id lengths per record:", out.sourceIds.lengths, "same on every piece:", out.sourceIds.allPiecesSame);
    console.log(`decoded IDs (${out.ids.length}):`, out.ids);
    if (src && !src.gid && out.ids.some(looksLikeGlobalId)) console.warn(`relink: these IDs are GlobalIDs, but ${sourceKey} link by ${src.idField} now; select the feature and use Link to selection.`);
    // the map's own query for these IDs, chunk by chunk, with the source layer's filter
    const flayer = src ? links.layerFor(sourceKey) : null;
    const field = (flayer?.fields ?? []).find((f) => f.name.toLowerCase() === String(src?.idField).toLowerCase())?.name;
    if (!flayer || !field) {
      console.warn(`no ${sourceKey ?? "link"} layer (or no ${src?.idField} field) on the map`);
    } else {
      if (!projectOperator.isLoaded()) await projectOperator.load();
      const workSR = new SpatialReference({ wkid: GEOREF.WORKING_WKID });
      const own = flayer.definitionExpression || null;
      for (let i = 0; i < out.ids.length; i += M.QUERY_CHUNK) {
        const asked = out.ids.slice(i, i + M.QUERY_CHUNK);
        const clause = andWhere(`${field} IN (${asked.map((id) => quote(src.gid ? `{${id}}` : id)).join(", ")})`, own);
        let fs = [], error = null;
        try { ({ features: fs } = await flayer.queryFeatures({ where: clause, outFields: [flayer.objectIdField, field], returnGeometry: true, outSpatialReference: workSR })); } catch (err) { error = err?.message ?? String(err); }
        const got = fs.map((f) => (src.gid ? gidKey(f.attributes[field]) : String(f.attributes[field])));
        const chunk = { where: clause, asked: asked.length, returned: got.length, notReturned: asked.filter((id) => !got.includes(id)), error };
        out.query.push(chunk);
        console.log(`chunk ${i / M.QUERY_CHUNK + 1}: asked ${chunk.asked}, returned ${chunk.returned}${chunk.notReturned.length ? `, NOT returned: ${chunk.notReturned.join(", ")}` : ""}${error ? `, error: ${error}` : ""}`, clause);
        for (const f of fs) {
          const g = f.geometry;
          const parts = g?.paths ?? g?.rings ?? [];
          const empty = !g || !parts.length || parts.every((p) => p.length < 2);
          const line = g?.type === "polyline";
          const gen = g && !empty ? generalizeOperator.execute(g, M.GENERALIZE_FT) : null;
          const measure = (x) => (!x ? 0 : line ? lengthOperator.execute(x) : Math.abs(areaOperator.execute(x)));
          const row = { objectId: f.attributes[flayer.objectIdField], id: src.gid ? gidKey(f.attributes[field]) : f.attributes[field], empty, parts: parts.length,
            full: Math.round(measure(empty ? null : g)), generalized: Math.round(measure(gen)), unit: line ? "ft" : "sq ft" };
          out.features.push(row);
          if (!empty) {
            const v = projectOperator.execute(g, mapEl.view.spatialReference);
            debug.add(new Graphic({ geometry: v, symbol: line ? { type: "simple-line", color: [0, 220, 255, 1], width: 1.5 } : { type: "simple-fill", color: [0, 0, 0, 0], outline: { color: [0, 220, 255, 1], width: 1.5 } } }));
            const at = line ? v.getPoint(0, Math.floor(v.paths[0].length / 2)) : v.extent.center;
            debug.add(new Graphic({ geometry: at, symbol: { type: "text", text: String(row.objectId), color: [0, 120, 160, 1], haloColor: [255, 255, 255, 1], haloSize: 1.5, font: { size: 9, weight: "bold" } } }));
          }
        }
      }
      console.table(out.features);
    }
    // what the map drew for this plan
    const graphics = drawnFor(sourceKey).filter((g) => String(g.attributes?.plan_keys ?? "").split("\n").includes(key));
    out.drawn = graphics.map((g) => {
      const x = g.geometry, line = x?.type === "polyline";
      return { fid: g.attributes?.fid, parts: (x?.paths ?? x?.rings ?? []).length, size: x ? Math.round(line ? lengthOperator.execute(projectOperator.execute(x, new SpatialReference({ wkid: GEOREF.WORKING_WKID }))) : 0) : 0 };
    });
    console.log(`drawn graphics (${out.drawn.length}):`, out.drawn);
    out.layer = describe(sourceKey, key);
    if (out.layer) console.log("drawing layer (place, visibility, dots):", out.layer);
    console.groupEnd();
    return out;
  }
  return explain;
}

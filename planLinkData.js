import { perf } from "./perf.js";
import { GEOREF, PLANS } from "./config.js";
import { collectPlans } from "./planGroup.js";
import { planLinks, plansToRelink } from "./planLinks.js";
import { quote } from "./filterSql.js";
import { queryPaged } from "./plansQuery.js";

// The plans' links, read once and kept for the session (sections 64 and 65): every linked plan that isn't superseded, with
// its pieces, footprint and links (a road plan lights exactly its linked segments: no axis, section 65). The Plans map
// layer and Zoom read it; it is built when first needed and again after any plan save, edit, link change or delete
// (plans.version).
//
// opts: { plans (plansLayer.js), links (planLinkSources.js) }. get() -> Promise of data:
//   { plans: Map(key -> plan), built, unlinked }   plan: collectPlans' plan plus { key, sourceKey, ids, label }
// keyOf(plan) is the same key (group:<id> or oid:<n>) for any plan from a list.
export const planKey = (plan, F = PLANS.FIELDS) => {
  const gid = F.GROUP_ID ? plan?.attributes?.[F.GROUP_ID] : null;
  return gid ? `group:${gid}` : `oid:${plan?.objectId}`;
};

export function createPlanLinkData({ plans }) {
  const F = PLANS.FIELDS;
  let cached = null, building = null, version = -1, relinkTold = false;
  const listeners = new Set();

  // timed and tagged for the performance measurer (section 67; nothing while it is off)
  function build() { return perf.tag("plan-links", () => perf.time("plan-links:build", () => buildNow())); }
  async function buildNow() {
    const signal = undefined;
    const [SpatialReference, unionOperator] = await $arcgis.import(["@arcgis/core/geometry/SpatialReference.js", "@arcgis/core/geometry/operators/unionOperator.js"]);
    const state = await plans.ensure();
    const layer = state.layer;
    const data = { plans: new Map(), built: Date.now(), unlinked: null };
    if (state.status !== "ready" || !layer || !state.links) return data;
    const workSR = new SpatialReference({ wkid: GEOREF.WORKING_WKID });
    // every linked record that isn't superseded (a plan's pieces carry the same links, so groups come whole)
    const where = `${F.SOURCE_LAYER} IS NOT NULL AND (${F.STATUS} IS NULL OR ${F.STATUS} <> ${quote("superseded")})`;
    const { features } = await queryPaged(layer, { where, outFields: ["*"], returnGeometry: true, outSpatialReference: workSR }, { max: PLANS.BLOCK.READ_MAX, signal });
    const records = features.map((f) => ({ objectId: f.attributes[layer.objectIdField], attributes: f.attributes, geometry: f.geometry }));
    const list = collectPlans(records, F, { union: (gs) => unionOperator.executeMany(gs), cover: () => ({ group: "on", detail: "" }) });
    for (const p of list) {
      const l = planLinks(p.attributes, F);
      if (!l.sourceKey) continue;
      data.plans.set(planKey(p), { ...p, key: planKey(p), sourceKey: l.sourceKey, ids: l.ids, label: l.label });
    }
    // links stored as GlobalIDs on a source that now links by another field (developments by NAME): listed once a session
    if (!relinkTold) {
      relinkTold = true;
      const stale = plansToRelink([...data.plans.values()].map((p) => ({ sourceKey: p.sourceKey, ids: p.ids, name: p.attributes?.[F.NAME] })));
      for (const [key, names] of stale) console.warn(PLANS.LINKS.TEXT.RELINK(key, names));
    }

    // the plans without links (the backfill still to do), counted by plan
    try {
      const { features: rest } = await layer.queryFeatures({ where: `${F.SOURCE_LAYER} IS NULL AND (${F.STATUS} IS NULL OR ${F.STATUS} <> ${quote("superseded")})`, outFields: [layer.objectIdField, ...(F.GROUP_ID && layer.fieldsIndex?.has(F.GROUP_ID) ? [F.GROUP_ID] : [])], returnGeometry: false });
      data.unlinked = new Set(rest.map((f) => (F.GROUP_ID && f.attributes[F.GROUP_ID]) || `oid:${f.attributes[layer.objectIdField]}`)).size;
    } catch { data.unlinked = null; }
    return data;
  }

  return {
    // the data, built when first asked and again after plans change; a build in flight is shared (so it isn't aborted
    // with one caller)
    async get() {
      const v = plans.state.version ?? 0;
      if (cached && version === v) return cached;
      if (!building) {
        const asked = v;
        building = build().then((d) => { cached = d; version = asked; listeners.forEach((cb) => cb(d)); return d; }).finally(() => { building = null; });
      }
      return building;
    },
    get data() { return cached; },
    invalidate() { version = -1; },
    onBuilt: (cb) => listeners.add(cb),
  };
}

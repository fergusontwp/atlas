// The notes layer behind a small interface, so the Notes UI and its tests can use an in-memory fake (like plansStore.js).
//   count(target, status, { signal })        -> number            notes for the target with that status (null: any)
//   page(target, { status, start, num, signal }) -> { notes, more }  newest first; notes as notesLogic.noteFrom makes
//                                                                  them; more: older ones exist. With the activity
//                                                                  log's event_date, newest first by event date (else
//                                                                  the creation date), sorted in the app (below)
//   add({ attributes, point: [x, y], wkid }) -> { objectId }      one new note (the server sets the author and time)
//   retract(objectId)                        -> void              status set to retracted (an update, never a delete)
//   followups({ assignee, signal })          -> { entries, closings }  the contact log's follow-ups: active entries with
//                                                                  a due day (assigned to `assignee`, ignoring case, or
//                                                                  all when null) and the active entries that close
//                                                                  any of them (followup_of). Volumes are small.
//   attachmentsOf(objectIds, { signal })    -> { [objectId]: [{ id, name, contentType, size, url }] }  the files on these
//                                                                  entries (section 55), one query for all of them
//   fetchAttachment(file, { signal })        -> Blob              a file's bytes (the layer is private: through the SDK
//                                                                  request, which adds the sign-in)
//   attach(objectId, file)                   -> { id }            adds one file to an entry; throws on failure
// Email codes (section 96; entryCodes.js uses them; only where the layer has entry_code, `codes` true):
//   codeTaken(code)                          -> boolean           an entry has this code
//   codesTaken(codes)                        -> Set of the codes among them that entries have
//   globalIdsOf(objectIds)                   -> { [objectId]: GlobalID }
//   setCodes([{ objectId, code }])           -> void              one update for all of them
//   byCode(code)                             -> entry or null     (?entry=E-…)
//   codeRows()                               -> [{ objectId, globalId, code, created }]  entries sharing a code
//                                                                  (one statistics query) or, unless retracted, with none
// retract(objectId) also writes retracted_date (now) where the layer has it.
// Every entry also carries contactLogic.contactFrom's parts (globalId, contact, followup, source).
// Nothing here ever deletes a note or a file.
import { NOTES } from "./config.js";
import { noteFrom, notesWhere } from "./notesLogic.js";
import { entryOf, sortEntries } from "./activityLogic.js";
import { allOpenWhere, closingsWhere, contactFrom, createsFollowup, followupLatLon, gidKey, mineWhere, withFollowupLatLon } from "./contactLogic.js";
import { entryWhere } from "./entryLink.js";
import { codeWhere } from "./emailCode.js";
import { quote } from "./filterSql.js";
import { previewTargets } from "./mapPreview.js";
import { MAP_PREVIEW } from "./config.js";

// Every notes field name, the CONTACT and FOLLOWUP groups included.
export const noteFieldNames = (F = NOTES.FIELDS) => Object.values(F).flatMap((v) => (v && typeof v === "object" ? Object.values(v) : [v]));
// The most follow-ups (or closing entries) read at once.
const FOLLOWUPS_MAX = 2000;

// ---- the in-memory fake (also used by the tests). It plays editor tracking: the creator is `user` and the dates come
// from `clock` (default: one step per edit, so the order is certain). faults: { count, page, add, retract } -> true
// (always fails) or a function deciding per call.
export const FAKE_EDIT_FIELDS = { creatorField: "Creator", creationDateField: "CreationDate", editorField: "Editor", editDateField: "EditDate" };

// Files kept in memory, for the fake below and the browser harness: attachmentsOf, fetchAttachment, attach as the real
// store has them. faults: { attachments, fetch, attach } as for the store.
export function createMemoryAttachments({ faults = {} } = {}) {
  const files = new Map(); // objectId -> [{ id, name, contentType, size, url, blob }]
  let next = 1;
  const fail = (what, arg) => {
    const f = faults[what];
    if (f && (typeof f === "function" ? f(arg) : true)) throw new Error(`${what} failed (fake)`);
  };
  const info = ({ blob, ...rest }) => ({ ...rest });
  return {
    files,
    async attachmentsOf(objectIds) {
      fail("attachments", objectIds);
      const out = {};
      for (const oid of objectIds ?? []) if (files.get(oid)?.length) out[oid] = files.get(oid).map(info);
      return out;
    },
    async fetchAttachment(file) {
      fail("fetch", file);
      for (const list of files.values()) {
        const found = list.find((f) => f.id === file?.id);
        if (found) return found.blob;
      }
      throw new Error(`no file ${file?.id} (fake)`);
    },
    async attach(objectId, file) {
      fail("attach", { objectId, file });
      const id = next++;
      const list = files.get(objectId) ?? [];
      list.push({ id, name: file.name, contentType: file.type || "application/octet-stream", size: file.size, url: `memory:${objectId}/${id}`, blob: file });
      files.set(objectId, list);
      return { id };
    },
  };
}

export function createMemoryNotesStore({ user = "tester", clock = null, faults = {}, cfg = NOTES } = {}) {
  const F = cfg.FIELDS, E = FAKE_EDIT_FIELDS, U = F.FOLLOWUP;
  const toEntry = (a) => ({ ...entryOf(noteFrom(a, "OBJECTID", E, F), cfg), ...contactFrom(a, F, "GlobalID") });
  const records = new Map();
  let next = 1, tick = 0;
  const now = () => (clock ? clock() : ++tick * 1000);
  const fail = (what, arg) => {
    const f = faults[what];
    if (f && (typeof f === "function" ? f(arg) : true)) throw new Error(`${what} failed (fake)`);
  };
  const matches = (a, target, status) => a[F.SOURCE_LAYER] === target.layerKey && a[F.SOURCE_ID] === target.idValue && (!status || a[F.STATUS] === status);
  async function addOne({ attributes, point, wkid }) {
    fail("add", attributes);
    const objectId = next++;
    const t = now();
    const GlobalID = `{00000000-0000-4000-8000-${String(objectId).padStart(12, "0")}}`;
    records.set(objectId, {
      attributes: { ...attributes, OBJECTID: objectId, GlobalID, [E.creatorField]: user, [E.creationDateField]: t, [E.editorField]: user, [E.editDateField]: t },
      point, wkid,
    });
    return { objectId };
  }
  const store = {
    ...createMemoryAttachments({ faults }),
    records, edit: E, oidField: "OBJECTID",
    get user() { return user; },
    set user(u) { user = u; },
    async count(target, status = null) {
      fail("count", target);
      return [...records.values()].filter((r) => matches(r.attributes, target, status)).length;
    },
    async page(target, { status = null, start = 0, num = cfg.PAGE_SIZE } = {}) {
      fail("page", target);
      const all = sortEntries([...records.values()].filter((r) => matches(r.attributes, target, status)).map((r) => toEntry(r.attributes)));
      return { notes: all.slice(start, start + num), more: all.length > start + num };
    },
    async entry(gid) {
      fail("entry", gid);
      const a = [...records.values()].map((r) => r.attributes).find((x) => gidKey(x.GlobalID) === gidKey(gid));
      return a ? toEntry(a) : null;
    },
    async followups({ assignee = null } = {}) {
      fail("followups", assignee);
      const active = (a) => a[F.STATUS] === cfg.STATUS.ACTIVE;
      const rows = [...records.values()].map((r) => r.attributes);
      const entries = rows.filter((a) => active(a) && Number.isFinite(a[U.DUE]) && (assignee === null || String(a[U.TO] ?? "").toLowerCase() === String(assignee).toLowerCase())).map(toEntry);
      const keys = new Set(entries.map((e) => gidKey(e.globalId)));
      const closings = rows.filter((a) => active(a) && keys.has(gidKey(a[U.OF]))).map(toEntry);
      return { entries, closings };
    },
    add: (r) => addOne(r),
    // an entry's point (section 83: a due date change from For you is added where its follow-up is)
    async pointOf(objectId) {
      const r = records.get(objectId);
      return r ? { point: r.point, wkid: r.wkid } : null;
    },
    // several adds and updates at once, all or none (section 83): the fake checks every one first
    async edits({ adds = [], updates = [] } = {}) {
      fail("edits", { adds, updates });
      for (const u of updates) if (!records.has(u[this.oidField])) throw new Error(`no note ${u[this.oidField]} (fake)`);
      const objectIds = [];
      for (const a of adds) objectIds.push((await addOne(a)).objectId); // not this.add: a wrapper (entryCodes) sees the edit once
      for (const u of updates) Object.assign(records.get(u[this.oidField]).attributes, u, { [E.editorField]: user, [E.editDateField]: now() });
      return { objectIds };
    },
    async retract(objectId) {
      fail("retract", objectId);
      const r = records.get(objectId);
      if (!r) throw new Error(`no note ${objectId} (fake)`);
      const t = now();
      Object.assign(r.attributes, { [F.STATUS]: cfg.STATUS.RETRACTED, ...(F.RETRACTED_DATE ? { [F.RETRACTED_DATE]: t } : {}), [E.editorField]: user, [E.editDateField]: t });
    },
    // the active email entries on these features (section 96's New email marker): [{ layerKey, idValue }]
    async emailsOn(sources) {
      const keys = new Set((sources ?? []).map((x) => `${x.layerKey}\n${x.idValue}`));
      return [...records.values()].map((r) => r.attributes).filter((a) => a[F.ENTRY_TYPE] === cfg.ENTRY_TYPES.EMAIL && a[F.STATUS] === cfg.STATUS.ACTIVE && keys.has(`${a[F.SOURCE_LAYER]}\n${a[F.SOURCE_ID]}`)).map(toEntry);
    },
    codes: !!F.ENTRY_CODE,
    async codeTaken(code) {
      fail("codeTaken", code);
      return [...records.values()].some((r) => r.attributes[F.ENTRY_CODE] === code);
    },
    async codesTaken(codes) {
      fail("codesTaken", codes);
      const all = new Set([...records.values()].map((r) => r.attributes[F.ENTRY_CODE]));
      return new Set(codes.filter((c) => all.has(c)));
    },
    async globalIdsOf(objectIds) {
      return Object.fromEntries((objectIds ?? []).filter((id) => records.has(id)).map((id) => [id, records.get(id).attributes.GlobalID]));
    },
    async setCodes(list) {
      fail("setCodes", list);
      for (const { objectId, code } of list ?? []) if (records.has(objectId)) records.get(objectId).attributes[F.ENTRY_CODE] = code;
    },
    async byCode(code) {
      const a = [...records.values()].map((r) => r.attributes).find((x) => x[F.ENTRY_CODE] === code);
      return a ? toEntry(a) : null;
    },
    async codeRows() {
      fail("codeRows");
      const rows = [...records.values()].map((r) => r.attributes);
      const n = new Map();
      for (const a of rows) if (a[F.ENTRY_CODE]) n.set(a[F.ENTRY_CODE], (n.get(a[F.ENTRY_CODE]) ?? 0) + 1);
      return rows.filter((a) => (a[F.ENTRY_CODE] ? n.get(a[F.ENTRY_CODE]) > 1 : a[F.STATUS] !== cfg.STATUS.RETRACTED))
        .map((a) => ({ objectId: a.OBJECTID, globalId: a.GlobalID, code: a[F.ENTRY_CODE] ?? null, created: a[E.creationDateField] }));
    },
  };
  return store;
}

// ---- the real one, on the SDK FeatureLayer (never on the map). edit: the layer's editor tracking field names
// (notesLogic.checkNotesLayer). Counts and pages are service queries with an explicit where (notesLogic.notesWhere).
// With event_date, a page can't be ordered by the service (old rows have none, and where nulls sort is the database's
// choice), so a feature's entries are read whole, up to ACTIVITY.TIMELINE_MAX, in chunks the service allows, and sorted
// here (activityLogic.sortEntries): a feature's log is short.

export async function createLayerNotesStore(layer, edit, cfg = NOTES) {
  const [Graphic, Point, SpatialReference, esriRequest] = await $arcgis.import([
    "@arcgis/core/Graphic.js", "@arcgis/core/geometry/Point.js", "@arcgis/core/geometry/SpatialReference.js", "@arcgis/core/request.js",
  ]);
  const F = cfg.FIELDS;
  const oidField = layer.objectIdField;
  const gidField = layer.globalIdField || null;
  // only fields the layer has: an optional one (note_url, the contact log's) may be missing, and asking for it would
  // fail the query
  const has = (name) => !layer.fieldsIndex?.has || layer.fieldsIndex.has(name);
  // followup_to_email is written, never read back (section 57: never shown or logged)
  const outFields = [...new Set([oidField, gidField, ...noteFieldNames(F), ...Object.values(edit).filter(Boolean)])].filter((n) => n && has(n) && n !== F.FOLLOWUP.TO_EMAIL && n !== F.FOLLOWUP.FROM_EMAIL);
  // one applyEdits for adds and updates, all or none; with { image, targets } (section 93) the adds get client GlobalIDs
  // and the image goes in as addAttachments on the targets (globalIdUsed: the SDK then needs every feature's GlobalID)
  // followup_lat / followup_lon (section 94): on every entry that creates a follow-up (createsFollowup), its own point
  // (the request point, or the feature's inside point: notesLogic.anchorPoint) in WGS84 degrees, so a group's members
  // get the same values. Only when the layer has both as Double fields (contactLogic.checkContactFields says so once).
  const latLonOn = [F.FOLLOWUP.LAT, F.FOLLOWUP.LON].every((n) => n && layer.fieldsIndex?.get?.(n) && ["double", "single"].includes(layer.fieldsIndex.get(n).type));
  async function withLatLon(adds) {
    if (!latLonOn || !adds.some((a) => createsFollowup(a.attributes, cfg))) return adds;
    const [projectOperator] = await $arcgis.import(["@arcgis/core/geometry/operators/projectOperator.js"]);
    if (!projectOperator.isLoaded()) await projectOperator.load();
    const wgs84 = new SpatialReference({ wkid: 4326 });
    const at = new Map();
    return adds.map((a) => {
      if (!createsFollowup(a.attributes, cfg)) return a;
      const key = `${a.wkid}:${a.point[0]}:${a.point[1]}`;
      if (!at.has(key)) {
        let p = null;
        try { p = projectOperator.execute(new Point({ x: a.point[0], y: a.point[1], spatialReference: new SpatialReference({ wkid: a.wkid }) }), wgs84); } catch { p = null; }
        at.set(key, followupLatLon(p));
      }
      return { ...a, attributes: withFollowupLatLon(a.attributes, at.get(key), cfg) };
    });
  }
  async function save(adds, updates, { image = null, targets = [] } = {}) {
    adds = await withLatLon(adds);
    const guid = () => `{${crypto.randomUUID().toUpperCase()}}`;
    const ids = image ? adds.map(() => guid()) : [];
    const addFeatures = adds.map(({ attributes, point: [x, y], wkid }, i) => new Graphic({ attributes: image ? { ...attributes, [gidField]: ids[i] } : attributes, geometry: new Point({ x, y, spatialReference: new SpatialReference({ wkid }) }) }));
    const updateFeatures = updates.map((attributes) => new Graphic({ attributes }));
    const addAttachments = image ? targets.map((i) => ({ feature: { globalId: ids[i] }, attachment: { globalId: guid(), name: MAP_PREVIEW.ATTACHMENT_NAME, contentType: MAP_PREVIEW.CONTENT_TYPE, data: image } })) : [];
    // the option only where the layer takes it: the SDK refuses it otherwise (and such a layer is all or none anyway)
    const rollback = layer.capabilities?.editing?.supportsRollbackOnFailure ? { rollbackOnFailureEnabled: true } : {};
    const res = await layer.applyEdits({ ...(addFeatures.length ? { addFeatures } : {}), ...(updateFeatures.length ? { updateFeatures } : {}), ...(addAttachments.length ? { addAttachments } : {}) },
      { ...rollback, ...(image ? { globalIdUsed: true } : {}) });
    const all = [...(res.addFeatureResults ?? []), ...(res.updateFeatureResults ?? [])];
    if (all.length !== addFeatures.length + updateFeatures.length) throw new Error("Saving the entries: the layer returned too few results.");
    const bad = all.find((r) => r?.error);
    if (bad) throw new Error(`Saving the entries: ${why(bad)}`);
    // the entries are saved; a refused image is only a console line (no personal data)
    if ((res.addAttachmentResults ?? []).some((r) => r?.error)) console.warn("Map preview: the entry was saved; its image was refused.");
    return { objectIds: (res.addFeatureResults ?? []).map((r) => r.objectId) };
  }
  const toEntry = (a) => ({ ...entryOf(noteFrom(a, oidField, edit, F), cfg), ...contactFrom(a, F, gidField) });
  // every row of a where clause, in the chunks the service allows, up to `max`
  async function readAll(where, max, signal) {
    const chunk = Math.min(layer.capabilities?.query?.maxRecordCount || 1000, max);
    const rows = [];
    while (rows.length < max) {
      const { features, exceededTransferLimit } = await layer.queryFeatures({
        where, outFields, returnGeometry: false, orderByFields: [`${edit.creationDateField} DESC`, `${oidField} DESC`], start: rows.length, num: chunk,
      }, { signal });
      rows.push(...features);
      if (!features.length || (features.length < chunk && !exceededTransferLimit)) break;
    }
    return rows.slice(0, max);
  }
  const why = (r) => r.error?.message ?? r.error?.description ?? r.error?.name ?? "the layer refused it";
  const one = (results, what) => {
    const r = results?.[0];
    if (!r) throw new Error(`${what}: the layer returned no result.`);
    if (r.error) throw new Error(`${what}: ${why(r)}`);
    return r;
  };
  return {
    edit, oidField,
    count: (target, status = null, { signal } = {}) => layer.queryFeatureCount({ where: notesWhere(target, status, F) }, { signal }),
    async page(target, { status = null, start = 0, num = cfg.PAGE_SIZE, signal } = {}) {
      if (has(F.EVENT_DATE)) {
        const rows = await readAll(notesWhere(target, status, F), cfg.ACTIVITY.TIMELINE_MAX, signal);
        const all = sortEntries(rows.map((f) => toEntry(f.attributes)));
        return { notes: all.slice(start, start + num), more: all.length > start + num };
      }
      // one more than asked, to know whether older notes exist
      const { features } = await layer.queryFeatures({
        where: notesWhere(target, status, F), outFields, returnGeometry: false,
        orderByFields: [`${edit.creationDateField} DESC`, `${oidField} DESC`], start, num: num + 1,
      }, { signal });
      return { notes: features.slice(0, num).map((f) => ({ ...noteFrom(f.attributes, oidField, edit, F), ...contactFrom(f.attributes, F, gidField) })), more: features.length > num };
    },
    // one entry by GlobalID, whatever its status (?entry=, section 57), or null
    async entry(gid, { signal } = {}) {
      if (!gidField) return null;
      const { features } = await layer.queryFeatures({ where: entryWhere(gid, gidField), outFields, returnGeometry: false, num: 1 }, { signal });
      return features[0] ? toEntry(features[0].attributes) : null;
    },
    async followups({ assignee = null, signal } = {}) {
      const rows = await readAll(assignee === null ? allOpenWhere(F, cfg) : mineWhere(assignee, F, cfg), FOLLOWUPS_MAX, signal);
      const entries = rows.map((f) => toEntry(f.attributes));
      const ids = entries.map((e) => e.globalId).filter(Boolean);
      const closings = [];
      for (let i = 0; i < ids.length; i += 100) {
        const found = await readAll(closingsWhere(ids.slice(i, i + 100), F, cfg), FOLLOWUPS_MAX, signal);
        closings.push(...found.map((f) => toEntry(f.attributes)));
      }
      return { entries, closings };
    },
    async add({ attributes, point: [x, y], wkid }) {
      const geometry = new Point({ x, y, spatialReference: new SpatialReference({ wkid }) });
      const res = await layer.applyEdits({ addFeatures: [new Graphic({ attributes, geometry })] });
      return { objectId: one(res.addFeatureResults, "Adding the note").objectId };
    },
    // An entry's point as { point: [x, y], wkid } (section 83: a due date change made from For you is added at its
    // follow-up's point), or null.
    async pointOf(objectId) {
      const { features } = await layer.queryFeatures({ objectIds: [objectId], outFields: [oidField], returnGeometry: true });
      const g = features[0]?.geometry;
      return g ? { point: [g.x, g.y], wkid: g.spatialReference?.wkid ?? null } : null;
    },
    // Several adds ({ attributes, point: [x, y], wkid }) and attribute updates (each with the object id) in one
    // applyEdits, all or none (section 83: a forward to several people, a group's closings, a due date change).
    // rollbackOnFailureEnabled (EditOptions, 5.0+): the service applies the edits only if all succeed. It is passed only
    // when capabilities.editing.supportsRollbackOnFailure is true: the SDK refuses it otherwise, and the docs say such a
    // layer always works all or none. Any refused edit throws.
    // Resolves to { objectIds } of the adds, in order.
    // image (section 93): the map preview Blob for the adds that create a follow-up for someone outside the
    // organization (previewTargets: followup_external 1). Where the layer takes client GlobalIDs (REST
    // supportsApplyEditsWithGlobalIds, the SDK's capabilities.editing.supportsGlobalId) the image goes in this same
    // applyEdits (addAttachments, globalIdUsed); if that edit fails, the entries are saved again without it. Otherwise
    // the entries are added first and the image attached to each after (addAttachment), and a failed attach is only
    // a console line. The image never stops the save.
    async edits({ adds = [], updates = [], image = null } = {}) {
      if (!adds.length && !updates.length) return { objectIds: [] };
      const targets = image ? previewTargets(adds.map((a) => a.attributes), F.FOLLOWUP.EXTERNAL) : [];
      const sameEdit = targets.length && gidField && layer.capabilities?.editing?.supportsGlobalId && updates.every((u) => u[gidField]);
      if (sameEdit) {
        try { return await save(adds, updates, { image, targets }); }
        catch (err) { console.warn("Map preview: saved without the image (the edit with it was refused)."); } // no personal data
      }
      const out = await save(adds, updates);
      if (targets.length && !sameEdit) {
        for (const i of targets) {
          try { await this.attach(out.objectIds[i], new File([image], MAP_PREVIEW.ATTACHMENT_NAME, { type: MAP_PREVIEW.CONTENT_TYPE })); }
          catch { console.warn("Map preview: the entry was saved; its image couldn't be attached."); }
        }
      }
      return out;
    },
    async retract(objectId) {
      const when = F.RETRACTED_DATE && has(F.RETRACTED_DATE) ? { [F.RETRACTED_DATE]: Date.now() } : {};
      const res = await layer.applyEdits({ updateFeatures: [new Graphic({ attributes: { [oidField]: objectId, [F.STATUS]: cfg.STATUS.RETRACTED, ...when } })] });
      one(res.updateFeatureResults, "Retracting the note");
    },
    // the active email entries on these features (section 96's New email marker): [{ layerKey, idValue }], 50 per query
    async emailsOn(sources, { signal } = {}) {
      if (!has(F.ENTRY_TYPE)) return [];
      const list = [...new Map((sources ?? []).map((x) => [`${x.layerKey}\n${x.idValue}`, x])).values()];
      const out = [];
      for (let i = 0; i < list.length; i += 50) {
        const any = list.slice(i, i + 50).map((x) => `(${F.SOURCE_LAYER} = ${quote(x.layerKey)} AND ${F.SOURCE_ID} = ${quote(String(x.idValue))})`).join(" OR ");
        const where = `${F.ENTRY_TYPE} = ${quote(cfg.ENTRY_TYPES.EMAIL)} AND ${F.STATUS} = ${quote(cfg.STATUS.ACTIVE)} AND (${any})`;
        out.push(...(await readAll(where, FOLLOWUPS_MAX, signal)).map((f) => toEntry(f.attributes)));
      }
      return out;
    },
    // ---- email codes (section 96)
    codes: !!(F.ENTRY_CODE && has(F.ENTRY_CODE) && gidField),
    codeTaken: async (code, { signal } = {}) => (await layer.queryFeatureCount({ where: codeWhere(code, F.ENTRY_CODE) }, { signal })) > 0,
    async codesTaken(codes) {
      const C = F.ENTRY_CODE, taken = new Set();
      for (let i = 0; i < codes.length; i += 100) {
        const { features } = await layer.queryFeatures({ where: `${C} IN (${codes.slice(i, i + 100).map((c) => quote(c)).join(", ")})`, outFields: [C], returnGeometry: false });
        for (const f of features) taken.add(f.attributes[C]);
      }
      return taken;
    },
    async globalIdsOf(objectIds) {
      const ids = (objectIds ?? []).filter(Number.isFinite);
      if (!ids.length || !gidField) return {};
      const { features } = await layer.queryFeatures({ objectIds: ids, outFields: [oidField, gidField], returnGeometry: false });
      return Object.fromEntries(features.map((f) => [f.attributes[oidField], f.attributes[gidField]]));
    },
    async setCodes(list) {
      if (!list?.length) return;
      const res = await layer.applyEdits({ updateFeatures: list.map(({ objectId, code }) => new Graphic({ attributes: { [oidField]: objectId, [F.ENTRY_CODE]: code } })) });
      const bad = (res.updateFeatureResults ?? []).find((r) => r?.error);
      if (bad) throw new Error(why(bad));
    },
    async byCode(code, { signal } = {}) {
      const { features } = await layer.queryFeatures({ where: codeWhere(code, F.ENTRY_CODE), outFields, returnGeometry: false, num: 1, orderByFields: [`${edit.creationDateField} ASC`] }, { signal });
      return features[0] ? toEntry(features[0].attributes) : null;
    },
    // Entries sharing a code (one statistics query: count grouped by entry_code, having count > 1; where the service
    // refuses HAVING, the same query without it, filtered here) and entries with no code, retracted ones left out
    // (entryCodes.js: a write would change their last edited date).
    async codeRows() {
      const C = F.ENTRY_CODE, out = [];
      const stat = { where: `${C} IS NOT NULL AND ${C} <> ''`, groupByFieldsForStatistics: [C], outStatistics: [{ statisticType: "count", onStatisticField: oidField, outStatisticFieldName: "n_code" }], returnGeometry: false };
      let groups;
      try { groups = (await layer.queryFeatures({ ...stat, having: `COUNT(${oidField}) > 1` })).features; }
      catch { groups = (await layer.queryFeatures(stat)).features; }
      const dupes = groups.map((g) => g.attributes).filter((a) => (a.n_code ?? a.N_CODE ?? 0) > 1).map((a) => a[C] ?? a[Object.keys(a).find((k) => k.toLowerCase() === C.toLowerCase())]).filter(Boolean);
      const fields = [oidField, gidField, C, edit.creationDateField];
      const rowsOf = (features) => features.map(({ attributes: a }) => ({ objectId: a[oidField], globalId: a[gidField], code: a[C] ?? null, created: a[edit.creationDateField] instanceof Date ? a[edit.creationDateField].getTime() : a[edit.creationDateField] }));
      for (let i = 0; i < dupes.length; i += 100) {
        const where = `${C} IN (${dupes.slice(i, i + 100).map((c) => quote(c)).join(", ")})`;
        out.push(...rowsOf((await layer.queryFeatures({ where, outFields: fields, returnGeometry: false })).features));
      }
      const empty = await layer.queryFeatures({ where: `(${C} IS NULL OR ${C} = '') AND (${F.STATUS} IS NULL OR ${F.STATUS} <> ${quote(cfg.STATUS.RETRACTED)})`, outFields: fields, returnGeometry: false, num: FOLLOWUPS_MAX });
      out.push(...rowsOf(empty.features));
      return out;
    },
    // One queryAttachments for a page's entries (in chunks of 100), or one per entry when the layer can't query
    // attachments for several features at once (capabilities.operations.supportsQueryAttachments false).
    async attachmentsOf(objectIds, { signal } = {}) {
      const ids = [...new Set(objectIds ?? [])].filter(Number.isFinite);
      const out = {};
      const ask = async (chunk) => {
        const res = await layer.queryAttachments({ objectIds: chunk }, { signal });
        for (const [oid, list] of Object.entries(res ?? {})) {
          out[oid] = (list ?? []).map((a) => ({ id: a.id, name: a.name ?? "", contentType: a.contentType ?? "", size: a.size ?? null, url: a.url }));
        }
      };
      const many = layer.capabilities?.operations?.supportsQueryAttachments !== false;
      if (many) for (let i = 0; i < ids.length; i += 100) await ask(ids.slice(i, i + 100));
      else for (const id of ids) await ask([id]);
      return out;
    },
    async fetchAttachment(file, { signal } = {}) {
      const { data } = await esriRequest(file.url, { responseType: "blob", signal });
      return data;
    },
    // the same call as Plans (plansStore.attach): addAttachment with the file in a FormData
    async attach(objectId, file) {
      const form = new FormData();
      form.append("attachment", file, file.name);
      const res = await layer.addAttachment(new Graphic({ attributes: { [oidField]: objectId } }), form);
      if (res?.error) throw new Error(`Attaching ${file.name}: ${res.error.message ?? "the layer refused it"}`);
      return { id: res?.objectId ?? null };
    },
  };
}

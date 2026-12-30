import { EMAIL } from "./config.js";
import { quote } from "./filterSql.js";
import { entryWhere } from "./entryLink.js";
import { inboxAll, inboxItem, inboxMine, mayOpenRow } from "./emailInboxLogic.js";

// The email inbox table (section 96): emails sent to the Atlas mailbox without a code wait here until their sender
// files them. Loaded by item ID (EMAIL.INBOX.ITEM_ID, TABLE_INDEX) on first need, never on the map. Its field names are
// read on load and checked against EMAIL.INBOX.FIELDS: a missing one turns the inbox off with one console line naming
// it. Never an address, email text or file name in the console or a URL.
//
// opts: { notes (notes.js: myEmail(), rosterEmails(), hasRole(role)) }. Returns null while EMAIL.ENABLED is false,
// else { ensure(), mine(), row(gid), files(objectId), fetchFile(file), update(attributes), onChange(cb), changed(),
// state }:
//   mine() -> { mine, all, filer }: For you's items (emailInboxLogic.inboxItem: no address), my own rows only, and for an
//     email filer (EMAIL.FILER_ROLE) every unfiled row (section 98); row(gid) -> the whole row's attributes (body, codes_found) or null; files(objectId) -> [{ id, name,
//     contentType, size, url }]; fetchFile(file) -> Blob; update(attributes) (with the object id) -> void.
export function setupEmailInbox({ notes }) {
  if (!EMAIL.ENABLED) return null;
  const F = EMAIL.INBOX.FIELDS, S = EMAIL.INBOX.STATUS;
  const state = { status: "idle", layer: null, message: "", oidField: null, gidField: null };
  const listeners = new Set();
  let loading = null;

  async function load() {
    state.status = "loading";
    try {
      const FeatureLayer = await $arcgis.import("@arcgis/core/layers/FeatureLayer.js");
      const layer = new FeatureLayer({ portalItem: { id: EMAIL.INBOX.ITEM_ID }, layerId: EMAIL.INBOX.TABLE_INDEX });
      await layer.load();
      const names = new Set((layer.fields ?? []).map((f) => f.name));
      const missing = Object.values(F).filter((n) => !names.has(n));
      if (missing.length) throw Object.assign(new Error(EMAIL.TEXT.INBOX_FIELDS(missing.join(", "))), { quiet: true });
      Object.assign(state, { status: "ready", layer, oidField: layer.objectIdField, gidField: layer.globalIdField || null });
    } catch (err) {
      Object.assign(state, { status: "error", message: err?.message ?? String(err) });
      if (err?.quiet) console.warn(err.message);
      else console.warn(EMAIL.TEXT.INBOX_OFF, err?.message ?? String(err));
    }
    return state;
  }
  const ensure = () => (loading ??= load());
  // an email filer: EMAIL.FILER_ROLE, or the role's name until section 98 (EMAIL.ADMIN_ROLE), for one release
  const isFiler = async () => {
    const has = (role) => (role && notes.hasRole ? notes.hasRole(role).catch(() => false) : Promise.resolve(false));
    const [a, b] = await Promise.all([has(EMAIL.FILER_ROLE), has(EMAIL.ADMIN_ROLE)]);
    return !!(a || b);
  };
  const ready = async () => { const s = await ensure(); if (s.status !== "ready") throw new Error(s.message || "the inbox isn't available"); return s.layer; };

  // every unfiled row (status unfiled, or empty: the field's default), without the body; volumes are small
  async function unfiled() {
    const layer = await ready();
    const where = `${F.STATUS} = ${quote(S.UNFILED)} OR ${F.STATUS} IS NULL`;
    // the body too (section 100: the Add email list's first sentence); unfiled rows are few
    const outFields = [state.oidField, state.gidField, F.RECEIVED, F.FROM_EMAIL, F.FROM_NAME, F.SUBJECT, F.STATUS, F.BODY].filter(Boolean);
    const { features } = await layer.queryFeatures({ where, outFields, returnGeometry: false, num: 2000 });
    return features.map((f) => f.attributes);
  }

  return {
    state,
    ensure,
    onChange: (cb) => listeners.add(cb),
    changed: () => listeners.forEach((cb) => { try { cb(); } catch { /* a listener's own problem */ } }),
    // section 98: { mine: my own rows, all: every unfiled row for an email filer (else []), filer }
    async mine() {
      const s = await ensure();
      if (s.status !== "ready") return { mine: [], all: [], filer: false };
      const [myEmail, filer] = await Promise.all([notes.myEmail?.().catch(() => null) ?? null, isFiler()]);
      if (!myEmail && !filer) return { mine: [], all: [], filer };
      const rows = await unfiled();
      const item = (a) => inboxItem(a, { oidField: state.oidField, gidField: state.gidField });
      return { mine: inboxMine(rows, { myEmail }).map(item), all: filer ? inboxAll(rows).map(item) : [], filer };
    },
    // ?inbox= (section 98): may the signed-in user open this row (theirs, or any for a filer)
    async mayOpen(row) {
      const [myEmail, filer] = await Promise.all([notes.myEmail?.().catch(() => null) ?? null, isFiler()]);
      return mayOpenRow(row, { myEmail, filer });
    },
    isFiler,
    async row(gid) {
      const layer = await ready();
      if (!state.gidField) return null;
      const outFields = [state.oidField, state.gidField, ...Object.values(F)]; // codes_found too: kept for old rows, not read (section 97)
      const { features } = await layer.queryFeatures({ where: entryWhere(gid, state.gidField), outFields, returnGeometry: false, num: 1 });
      return features[0]?.attributes ?? null;
    },
    async files(objectId) {
      const layer = await ready();
      const res = await layer.queryAttachments({ objectIds: [objectId] });
      return (res?.[objectId] ?? []).map((a) => ({ id: a.id, name: a.name ?? "", contentType: a.contentType ?? "", size: a.size ?? null, url: a.url }));
    },
    async fetchFile(file) {
      const esriRequest = await $arcgis.import("@arcgis/core/request.js");
      const { data } = await esriRequest(file.url, { responseType: "blob" });
      return data;
    },
    async update(attributes) {
      const layer = await ready();
      const Graphic = await $arcgis.import("@arcgis/core/Graphic.js");
      const res = await layer.applyEdits({ updateFeatures: [new Graphic({ attributes })] });
      const r = res.updateFeatureResults?.[0];
      if (!r || r.error) throw new Error(r?.error?.message ?? "the inbox table refused the change");
    },
  };
}

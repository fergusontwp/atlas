import { CONFIG, NOTES } from "./config.js";
import { emailFor, externalPeople, goodEmail, isExternalKey, isWriteInKey, roleCheck, rosterExternalRecord, rosterIndex, senderEmailFor, staffList, WRITEIN_PREFIX } from "./contactLogic.js";

// The people a follow-up can be assigned to (section 51), read at run time with the user's own token: no list in config
// (the repo is public). Asked once per session, on the first need.
//
// Default: the organization's members. Portal.queryUsers with "orgid:<portal.id>" (the term the SDK itself adds to
// searches limited to an organization, Portal.extraQuery in 5.1), STAFF_PAGE at a time (100 at most), start/num until
// every result is read. A user search only returns members whose profile others may see, so members with a private
// profile can be missing for a non-admin: the API gives no count of them, so the console says how many were found and
// that private profiles aren't listed. Nothing is guessed.
// With NOTES.CONTACT.STAFF_SOURCE.GROUP_ID: that group's members instead (PortalGroup.fetchMembers gives usernames; the
// full names are then searched by username, and anyone the search doesn't return shows by username).
// Either way the signed-in user comes first ("@me", contactLogic.staffList), and if the list can't be read the picker
// offers only them, with one line and a console warning.
//
// Emails (section 57): each member's PortalUser.email is kept from the same search, with no second request. The SDK
// says personal details such as the email are returned only to the user and to their organization's administrators, so
// for a non-admin the list normally has only their own address. They are never shown or logged.
// opts: { portal () -> Promise of a loaded Portal (default: one with authMode "no-prompt", so this never starts a
// sign-in), groupId, pageSize }. Returns { load() -> Promise of { list, ok, source: "org" | "group", found, admin } }
// (admin: the signed-in user's role is org_admin).
export function createStaffDirectory({ portal = defaultPortal, groupId = NOTES.CONTACT.STAFF_SOURCE.GROUP_ID, pageSize = NOTES.CONTACT.STAFF_PAGE } = {}) {
  const num = Math.max(1, Math.min(100, pageSize));
  let loading = null;

  async function orgMembers(p) {
    if (!p.id) throw new Error("this portal has no organization to search");
    const pages = [];
    let start = 1, total = Infinity;
    for (let n = 0; n < 200 && start <= total; n++) {
      const r = await p.queryUsers({ query: `orgid:${p.id}`, num, start, sortField: "username", sortOrder: "asc" });
      const results = r.results ?? [];
      total = Number.isFinite(r.total) ? r.total : start + results.length - 1;
      pages.push(results.map((u) => ({ username: u.username, fullName: u.fullName, email: u.email })));
      if (!results.length) break;
      start += results.length;
    }
    return pages;
  }

  async function groupMembers(p) {
    const groups = await p.queryGroups({ query: `id:${groupId}`, num: 1 });
    const group = groups.results?.[0];
    if (!group) throw new Error(`no group ${groupId} (or it isn't shared with you)`);
    const m = await group.fetchMembers();
    const usernames = [...new Set([m.owner, ...(m.admins ?? []), ...(m.users ?? [])].filter(Boolean))];
    const named = [];
    for (let i = 0; i < usernames.length; i += 20) {
      const chunk = usernames.slice(i, i + 20);
      try {
        const r = await p.queryUsers({ query: chunk.map((u) => `username:${u}`).join(" OR "), num: 100 });
        named.push(...(r.results ?? []).map((u) => ({ username: u.username, fullName: u.fullName, email: u.email })));
      } catch (err) {
        console.warn("Assignee list: couldn't read the group members' full names; they show by user name:", err?.message ?? String(err)); // the message only: the query names colleagues
      }
    }
    // members the search didn't return (a private profile) still count, by username
    const byName = new Map(named.map((u) => [String(u.username).toLowerCase(), u]));
    return [usernames.map((u) => byName.get(u.toLowerCase()) ?? { username: u, fullName: null })];
  }

  async function load() {
    let p = null;
    try {
      p = await portal();
      const me = p.user ? { username: p.user.username, fullName: p.user.fullName, email: p.user.email } : null;
      const source = groupId ? "group" : "org";
      const pages = groupId ? await groupMembers(p) : await orgMembers(p);
      const list = staffList(pages, me);
      const found = new Set(pages.flat().map((u) => String(u.username ?? "").toLowerCase()).filter(Boolean)).size;
      console.info(source === "group" ? NOTES.CONTACT.TEXT.STAFF_FOUND_GROUP(found) : NOTES.CONTACT.TEXT.STAFF_FOUND(found));
      return { list, ok: true, source, found, admin: isAdmin(p) };
    } catch (err) {
      console.warn("Assignee list: couldn't load the staff list; only you can be chosen:", err?.message ?? String(err)); // the message only: the query names colleagues
      const me = p?.user ? { username: p.user.username, fullName: p.user.fullName, email: p.user.email } : null;
      return { list: me ? staffList([], me) : [], ok: false, source: groupId ? "group" : "org", found: 0, admin: isAdmin(p) };
    }
  }

  return {
    // the list, read once per session (a failed read is tried again next time)
    load() {
      loading ??= load().then((r) => { if (!r.ok) loading = null; return r; });
      return loading;
    },
  };
}

const isAdmin = (p) => p?.user?.role === "org_admin";

// The staff roster (section 57): a hosted table Jackson keeps (NOTES.CONTACT.ROSTER), read once per session with the
// user's own sign-in, as an index (contactLogic.rosterIndex, section 78): by username when the table has the username
// column, else by full name. No roster configured: null, nothing asked. A failed read: one console warning (the
// message only) and null for the rest of the session; it is tried again next session.
// opts: { cfg (NOTES.CONTACT.ROSTER), query (cfg) -> Promise of attribute rows, or { rows, hasUsername } (default: the
// table through the SDK, which reads only the configured columns the table has) }.
export function createRoster({ cfg = NOTES.CONTACT.ROSTER, query = queryRoster } = {}) {
  let rows = null;
  const read = () => {
    if (!cfg || (!cfg.ITEM_ID && !cfg.URL)) return Promise.resolve(null);
    rows ??= query(cfg).catch((err) => {
      console.warn(NOTES.CONTACT.TEXT.ROSTER_FAILED, err?.message ?? String(err)); // the message only: rows name colleagues
      return null;
    });
    return rows;
  };
  return {
    load: () => read().then((r) => (r ? rosterIndex(Array.isArray(r) ? r : r.rows, cfg.FIELDS, { hasUsername: Array.isArray(r) ? true : r.hasUsername }) : null)),
    // the rows as read, for roles (section 81): { rows, hasUsername, hasRole }, or null
    rows: () => read().then((r) => (r ? (Array.isArray(r) ? { rows: r, hasUsername: true, hasRole: true } : r) : null)),
    // section 92: whether the table takes new rows (the service allows adds and has the external column)
    canAdd: () => read().then((r) => !!(r && !Array.isArray(r) && r.canAdd && r.hasExternal && typeof r.add === "function")),
    // a write-in saved as someone outside the organization (contactLogic.rosterExternalRecord): the row is added to the
    // table and to this session's rows (every picker has them from now on); resolves to their picker entry ({ username:
    // "external:<GlobalID>", … }), or rejects with the reason. Never logs the name or address.
    async addExternal(person) {
      const r = await read();
      if (!r || Array.isArray(r) || !r.canAdd || !r.hasExternal || typeof r.add !== "function") throw new Error(NOTES.CONTACT.TEXT.WRITEIN_SAVE_OFF);
      const rec = rosterExternalRecord(person, { hasTitle: !!r.hasTitle, lengths: r.lengths ?? {} }, cfg.FIELDS);
      if (rec.error) throw new Error(rec.error);
      const { globalId = null, objectId = null } = await r.add(rec.attributes);
      const row = { ...rec.attributes, ...(r.gidField ? { [r.gidField]: globalId } : {}), ...(r.oidField ? { [r.oidField]: objectId } : {}) };
      r.rows.push(row);
      const made = externalPeople({ rows: [row], gidField: r.gidField, oidField: r.oidField }, [], cfg.FIELDS).people[0];
      if (!made) throw new Error(NOTES.CONTACT.TEXT.WRITEIN_SAVE_OFF);
      return made;
    },
  };
}
async function queryRoster(cfg) {
  const FeatureLayer = await $arcgis.import("@arcgis/core/layers/FeatureLayer.js");
  const layer = cfg.ITEM_ID ? new FeatureLayer({ portalItem: { id: cfg.ITEM_ID }, layerId: cfg.LAYER_INDEX ?? 0 }) : new FeatureLayer({ url: cfg.URL });
  await layer.load();
  // only the configured columns the table has (section 78: a roster without a username column is matched by name)
  const has = (n) => !!n && (layer.fields ?? []).some((f) => f.name.toLowerCase() === String(n).toLowerCase());
  // the external flag (section 91) and each row's GlobalID and object id (an external person's key)
  const gidField = layer.globalIdField || (layer.fields ?? []).find((f) => f.type === "global-id")?.name || null;
  const oidField = layer.objectIdField || null;
  const outFields = [...new Set([cfg.FIELDS.USERNAME, cfg.FIELDS.NAME, cfg.FIELDS.EMAIL, cfg.FIELDS.ATLAS_ROLE, cfg.FIELDS.TITLE, cfg.FIELDS.EXTERNAL, gidField, oidField].filter(has))];
  const rows = [];
  const num = Math.max(1, Math.min(1000, layer.maxRecordCount || 1000));
  for (let start = 0, n = 0; n < 50; n++, start += num) {
    const r = await layer.queryFeatures({ where: "1=1", outFields, returnGeometry: false, start, num });
    rows.push(...r.features.map((f) => f.attributes));
    if (!r.exceededTransferLimit && r.features.length < num) break;
  }
  // section 92: adding a row (a write-in saved as someone outside the organization), when the service allows adds; the
  // text fields' lengths to cut to
  const canAdd = layer.capabilities?.operations?.supportsAdd === true && layer.editingEnabled !== false;
  const lengths = Object.fromEntries((layer.fields ?? []).filter((f) => f.type === "string" && f.length > 0).map((f) => [f.name, f.length]));
  const add = async (attributes) => {
    const Graphic = await $arcgis.import("@arcgis/core/Graphic.js");
    const res = await layer.applyEdits({ addFeatures: [new Graphic({ attributes })] });
    const a = res.addFeatureResults?.[0];
    if (!a || a.error) throw new Error(a?.error?.message ?? "the roster didn't take the new row");
    return { objectId: a.objectId ?? null, globalId: a.globalId ?? null };
  };
  return { rows, hasUsername: has(cfg.FIELDS.USERNAME), hasRole: has(cfg.FIELDS.ATLAS_ROLE), hasTitle: has(cfg.FIELDS.TITLE), hasExternal: has(cfg.FIELDS.EXTERNAL), gidField: has(gidField) ? gidField : null, oidField: has(oidField) ? oidField : null, canAdd, lengths, add };
}

// Whether the signed-in user has a roster role (section 81): contactLogic.roleCheck on the roster's rows. A missing
// role column (or no roster), or nobody with the role, is false for everyone with one console line (never a person's
// name). opts: { roster, user () -> my username, fullName () ->
// Promise of my portal full name }. Returns (role) -> Promise of a boolean, read once per role.
export function createRoleCheck({ roster = createRoster(), user = () => null, fullName = async () => null } = {}) {
  const asked = new Map();
  return (role) => {
    if (!asked.has(role)) asked.set(role, (async () => {
      const r = await roster.rows(); // null (no roster, or unreadable): roleCheck says "no-field"
      const { has, reason } = roleCheck(r, { username: user(), fullName: await fullName().catch(() => null) }, role);
      if (reason === "no-field") console.info(NOTES.CONTACT.TEXT.ROLE_FIELD_MISSING(NOTES.CONTACT.ROSTER.FIELDS.ATLAS_ROLE));
      else if (reason === "nobody") console.info(NOTES.CONTACT.TEXT.ROLE_NOBODY(role));
      return has;
    })().catch(() => false));
    return asked.get(role);
  };
}

// The assignee's email for a new follow-up (section 57), or null: NOTES.CONTACT.EMAIL_SOURCES in order through
// contactLogic.emailFor, from the staff list already read (staff()) and the roster (read only when a source needs it).
// Never logged.
// Someone outside the organization (section 91): a roster external's email from the pickers' list (people(), the list
// with the externals merged in), a write-in's from its key.
export function createFollowupEmail({ staff, roster = createRoster(), sources = NOTES.CONTACT.EMAIL_SOURCES, people = async () => ({ list: [] }) } = {}) {
  return async (username, fullName = null) => {
    if (isWriteInKey(username)) return goodEmail(String(username).trim().slice(WRITEIN_PREFIX.length));
    if (isExternalKey(username)) return goodEmail(((await people().catch(() => null))?.list ?? []).find((u) => u.username === username)?.email);
    const portalUsers = sources.includes("portal") ? ((await staff().catch(() => null))?.list ?? []) : [];
    const r = sources.includes("roster") ? await roster.load() : null;
    // the assignee's full name from the staff list, for a roster without a username column (section 78)
    const name = fullName ?? portalUsers.find((u) => String(u.username).toLowerCase() === String(username ?? "").toLowerCase())?.fullName ?? null;
    return emailFor({ username, fullName: name }, { portalUsers, roster: r }, sources);
  };
}

// The sender's email for a new follow-up (section 78): the signed-in user's row in the same roster (contactLogic
// rosterLookup: by username, else by full name), or null, with one console line naming the user (never an address).
// opts: { roster, user () -> my username, fullName () -> Promise of my portal full name }. Never logged.
export function createSenderEmail({ roster = createRoster(), user = () => null, fullName = async () => null } = {}) {
  let warned = false;
  return async () => {
    const r = await roster.load();
    if (!r) return null;
    const me = { username: user(), fullName: await fullName().catch(() => null) };
    const found = senderEmailFor(me, r);
    if (!found && !warned) { warned = true; console.info(NOTES.CONTACT.TEXT.SENDER_NOT_FOUND(me.username ?? me.fullName)); }
    return found;
  };
}

let shared = null;
function defaultPortal() {
  shared ??= (async () => {
    const Portal = await $arcgis.import("@arcgis/core/portal/Portal.js");
    const p = new Portal({ url: CONFIG.PORTAL_URL, authMode: "no-prompt" });
    await p.load();
    return p;
  })().catch((err) => { shared = null; throw err; });
  return shared;
}

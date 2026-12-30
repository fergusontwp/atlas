// Follow-ups to several people (section 83): the pure parts, tested. No DOM and no SDK imports.
//
// A forward (or a contact's follow-up) to several people writes one follow-up entry per person, all with the same
// followup_group (a GUID without braces). Each person gets their own row (For you) and their own flow email; closing is
// shared: Mark done by any member closes every open member, one closing entry each (followup_of = that member), in one
// edit. A follow-up without a group (older ones, or a layer without the field) is a group of one, keyed by its own
// GlobalID, so one code path handles every case. A due date change updates every open member's followup_due and adds
// one change entry (changes_json followup_due from → to), which carries followup_of and the group but never
// followup_to or followup_to_email: the flow, which fires on new records with follow-up info, ignores it.
import { NOTES } from "./config.js";
import { assigneeName, cleanName, gidKey, goodEmail, isDueChange, isExternalFollowup } from "./contactLogic.js";
import { entryAttributes } from "./requestsLogic.js";

const present = (v) => v !== null && v !== undefined && String(v).trim() !== "";
const text = (v) => (present(v) ? String(v).trim() : null);

// A new group key from a UUID (crypto.randomUUID()): braces dropped, upper case, as GlobalIDs are written.
export const newGroupKey = (uuid) => String(uuid ?? "").replace(/[{}]/g, "").trim().toUpperCase() || null;
// An entry's stored group (braces dropped, upper case), or null.
export const groupValue = (entry) => (present(entry?.followup?.group) ? newGroupKey(entry.followup.group) : null);
// The key an entry's follow-up is grouped by: its group, else (a group of one) its own GlobalID.
export const groupKeyOf = (entry) => groupValue(entry) ?? (gidKey(entry?.globalId) ? `one:${gidKey(entry.globalId)}` : null);

// One CC per group (section 85): the sender's email (followup_cc) on the first member only, in pick order (a group of
// one on its only member), and empty on the others, so the sender gets one copy, not one per recipient. Empty too when
// the sender is that first recipient (the same username, or the same email). followups: the group's new follow-ups
// ({ to, toEmail, … }) in pick order; sender: { username, email }. Returns the follow-ups with `cc` set.
export function groupCc(followups, sender = {}) {
  const from = goodEmail(sender?.email);
  const lower = (v) => String(v ?? "").trim().toLowerCase();
  return (followups ?? []).map((f, i) => {
    if (i > 0 || !from) return { ...f, cc: null };
    const self = (lower(f.to) && lower(f.to) === lower(sender?.username)) || (lower(f.toEmail) && lower(f.toEmail) === lower(from));
    return { ...f, cc: self ? null : from };
  });
}

// The members of a follow-up's group among follow-up states (contactLogic.followupState's values: { entry,
// state, due }), the first created first. group: an entry, a state, or a key (groupKeyOf's).
export function groupMembers(states, group) {
  const key = typeof group === "string" ? group : groupKeyOf(group?.entry ?? group);
  if (!key) return [];
  const t = (v) => (Number.isFinite(v) ? v : Infinity);
  return [...(states ?? [])].filter((s) => groupKeyOf(s.entry) === key)
    .sort((a, b) => t(a.entry.created) - t(b.entry.created) || t(a.entry.objectId) - t(b.entry.objectId));
}

// The closing entries for a group (Mark done by any member, Close without contact; Complete and Cancel on a request):
// one per open member, each with followup_of = that member's GlobalID, the group, and the note "Closed by <name> for
// the group" (text: another note). Members already closed are left alone; skip: GlobalIDs another entry of the same
// edit closes already (the contact logged by Mark done). closer: { name }. Returns [{ entryType, text, changes,
// followup, followupOf, group }].
// answer (section 102, Mark done's optional answer): the text of ONE of them instead, marked in its changes (ANSWER_FIELD):
// closer.username's own member when it is open, else the first open one. Empty or only spaces: as without it.
export function groupClose(states, group, closer = {}, { answer = null, text: note = null, skip = [], entryType = NOTES.ENTRY_TYPES.COMMENT } = {}, cfg = NOTES) {
  const skipped = new Set((skip ?? []).map(gidKey).filter(Boolean));
  const line = note ?? cfg.CONTACT.TEXT.GROUP_CLOSED(cleanName(closer?.name) || text(closer?.username) || "");
  const open = groupMembers(states, group).filter((s) => s.state !== "closed" && s.entry.globalId && !skipped.has(gidKey(s.entry.globalId)));
  const written = text(answer), me = text(closer?.username)?.toLowerCase();
  const holder = !written ? null : (me && open.find((s) => text(s.entry.followup?.to)?.toLowerCase() === me)) || open[0];
  const mark = () => [{ field: cfg.ANSWER_FIELD, label: cfg.CONTACT.TEXT.ANSWER_MARK, from: null, to: 1, fromLabel: null, toLabel: cfg.CONTACT.TEXT.ANSWER_MARK_VALUE }];
  return open.map((s) => ({ entryType, text: s === holder ? written : line, changes: s === holder ? mark() : [], followup: null, followupOf: String(s.entry.globalId), group: groupValue(s.entry) }));
}
// Whether a planned closing (groupClose's) holds the written answer.
export const holdsAnswer = (planned, cfg = NOTES) => (planned?.changes ?? []).some((c) => c.field === cfg.ANSWER_FIELD);

// The question over Mark done's answer box (section 102): "What did <name> say?" when the group's only open member is
// outside the organization, else "What was the answer?".
export function answerQuestion(states, group, cfg = NOTES) {
  const T = cfg.CONTACT.TEXT, open = groupMembers(states, group).filter((s) => s.state !== "closed");
  const name = open.length === 1 && isExternalFollowup(open[0].entry) ? cleanName(open[0].entry.followup?.toName) : "";
  return name ? T.ANSWER_ASK_EXTERNAL(name) : T.ANSWER_ASK;
}

// The names of a group's members in order, joined for a line ("Dana Lee, Pat Kim, Lee Ortiz").
// each tagged when outside the organization (section 91: "Dana Lee, Pat Kim (external)")
export const memberNames = (members, cfg = NOTES) => members.map((s) => assigneeName(s.entry.followup)).filter(Boolean).join(cfg.CONTACT.TEXT.GROUP_NAMES_SEP);

// ---- the timeline: one line per group

// What the history shows for groups of more than one person (sections 83): the group's first entry (the lead) draws one
// grouped line with each member's state; the other members' entries are not drawn, nor the generated closing entries
// (a closing that carries the group, is not a contact and has no field changes: Mark done's and the request's
// closings), which the lead's summary line stands for. notes: the timeline's entries (entryOf's); states: followupState
// over them. Returns { hidden: Set(objectId), groups: Map(lead objectId -> { members, closing, closedAll, answers }) }.
// answers (section 102): the group's active closings with a written answer (entry.answer), oldest first: drawn under the
// group's line, not as entries of their own; closing is then the latest of them, so the line names who answered. A
// retracted one (Show retracted) is drawn as an entry.
export function timelineGroups(notes, states, cfg = NOTES) {
  const hidden = new Set(), groups = new Map();
  const all = [...(states?.values?.() ?? states ?? [])];
  const byKey = new Map();
  for (const s of all) { const k = groupValue(s.entry); if (!k) continue; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(s); }
  const leadOf = new Map(); // a group -> its lead's object id
  const memberGids = new Map(); // a member's GlobalID -> its group
  for (const [k, list] of byKey) {
    if (list.length < 2) continue;
    const members = groupMembers(list, k);
    for (const m of members) memberGids.set(gidKey(m.entry.globalId), k);
    const [lead, ...rest] = members;
    for (const m of rest) hidden.add(m.entry.objectId);
    const closings = members.map((m) => m.closing).filter(Boolean).sort((a, b) => (a.eventTime ?? 0) - (b.eventTime ?? 0) || (a.objectId ?? 0) - (b.objectId ?? 0));
    groups.set(lead.entry.objectId, { members, closing: closings[0] ?? null, closedAll: members.every((m) => m.state === "closed"), answers: [] });
    leadOf.set(k, lead.entry.objectId);
  }
  for (const n of notes ?? []) {
    const of = gidKey(n.followup?.of);
    if (!of || !memberGids.has(of) || !groupValue(n)) continue;
    if (n.entryType === cfg.ENTRY_TYPES.CONTACT || (n.changes?.length ?? 0) > 0 || isDueChange(n, cfg)) continue;
    if (n.answer) {
      if (n.status === cfg.STATUS.RETRACTED) continue;
      groups.get(leadOf.get(memberGids.get(of))).answers.push(n);
    }
    hidden.add(n.objectId);
  }
  for (const g of groups.values()) {
    if (!g.answers.length) continue;
    g.answers.sort((a, b) => (a.eventTime ?? 0) - (b.eventTime ?? 0) || (a.objectId ?? 0) - (b.objectId ?? 0));
    g.closing = g.answers.at(-1);
  }
  return { hidden, groups };
}

// ---- a changeable due date (section 83)

// What a due date change writes: updates (followup_due on every open member of the group; closed ones untouched) and
// one change entry: changes [{ field: followup_due, from, to }] (the date it was opened from), the reason as its text,
// followup_of = the entry it was opened from, the same group, and NO follow-up fields (no followup_to, no
// followup_to_email, no due: the flow skips it, and it is no follow-up itself). members: the group's states
// (groupMembers); from: the state it was opened from; due: the new day (ms). Returns { updates: [{ objectId, due }],
// entry } or { error }.
export function dueChangePlan(members, from, due, reason = "", user = {}, { day = (t) => new Date(t).toDateString() } = {}, cfg = NOTES) {
  const T = cfg.CONTACT.TEXT, U = cfg.FIELDS.FOLLOWUP;
  if (!Number.isFinite(due)) return { error: T.DUE_NEEDED };
  const source = from?.entry ?? from;
  if (!source?.globalId) return { error: "The follow-up has no GlobalID." };
  const old = Number.isFinite(from?.due) ? from.due : source.followup?.due;
  const open = (members ?? []).filter((s) => s.state !== "closed" && Number.isFinite(s.entry?.objectId));
  if (!open.length) return { error: T.DUE_CLOSED };
  if (Number.isFinite(old) && day(old) === day(due)) return { error: T.DUE_SAME };
  return {
    updates: open.map((s) => ({ objectId: s.entry.objectId, due })),
    entry: {
      entryType: cfg.ENTRY_TYPES.CHANGE,
      text: String(reason ?? "").trim(),
      changes: [{ field: U.DUE, label: T.DUE_LABEL, from: Number.isFinite(old) ? old : null, to: due, fromLabel: Number.isFinite(old) ? day(old) : null, toLabel: day(due) }],
      followup: null,
      followupOf: String(source.globalId),
      group: groupValue(source),
      author: cleanName(user?.name) || null,
    },
  };
}

// Writes a due date change (dueChangePlan's) in one edit, all or none: the change entry added at `where` (the point and
// wkid of the entry it was opened from) and followup_due updated on every open member. store: notesStore's (edits);
// target: the entry's Notes target (its source); opts: { authorName, lengths, groupField, oidField, eventDate }.
// Resolves to { objectId } of the change entry; throws on a refused edit or a bad entry.
export async function applyDueChange(store, plan, target, where, { authorName = null, lengths = {}, groupField = false, oidField = "OBJECTID", eventDate = Date.now() } = {}, cfg = NOTES) {
  const a = entryAttributes(plan.entry, target, { authorName, lengths, followups: true, groupField, eventDate }, cfg);
  if (a.error) throw new Error(a.error);
  const U = cfg.FIELDS.FOLLOWUP;
  const updates = plan.updates.map((u) => ({ [oidField]: u.objectId, [U.DUE]: u.due }));
  const { objectIds } = await store.edits({ adds: [{ attributes: a.attributes, point: where.point, wkid: where.wkid }], updates });
  return { objectId: objectIds[0] ?? null };
}

import { EMAIL } from "./config.js";
import { codesToFix, entryCode, uniqueCode } from "./emailCode.js";

// Email codes on the notes layer (section 96). Works on any notes store (notesStore.js: the layer's or the in-memory
// fake), so it is tested with the fake (entryCodes.test.mjs).
//
// withEntryCodes(store): the same store, whose add() and edits() give every entry they create its code right after:
// the new entries' GlobalIDs (read back by object id), then for each the first free code (emailCode.uniqueCode, one
// count query per try), then one update for all of them. A failure here never fails the add: one console line (no
// code, no text), and the next load's check writes the missing code.
//
// fixCodes(store): the check on the first load of each session: entries sharing a code (one statistics query) keep it
// on the oldest, and the newer ones get a new one; entries with no code (a flow entry that failed to write one) get
// one. The first load with email filing on finds every older entry without one, so the codes are checked together (one
// query per 100), not one by one, and a retracted entry is left as it is: a write would change its last edited date,
// which is its retract time when it has no retracted_date. One console line with the count. Codes written outside Atlas are never trusted blindly; this is also the safety
// net for two entries created at the same moment.

async function assign(store, objectIds) {
  const ids = (objectIds ?? []).filter((id) => id !== null && id !== undefined);
  if (!ids.length) return [];
  const gids = await store.globalIdsOf(ids);
  const list = [];
  const chosen = new Set(); // two new entries never get the same code in one call
  for (const objectId of ids) {
    const globalId = gids[objectId];
    if (!globalId) continue;
    const code = await uniqueCode(globalId, async (c) => chosen.has(c) || (await store.codeTaken(c)));
    chosen.add(code);
    list.push({ objectId, code });
  }
  await store.setCodes(list);
  return list;
}

export function withEntryCodes(store, { log = console } = {}) {
  if (!store?.codes) return store;
  const safely = async (objectIds) => {
    try { return await assign(store, objectIds); }
    catch (err) { log.warn(EMAIL.TEXT.CODE_FAILED, err?.message ?? String(err)); return []; }
  };
  const add = store.add.bind(store), edits = store.edits?.bind(store);
  store.add = async (...args) => {
    const res = await add(...args);
    if (res?.objectId !== null && res?.objectId !== undefined) await safely([res.objectId]);
    return res;
  };
  if (edits) {
    store.edits = async (...args) => {
      const res = await edits(...args);
      if (res?.objectIds?.length) await safely(res.objectIds);
      return res;
    };
  }
  store.assignCodes = safely; // for entries written another way
  return store;
}

// Resolves to the number of entries given a code (0 when nothing needed one).
export async function fixCodes(store, { log = console } = {}) {
  if (!store?.codes) return 0;
  try {
    const fix = codesToFix(await store.codeRows());
    if (!fix.length) return 0;
    // uniqueCode's rule for all of them at once: each one's first code, then the next one for those whose code is taken
    const chosen = new Set(), list = [];
    let left = fix;
    for (let offset = 0; left.length && offset + EMAIL.CODE.HEX_LENGTH <= 32; offset += EMAIL.CODE.HEX_LENGTH) {
      const taken = await store.codesTaken(left.map((x) => entryCode(x.globalId, offset)));
      left = left.filter(({ objectId, globalId }) => {
        const code = entryCode(globalId, offset);
        if (taken.has(code) || chosen.has(code)) return true;
        chosen.add(code);
        list.push({ objectId, code });
        return false;
      });
    }
    await store.setCodes(list);
    log.info(EMAIL.TEXT.CODES_FIXED(list.length));
    return list.length;
  } catch (err) {
    log.warn(EMAIL.TEXT.CHECK_FAILED, err?.message ?? String(err));
    return 0;
  }
}

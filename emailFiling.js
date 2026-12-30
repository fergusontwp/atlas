// Filing an email, in order (section 99). Once the entry exists, the email IS filed: the inbox row is marked at once, before
// any file is copied, so a failed copy can never leave it in the queue to be filed again. Tested with the in-memory notes
// store and a fake inbox (emailFiling.test.mjs). No DOM, no SDK: every step is passed in.
//
// fileInOrder({ check, add, settle, steps, retryDelay, wait }) resolves to
//   { status: "already", detail }        check said it was already done (filed, or moved): nothing was written;
//   { status: "failed", error }          the entry couldn't be created: nothing was filed;
//   { status: "filed", objectId, settled, failed: [names] }
//     settled: the inbox row was marked filed (or, for Move, the old entry retracted), tried twice;
//     failed: the files that couldn't be added (every file is tried; the first failure doesn't stop the rest).
// The steps:
//   check() -> { ok: true } | { ok: false, detail }   1. read the inbox row (or the moved entry) again;
//   add() -> { objectId, globalId }                     2. create the entry;
//   settle({ objectId, globalId }) -> void              3. right away: the row filed with filed_entry (Move: retract);
//   steps({ objectId, globalId }) -> [{ name, run }]    4. the files to add, each run() adds one.
export async function fileInOrder({ check, add, settle, steps, retryDelay = 1000, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const c = await check();
  if (!c?.ok) return { status: "already", detail: c?.detail ?? null };
  let made;
  try { made = await add(); } catch (error) { return { status: "failed", error }; }
  let settled = false;
  for (let attempt = 0; attempt < 2 && !settled; attempt++) {
    if (attempt) await wait(retryDelay);
    try { await settle(made); settled = true; } catch { /* once more, then say so */ }
  }
  const failed = [];
  let list = [];
  try { list = await steps(made); } catch { list = [{ name: null, run: () => Promise.reject(new Error("files")) }]; }
  for (const step of list) {
    try { await step.run(); } catch { failed.push(step.name); }
  }
  return { status: "filed", objectId: made.objectId, globalId: made.globalId ?? null, settled, failed };
}

// The files a stored email should have on its entry that it doesn't (section 99, Add missing files): the steps of its plan
// (emailPhotos.photoPlan's photo and file steps; skipped ones are never missing) whose name isn't among the entry's
// attachment names (case ignored). A photo counts as present under its resized name (.jpg) or its kept name.
export function missingFiles(plan, existingNames) {
  const have = new Set((existingNames ?? []).map((n) => String(n ?? "").toLowerCase()));
  return (plan ?? []).filter((st) => st && st.kind !== "skip" && st.name && !have.has(String(st.name).toLowerCase()) && !(st.keepName && have.has(String(st.keepName).toLowerCase())));
}

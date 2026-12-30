import { NOTES } from "./config.js";
import { DEFAULT_FILTERS, isDefaultFilters, sanitizeFilters } from "./notesMapLogic.js";

// The Call log's filters (section 69 as the Log's; renamed in section 81), one store for the Activity block's Call log
// tab and the map's badges (and the Layers entry and the legend, which say when the map is filtered). Saved per browser
// in NOTES.ACTIVITY_BLOCK.FILTER_KEY, so they apply to the map whether or not the Activity block is open; the keys in
// OLD_FILTER_KEYS (the Log's) are removed, so everyone starts once from the defaults.
//
// set(partial) or reset(): saved at once; then the "gates" run (the Call log tab registers one: its list's new read while it
// is shown) and, when they are done (or after LOG.APPLY_WAIT_MS), every listener is called in the same frame, so the Call
// log's list, the badges and the legend change together. onChange(cb): cb(filters). Returns { filters, isDefault, set, reset,
// onChange, addGate }.
//
// The activity search (section 103): setSearch(ids, { only }) lays the entries found (a Set of object ids) over the saved
// filters for the map only, never saved; setSearch(null) puts them back. only: the map shows just those (`only`); else
// they show beside what the saved filters do (`also`). What the map follows is mapFilters (the saved filters, with
// `only` or `also` during a search) and onMapChange (either changed); the Call log follows filters.
export function createLogFilters({ storage = globalThis.localStorage } = {}) {
  const B = NOTES.ACTIVITY_BLOCK;
  try { for (const old of B.OLD_FILTER_KEYS ?? []) storage?.removeItem(old); } catch { /* nothing kept */ }
  const read = () => { try { return JSON.parse(storage?.getItem(B.FILTER_KEY) ?? "null"); } catch { return null; } };
  let filters = sanitizeFilters(read());
  const listeners = new Set(), gates = new Set();
  const mapListeners = new Set();
  let found = null; // during a search: { only: Set } or { also: Set }
  const mapFilters = () => ({ ...filters, ...found });
  const tell = (set, value) => { for (const cb of set) { try { cb(value); } catch (err) { console.warn("Log filters: a listener failed:", err?.message ?? String(err)); } } };
  let seq = 0;
  const save = () => { try { storage?.setItem(B.FILTER_KEY, JSON.stringify(filters)); } catch { /* this visit only */ } };
  async function apply() {
    const mine = ++seq;
    const wait = new Promise((r) => setTimeout(r, B.LOG.APPLY_WAIT_MS));
    await Promise.race([Promise.allSettled([...gates].map((g) => g(filters))), wait]);
    if (mine !== seq) return; // a newer change is on its way
    await new Promise((r) => requestAnimationFrame(r));
    tell(listeners, { ...filters });
    if (!found?.only) tell(mapListeners, mapFilters());
  }
  return {
    get filters() { return { ...filters }; },
    get isDefault() { return isDefaultFilters(filters); },
    set(partial) { filters = sanitizeFilters({ ...filters, ...partial }); save(); return apply(); },
    reset() { filters = { ...DEFAULT_FILTERS }; save(); return apply(); },
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    get mapFilters() { return mapFilters(); },
    onMapChange(cb) { mapListeners.add(cb); return () => mapListeners.delete(cb); },
    setSearch(ids, { only = true } = {}) {
      if (!ids && !found) return;
      found = ids ? { [only ? "only" : "also"]: new Set(ids) } : null;
      tell(mapListeners, mapFilters());
    },
    // gate(filters) -> Promise: the listeners wait for it (the Log's list read)
    addGate(gate) { gates.add(gate); return () => gates.delete(gate); },
  };
}

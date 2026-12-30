import { perf } from "./perf.js";
import { MAP_CURSOR } from "./config.js";

// One owner of the map's cursor (section 63). Every piece of code that wants a cursor over the map asks for it under its
// own reason (Measure's label drag, the georeferencing workspace's tools, the box drag, the notes badges) and releases
// it when done; the map shows one cursor: the highest priority, then the latest request. It is written to the map only
// when it changes, so two writers can never flip it back and forth. The SDK's own tool cursors (Measure's drawing) are on
// its inner surface and are not involved.

// The pure core: apply(cursor) is called only when the shown cursor changes ("" is the default).
export function createCursorManager(apply = () => {}) {
  const requests = new Map(); // reason -> { cursor, priority, seq }
  let seq = 0, current = "";
  function sync() {
    let best = null;
    for (const r of requests.values()) if (!best || r.priority > best.priority || (r.priority === best.priority && r.seq > best.seq)) best = r;
    const next = best?.cursor ?? "";
    if (next === current) return false;
    current = next;
    apply(next);
    return true;
  }
  return {
    // ask for `cursor` under `reason`; asking again with the same cursor and priority changes nothing. Returns whether
    // the shown cursor changed.
    request(reason, cursor, priority = 0) {
      if (!cursor) return this.release(reason);
      const prev = requests.get(reason);
      if (prev && prev.cursor === cursor && prev.priority === priority) return false;
      requests.set(reason, { cursor, priority, seq: ++seq });
      return sync();
    },
    release(reason) {
      if (!requests.delete(reason)) return false;
      return sync();
    },
    get current() { return current; },
    get reasons() { return [...requests.keys()]; },
  };
}

// The manager of a map view (one per view), writing to the view's container.
const managers = new WeakMap();
export function mapCursor(view) {
  if (!view) return createCursorManager();
  if (!managers.has(view)) managers.set(view, createCursorManager((cursor) => { perf.count("cursor:write"); if (view.container) view.container.style.cursor = cursor; }));
  return managers.get(view);
}
export const CURSOR_PRIORITY = MAP_CURSOR.PRIORITY;

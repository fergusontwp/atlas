import { perf } from "./perf.js";
import { splitResults } from "./mapHoverLogic.js";

// The map hover (section 68): one owner per view of the pointer over the map, shared by the notes badges and the plans.
// Before, each had its own pointer listener and its own hit test per frame, so every probe cost two hit tests (each waits
// for a frame and then the layer's worker), and a tooltip moved only when its hit test answered: it trailed the pointer.
//
// Now: on every frame the pointer moved (or the map moved under it), each subscriber's move(at) runs first (a shown
// tooltip follows the pointer at the frame rate, with no hit test); then, when no hit test is in flight, ONE hit test over
// every live subscriber's layers, at the latest position, and its results are split between them
// (mapHoverLogic.splitResults: each its own layers' results, and `covered` when a higher-priority subscriber has one there
// too). While a hit test is in flight the next one waits, and asks for the newest position when it goes. A subscriber's
// keep(at) (the badges: the pointer is still inside the hovered badge's box on screen) answers without a hit test: it gets
// hit(null) ("as before") and the others `covered`.
//
// subscriber: { priority, include() -> layers ([] when off), owns(layer), keep?(at), move?(at), hit(own | null, { at, now,
// covered }), leave?() }. `at` is where the hit test asked, `now` where the pointer is when it answers.
const owners = new WeakMap();

export function mapHover(view) {
  if (!owners.has(view)) owners.set(view, createMapHover(view));
  return owners.get(view);
}

function createMapHover(view) {
  const subs = [];
  let lastAt = null, frame = 0, busy = false, again = false;
  view.on("pointer-move", (e) => {
    perf.count("pointer-move:hover");
    lastAt = { x: e.x, y: e.y };
    if (!frame) frame = requestAnimationFrame(tick);
  });
  view.on("pointer-leave", () => {
    lastAt = null;
    for (const s of subs) s.leave?.();
  });
  // the map moving under a still pointer (the arrow keys, the wheel, a goTo) counts as a move: a hovered badge or plan
  // that slides away ends its hover, and a feature that slides under the pointer starts one
  $arcgis.import("@arcgis/core/core/reactiveUtils.js").then((reactiveUtils) => {
    reactiveUtils.watch(() => view.extent, () => {
      if (!lastAt) return;
      perf.count("watch:hover:extent");
      if (!frame) frame = requestAnimationFrame(tick);
    });
  });
  function tick() {
    frame = 0;
    const at = lastAt;
    if (!at) return;
    for (const s of subs) s.move?.(at);
    if (busy) { again = true; return; } // one hit test at a time; the newest position is asked when it answers
    probe(at);
  }
  async function probe(at) {
    busy = true;
    perf.count("probe:hover");
    try {
      const live = subs.map((s) => ({ s, layers: s.include() ?? [] }));
      const top = live.find((x) => x.layers.length);
      let answers;
      if (top?.s.keep?.(at)) {
        // the top live subscriber still holds the point: no hit test; the ones below are covered by it
        answers = live.map((x) => (x === top ? null : { own: [], covered: subs.indexOf(x.s) > subs.indexOf(top.s) }));
      } else {
        const include = live.flatMap((x) => x.layers);
        const results = include.length ? (await perf.time("hitTest:hover", () => view.hitTest(at, { include }))).results : [];
        answers = splitResults(subs, results);
      }
      if (!lastAt) return; // the pointer left the map meanwhile (leave() has ended every hover)
      await Promise.allSettled(subs.map((s, i) => s.hit(answers[i] ? answers[i].own : null, { at, now: lastAt, covered: !!answers[i]?.covered })));
    } catch (err) {
      if (err?.name !== "AbortError") console.warn("Map hover: the hit test failed:", err?.message ?? err);
    } finally {
      busy = false;
      if (again) { again = false; if (!frame) frame = requestAnimationFrame(tick); }
    }
  }
  return {
    // add a subscriber; returns its removal
    add(sub) {
      subs.push(sub);
      subs.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
      return () => { const i = subs.indexOf(sub); if (i >= 0) subs.splice(i, 1); };
    },
    get pointer() { return lastAt; },
  };
}

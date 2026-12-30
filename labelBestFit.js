import { LABELS } from "./config.js";
import { previewLabel } from "./labelExpr.js";
import { groupPositions, labelDistance, placeBest, whereFor } from "./labelBest.js";

// "Best fit" for point labels (section 90): the map side of labelBest.js. For each point layer whose labels are on Best
// fit, the points in view (from its layer view: only what draws, the filter applied) are measured on screen, placed
// (labelBest.placeBest) and handed to the SDK as one label class per position used, each with a where clause naming its
// features. Recomputed when the map stops moving, when the layer view has its features, and when the settings change;
// the layer's labelingInfo is only set again when the positions changed (so setting it can't loop).
//   mapEl: the arcgis-map (its view); watch: reactiveUtils.watch; onNote(layer, text | null): a line for the block
export function createBestFit({ mapEl, watch, onNote = () => {} }) {
  const B = LABELS.BEST;
  const entries = new Map(); // layer -> { build(position, where), settings(), groups, sig, stop, timer }
  const ctx = document.createElement("canvas").getContext("2d");
  const pt2px = (pt) => (Number(pt) || 0) * 4 / 3;
  let viewWatch = null;

  // the text's size on screen as the SDK's collision sees it: the widest line (with the halo, plus WIDTH_PAD_PX: the
  // browser measures with Arial when it lacks the font, a little narrower than the SDK's glyphs) by LINE_HEIGHT x the
  // font per line. Measured on SDK 5.1 for "H-0150" at 10 pt with a 1 pt halo: two labels draw 15 px apart, not 14;
  // side by side 47 px apart, not 46 (the canvas gives 43.7 + 2.7 for the halo).
  function measure(text, s) {
    const px = pt2px(s.font.size);
    ctx.font = `${s.font.italic ? "italic " : ""}${s.font.bold ? "bold " : ""}${px}px "${s.font.family}", Arial, sans-serif`;
    const lines = String(text).split("\n");
    const halo = s.halo?.on ? pt2px(s.halo.size) : 0;
    return { w: Math.max(...lines.map((l) => ctx.measureText(l).width)) + 2 * halo + B.WIDTH_PAD_PX, h: lines.length * px * B.LINE_HEIGHT };
  }

  // the point symbol's size in pt: the largest the renderer names (simple, unique values, class breaks); config's when
  // it doesn't say (size by data, CIM or picture symbols without a size)
  function markerPt(layer) {
    const r = layer.renderer;
    const sizes = [];
    const add = (sym) => {
      if (!sym) return;
      if (typeof sym.size === "number") sizes.push(sym.size);
      else if (typeof sym.width === "number" || typeof sym.height === "number") sizes.push(Math.max(sym.width ?? 0, sym.height ?? 0));
    };
    if (r) {
      add(r.symbol);
      add(r.defaultSymbol);
      for (const i of r.uniqueValueInfos ?? []) add(i.symbol);
      for (const i of r.classBreakInfos ?? []) add(i.symbol);
      const sizeVV = (r.visualVariables ?? []).find((v) => v.type === "size");
      if (sizeVV && typeof sizeVV.maxSize === "number") sizes.push(sizeVV.maxSize);
    }
    return sizes.length ? Math.max(...sizes) : B.MARKER_PT;
  }

  const view = () => mapEl.view;
  const classesFor = (e, layer, groups) => groups.length
    ? groups.map((g) => e.build(g.position, g.ids ? whereFor(layer.objectIdField, g.ids) : null))
    : [e.build(B.ORDER[0], "1=0")]; // nothing placed: a class that labels nothing (its fields stay loaded)

  async function compute(layer) {
    const e = entries.get(layer);
    const v = view();
    if (!e || !v || !v.stationary) return;
    const s = e.settings();
    if (s.minScale && v.scale > s.minScale) return; // labels don't draw at this scale: keep what is set
    let lv;
    try { lv = await v.whenLayerView(layer); } catch { return; }
    // not waiting for lv.updating to settle (it can stay busy for a while); it runs again when the layer view goes idle
    if (!entries.has(layer)) return;
    let features;
    try {
      ({ features } = await lv.queryFeatures({ geometry: v.extent, returnGeometry: true, outFields: ["*"] }));
    } catch (err) {
      console.warn(`Labels: best fit couldn't read "${layer.title}":`, err?.message ?? err);
      return;
    }
    if (entries.get(layer) !== e) return;
    let groups;
    if (features.length > B.MAX_FEATURES) {
      groups = [{ position: B.ORDER[0], ids: null }];
      onNote(layer, LABELS.TEXT.BEST_TOO_MANY(features.length, B.MAX_FEATURES));
    } else {
      onNote(layer, null);
      const oid = layer.objectIdField;
      const mapRect = { x0: 0, y0: 0, x1: v.width, y1: v.height };
      const items = [];
      for (const f of features) {
        const p = f.geometry?.type === "point" ? v.toScreen(f.geometry) : null;
        const id = f.attributes?.[oid];
        if (!p || id === undefined || id === null) continue;
        const text = previewLabel(s.sources, f.attributes);
        if (!text) continue;
        items.push({ id, x: p.x, y: p.y, ...measure(text, s) });
      }
      const markerPx = pt2px(markerPt(layer));
      const placed = placeBest(items, {
        order: B.ORDER, distance: labelDistance(markerPx, B.OFFSET), markerPx, pad: B.PAD_PX,
        dx: pt2px(s.xoffset), dy: -pt2px(s.yoffset), bounds: mapRect,
      });
      // a label with no free position here goes in a last class at the first position: the SDK still draws it if its own
      // (exact) boxes find room, after every placed label (classes earlier in labelingInfo win), and with Hide
      // overlapping labels off it draws anyway
      groups = groupPositions(placed, B.ORDER, B.ORDER[0]);
    }
    const sig = JSON.stringify(groups);
    if (sig === e.sig) return;
    e.sig = sig;
    e.groups = groups;
    layer.labelingInfo = classesFor(e, layer, groups);
    layer.labelsVisible = true;
  }

  function schedule(layer) {
    const e = entries.get(layer);
    if (!e) return;
    clearTimeout(e.timer);
    e.timer = setTimeout(() => compute(layer).catch((err) => console.warn("Labels: best fit failed:", err?.message ?? String(err))), B.DELAY_MS);
  }

  function watchView() {
    if (viewWatch || !view()) return;
    viewWatch = watch(() => view()?.stationary, (still) => { if (still) for (const layer of entries.keys()) schedule(layer); });
  }

  return {
    // on (or settings changed): the classes rebuilt at once from the last positions (the first position at first),
    // then the positions worked out again
    track(layer, { build, settings }) {
      let e = entries.get(layer);
      if (!e) {
        e = { build, settings, groups: [{ position: B.ORDER[0], ids: null }], sig: null, stop: null, timer: 0 };
        entries.set(layer, e);
        view()?.whenLayerView(layer).then((lv) => {
          // initial: the layer view may already be idle by now (then nothing would change to call it)
          if (entries.get(layer) === e) e.stop = watch(() => lv.updating, (busy) => { if (!busy) schedule(layer); }, { initial: true });
        }).catch(() => {});
      }
      Object.assign(e, { build, settings, sig: null });
      layer.labelingInfo = classesFor(e, layer, e.groups);
      layer.labelsVisible = true;
      watchView();
      schedule(layer);
    },
    untrack(layer) {
      const e = entries.get(layer);
      if (!e) return;
      clearTimeout(e.timer);
      e.stop?.remove?.();
      entries.delete(layer);
      onNote(layer, null);
    },
    tracking: (layer) => entries.has(layer),
    // for the console and checks: the positions in use, by layer title
    get state() {
      return Object.fromEntries([...entries].map(([layer, e]) => [layer.title, (e.groups ?? []).map((g) => ({ position: g.position, count: g.ids ? g.ids.length : "all" }))]));
    },
  };
}

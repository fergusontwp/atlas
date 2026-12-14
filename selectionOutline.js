import { perf } from "./perf.js";
import { SELECTION } from "./config.js";
import { activeSymbols, flashGrow } from "./selectionMode.js";
import { highlightColor } from "./highlightColor.js";

// The selected feature, always as an outline with no fill (the SDK's highlight is never requested for the selection).
// Two graphics in a small graphics layer: a thick yellow outline underneath, a thinner black one on top, so yellow shows
// on both sides. It is drawn at once from the clicked or queried graphic's geometry, then replaced by the feature's
// full-precision geometry when that arrives (new graphics added before the old are removed, so there is no gap). A
// polygon (the parcel, as before) gets no-fill outlines, a line two lines, a point two rings (selectionMode.outlineSymbols),
// so a selected road or hydrant stays visible above a multiply plan image too.
// The layer sits directly under the edge-length text (above plans, result copies and the "Within" outline) and never
// takes clicks (no popup, nothing filled to hit).
// Section 61: this is the selection's active feature (the one in the panel). With two or more selected (ACTIVE.MIN_COUNT;
// one feature keeps the plain outline and never flashes) it stands out from the rest of the
// selection (selection-set) by its look candidate (selectionMode.activeSymbols: C, a glow under the outline, by default;
// the glow is the first graphic in this layer, so it draws under the casing and the line), and it flashes when the
// active feature changes by paging, a table row click, a Ctrl+click or a box (one short breath, SELECTION.ACTIVE.FLASH; the
// outline graphics' symbols are replaced on requestAnimationFrame; never with prefers-reduced-motion; never on a plain
// click's or a search's first outline).
export async function setupSelectionOutline({ mapEl, parcel, panel }) {
  const [GraphicsLayer, Graphic] = await $arcgis.import(["@arcgis/core/layers/GraphicsLayer.js", "@arcgis/core/Graphic.js"]);
  const map = mapEl.map;
  const layer = new GraphicsLayer({ id: "selection-outline", title: "Selected feature", listMode: "hide", popupEnabled: false });
  map.add(layer);

  // Directly below the edge lengths, however many plan or result layers are added later (they are inserted just
  // below the edge lengths too, which would otherwise land them above this one).
  const place = () => {
    const edge = map.layers.findIndex((l) => l.id === "edge-lengths");
    const at = map.layers.indexOf(layer);
    if (edge < 0 || at < 0) return;
    const want = at < edge ? edge - 1 : edge;
    if (at !== want) map.reorder(layer, want);
  };
  map.layers.on("change", () => perf.time("layers-change:selection-outline", place));
  place();

  let shownKey = null;
  let token = 0;

  // The feature's full-precision geometry in the view's spatial reference: the parcel from the parcel layer (as before),
  // anything else from its own layer by object id, or the clicked shape when the layer can't be asked.
  async function geometryOf(selection) {
    const source = selection.isParcel ? parcel : selection.layer;
    if (source?.queryFeatures && selection.oid !== null) {
      try {
        const { features } = await source.queryFeatures({ objectIds: [selection.oid], returnGeometry: true, outFields: [], outSpatialReference: mapEl.spatialReference });
        return features[0]?.geometry ?? null;
      } catch (err) {
        if (selection.isParcel || err?.name === "AbortError") throw err;
        console.warn("Couldn't read the selected feature at full precision; outlining the clicked shape:", err);
      }
    }
    return selection.graphic?.geometry ?? null;
  }

  // the new outline goes in before the old one comes out, so there is no frame without one
  let drawn = null; // the geometry outlined now
  // the active look only when it has something to stand out from (ACTIVE.MIN_COUNT selected); one feature: today's outline
  const store = panel.selection?.store;
  const many = () => (store?.count ?? 0) >= SELECTION.ACTIVE.MIN_COUNT;
  const symbolsNow = (type, grow = 0) => activeSymbols(type, { color: highlightColor.get(), candidate: many() ? panel.selection?.look.candidate : "A", grow });
  function draw(geometry) {
    drawn = geometry;
    const fresh = symbolsNow(geometry.type, flashing ? currentGrow : 0).map((symbol) => new Graphic({ geometry, symbol }));
    const old = layer.graphics.toArray();
    layer.addMany(fresh);
    layer.removeMany(old);
  }

  // ---- the flash: the outline's graphics get wider symbols and back, PULSES times over FLASH.MS
  let flashRaf = 0, flashing = false, currentGrow = 0;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  function flash() {
    cancelAnimationFrame(flashRaf);
    flashing = false;
    const F = SELECTION.ACTIVE.FLASH;
    if (!F.ENABLED || reducedMotion?.matches || !drawn || !many()) return;
    flashing = true;
    let t0 = null;
    const frame = (now) => {
      t0 ??= now;
      const t = Math.min(1, (now - t0) / F.MS);
      currentGrow = flashGrow(t, { growPx: F.GROW_PX, pulses: F.PULSES });
      if (drawn) {
        const symbols = symbolsNow(drawn.type, currentGrow);
        layer.graphics.forEach((g, i) => { if (symbols[i]) g.symbol = symbols[i]; });
      }
      if (t < 1) flashRaf = requestAnimationFrame(frame);
      else { flashing = false; currentGrow = 0; }
    };
    flashRaf = requestAnimationFrame(frame);
  }
  const FLASH_SOURCES = new Set(["table", "toggle", "box"]);

  let precise = false; // whether the outline shown is the full-precision one
  async function sync() {
    const selection = panel.selectedFeature();
    const key = selection && `${selection.layer?.id}:${selection.oid}`;
    if (selection && key === shownKey) return; // the same feature again (paging back, a repeat notice): keep it
    const mine = ++token;
    shownKey = key;
    precise = false;
    if (!selection) { cancelAnimationFrame(flashRaf); flashing = false; layer.removeAll(); drawn = null; return; }
    // at once: the clicked or queried shape
    if (selection.graphic?.geometry) draw(selection.graphic.geometry);
    else { layer.removeAll(); drawn = null; }
    if (selection.paged || FLASH_SOURCES.has(selection.source)) flash();
    else { cancelAnimationFrame(flashRaf); flashing = false; }
    try {
      const geometry = await geometryOf(selection);
      if (mine !== token) return; // a newer selection meanwhile
      if (geometry) { draw(geometry); precise = true; }
    } catch (err) {
      if (err?.name !== "AbortError") console.warn("Couldn't outline the selected feature at full precision:", err);
    }
  }

  panel.onSelectionChange(sync);
  highlightColor.onChange(() => { if (drawn) draw(drawn); }); // a new color: the same outline, new symbols
  panel.selection?.look.onChange(() => { if (drawn) draw(drawn); }); // another look candidate
  // the selection going from one feature to several (or back) without the active one changing: restyle the outline
  let wasMany = many();
  store?.subscribe(() => { const now = many(); if (now !== wasMany) { wasMany = now; if (drawn) draw(drawn); } });
  // The selected feature's geometry in the view's spatial reference, at full precision (Measure's "Add selected feature"):
  // the outline's own once it is precise, else read now the way the outline reads it. Null with nothing selected.
  async function selectedGeometry() {
    const selection = panel.selectedFeature();
    if (!selection) return null;
    if (precise && drawn && shownKey === `${selection.layer?.id}:${selection.oid}`) return drawn;
    return geometryOf(selection);
  }
  return { layer, selectedGeometry, flash, get flashing() { return flashing; }, get shown() { return shownKey; }, get precise() { return precise; } };
}

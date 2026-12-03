import { SELECTION } from "./config.js";
import { h } from "./dom.js";
import { visibleInMap } from "./popupSelection.js";
import { tableHide } from "./tablePane.js";
import { highlightColor } from "./highlightColor.js";
import { casingColor } from "./selectionMode.js";

// The selection chip (section 61): with SELECTION.CHIP.MIN_COUNT (2) or more features selected, a chip over the map's
// lower right (a child of #map-host, so it follows the map area and can never cover the right panel): "15 selected",
// then one button per layer ("Parcels 12", "(off)" after a layer that is switched off), "Drawing the first 7,000" when
// the drawing's cap applies, and a clear button. A layer button opens (or selects) that layer's table tab with "Show
// selected only" on; a layer that can't open a table has a button that does nothing but say so. Hidden while a tool owns
// the screen (the workspace, the mosaic, Print: tableHide).
export function setupSelectionChip({ mapEl, selection, panel }) {
  const T = SELECTION.TEXT, store = selection.store;
  const host = document.getElementById("map-host") ?? mapEl.parentElement;
  // a dot in the highlight color on the selection's casing: the chip reads as the selection's
  const swatch = h("span", { class: "selection-chip-swatch", ariaHidden: "true" });
  const paint = () => { const c = highlightColor.get(); swatch.style.background = c; swatch.style.borderColor = `rgba(${casingColor(c, 0.7).join(", ")})`; };
  paint();
  highlightColor.onChange(paint);
  const count = h("span", { class: "selection-chip-count" });
  const layersEl = h("span", { class: "selection-chip-layers" });
  const drawn = h("span", { class: "selection-chip-note", hidden: true });
  const clear = h("calcite-action", { icon: "x", scale: "s", text: T.CHIP_CLEAR, title: T.CHIP_CLEAR, onclick: () => panel.clearSelection() });
  const el = h("div", { class: "selection-chip", role: "group", ariaLabel: T.CHIP_LABEL, hidden: true }, swatch, count, layersEl, drawn, clear);
  host.append(el);
  let table = null; // { showSelected(layer), eligible(layer) } once the attribute table is set up

  let scheduled = false;
  function render() {
    scheduled = false;
    const n = store.count;
    el.hidden = n < SELECTION.CHIP.MIN_COUNT || tableHide.hidden;
    if (el.hidden) return;
    count.textContent = T.CHIP_COUNT(n);
    layersEl.replaceChildren(...[...store.countByLayer()].map(([key, k]) => {
      const layer = selection.layerOf(key);
      const title = layer?.title ?? key;
      const off = layer && !visibleInMap(layer);
      const can = !!layer && !!table?.eligible(layer);
      const b = h("button", { type: "button", class: "selection-chip-layer", title: can ? T.CHIP_LAYER_TIP(title) : T.CHIP_LAYER_NO_TABLE(title),
        ariaDisabled: can ? "false" : "true", onclick: () => { if (can) table.showSelected(layer); } },
      T.CHIP_LAYER(title, k), off ? h("span", { class: "selection-chip-off" }, ` ${T.CHIP_OFF}`) : null);
      return b;
    }));
    const stats = selection.draw?.stats;
    drawn.hidden = !stats?.capped;
    drawn.textContent = stats?.capped ? T.CHIP_DRAWN(SELECTION.MAX_DRAWN) : "";
  }
  const schedule = () => { if (!scheduled) { scheduled = true; queueMicrotask(render); } };
  store.subscribe((state, change) => { if (change.added.length || change.removed.length) schedule(); });
  selection.draw?.onDraw(schedule); // the draw cap, and layers switched on or off (the drawing redraws then)
  tableHide.onChange(schedule);
  render();
  return { el, setTable(t) { table = t; schedule(); }, render };
}

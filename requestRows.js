import { h } from "./dom.js";
import { REQUESTS } from "./config.js";
import { createSymbolCache, symbolKey } from "./requestsLogic.js";

// A request's row (section 81, from the To-Do's, sections 76 to 80), for the Requests tab and For you: the request's own
// map symbol, type · category, the reqid, the status (red "N weekdays unreviewed" when stale), days open, the assignee
// (or "Not forwarded"), the open forward's due day (red when overdue). Never a personal field. Click or Enter:
// requests.open (select, zoom, open the request dialog), whatever the map's filters hide (section 82); a request that
// can't be found gets a one-line note in its row.
//
// The dot (sections 77, 79, 80): the request's own symbol from the requests layer's renderer, as the map draws it:
// symbolUtils.getDisplayedSymbol with the layer's renderer and the request's own attributes (status, category, type…;
// never a personal field), so a renderer on any of its fields works. One lookup per key (requestsLogic.symbolKey: the
// values of the fields the renderer reads); each row draws its own preview with renderPreviewHTML at TAB.SYMBOL_PT. No
// symbol from the renderer: the plain gray dot, and one console line with the reason.
//
// opts: { requests (requests.js) }. Returns { row(r, { rerender }), symbolProbe(rows) }: r is requestsLogic.requestRow's;
// rerender() draws the list again (after a row's note changes).
export function createRequestRows({ requests }) {
  const T = REQUESTS.TEXT, PT = REQUESTS.TAB.SYMBOL_PT;
  const rowNotes = new Map(); // oid -> a one-line note (not found)
  const dayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
  const day = (t) => (Number.isFinite(t) ? dayFormat.format(new Date(t)) : "");

  let warned = false;
  const why = (key, err) => { if (!warned) { warned = true; console.warn(`Requests: no symbol for ${key}; the gray dot is shown:`, err?.message ?? String(err ?? "the renderer gives no symbol for that value")); } };
  const symbols = createSymbolCache(async (renderer, key, attributes) => {
    if (!renderer) return null;
    const [symbolUtils, Graphic] = await $arcgis.import(["@arcgis/core/symbols/support/symbolUtils.js", "@arcgis/core/Graphic.js"]);
    try {
      const symbol = await symbolUtils.getDisplayedSymbol(new Graphic({ attributes: { ...attributes } }), { renderer });
      if (!symbol) why(key, null);
      return symbol ? { symbol, symbolUtils } : null;
    } catch (err) { why(key, err); return null; }
  });
  const symbolFor = (attributes) => { const renderer = requests.layer?.renderer ?? null; return symbols.get(renderer, symbolKey(renderer, attributes), attributes); };
  async function drawDot(dot, attributes) {
    const found = await symbolFor(attributes);
    if (!found) { dot.classList.add("rq-dot-plain"); return; }
    try {
      const node = await found.symbolUtils.renderPreviewHTML(found.symbol, { size: PT, maxSize: PT });
      if (node) dot.replaceChildren(node); else dot.classList.add("rq-dot-plain");
    } catch (err) { why(symbolKey(requests.layer?.renderer, attributes), err); dot.classList.add("rq-dot-plain"); }
  }

  // The console's check (viewer.followups.requestsTab.symbolProbe(), sections 79, 80): for each symbol the listed
  // requests use (by the values of the fields the renderer reads), its type and what its preview produced; then the
  // renderer's own JSON (symbol definitions only, no feature data), to reproduce it elsewhere.
  async function symbolProbe(rows = []) {
    const renderer = requests.layer?.renderer ?? null;
    const fields = [renderer?.field, renderer?.field2, renderer?.field3].filter(Boolean);
    const out = { renderer: renderer?.type ?? null, fields: fields.length ? fields : renderer?.valueExpression ?? null, symbols: {} };
    for (const r of rows) {
      const key = symbolKey(renderer, r.attributes);
      if (key in out.symbols) continue;
      const found = await symbolFor(r.attributes);
      if (!found) { out.symbols[key] = "no symbol (gray dot)"; continue; }
      try {
        const node = await found.symbolUtils.renderPreviewHTML(found.symbol, { size: PT, maxSize: PT });
        const el = node?.querySelector?.("svg, img, canvas") ?? node;
        out.symbols[key] = `${found.symbol.type}: ${el ? `${el.tagName.toLowerCase()} ${el.getAttribute?.("width") ?? el.width ?? "?"}x${el.getAttribute?.("height") ?? el.height ?? "?"}` : "no preview"}`;
      } catch (err) { out.symbols[key] = `${found.symbol.type}: preview failed (${err?.message ?? err})`; }
    }
    console.info("Request symbols:", JSON.stringify(out));
    console.info("The requests layer's renderer (JSON):", JSON.stringify(renderer?.toJSON?.() ?? null));
    return out;
  }

  function row(r, { rerender = () => {} } = {}) {
    const text = (cls, value) => { const d = h("span", { class: cls }); d.textContent = value ?? ""; return d; };
    const dot = h("span", { class: "rq-dot", ariaHidden: "true" });
    drawDot(dot, r.attributes ?? {});
    const line = [text("rq-status", r.status ?? "")];
    if (r.stale) line.push(text("rq-stale", T.STALE(r.staleDays)));
    if (Number.isFinite(r.daysOpen)) line.push(text("rq-days", T.DAYS_OPEN(r.daysOpen)));
    line.push(r.assignedTo ? text("rq-who", r.assignedLabel ?? r.assignedTo) : text("rq-who rq-none", T.NOT_FORWARDED));
    if (Number.isFinite(r.due)) line.push(text(r.overdue ? "rq-due rq-overdue" : "rq-due", T.DUE(day(r.due))));
    const el = h("div", { class: `rq-row${r.stale ? " stale" : ""}`, role: "button", tabIndex: 0 },
      h("div", { class: "rq-row-head" }, dot, text("rq-label", r.label || r.id), text("rq-id", r.id)),
      h("div", { class: "rq-row-line" }, ...line),
      rowNotes.has(r.oid) ? text("rq-row-note", rowNotes.get(r.oid)) : null);
    el.dataset.reqid = r.id ?? "";
    const go = async () => {
      const res = await requests.open(r.oid).catch((err) => { console.warn("Requests: couldn't open the request:", err?.message ?? err); return { ok: false, reason: "not-found" }; });
      if (res?.ok) { rowNotes.delete(r.oid); return; }
      rowNotes.set(r.oid, T.NOT_FOUND(r.id));
      rerender();
    };
    el.addEventListener("click", go);
    el.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); go(); } });
    return el;
  }

  return { row, symbolProbe };
}

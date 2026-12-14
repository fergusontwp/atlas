import { perf } from "./perf.js";
import { LABELS, LAYER_TOOLS } from "./config.js";
import { buildLabelClass } from "./labelExpr.js";
import { kindOf } from "./filterSql.js";
import { h } from "./dom.js";
import { setupEdges } from "./edges.js";
import { createBestFit } from "./labelBestFit.js";
import { BEST_POSITION, createLabelMemory, crsName, fieldSources, geometryDivisors, geometryOffer, geometrySources, gridStep, LINE_SIDES, placementDefaults, placementFor, placementKind, POINT_PLACEMENTS } from "./labelLayers.js";
import { createLayerPicker, createSaveControl } from "./layerPicker.js";
import { createSaveSlot, keepOffered, labelSourcesOk, parseLabels, serializeLabels } from "./layerToolsStore.js";

const clone = (o) => JSON.parse(JSON.stringify(o));
const formatOf = (source) => (source?.format ? clone(source.format) : null); // numbers only: text, dates, coded values have none
const APPLY_DELAY_MS = 60; // sliders fire constantly; labels are redrawn once they settle

// The Labels block (section 5; any layer with a table since section 88): turn a layer's labels on and off, choose what
// they show, and style them. Our labels are one LabelClass on the layer (layer.labelingInfo + layer.labelsVisible). The
// renderer, STYLES and the legend are not touched, and labels follow a filter because only visible features draw.
//
// One state per layer (stable key): the settings labelExpr.js builds from, plus Show labels. The block's own picker
// chooses the layer the controls show; settings apply APPLY_DELAY_MS after the last change, to that layer only, and every
// layer keeps its labels when another is picked. Labels start off for every layer.
// The web map's own labels (labelLayers.createLabelMemory): left alone until our labels go on for that layer; Show labels
// off puts them back exactly; "Use web map labels" is offered for a layer that has some.
// `parcel` keeps its curated LABELS.FIELDS and the edge lengths (shown only while the picker is on the parcels).
export async function setupLabels(mapEl, parcel, panel, { layers } = {}) {
  const block = document.getElementById("labels-block");
  const body = document.getElementById("labels-body");
  const memory = createLabelMemory();
  // Best fit for point layers (section 90): positions chosen per label as the map moves (labelBestFit.js)
  const { watch } = await $arcgis.import("@arcgis/core/core/reactiveUtils.js");
  const bestNotes = new Map(); // layer -> its Best fit line ("too many points"), shown while it is picked
  const best = createBestFit({ mapEl, watch, onNote: (layer, text) => {
    if (text) bestNotes.set(layer, text); else bestNotes.delete(layer);
    if (cur?.layer === layer) renderBestNote();
  } });
  const isBest = (rec) => rec.layer.geometryType === "point" && rec.state?.placement?.position === BEST_POSITION;
  // saving in this browser (revisions item 4): the block's storage slot, set up first (applyNow writes through it)
  let warned = false, restoring = false;
  let layerPicker = null; // the block's layer picker (below), when the app passes the layer set
  const slot = createSaveSlot("labels", { storage: (() => { try { return window.localStorage; } catch { return undefined; } })(),
    onError: (err) => { if (!warned) { warned = true; console.warn("Labels: couldn't use this browser's storage:", err?.message ?? err); } } });

  // ---- label sources of a layer
  function sourcesFor(layer) {
    const sources = []; // { key, label, name?, kind: "text" | "number" | "scaled" | "date" | "domain", format?: {...} }
    const byName = new Map((layer.fields ?? []).map((f) => [f.name, f]));
    if (layer !== parcel) {
      // any other layer: every field by alias (dates, coded values), then the geometry sources its spatial reference
      // allows (labelLayers.js)
      sources.push(...fieldSources(layer.fields, { timeZoneOf: (name) => layer.fieldsIndex?.getTimeZone?.(name), dateFormat: LABELS.DATE_FORMAT }));
      if (layer.geometryType === "polygon" || layer.geometryType === "polyline") {
        const sr = layer.spatialReference;
        const offer = geometryOffer(sr);
        if (!offer.offer) {
          const why = { "web-mercator": "it is in Web Mercator (planar lengths and areas there are too large)", geographic: "it is in a geographic coordinate system (degrees)", unit: `its unit (${offer.unit}) is not metres or feet`, unknown: "its spatial reference is not known" }[offer.reason];
          console.info(`Labels: no area or length sources for "${layer.title}": ${why}.`);
        } else {
          const has = (name) => (name && byName.has(name) ? name : null);
          const info = layer.geometryFieldsInfo;
          sources.push(...geometrySources(layer.geometryType, {
            fields: { area: has(info?.shapeAreaField) ?? has(LABELS.GEOMETRY_AREA.field), length: has(info?.shapeLengthField) ?? has(LABELS.GEOMETRY_LENGTH.field) },
            divisors: geometryDivisors(offer.unit, LABELS.EDGES.UNIT),
            text: LABELS.TEXT,
            hint: LABELS.TEXT.GEOMETRY_HINT(crsName(sr, LABELS.CRS_NAMES)),
          }));
        }
      }
      return sources;
    }
    // the parcels: the curated fields that exist on this layer
    for (const entry of LABELS.FIELDS) {
      const f = byName.get(entry.field);
      if (!f) {
        console.warn(`LABELS.FIELDS: no field named "${entry.field}" on ${layer.title}; skipped`);
        continue;
      }
      const numeric = kindOf(f) === "numeric";
      sources.push({
        key: `field:${entry.field}`, field: entry.field, label: entry.label ?? f.alias ?? entry.field,
        kind: numeric ? "number" : "text",
        format: { decimals: entry.decimals ?? 0, thousands: true, prefix: entry.prefix ?? "", suffix: entry.suffix ?? "" },
      });
    }
    // GIS area (acres or square feet) and perimeter (feet), computed from Shape__Area / Shape__Length.
    const geometrySource = (key, label, field, divisor, decimals, suffix, hint) => {
      if (!byName.has(field)) {
        console.warn(`LABELS: no field named "${field}" on ${layer.title}; "${label}" skipped`);
        return;
      }
      sources.push({ key, label, kind: "scaled", field, divisor, hint, format: { decimals, thousands: true, prefix: "", suffix } });
    };
    const planar = "Calculated from the parcel shape (planar, NAD83 UTM 17N). It differs slightly from the assessor's acreage (CAMA).";
    geometrySource("geom:area:acres", "Area, GIS: acres (calculated from parcel shape)", LABELS.GEOMETRY_AREA.field, LABELS.GEOMETRY_AREA.unitDivisors.acres, 2, " ac", planar);
    geometrySource("geom:area:square-feet", "Area, GIS: square feet (calculated from parcel shape)", LABELS.GEOMETRY_AREA.field, LABELS.GEOMETRY_AREA.unitDivisors["square-feet"], 0, " sq ft", planar);
    geometrySource("geom:perimeter", "Perimeter, GIS (ft)", LABELS.GEOMETRY_LENGTH.field, LABELS.GEOMETRY_LENGTH.unitDivisors[LABELS.EDGES.UNIT], 0, " ft",
      "Total length of the parcel boundary from the parcel shape (planar, NAD83 UTM 17N), in feet.");
    return sources;
  }

  // ---- one record per layer (made the first time it is picked)
  const recs = new Map();
  const keyOf = (layer) => (layers ? layers.keyOf(layer) : "parcel");
  function defaultsFor(rec) {
    const d = clone(LABELS.DEFAULTS);
    const has = (k) => rec.sourceByKey.has(k);
    // the parcels: LABELS.DEFAULTS.field; another layer: its display field, else its first source
    const wanted = rec.layer === parcel ? `field:${d.field}` : `field:${rec.layer.displayField ?? ""}`;
    const primary = has(wanted) ? wanted : rec.sources[0].key;
    const second = rec.layer === parcel && d.field2 && has(`field:${d.field2}`) ? `field:${d.field2}` : "";
    // placement: the default for the layer's geometry type (LABELS.PLACEMENT; polygons have none)
    return { ...d, placement: placementDefaults(rec.layer.geometryType, LABELS.PLACEMENT), show: true, field: primary, field2: second, fmt1: formatOf(rec.sourceByKey.get(primary)), fmt2: second ? formatOf(rec.sourceByKey.get(second)) : null };
  }
  function recFor(layer) {
    const key = keyOf(layer);
    if (recs.has(key) && recs.get(key).layer === layer) return recs.get(key);
    const sources = sourcesFor(layer);
    const rec = { key, layer, sources, sourceByKey: new Map(sources.map((s) => [s.key, s])), timer: 0 };
    rec.state = sources.length ? { ...defaultsFor(rec), show: false } : null; // labels start off for every layer
    recs.set(key, rec);
    return rec;
  }
  // the web map's own labels are showing on this layer (ours are off and it has some, switched on)
  const usingWebMap = (rec) => !rec.state?.show && memory.webMapLabels(rec.key, rec.layer) && rec.layer.labelsVisible !== false;

  // the picked layer's record, and its parts under their old names (the controls read these)
  let cur, state, sources, sourceByKey;
  function use(rec) {
    cur = rec;
    ({ state, sources, sourceByKey } = rec);
  }

  // ---- edge lengths overlay (the parcels only; shares the font, color and halo of the parcel labels)
  const edgeStatus = h("div", { class: "plan-note", role: "status" });
  const parcelRec = parcel ? recFor(parcel) : null;
  const edges = parcelRec?.state ? await setupEdges(mapEl, parcel, panel, {
    style: () => { const st = parcelRec.state; return { color: st.color, haloColor: st.halo.color, haloSize: st.halo.on ? st.halo.size : 0, family: st.fontFamily, bold: st.bold, italic: st.italic }; },
    onStatus: (text) => (edgeStatus.textContent = text),
  }) : null;

  // ---- apply to the layer
  const describe = (rec, key, fmt) => {
    const s = rec.sourceByKey.get(key);
    if (!s) return null;
    if (s.kind === "text") return { kind: "text", field: s.field };
    if (s.kind === "date") return { kind: "date", field: s.field, pattern: s.pattern, timeZone: s.timeZone };
    if (s.kind === "domain") return { kind: "domain", field: s.field };
    return s.kind === "scaled" ? { kind: "scaled", field: s.field, divisor: s.divisor, ...fmt } : { kind: "number", field: s.field, ...fmt };
  };
  function labelSettings(rec) {
    const st = rec.state;
    return {
      sources: [describe(rec, st.field, st.fmt1), st.field2 ? describe(rec, st.field2, st.fmt2) : null].filter(Boolean),
      font: { family: st.fontFamily, size: st.fontSize, bold: st.bold, italic: st.italic },
      color: st.color,
      halo: st.halo,
      xoffset: st.xoffset,
      yoffset: st.yoffset,
      minScale: st.minScale,
      deconflict: st.deconflict,
      placement: placementFor(rec.layer.geometryType, st.placement ?? {}),
    };
  }
  const changeListeners = new Set();
  function applyNow(rec = cur) {
    perf.count("labels:apply");
    if (!rec.state.show) {
      // our labels off: the web map's own labels back exactly (or, with none, labelsVisible as it was)
      best.untrack(rec.layer);
      memory.restore(rec.key, rec.layer);
    } else {
      memory.capture(rec.key, rec.layer); // the first time only
      if (isBest(rec)) {
        // one class per position used, each naming its features (labelBestFit.js sets labelingInfo)
        best.track(rec.layer, { settings: () => labelSettings(rec), build: (position, where) => buildLabelClass({ ...labelSettings(rec), placement: position, where }) });
      } else {
        best.untrack(rec.layer);
        rec.layer.labelingInfo = [buildLabelClass(labelSettings(rec))];
        rec.layer.labelsVisible = true;
      }
    }
    rec.touched = true; // its settings are worth keeping (saving on)
    layerPicker?.render();
    renderClearAll();
    persist();
    for (const fn of changeListeners) fn(rec.layer);
  }
  const apply = (rec = cur) => {
    clearTimeout(rec.timer);
    rec.timer = setTimeout(() => {
      try {
        applyNow(rec);
      } catch (err) {
        console.error(err);
      }
      if (rec === cur) renderNotes();
      if (rec.layer === parcel) edges?.refresh();
    }, APPLY_DELAY_MS);
  };

  // ---- controls
  const field = (label, ...controls) => h("calcite-label", {}, label, ...controls);
  const set = (key, transform = (v) => v) => (e) => {
    state[key] = transform(e.target.value);
    apply();
  };
  const select = (value, options, onChange, label) =>
    h("calcite-select", { scale: "s", label, oncalciteSelectChange: onChange },
      options.map((o) => h("calcite-option", { value: String(o.value), label: o.label, selected: String(o.value) === String(value) })));
  // a label source: a combobox (not a select) so a field's name can show in small text under its alias, and typing
  // finds either (section 88); "" (None) is NONE inside the combobox (source keys start "field:" or "geom:")
  const NONE = "none";
  const sourcePicker = (value, options, onChange, label) =>
    h("calcite-combobox", {
      scale: "s", label, placeholder: label, selectionMode: "single-persist", class: "labels-source",
      oncalciteComboboxChange: (e) => {
        const v = e.target.value === NONE ? "" : e.target.value ?? "";
        if (v !== value) onChange(v);
      },
    }, options.map((o) => h("calcite-combobox-item", {
      value: o.value === "" ? NONE : o.value, heading: o.label, label: o.label, description: o.name || undefined,
      metadata: o.name ? { name: o.name } : undefined, selected: o.value === value,
    })));
  const check = (label, checked, onChange) =>
    h("calcite-label", { layout: "inline" }, h("calcite-checkbox", { checked, oncalciteCheckboxChange: onChange }), label);
  const slider = (value, min, max, onInput, label) =>
    h("calcite-slider", { value, min, max, step: 1, labelHandles: true, label, oncalciteSliderInput: onInput });
  const picker = (value, onChange, label) =>
    // the saturation/brightness field stays on: with the hue strip alone, a grey, black or white (the default text and
    // halo colors) can't change. Input fires while dragging (applied after APPLY_DELAY_MS); Change once at the end and
    // for a typed hex.
    h("calcite-color-picker", { value, scale: "s", format: "hex", channelsDisabled: true, savedDisabled: true, label, oncalciteColorPickerInput: onChange, oncalciteColorPickerChange: onChange });

  // ---- placement (section 88): only the controls for the picked layer's geometry type, and only the placements 2D
  // draws (labelLayers.js): lines a Side (Above · On · Below; always along the line), points a 3 x 3 grid of radio
  // buttons (arrow keys move by row and column), polygons none
  function setPlacement(part) {
    state.placement = { ...state.placement, ...part };
    apply();
  }
  function placementControls() {
    const T = LABELS.TEXT;
    const kind = placementKind(cur.layer.geometryType);
    if (kind === "polygon") return h("div", { class: "plan-note" }, T.POLYGON_NOTE);
    if (kind === "line") {
      return [
        field(T.SIDE, h("calcite-segmented-control", { scale: "s", width: "full", label: T.SIDE, oncalciteSegmentedControlChange: (e) => setPlacement({ side: e.target.value }) },
          Object.keys(LINE_SIDES).map((v) => h("calcite-segmented-control-item", { value: v, checked: state.placement?.side === v }, T.SIDE_NAMES[v])))),
        h("div", { class: "plan-note" }, T.LINE_NOTE),
      ];
    }
    if (kind !== "point") return null;
    const name = `labels-position-${cur.key}`;
    // Best fit (section 90; point layers, not multipoints): a switch above the grid; the grid rests while it is on, and
    // turning it off goes back to the grid's default position
    const bestOn = isBest(cur);
    const bestSwitch = cur.layer.geometryType === "point" ? h("calcite-label", { layout: "inline", class: "labels-best", title: T.BEST_TIP },
      h("calcite-switch", { checked: bestOn, label: T.BEST, oncalciteSwitchChange: (e) => {
        const fixed = placementDefaults(cur.layer.geometryType, LABELS.PLACEMENT).position;
        setPlacement({ position: e.target.checked ? BEST_POSITION : fixed === BEST_POSITION ? "above-center" : fixed });
        render();
      } }), T.BEST) : null;
    const choose = (input) => {
      input.checked = true;
      input.focus();
      setPlacement({ position: input.value });
    };
    const grid = h("div", { class: "labels-grid", role: "radiogroup", ariaLabel: T.POSITION },
      POINT_PLACEMENTS.map((p) => h("input", {
        type: "radio", name, value: p, checked: state.placement?.position === p, ariaLabel: T.GRID_NAMES[p], title: T.GRID_NAMES[p], disabled: bestOn,
        onchange: (e) => { if (e.target.checked) setPlacement({ position: p }); },
        onkeydown: (e) => {
          if (!e.key.startsWith("Arrow")) return;
          e.preventDefault(); // the browser's own arrows move through the nine in a line; here they move in the grid
          choose(grid.querySelector(`input[value="${gridStep(p, e.key)}"]`));
        },
      })));
    return [bestSwitch,
      h("div", { class: `labels-placement${bestOn ? " labels-placement-resting" : ""}` }, h("span", { class: "labels-placement-label" }, T.POSITION), grid),
      bestOn ? h("div", { class: "plan-note" }, T.BEST_NOTE) : null,
      bestOn ? bestNoteEl : null];
  }
  const bestNoteEl = h("div", { class: "plan-note labels-best-note", role: "status" });
  function renderBestNote() {
    const text = cur ? bestNotes.get(cur.layer) ?? "" : "";
    bestNoteEl.textContent = text;
    bestNoteEl.hidden = !text;
  }

  function formatRow(source, fmt) {
    if (!source || !fmt || (source.kind !== "number" && source.kind !== "scaled")) return null;
    return h("div", { class: "labels-format" },
      source.hint ? h("div", { class: "plan-note", style: "grid-column: 1 / -1" }, source.hint) : null,
      field("Decimals", h("calcite-input-number", { scale: "s", min: 0, max: 4, integer: true, value: String(fmt.decimals), oncalciteInputNumberInput: (e) => { fmt.decimals = Number(e.target.value) || 0; apply(); } })),
      check("1,000s separator", fmt.thousands, (e) => { fmt.thousands = e.target.checked; apply(); }),
      field("Before", h("calcite-input-text", { scale: "s", value: fmt.prefix, oncalciteInputTextInput: (e) => { fmt.prefix = e.target.value; apply(); } })),
      field("After", h("calcite-input-text", { scale: "s", value: fmt.suffix, oncalciteInputTextInput: (e) => { fmt.suffix = e.target.value; apply(); } })));
  }

  function onSource(which, key) {
    if (which === 1) {
      state.field = key;
      state.fmt1 = formatOf(sourceByKey.get(key));
    } else {
      state.field2 = key;
      state.fmt2 = key ? formatOf(sourceByKey.get(key)) : null;
    }
    apply();
    render();
  }

  const noteEl = h("div", { class: "plan-note" });
  function renderNotes() {
    noteEl.textContent = usingWebMap(cur)
      ? LABELS.TEXT.WEB_MAP_SHOWING
      : state?.show
        ? LABELS.TEXT.FOLLOWS_FILTER
        : "";
  }

  // the Text, Halo and Position and visibility blocks stay open or closed across a render (a control that re-renders the
  // block, such as Best fit, must not fold the one it sits in); their open state is the user's, for the session
  const openSubBlocks = new Set();
  const subBlock = (heading, ...children) => h("calcite-block", {
    heading, collapsible: true, expanded: openSubBlocks.has(heading),
    oncalciteBlockExpand: (e) => { if (e.target.heading === heading) openSubBlocks.add(heading); },
    oncalciteBlockCollapse: (e) => { if (e.target.heading === heading) openSubBlocks.delete(heading); },
  }, ...children);

  function render() {
    if (!state) {
      body.replaceChildren(h("div", { class: "plan-note" }, LABELS.TEXT.NO_SOURCES));
      return;
    }
    const scaleOptions = [...LABELS.SCALES.map((s) => ({ value: s, label: `1:${s.toLocaleString()}` })), { value: 0, label: "Always (no limit)" }];
    if (state.minScale && !LABELS.SCALES.includes(state.minScale)) scaleOptions.unshift({ value: state.minScale, label: `1:${state.minScale.toLocaleString()}` });
    const sourceOptions = sources.map((s) => ({ value: s.key, label: s.label, name: s.name }));
    const src1 = sourceByKey.get(state.field);
    const src2 = state.field2 ? sourceByKey.get(state.field2) : null;

    body.replaceChildren(...[
      h("calcite-label", { layout: "inline" },
        h("calcite-switch", { checked: state.show, label: "Show labels", oncalciteSwitchChange: (e) => { state.show = e.target.checked; apply(); } }), "Show labels"),
      field("Label by", sourcePicker(state.field, sourceOptions, (v) => onSource(1, v), "Label by")),
      formatRow(src1, state.fmt1),
      field("Second line (optional)", sourcePicker(state.field2, [{ value: "", label: "None" }, ...sourceOptions], (v) => onSource(2, v), "Second line")),
      formatRow(src2, state.fmt2),
      subBlock("Text",
        field("Font", select(state.fontFamily, [...new Set([...LABELS.FONTS, state.fontFamily])].map((f) => ({ value: f, label: f })), set("fontFamily"), "Font")),
        field("Size", slider(state.fontSize, 8, 24, set("fontSize", Number), "Font size")),
        h("div", { class: "labels-inline" },
          check("Bold", state.bold, (e) => { state.bold = e.target.checked; apply(); }),
          check("Italic", state.italic, (e) => { state.italic = e.target.checked; apply(); })),
        field("Color", picker(state.color, (e) => { state.color = String(e.target.value); apply(); }, "Text color"))),
      subBlock("Halo",
        check("Halo", state.halo.on, (e) => { state.halo.on = e.target.checked; apply(); }),
        field("Halo color", picker(state.halo.color, (e) => { state.halo.color = String(e.target.value); apply(); }, "Halo color")),
        field("Halo size", slider(state.halo.size, 0, 4, (e) => { state.halo.size = Number(e.target.value); apply(); }, "Halo size"))),
      subBlock("Position and visibility",
        placementControls(),
        h("div", { class: "labels-inline" },
          field("Horizontal offset", h("calcite-input-number", { scale: "s", value: String(state.xoffset), oncalciteInputNumberInput: set("xoffset", Number) })),
          field("Vertical offset", h("calcite-input-number", { scale: "s", value: String(state.yoffset), oncalciteInputNumberInput: set("yoffset", Number) }))),
        field("Show labels when zoomed in past", select(state.minScale, scaleOptions, set("minScale", Number), "Scale limit")),
        check("Hide overlapping labels", state.deconflict, (e) => { state.deconflict = e.target.checked; apply(); })),
      // the edge lengths: only while the picker is on the parcels (their state doesn't follow the picker)
      cur.layer === parcel && edges ? h("calcite-block", { heading: "Edge lengths (ft)", collapsible: true, expanded: edges.state.on },
        h("calcite-label", { layout: "inline" },
          h("calcite-switch", { checked: edges.state.on, label: "Edge lengths", oncalciteSwitchChange: (e) => (e.target.checked ? edges.on() : edges.off()) }), "Show the length of each side"),
        field("Which parcels", select(edges.state.scope, [{ value: "view", label: "All parcels in view" }, { value: "selected", label: "Selected parcel only" }], (e) => edges.set({ scope: e.target.value }), "Which parcels")),
        // Stacked like the Text block's fields: inside the inline flex row the slider's label shrank to the slider's minimum width.
        field("Decimals", select(edges.state.decimals, [0, 1, 2].map((d) => ({ value: d, label: String(d) })), (e) => edges.set({ decimals: Number(e.target.value) }), "Decimals")),
        field("Size", slider(edges.state.fontSize, 6, 16, (e) => edges.set({ fontSize: Number(e.target.value) }), "Edge font size")),
        edgeStatus,
        h("div", { class: "plan-note" }, "Lengths come from the map geometry (planar, NAD83 UTM 17N), so extra decimals won't match a deed or plat call exactly. A curve drawn as many short segments shows one label with the summed length. Text style is shared with the parcel labels.")) : null,
      h("div", { class: "filter-buttons" },
        h("calcite-button", { scale: "s", appearance: "outline", onclick: () => reset() }, "Reset"),
        memory.webMapLabels(cur.key, cur.layer) ? h("calcite-button", { scale: "s", appearance: "outline", onclick: () => useWebMapLabels() }, LABELS.TEXT.USE_WEB_MAP) : null),
      noteEl,
    ].filter(Boolean));
    renderNotes();
    renderBestNote();
  }

  function reset(rec = cur) {
    if (!rec.state) return;
    Object.assign(rec.state, defaultsFor(rec)); // keeps labels on
    clearTimeout(rec.timer);
    applyNow(rec);
    if (rec.layer === parcel) edges?.refresh();
    if (rec === cur) render();
  }
  // the web map's labels back, and ours off for this layer
  function useWebMapLabels(rec = cur) {
    clearTimeout(rec.timer);
    if (rec.state) rec.state.show = false;
    applyNow(rec);
    if (rec === cur) render();
  }
  function off(rec = cur) {
    if (!rec.state) return;
    clearTimeout(rec.timer);
    rec.state.show = false;
    applyNow(rec);
    if (rec === cur) render();
  }

  // ---- Clear all labels (revisions item 3): under the picker, so it is there whichever layer is picked. Our labels off on
  // every layer, as Show labels off does for one (each layer's web map labels back exactly); every layer keeps its
  // settings, so turning one back on brings them back. Enabled while any layer has ours on, with the count beside it.
  // No confirmation: turning a layer back on undoes it. The edge lengths are not touched.
  const onRecs = () => [...recs.values()].filter((r) => r.state?.show);
  function clearAll() {
    const was = onRecs();
    for (const rec of was) {
      clearTimeout(rec.timer);
      rec.state.show = false;
      applyNow(rec);
    }
    if (was.includes(cur)) render();
    return was.length;
  }
  const clearAllButton = h("calcite-button", { scale: "s", appearance: "outline", kind: "neutral", iconStart: "erase", disabled: true, onclick: () => clearAll() }, LABELS.TEXT.CLEAR_ALL);
  const clearAllCount = h("span", { class: "labels-clear-all-count", role: "status" });
  const clearAllEl = h("div", { class: "labels-clear-all" }, clearAllButton, clearAllCount);
  function renderClearAll() {
    const n = onRecs().length;
    clearAllButton.disabled = n === 0;
    clearAllCount.textContent = n ? LABELS.TEXT.ON_COUNT(n) : "";
  }

  // ---- the layer picker (section 88): its own, above the controls; Labels' pick never changes Filter's (declared at the top)
  if (layers) {
    layerPicker = createLayerPicker({
      set: layers, label: LAYER_TOOLS.TEXT.PICKER_LABEL, icon: "label",
      marked: (layer) => !!recs.get(layers.keyOf(layer))?.state?.show,
      onPick: (key) => { const item = layers.item(key); if (item) { use(recFor(item.layer)); render(); persist(); } },
    });
    block.insertBefore(layerPicker.el, body);
    block.insertBefore(clearAllEl, body);
  }
  const first = (layers && layers.item(layerPicker?.picked)?.layer) ?? parcel;
  if (!first) { block.hidden = true; return null; }
  use(recFor(first));
  render();
  block.hidden = false;

  const recOf = (layerOrTitle) => {
    if (layerOrTitle === undefined || layerOrTitle === null) return cur;
    const item = layers?.find(layerOrTitle);
    if (item) return recFor(item.layer);
    if (layerOrTitle === parcel || layerOrTitle === parcel?.title) return recFor(parcel);
    console.warn("Labels: no layer the block offers matches", layerOrTitle);
    return null;
  };
  const settingsOf = (rec) => {
    if (!rec.state) return null;
    const { show, placement, ...settings } = clone(rec.state);
    return settings;
  };

  // ---- saving in this browser (revisions item 4; layerToolsStore.js): per layer (stable key) Show labels, every setting
  // and the placement, and the picked layer. Written after each change that applies (applyNow: the 60 ms debounce, Reset,
  // Show labels off, Clear all labels) while the block's choice is Save. Session only by default.
  const savedState = () => {
    const out = {};
    for (const rec of recs.values()) if (rec.state && rec.touched) out[rec.key] = { show: !!rec.state.show, settings: settingsOf(rec), placement: clone(rec.state.placement ?? {}) };
    return serializeLabels(layerPicker ? layerPicker.picked : cur?.key, out);
  };
  function persist() {
    if (!restoring && slot.on) slot.write(savedState());
  }
  if (layers) block.append(createSaveControl({ slot, current: savedState }));
  // At startup (app.js, once every module has read the layers' own state): the saved settings back, layers no longer
  // offered dropped from storage, a source a layer lacks now replaced by its default (one console line). Our labels go
  // on through applyNow, which captures the web map's own labels first (Show labels off puts them back exactly).
  function restoreSaved() {
    if (!layers || !slot.on) return;
    const raw = slot.read();
    const saved = parseLabels(raw);
    if (!saved) { if (raw) slot.remove(); return; } // garbage or another version
    const { kept, dropped } = keepOffered(saved.layers, layers.items.map((i) => i.key));
    if (dropped.length) console.info(`Labels: ${dropped.length} saved layer setting(s) dropped (layer no longer in the map or offered).`);
    restoring = true;
    try {
      for (const [key, entry] of Object.entries(kept)) {
        const rec = recFor(layers.item(key).layer);
        if (!rec.state) continue;
        const def = defaultsFor(rec);
        const { settings, missing } = labelSourcesOk(entry.settings, rec.sources.map((s) => s.key), { field: def.field, fmt1: def.fmt1 });
        if (missing.length) console.info(`Labels: saved source(s) ${missing.join(", ")} not on "${rec.layer.title}" now; using its default.`);
        // a number source without its format (or a text one with one) gets the source's own
        const fmtFor = (k, f) => (rec.sourceByKey.get(k)?.format ? (f ?? formatOf(rec.sourceByKey.get(k))) : null);
        Object.assign(rec.state, settings, {
          fmt1: fmtFor(settings.field, settings.fmt1), fmt2: settings.field2 ? fmtFor(settings.field2, settings.fmt2) : null,
          placement: { ...def.placement, ...entry.placement }, show: entry.show,
        });
        rec.touched = true;
        if (entry.show) applyNow(rec);
      }
      if (saved.picked && layers.item(saved.picked)) layerPicker.pick(saved.picked);
      else render();
    } finally {
      restoring = false;
    }
    persist(); // the cleaned state (dropped layers gone)
    renderClearAll();
  }

  return {
    // Console handle: apply({ field: "field:FMV", fontSize: 12, ... }, layerOrTitle?) merges into that layer's state (the
    // picked layer's without one) and applies it, turning its labels on.
    apply(partial = {}, layerOrTitle) {
      const rec = recOf(layerOrTitle);
      if (!rec?.state) return;
      const st = rec.state;
      const placement = partial.placement ? { ...st.placement, ...partial.placement } : st.placement;
      Object.assign(st, partial, { show: partial.show ?? true, placement });
      // A new source brings its own default format unless the call gives one.
      if (partial.field && !partial.fmt1 && rec.sourceByKey.has(partial.field)) st.fmt1 = formatOf(rec.sourceByKey.get(partial.field));
      if (partial.field2 && !partial.fmt2 && rec.sourceByKey.has(partial.field2)) st.fmt2 = formatOf(rec.sourceByKey.get(partial.field2));
      if (partial.field2 === "") st.fmt2 = null;
      clearTimeout(rec.timer);
      applyNow(rec);
      if (rec.layer === parcel) edges?.refresh();
      if (rec === cur) render();
    },
    reset: (layerOrTitle) => { const rec = recOf(layerOrTitle); if (rec) reset(rec); },
    off: (layerOrTitle) => { const rec = recOf(layerOrTitle); if (rec) off(rec); },
    // pick a layer in the block's picker (the row action and the console)
    pick(layerOrTitle, { focus = false } = {}) {
      const item = layers?.find(layerOrTitle);
      if (!item) { console.warn("Labels: no layer the block offers matches", layerOrTitle); return false; }
      layerPicker.pick(item.key, { focus });
      return true;
    },
    get picked() { return cur.layer; },
    // our labels off on every layer, settings kept (revisions item 3); gives how many were on
    clearAll,
    // Best fit (section 90): the positions in use per layer, { title: [{ position, count }] }
    get bestFit() { return best.state; },
    // the saved settings back (revisions item 4): app.js calls it once at startup
    restoreSaved,
    get saving() { return slot.on; },
    // our labels are on for this layer (the row action's state)
    labelsOn: (layer) => !!recs.get(keyOf(layer))?.state?.show,
    onChange(fn) { changeListeners.add(fn); return () => changeListeners.delete(fn); },
    // Console handle for the edge overlay: viewer.labels.edges.on() / off() / state.
    edges: edges ? { on: () => { edges.on(); render(); }, off: () => { edges.off(); render(); }, now: edges.now, get state() { return edges.state; }, layer: edges.layer } : null,
    get state() {
      const layersState = {};
      for (const rec of recs.values()) layersState[rec.layer.title] = { on: !!rec.state?.show, settings: settingsOf(rec), placement: rec.state?.placement ?? null };
      return { ...clone(state ?? {}), picked: cur.layer.title, layers: layersState };
    },
    get layerInfo() {
      return { labelsVisible: cur.layer.labelsVisible, labelingInfo: (cur.layer.labelingInfo ?? []).map((c) => c.toJSON?.() ?? c) };
    },
  };
}

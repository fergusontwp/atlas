import { FILTER, LAYER_TOOLS } from "./config.js";
import { buildWhere, combineWithOriginal, kindOf, FilterError, OPERATORS } from "./filterSql.js";
import { h } from "./dom.js";
import { layerFilter, onAnyChange, ownerOf, tablePartModel } from "./layerFilter.js";
import { countText, othersModel } from "./layerTools.js";
import { createLayerPicker, createSaveControl } from "./layerPicker.js";
import { checkFilter, createSaveSlot, filterEntry, keepOffered, parseFilters, serializeFilters } from "./layerToolsStore.js";
import { toast } from "./toast.js";

const COUNTING_DELAY_MS = 250; // quick counts never flash "Counting…"

// The Filter block (sections 5, 73, 78; any layer with a table since section 88): sets a layer's definitionExpression (the
// web map's own expression AND the user's filter) and shows how many features are visible out of the total.
//
// One state per layer, keyed by the stable layer key (section 50), never by title: { match, conditions, rawSql }, the
// counts and the distinct values per field. The block's picker chooses the layer the block shows; one renderer draws both
// views (the compact block and the map-anchored editor) from that layer's state, and each layer's filter stays on while
// another is picked. Each layer's filter is the tool part of its layerFilter owner (section 73), made on demand; the
// owner captures the web map's own expression the first time it is made, before anything is set.
//
// `parcel` keeps its own rules: FILTER.INCLUDE_FIELDS / EXCLUDE_FIELDS, COUNT_LABEL ("parcels"), and `original` (its web
// map expression, read by pointInfo.js). `layers` is the shared layer set (layerPicker.createLayerSet). `selectedObjectId`
// comes from the parcel panel; `clearSelection` (optional) runs when the selected parcel no longer passes (the app leaves
// it out: the selection follows a filter itself, selectionLifecycle.js).
export async function setupFilter(mapEl, parcel, { clearSelection, selectedObjectId, layers } = {}) {
  const block = document.getElementById("filter-block");
  const body = document.getElementById("filter-body");
  const countEl = document.getElementById("filter-count");
  const dialog = document.getElementById("filter-dialog");
  const dialogBody = document.getElementById("filter-dialog-body");
  const dialogCountEl = document.getElementById("filter-dialog-count");
  const dialogTitleEl = document.getElementById("filter-dialog-title");

  // Counts always pass an explicit where, never relying on the layer's expression being applied.
  const countWhere = (expression) => (expression && String(expression).trim() ? expression : "1=1");
  const blank = () => ({ field: "", op: "", value: "", value2: "" });
  const freshState = () => ({ match: FILTER.DEFAULT_MATCH, conditions: [blank()], rawSql: null });

  // ---- the fields a layer offers: every field but the types left out (kindOf), by alias, in layer field order; the
  // parcel layer alone follows FILTER.INCLUDE_FIELDS / EXCLUDE_FIELDS
  function fieldsOf(layer) {
    const fieldInfo = {}; // name -> { name, alias, kind, type, domain }
    const offered = [];
    const isParcel = layer === parcel;
    const byName = new Map((layer.fields ?? []).map((f) => [f.name, f]));
    const names = isParcel && FILTER.INCLUDE_FIELDS.length ? FILTER.INCLUDE_FIELDS : (layer.fields ?? []).map((f) => f.name);
    for (const name of names) {
      const f = byName.get(name);
      if (!f) {
        console.warn(`FILTER.INCLUDE_FIELDS: no field named "${name}" on ${layer.title}`);
        continue;
      }
      const kind = kindOf(f);
      if (!kind || (isParcel && FILTER.EXCLUDE_FIELDS.includes(name))) continue;
      fieldInfo[name] = { name, alias: f.alias || name, kind, type: f.type, domain: f.domain ?? null };
      offered.push(fieldInfo[name]);
    }
    return { fieldInfo, offered };
  }

  // ---- saving in this browser (revisions item 4; layerToolsStore.js): per layer (stable key) the tool's own filter
  // (match, conditions, raw SQL, as last applied) and the picked layer; never the table's or the activity part, counts or
  // distinct values. Written after each Apply and Clear while the block's choice is Save. Session only by default.
  let warned = false;
  const slot = createSaveSlot("filters", { storage: (() => { try { return window.localStorage; } catch { return undefined; } })(),
    onError: (err) => { if (!warned) { warned = true; console.warn("Filter: couldn't use this browser's storage:", err?.message ?? err); } } });
  let restoring = false;
  function savedState() {
    const out = {};
    for (const rec of recs.values()) {
      if (!toolOnFor(rec)) continue;
      const entry = filterEntry(JSON.parse(rec.applied), rec.fieldInfo);
      if (entry) out[rec.key] = entry;
    }
    return serializeFilters(picker ? picker.picked : cur?.key, out);
  }
  function persist() {
    if (!restoring && slot.on) slot.write(savedState());
  }

  // ---- one record per layer (made the first time the layer is picked or filtered)
  const recs = new Map(); // stable key -> record
  function recFor(layer) {
    const key = layers ? layers.keyOf(layer) : "parcel";
    if (recs.has(key) && recs.get(key).layer === layer) return recs.get(key);
    const owner = layerFilter(layer); // captures the web map's own expression the first time
    const rec = {
      key, layer, owner, original: owner.base, ...fieldsOf(layer),
      state: freshState(), applied: null, counts: { total: null, visible: null, counting: false }, distinct: new Map(),
      sequence: 0, inflight: null, countingTimer: 0, totalAsked: false,
    };
    rec.applied = JSON.stringify(rec.state);
    owner.onChange((what) => {
      // the table's or the activity part changed: the visible count again; the table section follows
      if (what !== "tool") recount(rec);
      if (rec === cur) renderTablePart();
      onOthersChange();
    });
    recs.set(key, rec);
    return rec;
  }
  const nameOf = (rec) => (rec.layer === parcel ? FILTER.COUNT_LABEL : rec.layer.title);
  const titleOf = (rec) => (rec.layer === parcel ? FILTER.COUNT_LABEL : rec.layer.title);
  // the layer's name as the picker lists it ("Parcels"), for the saved-filter notice and the panel's line
  const labelOf = (rec) => layers?.item(rec.key)?.label ?? rec.layer.title;

  // the picked layer's record, and its parts under their old names (the builder reads these)
  let cur, owner, original, fieldInfo, offered, state, counts, distinct;
  function use(rec) {
    cur = rec;
    ({ owner, original, fieldInfo, offered, state, counts, distinct } = rec);
  }
  const resetState = (rec = cur) => {
    Object.assign(rec.state, freshState());
  };

  // ---- counts
  function renderCount() {
    const text = countText(counts, nameOf(cur), FILTER.TEXT); // a hidden layer: the picker's own line says so
    const empty = !counts.counting && counts.visible === 0 && counts.total !== 0;
    for (const el of [countEl, dialogCountEl]) {
      el.replaceChildren(...[
        counts.counting ? h("calcite-loader", { inline: true, scale: "s", label: "Counting" }) : null,
        text,
        // Clear filter clears this block's own part; when only the table's part empties the map, its own section's Clear does
        empty && toolOn() ? h("span", {}, " ", h("calcite-link", { onclick: () => clear() }, "Clear filter")) : null,
      ].filter((c) => c !== null));
      el.classList.toggle("empty", empty);
    }
    block.description = text; // stays visible when the block is collapsed
    if (dialogTitleEl) dialogTitleEl.textContent = FILTER.TEXT.EDITOR_TITLE(titleOf(cur));
  }

  function beginCounting(rec) {
    clearTimeout(rec.countingTimer);
    rec.countingTimer = setTimeout(() => {
      rec.counts.counting = true;
      if (rec === cur) renderCount();
    }, COUNTING_DELAY_MS);
  }
  function endCounting(rec) {
    clearTimeout(rec.countingTimer);
    rec.counts.counting = false;
  }

  // the total: once per layer, the first time it is picked (or filtered), with the web map's own expression only
  async function ensureTotal(rec) {
    if (rec.totalAsked) return;
    rec.totalAsked = true;
    try {
      const where = countWhere(rec.original);
      const [total, visible] = await Promise.all([
        rec.layer.queryFeatureCount({ where }),
        rec.owner.full() === rec.original ? null : rec.layer.queryFeatureCount({ where: countWhere(rec.owner.full()) }),
      ]);
      rec.counts.total = total;
      if (rec.counts.visible === null) rec.counts.visible = visible ?? total;
    } catch (err) {
      rec.totalAsked = false;
      console.warn(`Couldn't count ${rec.layer.title}:`, err?.message ?? err);
    }
    if (rec === cur) renderCount();
    onOthersChange();
  }

  // ---- messages (drawn under the builder, in both views)
  let messageData = null;
  function showMessage(kind, title, text) {
    messageData = { kind, title, text };
    render();
  }
  function clearMessage() {
    if (!messageData) return;
    messageData = null;
    render();
  }
  const messageNode = () =>
    messageData
      ? h("calcite-notice", { kind: messageData.kind, scale: "s", width: "auto", open: true },
          h("div", { slot: "title" }, messageData.title), h("div", { slot: "message" }, messageData.text))
      : null;

  // ---- suggestions for string fields: distinct values, fetched when a field is first chosen (per layer). A layer whose
  // service can't return distinct values (capabilities.query.supportsDistinct, the 5.1 name of the service's advanced
  // queries) gets the plain text box at once.
  async function loadDistinct(rec, name) {
    if (rec.distinct.has(name)) return;
    if (rec.layer.capabilities?.query?.supportsDistinct === false) {
      rec.distinct.set(name, null);
      return;
    }
    rec.distinct.set(name, undefined); // pending
    try {
      const result = await rec.layer.queryFeatures({
        where: countWhere(rec.original),
        returnDistinctValues: true,
        returnGeometry: false,
        outFields: [name],
        orderByFields: [name],
        num: FILTER.MAX_DISTINCT + 1,
      });
      const values = result.features.map((f) => f.attributes[name]).filter((v) => v !== null && v !== undefined && v !== "");
      rec.distinct.set(name, values.length > FILTER.MAX_DISTINCT ? null : values.map(String));
    } catch (err) {
      console.warn(`Couldn't list the values of ${name}; using a plain text box:`, err);
      rec.distinct.set(name, null);
    }
  }

  // ---- builder UI (one renderer; `compact` shows only the first condition)
  function opsFor(cond) {
    const info = fieldInfo[cond.field];
    return info ? OPERATORS[info.kind] : [];
  }
  function onField(cond, name) {
    const before = fieldInfo[cond.field]?.kind;
    cond.field = name;
    const info = fieldInfo[name];
    if (!info) {
      cond.op = "";
    } else if (info.kind !== before || !opsFor(cond).some((o) => o.id === cond.op)) {
      cond.op = OPERATORS[info.kind][0].id;
    }
    cond.value = "";
    cond.value2 = "";
    render();
    if (info?.kind === "string" && !codedValues(info) && !distinct.has(name)) {
      const rec = cur;
      loadDistinct(rec, name).then(() => {
        if (rec === cur && state.conditions.some((c) => c.field === name)) render();
      });
    }
  }
  function onOp(cond, id) {
    const arity = (a) => a?.arity;
    const prev = arity(opsFor(cond).find((o) => o.id === cond.op));
    cond.op = id;
    const next = arity(opsFor(cond).find((o) => o.id === id));
    if (prev !== next) {
      cond.value = next === "list" ? [] : "";
      cond.value2 = "";
    }
    render();
  }

  const codedValues = (info) => (info?.domain?.type === "coded-value" ? info.domain.codedValues : null);

  // A combobox of { value, label } items. Multiple selection for "is one of".
  function combo({ items, multiple, custom, current, placeholder, disabled, onChange }) {
    const chosen = new Set((Array.isArray(current) ? current : [current]).map(String));
    return h("calcite-combobox", {
      selectionMode: multiple ? "multiple" : "single", allowCustomValues: custom, scale: "s",
      placeholder, label: placeholder, disabled: !!disabled,
      oncalciteComboboxChange: (e) =>
        onChange(multiple ? e.target.selectedItems.map((i) => i.value) : (e.target.value ?? "") || ""),
    }, items.map((i) => h("calcite-combobox-item", { value: i.value, heading: i.label, selected: chosen.has(String(i.value)) })));
  }

  function valueControls(cond) {
    const info = fieldInfo[cond.field];
    const operator = opsFor(cond).find((o) => o.id === cond.op);
    if (!info || !operator || operator.arity === 0) return [];
    const enter = (e) => e.key === "Enter" && apply();
    const list = operator.arity === "list";
    const pickable = ["eq", "ne", "in", "notIn"].includes(cond.op);

    if (info.kind === "date") {
      const range = operator.arity === 2;
      return [h("calcite-input-date-picker", {
        scale: "s", range, label: "Date", overlayPositioning: "fixed",
        value: range ? [cond.value || "", cond.value2 || ""] : cond.value || "",
        oncalciteInputDatePickerChange: (e) => {
          const v = e.target.value;
          if (range) [cond.value, cond.value2] = Array.isArray(v) ? [v[0] ?? "", v[1] ?? ""] : ["", ""];
          else cond.value = Array.isArray(v) ? v[0] ?? "" : v ?? "";
        },
      })];
    }

    const coded = codedValues(info);
    if (pickable && coded) {
      return [combo({
        items: coded.map((c) => ({ value: String(c.code), label: c.name })), multiple: list, custom: false,
        current: cond.value, placeholder: "Choose",
        onChange: (v) => (cond.value = v),
      })];
    }

    if (pickable && info.kind === "string") {
      const values = distinct.get(info.name);
      if (values !== null) {
        return [combo({
          items: (values ?? []).map((v) => ({ value: v, label: v })), multiple: list, custom: true,
          current: cond.value, disabled: values === undefined,
          placeholder: values === undefined ? "Loading values…" : list ? "Choose or type values" : "Choose or type a value",
          onChange: (v) => (cond.value = v),
        })];
      }
    }

    if (list) {
      return [h("calcite-input-text", {
        scale: "s", placeholder: "Separate values with commas",
        value: Array.isArray(cond.value) ? cond.value.join(", ") : "",
        oncalciteInputTextInput: (e) => (cond.value = e.target.value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)),
        onkeydown: enter,
      })];
    }
    const make = (key) => {
      if (info.kind === "numeric") {
        return h("calcite-input-number", {
          scale: "s", value: cond[key] ?? "", placeholder: key === "value2" ? "to" : "value",
          oncalciteInputNumberInput: (e) => (cond[key] = e.target.value), onkeydown: enter,
        });
      }
      return h("calcite-input-text", {
        scale: "s", value: cond[key] ?? "", placeholder: key === "value2" ? "to" : "value",
        oncalciteInputTextInput: (e) => (cond[key] = e.target.value), onkeydown: enter,
      });
    };
    return operator.arity === 2 ? [make("value"), make("value2")] : [make("value")];
  }

  function conditionRow(cond, { disabled = false, onRemove } = {}) {
    const field = h("calcite-combobox", {
      selectionMode: "single", scale: "s", placeholder: "Choose a field", label: "Field",
      oncalciteComboboxChange: (e) => onField(cond, e.target.value || ""),
    }, offered.map((f) => h("calcite-combobox-item", {
      value: f.name, heading: f.alias, selected: f.name === cond.field,
      // the field name in small text when the alias differs (section 88); typing finds either
      description: f.alias !== f.name ? f.name : undefined, metadata: { name: f.name },
    })));
    const ops = opsFor(cond);
    const op = h("calcite-select", {
      scale: "s", label: "Operator", disabled: ops.length === 0,
      oncalciteSelectChange: (e) => onOp(cond, e.target.value),
    }, ops.map((o) => h("calcite-option", { value: o.id, label: o.label, selected: o.id === cond.op })));
    const row = h("div", { class: "filter-row" },
      h("calcite-label", {}, "Field", field),
      h("div", { class: "filter-op-value" }, op, h("div", { class: "filter-values" }, valueControls(cond))),
      onRemove ? h("calcite-button", { class: "filter-remove", scale: "s", appearance: "transparent", kind: "danger", iconStart: "trash", onclick: onRemove }, "Remove") : null);
    if (disabled) {
      row.querySelectorAll("calcite-combobox, calcite-select, calcite-input-text, calcite-input-number, calcite-input-date-picker, calcite-button")
        .forEach((el) => (el.disabled = true));
    }
    return row;
  }

  const activeConditions = () => state.conditions.filter((c) => c.field);
  const isSimple = () => state.rawSql === null && activeConditions().length <= 1;

  function summaryText() {
    if (state.rawSql !== null) return "Custom SQL";
    const n = activeConditions().length;
    return `${n} conditions, match ${state.match === "OR" ? "any" : "all"}`;
  }

  const buttons = (compact) =>
    h("div", { class: "filter-buttons" },
      h("calcite-button", { scale: "s", onclick: () => apply() }, "Apply"),
      h("calcite-button", { scale: "s", appearance: "outline", onclick: () => clear() }, "Clear"),
      h("calcite-button", { scale: "s", appearance: "transparent", iconStart: "launch", label: compact ? "Expand" : "Open filter editor", title: "Open the larger filter editor", onclick: () => openDialog() }, compact ? "Expand" : null));

  // ---- the SQL section of the expanded view
  function previewSql() {
    try {
      return { sql: buildWhere({ ...state, rawSql: null }, fieldInfo) ?? "", error: null };
    } catch (err) {
      if (!(err instanceof FilterError)) throw err;
      return { sql: "", error: err.message };
    }
  }
  let previewEl = null;
  function updatePreview() {
    if (!previewEl || state.rawSql !== null) return;
    const { sql, error } = previewSql();
    previewEl.value = error ? `(incomplete: ${error})` : sql || "(no filter)";
  }

  function sqlSection() {
    const raw = state.rawSql !== null;
    const toggle = h("calcite-switch", {
      checked: raw, label: "Edit SQL directly",
      oncalciteSwitchChange: (e) => {
        state.rawSql = e.target.checked ? previewSql().sql : null;
        render();
      },
    });
    previewEl = h("calcite-text-area", {
      rows: 4, scale: "s", readOnly: !raw, label: "SQL where clause", placeholder: raw ? "e.g. pct_floodplain > 50" : "",
      value: raw ? state.rawSql : "",
      oncalciteTextAreaInput: (e) => {
        if (state.rawSql !== null) state.rawSql = e.target.value;
      },
    });
    updatePreview();
    return h("div", { class: "filter-sql" },
      h("calcite-label", { layout: "inline" }, "Edit SQL directly", toggle),
      previewEl,
      raw ? h("calcite-button", { scale: "s", appearance: "outline", onclick: () => { state.rawSql = null; render(); } }, "Back to builder") : null,
      h("div", { class: "plan-note" }, "Contains, starts with and ends with ignore case; % and _ typed in a value act as wildcards."));
  }

  // ---- one renderer for both views
  function renderBuilder(host, { compact }) {
    if (compact) {
      host.replaceChildren(...[
        isSimple()
          ? conditionRow(state.conditions[0])
          : h("div", {}, h("div", { class: "filter-summary" }, summaryText()),
              h("calcite-button", { scale: "s", appearance: "outline", iconStart: "pencil", onclick: () => openDialog() }, "Edit")),
        buttons(true),
        messageNode(),
      ].filter(Boolean));
      return;
    }
    const raw = state.rawSql !== null;
    const match = h("calcite-segmented-control", {
      scale: "s", disabled: raw,
      oncalciteSegmentedControlChange: (e) => {
        state.match = e.target.value;
        updatePreview();
      },
    }, h("calcite-segmented-control-item", { value: "AND", checked: state.match === "AND" }, "ALL"),
       h("calcite-segmented-control-item", { value: "OR", checked: state.match === "OR" }, "ANY"));
    host.replaceChildren(...[
      h("calcite-label", {}, "Match", match, " of these conditions"),
      ...state.conditions.map((c) =>
        conditionRow(c, {
          disabled: raw,
          onRemove: state.conditions.length > 1 ? () => { state.conditions.splice(state.conditions.indexOf(c), 1); render(); } : undefined,
        })),
      h("calcite-button", { scale: "s", appearance: "outline", iconStart: "plus", disabled: raw, onclick: () => { state.conditions.push(blank()); render(); } }, "Add condition"),
      sqlSection(),
      messageNode(),
    ].filter(Boolean));
  }

  function render() {
    renderBuilder(body, { compact: true });
    if (!dialog.closed) renderBuilder(dialogBody, { compact: false });
  }

  function openDialog() {
    dialog.closed = false;
    render();
    fitEditor();
  }
  function closeDialog() {
    dialog.closed = true;
  }

  // ---- keep the editor inside the map area and clear of the legend
  // The editor is anchored to the right edge of #map-host, so the shell layout moves it when the parcel
  // panel opens, closes or is resized. These helpers only cap its height (it scrolls inside) and
  // animate the move.
  const mapHost = document.getElementById("map-host");
  const GUTTER = 12;
  function fitEditor() {
    if (dialog.closed) return;
    const host = mapHost.getBoundingClientRect();
    // Where the editor will rest (its layout position, ignoring any slide in progress).
    const editorRight = host.right - GUTTER;
    const editorLeft = editorRight - dialog.offsetWidth;
    // The parcel search box sits in the top-left corner; when the map area is too narrow for both side by side,
    // the editor steps down below it.
    const search = mapHost.querySelector(".parcel-search");
    const searchBox = search ? search.getBoundingClientRect() : null;
    const top = searchBox && searchBox.right + GUTTER > editorLeft ? Math.ceil(searchBox.bottom - host.top + GUTTER) : GUTTER;
    let maxHeight = host.height - top - GUTTER;
    const legend = mapHost.querySelector("#legend-wrap");
    const legendBox = legend && legend.style.display !== "none" ? legend.getBoundingClientRect() : null;
    if (legendBox && legendBox.height > 0) {
      const sideBySide = legendBox.right <= editorLeft || legendBox.left >= editorRight;
      if (!sideBySide) maxHeight = Math.min(maxHeight, legendBox.top - host.top - top - GUTTER);
    }
    dialog.style.setProperty("--filter-editor-top", `${top}px`);
    dialog.style.setProperty("--filter-editor-max-height", `${Math.max(160, Math.floor(maxHeight))}px`);
  }
  let lastHostRight = mapHost.getBoundingClientRect().right;
  let lastHostChange = 0;
  const observer = new ResizeObserver(() => {
    const right = mapHost.getBoundingClientRect().right;
    const now = performance.now();
    const shift = lastHostRight - right;
    // A single jump (panel opened or closed) slides over 200 ms; a drag of the panel's handle just follows.
    if (!dialog.closed && Math.abs(shift) > 1 && now - lastHostChange > 120) {
      dialog.style.transition = "none";
      dialog.style.transform = `translateX(${shift}px)`;
      dialog.getBoundingClientRect(); // commit the starting position
      dialog.style.transition = "transform 200ms ease";
      dialog.style.transform = "";
    }
    lastHostRight = right;
    lastHostChange = now;
    fitEditor();
  });
  observer.observe(mapHost);
  const legendWatch = new MutationObserver(fitEditor);
  const watchLegend = () => {
    const legend = mapHost.querySelector("#legend-wrap");
    if (legend) {
      new ResizeObserver(fitEditor).observe(legend);
      legendWatch.observe(legend, { attributes: true, attributeFilter: ["style"] });
    }
  };
  watchLegend();
  mapHost.addEventListener("parcel-search-resize", fitEditor); // the search group's height (search modes, search.js)
  dialog.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDialog();
  });

  // Zoom to whatever the applied filter shows on a layer (the picked one), using the expression currently on it.
  async function zoomToResults(rec = cur) {
    try {
      const { extent, count: n } = await rec.layer.queryExtent({ where: countWhere(rec.layer.definitionExpression) });
      if (!extent || n === 0) {
        if (rec === cur) showMessage("warning", "Nothing to zoom to", FILTER.TEXT.NOTHING_TO_ZOOM(nameOf(rec)));
        return;
      }
      await mapEl.goTo(extent);
    } catch (err) {
      if (err?.name === "AbortError") return;
      console.warn("Couldn't zoom to the results:", err);
      if (rec === cur) showMessage("danger", "Couldn't zoom to the results", err?.message ?? String(err));
    }
  }
  document.getElementById("filter-dialog-zoom").addEventListener("click", () => zoomToResults());
  document.getElementById("filter-dialog-apply").addEventListener("click", () => apply());
  document.getElementById("filter-dialog-clear").addEventListener("click", () => clear());
  document.getElementById("filter-dialog-close").addEventListener("click", closeDialog);
  // Typing in a value doesn't redraw; keep the SQL preview current once the control's own handler has run.
  for (const type of ["calciteInputTextInput", "calciteInputNumberInput", "calciteComboboxChange", "calciteInputDatePickerChange", "calciteSelectChange"]) {
    dialogBody.addEventListener(type, () => setTimeout(updatePreview, 0));
  }

  // ---- apply / clear (each on one layer's record; the picked layer's unless the console names another)
  // Resolves to whether the filter went on. quiet: no message in the block (the startup restore says it its own way).
  async function apply(rawWhere, rec = cur, { quiet = false } = {}) {
    if (typeof rawWhere === "string") rec.state.rawSql = rawWhere;
    if (rec === cur) clearMessage();
    let userWhere;
    try {
      userWhere = buildWhere(rec.state, rec.fieldInfo);
    } catch (err) {
      if (!(err instanceof FilterError)) throw err;
      if (rec === cur && !quiet) showMessage("danger", "Check the filter", err.message);
      else console.warn(`Filter on ${rec.layer.title}:`, err.message);
      return false;
    }
    return commit(rec, userWhere, { quiet });
  }

  // Count with the exact expression first, then apply it, so a bad expression never reaches the layer.
  async function commit(rec, userWhere, { quiet = false } = {}) {
    const combined = combineWithOriginal(rec.original, userWhere);
    const request = ++rec.sequence;
    rec.inflight?.abort();
    const controller = (rec.inflight = new AbortController());
    beginCounting(rec);
    ensureTotal(rec);
    let applied = false;
    try {
      // the count and the selection check use the whole expression it makes (with the table's part, if any)
      const whole = rec.owner.full(combined);
      const visible = await rec.layer.queryFeatureCount({ where: countWhere(whole) }, { signal: controller.signal });
      if (request !== rec.sequence) return;
      rec.owner.setTool(combined);
      rec.counts.visible = visible;
      rec.applied = JSON.stringify(rec.state);
      applied = true;
      persist();
      if (rec.layer === parcel) await dropFilteredOutSelection(rec, whole, request, controller.signal);
    } catch (err) {
      if (request !== rec.sequence || err?.name === "AbortError") return applied;
      console.warn("Filter query failed:", err);
      if (rec === cur && !quiet) showMessage("danger", "That filter didn't work", err?.message ?? String(err));
    }
    if (request === rec.sequence) {
      endCounting(rec);
      if (rec === cur) renderCount();
      onOthersChange();
    }
    return applied;
  }

  // If the selected parcel no longer passes the filter, clear it the same way hiding the layer does.
  async function dropFilteredOutSelection(rec, combined, request, signal) {
    const oid = selectedObjectId?.();
    if (oid === null || oid === undefined) return;
    try {
      const stillThere = await rec.layer.queryFeatureCount({ objectIds: [oid], where: countWhere(combined) }, { signal });
      if (request === rec.sequence && stillThere === 0) clearSelection?.();
    } catch (err) {
      if (err?.name !== "AbortError") console.warn("Couldn't check the selected parcel against the filter:", err);
    }
  }

  async function clear(rec = cur) {
    resetState(rec);
    if (rec === cur) clearMessage();
    rec.sequence++;
    rec.inflight?.abort();
    endCounting(rec);
    rec.owner.setTool(null); // the table's part, if any, stays
    rec.applied = JSON.stringify(rec.state);
    persist();
    if (rec.counts.total !== null && rec.owner.full() === rec.original) {
      rec.counts.visible = rec.counts.total;
    } else if (rec.counts.total !== null) {
      await recount(rec);
    } else {
      await ensureTotal(rec);
    }
    if (rec === cur) {
      render();
      renderCount();
    }
    onOthersChange();
  }

  // a part other than the tool's changed (the table's Filter map, section 73; the activity part): the visible count again
  async function recount(rec) {
    if (!rec.totalAsked) return ensureTotal(rec);
    try { rec.counts.visible = await rec.layer.queryFeatureCount({ where: countWhere(rec.owner.full()) }); }
    catch (err) { console.warn(`Couldn't count ${rec.layer.title}:`, err?.message ?? err); }
    if (rec === cur) renderCount();
    onOthersChange();
  }

  // ---- the attribute table's part (section 78): with its Filter map on, the table's quick search and value filters filter
  // the picked layer too, as their own part of its expression. A read-only section at the top of the block shows them, with
  // the table's chip labels, Open table (selects that tab) and Clear (the table's part only; its chips and rows follow).
  // The block's own editor never takes them in: each part is cleared alone. It follows the table part's changes (Filter
  // map off and the tab closing remove it).
  let table = null; // the attribute table (setTable), once it is set up
  const tableSection = h("div", { class: "filter-from-table", hidden: true, ariaLive: "polite" });
  block.insertBefore(tableSection, body);
  function renderTablePart() {
    const m = tablePartModel(owner.table, owner.tableInfo);
    const layer = cur.layer;
    tableSection.hidden = !m.visible;
    block.classList.toggle("filters-on", toolOn() || m.visible);
    if (!m.visible) { tableSection.replaceChildren(); return; }
    tableSection.replaceChildren(
      h("div", { class: "filter-from-table-head" }, FILTER.TEXT.FROM_TABLE),
      h("div", { class: "filter-from-table-chips" }, ...m.chips.map((c) => h("calcite-chip", { scale: "s", icon: "table", class: "filter-from-table-chip" }, c))),
      h("div", { class: "filter-from-table-actions" },
        h("calcite-button", { scale: "s", appearance: "outline", iconStart: "table", class: "filter-open-table", disabled: !table, onclick: () => table?.show(layer) }, FILTER.TEXT.OPEN_TABLE),
        h("calcite-button", { scale: "s", appearance: "transparent", kind: "neutral", iconStart: "x", class: "filter-clear-table", disabled: !table, onclick: () => table?.clearMapFilters(layer) }, FILTER.TEXT.CLEAR_TABLE)));
  }
  // a layer's own part is on in this block (not the web map's own expression)
  const toolOnFor = (rec) => (rec.owner.tool ?? null) !== (rec.original ?? null);
  const toolOn = () => toolOnFor(cur);
  // any part on the map for a layer: this block's, or the table's (the activity part is the Requests tab's own, and its
  // layer isn't offered here)
  const filteredFor = (rec) => toolOnFor(rec) || !!rec.owner.table;

  // other layers' filter state changed: the picker's marks, the heading's "+N" and the "Also filtered:" list follow
  const othersListeners = new Set();
  function onOthersChange() {
    picker?.render();
    renderOthers();
    for (const fn of othersListeners) fn();
  }

  // ---- other filtered layers (section 88, 2d; FILTER.SHOW_OTHERS): with the picked layer's count in the heading, a
  // "+2" chip (its tooltip names them) and, in the block, "Also filtered: Roads 120 / 900 · Hydrants 312 / 1,840", each
  // name a link that picks that layer. A layer counts while any filter part of it is on the map: this block's or the
  // table's (also one the block hasn't shown yet: onAnyChange).
  const othersChip = h("calcite-chip", { slot: "content-end", scale: "s", kind: "brand", appearance: "outline-fill", class: "filter-others-chip", hidden: true });
  const othersEl = h("div", { class: "filter-others", hidden: true, ariaLive: "polite" });
  if (FILTER.SHOW_OTHERS && layers) {
    block.append(othersChip);
    countEl.after(othersEl);
  }
  const filteredEntry = (item) => {
    const rec = recs.get(item.key);
    if (rec) return { key: item.key, label: item.label, filtered: filteredFor(rec), visible: rec.counts.visible, total: rec.counts.total };
    return { key: item.key, label: item.label, filtered: !!ownerOf(item.layer)?.table, visible: null, total: null };
  };
  function renderOthers() {
    if (!FILTER.SHOW_OTHERS || !layers || !cur) return;
    const m = othersModel(layers.items.map(filteredEntry), cur.key);
    othersChip.hidden = m.count === 0;
    othersChip.textContent = m.count ? FILTER.TEXT.OTHERS_CHIP(m.count) : "";
    othersChip.title = m.count ? FILTER.TEXT.OTHERS_TIP(m.names) : "";
    othersChip.label = othersChip.title;
    othersEl.hidden = m.count === 0;
    if (!m.count) { othersEl.replaceChildren(); return; }
    othersEl.replaceChildren(h("span", { class: "filter-others-head" }, FILTER.TEXT.ALSO_FILTERED, " "),
      ...m.rows.flatMap((r, i) => [i ? h("span", { class: "filter-others-sep", ariaHidden: "true" }, " · ") : null,
        h("calcite-link", { class: "filter-others-link", title: FILTER.TEXT.OTHER_LINK(r.label), onclick: () => picker?.pick(r.key, { focus: true }) }, r.text)]).filter(Boolean));
  }
  // a part set on a layer the block hasn't made a record for (the table's Filter map on another layer): make one, so
  // its counts are read and it is followed from now on
  if (layers) onAnyChange((layer) => {
    const item = layers.items.find((i) => i.layer === layer);
    if (!item) return;
    const rec = recs.get(item.key) ?? (ownerOf(layer)?.table ? recFor(layer) : null);
    if (rec && filteredFor(rec) && !rec.totalAsked) ensureTotal(rec);
    else onOthersChange();
  });

  // ---- the layer picker (section 88): its own, at the top of the block; Filter's pick never changes Labels'
  let picker = null;
  function pick(rec, { moved = false } = {}) {
    const prev = cur;
    if (prev && prev !== rec && JSON.stringify(prev.state) !== prev.applied) {
      // an edit not yet applied on the layer left behind is dropped, and the line under the picker says so
      Object.assign(prev.state, JSON.parse(prev.applied));
      if (!moved) picker?.note(LAYER_TOOLS.TEXT.UNAPPLIED_DROPPED(prev.layer.title));
    }
    messageData = null;
    use(rec);
    ensureTotal(rec);
    render();
    renderCount();
    renderTablePart();
    renderOthers();
    fitEditor();
  }
  if (layers) {
    picker = createLayerPicker({
      set: layers, label: LAYER_TOOLS.TEXT.PICKER_LABEL, icon: "filter",
      marked: (layer) => { const rec = recs.get(layers.keyOf(layer)); return rec ? filteredFor(rec) : !!ownerOf(layer)?.table; },
      onPick: (key, { moved }) => { const item = layers.item(key); if (item) { pick(recFor(item.layer), { moved }); persist(); } },
    });
    block.insertBefore(picker.el, tableSection);
    // the others' list follows the listed layers
    layers.onChange(() => { if (cur) { renderCount(); renderOthers(); } });
    block.append(createSaveControl({ slot, current: savedState }));
  }

  // ---- start: the picked layer (the parcels when they are listed)
  const first = (layers && layers.item(picker?.picked)?.layer) ?? parcel;
  if (!first) { block.hidden = true; return null; }
  use(recFor(first));
  await ensureTotal(cur);
  render();
  renderCount();
  renderTablePart();
  renderOthers();
  block.hidden = false;

  const recOf = (layerOrTitle) => {
    if (layerOrTitle === undefined || layerOrTitle === null) return cur;
    const item = layers?.find(layerOrTitle);
    if (item) return recFor(item.layer);
    if (layerOrTitle === parcel || layerOrTitle === parcel?.title) return recFor(parcel);
    console.warn("Filter: no layer the block offers matches", layerOrTitle);
    return null;
  };
  // ---- the saved filters back (revisions item 4): app.js calls this once at startup, after every module has read the
  // layers' own expressions (each owner's base, the search's and pop-ups' originals), before ?parcel= and the other links
  // open. A layer no longer in the map or offered: dropped. A filter whose fields are gone or changed type, or whose
  // expression fails the count (as Apply does), is dropped with one notice naming the layer. The others go on with their
  // counts, and the picker's marks and the row icons follow (onOthersChange).
  async function restoreSaved() {
    if (!layers || !slot.on) return;
    const raw = slot.read();
    const saved = parseFilters(raw);
    if (!saved) { if (raw) slot.remove(); return; } // garbage or another version
    const { kept, dropped } = keepOffered(saved.layers, layers.items.map((i) => i.key));
    if (dropped.length) console.info(`Filter: ${dropped.length} saved filter(s) dropped (layer no longer in the map or offered).`);
    const T = LAYER_TOOLS.SAVE.TEXT;
    restoring = true;
    try {
      await Promise.all(Object.entries(kept).map(async ([key, entry]) => {
        const rec = recFor(layers.item(key).layer);
        const check = checkFilter(entry, rec.fieldInfo);
        let ok = check.ok;
        if (!ok) console.info(`Filter: the saved filter on "${rec.layer.title}" names ${check.field}, which is ${check.reason === "type" ? "now another type" : "gone"}.`);
        if (ok) {
          Object.assign(rec.state, { match: entry.match, conditions: entry.conditions, rawSql: entry.rawSql });
          ok = await apply(undefined, rec, { quiet: true });
        }
        if (!ok) {
          resetState(rec);
          rec.applied = JSON.stringify(rec.state);
          toast(T.FILTER_DROPPED_TITLE, T.FILTER_DROPPED(labelOf(rec)), { kind: "warning", duration: "slow" });
        }
      }));
      if (saved.picked && layers.item(saved.picked)) picker.pick(saved.picked);
    } finally {
      restoring = false;
    }
    if (cur) { render(); renderCount(); }
    persist(); // the cleaned state: dropped layers and filters gone
  }

  // ---- the panel (revisions item 4): the feature shown is hidden by this block's filter on its layer (a saved one, or one
  // set since: a link, a follow-up or an entry can open it anyway, section 82). One line above its details, with Clear
  // filter (that layer's own filter; the table's part stays).
  function attachPanel(panel) {
    const T = LAYER_TOOLS.SAVE.TEXT;
    const host = document.getElementById("parcel-body");
    if (!panel || !host) return;
    const text = h("span", {});
    let shown = null; // the record whose filter hides the feature shown
    const clearLink = h("calcite-link", { onclick: () => { if (shown) clear(shown); } }, T.CLEAR_FILTER);
    const line = h("div", { class: "panel-hidden-by-filter", role: "status", hidden: true }, h("calcite-icon", { icon: "filter", scale: "s" }), text, clearLink);
    host.before(line);
    let sequence = 0, checked = null; // what the last check was for: "<layer key>|<oid>|<filter>"
    const toolOf = (layer) => { const rec = layers && layer ? recs.get(layers.keyOf(layer)) : null; return rec && rec.layer === layer ? rec : null; };
    async function check(feature = panel.selectedFeature?.()) {
      const layer = feature?.layer, oid = feature?.oid;
      const rec = toolOf(layer);
      const what = `${layer ? layers?.keyOf(layer) : ""}|${oid ?? ""}|${rec && toolOnFor(rec) ? rec.owner.tool : ""}`;
      if (what === checked) return; // the same feature under the same filter: nothing to ask again
      checked = what;
      const request = ++sequence;
      line.hidden = true;
      shown = null;
      if (!layers || !layer || oid === null || oid === undefined) return;
      if (!rec || !toolOnFor(rec)) return;
      try {
        const n = await layer.queryFeatureCount({ objectIds: [oid], where: countWhere(rec.owner.tool) });
        if (request !== sequence || n > 0) return;
        shown = rec;
        text.textContent = T.HIDDEN_BY_FILTER(labelOf(rec));
        line.hidden = false;
      } catch (err) {
        if (request === sequence) console.warn("Filter: couldn't check the shown feature against the filter:", err?.message ?? err);
      }
    }
    panel.onSelectionChange((feature) => check(feature));
    // a filter changed (or was cleared): the line follows for the feature still shown
    othersListeners.add(() => check());
  }

  const partsOf = (rec) => ({ tool: rec.owner.tool ?? null, table: rec.owner.table ?? null, activity: rec.owner.activity ?? null, original: rec.original ?? null });

  return {
    // the attribute table (section 78), for the table section's Open table and Clear
    setTable(api) { table = api; renderTablePart(); },
    // saving in this browser (revisions item 4): the saved filters back (app.js, once), the panel's line
    restoreSaved,
    attachPanel,
    get saving() { return slot.on; },
    // a filter is on for the picked layer: this block's own, or the table's part on the same layer
    get filtersOn() { return filteredFor(cur); },
    // a filter part is on the map for this layer (the row action's state, section 88)
    filteredOn: (layer) => { const rec = layers ? recs.get(layers.keyOf(layer)) : null; return rec ? filteredFor(rec) : !!ownerOf(layer)?.table; },
    onChange(fn) { othersListeners.add(fn); return () => othersListeners.delete(fn); },
    // console: without a layer these act on the picked layer, as before (with Parcels picked: the parcels)
    apply: (where, layerOrTitle) => { const rec = recOf(layerOrTitle); return rec ? apply(where, rec) : undefined; },
    clear: (layerOrTitle) => { const rec = recOf(layerOrTitle); return rec ? clear(rec) : undefined; },
    zoomToResults: (layerOrTitle) => { const rec = recOf(layerOrTitle); return rec ? zoomToResults(rec) : undefined; },
    // pick a layer in the block's picker (the row action and the console)
    pick(layerOrTitle, { focus = false } = {}) {
      const item = layers?.find(layerOrTitle);
      if (!item) { console.warn("Filter: no layer the block offers matches", layerOrTitle); return false; }
      picker.pick(item.key, { focus });
      return true;
    },
    get picked() { return cur.layer; },
    get state() {
      const layersState = {};
      for (const rec of recs.values()) {
        layersState[rec.layer.title] = { conditions: JSON.parse(JSON.stringify(rec.state.conditions)), match: rec.state.match, rawSql: rec.state.rawSql, counts: { ...rec.counts }, parts: partsOf(rec) };
      }
      return { ...JSON.parse(JSON.stringify(state)), picked: cur.layer.title, layers: layersState };
    },
    get counts() {
      return { ...counts };
    },
    // the parcel layer's web map expression (pointInfo.js reads it), whatever is picked
    original: parcel ? recFor(parcel).original : null,
  };
}

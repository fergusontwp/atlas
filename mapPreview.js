// Section 93: a small map image saved with a follow-up for someone outside the organization (followup_external 1), as
// the attachment MAP_PREVIEW.ATTACHMENT_NAME, for the follow-up email flow to put in the email. Staff follow-ups,
// closings and due date changes never get one. It is drawn in a hidden view of its own (never the user's map): a light
// gray basemap without its place labels, the parcels as thin gray outlines from the parcel layer's own URL, and the
// one feature in the accent color. No UI and no text are in the image; the basemap's attribution goes in the email's
// caption, because takeScreenshot leaves the view's attribution out. Nothing about the people involved is drawn,
// logged or put in a URL. A preview that fails or times out never stops the save: one console line, no image.
// The pure rules (previewFrame, previewEncodePlan, previewTargets, previewWanted) are tested with node --test.
import { MAP_PREVIEW, POINT_INFO } from "./config.js";
import { isExternalKey } from "./contactLogic.js";
import { geocodeLabel, parcelSection } from "./pointInfoLogic.js";
import { reverseParams } from "./geocodeParams.js";
import { arcadeString } from "./labelExpr.js";

const INCHES_PER_METER = 39.37;
// the preview's own failure reasons, the only ones written to the console
const OWN_REASONS = new Set(["the basemap didn't load", "the feature has no extent", "the feature has no shape", "the image stayed too large", "unknown basemap"]);
const DPI = 96;

// Where the hidden view goes for an extent ({ xmin, ymin, xmax, ymax } in the view's units; a point is an extent of
// no size): the extent's center, at the scale that shows the extent times EXPAND in WIDTH × HEIGHT CSS pixels, held
// between MIN_SCALE (the closest, 1:2,400) and MAX_SCALE (1:12,000). metersPerUnit: the view's spatial reference.
export function previewFrame(extent, cfg = MAP_PREVIEW, metersPerUnit = 1) {
  if (!extent || ![extent.xmin, extent.ymin, extent.xmax, extent.ymax].every(Number.isFinite)) return null;
  const center = [(extent.xmin + extent.xmax) / 2, (extent.ymin + extent.ymax) / 2];
  const width = (extent.xmax - extent.xmin) * cfg.EXPAND, height = (extent.ymax - extent.ymin) * cfg.EXPAND;
  const unitsPerPixel = Math.max(width / cfg.WIDTH, height / cfg.HEIGHT);
  const wanted = unitsPerPixel * metersPerUnit * INCHES_PER_METER * DPI;
  const scale = Math.min(cfg.MAX_SCALE, Math.max(cfg.MIN_SCALE, wanted || 0));
  return { center, scale, clamped: scale !== wanted };
}

// The encode steps, in order: QUALITY at PIXEL_RATIO, RETRY_QUALITY at PIXEL_RATIO, RETRY_QUALITY at 1×.
export const previewSteps = (cfg = MAP_PREVIEW) => [
  { quality: cfg.QUALITY, ratio: cfg.PIXEL_RATIO },
  { quality: cfg.RETRY_QUALITY, ratio: cfg.PIXEL_RATIO },
  { quality: cfg.RETRY_QUALITY, ratio: 1 },
];
// What to do after the encodes so far (sizes: their bytes, in order): { keep: true } when the last one fits MAX_BYTES,
// { next: step } for the next encode, or { drop: true } when every step was too large. No sizes yet: the first step.
export function previewEncodePlan(sizes, cfg = MAP_PREVIEW) {
  const steps = previewSteps(cfg), done = sizes ?? [];
  if (done.length && done[done.length - 1] <= cfg.MAX_BYTES) return { keep: true };
  return done.length < steps.length ? { next: steps[done.length] } : { drop: true };
}

// Which adds take the image: the entries that create a follow-up for someone outside the organization (externalFlag
// writes 1 only there; closings and due date changes never carry it). attributes: each add's attributes.
export function previewTargets(attributesList, field) {
  if (!field) return [];
  return (attributesList ?? []).map((a, i) => (Number(a?.[field]) === 1 ? i : -1)).filter((i) => i >= 0);
}
// Whether a picker's chosen people include someone outside the organization (the roster's or a write-in).
export function previewWanted(values, people = []) {
  const list = (Array.isArray(values) ? values : [values]).filter(Boolean).map(String);
  return list.some((v) => isExternalKey(v) || people.some((p) => p?.username === v && p?.external));
}

// An entry's files as Atlas lists them: the map preview (ATTACHMENT_NAME, CONTENT_TYPE) is for the follow-up email
// only, so it is left out on an external follow-up's entry. Other entries (a staff photo named map.jpg) keep it.
export function atlasFiles(list, external, cfg = MAP_PREVIEW) {
  if (!external || !list) return list;
  return list.filter((f) => !(f?.name === cfg.ATTACHMENT_NAME && String(f?.contentType ?? "").toLowerCase() === cfg.CONTENT_TYPE));
}

// ---- the address callout (section 94)

// The callout's text, or null. kind: "request" (its point), "line" (a road or any line: the street names cover it), or
// "feature" (a parcel, or any polygon or point). A feature takes its parcel's own address (POINT_INFO.PARCEL's field, the
// parcel at the feature's inside point); a request, or a feature with no parcel address, the nearest address from the
// reverse geocode, after TEXT.NEAR ("near …"). Nothing found: null (no callout; the image is still made).
export function previewLabel({ kind, parcelAddress = null, geocodeLabel: nearest = null }, cfg = MAP_PREVIEW) {
  const clean = (v) => (typeof v === "string" && v.trim() ? v.trim().replace(/\s+/g, " ") : null);
  if (kind === "line") return null;
  if (kind !== "request" && clean(parcelAddress)) return clean(parcelAddress);
  // the geocoder's label without its country (", USA"): shorter in the image
  const near = clean(nearest)?.replace(/,\s*(USA|United States)$/i, "") || null;
  return near ? cfg.TEXT.NEAR(near) : null;
}
// What the callout needs to be looked up: the parcel (features only) and the geocode (requests, and features whose
// parcel has no address). kind as previewLabel's.
export const labelLookups = (kind) => (kind === "line" ? { parcel: false, geocode: false } : kind === "request" ? { parcel: false, geocode: true } : { parcel: true, geocode: true });

// Where the callout goes, in the image's CSS pixels at 1x: the top left corner, MARGIN_PX in (section 94, after
// Jackson's review: the feature is centered, so the corner stays clear of it). The box's size is estimated from the
// text (CHAR_EM of the font size per character, PAD_PX around), held inside the image. Returns { left, top, w, h,
// center: { x, y } }.
export function previewLabelBox(text, cfg = MAP_PREVIEW) {
  const L = cfg.LABEL, px = L.FONT_SIZE * 96 / 72;
  const w = Math.min(cfg.WIDTH - 2 * L.MARGIN_PX, Math.ceil(String(text ?? "").length * px * L.CHAR_EM + 2 * L.PAD_PX));
  const h = Math.ceil(px * 1.3 + 2 * L.PAD_PX);
  const left = L.MARGIN_PX, top = L.MARGIN_PX;
  return { left, top, w, h, center: { x: left + w / 2, y: top + h / 2 } };
}

// Whether the preview draws the township's road layer (ROADS.ENABLED "auto": only when the basemap has no label layers).
export const useRoadLayer = (basemapHasLabels, cfg = MAP_PREVIEW) => (cfg.ROADS.ENABLED === "auto" ? !basemapHasLabels : !!cfg.ROADS.ENABLED);

// The parcel's own address at a point (the web map's own filter only, never the user's: an explicit where), and the
// nearest address from the reverse geocode (POINT_INFO.GEOCODE.URL, the user's token, authMode "no-prompt", forStorage
// never set; one request, GEOCODE_TIMEOUT_MS). Either is null when not found, timed out or failed; nothing is logged
// or stored (the address only draws the image).
export async function previewAddresses({ kind, point, parcel = null, parcelWhere = null, signal }, cfg = MAP_PREVIEW) {
  const want = labelLookups(kind);
  let parcelAddress = null, nearest = null;
  if (want.parcel && parcel?.queryFeatures && point) {
    try {
      const PC = POINT_INFO.PARCEL, oid = parcel.objectIdField;
      const { features } = await parcel.queryFeatures({ geometry: point, spatialRelationship: "intersects", where: parcelWhere || "1=1",
        outFields: [PC.ADDRESS_FIELD, oid].filter(Boolean), returnGeometry: false, num: 2 }, { signal });
      parcelAddress = parcelSection(features, { addressField: PC.ADDRESS_FIELD, idField: oid, oidField: oid }).address;
    } catch { parcelAddress = null; }
  }
  if (want.geocode && !parcelAddress && POINT_INFO.GEOCODE?.ENABLED !== false && point) {
    const params = reverseParams(point);
    if (params) {
      const own = new AbortController(), stop = () => own.abort();
      signal?.addEventListener("abort", stop, { once: true });
      const timer = setTimeout(stop, cfg.GEOCODE_TIMEOUT_MS);
      try {
        const [locator] = await $arcgis.import(["@arcgis/core/rest/locator.js"]);
        nearest = geocodeLabel(await locator.locationToAddress(POINT_INFO.GEOCODE.URL, params, { signal: own.signal, authMode: "no-prompt" }));
      } catch { nearest = null; }
      finally { clearTimeout(timer); signal?.removeEventListener("abort", stop); }
    }
  }
  return { parcelAddress, geocodeLabel: nearest };
}

// bytes of a base64 data URL's payload
export function dataUrlBytes(url) {
  const b64 = String(url ?? "").split(",")[1] ?? "";
  return Math.floor(b64.length * 3 / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
}

// ---- the hidden view (browser only)
// createMapPreview({ parcelUrl }): render(geometry, signal) resolves to a JPEG Blob, or null (one console line) when
// the preview can't be made in TIMEOUT_MS. One view at a time, made on first use, kept for IDLE_DESTROY_MS after its
// last render, then destroyed. Renders run one after another.
// Section 94: roadsUrl, roadNameFields: the road centerline layer, drawn thin and labeled with its names; address:
// { parcel (the app's parcel layer, queried with an explicit where), parcelWhere (the web map's own filter) } for the
// callout's parcel address (the geocode needs nothing more).
export function createMapPreview({ parcelUrl = null, roadsUrl = null, roadNameFields = [], address = null, cfg = MAP_PREVIEW } = {}) {
  let state = null, idle = 0, queue = Promise.resolve();
  const say = (why) => console.warn(`Map preview: saved without the image (${why}).`); // never a name, an address or a place

  async function make() {
    const [Map, MapView, Basemap, TileLayer, FeatureLayer, GraphicsLayer] = await $arcgis.import([
      "@arcgis/core/Map.js", "@arcgis/core/views/MapView.js", "@arcgis/core/Basemap.js", "@arcgis/core/layers/TileLayer.js",
      "@arcgis/core/layers/FeatureLayer.js", "@arcgis/core/layers/GraphicsLayer.js",
    ]);
    // Off screen but laid out (not display:none, which leaves a view with no size that never draws).
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.className = "map-preview-host";
    host.style.cssText = `position:fixed;left:${-(cfg.WIDTH + 200)}px;top:0;width:${cfg.WIDTH}px;height:${cfg.HEIGHT}px;pointer-events:none;overflow:hidden`;
    document.body.append(host);
    const basemap = typeof cfg.BASEMAP === "string" ? Basemap.fromId(cfg.BASEMAP)
      : new Basemap({ baseLayers: [new TileLayer({ url: new URL(cfg.BASEMAP.TILE_URL, location.href).href })] });
    if (!basemap) throw new Error("unknown basemap");
    // the basemap's label layers (section 94: kept, BASEMAP_LABELS): taken out of the basemap, which draws them above
    // everything, and put in the map under the feature and the callout (once the basemap has loaded its definition)
    await basemap.load().catch(() => {});
    const labelLayers = cfg.BASEMAP_LABELS ? basemap.referenceLayers?.toArray?.() ?? [] : [];
    basemap.referenceLayers?.removeAll();
    const layers = [];
    if (parcelUrl) layers.push(new FeatureLayer({ url: parcelUrl, outFields: [], popupEnabled: false, labelsVisible: false, legendEnabled: false,
      renderer: { type: "simple", symbol: { type: "simple-fill", color: [0, 0, 0, 0], outline: { color: cfg.PARCEL_OUTLINE, width: 0.5 } } } }));
    // the street names (section 94): the road layer as thin gray lines, labeled along them with the full name
    if (!labelLayers.length && cfg.BASEMAP_LABELS && typeof cfg.BASEMAP === "string") console.info("Map preview: the basemap has no label layer; the road layer's names are used.");
    if (useRoadLayer(labelLayers.length > 0, cfg) && !(roadsUrl && roadNameFields.length)) console.info("Map preview: no road layer for street names (Road search's layer wasn't found).");
    if (useRoadLayer(labelLayers.length > 0, cfg) && roadsUrl && roadNameFields.length) {
      const R = cfg.ROADS;
      const parts = roadNameFields.map((f) => `$feature[${arcadeString(f)}]`).join(", "); // escaped as the Labels block does
      layers.push(new FeatureLayer({ url: roadsUrl, outFields: [...roadNameFields], popupEnabled: false, legendEnabled: false, labelsVisible: true,
        renderer: { type: "simple", symbol: { type: "simple-line", color: R.LINE, width: R.WIDTH } },
        labelingInfo: [{ labelPlacement: "center-along", repeatLabel: true, repeatLabelDistance: R.REPEAT_PT,
          labelExpressionInfo: { expression: `var p = [${parts}]; var out = []; for (var i in p) { if (!IsEmpty(p[i]) && Trim(Text(p[i])) != "") { Push(out, Trim(Text(p[i]))); } } return Concatenate(out, " ");` },
          symbol: { type: "text", color: R.LABEL_COLOR, haloColor: R.HALO_COLOR, haloSize: R.HALO_SIZE, font: { family: "Arial Unicode MS", size: R.FONT_SIZE } } }] }));
    }
    const graphics = new GraphicsLayer();
    const map = new Map({ basemap, layers: [...layers, ...labelLayers, graphics] });
    const view = new MapView({ container: host, map, ui: { components: [] }, popupEnabled: false,
      constraints: { snapToZoom: false, rotationEnabled: false }, navigation: { mouseWheelZoomEnabled: false, browserTouchPanEnabled: false } });
    return { host, map, view, graphics, basemap };
  }
  function destroy() {
    clearTimeout(idle);
    const s = state; state = null;
    if (!s) return;
    s.then((v) => { v.view.destroy(); v.map.destroy?.(); v.host.remove(); }, () => {});
  }

  // target: a geometry (or several), or { geometry, kind } (kind "request" for a request's point; else from the shape)
  async function draw(target, signal) {
    const [reactive, projectOperator, Graphic, Point, labelPointOperator] = await $arcgis.import([
      "@arcgis/core/core/reactiveUtils.js", "@arcgis/core/geometry/operators/projectOperator.js", "@arcgis/core/Graphic.js", "@arcgis/core/geometry/Point.js",
      "@arcgis/core/geometry/operators/labelPointOperator.js",
    ]);
    const geometry = target?.geometry !== undefined && !target?.type ? target.geometry : target;
    const first = (Array.isArray(geometry) ? geometry : [geometry]).find(Boolean);
    const kind = target?.kind === "request" ? "request" : first?.type === "polyline" ? "line" : "feature";
    // the callout's addresses, asked while the map draws (section 94): at the feature's inside point, or the point
    const at = first?.type === "polygon" ? (() => { try { return labelPointOperator.execute(first); } catch { return first.extent?.center ?? null; } })() : first?.type === "point" ? first : null;
    const addresses = labelLookups(kind).geocode || labelLookups(kind).parcel
      ? previewAddresses({ kind, point: at, parcel: address?.parcel ?? null, parcelWhere: address?.parcelWhere ?? null, signal }, cfg).catch(() => ({}))
      : Promise.resolve({});
    state ??= make();
    let v;
    try { v = await state; } catch (err) { state = null; throw err; }
    await v.view.when();
    signal.throwIfAborted();
    if (v.basemap.loadStatus === "failed" || v.basemap.baseLayers.some((l) => l.loadStatus === "failed")) throw new Error("the basemap didn't load");
    const sr = v.view.spatialReference;
    if (!projectOperator.isLoaded()) await projectOperator.load();
    const shapes = (Array.isArray(geometry) ? geometry : [geometry]).filter(Boolean).map((g) => (g.spatialReference?.equals?.(sr) ? g : projectOperator.execute(g, sr))).filter(Boolean);
    if (!shapes.length) throw new Error("the feature has no shape");
    const a = cfg.ACCENT;
    const symbolFor = (g) => (g.type === "polygon" || g.type === "extent"
      ? { type: "simple-fill", color: [...a, 0.18], outline: { color: a, width: 2.5 } }
      : g.type === "polyline" ? { type: "simple-line", color: a, width: 5, cap: "round", join: "round" }
        : { type: "simple-marker", style: "path", path: "M16 0C7.2 0 0 7.2 0 16c0 12 16 32 16 32s16-20 16-32C32 7.2 24.8 0 16 0z", size: 24, yoffset: 12, color: a, outline: { color: [255, 255, 255], width: 1.5 } });
    v.graphics.removeAll();
    v.graphics.addMany(shapes.map((g) => new Graphic({ geometry: g, symbol: symbolFor(g) })));
    const box = shapes.reduce((b, g) => {
      const e = g.extent ?? (Number.isFinite(g.x) ? { xmin: g.x, ymin: g.y, xmax: g.x, ymax: g.y } : null);
      return e ? { xmin: Math.min(b.xmin, e.xmin), ymin: Math.min(b.ymin, e.ymin), xmax: Math.max(b.xmax, e.xmax), ymax: Math.max(b.ymax, e.ymax) } : b;
    }, { xmin: Infinity, ymin: Infinity, xmax: -Infinity, ymax: -Infinity });
    const frame = previewFrame(box, cfg, sr.metersPerUnit ?? 1);
    if (!frame) throw new Error("the feature has no extent");
    await v.view.goTo({ center: new Point({ x: frame.center[0], y: frame.center[1], spatialReference: sr }), scale: frame.scale }, { animate: false, signal });
    await reactive.whenOnce(() => v.view.stationary && !v.view.updating, { signal });
    if (v.basemap.baseLayers.some((l) => l.loadStatus === "failed")) throw new Error("the basemap didn't load");
    // the address callout (section 94): a boxed text graphic in the image's top left corner
    const text = previewLabel({ kind, ...(await addresses) }, cfg);
    signal.throwIfAborted();
    if (text) {
      const L = cfg.LABEL;
      const place = previewLabelBox(text, cfg);
      const where = v.view.toMap({ x: place.center.x, y: place.center.y });
      if (where) {
        v.graphics.add(new Graphic({ geometry: where, symbol: { type: "text", text, color: L.COLOR, backgroundColor: L.BACKGROUND, borderLineColor: L.BORDER,
          borderLineSize: L.BORDER_SIZE, horizontalAlignment: "center", verticalAlignment: "middle",
          lineWidth: Math.round(cfg.WIDTH * 0.75), /* one line: the SDK wraps at lineWidth points (192 by default) */ font: { family: "Arial Unicode MS", size: L.FONT_SIZE } } }));
        // the graphic's text is drawn once its glyphs are in: its layer view updating, then done
        const lv = await v.view.whenLayerView(v.graphics);
        await Promise.race([reactive.whenOnce(() => lv.updating, { signal }), new Promise((r) => setTimeout(r, 250))]);
        await reactive.whenOnce(() => !lv.updating && !v.view.updating, { signal });
      }
    }
    const sizes = [];
    for (let plan = previewEncodePlan(sizes, cfg); ; plan = previewEncodePlan(sizes, cfg)) {
      if (plan.drop) throw new Error("the image stayed too large");
      if (plan.keep) break;
      signal.throwIfAborted();
      const { quality, ratio } = plan.next;
      const shot = await v.view.takeScreenshot({ format: "jpg", quality: Math.round(quality * 100), width: cfg.WIDTH * ratio, height: cfg.HEIGHT * ratio });
      sizes.push(dataUrlBytes(shot.dataUrl));
      if (sizes[sizes.length - 1] <= cfg.MAX_BYTES) {
        const bin = atob(shot.dataUrl.split(",")[1]), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        v.graphics.removeAll();
        return new Blob([bytes], { type: cfg.CONTENT_TYPE });
      }
    }
    return null;
  }

  // geometry: an SDK geometry (or several, one feature's parts) in any spatial reference
  function render(geometry, signal) {
    const run = async () => {
      clearTimeout(idle);
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(new Error("timed out")), cfg.TIMEOUT_MS);
      const off = () => stop.abort(signal.reason);
      signal?.addEventListener("abort", off, { once: true });
      try {
        if (signal?.aborted) return null;
        return await Promise.race([draw(geometry, stop.signal), new Promise((_, reject) => stop.signal.addEventListener("abort", () => reject(stop.signal.reason), { once: true }))]);
      } catch (err) {
        // our own reasons only: an SDK request error's message can carry the request's URL and parameters (the place)
        if (!signal?.aborted) say(stop.signal.aborted ? "timed out" : OWN_REASONS.has(err?.message) ? err.message : "an error");
        return null;
      } finally {
        clearTimeout(timer); signal?.removeEventListener("abort", off);
        idle = setTimeout(destroy, cfg.IDLE_DESTROY_MS);
      }
    };
    const out = queue.then(run, run);
    queue = out.catch(() => null);
    return out;
  }
  return { render, destroy, get alive() { return !!state; } };
}

// One dialog's preview: want(true) starts the render as soon as someone outside the organization is picked (want(false)
// drops it when they are removed); image({ needed }) resolves to the Blob or null, starting it then if no picker did.
// geometryOf() resolves to the feature's geometry (or null: no image). A new feature: a new session.
export function createPreviewSession(preview, geometryOf) {
  let pending = null, abort = null;
  const start = () => {
    if (pending) return pending;
    abort = new AbortController();
    const signal = abort.signal;
    pending = Promise.resolve().then(() => geometryOf()).then((g) => (g && !signal.aborted ? preview.render(g, signal) : null)).catch(() => null);
    return pending;
  };
  const drop = () => { abort?.abort(new Error("dropped")); abort = null; pending = null; };
  return {
    want(on) { if (on) start(); else drop(); },
    async image({ needed = true } = {}) { return needed ? start() : null; },
    get started() { return !!pending; },
    dispose: drop,
  };
}

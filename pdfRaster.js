import { GEOREF } from "./config.js";
import { makeRaster, previewScale, rasterSize, readPageContent, renderProblem } from "./pageRaster.js";

// A PDF page to pixels with pdf.js, in the two resolutions the workspace needs: a low-resolution preview of the whole
// page (to crop on, and to read the page size) and a full-DPI render of just the crop (the image that gets saved).
// pdf.js comes from the CDN the first time it is needed (GEOREF.PDFJS, a pinned version), never at app start; its worker
// is started by pdf.js itself (it handles a cross-origin script).

const FILES = () => {
  const base = `${GEOREF.PDFJS.BASE}legacy/build/`;
  return { lib: `${base}pdf.min.mjs`, worker: `${base}pdf.worker.min.mjs`, fonts: `${GEOREF.PDFJS.BASE}standard_fonts/`, wasm: `${GEOREF.PDFJS.BASE}wasm/`, cmaps: `${GEOREF.PDFJS.BASE}cmaps/` };
};

let libPromise = null;
export function loadPdfJs() {
  if (!libPromise) {
    const files = FILES();
    libPromise = import(files.lib).then(
      (lib) => {
        lib.GlobalWorkerOptions.workerSrc = files.worker;
        return lib;
      },
      (err) => {
        libPromise = null; // so a later try can succeed
        throw new Error(`Couldn't load the PDF reader (pdf.js ${GEOREF.PDFJS.VERSION}) from the network. Check the connection and try again. ${err?.message ?? ""}`.trim());
      },
    );
  }
  return libPromise;
}

// Opens a PDF from its bytes. Resolves to { doc, numPages, destroy() }. (pdf.js takes the bytes over, so a copy is passed.)
export async function openPdf(bytes) {
  const lib = await loadPdfJs();
  const files = FILES();
  const task = lib.getDocument({ data: bytes.slice(), standardFontDataUrl: files.fonts, wasmUrl: files.wasm, cMapUrl: files.cmaps, cMapPacked: true });
  const doc = await task.promise;
  return { doc, numPages: doc.numPages, destroy: () => task.destroy() };
}

// What the page paints (its embedded images and how much vector work), for the native-detail ceiling
// (pageRaster.readPageContent). null when the operator list can't be read: the ceiling then falls back to MAX_DPI.
// getOperatorList decodes the page's images a second time (its own intent, not the render's), so the page's resources
// are released afterwards; the crop render reads them again when it needs them.
async function pageContent(page, lib) {
  try {
    const list = await page.getOperatorList();
    return readPageContent(list, lib.OPS, page.getViewport({ scale: 1 }).transform);
  } catch (err) {
    console.warn("Couldn't read the page's images, so its resolution ceiling is the vector default:", err);
    return null;
  } finally {
    try { page.cleanup(); } catch { /* still rendering: the resources stay until the page is closed */ }
  }
}

// One page: its size at scale 1 (rotation and crop box applied, in points), the whole-page preview canvas and what the
// page paints. Resolves to { page, pageWidthPt, pageHeightPt, preview: { canvas, k }, content } with k pixels per point.
export async function openPage(pdf, pageNum) {
  const lib = await loadPdfJs();
  const page = await pdf.doc.getPage(pageNum);
  const vp = page.getViewport({ scale: 1 });
  const k = previewScale(vp.width, vp.height, GEOREF.PREVIEW_PX);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(vp.width * k);
  canvas.height = Math.round(vp.height * k);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: page.getViewport({ scale: k }) }).promise;
  const content = await pageContent(page, lib);
  return { page, pageWidthPt: vp.width, pageHeightPt: vp.height, preview: { canvas, k }, content };
}

// A canvas the browser couldn't actually make (over its size or memory limits) draws nothing and reads back as
// transparent. Filled white first, its far corner must read back opaque.
function canvasWorks(ctx, W, H) {
  try {
    return !!ctx && ctx.getImageData(W - 1, H - 1, 1, 1).data[3] === 255;
  } catch {
    return false;
  }
}

// A region of a crop's render, exactly as renderCrop would draw those pixels: { x, y, w, h } in pixels of the crop at
// dpi (x, y its top-left). Resolves to the canvas (w x h). For a piece too big for one canvas, rendered band by band
// (section 72); each region is within the browser's limits.
export async function renderRegion(pageInfo, crop, dpi, { x, y, w, h }, { signal } = {}) {
  const problem = renderProblem(w, h, { maxPixels: GEOREF.MAX_PIXELS, maxSide: GEOREF.MAX_CANVAS_SIDE, minSide: 1 });
  if (problem) throw new Error(problem);
  const s = dpi / 72;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (ctx) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
  }
  if (!canvasWorks(ctx, w, h)) throw new Error(`This browser couldn't make a ${w.toLocaleString("en-US")} × ${h.toLocaleString("en-US")} px image.`);
  const task = pageInfo.page.render({ canvasContext: ctx, viewport: pageInfo.page.getViewport({ scale: s }), transform: [1, 0, 0, 1, -(crop.x0 * s + x), -(crop.y0 * s + y)] });
  const stop = () => task.cancel();
  signal?.addEventListener("abort", stop, { once: true });
  try {
    await task.promise;
  } catch (err) {
    if (signal?.aborted) throw new DOMException("The render was cancelled", "AbortError");
    throw err;
  } finally {
    signal?.removeEventListener("abort", stop);
  }
  return canvas;
}

// Renders `crop` (page points) at `dpi` into a canvas whose pixel (0, 0) is the crop's top-left corner. Resolves to the
// raster record (pageRaster.js). Throws an Error with a sentence to show if the crop is too small or the render too big.
// options: { signal } to cancel.
export async function renderCrop(pageInfo, crop, dpi, { signal } = {}) {
  const { W, H } = rasterSize(crop, dpi);
  const problem = renderProblem(W, H, { maxPixels: GEOREF.MAX_PIXELS, maxSide: GEOREF.MAX_CANVAS_SIDE });
  if (problem) throw new Error(problem);
  const s = dpi / 72;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true }); // read back for the overlay copy and the compression
  if (ctx) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, W, H);
  }
  if (!canvasWorks(ctx, W, H)) {
    throw new Error(`This browser couldn't make a ${W.toLocaleString("en-US")} × ${H.toLocaleString("en-US")} px image. Tighten the crop, or choose a lower saved resolution in Review.`);
  }
  const task = pageInfo.page.render({ canvasContext: ctx, viewport: pageInfo.page.getViewport({ scale: s }), transform: [1, 0, 0, 1, -crop.x0 * s, -crop.y0 * s] });
  const stop = () => task.cancel();
  signal?.addEventListener("abort", stop, { once: true });
  try {
    await task.promise;
  } catch (err) {
    if (signal?.aborted) throw new DOMException("The render was cancelled", "AbortError");
    throw err;
  } finally {
    signal?.removeEventListener("abort", stop);
  }
  return makeRaster({ pageWidthPt: pageInfo.pageWidthPt, pageHeightPt: pageInfo.pageHeightPt, crop, dpi, canvas });
}

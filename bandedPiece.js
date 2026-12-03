import { rasterSize } from "./pageRaster.js";
import { renderRegion } from "./pdfRaster.js";
import { encodeBand } from "./compressClient.js";
import { bandGrid, bandJobs, tileName } from "./tiling.js";

// A piece of a plan in pieces whose render at its own ceiling would be over the browser's per-canvas limits (section 72:
// a long stretch with a major bend makes a piece tall). No canvas ever holds the whole piece: it is rendered band by
// band (tiling.bandGrid, each band with its halo within bandMaxPixels and the canvas side), each band thickened with its
// own halo above and below and encoded as one PNG tile (compressWorker "band"), and saved as the piece's tiles
// (plan_r<k>c0.png or .jpg: the tiled form plansOnMap and Edit already read). The canvas limit then never lowers the
// resolution; only the piece's byte budget can, by the same rungs as a piece in one image (planCompression):
//   1. every band lossless (exact); 2. over the budget: every band quantized (a palette); 3. still over and not flat
//   linework (comp.FLAT_SHARE): every band JPEG at comp.JPEG_QUALITY_FLOOR; 4. still over: the dpi lowered by the square
//   root of the budget over the bytes (with a margin) in the last rung, up to `tries` times.
//
// opts: { page (pdfRaster's page record), crop (the piece, page points), dpi (its ceiling or choice), comp
//         (PLANS.COMPRESSION), haloAt(dpi) ->
//         { left, right, halo } (pixels rendered past the piece's cuts, and the line weight's halo), P (the line weight or
//         null), budget (bytes), maxSide, bandMaxPixels, tries, signal, onProgress(text) }
// Resolves to a result in compressPlan's shape: { ok, tier: "tiled", scaleFactor: 1, files, width, height, tileCount,
// origBytes, finalBytes, budget, flat: false, attempts, banded: { cols, rows }, dpi } (dpi: the one rendered at).
export async function renderBandedPiece({ page, crop, dpi, comp = {}, haloAt = () => ({ left: 0, right: 0, halo: 0 }), P = null, budget, maxSide, bandMaxPixels, tries = 3, signal, onProgress = () => {} }) {
  const attempts = [];
  let d = dpi, mode = "lossless", lossless = null, flat = true;
  const quality = comp.JPEG_QUALITY_FLOOR ?? 0.85, flatShare = comp.FLAT_SHARE ?? 0.95;
  for (let pass = 0; pass < tries + 3; pass++) {
    const s = d / 72, { left, right, halo } = haloAt(d);
    const ext = { ...crop, x0: crop.x0 - left / s, x1: crop.x1 + right / s };
    const size = rasterSize(ext, d), W = size.W - left - right, H = size.H;
    const grid = bandGrid(W, H, { maxPixels: bandMaxPixels, maxSide, halo });
    const jobs = bandJobs(W, H, grid, { left, right, halo });
    const files = [];
    let bytes = 0, done = 0, over = false;
    for (const [k, job] of jobs.entries()) {
      if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      onProgress(`band ${k + 1} of ${jobs.length} at ${Math.round(d)} dpi${mode === "quantized" ? ", fewer colours" : mode === "jpeg" ? ", JPEG" : ""}`);
      const canvas = await renderRegion(page, ext, d, job, { signal });
      const thicken = P ? { P, dpi: d, trim: job.trim } : { trim: job.trim };
      const { file, flat: bandFlat } = await encodeBand(canvas, { name: tileName(job.tile, mode === "jpeg" ? "jpg" : "png"), mode, quality, flatShare, thicken, signal, release: true });
      if (mode === "quantized" && !bandFlat) flat = false;
      files.push(file);
      bytes += file.bytes;
      done += job.tile.w * job.tile.h;
      // already over: the whole piece's bytes from the share done so far, and on to the next rung
      if (bytes > budget && k < jobs.length - 1) { bytes = (bytes * W * H) / done; over = true; break; }
    }
    attempts.push({ dpi: d, mode, bands: jobs.length, bytes: Math.round(bytes), ok: !over && bytes <= budget });
    if (mode === "lossless") lossless = bytes;
    if (!over && bytes <= budget) {
      return {
        ok: true, tier: "tiled", quality: mode === "jpeg" ? quality : undefined, scaleFactor: 1, files, width: W, height: H, tileCount: files.length, origBytes: Math.round(lossless ?? bytes),
        finalBytes: bytes, budget, flat: false, attempts, banded: grid, dpi: d,
      };
    }
    if (mode === "lossless") mode = "quantized";
    else if (mode === "quantized" && !flat) mode = "jpeg"; // a photo-like plan (any band not flat): JPEG before any lower dpi
    else d *= Math.sqrt(budget / bytes) * 0.95;
  }
  return { ok: false, reason: "too-large", attempts };
}

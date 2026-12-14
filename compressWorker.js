// Module Web Worker: turns the rendered plan (an ImageBitmap of the canvas) into the files to attach, using the ladder
// in planCompression.js. The heavy loops (quantizing, row filtering, resampling) run here so the page stays usable.
// Started by compressClient.js; the messages are:
//   in   { type: "start", bitmap, comp, budget, thicken? }   comp is PLANS.COMPRESSION, budget the bytes the image may use
//        { type: "probe", bitmap, thicken? }                  step 2's estimate: a probe render's PNG sizes
//        thicken: the line weight, or null: { P (thicken.js settings: pt, levels, bin, color), dpi (the bitmap's),
//                 trim?: { left, right } } (pixels of halo on the bitmap's sides, rendered past a piece's cuts and
//                 trimmed off after thickening)
//        { type: "band", bitmap, name, mode: "lossless" | "quantized" | "jpeg", quality?, flatShare?, thicken? }   one tile
//                 of a piece rendered in bands (section 72): thickened as above (trim may also have top and bottom),
//                 encoded at full size as one PNG (or JPEG at quality)
//        { type: "cancel" }
//   out  { type: "progress", tier, scale?, quality?, attempt }
//        { type: "done", result }          result as runLadder's, plus { initialBytes }; each file { name, type, bytes, data }
//        { type: "probed", asis, bytes }   the probe as the first PNG and as the lossless rung
//        { type: "banded", file, flat }    the tile's file { name, type, bytes, data }, its width and height, and (quantized)
//                                          whether it is flat linework (never JPEG: comp.FLAT_SHARE)
//        { type: "cancelled" }  or  { type: "error", message }
import { runLadder } from "./planCompression.js";
import { thickenedCrop } from "./thickenCanvas.js";
import { encodePng } from "./pngEncode.js";
import { quantize, reduceLossless, topColorShare } from "./pixelReduce.js";
import { tileGrid, tileName } from "./tiling.js";

let controller = null;

const fileOf = (name, type, data) => ({ name, type, bytes: data.length, data });
const size = (canvas, scale) => ({ w: Math.max(1, Math.round(canvas.width * scale)), h: Math.max(1, Math.round(canvas.height * scale)) });

// The canvas resampled to a linear scale (the canvas itself at scale 1), on white.
function scaled(canvas, scale) {
  if (scale === 1) return canvas;
  const { w, h } = size(canvas, scale);
  const out = new OffscreenCanvas(w, h);
  const g = out.getContext("2d", { willReadFrequently: true }); // read back at once, and software is safe at any size
  g.fillStyle = "#fff";
  g.fillRect(0, 0, w, h);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(canvas, 0, 0, w, h);
  return out;
}
const pixelsOf = (canvas) => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;

// The image at a scale, as it is saved. Without a line weight: the bitmap resampled. With one (thickenCanvas.js): the
// bitmap's core (without the halo rendered past a piece's cuts) resampled to the size with the halo that size needs,
// the line weight applied at that size's own pixels (it depends on the resolution, so each size the search tries is
// thickened on its own), and the halo trimmed off. Scale 1 is kept: every same-size rung and the tiles use it.
function preparer(src, th) {
  if (!th?.P) return (scale) => scaled(src, scale);
  const left = th.trim?.left ?? 0, w = src.width - left - (th.trim?.right ?? 0);
  const top = th.trim?.top ?? 0, h = src.height - top - (th.trim?.bottom ?? 0); // a band's halo above and below
  const makeCanvas = (cw, ch) => new OffscreenCanvas(cw, ch);
  let full = null;
  return (scale) => {
    if (scale === 1 && full) return full;
    const out = thickenedCrop({ src, left, w, top, h, scale, P: th.P, dpi: th.dpi, makeCanvas });
    if (scale === 1) full = out;
    return out;
  };
}

// The bitmap on a white canvas of its own (the bitmap is closed).
function canvasOf(bitmap) {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "#fff";
  g.fillRect(0, 0, bitmap.width, bitmap.height);
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { canvas, g };
}

async function compress(bitmap, comp, budget, signal, thicken) {
  const { canvas: src } = canvasOf(bitmap);
  const at = preparer(src, thicken);
  const canvas = at(1);
  const g = canvas.getContext("2d", { willReadFrequently: true });
  const W = canvas.width, H = canvas.height;

  const first = await canvas.convertToBlob({ type: "image/png" }); // the first PNG: as rendered, and the tile grid's guess
  const initialBytes = first.size;

  const ops = {
    async asis() {
      return { files: [fileOf("plan.png", "image/png", new Uint8Array(await first.arrayBuffer()))], width: W, height: H };
    },
    async lossless({ scale }) {
      const c = at(scale);
      const png = await encodePng(reduceLossless(pixelsOf(c), c.width, c.height));
      return { files: [fileOf("plan.png", "image/png", png)], width: c.width, height: c.height };
    },
    async quantized({ scale }) {
      const c = at(scale);
      const px = pixelsOf(c);
      const q = quantize(px, c.width, c.height);
      // 256 colors or fewer is already exact, so use the smallest exact form (1-bit, gray or a palette) rather than the palette
      const png = await encodePng(q.exact ? reduceLossless(px, c.width, c.height) : q);
      return { files: [fileOf("plan.png", "image/png", png)], width: c.width, height: c.height };
    },
    async jpeg({ scale, quality }) {
      const c = at(scale);
      const blob = await c.convertToBlob({ type: "image/jpeg", quality });
      return { files: [fileOf("plan.jpg", "image/jpeg", new Uint8Array(await blob.arrayBuffer()))], width: c.width, height: c.height };
    },
    async tile({ cols, rows }) {
      const files = [];
      for (const t of tileGrid(W, H, cols, rows)) {
        if (signal.aborted) throw new DOMException("Compression was cancelled", "AbortError");
        const rgba = g.getImageData(t.x, t.y, t.w, t.h).data;
        files.push(fileOf(tileName(t), "image/png", await encodePng(reduceLossless(rgba, t.w, t.h))));
      }
      return { files, width: W, height: H };
    },
  };

  const result = await runLadder({
    initialBytes, width: W, height: H, comp, ops, signal, budget,
    // a binarized line weight is two greys: the 1-bit lossless form comes before the browser's own PNG
    skipAsis: !!thicken?.P?.bin,
    // flat linework (never JPEG) is only worked out once the same-size PNGs have failed: it reads every pixel
    flat: async () => topColorShare(pixelsOf(canvas)) >= comp.FLAT_SHARE,
    onProgress: (p) => self.postMessage({ type: "progress", ...p }),
  });
  return { ...result, initialBytes };
}

// A probe render's sizes as the first PNG (the browser's, as the asis rung) and as the lossless rung.
async function probe(bitmap, thicken) {
  const canvas = preparer(canvasOf(bitmap).canvas, thicken)(1);
  const asis = (await canvas.convertToBlob({ type: "image/png" })).size;
  const bytes = (await encodePng(reduceLossless(pixelsOf(canvas), canvas.width, canvas.height))).length;
  return { asis, bytes };
}

// One tile of a piece rendered in bands: its halo (if any) used by the line weight and trimmed, then one PNG at full size,
// lossless (exact) or quantized (a palette, when 256 colours or fewer it is the exact form anyway).
async function band(bitmap, name, mode, thicken, quality = 0.85, flatShare = 1) {
  const src = canvasOf(bitmap).canvas;
  const trim = thicken?.trim ?? {};
  const c = thicken?.P ? preparer(src, thicken)(1)
    : trim.left || trim.right || trim.top || trim.bottom ? thickenedCrop({ src, left: trim.left ?? 0, w: src.width - (trim.left ?? 0) - (trim.right ?? 0), top: trim.top ?? 0, h: src.height - (trim.top ?? 0) - (trim.bottom ?? 0), makeCanvas: (cw, ch) => new OffscreenCanvas(cw, ch) })
    : src;
  if (mode === "jpeg") {
    const blob = await c.convertToBlob({ type: "image/jpeg", quality });
    return { file: fileOf(name, "image/jpeg", new Uint8Array(await blob.arrayBuffer())), width: c.width, height: c.height, flat: false };
  }
  const px = pixelsOf(c);
  let png, flat = false;
  if (mode === "quantized") {
    const q = quantize(px, c.width, c.height);
    png = await encodePng(q.exact ? reduceLossless(px, c.width, c.height) : q);
    flat = q.exact || topColorShare(px) >= flatShare;
  } else png = await encodePng(reduceLossless(px, c.width, c.height));
  return { file: fileOf(name, "image/png", png), width: c.width, height: c.height, flat };
}

self.onmessage = async (event) => {
  const msg = event.data;
  if (msg.type === "cancel") {
    controller?.abort();
    return;
  }
  if (msg.type === "probe") {
    try {
      self.postMessage({ type: "probed", ...(await probe(msg.bitmap, msg.thicken)) });
    } catch (err) {
      self.postMessage({ type: "error", message: err?.message ?? String(err) });
    }
    return;
  }
  if (msg.type === "band") {
    try {
      const out = await band(msg.bitmap, msg.name, msg.mode, msg.thicken, msg.quality, msg.flatShare);
      self.postMessage({ type: "banded", ...out }, [out.file.data.buffer]);
    } catch (err) {
      self.postMessage({ type: "error", message: err?.message ?? String(err) });
    }
    return;
  }
  if (msg.type !== "start") return;
  controller = new AbortController();
  try {
    const result = await compress(msg.bitmap, msg.comp, msg.budget, controller.signal, msg.thicken);
    const transfer = (result.files ?? []).map((f) => f.data.buffer);
    self.postMessage({ type: "done", result }, transfer);
  } catch (err) {
    if (err?.name === "AbortError") self.postMessage({ type: "cancelled" });
    else self.postMessage({ type: "error", message: err?.message ?? String(err) });
  }
};

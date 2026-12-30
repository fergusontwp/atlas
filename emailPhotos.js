import { EMAIL } from "./config.js";

// Photos and files from a stored email (section 97). The flow stores only the email; Atlas saves resized copies of its
// photos, and its other files, as ordinary attachments. Pure parts tested (emailPhotos.test.mjs); makeFiles is the small
// browser step (createImageBitmap, a canvas).

const pad = (n) => String(n).padStart(2, "0");
// "<code>_photo_01.jpg": the n-th photo of the email (n from 1), in the email's order.
export const photoName = (code, n, ext = "jpg") => `${code || "email"}_photo_${pad(n)}.${String(ext || "jpg").replace(/^\./, "").toLowerCase()}`;
export const isPhotoName = (name) => /_photo_\d{2,}\.[a-z0-9]+$/i.test(String(name ?? ""));

// Whether an email's image is shown as a picture (EMAIL.SHOW_IMAGE_TYPES), not only offered as a download.
export const showsImage = (type, cfg = EMAIL) => cfg.SHOW_IMAGE_TYPES.includes(String(type ?? "").toLowerCase());

const extOf = (type) => ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" })[type] ?? "jpg";

// What to do with each attachment of a parsed email (emailParse.parseEmail's, decoration already left out), in the
// email's order: [{ index, kind, name, reason }]. kind "photo": a JPEG, PNG or WebP (EMAIL.PHOTO_TYPES), named
// photoName(code, n) in order (resized or kept is decided once it is decoded: photoAction); "file": any other non-image
// under EMAIL.MAX_ATTACH_BYTES, saved under its own name; "skip": an image the browser may not decode (HEIC, TIFF, …) or a
// file too large; it stays in the original email (reason "type" or "size").
// Section 99: a photo's number is its place among the email's photos, whatever is ticked, so a name always means the
// same photo (Add missing files matches by name). The options argument is kept for callers; picks no longer renumber.
export function photoPlan(attachments, code = null, cfg = EMAIL, _opts = {}) {
  let n = 0;
  return (attachments ?? []).map((a, index) => {
    const type = String(a?.type ?? "").toLowerCase();
    if (type.startsWith("image/")) {
      if (!cfg.PHOTO_TYPES.includes(type)) return { index, kind: "skip", name: a.name, reason: "type" };
      n += 1;
      return { index, kind: "photo", name: photoName(code, n, "jpg"), keepName: photoName(code, n, extOf(type)), reason: null };
    }
    if (!(a?.size < cfg.MAX_ATTACH_BYTES)) return { index, kind: "skip", name: a?.name ?? "", reason: "size" };
    return { index, kind: "file", name: a.name, reason: null };
  });
}

// A decoded photo: "resize" when its longer side is over EMAIL.PHOTO_MAX_PX or it is over EMAIL.PHOTO_KEEP_BYTES, else
// "keep" (saved as it is).
export function photoAction({ width, height, size }, cfg = EMAIL) {
  return Math.max(width || 0, height || 0) > cfg.PHOTO_MAX_PX || size > cfg.PHOTO_KEEP_BYTES ? "resize" : "keep";
}
// The size a resized photo is drawn at: the longer side at most EMAIL.PHOTO_MAX_PX, the shape kept, whole pixels.
export function scaledSize(width, height, max = EMAIL.PHOTO_MAX_PX) {
  const k = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

// ---- the browser step

// One photo as a File: decoded with its EXIF orientation applied (createImageBitmap, imageOrientation "from-image"),
// then either kept as it is or drawn on a canvas at scaledSize and encoded as JPEG at EMAIL.PHOTO_QUALITY (which also
// drops its EXIF data, GPS position included). Resolves to null when the browser can't decode it.
export async function preparePhoto(a, step, cfg = EMAIL) {
  let bitmap;
  try { bitmap = await createImageBitmap(new Blob([a.bytes], { type: a.type }), { imageOrientation: "from-image" }); }
  catch { return null; }
  try {
    if (photoAction({ width: bitmap.width, height: bitmap.height, size: a.size }, cfg) === "keep") return new File([a.bytes], step.keepName, { type: a.type });
    const { width, height } = scaledSize(bitmap.width, bitmap.height, cfg.PHOTO_MAX_PX);
    const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(width, height) : Object.assign(document.createElement("canvas"), { width, height });
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff"; // a PNG's transparency on white, not black
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type: "image/jpeg", quality: cfg.PHOTO_QUALITY })
      : await new Promise((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("toBlob"))), "image/jpeg", cfg.PHOTO_QUALITY));
    return new File([blob], step.name, { type: "image/jpeg" });
  } finally {
    bitmap.close?.();
  }
}

// The Files to add for a parsed email: its photos (resized or kept) and its other files, in the email's order.
// picks: the attachment indexes to include (null: all). Resolves to { files: [File], skipped: [{ name, reason }] };
// a photo that can't be decoded is skipped ("type").
export async function makeFiles(parsed, code, { picks = null } = {}, cfg = EMAIL) {
  const want = picks ? new Set(picks) : null;
  const files = [], skipped = [];
  for (const step of photoPlan(parsed?.attachments, code, cfg)) {
    if (want && !want.has(step.index)) continue;
    const a = parsed.attachments[step.index];
    if (step.kind === "skip") { skipped.push({ name: step.name, reason: step.reason }); continue; }
    if (step.kind === "file") { files.push(new File([a.bytes], step.name, { type: a.type || "application/octet-stream" })); continue; }
    const f = await preparePhoto(a, step, cfg);
    if (f) files.push(f); else skipped.push({ name: a.name, reason: "type" });
  }
  return { files, skipped };
}

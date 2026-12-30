import { h } from "./dom.js";
import { EMAIL, NOTES } from "./config.js";
import { baseType, fileIcon, fileSizeText, isInlineImage, originalEmail, uniqueByName } from "./attachmentLogic.js";
import { createEmailViewer } from "./emailViewer.js";
import { isStoredEmail, parseCached } from "./emailParse.js";
import { makeFiles, photoPlan } from "./emailPhotos.js";
import { missingFiles } from "./emailFiling.js";
import { codeOf } from "./emailCode.js";
import { emailNeedsFiles } from "./emailInboxLogic.js";
import { lightboxElement, openLightbox } from "./lightbox.js";
import { atlasFiles } from "./mapPreview.js";

// Files on Notes entries, the reading side (section 55). After each page of entries loads, one attachment query for that
// page's object ids (store.attachmentsOf); an entry with files gets a paperclip ("attachment" icon) in its meta line and, under its text,
// its images as small thumbnails (fetched when scrolled into view) and its other files as name-and-size chips.
//
// The layer is private: every file is fetched through the store (the SDK request, which signs it in) as a blob and shown
// from an object URL; every object URL is revoked when the dialog closes (reset()). Only raster images (png, jpeg, gif,
// webp), decided by the stored content type and never the name, are shown inline; a thumbnail opens in the lightbox.
// Everything else (SVG and HTML included) is download only, saved under its original name from an
// application/octet-stream blob, so it never opens in a tab. File names are text, never HTML. A file that fails to load
// shows its chip with "Couldn't load" and Retry.
//
// opts: { notesLayer, root () -> the element the rows are in (to update thumbnails in place), changed () -> the files
// of the shown entries changed (the dialog renders again), dialog: the calcite-dialog the rows are in (its focus trap
// lets the lightbox in while it is open) }.
export function createNoteFiles({ notesLayer, root = () => document, changed = () => {}, dialog = null }) {
  const T = NOTES.ATTACH.TEXT;
  const files = new Map(); // objectId (string) -> [{ id, name, contentType, size, url }]
  const thumbs = new Map(); // "<objectId>/<id>" -> { url, state: "loading" | "ready" | "failed", promise }
  const urls = new Set(); // every object URL made, revoked on reset()
  let controller = new AbortController();
  let queries = 0;
  const on = () => !!notesLayer.state.attachments && typeof notesLayer.state.store?.attachmentsOf === "function";
  const keyOf = (oid, f) => `${oid}/${f.id}`;
  const text = (cls, value) => { const el = h("span", { class: cls }); el.textContent = value; return el; };

  // One query for a page's entries; merged into what is known, then the dialog renders again.
  async function load(objectIds) {
    if (!on() || !objectIds?.length) return;
    const { signal } = controller;
    try {
      queries++;
      const found = await notesLayer.state.store.attachmentsOf(objectIds, { signal });
      if (signal.aborted) return;
      for (const oid of objectIds) files.set(String(oid), found?.[oid] ?? found?.[String(oid)] ?? []);
      changed();
    } catch (err) {
      if (err?.name === "AbortError" || signal.aborted) return;
      console.warn("Notes: couldn't read the entries' files:", err?.message ?? err);
    }
  }

  // the bytes as an object URL of `type` (tracked, so reset() revokes it)
  async function objectUrl(f, type) {
    const blob = await notesLayer.state.store.fetchAttachment(f, { signal: controller.signal });
    const url = URL.createObjectURL(new Blob([blob], { type }));
    urls.add(url);
    return url;
  }

  // ---- thumbnails: fetched when they come into view, kept for the dialog's life
  const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      observer.unobserve(e.target);
      e.target.loadThumb?.();
    }
  }, { rootMargin: "200px" }) : null;
  function loadThumb(key, f) {
    let entry = thumbs.get(key);
    if (entry && entry.state !== "failed") return entry.promise;
    entry = { url: null, state: "loading", promise: null };
    thumbs.set(key, entry);
    const mine = controller;
    entry.promise = objectUrl(f, baseType(f.contentType)).then((url) => {
      if (mine.signal.aborted) return null;
      Object.assign(entry, { url, state: "ready" });
      for (const img of root().querySelectorAll(`.note-thumb[data-file="${CSS.escape(key)}"] img`)) img.src = url;
      return url;
    }, (err) => {
      if (mine.signal.aborted) return null;
      entry.state = "failed";
      console.warn("Notes: couldn't load a file:", err?.message ?? err);
      for (const el of root().querySelectorAll(`.note-thumb[data-file="${CSS.escape(key)}"]`)) el.replaceWith(failedChip(key, f));
      return null;
    });
    return entry.promise;
  }
  function thumb(oid, f) {
    const key = keyOf(oid, f);
    const entry = thumbs.get(key);
    if (entry?.state === "failed") return failedChip(key, f);
    const img = h("img", { alt: f.name, draggable: false });
    const el = h("button", { type: "button", class: "note-thumb", title: f.name, onclick: () => openImage(key, f) }, img);
    el.dataset.file = key;
    el.setAttribute("aria-label", T.OPEN_IMAGE(f.name));
    el.style.setProperty("--note-thumb-px", `${NOTES.ATTACH.THUMB_PX}px`);
    if (entry?.url) img.src = entry.url;
    else {
      el.loadThumb = () => loadThumb(key, f);
      if (observer) observer.observe(el); else el.loadThumb();
    }
    return el;
  }
  async function openImage(key, f) {
    const url = thumbs.get(key)?.url ?? await loadThumb(key, f);
    if (!url) return;
    await dialog?.updateFocusTrapElements?.([lightboxElement()]);
    openLightbox(url, f.name, { onClose: () => dialog?.updateFocusTrapElements?.([]) });
  }

  // ---- other files: a chip; a click downloads it under its own name
  async function download(f, chip) {
    chip.classList.add("loading");
    try {
      const url = await objectUrl(f, "application/octet-stream");
      // the anchor goes beside the chip, inside the dialog: a click outside an open Calcite dialog's focus trap is cancelled
      const a = h("a", { href: url, download: f.name || T.UNNAMED, rel: "noopener", hidden: true });
      (chip.parentElement ?? document.body).append(a);
      a.click();
      a.remove();
      chip.classList.remove("loading");
    } catch (err) {
      if (err?.name === "AbortError") return;
      console.warn("Notes: couldn't download a file:", err?.message ?? err);
      chip.replaceWith(failedChip(null, f, true));
    }
  }
  // label: shown instead of the name (an email entry's .eml: "Original email", section 96); the download keeps the name
  // onOpen (section 97): a click opens this instead of downloading (the original email: the viewer)
  function chip(f, label = null, onOpen = null) {
    const el = h("button", { type: "button", class: `note-file${label ? " note-file-original" : ""}`, title: onOpen ? label : T.DOWNLOAD(label ?? f.name) },
      h("calcite-icon", { icon: fileIcon(f.name, f.contentType), scale: "s" }), text("note-file-name", label ?? (f.name || T.UNNAMED)), text("note-file-size", fileSizeText(f.size)));
    el.setAttribute("aria-label", onOpen ? label : T.DOWNLOAD(f.name));
    el.addEventListener("click", () => (onOpen ? onOpen() : download(f, el)));
    return el;
  }
  // a file that couldn't be loaded: its name, "Couldn't load" and Retry (a thumbnail tries again; a download again)
  function failedChip(key, f, isDownload = false) {
    const el = h("span", { class: "note-file failed" }, h("calcite-icon", { icon: "exclamation-mark-triangle", scale: "s" }), text("note-file-name", f.name || T.UNNAMED),
      text("note-file-status", T.LOAD_FAILED));
    const retry = h("calcite-button", { appearance: "transparent", scale: "s", class: "note-file-retry" }, T.RETRY);
    retry.addEventListener("click", () => {
      if (isDownload) { const fresh = chip(f); el.replaceWith(fresh); download(f, fresh); return; }
      thumbs.delete(key);
      const fresh = thumb(key.slice(0, key.lastIndexOf("/")), f);
      el.replaceWith(fresh);
      fresh.loadThumb?.();
    });
    el.append(retry);
    return el;
  }

  // An entry's files under its text, images first; null when it has none (or files are off).
  // the map preview (section 93) is for the follow-up email only: never listed here
  // the same name once (section 97)
  const shown = (note) => uniqueByName(atlasFiles(files.get(String(note.objectId)), !!note.followup?.external));
  // the email viewer (section 97): "Original email" opens it; Download original is in it
  let viewer = null;
  const viewEmail = (note, f) => (viewer ??= createEmailViewer({ fetchFile: (x) => notesLayer.state.store.fetchAttachment(x), dialog })).open({ file: f, key: `${note.objectId}/${f.id}` });

  // ---- the compact email card's parts (section 98): drawn by the dialog from what is known; null while the entry's file
  // list hasn't arrived (the card shows a skeleton). photos: its images (the _photo_ copies, or an older entry's images);
  // files: everything else but the stored email; original: the stored email (or a v1 .eml), which the full view reads.
  function emailSummary(note) {
    const list = files.get(String(note.objectId));
    if (!list) return null;
    const all = shown(note);
    const original = originalEmail(all);
    return { original, photos: all.filter((f) => f !== original && isInlineImage(f.contentType)), files: all.filter((f) => f !== original && !isInlineImage(f.contentType)), all };
  }
  // up to `max` photo thumbnails (loaded only when on screen, as every thumbnail here); a row of grey blocks until known
  function emailThumbs(note, max = EMAIL.MAX_THUMBS) {
    const sum = emailSummary(note);
    if (!sum) return h("div", { class: "email-skel-thumbs", ariaHidden: "true" }, ...Array.from({ length: 3 }, () => h("div", { class: "email-skel-thumb small" })));
    return sum.photos.length ? h("div", { class: "note-thumbs" }, ...sum.photos.slice(0, max).map((f) => thumb(note.objectId, f))) : null;
  }
  // ---- an email entry's photos and files (section 97): the flow stores only "<code>_email.txt"; the first time someone
  // who can edit sees the entry, its photos (resized) and other files are added as attachments. The layer is asked again
  // right before adding, so two people opening the entry at once don't both add them (if they still do, the list shows
  // each name once). One try per entry per session; a viewer who can't edit sees them in the email viewer only.
  const adding = new Map(); // objectId -> "adding" | "failed" | number added
  const tried = new Set();
  const storedOf = (list) => (list ?? []).find((f) => isStoredEmail(f)) ?? null;
  function maybeAddFiles(note, list) {
    const oid = String(note.objectId);
    if (tried.has(oid) || note.entryType !== NOTES.ENTRY_TYPES.EMAIL || note.status === NOTES.STATUS.RETRACTED) return;
    if (!notesLayer.state.canAdd || !on() || !emailNeedsFiles(list)) return;
    tried.add(oid);
    addFiles(note, storedOf(list));
  }
  async function addFiles(note, stored) {
    const oid = note.objectId, s = notesLayer.state.store;
    adding.set(String(oid), "adding");
    // not changed() now: this runs while the dialog draws its list (partsFor), and drawing again inside that draw
    // appended the timeline twice
    queueMicrotask(changed);
    try {
      const again = async () => emailNeedsFiles((await s.attachmentsOf([oid]))?.[oid] ?? []);
      if (!(await again())) { adding.delete(String(oid)); await load([oid]); return; }
      const parsed = await parseCached(`${oid}/${stored.id}`, async () => (await s.fetchAttachment(stored)).text());
      const { files: add } = await makeFiles(parsed, codeOf(note));
      if (add.length && (await again())) for (const f of add) await s.attach(oid, f);
      adding.set(String(oid), add.length);
      await load([oid]);
    } catch (err) {
      adding.set(String(oid), "failed");
      // a count and a code only: never a file name or the email's text
      console.warn(`Email: couldn't add the files from an email entry (${err?.code ?? err?.name ?? "error"}).`);
      changed();
    }
  }
  // Add missing files (section 99, an editor's menu item on an email entry with an original email): the original parsed,
  // its plan worked out as when filing (photoPlan: photos by their place in the email, files by name), compared with
  // the entry's attachments by name (emailFiling.missingFiles), and only the missing ones added. Stateless: no field.
  // Resolves to { added, failed } or { none: true }; throws when the original can't be read.
  async function addMissing(note) {
    const s = notesLayer.state.store, oid = note.objectId;
    const list = (await s.attachmentsOf([oid]))?.[oid] ?? [];
    files.set(String(oid), list);
    const original = originalEmail(list);
    if (!original) throw new Error("no original");
    const parsed = await parseCached(`${oid}/${original.id}`, async () => (await s.fetchAttachment(original)).text());
    const code = codeOf(note);
    const missing = missingFiles(photoPlan(parsed.attachments, code), list.map((f) => f.name));
    if (!missing.length) return { none: true };
    adding.set(String(oid), "adding");
    changed();
    const { files: made } = await makeFiles(parsed, code, { picks: missing.map((m) => m.index) });
    let added = 0, failed = 0;
    for (const f of made) { try { await s.attach(oid, f); added++; } catch { failed++; } }
    failed += missing.length - made.length; // a photo that couldn't be decoded
    adding.delete(String(oid));
    await load([oid]);
    return { added, failed };
  }
  const addingLine = (note) => {
    const st = adding.get(String(note.objectId));
    if (st === undefined || st === 0) return null;
    const line = h("div", { class: `plan-note note-email-files${st === "failed" ? " ws-note-bad" : ""}`, ariaLive: "polite" });
    if (st === "adding") line.append(h("calcite-loader", { inline: true, scale: "s", label: EMAIL.TEXT.ADDING_PHOTOS }), " ");
    line.append(st === "adding" ? EMAIL.TEXT.ADDING_PHOTOS : st === "failed" ? EMAIL.TEXT.PHOTOS_FAILED : EMAIL.TEXT.PHOTOS_ADDED(st));
    return line;
  };

  function partsFor(note) {
    const list = shown(note);
    if (note.entryType === NOTES.ENTRY_TYPES.EMAIL) maybeAddFiles(note, files.get(String(note.objectId)));
    const status = addingLine(note);
    // an email entry's files are on its compact card and in its full view (section 98): only the adding line here
    if (note.entryType === NOTES.ENTRY_TYPES.EMAIL) return status;
    if (!list?.length) return status;
    const images = list.filter((f) => isInlineImage(f.contentType));
    let others = list.filter((f) => !isInlineImage(f.contentType));
    // an email entry (section 96): its original .eml first, as "Original email"
    const original = note.entryType === NOTES.ENTRY_TYPES.EMAIL ? originalEmail(others) : null;
    if (original) others = [original, ...others.filter((f) => f !== original)];
    return h("div", { class: "note-files" }, status,
      images.length ? h("div", { class: "note-thumbs" }, ...images.map((f) => thumb(note.objectId, f))) : null,
      others.length ? h("div", { class: "note-file-chips" }, ...others.map((f) => chip(f, f === original ? EMAIL.TEXT.ORIGINAL : null, f === original ? () => viewEmail(note, f) : null))) : null);
  }
  // the paperclip in an entry's meta line
  function clipFor(note) {
    const n = shown(note)?.length ?? 0;
    if (!n) return null;
    const icon = h("calcite-icon", { icon: "attachment", scale: "s", class: "note-clip", textLabel: T.HAS_FILES(n) });
    icon.title = T.HAS_FILES(n);
    return icon;
  }

  // The dialog closed (or opened on another target): stop loading, revoke every object URL, forget the files.
  function reset() {
    viewer?.close();
    controller.abort();
    controller = new AbortController();
    observer?.disconnect();
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
    thumbs.clear();
    files.clear();
    adding.clear(); // a reopened dialog doesn't try again this session (tried), but shows no stale line
  }

  return {
    load, partsFor, clipFor, reset, on, emailSummary, emailThumbs, viewEmail, addMissing,
    fetchFile: (f) => notesLayer.state.store.fetchAttachment(f),
    filesOf: (objectId) => files.get(String(objectId)) ?? [],
    get state() { return { on: on(), entries: [...files.values()].filter((l) => l.length).length, files: [...files.values()].reduce((n, l) => n + l.length, 0), objectUrls: urls.size, queries }; },
  };
}

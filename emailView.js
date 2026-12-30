import { h } from "./dom.js";
import { EMAIL } from "./config.js";
import { parseCached, originalDownloadName, scanPlaceholderCount } from "./emailParse.js";
import { compactShortLines, dropEmptyForward, splitChain, splitSignature, stripBanners } from "./emailChain.js";
import { fileIcon, fileSizeText, isInlineImage } from "./attachmentLogic.js";
import { showsImage } from "./emailPhotos.js";
import { openLightbox, lightboxElement } from "./lightbox.js";
import { fmtDate, fmtName } from "./emailFormat.js";

// The email's full view (section 98): one component for the pop-up viewer (emailViewer.js) and the timeline card's
// "Show full exchange" (notesDialog.js), so the two can't drift apart. A skeleton while the stored email is read (in the
// worker, once per session: emailParse.parseCached); then the messages, newest first, each one a fold with the first
// open (tidyBody); the attachments: images as thumbnails (Blob URLs; a click opens the lightbox; one the browser can't
// show becomes a download), other files as name, size and Download; and "Download original" (the stored email, as .eml).
// A file that can't be read: the config message, and Download original still works. Everything is text: the email's
// HTML never goes into the page and nothing remote loads.
//
// Without a stored email (an entry from before v2, whose files were attached one by one), `fallback` shows the entry's
// own text split into messages and its own files.
//
// opts: { fetchFile (file) -> Promise of a Blob, dialog (a Calcite dialog whose focus trap must let the lightbox in),
// onParsed (parsed) (the pop-up's heading) }. Returns { el, show({ file, key, fallback }), dispose() }: show draws it
// (again: from the cache); dispose revokes every Blob URL it made.
// A message body as shown (section 100; display only): banners left out, the body as text, and the signature
// (emailChain.splitSignature) folded behind a small "···" that shows it. Used by the full view and the File dialog's Read.
export function messageBody(text) {
  const { body, signature } = splitSignature(stripBanners(text));
  const t = (cls, v) => { const e = h("div", { class: cls }); e.textContent = v ?? ""; return e; };
  const main = t("email-viewer-msg-text", body);
  if (!signature) return main;
  const sig = t("email-viewer-msg-text email-signature", signature);
  sig.hidden = true;
  const more = h("button", { type: "button", class: "email-signature-toggle", title: EMAIL.TEXT.SIGNATURE_SHOW, ariaLabel: EMAIL.TEXT.SIGNATURE_SHOW, ariaExpanded: "false",
    onclick: (e) => { e.stopPropagation(); sig.hidden = !sig.hidden; const lbl = sig.hidden ? EMAIL.TEXT.SIGNATURE_SHOW : EMAIL.TEXT.SIGNATURE_HIDE; more.title = lbl; more.ariaLabel = lbl; more.ariaExpanded = String(!sig.hidden); } }, "···");
  return h("div", { class: "email-message-body" }, main, more, sig);
}

export function createEmailView({ fetchFile, dialog = null, onParsed = () => {} }) {
  const T = EMAIL.TEXT;
  const timeFmt = new Intl.DateTimeFormat(undefined, EMAIL.TIME_FORMAT);
  const when = (ms) => (Number.isFinite(ms) ? timeFmt.format(new Date(ms)) : "");
  const text = (tag, cls, value) => { const e = h(tag, { class: cls }); e.textContent = value ?? ""; return e; };
  const el = h("div", { class: "email-view" });
  let urls = [], seq = 0, file = null, blobPromise = null;
  const urlFor = (blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u; };
  const blobOf = () => (blobPromise ??= Promise.resolve(fetchFile(file)));

  function save(blob, name) {
    const a = h("a", { href: urlFor(blob), download: name, rel: "noopener", hidden: true });
    el.append(a);
    a.click();
    a.remove();
  }
  const downloadButton = h("calcite-button", { appearance: "outline", scale: "s", iconStart: "download", class: "email-viewer-download", onclick: () => saveOriginal() }, T.DOWNLOAD_ORIGINAL);
  async function saveOriginal() {
    downloadButton.loading = true;
    try { save(new Blob([await blobOf()], { type: "message/rfc822" }), originalDownloadName(file?.name)); }
    catch { console.warn("Email view: couldn't download the original email."); } // no name: it can carry a subject
    finally { downloadButton.loading = false; }
  }

  // the skeleton: grey bars for the messages, a row of blocks for the thumbnails
  const skeleton = () => h("div", { class: "email-skeleton", ariaBusy: "true", ariaLabel: T.VIEWER_LOADING },
    h("div", { class: "email-skel-bar" }), h("div", { class: "email-skel-bar short" }), h("div", { class: "email-skel-bar" }),
    h("div", { class: "email-skel-thumbs" }, ...Array.from({ length: 3 }, () => h("div", { class: "email-skel-thumb" }))));

  function messagesPart(msgs) {
    return h("section", { class: "email-viewer-messages", ariaLabel: T.VIEWER_MESSAGES }, ...msgs.map((m, i) => {
      const d = h("details", { class: "email-viewer-msg", open: i === 0 },
        h("summary", { class: "email-viewer-msg-head" }, T.VIEWER_FROM(fmtName(m.from), fmtName(m.dateText) || fmtDate(m.date, when))), messageBody(m.body));
      return d;
    }));
  }
  const chip = (name, type, size, download, note = null) => h("div", { class: "email-viewer-file" },
    h("calcite-icon", { icon: fileIcon(name, type), scale: "s" }), text("span", "email-viewer-file-name", name), text("span", "email-viewer-file-size", fileSizeText(size)),
    h("calcite-button", { scale: "s", appearance: "transparent", iconStart: "download", class: "email-viewer-file-download", onclick: download }, T.DOWNLOAD),
    note ? text("div", "plan-note email-viewer-file-note", note) : null);
  const thumb = (name, url, onFail) => {
    const img = h("img", { alt: name, draggable: false, src: url });
    const button = h("button", { type: "button", class: "email-viewer-thumb", title: name, onclick: async () => { await dialog?.updateFocusTrapElements?.([el, lightboxElement()]); openLightbox(url, name, { onClose: () => dialog?.updateFocusTrapElements?.([]) }); } }, img);
    img.addEventListener("error", () => button.replaceWith(onFail()), { once: true });
    return button;
  };
  // the parsed email's attachments (their bytes are in memory)
  function parsedFiles(parsed) {
    const images = parsed.attachments.filter((a) => /^image\//.test(a.type)), others = parsed.attachments.filter((a) => !/^image\//.test(a.type));
    const dl = (a) => () => save(new Blob([a.bytes], { type: "application/octet-stream" }), a.name);
    const asFile = (a) => chip(a.name, a.type, a.size, dl(a), T.PHOTO_SKIPPED);
    const thumbs = images.map((a) => (showsImage(a.type) ? thumb(a.name, urlFor(new Blob([a.bytes], { type: a.type })), () => asFile(a)) : asFile(a)));
    return filesSection(thumbs, others.map((a) => chip(a.name, a.type, a.size, dl(a), a.size >= EMAIL.MAX_ATTACH_BYTES ? T.TOO_BIG_FILE : null)), parsed.decorations);
  }
  // an older entry's own files (fetched when drawn)
  function entryFiles(list) {
    const dl = (f) => async () => { try { save(await fetchFile(f), f.name); } catch { console.warn("Email view: couldn't download a file."); } };
    const images = list.filter((f) => isInlineImage(f.contentType)), others = list.filter((f) => !isInlineImage(f.contentType));
    const thumbs = images.map((f) => {
      const host = h("span", { class: "email-skel-thumb" });
      fetchFile(f).then((b) => host.replaceWith(thumb(f.name, urlFor(b), () => chip(f.name, f.contentType, f.size, dl(f))))).catch(() => host.replaceWith(chip(f.name, f.contentType, f.size, dl(f))));
      return host;
    });
    return filesSection(thumbs, others.map((f) => chip(f.name, f.contentType, f.size, dl(f))), 0);
  }
  function filesSection(thumbs, chips, decorations) {
    const head = text("h3", "email-viewer-h", T.VIEWER_FILES);
    if (!thumbs.length && !chips.length) return h("section", { class: "email-viewer-files" }, head, text("div", "plan-note", T.VIEWER_NO_FILES));
    return h("section", { class: "email-viewer-files" }, head, thumbs.length ? h("div", { class: "email-viewer-thumbs" }, ...thumbs) : null, ...chips,
      decorations ? text("div", "plan-note", T.VIEWER_DECORATION(decorations)) : null);
  }

  // file: the stored email ({ id, name, url, size }) or null; key: the parse cache's key; fallback: { text, top, files }
  async function show({ file: f = null, key = null, fallback = null }) {
    const mine = ++seq;
    file = f; blobPromise = null;
    if (!f) {
      // plain text (the flow's Html to text): short lines compacted, as for a plain-text email (section 99)
      const msgs = dropEmptyForward(splitChain(compactShortLines(String(fallback?.text ?? "").replace(/\r\n?/g, "\n")), fallback?.top ?? {}), fallback?.top?.subject);
      el.replaceChildren(messagesPart(msgs), entryFiles(fallback?.files ?? []));
      return;
    }
    el.replaceChildren(skeleton());
    try {
      const parsed = await parseCached(key, async () => (await blobOf()).text());
      if (mine !== seq) return;
      onParsed(parsed);
      // section 100: a forward with no text of its own is left out (Download original still has it)
      const msgs = dropEmptyForward(splitChain(parsed.text, { from: parsed.from.name, date: parsed.date, subject: parsed.subject }), parsed.subject);
      // section 99: attachments the scan was still holding back when the email was stored
      const scan = scanPlaceholderCount(parsed) ? text("div", "plan-note ws-note-bad email-scan-note", T.SCAN_NOTE) : null;
      el.replaceChildren(...[scan, messagesPart(msgs), parsedFiles(parsed), h("div", { class: "email-viewer-foot" }, downloadButton)].filter(Boolean));
    } catch (err) {
      if (mine !== seq) return;
      if (err?.code !== "EPARSE") console.warn("Email view: couldn't load the email."); // never its name or text
      el.replaceChildren(text("div", "plan-note ws-note-bad email-viewer-error", T.PARSE_FAILED), h("div", { class: "email-viewer-foot" }, downloadButton));
    }
  }
  function dispose() {
    seq++;
    for (const u of urls) URL.revokeObjectURL(u);
    urls = [];
    blobPromise = null;
    el.replaceChildren();
  }
  return { el, show, dispose, get urls() { return urls.length; } };
}

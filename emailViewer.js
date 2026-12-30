import { h } from "./dom.js";
import { EMAIL, NOTES } from "./config.js";
import { stripTag } from "./emailCode.js";
import { isLightboxOpen } from "./lightbox.js";
import { createEmailView } from "./emailView.js";
import { fmtDate, fmtName } from "./emailFormat.js";

// The email viewer (section 97): "Original email" on an email entry opens it instead of only downloading. A panel in
// the top layer (a manual popover, like the lightbox), so it covers the Notes dialog that opened it. Top to bottom:
// the subject, the sender's name and the date; the messages (emailChain.splitChain on the parsed text), newest first,
// the earlier ones behind "Show N earlier messages"; the attachments: images as thumbnails (Blob URLs; a click opens the
// lightbox), everything else, and any image the browser can't show (HEIC), as name, size and Download; "Download
// original" (the stored email, saved as .eml). Everything is text: the email's HTML is never put into the page, and
// nothing remote ever loads. Every Blob URL is revoked when it closes. A file that can't be read: the config message,
// and Download original still works. Esc, the X or the scrim close it.
//
// opts: { fetchFile (file) -> Promise of a Blob (the notes store's fetchAttachment), dialog (the Calcite dialog under it,
// whose focus trap must let it in) }. Returns { open({ file, key }), close(), isOpen() }.
let current = null;
export const isEmailViewerOpen = () => !!current?.isOpen();

export function createEmailViewer({ fetchFile, dialog = null }) {
  const T = EMAIL.TEXT;
  const timeFmt = new Intl.DateTimeFormat(undefined, EMAIL.TIME_FORMAT);
  const when = (ms) => (Number.isFinite(ms) ? timeFmt.format(new Date(ms)) : "");
  const text = (tag, cls, value) => { const e = h(tag, { class: cls }); e.textContent = value ?? ""; return e; };
  let open = false, returnFocus = null;

  const title = text("h2", "email-viewer-title", T.VIEWER_HEADING);
  title.id = "email-viewer-title";
  const meta = text("div", "email-viewer-meta", "");
  // section 98: the body is the shared email view (emailView.js), the same as the timeline card's full exchange
  const view = createEmailView({ fetchFile, dialog, onParsed: (p) => { title.textContent = stripTag(p.subject) || T.VIEWER_HEADING; meta.textContent = T.VIEWER_FROM(fmtName(p.from?.name), fmtDate(p.date, when)); } });
  const body = h("div", { class: "email-viewer-body" }, view.el);
  const closeButton = h("calcite-button", { appearance: "transparent", kind: "neutral", iconStart: "x", scale: "m", label: T.VIEWER_CLOSE, title: T.VIEWER_CLOSE, class: "email-viewer-close", onclick: () => close() });
  const panel = h("div", { class: "email-viewer", role: "dialog", tabIndex: -1 },
    h("div", { class: "email-viewer-head" }, h("div", { class: "email-viewer-heading" }, title, meta), closeButton), body);
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", title.id);
  const scrim = h("div", { class: "email-viewer-scrim", onclick: (e) => { if (e.target === scrim) close(); } }, panel);
  const overlay = h("div", { class: "email-viewer-overlay", hidden: true, onkeydown: (e) => { if (e.key === "Escape" && !isLightboxOpen()) { e.stopPropagation(); e.preventDefault(); close(); } } }, scrim);
  if ("popover" in HTMLElement.prototype) overlay.popover = "manual";
  document.body.append(overlay);

  // file: the stored email's attachment ({ id, name, url, size }); key: what the parse is cached by (its object id and
  // attachment id)
  async function openViewer({ file, key = null }) {
    if (open) close();
    returnFocus = document.activeElement;
    title.textContent = T.VIEWER_HEADING;
    meta.textContent = "";
    overlay.hidden = false;
    try { if (overlay.popover && !overlay.matches(":popover-open")) overlay.showPopover(); } catch { /* a fixed overlay then */ }
    open = true;
    current = api;
    await dialog?.updateFocusTrapElements?.([panel]);
    panel.focus();
    await view.show({ file, key });
  }
  function close() {
    if (!open) return;
    open = false;
    try { if (overlay.popover && overlay.matches(":popover-open")) overlay.hidePopover(); } catch { /* already closed */ }
    overlay.hidden = true;
    view.dispose();
    dialog?.updateFocusTrapElements?.([]);
    if (current === api) current = null;
    returnFocus?.focus?.();
  }
  const api = { open: openViewer, close, isOpen: () => open, get urls() { return view.urls; } };
  return api;
}

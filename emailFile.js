import { fill, h } from "./dom.js";
import { EMAIL, NOTES, REQUESTS, SEARCH } from "./config.js";
import { quote } from "./filterSql.js";
import { toast } from "./toast.js";
import { getParam, setParam } from "./urlParams.js";
import { parseEntryParam, storedTarget } from "./entryLink.js";
import { codeOf, entryCode, findCodes, normalizeCode, stripTag } from "./emailCode.js";
import { compactShortLines, dropEmptyForward, splitChain } from "./emailChain.js";
import { messageBody } from "./emailView.js";
import { attachmentRowModel, fmtName, messageRowModel } from "./emailFormat.js";
import { buildEmailEntry, filedUnderFor, filingPlan, inboxUpdate, matchSuggestions } from "./emailInboxLogic.js";
import { fileIcon } from "./attachmentLogic.js";
import { isStoredEmail, parseCached, scanPlaceholderCount } from "./emailParse.js";
import { makeFiles, photoPlan, showsImage } from "./emailPhotos.js";
import { fitText, safeText } from "./textFit.js";
import { fileBlocker, fileDialogState, initialFileState, ticked } from "./fileDialogState.js";
import { fileInOrder } from "./emailFiling.js";

// "File this email" (sections 96 to 98): one dialog, plain words, that helps the user choose a place. Opened from For
// you's emails to file, or ?inbox=<GlobalID> (after sign-in, like ?entry=). Not modal and draggable, so the map stays
// usable. Its state (fileDialogState: the place and the ticks) survives Pick on the map and a selection change.
//
// Top: the chosen place ("Files to: <label>", Change) or "Choose where this email goes."; File email stays disabled until
// there is one, with the reason under it.
// Where, in this order:
//   1. suggestions from the email itself (emailCode.findCodes on its parsed subject and text): parcels by tax ID,
//      requests by request number, entries by code (matchSuggestions);
//   2. "Use the selected <type>: <label>" when the map has a selection that takes notes;
//   3. Pick on the map: the dialog becomes a bar over the map ("Click a feature on the map to file this email ·
//      Cancel"); the map works as usual; the first feature with notes selected becomes the place and the dialog comes
//      back. Cancel or Esc: the dialog comes back unchanged;
//   4. Search: the app's own parcel, road and location search box, moved into the dialog while it is used there (and
//      put back after); its pick becomes the place;
//   5. More ways: enter a code (an E- code or a request number).
// Messages: one card per message (a checkbox, all ticked; sender · date; the preview without the signature; Read shows
// the whole message with the signature folded), "3 of 4 messages" and Select all / none. Files: the same cards in two
// columns (a thumbnail for images, else an icon; the name and size). Original email: "Keep the original email".
// Every shown value goes through emailFormat.js, so a missing one is left out, never "null".
// File email: the entry with the ticked messages (filed_under the entry's code when the place is an entry), the stored
// email if kept, the ticked photos resized and the ticked files, then the row is marked filed. Not needed: dismissed.
// Move (an email entry): Where only; every file copied; the old entry retracted after.
//
// opts: { notes, notesLayer, inbox (emailInbox.js), requests (requests.js or null), search (search.js or null),
// panel }. Returns { open({ gid } | { entry }), openFromUrl(), close(), state }.
export function createEmailFile({ notes, notesLayer, inbox, requests = null, search = null, panel = null }) {
  const T = EMAIL.TEXT;
  const dayFmt = new Intl.DateTimeFormat(undefined, EMAIL.TIME_FORMAT);
  const text = (tag, cls, value) => { const e = h(tag, { class: cls }); e.textContent = value ?? ""; return e; };
  const F = EMAIL.INBOX.FIELDS;
  const store = () => notesLayer.state.store;
  // a message's own words: no banner, no signature (section 100: previews)

  // ---- the dialog
  const chosenBar = h("div", { class: "email-file-chosen", ariaLive: "polite" });
  const suggestHost = h("div", { class: "email-file-where", role: "radiogroup", ariaLabel: T.WHERE });
  const pickButton = h("calcite-button", { scale: "s", appearance: "outline", iconStart: "cursor-click", class: "email-file-pick", onclick: () => startPick() }, T.PICK_ON_MAP);
  const searchButton = h("calcite-button", { scale: "s", appearance: "outline", iconStart: "search", class: "email-file-search-toggle", hidden: !search, onclick: () => toggleSearch() }, T.SEARCH_PLACE);
  const searchHost = h("div", { class: "email-file-search-host", hidden: true });
  const codeBox = h("calcite-input-text", { scale: "s", placeholder: T.CODE_PLACEHOLDER, class: "email-file-code", label: T.ENTER_CODE, onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); findCode(); } } });
  const more = h("details", { class: "email-file-more" }, h("summary", {}, T.MORE_WAYS),
    h("div", { class: "email-file-search-line" }, codeBox, h("calcite-button", { scale: "s", appearance: "outline", onclick: () => findCode() }, T.SEARCH_FIND)));
  const whereSection = h("section", { class: "email-file-where-section" }, h("h3", { class: "email-file-h" }, T.PLACE_HEADING), suggestHost,
    h("div", { class: "email-file-ways" }, pickButton, searchButton), searchHost, more);
  const what = h("div", { class: "email-file-what" });
  const say = text("div", "plan-note email-file-note", "");
  say.ariaLive = "polite";
  const reason = text("div", "plan-note email-file-reason", "");
  const fileButton = h("calcite-button", { slot: "footer-end", kind: "brand", class: "email-file-go", onclick: () => go() }, T.FILE);
  const dismissButton = h("calcite-button", { slot: "footer-start", appearance: "outline", kind: "neutral", class: "email-file-dismiss", onclick: () => dismiss() }, T.NOT_NEEDED);
  const body = h("div", { class: "email-file-body" }, chosenBar, whereSection, what, say, reason);
  const dialog = h("calcite-dialog", { id: "email-file-dialog", modal: false, dragEnabled: true, escapeDisabled: true, scale: "m", width: "s", heading: T.DIALOG_HEADING }, body, dismissButton, fileButton);
  dialog.style.setProperty("--calcite-dialog-max-size-x", "min(38rem, calc(100vw - 32px))");
  dialog.style.setProperty("--calcite-dialog-min-size-x", "min(38rem, calc(100vw - 32px))");
  document.body.append(dialog);
  // Pick on the map: the bar over the map
  const pickBar = h("div", { class: "email-pick-bar", hidden: true, role: "status" }, h("calcite-icon", { icon: "cursor-click", scale: "s" }), text("span", "", T.PICK_BAR),
    h("calcite-button", { scale: "s", appearance: "outline", kind: "neutral", class: "email-pick-cancel", onclick: () => cancelPick() }, T.PICK_CANCEL));
  (document.getElementById("map-host") ?? document.body).append(pickBar);

  // ---- state
  let mode = "file"; // "file" (an inbox row) or "move" (an email entry)
  let row = null, source = null, messages = [], files = [], stored = null, parsed = null;
  let st = initialFileState();
  let suggestionList = [], selection = null;
  let busy = false, done = false, isOpen = false, onClosed = null, seq = 0, urls = [], rowGid = null;
  const dispatch = (action) => { st = fileDialogState(st, action); render(); };
  const setNote = (msg, bad = false) => { say.textContent = msg ?? ""; say.classList.toggle("ws-note-bad", !!bad); };

  // ---- places ({ key, kind, label, target, subject | objectId, entry, from })
  const keyOf = (kind, target) => `${kind}:${target.key}`;
  async function entryPlace(code) {
    const e = await store()?.byCode?.(code).catch(() => null);
    const t = e && storedTarget(e);
    return t ? { key: keyOf("entry", { key: code }), kind: "entry", label: T.MATCH_ENTRY(code, fmtName(t.label)), target: t, objectId: e.objectId, entry: e } : null;
  }
  async function requestPlace(id) {
    if (!requests) return null;
    const oid = await requests.oidOf(id).catch(() => null);
    if (oid === null || oid === undefined) return null;
    const t = storedTarget({ source: { layerKey: REQUESTS.SOURCE_KEY, idValue: id, label: `${NOTES.SOURCES.find((s) => s.key === REQUESTS.SOURCE_KEY)?.label?.prefix ?? ""}${id}` } });
    return t ? { key: keyOf("request", t), kind: "request", label: T.MATCH_REQUEST(fmtName(t.label)), target: t, subject: { layer: requests.layer, oid, kind: "point", layerTitle: requests.layer.title } } : null;
  }
  async function parcelPlace(id) {
    const layer = notes.parcelLayer?.();
    if (!layer) return null;
    try {
      const { features } = await layer.queryFeatures({ where: `${SEARCH.ID_FIELD} = ${quote(id)}`, outFields: [layer.objectIdField], returnGeometry: false, num: 1 });
      const oid = features[0]?.attributes?.[layer.objectIdField];
      const t = oid !== undefined && storedTarget({ source: { layerKey: "parcels", idValue: id, label: id } });
      return t ? { key: keyOf("parcel", t), kind: "parcel", label: T.MATCH_PARCEL(id), target: t, subject: { layer, oid, kind: "polygon", layerTitle: layer.title, isParcel: true } } : null;
    } catch { return null; }
  }
  async function selectionPlace() {
    const t = await notes.currentTarget?.().catch(() => null);
    const s = notes.subject;
    return t && s ? { key: keyOf("feature", t), kind: "selection", label: T.USE_SELECTED(fmtName(t.noun), fmtName(t.label)), chosenLabel: fmtName(t.label), target: t, subject: s } : null;
  }
  async function suggestionsFor(found) {
    const look = async (list, fn) => new Map((await Promise.all(list.map(async (k) => [k, await fn(k)]))).filter(([, v]) => v));
    const [entries, reqs, parcels] = await Promise.all([look(found.codes, entryPlace), look(found.requests, requestPlace), look(found.parcels, parcelPlace)]);
    return matchSuggestions(found, { entries, requests: reqs, parcels }).map((m) => ({ ...m, from: "suggestion" }));
  }

  // ---- drawing
  function render() {
    if (!isOpen) return;
    const p = st.place;
    chosenBar.replaceChildren(...(p
      ? [h("calcite-icon", { icon: "pin", scale: "s" }), text("span", "email-file-chosen-label", T.FILES_TO(fmtName(p.chosenLabel) || fmtName(p.label))),
        h("button", { type: "button", class: "table-link email-file-change", onclick: () => { dispatch({ type: "clear" }); whereSection.scrollIntoView?.({ block: "nearest" }); } }, T.CHANGE_PLACE)]
      : [text("span", "email-file-chosen-none", T.NO_PLACE)]));
    chosenBar.classList.toggle("none", !p);
    // the radios: suggestions, then the selection
    const radio = (q) => h("label", { class: "email-file-radio" }, h("calcite-radio-button", { name: "email-file-where", value: q.key, labelText: fmtName(q.label), checked: st.place?.key === q.key,
      oncalciteRadioButtonChange: () => dispatch({ type: "choose", place: q }) }));
    const list = [...suggestionList, ...(selection && !suggestionList.some((q) => q.target.key === selection.target.key) ? [selection] : [])];
    suggestHost.replaceChildren(...list.map(radio));
    suggestHost.hidden = !list.length;
    renderWhat();
    // File email: disabled until there is a place (and a message), with the reason under it
    const why = busy || done ? "" : fileBlocker(st, { move: mode === "move", reasons: { NO_PLACE: T.NO_PLACE, NO_MESSAGE: T.PICK_ONE } });
    fileButton.disabled = !!why || busy || done || !notesLayer.state.canAdd;
    fileButton.loading = busy;
    reason.textContent = why;
    reason.hidden = !why;
    dismissButton.hidden = mode !== "file";
    dismissButton.disabled = busy || done;
  }
  let whatDrawn = null; // what the What section was drawn for: ticking doesn't redraw it (an open Read stays open)
  // Section 100: Messages, Files and Original email, each under a small heading; one card per message and per file,
  // the whole card toggling its checkbox (not Read, the signature's "···" or the checkbox itself); "3 of 4 messages" and
  // Select all / Select none above each list. Every value through emailFormat (no "null" ever shows).
  function renderWhat() {
    const key = `${seq}:${mode}:${messages.length}:${parsed?.attachments?.length ?? 0}:${done}`;
    if (whatDrawn === key) { syncTicks(); return; }
    whatDrawn = key;
    if (done && !messages.length) return;
    if (mode === "move") { what.replaceChildren(text("div", "plan-note", T.MOVE_WHAT(messages.length, files.length))); return; }
    if (!messages.length) { what.replaceChildren(text("div", "plan-note", T.LOADING)); return; }
    // a card toggles its checkbox from anywhere but its own controls
    const card = (cls, action, ...children) => {
      const el = h("div", { class: `email-file-card ${cls}` }, ...children);
      el.addEventListener("click", (e) => { if (e.target.closest?.("button, a, calcite-checkbox, .email-file-msg-full")) return; dispatch(action); });
      return el;
    };
    const listHead = (countCls, all, none) => h("div", { class: "email-file-list-head" }, text("span", `email-file-count ${countCls}`, ""),
      h("button", { type: "button", class: "table-link email-file-all", onclick: () => dispatch({ type: all }) }, T.SELECT_ALL),
      h("button", { type: "button", class: "table-link email-file-none", onclick: () => dispatch({ type: none }) }, T.SELECT_NONE));
    const msgCards = messages.map((m, i) => {
      const row = messageRowModel(m, { format: dayFmt });
      const box = h("calcite-checkbox", { scale: "s", class: "email-file-msg", checked: !!st.messages[i], label: row.title || T.MESSAGE_FALLBACK(i + 1), oncalciteCheckboxChange: () => dispatch({ type: "toggleMessage", index: i }) });
      const full = h("div", { class: "email-file-msg-full" }, messageBody(m.body)); // the signature folded
      full.hidden = true;
      const read = h("button", { type: "button", class: "table-link email-file-read", onclick: () => { full.hidden = !full.hidden; read.textContent = full.hidden ? T.READ : T.READ_LESS; } }, T.READ);
      const top = h("div", { class: "email-file-card-top" }, box, h("span", { class: "email-file-card-title" }, row.name ? h("strong", {}, row.name) : null, row.name && row.date ? " · " : "", row.date));
      return card("email-file-msg-card", { type: "toggleMessage", index: i }, top, row.preview ? text("div", "email-file-preview", row.preview) : null, read, full);
    });
    const plan = photoPlan(parsed?.attachments ?? []);
    const attCards = (parsed?.attachments ?? []).map((a, i) => {
      const row = attachmentRowModel(a);
      const box = h("calcite-checkbox", { scale: "s", class: "email-file-file", checked: !!st.attachments[i], label: row.name, oncalciteCheckboxChange: () => dispatch({ type: "toggleAttachment", index: i }) });
      let pic;
      if (showsImage(a.type)) {
        const u = URL.createObjectURL(new Blob([a.bytes], { type: a.type }));
        urls.push(u);
        pic = h("img", { class: "email-file-thumb", alt: "", src: u, draggable: false });
        pic.addEventListener("error", () => pic.replaceWith(h("calcite-icon", { icon: fileIcon(row.name, a.type), scale: "m" })), { once: true });
      } else pic = h("calcite-icon", { icon: fileIcon(row.name, a.type), scale: "m" });
      const skip = plan[i]?.kind === "skip";
      return card("email-file-att", { type: "toggleAttachment", index: i }, h("div", { class: "email-file-card-top" }, box, pic),
        text("span", "email-file-att-name", row.name), row.size ? text("span", "email-file-att-size", row.size) : null,
        skip ? text("div", "plan-note email-file-att-note", plan[i].reason === "size" ? T.TOO_BIG_FILE : T.PHOTO_SKIPPED_FILING) : null);
    });
    const keepBox = stored ? h("calcite-checkbox", { scale: "s", class: "email-file-keep", checked: st.keep, labelText: T.KEEP_ORIGINAL, oncalciteCheckboxChange: () => dispatch({ type: "toggleKeep" }) }) : null;
    fill(what,
      h("section", { class: "email-file-section" }, h("h3", { class: "email-file-h" }, T.MESSAGES_HEADING), listHead("msgs", "allMessages", "noMessages"), h("div", { class: "email-file-cards" }, ...msgCards)),
      attCards.length ? h("section", { class: "email-file-section" }, h("h3", { class: "email-file-h" }, T.FILES_HEADING), listHead("files", "allAttachments", "noAttachments"), h("div", { class: "email-file-cards email-file-grid" }, ...attCards)) : null,
      keepBox ? h("section", { class: "email-file-section email-file-keep-row" }, h("h3", { class: "email-file-h" }, T.ORIGINAL_HEADING), keepBox, text("div", "plan-note", T.KEEP_ORIGINAL_HINT)) : null);
    syncTicks();
  }
  function syncTicks() {
    what.querySelectorAll(".email-file-msg").forEach((b, i) => { b.checked = !!st.messages[i]; b.closest(".email-file-card")?.classList.toggle("ticked", !!st.messages[i]); });
    what.querySelectorAll(".email-file-file").forEach((b, i) => { b.checked = !!st.attachments[i]; b.closest(".email-file-card")?.classList.toggle("ticked", !!st.attachments[i]); });
    const k = what.querySelector(".email-file-keep");
    if (k) k.checked = st.keep;
    const mc = what.querySelector(".email-file-count.msgs"), fc = what.querySelector(".email-file-count.files");
    if (mc) mc.textContent = T.MESSAGES_OF(ticked(st.messages).length, messages.length);
    if (fc) fc.textContent = T.FILES_OF(ticked(st.attachments).length, parsed?.attachments?.length ?? 0);
  }

  // ---- Pick on the map (the dialog becomes a bar; it is hidden, not closed, so nothing is lost)
  function startPick() {
    putSearchBack();
    dispatch({ type: "startPick" });
    dialog.style.display = "none";
    pickBar.hidden = false;
  }
  function endPick() { pickBar.hidden = true; dialog.style.display = ""; }
  function cancelPick() { if (!st.picking) return; dispatch({ type: "cancelPick" }); endPick(); }
  // the selection changed (a click, a search pick): offered as "Use the selected …"; it becomes the place while picking
  // or searching
  async function onSelection() {
    if (!isOpen || busy || done) return;
    const sel = await selectionPlace();
    selection = sel;
    if (sel && st.picking) { dispatch({ type: "picked", place: sel }); endPick(); return; }
    if (sel && !searchHost.hidden) { putSearchBack(); dispatch({ type: "choose", place: { ...sel, from: "search" } }); return; }
    render();
  }

  // ---- Search: the app's own search box, inside the dialog while it is used there
  let searchHome = null;
  function toggleSearch() { if (searchHost.hidden) takeSearch(); else putSearchBack(); }
  function takeSearch() {
    const box = document.querySelector("#map-host > .parcel-search");
    if (!box) return;
    searchHome = { parent: box.parentElement, next: box.nextSibling };
    search?.setLive?.(false, "email"); // places only: the activity search's results would open behind the dialog
    searchHost.append(box);
    searchHost.hidden = false;
    searchButton.appearance = "solid";
    box.querySelector(".parcel-search-input")?.setFocus?.();
  }
  function putSearchBack() {
    const box = searchHost.querySelector(".parcel-search");
    if (box) search?.setLive?.(true, "email");
    if (box && searchHome) searchHome.parent.insertBefore(box, searchHome.next?.parentElement === searchHome.parent ? searchHome.next : null);
    searchHome = null;
    searchHost.hidden = true;
    searchButton.appearance = "outline";
  }

  // ---- Enter a code: an E- code or a request number
  async function findCode() {
    const v = String(codeBox.value ?? "").trim();
    if (!v) return;
    const code = normalizeCode(v);
    const reqRe = new RegExp(`^${EMAIL.FIND.REQUEST.source.replace(/^\\b|\\b$/g, "")}$`, "i");
    const p = code ? await entryPlace(code) : reqRe.test(v) ? await requestPlace(v.toUpperCase()) : null;
    if (!p) { setNote(T.CODE_NONE, true); return; }
    setNote("");
    const q = { ...p, from: "code" };
    if (!suggestionList.some((x) => x.key === q.key)) suggestionList = [...suggestionList, q];
    dispatch({ type: "choose", place: q });
  }

  // ---- open and close
  // place (section 100, Add email from a feature's Activity Log): the place already chosen
  async function open({ gid = null, entry = null, onClose = null, place: preset = null } = {}) {
    if (isOpen) close();
    const mine = ++seq;
    mode = entry ? "move" : "file";
    rowGid = gid;
    row = null; source = entry; messages = []; files = []; stored = null; parsed = null; suggestionList = []; selection = null;
    busy = false; done = false; onClosed = onClose; whatDrawn = null;
    st = initialFileState();
    dialog.heading = mode === "move" ? T.MOVE_HEADING : T.DIALOG_HEADING;
    setNote("");
    codeBox.value = ""; more.open = false; putSearchBack(); endPick();
    isOpen = true;
    dialog.style.display = "";
    dialog.open = true;
    render();
    try {
      const nl = await notesLayer.ensure();
      if (nl.status !== "ready") throw new Error(NOTES.TEXT.LAYER_UNAVAILABLE);
      if (mode === "file") {
        row = await inbox.row(gid);
        if (!row) throw new Error(NOTES.LINK.TEXT.NOT_FOUND);
        const status = String(row[F.STATUS] ?? EMAIL.INBOX.STATUS.UNFILED).toLowerCase();
        if (status !== EMAIL.INBOX.STATUS.UNFILED) { done = true; what.replaceChildren(); setNote(T.ALREADY(status)); render(); return; }
        const received = row[F.RECEIVED] instanceof Date ? row[F.RECEIVED].getTime() : row[F.RECEIVED];
        files = await inbox.files(row[inbox.state.oidField]);
        stored = files.find((f) => isStoredEmail(f)) ?? null;
        if (stored) {
          try { parsed = await parseCached(`inbox/${row[inbox.state.oidField]}/${stored.id}`, async () => (await inbox.fetchFile(stored)).text()); }
          catch { setNote(T.PARSE_FAILED, true); }
          if (parsed && scanPlaceholderCount(parsed)) setNote(T.SCAN_NOTE, true); // section 99
        }
        // section 100: a forward with no text of its own is left out of the list (and so of the entry)
        const subj = parsed?.subject || row[F.SUBJECT];
        messages = dropEmptyForward(parsed
          ? splitChain(parsed.text, { from: parsed.from.name || row[F.FROM_NAME], date: parsed.date ?? received, subject: stripTag(subj) })
          : splitChain(compactShortLines(String(row[F.BODY] ?? "").replace(/\r\n?/g, "\n")), { from: row[F.FROM_NAME], date: received, subject: stripTag(subj) }), subj);
      } else {
        messages = dropEmptyForward(splitChain(entry.text, { from: entry.emailFromName, date: entry.eventDate, subject: entry.emailSubject }), entry.emailSubject);
        files = (await store().attachmentsOf([entry.objectId]))[entry.objectId] ?? [];
      }
      if (mine !== seq) return;
      st = fileDialogState(initialFileState(), { type: "init", messages: messages.length, attachments: parsed?.attachments?.length ?? 0, original: !!stored });
      if (preset) st = fileDialogState(st, { type: "choose", place: { ...preset, from: "preset" } });
      selection = await selectionPlace();
      render();
      // the suggestions arrive after: from the email itself (its parsed subject and text, else the row's)
      if (mode === "file") {
        const found = parsed ? findCodes(parsed.subject, parsed.text) : findCodes(row[F.SUBJECT], row[F.BODY]);
        const list = await suggestionsFor(found);
        if (mine !== seq) return;
        suggestionList = [...list, ...suggestionList.filter((q) => q.from === "code")];
        dispatch({ type: "suggestions", places: suggestionList });
      }
    } catch (err) {
      if (mine !== seq) return;
      done = true;
      what.replaceChildren();
      setNote(T.LOAD_FAILED(err?.message ?? String(err)), true);
      render();
    }
  }
  function close() {
    if (!isOpen) return;
    dialog.open = false;
  }
  dialog.addEventListener("calciteDialogClose", () => {
    isOpen = false; seq++;
    putSearchBack(); endPick();
    for (const u of urls) URL.revokeObjectURL(u);
    urls = [];
    const cb = onClosed; onClosed = null; cb?.();
  });
  // Esc: while picking, Cancel; else closes without change (only while the focus is in the dialog, or nowhere: it isn't
  // modal, so another dialog may have the focus and its own Esc)
  window.addEventListener("keydown", (e) => {
    if (!isOpen || busy || e.key !== "Escape") return;
    if (st.picking) { e.stopPropagation(); e.preventDefault(); cancelPick(); return; }
    const at = document.activeElement;
    if (at && at !== document.body && !dialog.contains(at)) return;
    e.stopPropagation();
    close();
  }, true);
  panel?.onSelectionChange?.(() => setTimeout(onSelection, NOTES.COUNT_DEBOUNCE_MS + 50));

  // ---- file
  // Section 99: in order, through emailFiling.fileInOrder. 1. the row (Move: the old entry) is read again: already filed
  // (or moved) stops here, with a link to the entry; 2. the entry; 3. at once, the row filed with filed_entry (Move: the
  // old entry retracted), tried twice; 4. every file (the stored email if kept, the ticked photos resized, the ticked
  // files), each tried, the failures collected; 5. one toast. The file names that failed are only in the dialog.
  async function go() {
    if (busy || done) return; // a second click while saving can't file twice
    const place = st.place;
    if (!place) { setNote(T.NO_PLACE, true); return; }
    busy = true; render(); setNote(T.FILING);
    const nl = notesLayer.state, s = store();
    const picks = ticked(st.messages), attPicks = ticked(st.attachments), keep = st.keep;
    let skipped = [];
    const result = await fileInOrder({
      check: async () => {
        if (mode === "move") {
          const e = source?.globalId ? await s.entry(source.globalId).catch(() => null) : source;
          return e && e.status !== NOTES.STATUS.RETRACTED ? { ok: true } : { ok: false, detail: null };
        }
        const r = await inbox.row(rowGid).catch(() => null);
        const status = String(r?.[F.STATUS] ?? EMAIL.INBOX.STATUS.UNFILED).toLowerCase();
        return r && status === EMAIL.INBOX.STATUS.UNFILED ? { ok: true } : { ok: false, detail: r?.[F.FILED_ENTRY] ?? null };
      },
      add: async () => {
        const at = place.objectId !== undefined && place.objectId !== null ? await s.pointOf(place.objectId) : await notes.anchor(place.subject);
        if (!at?.point) throw new Error("the place has no point");
        const received = row ? (row[F.RECEIVED] instanceof Date ? row[F.RECEIVED].getTime() : row[F.RECEIVED]) : source?.eventDate;
        const rec = mode === "move" ? moveRecord(place.target) : buildEmailEntry(messages, picks, place.target, { authorName: await notes.fullName?.().catch(() => null), lengths: nl.lengths, received });
        if (rec.error) throw new Error(rec.error);
        // section 98: filed under the entry it goes on (its code), none on a feature; only where the layer has the field
        if (nl.email?.has?.FILED_UNDER) rec.attributes[NOTES.FIELDS.FILED_UNDER] = filedUnderFor(place, codeOf);
        const { objectId } = await s.add({ attributes: rec.attributes, point: at.point, wkid: at.wkid ?? nl.layer?.spatialReference?.wkid });
        return { objectId, globalId: (await s.globalIdsOf([objectId]))[objectId] ?? null };
      },
      settle: ({ globalId }) => (mode === "move" ? s.retract(source.objectId) : inbox.update(inboxUpdate(row[inbox.state.oidField], inbox.state.oidField, { filedEntry: globalId }))),
      steps: async ({ objectId, globalId }) => {
        const attach = (name, make) => ({ name, run: async () => s.attach(objectId, await make()) });
        if (mode === "move") return files.map((f) => attach(f.name, async () => new File([await s.fetchAttachment(f)], f.name || NOTES.ATTACH.TEXT.UNNAMED, { type: f.contentType || "application/octet-stream" })));
        const list = [];
        if (stored && keep) list.push(attach(stored.name, async () => new File([await inbox.fetchFile(stored)], stored.name, { type: "text/plain" })));
        if (parsed) {
          const code = (globalId && (await s.entry(globalId).catch(() => null))?.code) || entryCode(globalId);
          skipped = filingPlan({ messages, attachments: parsed.attachments }, { messages: picks, attachments: attPicks, code }).skipped;
          const made = await makeFiles(parsed, code, { picks: attPicks });
          skipped = [...skipped, ...made.skipped.filter((x) => !skipped.some((y) => y.name === x.name))];
          for (const f of made.files) list.push({ name: f.name, run: () => s.attach(objectId, f) });
        }
        return list;
      },
    });
    busy = false;
    if (result.status === "failed") {
      render();
      console.warn("Email filing: couldn't save the entry:", result.error?.message ?? String(result.error));
      setNote(T.SAVE_FAILED(result.error?.message ?? String(result.error)), true);
      return;
    }
    done = true;
    if (result.status === "already") {
      render();
      say.replaceChildren(mode === "move" ? T.ALREADY_MOVED : T.ALREADY_FILED);
      say.classList.add("ws-note-bad");
      if (result.detail) say.append(" ", h("button", { type: "button", class: "table-link email-file-open-entry", onclick: () => openFiled(result.detail) }, T.OPEN_ENTRY));
      inbox?.changed?.();
      return;
    }
    render();
    notes.changed?.(place.target);
    if (mode === "move" && source) notes.changed?.(storedTarget(source));
    inbox?.changed?.();
    const failed = result.failed.filter((n) => n !== null);
    const lines = [];
    if (!result.settled) lines.push(mode === "move" ? T.MOVE_NOT_RETRACTED : T.INBOX_NOT_UPDATED);
    if (result.failed.length) lines.push(T.FILES_FAILED(failed));
    if (skipped.length) lines.push(T.KEPT_IN_EMAIL(skipped.map((f) => f.name).join(", ")));
    const n = result.failed.length;
    toast(mode === "move" ? (n ? T.MOVED_SOME(n) : T.MOVED_OK) : (n ? T.FILED_SOME(n) : T.FILED_OK), place.target.label, { kind: n || !result.settled ? "warning" : "success", duration: n ? "slow" : "medium" });
    // the dialog stays open to say what went wrong (file names only here, never in the console); else it closes
    if (lines.length && (n || !result.settled)) { setNote(lines.join(" "), true); return; }
    close();
  }
  // "Open the entry" after "already filed": the entry the row was filed as
  async function openFiled(gid) {
    const e = await store()?.entry?.(gid).catch(() => null);
    if (!e) return;
    close();
    notes.openEntry?.({ entry: e, openParcel: search?.openParcel ? (id) => search.openParcel(id, { anyFilter: true }) : null });
  }
  // Move: the old entry's email as it is, on the new place (its text cut to the field if this layer's is shorter)
  function moveRecord(target) {
    const E = source, Fd = NOTES.FIELDS;
    const base = buildEmailEntry([{ from: E.emailFromName, date: E.eventDate, subject: E.emailSubject, body: "" }], [0], target, { lengths: notesLayer.state.lengths });
    if (base.error) return base;
    const L = notesLayer.state.lengths ?? {};
    const fit = (field, v) => (v ? fitText(safeText(v), L[field], EMAIL.CUT_MARKER) : null);
    return { attributes: { ...base.attributes, [Fd.TEXT]: fit(Fd.TEXT, E.text ?? "") ?? "", [Fd.AUTHOR_NAME]: E.authorName || null, [Fd.EVENT_DATE]: E.eventDate ?? null, [Fd.EMAIL_FROM_NAME]: fit(Fd.EMAIL_FROM_NAME, E.emailFromName), [Fd.EMAIL_SUBJECT]: fit(Fd.EMAIL_SUBJECT, E.emailSubject) } };
  }
  async function dismiss() {
    if (mode !== "file" || !row) return;
    busy = true; render();
    try {
      await inbox.update(inboxUpdate(row[inbox.state.oidField], inbox.state.oidField, { dismissed: true }));
      busy = false; done = true; render();
      inbox.changed();
      toast(T.DISMISSED, "", { kind: "info", duration: "fast" });
      close();
    } catch (err) {
      busy = false; render();
      setNote(T.SAVE_FAILED(err?.message ?? String(err)), true);
    }
  }

  // ?inbox=<GlobalID> (after sign-in, like ?entry=): opens the dialog; the parameter goes when it closes. A value that
  // isn't a GlobalID: one console warning.
  async function openFromUrl() {
    const P = EMAIL.INBOX.PARAM;
    const asked = parseEntryParam(getParam(location.search, P));
    if (!asked) return false;
    if (asked.error) { console.warn(NOTES.LINK.TEXT.BAD(P)); setParam(P, null); return false; }
    // section 98: someone else's email, for someone who isn't an email filer: a message, no dialog
    const r = await inbox.row(asked.gid).catch(() => null);
    if (r && !(await inbox.mayOpen(r))) { setParam(P, null); toast(T.NOT_YOURS, "", { kind: "warning", duration: "slow" }); return true; }
    await open({ gid: asked.gid, onClose: () => setParam(P, null) });
    return true;
  }

  return {
    open, openFromUrl, close, dialog,
    get state() {
      return { open: isOpen, mode, messages: messages.length, picks: ticked(st.messages), files: files.length, attachments: parsed?.attachments?.length ?? 0, attPicks: ticked(st.attachments), keep: st.keep,
        parsed: !!parsed, suggestions: suggestionList.map((p) => p.kind), selection: !!selection, chosen: st.place?.key ?? null, picking: st.picking, busy, done };
    },
  };
}

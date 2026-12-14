import { h } from "./dom.js";
import { NOTES } from "./config.js";
import { contactDraftHasContent } from "./draftLogic.js";
import { cleanName, dayValue, defaultDueDay, domainCodes, dueFromDay, formatPhone, isWriteInKey, pickerGroups, pickerLabel, taggedName, validEmail, validPhone, writeInRecipient } from "./contactLogic.js";

// The Contact half of the Notes composer (section 51, laid out in section 52, reordered in section 53). notesDialog.js
// places `top` above the note box and `bottom` under it. One column of labelled fields, every label the same style and
// flush left, in groups split by a rule:
//   top:    [When (date and time, default now); Method (one-tap chips, single); Customer type (chips, single); a switch
//           "Add customer details" opening name, phone and email (never required; the phone and email checked with
//           NOTES.CONTACT.PATTERNS)]
//           [Topics (chips, multiple); Permit or application submitted (Not asked / the domain's codes)]
//           [a switch "Needs a follow-up" opening the assignee (the org's staff list, me first, only people in the list)
//           and the day (DEFAULT_DAYS ahead), both required once on]
//   (the dialog's group: "What was discussed" and the link)
//   bottom: Staff contact (the signed-in full name, editable: someone may log for a colleague), in that last group.
// Method, customer type and permit offer only their domain's current codes (contactLogic.domainCodes); topics come from
// NOTES.CONTACT.TOPICS. No chip is focused or picked on open: focus goes to When. Nothing personal is ever logged.
//
// opts: { staff () -> Promise of { list, ok } (staffDirectory.js), me () -> Promise of the signed-in full name,
// onChange () }. Returns { top, bottom, set, reset, values, ready, dirty, draft, draftHasContent, restore, prefill,
// closing, followupOf, focus, loadPeople }.
// The follow-up assignee picker's items (section 77: the one function behind every staff picker: a contact's follow-up,
// Reassign and a request's Forward), from the staff list (staffDirectory.load(): the configured group or the
// organization, read once per session), me first as "Me (name)". keep: the username to keep selected.
// Each person with their title from the roster (section 83; pickers only). Section 84: the name is the item's heading
// (larger, the strong text color) and the title its description under it (a couple of points smaller, muted;
// index.html .staff-item), so the name stays easy to read; a picked person's chip shows the name alone. The combobox's
// search matches an item's description, label and metadata (calcite-combobox filterProps' default, 5.1: description,
// label, metadata, shortHeading; not heading), so the name and the title are both found; label ("Name - Title",
// contactLogic.pickerLabel) is also the item's accessible name. keep: a username, or several (multiple selection).
// A small note under a staff picker (section 87): shown once two or more people are picked, saying each gets their own
// email and the sender is CC'd on only one (followup_cc, section 85). It follows the picker's changes; update() after a
// change made in code (a restored draft). Returns the element, with update.
export function multiPickNote(combobox, T = NOTES.CONTACT.TEXT) {
  const note = h("div", { class: "plan-note multi-pick-note", hidden: true });
  const update = () => {
    const n = combobox.selectedItems?.length ?? [combobox.value].flat().filter(Boolean).length;
    note.hidden = n < 2;
    note.textContent = n < 2 ? "" : T.MULTI_PICK_NOTE(n);
  };
  combobox.addEventListener("calciteComboboxChange", update);
  note.update = update;
  return note;
}

// Two groups (section 93, contactLogic.pickerGroups): the staff at the top level, then a calcite-combobox-item-group
// "Outside the organization" (NOTES.CONTACT.TEXT.PICKER_EXTERNAL_HEADER) with the people outside it, then the write-in
// option last. While typing, Calcite hides a group with no match, header and all. The "(external)" tag stays on their
// names: the combobox's chips take their text from the item's heading (or shortHeading, which the row shows too), and
// the chips keep the tag.
export function fillAssignees(combobox, list, keep = null, T = NOTES.CONTACT.TEXT) {
  const kept = new Set((Array.isArray(keep) ? keep : [keep]).filter(Boolean).map(String));
  const item = (u) => {
    const name = u.name ?? u.fullName ?? u.username;
    // someone outside the organization (section 91): "Pat Kim (external)"; the tag is searchable too (metadata)
    const shown = u.isMe ? T.STAFF_ME(name) : u.external ? taggedName(name, u.username) : name;
    const tag = u.external ? (isWriteInKey(u.username) ? T.WRITEIN_TAG : T.EXTERNAL_TAG) : "";
    return h("calcite-combobox-item", { class: `staff-item${u.external ? " staff-item-external" : ""}`, value: u.username, heading: shown, description: u.title ?? "", label: pickerLabel(u), metadata: { name: name ?? "", title: u.title ?? "", tag }, selected: kept.has(String(u.username)) });
  };
  const { staff, external } = pickerGroups(list);
  combobox.replaceChildren(...staff.map(item), externalGroup(combobox, T, external.map(item)));
  combobox.writeIn?.afterFill(kept); // section 91: this session's write-ins (into the group), then "Someone not on the list…"
}
// the picker's "Outside the organization" group (made once per fill; its items in order)
function externalGroup(combobox, T, items = []) {
  const g = h("calcite-combobox-item-group", { label: T.PICKER_EXTERNAL_HEADER, class: "staff-group-external" }, ...items);
  g.hidden = !items.length;
  return g;
}

// ---- write-ins (section 91, item 5): the last option of a staff picker, "Someone not on the list…", opens two fields
// under it: Email (required, NOTES.CONTACT.PATTERNS.EMAIL) and Name (optional), with Add and Cancel. Add picks the
// person (contactLogic.writeInRecipient): "Name (write-in)", or the email alone; an address that belongs to someone on
// the list picks that entry instead, with one line. Works with single and multiple selection. Esc or Cancel closes the
// fields. Write-ins are kept for this picker only (find), never stored for reuse, never logged.
//   opts: { enabled () -> whether write-ins are offered (the notes layer has followup_external), people () -> the
//   pickers' list (with emails, to match an address to someone on it), saver () -> { save(person) -> Promise of their
//   picker entry, title: whether a title is asked } or null (section 92: the roster takes new people) }. Returns { el
//   (the fields, under the picker), find(key) -> a write-in or a saved person, afterFill(kept) (fillAssignees calls it) }.
// Save to the roster (section 92; only when saver() gives one): a checkbox under the fields; checked, it asks for a title
// and needs the name, and Add saves the person to the roster as someone outside the organization (staff need an ArcGIS
// account), then picks them as any external person ("Name (external)", key external:<GlobalID>). A failed save keeps
// the fields open with the reason.
export const WRITEIN_OPTION = "__writein__";
export function createWriteIn(combobox, { enabled = () => false, people = () => [], saver = () => null, T = NOTES.CONTACT.TEXT } = {}) {
  const added = [];
  const email = h("calcite-input-text", { scale: "s", label: T.WRITEIN_EMAIL, placeholder: T.EMAIL_EXAMPLE, class: "writein-email", autocomplete: "off" });
  const name = h("calcite-input-text", { scale: "s", label: T.WRITEIN_NAME, class: "writein-name", autocomplete: "off" });
  const addButton = h("calcite-button", { scale: "s", kind: "brand", class: "writein-add", onclick: () => add() }, T.WRITEIN_ADD);
  const cancel = h("calcite-button", { scale: "s", appearance: "outline", class: "writein-cancel", onclick: () => close() }, T.WRITEIN_CANCEL);
  const title = h("calcite-input-text", { scale: "s", label: T.WRITEIN_TITLE, class: "writein-title", autocomplete: "off" });
  const nameText = h("span", { class: "writein-name-text" }, T.WRITEIN_NAME); // "Name (optional)", or "Name" while saving
  const titleLabel = h("calcite-label", { scale: "s", class: "writein-title-label", hidden: true }, T.WRITEIN_TITLE, title);
  const save = h("calcite-checkbox", { scale: "s", class: "writein-save", oncalciteCheckboxChange: () => syncSave() });
  const saveRow = h("div", { class: "writein-save-row", hidden: true }, h("calcite-label", { scale: "s", layout: "inline" }, save, T.WRITEIN_SAVE), h("div", { class: "plan-note writein-save-hint" }, T.WRITEIN_SAVE_HINT));
  const fieldMsg = h("div", { class: "plan-note ws-note-bad writein-msg", role: "status", hidden: true });
  const fields = h("div", { class: "writein-fields", hidden: true },
    h("calcite-label", { scale: "s" }, T.WRITEIN_EMAIL, email), h("calcite-label", { scale: "s" }, nameText, name), saveRow, titleLabel, fieldMsg, h("div", { class: "note-confirm" }, addButton, cancel));
  const saving = () => !!saver() && !saveRow.hidden && save.checked;
  function syncSave() {
    titleLabel.hidden = !(saving() && saver()?.title);
    nameText.textContent = saving() ? T.WRITEIN_NAME_SAVING : T.WRITEIN_NAME;
    name.label = nameText.textContent;
    if (saving()) requestAnimationFrame(() => (String(name.value ?? "").trim() ? (saver()?.title ? title : addButton) : name).setFocus?.());
  }
  const showMsg = (text) => { fieldMsg.textContent = text ?? ""; fieldMsg.hidden = !text; };
  const onList = h("div", { class: "plan-note writein-on-list", role: "status", hidden: true });
  const el = h("div", { class: "writein" }, fields, onList);
  const multiple = () => combobox.selectionMode === "multiple";
  const values = () => (combobox.selectedItems?.length ? combobox.selectedItems.map((i) => i.value) : [combobox.value].flat()).filter(Boolean).map(String);
  const itemFor = (p, selected = false) => h("calcite-combobox-item", { class: "staff-item staff-item-external", value: p.username, heading: p.name === p.email ? p.email : taggedName(p.name, p.username),
    description: p.title ?? "", label: pickerLabel(p), metadata: { name: p.name, title: p.title ?? "", tag: isWriteInKey(p.username) ? T.WRITEIN_TAG : T.EXTERNAL_TAG }, selected });
  const optionItem = () => h("calcite-combobox-item", { class: "staff-item writein-option", value: WRITEIN_OPTION, heading: T.WRITEIN_OPTION, label: T.WRITEIN_OPTION, filterDisabled: true });
  // the external group (fillAssignees made it; empty and hidden when nobody is outside the organization yet)
  const group = () => combobox.querySelector(":scope > .staff-group-external") ?? combobox.appendChild(externalGroup(combobox, T));
  const toGroup = (el) => { const g = group(); g.append(el); g.hidden = false; };
  function afterFill(kept = new Set()) {
    if (!enabled()) return;
    for (const p of added) toGroup(itemFor(p, kept.has(p.username)));
    combobox.append(optionItem());
  }
  // pick a value as the user would: added to the others (multiple) or in their place (single)
  async function pick(key) {
    await new Promise((r) => requestAnimationFrame(r));
    combobox.value = multiple() ? [...values().filter((v) => v !== WRITEIN_OPTION && v !== key), key] : key;
    combobox.dispatchEvent(new CustomEvent("calciteComboboxChange", { bubbles: true }));
  }
  combobox.addEventListener("calciteComboboxChange", () => {
    if (!values().includes(WRITEIN_OPTION)) return;
    combobox.value = multiple() ? values().filter((v) => v !== WRITEIN_OPTION) : "";
    open();
  });
  function open() {
    email.value = name.value = title.value = "";
    email.status = "idle";
    email.validationMessage = "";
    save.checked = false;
    saveRow.hidden = !saver(); // section 92: only when the roster takes new people
    nameText.textContent = name.label = T.WRITEIN_NAME;
    titleLabel.hidden = true;
    showMsg("");
    onList.hidden = true;
    fields.hidden = false;
    combobox.open = false;
    requestAnimationFrame(() => email.setFocus?.());
  }
  function close() {
    fields.hidden = true;
    combobox.setFocus?.();
  }
  async function add() {
    if (addButton.loading) return;
    const r = writeInRecipient(email.value, name.value, [...(people() ?? []), ...added]);
    if (r.error) {
      email.status = "invalid";
      email.validationMessage = r.error;
      email.validationIcon = true;
      return;
    }
    showMsg("");
    // saved to the roster (section 92): they become someone outside the organization on the list
    if (!r.matched && saving()) {
      if (!String(name.value ?? "").trim()) { showMsg(T.WRITEIN_SAVE_NAME_NEEDED); name.setFocus?.(); return; }
      if (saver().title && !String(title.value ?? "").trim()) { showMsg(T.WRITEIN_SAVE_TITLE_NEEDED); title.setFocus?.(); return; }
      addButton.loading = true;
      addButton.disabled = cancel.disabled = true;
      let person = null;
      try {
        person = await saver().save({ name: name.value, email: r.person.email, title: title.value });
      } catch (err) {
        showMsg(T.WRITEIN_SAVE_FAILED(err?.message ?? String(err))); // the reason only, never the name or address
      }
      addButton.loading = false;
      addButton.disabled = cancel.disabled = false;
      if (!person) return;
      fields.hidden = true;
      added.push(person);
      toGroup(itemFor(person));
      onList.textContent = T.WRITEIN_SAVED(person.name);
      onList.hidden = false;
      pick(person.username);
      return;
    }
    fields.hidden = true;
    if (r.matched) {
      onList.textContent = T.WRITEIN_ON_LIST(r.person.name ?? r.person.fullName ?? "");
      onList.hidden = false;
    } else if (!added.some((p) => p.username === r.person.username)) {
      added.push(r.person);
      toGroup(itemFor(r.person));
    }
    pick(r.person.username);
  }
  fields.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); }
    if (e.key === "Enter" && !e.target?.closest?.("calcite-checkbox")) { e.stopPropagation(); e.preventDefault(); add(); }
  });
  fields.closeWriteIn = close; // the Notes dialog's Esc closes these fields first
  const control = { el, find: (key) => added.find((p) => p.username === key) ?? null, afterFill };
  combobox.writeIn = control;
  return control;
}

export function createContactComposer({ staff = async () => ({ list: [], ok: false }), me = async () => null, onChange = () => {} } = {}) {
  const T = NOTES.CONTACT.TEXT, CFG = NOTES.CONTACT;
  const changed = () => onChange();
  // a field: its label over its control (or controls, side by side with `pair`)
  const field = (text, ...children) => h("div", { class: "form-field" }, h("div", { class: "form-label" }, text), ...children);
  const pair = (...children) => h("div", { class: "form-pair" }, ...children);
  const section = (...children) => h("div", { class: "form-section" }, ...children);

  // ---- closing a follow-up (Mark done): a line above everything, with a way out
  const closingText = h("span", {});
  const closingCancel = h("calcite-button", { appearance: "transparent", scale: "s", class: "contact-closing-cancel", onclick: () => { setClosing(null); changed(); } }, T.CLOSING_CANCEL);
  const closingRow = h("div", { class: "contact-closing", hidden: true }, h("calcite-icon", { icon: "check-circle", scale: "s" }), closingText, closingCancel);
  let closing = null; // { globalId, day }
  function setClosing(c) {
    closing = c;
    closingRow.hidden = !c;
    closingText.textContent = c ? T.CLOSING_FOR(c.day) : "";
  }

  // ---- when
  const today = () => dayValue(Date.now());
  const nowTime = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const datePicker = h("calcite-input-date-picker", { scale: "m", label: T.WHEN_DATE, overlayPositioning: "fixed", class: "contact-date", oncalciteInputDatePickerChange: () => { whenTouched = true; changed(); } });
  const timePicker = h("calcite-input-time-picker", { scale: "m", label: T.WHEN_TIME, step: 60, overlayPositioning: "fixed", class: "contact-time", oncalciteInputTimePickerChange: () => { whenTouched = true; changed(); } });
  let whenTouched = false;

  // ---- chips
  const group = (label, mode, cls) => h("calcite-chip-group", { label, selectionMode: mode, scale: "s", class: `contact-chips ${cls}`, oncalciteChipGroupSelect: () => changed() });
  const methodGroup = group(T.METHOD, "single", "contact-method");
  const customerGroup = group(T.CUSTOMER_TYPE, "single", "contact-customer-type");
  const topicsGroup = group(T.TOPICS, "multiple", "contact-topics");
  const chipsFor = (groupEl, options, selected = []) => groupEl.replaceChildren(...options.map((o) => {
    const chip = h("calcite-chip", { value: o.code, label: o.label, scale: "s", selected: selected.some((s) => String(s) === String(o.code)) }, o.label);
    if (o.icon) chip.icon = o.icon;
    return chip;
  }));
  const picked = (groupEl) => [...groupEl.querySelectorAll("calcite-chip")].filter((c) => c.selected).map((c) => c.value);
  const pick = (groupEl, codes) => groupEl.querySelectorAll("calcite-chip").forEach((c) => { c.selected = (codes ?? []).some((v) => String(v) === String(c.value)); });

  // ---- the customer (behind a switch). A phone or email that fails its pattern is marked once the field is left
  // (or Add is pressed), and the mark clears as soon as it is fixed; Add stays disabled meanwhile.
  const input = (label, cls, autocomplete) => h("calcite-input-text", { scale: "m", label, class: cls, autocomplete, oncalciteInputTextInput: () => { check(); changed(); }, oncalciteInputTextChange: (e) => { shown.add(e.target); check(); } });
  const nameInput = input(T.NAME, "contact-name", "off");
  const phoneInput = input(T.PHONE, "contact-phone", "off");
  const emailInput = input(T.EMAIL, "contact-email", "off");
  phoneInput.placeholder = T.PHONE_EXAMPLE;
  // a valid phone number is written one way once the field is left (section 58): contactLogic.formatPhone. Never while
  // typing (no cursor jumps); an invalid value is left as typed, with its message.
  phoneInput.addEventListener("focusout", () => {
    const typed = String(phoneInput.value ?? "");
    const formatted = formatPhone(typed.trim());
    if (typed.trim() && validPhone(typed.trim()) && formatted !== typed) { phoneInput.value = formatted; check(); changed(); }
  });
  emailInput.placeholder = T.EMAIL_EXAMPLE;
  const shown = new Set(); // the inputs whose problem may show
  const problems = () => ({ phone: validPhone(text(phoneInput)) ? "" : T.PHONE_BAD, email: validEmail(text(emailInput)) ? "" : T.EMAIL_BAD });
  function check() {
    const p = problems();
    for (const [el, message] of [[phoneInput, p.phone], [emailInput, p.email]]) {
      const show = !!message && shown.has(el);
      el.status = show ? "invalid" : "idle";
      el.validationMessage = show ? message : "";
      el.validationIcon = show;
    }
    return p;
  }
  const whoFields = h("div", { class: "form-reveal contact-who-fields", hidden: true }, field(T.NAME, nameInput), pair(field(T.PHONE, phoneInput), field(T.EMAIL, emailInput)));
  const whoSwitch = h("calcite-switch", { scale: "m", label: T.WHO, labelTextEnd: T.WHO, class: "contact-who-toggle", oncalciteSwitchChange: () => { setWho(whoSwitch.checked); if (whoSwitch.checked) nameInput.setFocus?.(); changed(); } });
  const setWho = (open) => { whoSwitch.checked = !!open; whoFields.hidden = !open; };

  // ---- permit, staff
  const permitControl = h("calcite-segmented-control", { scale: "m", label: T.PERMIT, class: "contact-permit", oncalciteSegmentedControlChange: changed });
  const staffInput = h("calcite-input-text", { scale: "m", label: T.STAFF, placeholder: T.STAFF_HINT, class: "contact-staff", oncalciteInputTextInput: () => { staffTouched = true; changed(); } });
  let staffTouched = false, myName = "";

  // ---- follow-up (behind a switch)
  // one or several people (section 83: one follow-up entry each, sharing a group)
  const assignee = h("calcite-combobox", { scale: "m", label: T.ASSIGNEE, selectionMode: "multiple", allowCustomValues: false, placeholder: T.STAFF_PLACEHOLDER, overlayPositioning: "fixed", class: "contact-assignee", oncalciteComboboxChange: changed });
  const dueDate = h("calcite-input-date-picker", { scale: "m", label: T.DUE, overlayPositioning: "fixed", class: "contact-due", oncalciteInputDatePickerChange: changed });
  const staffNote = h("div", { class: "plan-note contact-staff-note", hidden: true }, T.STAFF_FAILED);
  const pickNote = multiPickNote(assignee, T); // two or more people: one email each, one CC (section 87)
  let writeInsOn = false, rosterSave = null;
  const writeIn = createWriteIn(assignee, { enabled: () => writeInsOn, people: () => people, saver: () => rosterSave }); // sections 91, 92
  const followFields = h("div", { class: "form-reveal contact-follow-fields", hidden: true }, pair(field(T.ASSIGNEE, assignee), field(T.DUE, dueDate)), writeIn.el, pickNote, staffNote);
  const followSwitch = h("calcite-switch", { scale: "m", label: T.NEEDS_FOLLOWUP, labelTextEnd: T.NEEDS_FOLLOWUP, class: "contact-follow-toggle", oncalciteSwitchChange: () => setFollow(followSwitch.checked, true) });
  const followRow = section(followSwitch, followFields);
  followRow.classList.add("contact-follow");
  followRow.hidden = true;
  let followups = false, people = [];
  async function loadPeople() {
    const r = await staff().catch(() => ({ list: [], ok: false }));
    people = r.list ?? [];
    writeInsOn = !!r.writeIns;
    rosterSave = r.rosterSave ?? null;
    staffNote.hidden = !!r.ok;
    const keep = selectedAssignees();
    fillAssignees(assignee, people, keep, T);
  }
  // the picked usernames in pick order (selectedItems keeps it; value is the fallback)
  const selectedAssignees = () => (assignee.selectedItems?.length ? assignee.selectedItems.map((i) => i.value) : [assignee.value].flat()).filter(Boolean).map(String);
  const selectedAssignee = () => selectedAssignees()[0] ?? null;
  function setFollow(open, focus = false) {
    followSwitch.checked = !!open;
    followFields.hidden = !open;
    if (open) {
      dueDate.min = today();
      if (!dueDate.value) dueDate.value = defaultDueDay();
      if (!people.length) loadPeople();
      if (focus) assignee.setFocus?.();
    } else {
      assignee.value = "";
      assignee.querySelectorAll("calcite-combobox-item").forEach((i) => { i.selected = false; });
      pickNote.update();
      dueDate.value = "";
    }
    changed();
  }

  const first = section(field(T.WHEN, h("div", { class: "form-pair contact-when" }, datePicker, timePicker)),
    field(T.METHOD, methodGroup), field(T.CUSTOMER_TYPE, customerGroup), whoSwitch, whoFields);
  first.classList.add("form-first");
  const top = h("div", { class: "contact-top" }, closingRow, first,
    section(field(T.TOPICS, topicsGroup), field(T.PERMIT, permitControl)),
    followRow);
  // the last group goes on from the dialog's note box and link, so no rule of its own
  const bottom = h("div", { class: "contact-bottom" }, field(T.STAFF, staffInput));

  let domains = {};
  // the notes layer's domains and whether follow-ups are on (the layer has their fields and a GlobalID)
  function set({ domains: d = {}, followups: f = false } = {}) {
    domains = d;
    followups = !!f;
    const methods = domainCodes(d.method).map((o) => ({ ...o, icon: CFG.METHOD_ICONS?.[String(o.code)] || CFG.DEFAULT_ICON }));
    chipsFor(methodGroup, methods);
    chipsFor(customerGroup, domainCodes(d.customerType));
    chipsFor(topicsGroup, CFG.TOPICS);
    permitControl.replaceChildren(h("calcite-segmented-control-item", { value: "", checked: true }, T.PERMIT_UNASKED),
      ...domainCodes(d.permit).map((o) => h("calcite-segmented-control-item", { value: String(o.code) }, o.label)));
    followRow.hidden = !followups;
  }

  // a fresh contact: now, nothing picked, the staff contact = me
  async function reset() {
    setClosing(null);
    datePicker.max = today();
    datePicker.value = today();
    timePicker.value = nowTime();
    whenTouched = false;
    pick(methodGroup, []); pick(customerGroup, []); pick(topicsGroup, []);
    nameInput.value = phoneInput.value = emailInput.value = "";
    shown.clear();
    check();
    setWho(false);
    permitControl.querySelectorAll("calcite-segmented-control-item").forEach((i, k) => { i.checked = k === 0; });
    staffTouched = false;
    myName = cleanName(await me().catch(() => null)) || "";
    staffInput.value = myName;
    if (followups) setFollow(false);
  }

  const permitValue = () => { const v = permitControl.value ?? permitControl.querySelector("calcite-segmented-control-item[checked]")?.value; return v ? String(v) : null; };
  function eventDate() {
    if (!whenTouched) return Date.now();
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(datePicker.value ?? ""));
    const time = /^(\d{1,2}):(\d{2})/.exec(String(timePicker.value ?? ""));
    if (!day) return Date.now();
    const d = new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), time ? Number(time[1]) : 12, time ? Number(time[2]) : 0);
    return Math.min(d.getTime(), Date.now());
  }
  // the follow-up as entered: null when closed, else { to, toName, due, people } (to or due may be missing); people:
  // everyone picked ({ to, toName }, the plain full name, never the title), to and toName the first (section 83)
  function followupValue() {
    if (!followups || followFields.hidden) return null;
    const picked = selectedAssignees().map((to) => { const person = people.find((u) => u.username === to) ?? writeIn.find(to); return { to, toName: person ? person.fullName || null : null }; });
    return { to: picked[0]?.to ?? null, toName: picked[0]?.toName ?? null, due: dueFromDay(dueDate.value), people: picked };
  }

  const text = (el) => String(el.value ?? "").trim();
  return {
    top, bottom, set, reset,
    get closing() { return closing; },
    followupOf: () => closing?.globalId ?? null,
    // the input for contactLogic.newContactRecord (the dialog adds the note text and link)
    values: () => ({
      eventDate: eventDate(), method: picked(methodGroup)[0] ?? null, customerType: picked(customerGroup)[0] ?? null, topics: picked(topicsGroup),
      permit: permitValue(), name: text(nameInput), phone: text(phoneInput), email: text(emailInput), staff: text(staffInput),
      followup: followupValue(), followupOf: closing?.globalId ?? null,
    }),
    // whether Add contact can be pressed, and why not
    ready() {
      const p = check();
      const values = { contact_method: picked(methodGroup)[0], customer_type: picked(customerGroup)[0], topics: picked(topicsGroup)[0], permit_submitted: permitValue(), staff_contact: text(staffInput) };
      const labels = { contact_method: T.METHOD, customer_type: T.CUSTOMER_TYPE, topics: T.TOPICS, permit_submitted: T.PERMIT, staff_contact: T.STAFF };
      const missing = (CFG.REQUIRE ?? []).filter((f) => f in values && !values[f]);
      if (missing.length) return { ok: false, message: T.REQUIRED(missing.map((f) => labels[f])) };
      if (p.phone || p.email) return { ok: false, message: p.phone || p.email };
      const f = followupValue();
      if (f && (!f.to || !Number.isFinite(f.due))) return { ok: false, message: T.FOLLOWUP_INCOMPLETE };
      return { ok: true, message: "" };
    },
    // anything entered beyond the defaults (closing asks first)
    dirty: () => !!(picked(methodGroup).length || picked(customerGroup).length || picked(topicsGroup).length || text(nameInput) || text(phoneInput) || text(emailInput)
      || permitValue() || (staffTouched && text(staffInput) !== myName) || followupValue() || closing || whenTouched),
    draft: () => ({
      when: whenTouched ? { date: datePicker.value, time: timePicker.value } : null, method: picked(methodGroup), customerType: picked(customerGroup), topics: picked(topicsGroup),
      permit: permitValue(), name: nameInput.value, phone: phoneInput.value, email: emailInput.value, who: whoSwitch.checked,
      staff: staffTouched ? staffInput.value : null, follow: followups && !followFields.hidden ? { to: selectedAssignees(), due: dueDate.value } : null, closing,
    }),
    // whether a stored draft (draft() above) holds anything beyond the defaults
    draftHasContent: contactDraftHasContent, // draftLogic.js
    async restore(d) {
      if (!d) return;
      if (d.when) { datePicker.value = d.when.date; timePicker.value = d.when.time; whenTouched = true; }
      pick(methodGroup, d.method); pick(customerGroup, d.customerType); pick(topicsGroup, d.topics);
      if (d.permit) permitControl.querySelectorAll("calcite-segmented-control-item").forEach((i) => { i.checked = String(i.value) === String(d.permit); });
      nameInput.value = d.name ?? ""; phoneInput.value = d.phone ?? ""; emailInput.value = d.email ?? "";
      for (const el of [phoneInput, emailInput]) if (text(el)) shown.add(el);
      setWho(!!d.who);
      if (d.staff !== null && d.staff !== undefined) { staffInput.value = d.staff; staffTouched = true; }
      if (d.follow && followups) {
        setFollow(true);
        await loadPeople();
        // a draft keeps one username (before section 83) or several
        const keep = new Set([d.follow.to].flat().filter(Boolean).map(String));
        if (keep.size) assignee.querySelectorAll("calcite-combobox-item").forEach((i) => { i.selected = keep.has(String(i.value)); });
        requestAnimationFrame(() => pickNote.update()); // a restored draft with several people: the note too
        if (d.follow.due) dueDate.value = d.follow.due;
      }
      if (d.closing) setClosing(d.closing);
      changed();
    },
    // Mark done: a fresh contact prefilled from the original (method, customer type, topics, customer details), closing
    // its follow-up. original: an entry with contact and globalId; day: its day as shown.
    async prefill(original, day) {
      await reset();
      const c = original?.contact ?? {};
      const offered = (groupEl, code) => [...groupEl.querySelectorAll("calcite-chip")].some((x) => String(x.value) === String(code));
      // a code no longer in the domain isn't offered, so it can't be picked again
      pick(methodGroup, offered(methodGroup, c.method) ? [c.method] : []);
      pick(customerGroup, offered(customerGroup, c.customerType) ? [c.customerType] : []);
      pick(topicsGroup, c.topics ?? []);
      nameInput.value = c.name ?? ""; phoneInput.value = c.phone ?? ""; emailInput.value = c.email ?? "";
      setWho(!!(c.name || c.phone || c.email));
      setClosing({ globalId: original.globalId, day });
      changed();
    },
    // the first field, When: focusing the date's text box does not open its picker, and no chip is focused (a focused
    // chip read as chosen, section 53)
    focus: () => datePicker.setFocus?.(),
    loadPeople,
  };
}

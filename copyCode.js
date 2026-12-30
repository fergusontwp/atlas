import { h } from "./dom.js";
import { EMAIL } from "./config.js";
import { codeOf, tagText } from "./emailCode.js";
import { toast } from "./toast.js";

// Copy email code (section 96): the clipboard gets "[Atlas E-3F9A21C7]" and a toast says what to do with it. Where the
// clipboard is refused, the toast shows the tag to copy by hand. entry: anything with { code, globalId } (codeOf).
export async function copyEntryCode(entry) {
  const code = codeOf(entry);
  if (!code) { toast(EMAIL.TEXT.NO_CODE, "", { kind: "warning" }); return false; }
  const tag = tagText(code);
  try {
    await navigator.clipboard.writeText(tag);
    toast(EMAIL.TEXT.COPIED, tag, { kind: "success", duration: "fast" });
    return true;
  } catch {
    toast(EMAIL.TEXT.COPY_FAILED, tag, { kind: "warning", duration: "slow" });
    return false;
  }
}

// The entry menu on a timeline card (an ellipsis dropdown): Copy email code, then any extra items ([{ label, cls,
// onSelect }], section 96's Move email). null when there is nothing to offer.
export function entryMenu(entry, { codes = false, extra = [] } = {}) {
  const items = [];
  if (codes && codeOf(entry)) items.push(h("calcite-dropdown-item", { class: "entry-copy-code", iconStart: "copy-to-clipboard", oncalciteDropdownItemSelect: () => copyEntryCode(entry) }, EMAIL.TEXT.COPY_CODE));
  for (const x of extra) items.push(h("calcite-dropdown-item", { class: x.cls ?? "", iconStart: x.icon ?? undefined, oncalciteDropdownItemSelect: x.onSelect }, x.label));
  if (!items.length) return null;
  return h("calcite-dropdown", { scale: "s", placement: "bottom-end", overlayPositioning: "fixed", class: "entry-menu", widthScale: "m" },
    h("calcite-button", { slot: "trigger", scale: "s", appearance: "transparent", kind: "neutral", iconStart: "ellipsis", label: EMAIL.TEXT.ENTRY_MENU, title: EMAIL.TEXT.ENTRY_MENU, class: "entry-menu-button" }),
    h("calcite-dropdown-group", { selectionMode: "none" }, ...items));
}

// The same as a small action for a list row (For you, the Call log): a click copies and doesn't open the row.
export function copyAction(entry) {
  const T = EMAIL.TEXT;
  const a = h("calcite-action", { icon: "copy-to-clipboard", text: T.COPY_CODE, label: T.COPY_CODE, scale: "s", class: "entry-copy-code-action",
    onclick: (ev) => { ev.stopPropagation(); copyEntryCode(entry); } });
  a.title = T.COPY_CODE;
  a.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") ev.stopPropagation(); });
  return a;
}

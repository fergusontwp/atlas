import { h } from "./dom.js";
import { EMAIL } from "./config.js";

// "Based on an email (optional)" (section 96): a checkbox per email entry (sender name, date) in a close dialog (Mark
// done, Complete, Cancel). choices: emailInboxLogic.emailChoices. Returns { el (null with no choices), values() -> the
// ticked GlobalIDs }.
export function createEmailRefs(choices, { day = (ms) => new Date(ms).toLocaleDateString() } = {}) {
  if (!choices?.length) return { el: null, values: () => [] };
  const T = EMAIL.TEXT;
  const boxes = choices.map((c) => {
    const box = h("calcite-checkbox", { scale: "s", class: "email-ref", labelText: T.BASED_ON_CHOICE(c.from, Number.isFinite(c.time) ? day(c.time) : "") });
    box.dataset.gid = c.globalId;
    return box;
  });
  const el = h("fieldset", { class: "email-refs" }, h("legend", { class: "email-refs-legend" }, T.BASED_ON_ASK), ...boxes);
  return { el, values: () => boxes.filter((b) => b.checked).map((b) => b.dataset.gid) };
}

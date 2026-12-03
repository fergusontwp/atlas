import { h } from "./dom.js";
import { NOTES } from "./config.js";

// For you (section 81): the top of the Activity block, no tabs and no filters. What is mine to do
// (requestsLogic.forYou): my open follow-ups from every source, overdue first then by due day, as the follow-up rows
// (same click path), and, for the intake role, the requests nobody has reviewed (the request rows, red once stale).
// Always shown in full (section 82; it folded in section 81): its heading "For you · 3 · 1 overdue", then the rows.
// Empty: "Nothing for you".
//
// opts: { followupRow (state) -> a row element, requestRow (row, { rerender }) -> a row element (requestRows.js), or
// null }. Returns { el, show(model, { status, message }), state }: model is requestsLogic.forYou's ({ items, count,
// overdue }).
export function createForYou({ followupRow, requestRow = null }) {
  const T = NOTES.ACTIVITY_BLOCK.TEXT;
  let model = { items: [], count: 0, overdue: 0 }, status = "idle", message = "";

  const title = h("span", { class: "foryou-title" });
  const head = h("h3", { class: "foryou-head" }, title);
  const note = h("div", { class: "plan-note foryou-note", hidden: true });
  const list = h("div", { class: "foryou-list", ariaLive: "polite" });
  const el = h("section", { class: "foryou", ariaLabel: T.FOR_YOU_HEAD(0, 0) }, head, note, list);

  function render() {
    title.textContent = T.FOR_YOU_HEAD(model.count, model.overdue);
    el.classList.toggle("overdue", model.overdue > 0);
    const empty = !model.items.length;
    note.classList.toggle("ws-note-bad", status === "error");
    note.hidden = !(status === "error" || (empty && status !== "idle"));
    note.textContent = status === "error" ? T.FOR_YOU_FAILED(message) : status === "loading" && empty ? T.FOR_YOU_LOADING : T.FOR_YOU_EMPTY;
    list.replaceChildren(...model.items.map((i) => (i.kind === "request" ? (requestRow ? requestRow(i.row, { rerender: render }) : null) : followupRow(i.state))).filter(Boolean));
  }

  render();
  return {
    el,
    show(next, { status: st = "ready", message: msg = "" } = {}) { model = next ?? model; status = st; message = msg; render(); },
    get state() { return { status, count: model.count, overdue: model.overdue, items: model.items.map((i) => (i.kind === "request" ? { kind: "request", id: i.row.id, overdue: i.overdue } : { kind: "followup", id: i.state.entry?.globalId ?? null, overdue: i.overdue })) }; },
  };
}

import { h } from "./dom.js";
import { EMAIL, NOTES } from "./config.js";

// For you (section 81): the top of the Activity block, no tabs and no filters. What is mine to do
// (requestsLogic.forYou): my open follow-ups from every source, overdue first then by due day, as the follow-up rows
// (same click path), and, for the intake role, the requests nobody has reviewed (the request rows, red once stale).
// Always shown in full (section 82; it folded in section 81): its heading "For you · 3 · 1 overdue", then the rows.
// Empty: "Nothing for you".
//
// opts: { followupRow (state) -> a row element, requestRow (row, { rerender }) -> a row element (requestRows.js), or
// null }. Returns { el, show(model, { status, message }), state }: model is requestsLogic.forYou's ({ items, count,
// overdue }).
// Emails to file (section 96): under the rows, "Emails to file (n)" and one row per inbox email of mine (emailRow),
// with "waiting since {date}" once it is older than EMAIL.REMIND_DAYS. Section 98: for an email filer, a second group,
// "All emails to file (n)", with every unfiled row. show()'s emails: emailInbox.mine()'s { mine, all }.
export function createForYou({ followupRow, requestRow = null, emailRow = null }) {
  const T = NOTES.ACTIVITY_BLOCK.TEXT;
  let model = { items: [], count: 0, overdue: 0 }, status = "idle", message = "", emails = [], allEmails = [];

  const title = h("span", { class: "foryou-title" });
  const head = h("h3", { class: "foryou-head" }, title);
  const note = h("div", { class: "plan-note foryou-note", hidden: true });
  const list = h("div", { class: "foryou-list", ariaLive: "polite" });
  const emailHead = h("h4", { class: "foryou-emails-head", hidden: true });
  const emailList = h("div", { class: "foryou-list foryou-emails" });
  const allHead = h("h4", { class: "foryou-emails-head foryou-all-emails-head", hidden: true });
  const allList = h("div", { class: "foryou-list foryou-all-emails" });
  const el = h("section", { class: "foryou", ariaLabel: T.FOR_YOU_HEAD(0, 0) }, head, note, list, emailHead, emailList, allHead, allList);

  function render() {
    title.textContent = T.FOR_YOU_HEAD(model.count + emails.length, model.overdue);
    el.classList.toggle("overdue", model.overdue > 0);
    const empty = !model.items.length && !emails.length;
    note.classList.toggle("ws-note-bad", status === "error");
    note.hidden = !(status === "error" || (empty && status !== "idle"));
    note.textContent = status === "error" ? T.FOR_YOU_FAILED(message) : status === "loading" && empty ? T.FOR_YOU_LOADING : T.FOR_YOU_EMPTY;
    list.replaceChildren(...model.items.map((i) => (i.kind === "request" ? (requestRow ? requestRow(i.row, { rerender: render }) : null) : followupRow(i.state))).filter(Boolean));
    emailHead.hidden = !emails.length || !emailRow;
    emailHead.textContent = EMAIL.TEXT.TO_FILE(emails.length);
    emailList.replaceChildren(...(emailRow ? emails.map((e) => emailRow(e)) : []));
    allHead.hidden = !allEmails.length || !emailRow;
    allHead.textContent = EMAIL.TEXT.ALL_TO_FILE(allEmails.length);
    allList.replaceChildren(...(emailRow ? allEmails.map((e) => emailRow(e)) : []));
  }

  render();
  return {
    el,
    show(next, { status: st = "ready", message: msg = "", emails: em = emails, allEmails: all = allEmails } = {}) { model = next ?? model; status = st; message = msg; emails = em ?? []; allEmails = all ?? []; render(); },
    get state() { return { status, emails: emails.length, allEmails: allEmails.length, count: model.count, overdue: model.overdue, items: model.items.map((i) => (i.kind === "request" ? { kind: "request", id: i.row.id, overdue: i.overdue } : { kind: "followup", id: i.state.entry?.globalId ?? null, overdue: i.overdue })) }; },
  };
}

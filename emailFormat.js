import { EMAIL } from "./config.js";
import { ownWords, previewText } from "./emailChain.js";
import { fileSizeText } from "./attachmentLogic.js";

// Showing values in the email UI (section 100). Pure, tested (emailFormat.test.mjs). Every value shown in the File dialog,
// the email view and the Add email list goes through these, so a missing value shows as nothing, never "null" or
// "undefined", and a separator never sits next to an empty part.

// A name or any other text: trimmed; null, undefined and the words "null" and "undefined" left by a stringified missing
// value: "".
export function fmtName(v) {
  if (v === null || v === undefined) return "";
  const s = String(v).trim();
  return s === "null" || s === "undefined" ? "" : s;
}

// A date (epoch ms, or a Date): formatted with `format` (an Intl.DateTimeFormat or a function), else ""; a text date
// (a header that didn't parse) as it is.
export function fmtDate(v, format = new Intl.DateTimeFormat(undefined, EMAIL.TIME_FORMAT)) {
  if (typeof v === "string") return fmtName(v);
  const ms = v instanceof Date ? v.getTime() : v;
  if (!Number.isFinite(ms)) return "";
  return typeof format === "function" ? fmtName(format(ms)) : format.format(new Date(ms));
}

// The parts that aren't empty, joined with sep (" · " by default): no separator next to an empty part.
export const joinParts = (parts, sep = " · ") => (parts ?? []).map(fmtName).filter(Boolean).join(sep);

// One message row of the File dialog: { name, date, title, preview }. title: the sender and date; preview: the first two
// sentences of its own words (no banner, signature or sign-off).
export function messageRowModel(m, { format } = {}) {
  const name = fmtName(m?.from);
  const date = fmtName(m?.dateText) || fmtDate(m?.date, format);
  return { name, date, title: joinParts([name, date]), preview: fmtName(previewText(ownWords(fmtName(m?.body)))) };
}

// One attachment card: { name, size } (no name: EMAIL.TEXT.UNNAMED_FILE; no size: "").
export function attachmentRowModel(a, cfg = EMAIL) {
  return { name: fmtName(a?.name) || cfg.TEXT.UNNAMED_FILE, size: Number.isFinite(a?.size) ? fmtName(fileSizeText(a.size)) : "" };
}

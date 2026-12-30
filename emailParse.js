import { EMAIL } from "./config.js";
import { compactShortLines, displayName, tidyBody } from "./emailChain.js";

// Reading a stored email (section 97). The only module that calls the vendored parser (vendor/postal-mime, 4.2.1, MIT-0;
// see vendor/postal-mime/VERSION.md). Tested with the sample chain and an email with photos (emailParse.test.mjs).
//
// parseEmail(text) -> { subject, from: { name }, date, text, html, attachments: [{ name, type, size, bytes, inline,
// cid }], decorations }. text: the email's .eml text, as the flow stores it in "<code>_email.txt". Display names only:
// no address is ever in the result. text: the plain-text part, else htmlToText of the HTML part. html is kept as the
// sender's markup: it is never put into the page (htmlToText only reads it). attachments: the real attachments, in the
// order of the email; decoration (an inline part whose cid the HTML uses, or an image under EMAIL.SKIP_IMAGE_BYTES:
// signature logos, icons) is left out and only counted. A file name loses path separators, control and direction
// characters. Throws an Error with code "EPARSE" when the email can't be read.

const BLOCKS = new Set(["ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "CENTER", "DD", "DIV", "DL", "DT", "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "FORM",
  "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "TABLE", "TBODY", "THEAD", "TFOOT", "TR", "UL"]);
const SKIP = new Set(["HEAD", "SCRIPT", "STYLE", "TITLE", "TEMPLATE", "NOSCRIPT", "SVG", "OBJECT", "IFRAME"]);

// Plain text from a parsed HTML tree (pure: any node with nodeType, nodeName, nodeValue and childNodes). Section 99, for
// Outlook, which writes every line as its own paragraph with no margin, and a real gap as an empty paragraph:
//   - <p>, <div> and the other blocks end with ONE line break (never two);
//   - a <p> or <div> holding only whitespace or &nbsp; is one blank line;
//   - <br>: one line break; <li>: a line starting "• "; a table cell is followed by a small gap;
//   - <head>, <style>, <script> and comments go with their content; images are never loaded or named;
//   - text nodes' whitespace runs become one space (inside <pre> it is kept);
// then emailChain.tidyBody: at most one blank line in a row, trailing spaces trimmed.
// The time taken follows the email's length (section 106): the text is collected in parts, with its last two characters
// kept beside them, and whether an element has content is worked out once (seen), however deep it is nested.
function hasContent(node, seen) {
  if (node?.nodeType === 3) return /[^\s\u00a0]/.test(node.nodeValue ?? "");
  if (node?.nodeType !== 1 || SKIP.has(String(node.nodeName ?? "").toUpperCase())) return false;
  if (String(node.nodeName).toUpperCase() === "IMG") return true; // an image counts as content
  if (!seen.has(node)) seen.set(node, Array.from(node.childNodes ?? []).some((n) => hasContent(n, seen)));
  return seen.get(node);
}
export function treeText(root) {
  const parts = [], seen = new Map();
  let tail = ""; // the last two characters so far ("": nothing yet)
  const add = (t) => { if (t) { parts.push(t); tail = (tail + t.slice(-2)).slice(-2); } };
  const lineStart = () => !tail || tail.endsWith("\n");
  const nl = () => { if (!lineStart()) add("\n"); };
  const walk = (node, pre) => {
    for (const n of node?.childNodes ?? []) {
      if (n.nodeType === 3) {
        const t = pre ? n.nodeValue : String(n.nodeValue ?? "").replace(/[\s]+/g, " ");
        if (!pre && t === " " && lineStart()) continue; // whitespace between blocks makes no line
        add(t);
        continue;
      }
      if (n.nodeType !== 1) continue; // comments and the rest
      const tag = String(n.nodeName ?? "").toUpperCase();
      if (SKIP.has(tag) || tag === "IMG") continue;
      if (tag === "BR") { add("\n"); continue; }
      const block = BLOCKS.has(tag);
      // an empty paragraph: one blank line (Outlook's real gap)
      if ((tag === "P" || tag === "DIV") && !hasContent(n, seen) && !Array.from(n.childNodes ?? []).some((c) => String(c.nodeName).toUpperCase() === "BR")) {
        nl();
        if (tail && tail !== "\n\n") add("\n");
        continue;
      }
      if (block) nl();
      if (tag === "LI") add("• ");
      walk(n, pre || tag === "PRE");
      if (tag === "TD" || tag === "TH") add("  ");
      if (block) nl();
    }
  };
  walk(root, false);
  return tidyBody(parts.join("").split("\n").map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim()).join("\n"));
}

// Plain text from an email's HTML, read with DOMParser (a document that is never shown: scripts don't run and images
// don't load). parse: for tests and for environments without DOMParser.
export function htmlToText(html, { parse = (s) => new DOMParser().parseFromString(s, "text/html") } = {}) {
  const src = String(html ?? "");
  if (!src.trim()) return "";
  const doc = parse(src);
  return treeText(doc?.body ?? doc);
}

// A file name made safe to show and to save under: the last path part, no control or direction characters, at most 120
// characters; empty: "attachment".
export function safeFileName(name, fallback = EMAIL.TEXT.UNNAMED_FILE) {
  const last = String(name ?? "").split(/[\\/]/).pop();
  const clean = last.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/^\.+/, "").trim();
  return (clean || fallback).slice(0, 120);
}

// Every email address out of a text (section 97: never in the result, the UI or the console): "<addr>", "&lt;addr&gt;"
// and "[mailto:…]" go; a bare address becomes EMAIL.TEXT.ADDRESS_HIDDEN.
// Section 106: each pattern passes over the text once. The last one takes a whole run of address characters at a time,
// an address or not (NAME, then maybe DOMAIN), and the space before a removed part is trimmed, not searched for.
const NAME = "[A-Za-z0-9._%+'-]+", DOMAIN = "@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}";
const IN_BRACKETS = new RegExp(`(?:<|&lt;)\\s*(?:mailto:)?${NAME}${DOMAIN}\\s*(?:>|&gt;)`, "gi");
const MAILTO = /[[(]mailto:[^\])]{0,2000}[\])]/gi;
const ANY_NAME = new RegExp(`(?:mailto:)?${NAME}(${DOMAIN})?`, "gi");
function without(text, re) {
  let out = "", last = 0;
  for (const m of text.matchAll(re)) { out += text.slice(last, m.index).trimEnd(); last = m.index + m[0].length; }
  return out + text.slice(last);
}
export function redactAddresses(text, cfg = EMAIL) {
  return without(without(String(text ?? ""), IN_BRACKETS), MAILTO).replace(ANY_NAME, (m, domain) => (domain ? cfg.TEXT.ADDRESS_HIDDEN : m));
}

const bare = (cid) => String(cid ?? "").trim().replace(/^<|>$/g, "").toLowerCase();

// Whether an attachment is decoration, not an attachment: inline and its cid used by the HTML, or an image under
// EMAIL.SKIP_IMAGE_BYTES.
export function isDecoration(a, html, cfg = EMAIL) {
  const cid = bare(a?.cid);
  if (a?.inline && cid && String(html ?? "").toLowerCase().includes(`cid:${cid}`)) return true;
  return /^image\//i.test(String(a?.type ?? "")) && Number.isFinite(a?.size) && a.size < cfg.SKIP_IMAGE_BYTES;
}

// The page's own copy of the parser, loaded when an email is parsed here and not in the worker: never at startup.
const loadParser = async () => (await import("./vendor/postal-mime/postal-mime.js")).default;

// toText false (the worker, which has no DOMParser): an HTML-only email's text is left empty with needsText true, and the
// page fills it (finishParse).
export async function parseEmail(text, { parse = undefined, Parser = null, toText = true } = {}, cfg = EMAIL) {
  Parser ??= await loadParser();
  let r;
  try {
    r = await Parser.parse(String(text ?? ""), { attachmentEncoding: "arraybuffer" });
  } catch {
    throw Object.assign(new Error(cfg.TEXT.PARSE_FAILED), { code: "EPARSE" });
  }
  // an email always has headers: none means this isn't one (a broken or wrong file)
  if (!r?.headers?.length) throw Object.assign(new Error(cfg.TEXT.PARSE_FAILED), { code: "EPARSE" });
  const html = typeof r.html === "string" ? r.html : "";
  // section 99: the HTML part, when there is one, is the display text's source (Outlook's plain-text part puts a blank
  // line after every line); a plain-text-only email has its short lines compacted (compactShortLines)
  const hasHtml = !!html.trim();
  const hasPlain = !hasHtml && typeof r.text === "string" && !!r.text.trim();
  const plain = hasHtml ? (toText ? htmlToText(html, parse ? { parse } : undefined) : "") : hasPlain ? compactShortLines(r.text.replace(/\r\n?/g, "\n")) : "";
  const all = (r.attachments ?? []).map((a) => {
    // the attachment's own name is the sender's: it can't hold an address worth keeping either
    const bytes = a.content instanceof ArrayBuffer ? new Uint8Array(a.content) : a.content instanceof Uint8Array ? a.content : new Uint8Array(0);
    return { name: safeFileName(a.filename), type: String(a.mimeType ?? "application/octet-stream").split(";")[0].trim().toLowerCase(), size: bytes.byteLength, bytes,
      inline: a.disposition === "inline" || !!a.related, cid: a.contentId ? bare(a.contentId) : null };
  });
  const attachments = all.filter((a) => !isDecoration(a, html, cfg)).map((a) => ({ ...a, name: safeFileName(redactAddresses(a.name, cfg)) }));
  const t = r.date ? Date.parse(r.date) : NaN;
  return {
    subject: redactAddresses(String(r.subject ?? "").trim(), cfg),
    from: { name: displayName(r.from?.name ?? "") },
    date: Number.isFinite(t) ? t : null,
    text: redactAddresses(String(plain ?? "").replace(/\r\n?/g, "\n"), cfg),
    html: redactAddresses(html, cfg),
    attachments,
    decorations: all.length - attachments.length,
    needsText: hasHtml && !toText,
  };
}

// The page's half of a parse made in the worker: an HTML-only email's text from its (already redacted) HTML.
export function finishParse(p, opts = {}, cfg = EMAIL) {
  if (!p?.needsText) return p;
  return { ...p, text: redactAddresses(htmlToText(p.html, opts), cfg).replace(/\r\n?/g, "\n"), needsText: false };
}

// Parsing in a module worker (section 98: an 8 MB email doesn't hold up the page), emailParseWorker.js; where workers
// aren't available, or the worker fails to start, on the page. Rejects with EPARSE as parseEmail does.
let worker = null, nextId = 1;
const waiting = new Map();
function startWorker() {
  if (worker !== null) return worker;
  try {
    worker = new Worker(new URL("./emailParseWorker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      const w = waiting.get(data?.id);
      if (!w) return;
      waiting.delete(data.id);
      if (data.ok) w.ok(data.result); else w.fail(Object.assign(new Error(data.message || EMAIL.TEXT.PARSE_FAILED), { code: data.code || "EPARSE" }));
    };
    worker.onerror = () => { for (const w of waiting.values()) w.fallback(); waiting.clear(); worker = false; };
  } catch { worker = false; }
  return worker;
}
export function parseInWorker(text) {
  const w = typeof Worker === "function" ? startWorker() : false;
  if (!w) return parseEmail(text);
  return new Promise((ok, fail) => {
    const id = nextId++;
    waiting.set(id, { ok: (r) => ok(finishParse(r)), fail, fallback: () => parseEmail(text).then(ok, fail) });
    w.postMessage({ id, text: String(text ?? "") });
  });
}

// One parse per stored email for the session (section 97; in the worker since section 98): key -> the promise, so an entry opened twice, or shown in the
// viewer and saved from, is read once. A failed parse is forgotten, so a retry reads again.
const cache = new Map(), done = new Map();
export function parseCached(key, load, parse = (t) => parseInWorker(t)) {
  if (key === null || key === undefined) return Promise.resolve().then(load).then((t) => parse(t));
  if (!cache.has(key)) {
    const p = Promise.resolve().then(load).then((t) => parse(t));
    cache.set(key, p);
    p.then((r) => { done.set(key, r); noteScan(r); }, () => cache.delete(key));
  }
  return cache.get(key);
}
export const clearParseCache = () => { cache.clear(); done.clear(); };
// A parse already finished this session, or null (section 99: the compact card shows the scan note without waiting)
export const peekParsed = (key) => done.get(key) ?? null;

// ---- the attachment scan (section 99). Defender Safe Attachments with Dynamic Delivery delivers an email at once and
// attaches its files after the scan, so the flow can store it before they are there. A parsed email that mentions it
// (EMAIL.SCAN_PLACEHOLDERS, phrases matched in its text, case ignored) or has an attachment with Defender's placeholder
// name (EMAIL.SCAN_PLACEHOLDER_NAMES) gets a note. Both lists empty: the check is off (0).
export function scanPlaceholderCount(parsed, cfg = EMAIL) {
  const phrases = (cfg.SCAN_PLACEHOLDERS ?? []).map((p) => String(p).toLowerCase()).filter(Boolean);
  const names = (cfg.SCAN_PLACEHOLDER_NAMES ?? []).map((p) => String(p).toLowerCase()).filter(Boolean);
  if (!phrases.length && !names.length) return 0;
  const text = String(parsed?.text ?? "").toLowerCase();
  const inText = phrases.filter((p) => text.includes(p)).length;
  const inFiles = (parsed?.attachments ?? []).filter((a) => names.some((n) => String(a?.name ?? "").toLowerCase().includes(n))).length;
  return inText + inFiles;
}
// one console line per email read, with the count only
function noteScan(parsed) {
  const n = scanPlaceholderCount(parsed);
  if (n) console.info(EMAIL.TEXT.SCAN_CONSOLE(n));
}

// The stored original email (section 97): an attachment named "<anything>_email.txt" (EMAIL.ORIGINAL_SUFFIX), the v1
// ".eml", or a message/rfc822 part. isStoredEmail: the v2 form, which Atlas parses.
export const isStoredEmail = (f, cfg = EMAIL) => String(f?.name ?? "").toLowerCase().endsWith(cfg.ORIGINAL_SUFFIX.toLowerCase());
// The name "Download original" saves under: the stored name with ".eml" for "_email.txt".
export const originalDownloadName = (name, cfg = EMAIL) => {
  const n = String(name ?? "");
  return n.toLowerCase().endsWith(cfg.ORIGINAL_SUFFIX.toLowerCase()) ? `${n.slice(0, -cfg.ORIGINAL_SUFFIX.length) || "email"}.eml` : n || "email.eml";
};

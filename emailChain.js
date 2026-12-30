import { EMAIL } from "./config.js";

// An email chain split into its messages (section 96). Pure, tested (emailChain.test.mjs, with a real Outlook chain,
// names replaced). It works on the flow's plain text (Power Automate's Html to text), never on the raw
// .eml, which is quoted-printable ("Street=" + a line break + "."): anything that ever reads the .eml decodes it first.
//
// splitChain(text, top) -> [{ from, date, dateText, subject, body }], newest first. top: { from, date, subject } for the
// newest message, whose header isn't in the body (the inbox row's from_name, received and subject, or an email
// entry's fields). A cut is:
//   - a header block: a From: line followed within CHAIN.LOOKAHEAD lines by Sent: or Date:, then Subject: (To: and Cc:
//     allowed in between, and after Subject);
//   - "-----Original Message-----" or "---------- Forwarded message ---------", with the header block after it if any;
//   - "On <date>, <name> wrote:" (Gmail, Apple Mail), on one line or two.
// A line of CHAIN.SEPARATOR_MIN or more underscores or dashes just before a cut belongs to the cut (Outlook writes
// "________________________________" there). A From: value is the display name only: "<address>", "[mailto:…]" and
// bare addresses are dropped before anything reaches the UI or note_text. Bodies lose their leading ">" quote marks and
// the blank lines at their ends. Dates: "Wednesday, December 16, 2026 12:35 PM" and the like parse to local time; one
// that doesn't keeps its text, and its date is top.date. Nothing splits: one message with the whole text. Text is never
// dropped (only header lines, separators and quote marks).

// Section 106: the text comes from outside, so every step takes time in proportion to its length. A pattern that can start
// at every character and run to the end of the text takes the square of it (200,000 characters: over 12 seconds), so
// names, dates and header lines are at most CHAIN.LINE_MAX characters, and line ends are trimmed without a pattern.
const cap = (v) => String(v ?? "").slice(0, EMAIL.CHAIN.LINE_MAX);
function trimLineEnd(l) {
  let n = l.length;
  while (n > 0 && (l[n - 1] === " " || l[n - 1] === "\t" || l[n - 1] === "\u00a0")) n--;
  return l.slice(0, n);
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const labelRe = (labels) => new RegExp(`^\\s*(?:\\*\\*)?(?:${labels.map(escape).join("|")})(?:\\*\\*)?\\s*:\\s*(.*)$`, "i");

// A sender's display name: the name with any "<address>", "[mailto:…]" or bare address dropped ("Person 2 <…>" ->
// "Person 2"); an address alone -> "" (never shown).
export function displayName(value) {
  let v = cap(value);
  v = v.replace(/<[^>]*>/g, " ").replace(/\[mailto:[^\]]*\]/gi, " ").replace(/\(mailto:[^)]*\)/gi, " ");
  v = v.replace(/\S+@\S+/g, " ").split(EMAIL.TEXT.ADDRESS_HIDDEN).join(" ");
  v = v.replace(/\s+/g, " ").trim().replace(/^["']+|["']+$/g, "").trim();
  return v;
}

// A header's date text to epoch ms (local time), or null. "Wednesday, December 16, 2026 12:35 PM", "Wed, Dec 16, 2026 at
// 12:35 PM", "December 16, 2026 at 12:35:10 PM", "16 December 2026 12:35"; no time: midnight.
export function parseHeaderDate(text, cfg = EMAIL.CHAIN) {
  const t = cap(text).replace(/\s+/g, " ").trim();
  if (!t) return null;
  const month = (name) => {
    const n = name.toLowerCase();
    const i = cfg.MONTHS.findIndex((m) => m === n || (n.length >= 3 && m.startsWith(n.replace(/\.$/, ""))));
    return i;
  };
  let y, mo, d;
  let m = /([A-Za-z]{3,}\.?)\s+(\d{1,2}),?\s+(\d{4})/.exec(t);
  if (m && month(m[1]) >= 0) { mo = month(m[1]); d = +m[2]; y = +m[3]; }
  else if ((m = /(\d{1,2})\s+([A-Za-z]{3,}\.?),?\s+(\d{4})/.exec(t)) && month(m[2]) >= 0) { d = +m[1]; mo = month(m[2]); y = +m[3]; }
  else return null;
  const rest = t.slice(m.index + m[0].length);
  let hh = 0, mm = 0, ss = 0;
  const tm = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp]\.?[Mm]\.?)?/.exec(rest);
  if (tm) {
    hh = +tm[1]; mm = +tm[2]; ss = tm[3] ? +tm[3] : 0;
    const ap = tm[4]?.replace(/\./g, "").toLowerCase();
    if (ap === "pm" && hh < 12) hh += 12;
    if (ap === "am" && hh === 12) hh = 0;
  }
  if (d < 1 || d > 31 || hh > 23 || mm > 59) return null;
  const date = new Date(y, mo, d, hh, mm, ss);
  return date.getMonth() === mo ? date.getTime() : null;
}

// The header block that starts at line i (a From: line), or null: { end (the last line of the block), from, sent,
// subject }.
function headerBlock(lines, i, cfg) {
  const H = cfg.HEADERS;
  const re = { from: labelRe(H.FROM), sent: labelRe(H.SENT), to: labelRe(H.TO), cc: labelRe(H.CC), subject: labelRe(H.SUBJECT) };
  const f = re.from.exec(lines[i] ?? "");
  if (!f) return null;
  let sent = null, subject = null, end = i, prev = "from";
  for (let k = i + 1; k <= Math.min(lines.length - 1, i + cfg.LOOKAHEAD); k++) {
    const line = lines[k];
    let m;
    if ((m = re.sent.exec(line)) && sent === null && subject === null) { sent = m[1]; prev = "sent"; end = k; continue; }
    if ((m = re.subject.exec(line)) && sent !== null && subject === null) { subject = m[1]; prev = "subject"; end = k; continue; }
    if (re.to.exec(line) || re.cc.exec(line)) { prev = "to"; end = k; continue; }
    // a long To: or Cc: list wrapped onto the next line
    if (prev === "to" && line.trim() && !/:/.test(line.split(/\s/)[0] ?? "")) { end = k; continue; }
    break;
  }
  if (sent === null || subject === null) return null;
  // To: and Cc: lines right after Subject belong to the block too (Gmail's forward order)
  for (let k = end + 1; k < lines.length && (re.to.exec(lines[k]) || re.cc.exec(lines[k])); k++) end = k;
  return { end, from: f[1], sent, subject };
}

// "Wed, Dec 16, 2026 at 12:35 PM Pat Resident <pat@x>" -> the date up to its time (else its year), and the name after.
function splitWrote(inner) {
  const v = String(inner ?? "");
  const times = [...v.matchAll(/\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AaPp]\.?[Mm]\.?)?/g)];
  const years = [...v.matchAll(/\b\d{4}\b/g)];
  const last = times.at(-1) ?? years.at(-1);
  if (!last) return { sent: "", from: v };
  const cut = last.index + last[0].length;
  return { sent: v.slice(0, cut).trim(), from: v.slice(cut).replace(/^[\s,]+/, "") };
}

function isSeparator(line, cfg) {
  const t = String(line ?? "").trim();
  return t.length >= cfg.SEPARATOR_MIN && /^(_+|-+)$/.test(t);
}

// The cuts in the text: [{ start, end, from, sent, subject }] (line indexes, inclusive), in order.
function findCuts(lines, cfg) {
  const cuts = [];
  const plain = lines.map((l) => l.replace(/^(\s*>)+\s?/, "")); // without the quote marks
  const fits = (t) => t.length <= cfg.LINE_MAX;
  for (let i = 0; i < lines.length; i++) {
    const line = plain[i];
    let cut = null;
    if (cfg.ORIGINAL.test(line.trim()) || cfg.FORWARDED.test(line.trim())) {
      let k = i + 1;
      while (k < lines.length && !lines[k].trim()) k++;
      const block = headerBlock(lines, k, cfg);
      cut = block ? { start: i, end: block.end, from: block.from, sent: block.sent, subject: block.subject } : { start: i, end: i, from: "", sent: "", subject: "" };
    } else if (cfg.ATLAS_LINE && fits(line.trim()) && cfg.ATLAS_LINE.test(line.trim())) {
      const m = cfg.ATLAS_LINE.exec(line.trim());
      cut = { start: i, end: i, from: m[2], sent: m[1], subject: "", atlas: true };
    } else if (/^\s*(?:\*\*)?From/i.test(line)) {
      const block = headerBlock(plain, i, cfg);
      if (block) cut = { start: i, end: block.end, from: block.from, sent: block.sent, subject: block.subject };
    } else if (/^\s*On\s/i.test(line)) {
      let m = fits(line.trim()) ? cfg.WROTE.exec(line.trim()) : null, end = i;
      if (!m && i + 1 < lines.length) {
        const joined = `${line.trim()} ${plain[i + 1].trim()}`;
        if (fits(joined) && (m = cfg.WROTE.exec(joined))) end = i + 1;
      }
      if (m) { const w = splitWrote(m[1]); cut = { start: i, end, from: w.from, sent: w.sent, subject: "" }; }
    }
    if (!cut) continue;
    // a separator line (blank lines allowed between) just before belongs to the cut
    let s = cut.start - 1;
    while (s >= 0 && !lines[s].trim()) s--;
    if (s >= 0 && isSeparator(plain[s], cfg)) cut.start = s;
    cuts.push(cut);
    i = cut.end;
  }
  return cuts;
}

function cleanBody(lines) {
  const out = lines.map((l) => l.replace(/^(\s*>)+ ?/, "").trimEnd());
  while (out.length && !out[0].trim()) out.shift();
  while (out.length && !out.at(-1).trim()) out.pop();
  return out.join("\n");
}

export function splitChain(text, top = {}, cfg = EMAIL.CHAIN) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  const topDate = Number.isFinite(top?.date) ? top.date : null;
  const first = { from: displayName(top?.from) || cfg.NO_NAME, date: topDate, dateText: "", subject: String(top?.subject ?? "").trim() };
  const cuts = findCuts(lines, cfg);
  if (!cuts.length) return [{ ...first, body: cleanBody(lines) }];
  // text that starts with a cut (an entry Atlas filed: a header line before every message) has no top message
  const topBody = cleanBody(lines.slice(0, cuts[0].start));
  const out = topBody || !cuts[0].atlas ? [{ ...first, body: topBody }] : [];
  cuts.forEach((c, n) => {
    const next = cuts[n + 1]?.start ?? lines.length;
    const date = parseHeaderDate(c.sent, cfg);
    out.push({
      from: displayName(c.from) || cfg.NO_NAME,
      date: date ?? topDate,
      dateText: date === null ? String(c.sent ?? "").trim() : "",
      subject: String(c.subject ?? "").trim(),
      body: cleanBody(lines.slice(c.end + 1, next)),
    });
  });
  return out;
}

// The text of an email entry Atlas files (section 96): each message in order, newest first, under a header line
// (CHAIN.ATLAS_FORMAT: its date in en-US, so parseHeaderDate reads it back, and its sender's name), a blank line
// between messages. Cut to `max` characters with `cutMark` when longer. splitChain reads it back into the same messages.
export function joinMessages(messages, { max = Infinity, cutMark = "" } = {}, cfg = EMAIL.CHAIN) {
  const fmt = new Intl.DateTimeFormat("en-US", cfg.ATLAS_DATE);
  const parts = (messages ?? []).map((m) => {
    const when = Number.isFinite(m.date) ? fmt.format(new Date(m.date)) : String(m.dateText ?? "").trim() || "?";
    const from = displayName(m.from) || cfg.NO_NAME;
    return `${cfg.ATLAS_FORMAT(when, from)}\n${String(m.body ?? "").trim()}`;
  });
  const text = parts.join("\n\n");
  if (text.length <= max) return text;
  const room = Math.max(0, max - cutMark.length - 1);
  return `${text.slice(0, room).trimEnd()} ${cutMark}`.slice(0, max);
}

// ---- text for the email card (section 98)

// A message body as shown (section 99): at most one blank line in a row, trailing spaces go, blank lines at the ends go.
// "‹" and "›" (safeText) stay as they are.
export function tidyBody(text) {
  return String(text ?? "").replace(/\r\n?/g, "\n").split("\n").map(trimLineEnd).join("\n")
    .replace(/\n{3,}/g, "\n\n").replace(/^\n+|\n+$/g, "");
}

// A plain-text email with a blank line after every line (section 99: Outlook's plain-text part; an HTML part is read
// instead when there is one): where three or more short lines (under EMAIL.SHORT_LINE characters) in a row are each a
// one-line paragraph separated by exactly one blank line, those blank lines go. Longer paragraphs are left alone.
export function compactShortLines(text, cfg = EMAIL) {
  const lines = String(text ?? "").split("\n");
  const short = (l) => l !== undefined && l.trim() !== "" && l.trim().length < cfg.SHORT_LINE;
  const blank = (l) => l !== undefined && l.trim() === "";
  // a one-line paragraph: short, with a blank line (or nothing) before and after
  const alone = (i) => short(lines[i]) && (i === 0 || blank(lines[i - 1])) && (i === lines.length - 1 || blank(lines[i + 1]));
  const drop = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (!alone(i)) continue;
    const run = [i];
    while (blank(lines[run.at(-1) + 1]) && alone(run.at(-1) + 2)) run.push(run.at(-1) + 2);
    if (run.length >= 3) for (const k of run.slice(0, -1)) drop.add(k + 1);
    i = run.at(-1);
  }
  return lines.filter((_, i) => !drop.has(i)).join("\n");
}

// A one-line preview: the first two sentences of `text` (whitespace and line breaks as single spaces). When that is
// longer than maxChars, cut at the last sentence end inside the limit, else at the last whole word, with "…".
// sentences (section 100): how many to keep (2 for the cards, 1 for the Add email list).
export function previewText(text, maxChars = EMAIL.PREVIEW_CHARS, sentences = 2) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  const ends = [...t.matchAll(/[.!?](?:["')\]]*)(?=\s|$)/g)].map((m) => m.index + m[0].length);
  const two = ends.length >= sentences ? t.slice(0, ends[sentences - 1]) : t;
  if (two.length <= maxChars) return two;
  const inside = ends.filter((e) => e <= maxChars);
  if (inside.length) return t.slice(0, inside.at(-1));
  const room = t.slice(0, Math.max(1, maxChars - 1));
  const space = room.lastIndexOf(" ");
  return `${(space > 0 ? room.slice(0, space) : room).replace(/[\s,;:]+$/, "")}…`;
}

// ---- signatures, banners and empty forwards (section 100; display only: the stored text never changes)

const lc = (s) => String(s ?? "").trim().toLowerCase();

// The text without known banner lines (EMAIL.BANNERS, and the attachment scan's placeholders): a line that starts with
// one (case ignored) goes.
export function stripBanners(text, cfg = EMAIL) {
  const banners = [...(cfg.BANNERS ?? []), ...(cfg.SCAN_PLACEHOLDERS ?? [])].map(lc).filter(Boolean);
  if (!banners.length) return String(text ?? "");
  return String(text ?? "").split("\n").filter((l) => !banners.some((b) => lc(l).startsWith(b))).join("\n");
}

// { body, signature } of a message's text. In order:
//   1. a line that is exactly "-- " or "--": everything after it is the signature (the line itself goes);
//   2. the last sign-off line (EMAIL.SIGNOFFS, with or without a comma, case ignored) followed by at most
//      EMAIL.SIG_MAX_LINES lines, each under EMAIL.SHORT_LINE characters: the sign-off stays in the body, the lines after
//      it are the signature;
//   3. otherwise no signature: a long block is never cut.
export function splitSignature(text, cfg = EMAIL) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  const join = (a) => tidyBody(a.join("\n"));
  const dash = lines.findIndex((l) => l === "-- " || l === "--");
  if (dash >= 0) return { body: join(lines.slice(0, dash)), signature: join(lines.slice(dash + 1)) };
  const offs = new Set((cfg.SIGNOFFS ?? []).map(lc));
  const isSignoff = (l) => offs.has(lc(l).replace(/[,.!]+$/, "").trim());
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!isSignoff(lines[i])) continue;
    const after = lines.slice(i + 1).filter((l) => l.trim());
    if (after.length && after.length <= cfg.SIG_MAX_LINES && after.every((l) => l.trim().length < cfg.SHORT_LINE)) {
      return { body: join(lines.slice(0, i + 1)), signature: join(lines.slice(i + 1)) };
    }
    break; // only the last sign-off is considered
  }
  return { body: tidyBody(text), signature: "" };
}

// Whether a subject is a forward: FW:, Fwd:, FWD: (EMAIL.FORWARD_PREFIXES, case ignored), after any "RE:".
export function isForwardSubject(subject, cfg = EMAIL) {
  let s = String(subject ?? "").trim().toLowerCase();
  while (/^re\s*:\s*/.test(s)) s = s.replace(/^re\s*:\s*/, "");
  return (cfg.FORWARD_PREFIXES ?? []).some((p) => s.startsWith(lc(p)));
}

// A forwarded chain without text of its own (section 100): the first message is left out when the email's subject is a
// forward and that message is empty once its banners and its signature are gone. A forward with even one line of its own
// stays. The original email is unchanged (Download original has everything).
export function dropEmptyForward(messages, subject, cfg = EMAIL) {
  const list = messages ?? [];
  if (list.length < 2 || !isForwardSubject(subject, cfg)) return list;
  // a sign-off alone ("Best,") isn't text of its own
  const offs = new Set((cfg.SIGNOFFS ?? []).map(lc));
  const own = splitSignature(stripBanners(list[0].body, cfg), cfg).body.split("\n").filter((l) => !offs.has(lc(l).replace(/[,.!]+$/, "").trim())).join("").replace(/[\s\u00a0]+/g, "");
  return own ? list : list.slice(1);
}

// A message's own words for a preview (section 100): no banner, no signature, and no closing sign-off line.
export function ownWords(text, cfg = EMAIL) {
  const offs = new Set((cfg.SIGNOFFS ?? []).map(lc));
  const lines = splitSignature(stripBanners(text, cfg), cfg).body.split("\n");
  while (lines.length && (!lines.at(-1).trim() || offs.has(lc(lines.at(-1)).replace(/[,.!]+$/, "").trim()))) lines.pop();
  return lines.join("\n");
}

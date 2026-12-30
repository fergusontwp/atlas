// Search over the notes layer and Citizen Requests, by meaning as well as by word.
// Pure: no DOM, no SDK, no network. The caller reads the records and draws the results.
//
//   const index = buildIndex([...entries.map(entryDoc), ...requests.map(requestDoc)].filter(Boolean), cfg);
//   const result = search(index, "speeding complaint", { kinds: null, from: null, to: null });
//
// How a search is read:
//   - every meaningful word must be found, as itself or as a word with the same meaning (CONCEPTS);
//   - a word with several meanings counts only in the right company ("racing" needs a car or a road);
//   - SOFT_WORDS ("complaint", "issue") only help the ranking, also while they are half typed;
//   - "exact words" in quotes, and -word to leave out;
//   - names match as written: "brown" is not Browning, and "ice" never finds a person called Snow;
//   - a number or code (CR-2026-0101, E-1A2B3C4D, a parcel ID) matches as typed or without punctuation.
// Results are grouped by place: a request with its history, or a feature with its entries.

export const SEARCH_DEFAULTS = {
  NEAR_WORDS: 6,        // how close "~a b" words must be
  BOOST_WINDOW: 10,     // two search words this close rank higher
  MIN_PREFIX: 3,        // letters before the last word matches as a beginning
  MAX_PREFIX_WORDS: 40,
  SNIPPET_CHARS: 170,
  ID_FORMS: [[/\bcr[\s-]*(\d{4})[\s-]+(\d{1,6})\b/gi, "CR-$1-$2"]],   // "cr 2026 0103" is one request number
  RECENT_BOOST: 0.1,    // at most +10% for a new record, so old ones are never buried
  RECENT_DAYS: 730,
  WEIGHT: { exact: 1, same: 0.8, includes: 0.75, prefix: 0.7, slip: 0.65, street: 0.8, related: 0.35 },
  FIELD_WEIGHT: { subject: 1.8, type: 1.8, category: 0.6, location: 1.4, label: 1.4, details: 1.2, resolution: 1.1, text: 1, people: 1, caller: 1.6 },
};
const NAME_FIELDS = new Set(["people", "caller"]);
export const BAND = { MATCH: 1, RELATED: 2, PARTIAL: 3 };

const DAY = 86400000;
const MAX_CACHE = 5000;
const TOKEN = /[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu;
const compact = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const has = (v) => v !== null && v !== undefined && String(v).trim() !== "";
const own = (obj, key) => (Object.hasOwn(obj, key) ? obj[key] : undefined);

// ---------- words ----------

const VOWEL = /[aeiouy]/;
const isCvc = (w) => /[^aeiou][aeiouy][^aeiouwxy]$/.test(w);
const syllables = (w) => (w.replace(/^[^aeiouy]+/, "").match(/[aeiouy]+[^aeiouy]+/g) || []).length;

/** The word without its ending: speeding, speeds and speed are one. */
export function stemWord(word, exceptions = {}) {
  const known = own(exceptions, word);
  if (known) return known;
  if (word.length <= 3 || /\d/.test(word)) return word;
  let w = word;
  if (/(ss|x|ch|sh|z)es$/.test(w)) w = w.slice(0, -2);
  else if (/ies$/.test(w) && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (/[^sui]s$/.test(w)) w = w.slice(0, -1);
  if (own(exceptions, w)) return exceptions[w];
  const cut = w.match(/^(.+?)(ing|ed)$/);
  if (cut && cut[1].length >= 2 && VOWEL.test(cut[1]) && !/eed$/.test(w)) {
    let s = cut[1];
    if (/(at|bl|iz)$/.test(s)) s += "e";
    else if (/([^aeiouylsz])\1$/.test(s)) s = s.slice(0, -1);
    else if (syllables(s) === 1 && isCvc(s)) s += "e";
    w = s;
  }
  if (/e$/.test(w) && syllables(w.slice(0, -1)) > 1) w = w.slice(0, -1);
  return own(exceptions, w) || w;
}

/** The words of a text, each with its place in the original text. */
export function tokenize(text, words) {
  const out = [];
  for (const m of String(text ?? "").matchAll(TOKEN)) {
    let w = m[0].toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/['’]s$/, "").replace(/['’]/g, "");
    w = own(words.TOKEN_ALIASES, w) || w;
    out.push({ word: w, stem: stemWord(w, words.STEM_EXCEPTIONS), start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** One letter missing, one extra, or two swapped. Not a changed letter: "spending" is not "speeding". */
export function isSlip(a, b) {
  if (a === b || a[0] !== b[0] || Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i);
}

/** Edits between two words (a swap counts as one), up to max. */
export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [], prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    [before, prev] = [prev, row];
  }
  return prev[b.length];
}

// ---------- records ----------

/**
 * A notes layer entry as a search record, or null when it has nothing to search
 * (a plain status change, a snapshot, a detected edit).
 * `f` holds the layer's field names. `cleanEmail(text, attributes)` gives an email's own words
 * (no signatures or banners), as a string or as { text, people: [names in the chain] }.
 * `f.caller` lists the fields that hold the name of the person who called or wrote. It is empty
 * by default: those field names come from config. Phone and email are searched only if listed there.
 */
export function entryDoc(a, f = ENTRY_FIELDS, { cleanEmail = (t) => t, labelOf = (_field, code) => code } = {}) {
  const lower = (v) => String(v ?? "").trim().toLowerCase();   // the layer stores "Active" and "active"
  const type = lower(a[f.type]) || "comment";
  if (type === "snapshot" || lower(a[f.origin]) === "detected") return null;
  if (type === "change" && !has(a[f.text])) return null;
  const email = type === "email";
  const kind = email ? "email" : type === "contact" ? "contact" : "note";
  const cleaned = email ? cleanEmail(a[f.text] || "", a) : a[f.text];
  const { text, people = [] } = cleaned && typeof cleaned === "object" ? cleaned : { text: cleaned };
  const topics = String(a[f.topics] || "").split(",").map((c) => c.trim()).filter(Boolean).map((c) => labelOf("topics", c));
  const typeText = [has(a[f.method]) && labelOf("method", a[f.method]), has(a[f.customerType]) && labelOf("customerType", a[f.customerType]), ...topics].filter(Boolean).join(", ");
  return makeDoc({
    id: `entry:${a[f.oid]}`, kind, date: a[f.eventDate] ?? a[f.created] ?? null,
    retracted: lower(a[f.status]) === "retracted",
    key: `${a[f.sourceLayer]}|${a[f.sourceId]}`, label: a[f.sourceLabel],
    ids: [a[f.code], a[f.filedUnder], a[f.sourceId]],
    fields: { subject: a[f.subject], type: typeText, label: a[f.sourceLabel], text,
      people: [...new Set([a[f.author], a[f.staffContact], a[f.fromName], a[f.followupName], ...people].filter(has))].join(", "), caller: callerOf(a, f) },
    data: a,
  });
}

const callerOf = (a, f) => (f.caller || []).map((name) => a[name]).filter(has).join(" ");

/** A Citizen Request as a search record. `f.caller` as for an entry. */
export function requestDoc(a, f = REQUEST_FIELDS) {
  return makeDoc({
    id: `request:${a[f.oid]}`, kind: "request", date: a[f.created] ?? null, retracted: false,
    key: `requests|${a[f.id]}`, label: `Request ${a[f.id]}`, ids: [a[f.id]],
    fields: { category: a[f.category], type: a[f.type], location: a[f.location], details: a[f.details],
      resolution: a[f.resolution], text: a[f.legacyNotes], people: [a[f.assignedTo], a[f.closedBy]].filter(has).join(", "), caller: callerOf(a, f) },
    data: a,
  });
}

function makeDoc({ fields, ids, ...doc }) {
  const kept = Object.entries(fields).filter(([, v]) => has(v)).map(([name, v]) => ({ name, text: String(v) }));
  return { ...doc, ids: ids.map(compact).filter((v) => v.length >= 4), fields: kept };
}

// The field names as in PROJECT_SUMMARY.md. In Atlas, pass NOTES.FIELDS and REQUESTS.FIELDS mapped to these keys.
export const ENTRY_FIELDS = {
  oid: "OBJECTID", type: "entry_type", origin: "origin", status: "status", text: "note_text", author: "author_name",
  eventDate: "event_date", created: "created_date", sourceLayer: "source_layer", sourceId: "source_id", sourceLabel: "source_label",
  code: "entry_code", filedUnder: "filed_under", subject: "email_subject", fromName: "email_from_name",
  customerType: "customer_type", method: "contact_method", topics: "topics", staffContact: "staff_contact", followupName: "followup_to_name", caller: [],
};
export const REQUEST_FIELDS = {
  oid: "OBJECTID", id: "reqid", category: "reqcategory", type: "reqtype", details: "details", location: "locdesc",
  resolution: "resolution", legacyNotes: "notes", assignedTo: "assignedto", closedBy: "closedby", caller: [], status: "status", created: "created_date",
};

// ---------- the index ----------

/** `words` is activitySearchWords.js (import * as words). `cfg` overrides SEARCH_DEFAULTS. */
export function buildIndex(docs, words, cfg = {}) {
  const c = { ...SEARCH_DEFAULTS, ...cfg };
  const list = docs.filter(Boolean);
  const postings = new Map();   // stem -> [doc, field, position, ...]
  const surfaces = new Map();   // word as written -> stem
  const names = new Set();      // words that are part of a name: never "corrected"
  const rows = list.map((doc, d) => {
    let length = 0;
    const fields = doc.fields.map((field, fi) => {
      const tokens = tokenize(field.text, words);
      length += tokens.length;
      tokens.forEach((t, p) => {
        let hits = postings.get(t.stem);
        if (!hits) postings.set(t.stem, (hits = []));
        hits.push(d, fi, p);
        surfaces.set(t.word, t.stem);
        if (NAME_FIELDS.has(field.name)) names.add(t.word);
      });
      return { ...field, tokens };
    });
    return { doc, fields, length };
  });
  const average = rows.reduce((s, r) => s + r.length, 0) / (rows.length || 1) || 1;
  return { rows, postings, surfaces, names, average, cfg: c, words, vocab: compileWords(words), cache: new Map() };
}

function compileWords(words) {
  const phrase = (s) => {
    const text = s.replace(/^\??~?/, "");
    return { unsure: s.startsWith("?"), near: /^\??~/.test(s), stems: tokenize(text, words).map((t) => t.stem), text };
  };
  const concepts = words.CONCEPTS.map((x) => ({ id: x.id, label: x.label, context: new Set((x.context || []).map((w) => phrase(w).stems[0])), not: (x.not || []).map(phrase), same: x.words.map(phrase), includes: (x.includes || []).map(phrase), related: (x.related || []).map(phrase) }));
  const byPhrase = new Map();
  let longest = 1;
  const singles = new Set();
  for (const concept of concepts) for (const p of concept.same) {
    if (p.near) continue;
    const k = p.stems.join(" ");
    if (!byPhrase.has(k)) byPhrase.set(k, []);
    if (!byPhrase.get(k).includes(concept)) byPhrase.get(k).push(concept);
    longest = Math.max(longest, p.stems.length);
    if (p.stems.length === 1) singles.add(p.text.toLowerCase());
  }
  const notPhrases = new Set(concepts.flatMap((x) => x.not).filter((p) => !p.near).map((p) => p.stems.join(" ")));
  for (const p of notPhrases) longest = Math.max(longest, p.split(" ").length);
  const stems = (list) => new Set(list.map((w) => stemWord(w, words.STEM_EXCEPTIONS)));
  return { byPhrase, longest, singles, notPhrases, softWords: words.SOFT_WORDS, signs: (words.COMPLAINT_SIGNS || []).map(phrase), soft: stems(words.SOFT_WORDS), stop: new Set(words.STOP_WORDS), street: new Set(words.STREET_TYPES) };
}

// ---------- reading the search ----------

/** The typed text as terms. Exported for the tests and the console. */
export function parseQuery(index, text, { exactOnly = false } = {}) {
  const { vocab, words, cfg } = index;
  const terms = [], soft = [], exclude = [];
  let rest = String(text ?? "").replace(/[“”]/g, '"');
  for (const [pattern, form] of cfg.ID_FORMS) rest = rest.replace(pattern, form);
  rest = rest.replace(/(^|\s)(-?)"([^"]+)"/g, (_m, sp, minus, quoted) => {
    const w = tokenize(quoted, words).map((t) => t.word);
    if (w.length) (minus ? exclude : terms).push({ text: quoted.trim(), alts: [{ surface: w, typed: w, stems: w.map((x) => stemWord(x, words.STEM_EXCEPTIONS)), kind: "exact" }] });
    return `${sp} `;
  }).replace(/"/g, " ");
  rest = rest.replace(/(^|\s)-([\p{L}][\p{L}\p{N}'’]*)/gu, (_m, sp, word) => {
    const t = tokenize(word, words)[0];
    if (t) exclude.push({ text: word, alts: [{ stems: [t.stem], typed: [t.word], kind: "exact" }] });
    return `${sp} `;
  });
  // Codes and numbers: matched as an ID, or as the same characters in the text.
  rest = rest.replace(/\S*\d\S*/g, (chunk) => {
    const w = tokenize(chunk, words);
    const id = compact(chunk);
    if (!w.length) return " ";
    if (w.length === 1 && id.length < 4) return chunk;
    terms.push({ text: chunk, id: id.length >= 4 ? id : null, alts: [{ stems: w.map((t) => t.stem), typed: w.map((t) => t.word), kind: "exact" }] });
    return " | ";
  });

  const typing = /[\p{L}\p{N}]$/u.test(String(text ?? ""));
  const parts = rest.split("|");
  parts.forEach((part, pi) => {
    const tokens = tokenize(part, words);
    let i = 0;
    while (i < tokens.length) {
      // The longest known phrase that starts here.
      let taken = 0;
      if (!exactOnly) for (let n = Math.min(vocab.longest, tokens.length - i); n >= 1 && !taken; n--) {
        // "high speed internet" in the search is not about speeding: match it as written.
        if (n > 1 && vocab.notPhrases.has(tokens.slice(i, i + n).map((t) => t.stem).join(" "))) {
          const part = tokens.slice(i, i + n);
          terms.push({ text: part.map((t) => t.word).join(" "), alts: [{ stems: part.map((t) => t.stem), typed: part.map((t) => t.word), kind: "exact" }] });
          taken = n;
          break;
        }
        const found = vocab.byPhrase.get(tokens.slice(i, i + n).map((t) => t.stem).join(" "));
        if (!found) continue;
        terms.push(conceptTerm(tokens.slice(i, i + n), found));
        taken = n;
      }
      if (taken) { i += taken; continue; }
      const t = tokens[i];
      const next = tokens[i + 1];
      const last = typing && pi === parts.length - 1 && i === tokens.length - 1;
      i++;
      if (vocab.stop.has(t.word)) continue;
      if (vocab.street.has(t.word) || vocab.soft.has(t.stem)) { soft.push(plainTerm(t)); continue; }
      // Still being typed, after a real word: "speeding com" is on its way to "complaint", not a search for "com".
      if (last && terms.length && (t.word.length < cfg.MIN_PREFIX || vocab.softWords.some((w) => w.startsWith(t.word)))) continue;
      if (next && vocab.street.has(next.word)) {
        terms.push({ text: `${t.word} ${next.word}`, alts: [{ stems: [t.stem, next.stem], typed: [t.word, next.word], kind: "exact" }, { stems: [t.stem], typed: [t.word], kind: "street" }] });
        i++;
        continue;
      }
      terms.push(openTerm(index, t, last, exactOnly));
    }
  });
  // "complaint" alone: then it is what the person is looking for.
  if (!terms.length && soft.length) terms.push(...soft.splice(0));
  return { terms, soft, exclude };

  function conceptTerm(tokens, found, corrected) {
    const alts = [{ stems: tokens.map((t) => t.stem), typed: tokens.map((t) => t.word), kind: "exact", not: found.flatMap((c) => c.not) }];
    for (const c of found) for (const kind of ["same", "includes", "related"]) {
      for (const p of c[kind]) alts.push({ stems: p.stems, near: p.near, kind, not: c.not, context: p.unsure ? c.context : null });
    }
    // Misspelled in the record ("speding"): the known single words, one slip away.
    const singles = new Set([tokens.length === 1 ? tokens[0].word : null, ...found.flatMap((c) => c.same.filter((p) => !p.near && p.stems.length === 1).map((p) => p.text))]);
    for (const w of singles) if (w) for (const s of slipsOf(index, w)) alts.push({ surface: [s], stems: [index.surfaces.get(s)], kind: "slip" });
    return { text: tokens.map((t) => t.word).join(" "), label: found.map((c) => c.label).join(", "), concepts: found.map((c) => c.id), alts, corrected };
  }

  function openTerm(ix, t, last, exact) {
    const term = plainTerm(t);
    const used = () => (ix.postings.get(t.stem)?.length || 0) / 3;
    if (last && t.word.length >= cfg.MIN_PREFIX) {
      let n = 0;
      for (const [w, stem] of ix.surfaces) if (w !== t.word && w.startsWith(t.word) && n++ < cfg.MAX_PREFIX_WORDS) term.alts.push({ surface: [w], typed: [w], stems: [stem], kind: "prefix" });
      if (term.alts.length > 1) return term;
    }
    if (exact || t.word.length < 4 || used() > 2 || ix.names.has(t.word)) return term;
    // Misspelled in the search: a known word first, else a word the records use.
    const max = t.word.length >= 8 ? 2 : 1;
    // A word the records do use is only corrected for a slip, never for a changed letter.
    const seen = used() > 0;
    const nearest = (list) => {
      let best = null, bestD = max + 1;
      for (const w of list) {
        if (seen && !isSlip(t.word, w)) continue;
        if (w[0] !== t.word[0] || w.length < 4 || /\d/.test(w)) continue;
        const d = editDistance(t.word, w, max);
        if (d > 0 && d < bestD) [best, bestD] = [w, d];
      }
      return best;
    };
    const known = nearest([...vocab.singles].filter((w) => w.length >= 5));
    if (known) {
      const tok = tokenize(known, words);
      const fixed = conceptTerm(tok, vocab.byPhrase.get(tok[0].stem), known);
      fixed.alts.push(...term.alts);
      return { ...fixed, text: t.word };
    }
    if (!seen) {
      const w = nearest(ix.surfaces.keys());
      if (w) return { ...term, corrected: w, alts: [...term.alts, { surface: [w], typed: [w], stems: [ix.surfaces.get(w)], kind: "slip" }] };
    }
    return term;
  }
}
// `typed` words may match a name; an alternative without it (a word with the same meaning) never does.
const plainTerm = (t) => ({ text: t.word, alts: [{ stems: [t.stem], typed: [t.word], kind: "exact" }] });

function slipsOf(index, word) {
  const k = `slip:${word}`;
  if (!index.cache.has(k)) index.cache.set(k, [...index.surfaces.keys()].filter((s) => isSlip(s, word)));
  return index.cache.get(k);
}

// ---------- finding ----------

/** Every place an alternative occurs: { d, f, at: [positions] }. */
function occurrences(index, alt) {
  const k = `${alt.near ? "~" : ""}${alt.stems.join(" ")}|${alt.surface ? alt.surface.join(" ") : ""}|${alt.typed ? alt.typed.join(" ") : ""}`;
  if (index.cache.has(k)) return index.cache.get(k);
  const out = [];
  const lists = alt.stems.map((s) => index.postings.get(s));
  if (lists.every(Boolean)) {
    const [first] = lists;
    for (let i = 0; i < first.length; i += 3) {
      const d = first[i], f = first[i + 1], p = first[i + 2];
      const tokens = index.rows[d].fields[f].tokens;
      const at = [p];
      for (let n = 1; n < alt.stems.length; n++) {
        if (!alt.near) { if (tokens[p + n]?.stem === alt.stems[n]) at.push(p + n); else break; continue; }
        let best = -1;
        const w = index.cfg.NEAR_WORDS;
        for (let q = Math.max(0, p - w); q <= Math.min(tokens.length - 1, p + w); q++) {
          if (q !== p && tokens[q].stem === alt.stems[n] && (best < 0 || Math.abs(q - p) < Math.abs(best - p))) best = q;
        }
        if (best < 0) break;
        at.push(best);
      }
      if (at.length !== alt.stems.length) continue;
      if (NAME_FIELDS.has(index.rows[d].fields[f].name) && !(alt.typed && alt.typed.every((w, n) => tokens[at[n]].word === w))) continue;
      if (alt.surface && alt.surface.some((w, n) => tokens[at[n]].word !== w)) continue;
      out.push({ d, f, at });
    }
  }
  index.cache.set(k, out);
  return out;
}

/** True when the found words are part of one of these phrases ("speed" in "high speed internet"). */
function inPhrase(index, phrases, o) {
  return phrases.some((p) => occurrences(index, p).some((x) => x.d === o.d && x.f === o.f && x.at.some((n) => o.at.includes(n))));
}

const CONTEXT_FIELDS = new Set(["text", "details", "subject", "type", "resolution"]);   // not the place or the category: they would settle everything
function hasContext(row, context) {
  if (!row.stems) row.stems = new Set(row.fields.filter((x) => CONTEXT_FIELDS.has(x.name)).flatMap((x) => x.tokens.map((t) => t.stem)));
  for (const w of context) if (row.stems.has(w)) return true;
  return false;
}

/** term -> Map(doc -> { best, strong, count, hits }) */
function findTerm(index, term, allowed) {
  const { WEIGHT, FIELD_WEIGHT } = index.cfg;
  const found = new Map();
  const add = (d, value, strong, hit) => {
    let e = found.get(d);
    if (!e) found.set(d, (e = { best: 0, strong: false, count: 0, hits: [] }));
    e.best = Math.max(e.best, value);
    e.strong = e.strong || strong;
    e.count++;
    if (hit) e.hits.push(hit);
  };
  if (term.id) index.rows.forEach((row, d) => { if (allowed(d) && row.doc.ids.some((v) => v.startsWith(term.id))) add(d, 3, true, null); });
  const unsure = [];
  const count = (alt, o) => {
    const field = index.rows[o.d].fields[o.f].name;
    add(o.d, WEIGHT[alt.kind] * (FIELD_WEIGHT[field] || 1), alt.kind !== "related", { f: o.f, at: o.at, kind: alt.kind });
  };
  for (const alt of term.alts) for (const o of occurrences(index, alt)) {
    if (!allowed(o.d) || (alt.not && alt.not.length && inPhrase(index, alt.not, o))) continue;
    if (alt.context && !hasContext(index.rows[o.d], alt.context)) unsure.push([alt, o]);
    else count(alt, o);
  }
  // On a request that is about the subject, its other entries are too: "She is happy with the radar."
  if (unsure.length) {
    const about = new Set([...found].filter(([, e]) => e.strong).map(([d]) => index.rows[d].doc.key).filter((k) => k.startsWith("requests|")));
    for (const [alt, o] of unsure) if (about.has(index.rows[o.d].doc.key)) count(alt, o);
  }
  return found;
}

/**
 * options: kinds (array or null), from / to (ms or null), retracted (false), exactOnly (false),
 *          sort ("best" | "newest"), limit (groups), now (ms).
 * Returns { terms, corrected, groups, counts, total } where a group is
 *   { key, label, band, score, date, hits: [{ doc, score, band, snippet, field }] }.
 */
export function search(index, text, options = {}) {
  const { kinds = null, from = null, to = null, retracted = false, exactOnly = false, sort = "best", limit = 100, now = Date.now() } = options;
  const query = parseQuery(index, text, { exactOnly });
  const empty = { terms: query.terms, corrected: [], groups: [], counts: {}, total: 0 };
  if (index.cache.size > MAX_CACHE) index.cache.clear();
  if (!query.terms.length) return empty;
  const { cfg } = index;

  const banned = new Set();
  const inRange = (d) => {
    const { doc } = index.rows[d];
    return (retracted || !doc.retracted) && (from === null || (doc.date !== null && doc.date >= from)) && (to === null || (doc.date !== null && doc.date <= to));
  };
  for (const x of query.exclude) for (const o of occurrences(index, x.alts[0])) banned.add(o.d);
  // A request that is left out takes its history with it.
  const bannedKeys = new Set([...banned].map((d) => index.rows[d].doc).filter((doc) => doc.kind === "request").map((doc) => doc.key));
  const allowed = (d) => inRange(d) && !banned.has(d) && !bannedKeys.has(index.rows[d].doc.key);

  const hard = query.terms.map((term) => findTerm(index, term, allowed));
  const soft = query.soft.map((term) => findTerm(index, term, allowed));
  // "complaint" in the search: a call or request, or upset words, is what they mean.
  const wantsComplaint = query.soft.some((t) => t.alts[0].stems[0] === "complaint");
  const sounds = new Set(wantsComplaint ? index.vocab.signs.flatMap((p) => occurrences(index, p).map((o) => o.d)) : []);
  const N = index.rows.length;
  const idf = hard.map((m) => Math.log(1 + N / (1 + m.size)));

  const groups = new Map();
  for (const d of new Set(hard.flatMap((m) => [...m.keys()]))) {
    const row = index.rows[d];
    let score = 0, matched = 0, strong = 0;
    const hits = [];
    hard.forEach((m, i) => {
      const e = m.get(d);
      if (!e) return;
      matched++;
      if (e.strong) strong++;
      score += idf[i] * e.best * (1 + 0.15 * Math.min(e.count - 1, 3));
      for (const h of e.hits) hits.push({ ...h, term: i });
    });
    for (const m of soft) if (m.has(d)) score *= 1.08;
    if (wantsComplaint && (sounds.has(d) || row.doc.kind === "request" || row.doc.kind === "contact")) score *= 1.2;
    if (hard.length > 1 && close(hits, cfg.BOOST_WINDOW)) score *= 1.25;
    score *= (matched / hard.length) ** 2;
    score /= 0.75 + 0.25 * Math.min(row.length / index.average, 4);
    if (row.doc.date !== null) score *= 1 + cfg.RECENT_BOOST * Math.exp(-Math.max(0, now - row.doc.date) / (cfg.RECENT_DAYS * DAY));
    let g = groups.get(row.doc.key);
    if (!g) groups.set(row.doc.key, (g = { key: row.doc.key, label: row.doc.label, terms: new Set(), strong: new Set(), hits: [] }));
    hard.forEach((m, i) => { const e = m.get(d); if (e) { g.terms.add(i); if (e.strong) g.strong.add(i); } });
    g.hits.push({ doc: row.doc, score, band: matched < hard.length ? BAND.PARTIAL : strong < hard.length ? BAND.RELATED : BAND.MATCH, d, raw: hits });
  }

  // A request and its history answer together: one entry can hold the subject, another the street.
  const all = [];
  const counts = {};
  for (const g of groups.values()) {
    const band = g.terms.size < hard.length ? BAND.PARTIAL : g.strong.size < hard.length ? BAND.RELATED : BAND.MATCH;
    if (band < BAND.PARTIAL) for (const h of g.hits) counts[h.doc.kind] = (counts[h.doc.kind] || 0) + 1;
    const hits = kinds ? g.hits.filter((h) => kinds.includes(h.doc.kind)) : g.hits;
    if (!hits.length) continue;
    hits.sort((a, b) => b.score - a.score || (b.doc.date ?? 0) - (a.doc.date ?? 0));
    const score = hits[0].score + 0.1 * hits.slice(1, 4).reduce((s, h) => s + h.score, 0);
    all.push({ key: g.key, label: g.label, band, score, date: Math.max(...hits.map((h) => h.doc.date ?? 0)), hits });
  }
  all.sort((a, b) => a.band - b.band || (sort === "newest" ? b.date - a.date : b.score - a.score) || b.date - a.date);
  const shown = all.slice(0, limit);
  for (const g of shown) g.hits = g.hits.map((h) => ({ doc: h.doc, score: h.score, band: h.band, ...snippetOf(index, h) }));
  return {
    terms: query.terms, groups: shown, counts, total: all.length,
    corrected: query.terms.filter((t) => t.corrected).map((t) => ({ from: t.text, to: t.corrected })),
  };
}

const close = (hits, window) => hits.some((a) => hits.some((b) => a.term !== b.term && a.f === b.f && Math.abs(a.at[0] - b.at[0]) <= window));

// ---------- showing ----------

const BODY = ["text", "details", "resolution"];   // read in the result; the other fields are its small print

/**
 * What to show of a record, as parts to draw with textContent ([{ text, hit }]):
 *   snippet  the best stretch of the body (field: which one)
 *   also     the other fields with a match, whole or cut: [{ field, parts }]. Never the label: it is the heading.
 */
function snippetOf(index, { d, raw }) {
  const { fields } = index.rows[d];
  const { WEIGHT, SNIPPET_CHARS } = index.cfg;
  const valueOf = (f) => {
    const terms = new Map();
    for (const h of raw) if (h.f === f) terms.set(h.term, Math.max(terms.get(h.term) || 0, WEIGHT[h.kind]));
    return [...terms.values()].reduce((s, v) => s + v, 0);
  };
  const parts = (f) => cutParts(fields[f], raw.filter((h) => h.f === f), SNIPPET_CHARS);
  const body = fields.map((x, f) => ({ f, name: x.name, value: valueOf(f) })).filter((x) => BODY.includes(x.name))
    .sort((a, b) => b.value - a.value || BODY.indexOf(a.name) - BODY.indexOf(b.name));
  const strong = raw.some((h) => h.kind !== "related");
  const shows = (f) => !strong || raw.some((h) => h.f === f && h.kind !== "related");
  const also = fields.map((x, f) => ({ f, field: x.name, value: shows(f) ? valueOf(f) : 0 })).filter((x) => x.value > 0 && x.f !== body[0]?.f && x.field !== "label")
    .map((x) => ({ field: x.field, parts: parts(x.f) }));
  return { field: body[0]?.name ?? null, snippet: body[0] ? parts(body[0].f) : [], also };
}

function cutParts({ text, tokens }, hits, chars) {
  // Related words are marked only when they are all there is.
  const strong = hits.filter((h) => h.kind !== "related");
  const marks = [...new Set((strong.length ? strong : hits).flatMap((h) => h.at))].sort((a, b) => a - b).map((p) => [tokens[p].start, tokens[p].end]);
  // Marked words with only a space between them are one mark.
  for (let i = marks.length - 1; i > 0; i--) if (/^\s+$/.test(text.slice(marks[i - 1][1], marks[i][0]))) { marks[i - 1][1] = marks[i][1]; marks.splice(i, 1); }
  let from = 0, to = text.length;
  if (text.length > chars) {
    let best = 0, bestN = -1;
    for (const [s] of marks) {
      const n = marks.filter(([a, b]) => a >= s && b <= s + chars * 0.75).length;
      if (n > bestN) [best, bestN] = [s, n];
    }
    from = Math.max(0, best - Math.round(chars * 0.25));
    to = Math.min(text.length, from + chars);
    from = Math.max(0, Math.min(from, to - chars));
    if (from > 0) from = nextSpace(text, from, best);
    if (to < text.length) { const cut = text.lastIndexOf(" ", to); if (cut > from) to = cut; }
  }
  const parts = [];
  const push = (t, hit) => { const s = t.replace(/\s+/g, " "); if (s) parts.push({ text: s, hit }); };
  let at = from;
  if (from > 0) push("… ", false);
  for (const [s, e] of marks) {
    if (s < at || e > to) continue;
    push(text.slice(at, s), false);
    push(text.slice(s, e), true);
    at = e;
  }
  push(text.slice(at, to), false);
  if (to < text.length) push(" …", false);
  return parts;
}
const nextSpace = (text, from, limit) => { const i = text.slice(from, limit).search(/\s/); return i < 0 ? from : from + i + 1; };

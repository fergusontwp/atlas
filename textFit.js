// Text that fits the layer's fields (section 97, the v2 follow-ups). Pure, tested (textFit.test.mjs). The field lengths
// come from the layer's own field info when it loads (notesLogic.checkNotesLayer's lengths), never from config: they
// change in ArcGIS Online from time to time.

// The angle brackets swapped for look-alikes ("‹" and "›"), so a hosted layer that refuses HTML-like text takes it
// (an email's "<address>" or "<<" quoting). Run before fitText, so the length counts the final text.
export const safeText = (text) => String(text ?? "").replace(/</g, "\u2039").replace(/>/g, "\u203a");

// text when it fits maxLen; otherwise cut so that the text plus "\n\n" + marker is exactly maxLen long. A marker that
// alone doesn't fit (with its line break): a plain cut. No length (not a positive number): unchanged.
export function fitText(text, maxLen, marker = "") {
  const t = String(text ?? "");
  if (!(maxLen > 0) || t.length <= maxLen) return t;
  const tail = marker ? `\n\n${marker}` : "";
  if (!tail || tail.length >= maxLen) return t.slice(0, maxLen);
  return `${t.slice(0, maxLen - tail.length)}${tail}`;
}

// A list of whole items joined with sep that must fit maxLen (ref_entries: never a cut code): { value } with all of
// them, or { error } when they don't fit. Empty: { value: null }.
export function fitList(items, maxLen, sep = ",", error = "Too many items.") {
  const list = [...new Set((items ?? []).map((x) => String(x ?? "").trim()).filter(Boolean))];
  if (!list.length) return { value: null };
  const value = list.join(sep);
  return maxLen > 0 && value.length > maxLen ? { error } : { value };
}

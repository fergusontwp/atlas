// URL parameters (?style=, ?parcel=, ?request=). withParam and deepLinkFor are pure; setParam writes the address bar
// with history.replaceState (no reload, no new history entry), keeping every other parameter.
import { REQUESTS, SEARCH } from "./config.js";

export const getParam = (search, key) => new URLSearchParams(search).get(key);

// `href` with `key` set to `value` (percent-encoded), or removed when value is null, undefined or "".
export function withParam(href, key, value) {
  const url = new URL(href);
  if (value === null || value === undefined || value === "") url.searchParams.delete(key);
  else url.searchParams.set(key, String(value));
  return url.toString();
}

export function setParam(key, value) {
  history.replaceState(history.state, "", withParam(location.href, key, value));
}

// ---- the deep link of the active feature (section 85)

// The parameter for a parcel (?parcel=<parcel ID>), as search.js has always written it.
export const PARCEL_PARAM = "parcel";
// Every parameter that follows the active feature: at most one of them is set at a time.
export const deepLinkParams = (cfg = REQUESTS) => [PARCEL_PARAM, cfg.URL_PARAM];
// The address bar's link for the feature shown in the panel, or null: { param, value }. feature: { kind: "parcel" |
// "request" | anything else, attributes }. A parcel: its ID field (SEARCH.ID_FIELD); a request, only while
// REQUESTS.ENABLED: its reqid. An empty value is no link (the caller may look the value up and ask again).
export function deepLinkFor(feature, { requestsOn = REQUESTS.ENABLED, idField = SEARCH.ID_FIELD, cfg = REQUESTS } = {}) {
  const a = feature?.attributes ?? {};
  const value = (v) => (v === null || v === undefined || String(v).trim() === "" ? null : String(v).trim());
  if (feature?.kind === "parcel") { const v = value(a[idField]); return v ? { param: PARCEL_PARAM, value: v } : null; }
  if (feature?.kind === "request" && requestsOn) { const v = value(a[cfg.FIELDS.id]); return v ? { param: cfg.URL_PARAM, value: v } : null; }
  return null;
}

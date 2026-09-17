// ============================================================================
// url.js — URL identity helpers shared by click-write paths and
// bookmark-read paths.
//
// Why this lives in its own module
// --------------------------------
// usage-tracker.js (the click-counting layer) and frequent-sort.js (the
// bookmark-matching layer) both need to normalize URLs to the same form
// so a click on `https://github.com/` matches a bookmark stored as
// `https://github.com` (or vice versa). Without a single shared
// canonicalizer, the two halves drift and bookmarks accumulate clicks in
// one bucket while being looked up in another.
//
// We use `new URL(url).href` because that's the same form WHATWG writes
// back into the `href` content attribute of an anchor element after
// `el.href = node.url` runs (see modules/render.js). chrome.bookmarks'
// raw URLs are NOT in this form.
//
// Returns null for non-http(s) URLs (chrome://, chrome-extension://,
// javascript:, mailto:, ...) — those are routed by links.js but are not
// user "frequent sites".
// ============================================================================

/**
 * Return the canonical (WHATWG-normalized) form of `url`, or null if
 * `url` is not an absolute http(s) URL.
 */
export function canonicalize(url) {
  if (typeof url !== "string" || !url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.href;
  } catch {
    return null;
  }
}
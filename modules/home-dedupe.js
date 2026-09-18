// ============================================================================
// home-dedupe.js — keep at most one home tab per window
//
// Any tab showing this page IS a home tab: the extension overrides
// chrome://newtab, so the Home key, Ctrl+T, in-place home navigation and
// session restore all load newtab.html. When such a tab loads, it announces
// itself by closing every older home tab still open in the same window.
//
// Page-side, no background worker: "a new home tab appeared" === "newtab.html
// loaded", so the page itself carries the only signal we need — no
// tabs.onCreated URL guessing, no service-worker lifecycle, no state.
//
// Requires the `tabs` permission: chrome.tabs.query() reports url: undefined
// for every tab without it — including our own pages (verified on Chrome
// 153). The url compare below is what tells home tabs apart from ordinary
// tabs.
//
// No sole-tab guard needed: if another home tab shares our window, the window
// has at least two tabs, so closing it can never leave the window empty
// (Chrome would instantly spawn a replacement new tab and oscillate).
// Cross-window home tabs are left alone — one home per window is Chrome's
// native model. See docs/decisions/2026-09-06-single-home-tab.md.
// ============================================================================

const HOME_URL = chrome.runtime.getURL("newtab.html");

// A home tab's browser-level URL. Chrome shows the override page inside the
// new-tab host, and chrome.tabs reports the host's URL, which has appeared as
// the extension page itself or as chrome://newtab aliases depending on the
// Chrome version. Matching all three is safe: a tab parked at any of these
// URLs while our page runs is exactly a home tab.
function isHomeUrl(url) {
  // The experimental search-focus fallback uses this same page with a query.
  url = typeof url === "string" ? url.split(/[?#]/, 1)[0] : url;
  return (
    url === HOME_URL ||
    url === "chrome://newtab/" ||
    url === "chrome://new-tab-page/"
  );
}

/**
 * Close every other tab in this window that is showing the home page.
 * Idempotent and safe to run from any newtab.html load.
 */
export async function dedupeHomeTabs() {
  // getCurrent() identifies our own tab even when it loads in the background
  // (session restore); a single tabs.query enumerates every tab so the
  // same-window filter below needs no second round-trip.
  const [me, all] = await Promise.all([
    chrome.tabs.getCurrent(),
    chrome.tabs.query({}),
  ]);
  if (me?.id == null) return; // not in a tab (never happens for newtab)

  for (const tab of all) {
    if (tab.id === me.id) continue; // never close ourselves
    if (tab.windowId !== me.windowId) continue; // same-window only
    if (!isHomeUrl(tab.url)) continue; // only other home tabs
    try {
      await chrome.tabs.remove(tab.id);
    } catch {
      // Another page's dedupe may have closed it first — fine.
    }
  }
}

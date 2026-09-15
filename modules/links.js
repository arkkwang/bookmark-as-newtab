// ============================================================================
// links.js — click interception for URLs Chrome won't navigate natively
//
// When a new-tab extension page links to `chrome://...` or any
// `chrome-extension://...` URL, Chrome blocks the navigation because it
// considers the link cross-origin / privileged. We route those left-clicks
// through `chrome.tabs.create` instead, which runs on the browser side and
// bypasses the restriction.
//
// Plain http(s):// links are NOT touched here — render.js stamps every
// bookmark anchor with target="_blank", so left-click already opens a new
// tab natively (and Ctrl / middle / right-click keep their browser-native
// "open in new tab" semantics for free).
//
// Every path opens in a new tab and keeps the home tab itself intact —
// see docs/decisions/2026-09-04-special-url-navigation.md.
// ============================================================================

/**
 * Wire up click handling for all `.bookmark` anchors under `root`.
 * Idempotent — safe to call again if the tree re-renders.
 */
export function setupLinkInterceptor(root) {
  root.addEventListener("click", onClick);
}

function onClick(event) {
  // Only left-clicks on our bookmark anchors.
  if (event.button !== 0) return;
  if (event.defaultPrevented) return;
  // Modifier keys fall through to native browser behavior.
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

  const a = event.target.closest("a.bookmark");
  if (!a) return;

  const url = a.href;
  if (!url) return;

  // chrome:// and chrome-extension:// are blocked from an extension page;
  // route through chrome.tabs.create so the navigation runs on the browser
  // side.
  if (url.startsWith("chrome://") || url.startsWith("chrome-extension://")) {
    event.preventDefault();
    chrome.tabs.create({ url, active: true }, () => {
      if (chrome.runtime.lastError) {
        // create failed (e.g. URL blocked). Surface it — the click was
        // already preventDefault'd so the user otherwise sees nothing.
        console.warn(
          "tabs.create failed:",
          chrome.runtime.lastError.message,
          url
        );
      }
    });
  }
}

// ============================================================================
// links.js — click interception for URLs Chrome won't navigate natively
//
// One click listener does three things:
//   1. chrome:// / chrome-extension:// URLs are blocked from an extension
//      page, so we route them through chrome.tabs.create.
//   2. Every bookmark click is fanned out to every enabled click-recording
//      feature (currently: features/frequent-sort.js). The registry decides
//      which features are listening; this module does not know about any
//      specific feature.
//   3. The left-click / no-modifier filter is kept in one place so both
//      behaviors see identical input.
//
// Plain http(s):// links are NOT touched for navigation — render.js stamps
// every bookmark anchor with target="_blank", so left-click already opens
// a new tab natively (and Ctrl / middle / right-click keep their
// browser-native "open in new tab" semantics for free).
//
// Every path opens in a new tab and keeps the home tab itself intact —
// see docs/decisions/2026-09-04-special-url-navigation.md.
// ============================================================================

import { getEnabledClickRecorders } from "./features/index.js";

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

  // a.getAttribute("href") returns the WHATWG-normalized form (e.g.
  // "https://github.com/" with trailing slash) because render.js used
  // the IDL setter `el.href = node.url`, which writes the serialized
  // form back into the content attribute. usage-tracker canonicalizes
  // again on write so the on-disk key matches what the consumer looks
  // up against — see modules/url.js canonicalize().
  const url = a.getAttribute("href");
  if (!url) return;

  // Fan out to every enabled feature that wants to know about clicks.
  // Sync — the registry's cache is populated at startup by
  // features/index.js init().
  for (const record of getEnabledClickRecorders()) {
    record(url);
  }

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
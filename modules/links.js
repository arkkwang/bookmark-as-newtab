// ============================================================================
// links.js — click interception for URLs Chrome won't navigate to natively
//
// When a new-tab extension page links to `chrome://...` or another
// extension's `chrome-extension://...` URL, Chrome blocks the navigation
// because it considers the link cross-origin / privileged. We route those
// clicks through `chrome.tabs.update` or `chrome.tabs.create` instead, which
// run on the browser side and bypass the restriction.
//
// Plain http(s):// links are NOT touched — they keep the full native <a>
// behavior (middle-click, Ctrl-click, right-click, drag, etc.).
// ============================================================================

/**
 * Wire up click handling for all `.bookmark` anchors under `root`.
 * Idempotent — safe to call again if the tree re-renders.
 */
export function setupLinkInterceptor(root) {
  root.addEventListener("click", onClick);
}

function onClick(event) {
  // Only care about left-clicks on our bookmark anchors.
  if (event.button !== 0) return;
  if (event.defaultPrevented) return;
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

  const a = event.target.closest("a.bookmark");
  if (!a) return;

  const url = a.href;
  if (!url) return;

  if (url.startsWith("chrome://")) {
    event.preventDefault();
    chrome.tabs.update({ url });
    return;
  }

  if (
    url.startsWith("chrome-extension://") &&
    !url.startsWith(`chrome-extension://${chrome.runtime.id}/`)
  ) {
    event.preventDefault();
    openThirdPartyExtensionPage(url);
    return;
  }

  // Otherwise: let the browser handle it.
}

// ---------------------------------------------------------------------------
// chrome-extension://<other-id>/...
//
// `chrome.tabs.update` still carries the current extension's origin and
// Chrome refuses the cross-extension jump. `chrome.tabs.create` runs on the
// browser side instead, like a user typed the URL in the address bar.
//
// Strategy: create the target tab first, then close the current New Tab.
// If create fails, the user keeps their New Tab intact.
// ---------------------------------------------------------------------------

function openThirdPartyExtensionPage(url) {
  chrome.tabs.getCurrent((currentTab) => {
    chrome.tabs.create(
      {
        url,
        active: true,
        index: currentTab?.index,
      },
      () => {
        if (!chrome.runtime.lastError && currentTab?.id != null) {
          chrome.tabs.remove(currentTab.id);
        }
      }
    );
  });
}
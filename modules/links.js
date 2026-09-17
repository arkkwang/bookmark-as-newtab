// Native link routing plus a generic bookmark-click notification.
/**
 * Wire up click handling for all `.bookmark` anchors under `root`.
 * Delegated listener survives bookmark DOM replacement. Returns cleanup.
 */
export function setupLinkInterceptor(root, notifyBookmarkClick = () => {}) {
  const listener = (event) => onClick(event, notifyBookmarkClick);
  root.addEventListener("click", listener);
  return () => root.removeEventListener("click", listener);
}

function onClick(event, notifyBookmarkClick) {
  // Only left-clicks on our bookmark anchors.
  if (event.button !== 0) return;
  if (event.defaultPrevented) return;
  // Modifier keys fall through to native browser behavior.
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

  const a = event.target.closest("a.bookmark");
  if (!a) return;

  // Publish the bookmark URL. Each subscriber owns any normalization or
  // persistence it needs; navigation does not know those implementations.
  const url = a.getAttribute("href");
  if (!url) return;

  notifyBookmarkClick(url);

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

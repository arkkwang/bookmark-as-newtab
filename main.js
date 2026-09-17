// ============================================================================
// Bookmark New Tab — entry point
//
// Reads the full bookmark tree, lets enabled features mutate it (e.g.
// features/frequent-sort reorders within folders by descending click
// count), then renders one top-level section per root container
// (Bookmarks Bar / Other Bookmarks / Mobile Bookmarks), and within each
// renders one folder card (label + tiles) per sub-folder.
//
// Every bookmark click opens in a new tab — the home page is never replaced.
// Plain `http://` / `https://` links rely on `target="_blank"` (set in
// render.js); `chrome://` and `chrome-extension://` URLs are blocked from an
// extension page, so the click handler routes them through
// `chrome.tabs.create`. See modules/links.js and
// docs/decisions/2026-09-04-special-url-navigation.md.
//
// Feature toggle UI lives in modules/feature-controls.js. Toggling a
// feature re-runs init() and render() so the visual change is immediate.
// ============================================================================

import { init as initFeatures } from "./modules/features/index.js";
import { render } from "./modules/render.js";
import { setupLinkInterceptor } from "./modules/links.js";
import { setupControls } from "./modules/controls.js";
import { setupFeatureControls } from "./modules/feature-controls.js";
import { dedupeHomeTabs } from "./modules/home-dedupe.js";

async function init() {
  const root = document.getElementById("app");
  if (!root) return;

  // Preload each feature's enabled state into the registry's cache so the
  // click handler's sync helpers (isEnabled, getEnabledClickRecorders)
  // never stall waiting for chrome.storage.
  await initFeatures();

  // Keep at most one home tab per window. Independent of the bookmark DOM —
  // fire and forget so render() is not delayed. See modules/home-dedupe.js.
  dedupeHomeTabs().catch((err) => console.error("dedupeHomeTabs failed:", err));

  const { applyStored } = setupControls();

  // Wire up the feature settings popover. onChange triggers a full
  // re-render: re-fetch the bookmark tree (a fresh topLevel is needed
  // because features may have mutated it on the previous render),
  // re-apply enabled features, and mount. The popover itself lives at
  // <body> level and is untouched by #app.replaceChildren, so it stays
  // open across the re-render.
  setupFeatureControls({
    onChange: () => rerender(root),
  });

  await rerender(root);
  applyStored().catch((err) => console.error("applyStored failed:", err));

  // Click handling (frequent sort's click recorder + chrome:// routing)
  // lives in links.js. The registry hands links.js the click recorders
  // of currently-enabled features, so links.js doesn't import a feature
  // module directly.
  setupLinkInterceptor(root);
}

/**
 * Re-fetch the bookmark tree and re-mount. Used both for the initial
 * render and for re-renders triggered by feature toggles / resets.
 *
 * Re-fetching (rather than caching topLevel) means each render starts
 * from chrome.bookmarks' native order — feature effects from the
 * previous render are wiped, so toggling a feature off genuinely
 * restores the original order.
 */
async function rerender(root) {
  let tree;
  try {
    tree = await chrome.bookmarks.getTree();
  } catch (err) {
    root.replaceChildren(
      Object.assign(document.createElement("p"), {
        className: "empty",
        textContent: "无法读取书签： " + err.message,
      })
    );
    return;
  }
  await render(root, tree[0]?.children ?? []);
}

init();
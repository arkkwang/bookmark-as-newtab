// ============================================================================
// Bookmark New Tab — entry point
//
// Reads the full bookmark tree, renders one top-level section per root
// container (Bookmarks Bar / Other Bookmarks / Mobile Bookmarks), and within
// each renders one folder card (label + tiles) per sub-folder.
//
// Every bookmark click opens in a new tab — the home page is never replaced.
// Plain `http://` / `https://` links rely on `target="_blank"` (set in
// render.js); `chrome://` and `chrome-extension://` URLs are blocked from an
// extension page, so the click handler routes them through
// `chrome.tabs.create`. See modules/links.js and
// docs/decisions/2026-09-04-special-url-navigation.md.
// ============================================================================

import { render } from "./modules/render.js";
import { setupLinkInterceptor } from "./modules/links.js";
import { setupControls } from "./modules/controls.js";
import { dedupeHomeTabs } from "./modules/home-dedupe.js";

async function init() {
  const root = document.getElementById("app");
  if (!root) return;

  // Keep at most one home tab per window. Independent of the bookmark DOM —
  // fire and forget so render() is not delayed. See modules/home-dedupe.js.
  dedupeHomeTabs().catch((err) => console.error("dedupeHomeTabs failed:", err));

  const { applyStored } = setupControls();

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

  // The root node has exactly one child: the bookmarks root container.
  const topLevel = tree[0]?.children ?? [];
  render(root, topLevel);
  // After render() — the thumb positions against the laid-out grid.
  applyStored().catch((err) => console.error("applyStored failed:", err));

  setupLinkInterceptor(root);
}

init();
// ============================================================================
// Bookmark New Tab — entry point
//
// Reads the full bookmark tree, renders one top-level section per root
// container (Bookmarks Bar / Other Bookmarks / Mobile Bookmarks), and within
// each renders one folder card (label + tiles) per sub-folder.
//
// Special-URL handling
// --------------------
// Plain `http://` / `https://` links use native <a> navigation, so middle
// click / Ctrl+click / right-click menu work for free.
//
// `chrome://` URLs and third-party `chrome-extension://` URLs are blocked by
// Chrome when launched from an extension page, so we route them through the
// chrome.tabs API instead. See docs/特殊URL导航修复方案.md for the full story.
// ============================================================================

import { render } from "./modules/render.js";
import { setupLinkInterceptor } from "./modules/links.js";

async function init() {
  const root = document.getElementById("app");
  if (!root) return;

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

  setupLinkInterceptor(root);
}

init();
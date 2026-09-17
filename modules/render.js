// ============================================================================
// render.js — DOM construction
//
// One tile type, two flavors:
//   .tile.field             → <div>, sky-blue label, no favicon
//   .tile.bookmark          → <a>,    with favicon, default link styling
//
// Tree mutation is owned by feature plugins (see modules/features/). At
// render time, render() lets every enabled feature mutate topLevel in
// place (e.g. features/frequent-sort reorders children within each folder
// by descending click count), then mounts the resulting tree. Features
// are expected to express their semantics through tree structure (order,
// grouping) — not through per-tile styling — so the visual layer stays
// single-vocabulary.
//
// Folder sections hold a flat flex stream of tiles: the folder's own
// label, then its URLs, and any subfolder's label + URLs (recursively,
// one level deeper). No nested boxes — subfolder labels look the same
// as their parent's label; depth is shown only by the numeric badge
// on the icon.
// ============================================================================

import { applyToTree } from "./features/index.js";

/**
 * Mount the bookmark tree into `root`.
 * @param {HTMLElement} root
 * @param {Array} topLevel - children of the bookmarks root node
 */
export async function render(root, topLevel) {
  // Features run first — each enabled feature mutates `topLevel` in place
  // (e.g. reorder .children within folders). After this returns the tree
  // is the final shape we mount.
  await applyToTree(topLevel);
  root.replaceChildren(...topLevel.map(renderTopSection));
}

/**
 * A top-level container (Bookmarks Bar / Other / Mobile). The h1 title is
 * followed by each child rendered as either a tile (for URLs) or a folder
 * section (for folders).
 */
function renderTopSection(node) {
  const section = document.createElement("section");
  section.className = "top-section";

  const header = document.createElement("header");
  const h1 = document.createElement("h1");
  h1.textContent = node.title || "(untitled)";
  header.appendChild(h1);
  section.appendChild(header);

  for (const child of node.children || []) {
    if (child.url) section.appendChild(renderTile(child, true));
    else if (child.children) section.appendChild(renderFolderSection(child));
  }

  return section;
}

/**
 * One folder card. Walks children in their (possibly feature-reordered)
 * order: the folder's own label first, then each URL, recursing one
 * level deeper for any subfolder. Subfolder labels are emitted as
 * ordinary field tiles — no nested boxes.
 */
function renderFolderSection(folder) {
  const section = document.createElement("div");
  section.className = "folder-section";

  const walk = (node, level) => {
    section.appendChild(renderTile(node, false, level));
    for (const child of node.children || []) {
      if (child.url) section.appendChild(renderTile(child, true));
      else if (child.children) walk(child, level + 1);
    }
  };
  walk(folder, 0);

  return section;
}

/**
 * Build one tile. `clickable: true` → <a class="tile bookmark">,
 * `clickable: false` → <div class="tile field">. Same DOM shape, only the
 * tag and the icon differ — visual distinction is purely CSS.
 */
function renderTile(node, clickable, level = 0) {
  const tag = clickable ? "a" : "div";
  const variant = clickable ? "bookmark" : "field";

  const el = document.createElement(tag);
  el.className = `tile ${variant}`;
  el.title = node.title || "";
  if (clickable) {
    el.href = node.url;
    // Open every bookmark in a new tab — left-click must not navigate the
    // home page itself away. target="_blank" preserves the home tab so
    // Ctrl+click / middle-click / right-click still behave the same.
    el.target = "_blank";
    el.rel = "noopener";
  }

  el.appendChild(makeIcon(node, clickable, level));

  const label = document.createElement("span");
  label.className = "tile-label";
  label.textContent = node.title || (clickable ? node.url : "(untitled)");

  el.appendChild(label);
  return el;
}

/**
 * Front-of-tile icon: <img> for bookmarks (Chrome's _favicon endpoint),
 * inline <svg> for folders. Nested folders (level > 0) get a small numeric
 * badge on the top-right corner of the icon.
 *
 * Note: we use `chrome-extension://<id>/_favicon/?pageUrl=...&size=32`
 * rather than `chrome://favicon/<url>` — the latter is blocked by the
 * extension page's CSP in MV3. Requires the `favicon` permission.
 */
function makeIcon(node, clickable, level = 0) {
  if (clickable) {
    const img = document.createElement("img");
    img.src =
      `chrome-extension://${chrome.runtime.id}` +
      `/_favicon/?pageUrl=${encodeURIComponent(node.url)}&size=32`;
    img.alt = "";
    img.loading = "lazy";
    // Fall back to a generic link glyph when the site has no favicon.
    // { once: true } guarantees we only retry once.
    img.addEventListener(
      "error",
      () => {
        img.src = FALLBACK_ICON;
      },
      { once: true }
    );
    return img;
  }

  const SVG = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "tile-icon");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(SVG, "path");
  path.setAttribute("fill", "currentColor");
  path.setAttribute("d", "M1.5 3.5h4.2l1 1.2h7.8v7.8h-13z");
  svg.appendChild(path);

  if (level > 0) {
    // White circle in the top-right corner, sized so the digit occupies
    // ~60% of the icon height and stays readable at a glance.
    const circle = document.createElementNS(SVG, "circle");
    circle.setAttribute("cx", "11");
    circle.setAttribute("cy", "5");
    circle.setAttribute("r", "4.8");
    circle.setAttribute("fill", "#fff");
    svg.appendChild(circle);

    const text = document.createElementNS(SVG, "text");
    text.setAttribute("x", "11");
    text.setAttribute("y", "7.2");
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("font-size", "8");
    text.setAttribute("font-weight", "700");
    text.setAttribute("fill", "currentColor");
    text.textContent = String(level);
    svg.appendChild(text);
  }

  return svg;
}

// Generic link glyph used when a URL has no favicon of its own.
// 16x16 SVG, currentColor so it picks up the surrounding text color.
const FALLBACK_ICON =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' +
      '<path fill="currentColor" d="M4.5 8a3.5 3.5 0 0 1 3.5-3.5h2v1.5h-2a2 2 0 1 0 0 4h2v1.5h-2A3.5 3.5 0 0 1 4.5 8zm5.5-3.5h2A3.5 3.5 0 0 1 15.5 8a3.5 3.5 0 0 1-3.5 3.5h-2V10h2a2 2 0 1 0 0-4h-2V4.5zM5 7.25h6v1.5H5v-1.5z"/>' +
      "</svg>"
  );
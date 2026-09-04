// ============================================================================
// render.js — DOM construction
//
// One tile type, two flavors
// --------------------------
// Every tile in the page is a `.tile` with shared sizing. The only
// differences are whether it is a clickable link (`.bookmark`) or a
// non-clickable label (`.field`), and the visual chrome applied via CSS.
//
//   .tile.field    → <div>, no favicon, blue background, rounded
//   .tile.bookmark → <a>,    with favicon, default link styling
//
// The folder-section is just a card wrapping a list of tiles; the field is
// simply the first tile. Layout (columns + cross-row span) is entirely
// CSS-driven so this file stays flat.
// ============================================================================

/**
 * Mount the bookmark tree into `root`.
 * @param {HTMLElement} root
 * @param {Array} topLevel - children of the bookmarks root node
 */
export function render(root, topLevel) {
  root.replaceChildren(...topLevel.map(renderTopSection));
}

/**
 * A top-level container (Bookmarks Bar / Other / Mobile). The h1 title is
 * followed by each child rendered as either a tile (for URLs) or a
 * folder section (for folders).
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
 * A folder card. First child is the field (folder name), rest are URL
 * tiles. Subfolders deeper than one level are skipped — matches the
 * original extension and keeps each row scannable.
 */
function renderFolderSection(folder) {
  const section = document.createElement("div");
  section.className = "folder-section";

  section.appendChild(renderTile(folder, false)); // folder label

  for (const child of folder.children || []) {
    if (child.url) section.appendChild(renderTile(child, true));
  }

  return section;
}

/**
 * Build one tile. `clickable: true` → <a class="tile bookmark">,
 * `clickable: false` → <div class="tile field">. Same DOM shape, only the
 * tag and the icon differ — visual distinction is purely CSS.
 */
function renderTile(node, clickable) {
  const tag = clickable ? "a" : "div";
  const variant = clickable ? "bookmark" : "field";

  const el = document.createElement(tag);
  el.className = `tile ${variant}`;
  el.title = node.title || "";
  if (clickable) el.href = node.url;

  el.appendChild(makeIcon(node, clickable));

  const label = document.createElement("span");
  label.className = "tile-label";
  label.textContent = node.title || (clickable ? node.url : "(untitled)");

  el.appendChild(label);
  return el;
}

/**
 * Front-of-tile icon: <img> for bookmarks (Chrome's _favicon endpoint),
 * inline <svg> for folders.
 *
 * Note: we use `chrome-extension://<id>/_favicon/?pageUrl=...&size=32`
 * rather than `chrome://favicon/<url>` — the latter is blocked by the
 * extension page's CSP in MV3. Requires the `favicon` permission.
 */
function makeIcon(node, clickable) {
  if (clickable) {
    const img = document.createElement("img");
    img.src =
      `chrome-extension://${chrome.runtime.id}` +
      `/_favicon/?pageUrl=${encodeURIComponent(node.url)}&size=32`;
    img.alt = "";
    img.loading = "lazy";
    // Fall back to a generic link glyph when the site has no favicon.
    img.addEventListener(
      "error",
      () => {
        if (!img.dataset.fallback) {
          img.dataset.fallback = "1";
          img.src = FALLBACK_ICON;
        }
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
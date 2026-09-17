// ============================================================================
// features/index.js — registry for tree-level feature plugins
//
// A "feature" is a self-contained module that:
//   - Has its own on/off state in chrome.storage.local
//   - Optionally records clicks (called from the click handler in links.js)
//   - Optionally mutates the bookmark tree at render time
//   - Optionally exposes a clear() function to reset its persisted state
//
// The registry holds the list, preloads on/off state once at startup, and
// exposes synchronous isEnabled() / getEnabledClickRecorders() so the click
// handler does not stall waiting for storage. applyToTree() is async
// because a feature's apply() may itself be async (e.g. reading its own
// state).
//
// Adding a new tree-mutating feature
// ----------------------------------
// 1. Drop a new file under modules/features/ implementing the interface
//    below.
// 2. Append it to FEATURES in this file.
// That's it for the tree-mutating case (reorder / add / remove children).
// The settings UI in modules/feature-controls.js picks it up
// automatically. render.js, links.js and main.js do not need to change.
//
// Adding a visual feature (one that adds classes, icons, or styles to
// tiles) requires first extending the interface here to expose a render
// hook (e.g. decorate(node, el)), then the same new-file-plus-one-line
// routine. Visual features do not modify chrome.bookmarks metadata.
//
// Feature interface (minimum required exports):
//
//     export const id = "frequent-sort";           // unique, used in storage key
//     export const label = "...";                  // shown in the settings UI
//     export const defaultEnabled = true;          // first-run state
//
// Optional exports (the registry calls them only if present):
//
//     export function getClickRecorder() { ... }   // returns (url) => void
//     export async function apply(topLevel) { ... }// mutate the tree
//     export async function clear() { ... }        // reset persisted state
//     export const description = "...";            // tooltip / row description
//
// Tree mutation contract: features MAY reorder `.children` arrays and set
// their own custom fields on nodes. Features MUST NOT modify chrome.bookmarks
// metadata fields (url, title, dateAdded, dateLastModified, id, parentId,
// index). This is a convention, enforced by review, not by the registry.
// ============================================================================

import * as frequentSort from "./frequent-sort.js";

// The single source of truth for which features exist. Append, never insert
// — order = apply() order = the order in which features can mutate the tree.
const FEATURES = [
  frequentSort,
];

// In-memory cache of each feature's enabled state, populated by init().
// Read by isEnabled() / getEnabledClickRecorders() — kept synchronous so
// the click handler in links.js does not stall on storage I/O.
const enabledCache = new Map();

/**
 * Preload each feature's enabled state into the cache. Called once at
 * startup from main.js. Reads are best-effort: on failure, defaults are
 * used so the page still renders.
 */
export async function init() {
  try {
    const keys = FEATURES.map(storageKeyFor);
    const obj = await chrome.storage.local.get(keys);
    for (const f of FEATURES) {
      const stored = obj[storageKeyFor(f)];
      enabledCache.set(f.id, stored === undefined ? !!f.defaultEnabled : !!stored);
    }
  } catch (err) {
    // Storage read failed — fall back to all defaults. Storage.get either
    // succeeds (filling the cache) or throws before populating any entry,
    // so a simple unconditional fill is correct here.
    console.warn("features: init failed, using defaults", err);
    for (const f of FEATURES) {
      enabledCache.set(f.id, !!f.defaultEnabled);
    }
  }
}

export function listFeatures() {
  return FEATURES.slice();
}

export function getFeature(id) {
  return FEATURES.find((f) => f.id === id);
}

export function isEnabled(id) {
  return enabledCache.get(id) === true;
}

/**
 * Flip a feature's enabled state and persist it. Used by the settings UI.
 * Does not re-render — caller wires that up via setupFeatureControls().
 *
 * On storage failure, the in-memory cache is rolled back to its previous
 * value and the error is re-thrown so the UI can revert the checkbox.
 * Without this, the user sees the toggle take effect immediately but it
 * silently reverts on the next page load (cache says true, storage says
 * false, init() reads storage and overwrites the cache).
 */
export async function setEnabled(id, value) {
  const f = getFeature(id);
  if (!f) return;
  const newValue = !!value;
  // Capture the current cache value before mutating it. isEnabled's
  // contract is "true === on", so an unset entry reads as off.
  const oldValue = enabledCache.get(id) === true;
  enabledCache.set(id, newValue);
  try {
    await chrome.storage.local.set({ [storageKeyFor(f)]: newValue });
  } catch (err) {
    enabledCache.set(id, oldValue);
    console.warn(`features: setEnabled(${id}, ${newValue}) failed`, err);
    throw err;
  }
}

// Returns click recorders for every enabled feature that exposes one.
// Sync — reads from the cache populated by init() at startup. The click
// handler in links.js fans out to all returned recorders on every click.
export function getEnabledClickRecorders() {
  const out = [];
  for (const f of FEATURES) {
    if (isEnabled(f.id) && typeof f.getClickRecorder === "function") {
      out.push(f.getClickRecorder());
    }
  }
  return out;
}

// Apply every enabled feature to the tree, in registration order.
// Each feature's apply() may mutate topLevel (reorder children, set
// feature-specific fields on nodes, etc.). See "Tree mutation contract"
// above for what features are allowed to touch.
//
// One feature's bug must not blank the page — each apply() runs in its
// own try/catch so a throw logs and continues. The remaining features
// still get a chance to mutate, and the page mounts whatever state the
// tree ends up in.
export async function applyToTree(topLevel) {
  for (const f of FEATURES) {
    if (!isEnabled(f.id)) continue;
    if (typeof f.apply !== "function") continue;
    try {
      await f.apply(topLevel);
    } catch (err) {
      console.error(`features: ${f.id}.apply failed`, err);
    }
  }
}

// Reset a feature's persisted state, if it has a clear() function.
// Called from the settings UI when the user clicks a feature's reset button.
export async function clearFeatureState(id) {
  const f = getFeature(id);
  if (!f || typeof f.clear !== "function") return;
  await f.clear();
}

function storageKeyFor(feature) {
  return `feature.${feature.id}.enabled`;
}
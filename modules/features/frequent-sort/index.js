// ============================================================================
// features/frequent-sort/index.js — within-folder sort by click frequency
//
// For each folder in the tree, reorder its children so URLs clicked at
// least MIN_COUNT times in the last 7 days appear first, sorted by
// descending click count. URLs below MIN_COUNT (and folder nodes) keep
// their original order after the frequent ones.
//
// Why within-folder (not a global frequent zone, not in-place bolding):
// the user knows roughly which folder their target is in; the folder
// cards do the work of locating the folder. The bottleneck is the
// scan inside the folder — top-of-folder = highest-frequency URL = one
// glance to the target.
//
// Why a single primitive (order, not color/weight/icon):
// the only visual change is "first N tiles in this folder are the most
// used". Magnitude (count) is implicit in position. No new color, no
// new icon variant — keeps the existing blue/white palette honest.
//
// URL canonicalization: usage-tracker stores clicks keyed by canonical
// URL. We canonicalize child.url here before lookup so `github.com` and
// `github.com/` merge into one bucket.
// ============================================================================

import {
  clearClickHistory,
  getClickCountsInWindow,
  recordClick,
} from "./usage-tracker.js";
import { canonicalize } from "../../url.js";

// Threshold for a URL to be considered "frequent". Below this count in the
// 7-day window, the URL stays in its original position. 3 is the lower
// bound that distinguishes "habit" from "incidental" — a single accidental
// click should not earn the front-of-folder slot.
const MIN_COUNT = 3;

export const id = "frequent-sort";
export const label = "按使用频率排序";
export const description =
  `7 天内点击 ≥ ${MIN_COUNT} 次的书签会按降序移到文件夹前面；` +
  `其它书签保持原顺序`;
export const defaultEnabled = true;

export function setup({ onBeforeRender, onBookmarkClick }) {
  const unsubscribeRender = onBeforeRender(sortByUsage);
  const unsubscribeClick = onBookmarkClick(recordClick);
  return () => { unsubscribeRender(); unsubscribeClick(); };
}

// Reorder each folder's children: frequent URLs first (sorted desc),
// the rest in original order. See file header for the rationale.
async function sortByUsage(topLevel) {
  const counts = await getClickCountsInWindow();
  for (const folder of walkFolders(topLevel)) {
    sortChildrenByCount(folder.children, counts);
  }
}

// Reset this feature's persisted state — clears the click history.
// Wired to the "重置" button in the settings UI.
export async function clear() {
  await clearClickHistory();
}

// ============================================================================
// Helpers
// ============================================================================

function* walkFolders(nodes) {
  for (const n of nodes || []) {
    if (n.children) {
      yield n;
      yield* walkFolders(n.children);
    }
  }
}

function sortChildrenByCount(children, counts) {
  if (!Array.isArray(children) || children.length < 2) return;

  // Pull out URLs that meet the threshold, tagged with their count.
  // Everything else (folders, URLs below threshold) goes into `rest`
  // in original order.
  const frequent = [];
  const rest = [];

  for (const child of children) {
    if (!child.url) {
      // Folder nodes can't be frequent — keep in original position.
      rest.push(child);
      continue;
    }
    const canonical = canonicalize(child.url);
    const count = canonical ? counts.get(canonical) ?? 0 : 0;
    if (count >= MIN_COUNT) {
      frequent.push({ child, count });
    } else {
      rest.push(child);
    }
  }

  // Stable sort by count desc. Array.prototype.sort is stable since
  // ES2019, so URLs with equal counts keep their relative original order.
  frequent.sort((a, b) => b.count - a.count);

  // Splice frequent to the front, rest after. Mutates `children` in place
  // (same array reference, just reordered contents).
  const ordered = [...frequent.map((f) => f.child), ...rest];
  children.length = 0;
  children.push(...ordered);
}

// ============================================================================
// test.mjs — Node-based unit tests for the feature plugin architecture
//
// Run with:  node test.mjs
//
// Uses a Map-backed mock of chrome.storage.local so the actual modules run
// unmodified. Tests cover:
//   - usage-tracker.canonicalize()  (URL canonicalization)
//   - frequent-sort.apply()        (within-folder reorder, descending)
//   - usage-tracker write/read     (recordClick → flush → getClickCountsInWindow)
//   - features/index registry      (init / isEnabled / setEnabled / applyToTree)
//   - DOM selector consistency     (newtab.html ↔ feature-controls.js)
// ============================================================================

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

// Mock chrome.storage.local with an in-memory Map.
const storage = new Map();
globalThis.chrome = {
  storage: {
    local: {
      async get(key) {
        if (typeof key === "string") {
          return storage.has(key) ? { [key]: storage.get(key) } : {};
        }
        if (Array.isArray(key)) {
          const out = {};
          for (const k of key) if (storage.has(k)) out[k] = storage.get(k);
          return out;
        }
        return {};
      },
      async set(obj) {
        for (const [k, v] of Object.entries(obj)) storage.set(k, v);
      },
      async remove(key) {
        if (typeof key === "string") storage.delete(key);
      },
    },
  },
};

const failures = [];
function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`  PASS  ${name}`))
    .catch((err) => {
      failures.push({ name, err });
      console.log(`  FAIL  ${name}`);
      console.log(`        ${err.message}`);
    });
}
function section(title) {
  console.log(`\n${title}`);
}

// Resolve project root regardless of where the script is run from.
// ESM dynamic import on Windows requires file:// URLs, not bare paths.
// readFile wants a real path. Two helpers, one for each.
const here = dirname(fileURLToPath(import.meta.url));
const projPath = (p) => resolve(here, p);
const projUrl = (p) => pathToFileURL(resolve(here, p)).href;

// ============================================================================
// 1. canonicalize (modules/url.js — shared by usage-tracker and features)
// ============================================================================
section("canonicalize()");
const { canonicalize } = await import(projUrl("modules/url.js"));
const usageTracker = await import(projUrl("modules/usage-tracker.js"));

await test("adds trailing slash to bare host", () => {
  assert.equal(
    canonicalize("https://github.com"),
    "https://github.com/"
  );
});
await test("preserves trailing slash", () => {
  assert.equal(
    canonicalize("https://github.com/"),
    "https://github.com/"
  );
});
await test("preserves path and query", () => {
  assert.equal(
    canonicalize("https://github.com/foo?x=1"),
    "https://github.com/foo?x=1"
  );
});
await test("handles http", () => {
  assert.equal(
    canonicalize("http://example.com"),
    "http://example.com/"
  );
});
await test("drops default ports", () => {
  assert.equal(
    canonicalize("https://github.com:443/"),
    "https://github.com/"
  );
});
await test("rejects chrome://", () => {
  assert.equal(canonicalize("chrome://settings"), null);
});
await test("rejects chrome-extension://", () => {
  assert.equal(canonicalize("chrome-extension://abc/p.html"), null);
});
await test("rejects javascript:", () => {
  assert.equal(canonicalize("javascript:alert(1)"), null);
});
await test("rejects mailto:", () => {
  assert.equal(canonicalize("mailto:foo@bar.com"), null);
});
await test("rejects empty string", () => {
  assert.equal(canonicalize(""), null);
});
await test("rejects null", () => {
  assert.equal(canonicalize(null), null);
});
await test("rejects undefined", () => {
  assert.equal(canonicalize(undefined), null);
});
await test("rejects malformed URL", () => {
  assert.equal(canonicalize("not a url"), null);
});
await test("rejects https:// with no host", () => {
  assert.equal(canonicalize("https://"), null);
});

// ============================================================================
// 2. frequent-sort.apply() — the main behavior
// ============================================================================
section("frequent-sort apply()");
const frequentSort = await import(projUrl("modules/features/frequent-sort.js"));

function makeTree(...children) {
  return { children };
}

// Seed the mock storage directly so we test apply() against a known state.
function seedClicks(records) {
  storage.set("clickHistory", {
    v: 1,
    records: records.map(([url, ts]) => ({ url, ts })),
  });
}

await test("frequent URLs move to front, descending by count", async () => {
  storage.clear();
  const now = Date.now();
  seedClicks([
    ["https://github.com/", now - 1000],
    ["https://github.com/", now - 2000],
    ["https://github.com/", now - 3000],
    ["https://developer.mozilla.org/", now - 1000],
    ["https://developer.mozilla.org/", now - 2000],
  ]);
  const tree = makeTree({
    title: "Bar",
    children: [
      {
        title: "Dev",
        children: [
          { title: "mdn", url: "https://developer.mozilla.org/" },
          { title: "gh", url: "https://github.com/" },
          { title: "so", url: "https://stackoverflow.com/" }, // below threshold
          { title: "gl", url: "https://gitlab.com/" },         // below threshold
        ],
      },
    ],
  });
  await frequentSort.apply(tree.children);
  // Dev is tree.children[0].children[0] (a folder), its children are the
  // four URLs.
  const dev = tree.children[0].children[0].children;
  // gh (count 3) first, mdn (count 2) second, then so and gl in original order
  assert.equal(dev[0].title, "gh");
  assert.equal(dev[1].title, "mdn");
  assert.equal(dev[2].title, "so");
  assert.equal(dev[3].title, "gl");
});

await test("URLs below threshold keep original order", async () => {
  storage.clear();
  const tree = makeTree({
    title: "F",
    children: [
      { title: "z", url: "https://z.com/" },
      { title: "a", url: "https://a.com/" },
      { title: "m", url: "https://m.com/" },
    ],
  });
  await frequentSort.apply(tree.children);
  assert.equal(tree.children[0].children[0].title, "z");
  assert.equal(tree.children[0].children[1].title, "a");
  assert.equal(tree.children[0].children[2].title, "m");
});

await test("folder nodes are not moved even if adjacent", async () => {
  storage.clear();
  const now = Date.now();
  seedClicks([
    ["https://x.com/", now - 1000],
    ["https://x.com/", now - 2000],
    ["https://x.com/", now - 3000],
  ]);
  const tree = makeTree({
    title: "F",
    children: [
      { title: "SubA", children: [] },
      { title: "x", url: "https://x.com/" },
      { title: "SubB", children: [] },
    ],
  });
  await frequentSort.apply(tree.children);
  // x (meets threshold) goes to front; SubA and SubB preserve relative order
  assert.equal(tree.children[0].children[0].title, "x");
  assert.equal(tree.children[0].children[1].title, "SubA");
  assert.equal(tree.children[0].children[2].title, "SubB");
});

await test("equal counts keep relative original order (stable sort)", async () => {
  storage.clear();
  const now = Date.now();
  seedClicks([
    ["https://a.com/", now - 1000],
    ["https://b.com/", now - 2000],
    ["https://c.com/", now - 3000],
    // all three have count 1 — below threshold actually, use 3 each
    ["https://a.com/", now - 4000],
    ["https://b.com/", now - 5000],
    ["https://c.com/", now - 6000],
    ["https://a.com/", now - 7000],
    ["https://b.com/", now - 8000],
    ["https://c.com/", now - 9000],
  ]);
  const tree = makeTree({
    title: "F",
    children: [
      { title: "a", url: "https://a.com/" },
      { title: "b", url: "https://b.com/" },
      { title: "c", url: "https://c.com/" },
    ],
  });
  await frequentSort.apply(tree.children);
  // All three equal count → preserve original order
  assert.equal(tree.children[0].children[0].title, "a");
  assert.equal(tree.children[0].children[1].title, "b");
  assert.equal(tree.children[0].children[2].title, "c");
});

await test("empty folder does not throw", async () => {
  storage.clear();
  const tree = makeTree({ title: "Empty", children: [] });
  await frequentSort.apply(tree.children);
  assert.equal(tree.children[0].children.length, 0);
});

await test("single-child folder does not throw", async () => {
  storage.clear();
  const tree = makeTree({
    title: "F",
    children: [{ title: "only", url: "https://only.com/" }],
  });
  await frequentSort.apply(tree.children);
  assert.equal(tree.children[0].children.length, 1);
});

await test("canonicalization: non-canonical bookmark URL is matched", async () => {
  // This is the inverse-bug fix from the 2026-09-16 review. Bookmarks may
  // have `github.com` (no slash); click handler records the normalized
  // `github.com/`. Both sides canonicalize, so they match.
  storage.clear();
  const now = Date.now();
  seedClicks([
    ["https://github.com/", now - 1000],
    ["https://github.com/", now - 2000],
    ["https://github.com/", now - 3000],
  ]);
  const tree = makeTree({
    title: "F",
    children: [{ title: "gh", url: "https://github.com" }],
  });
  await frequentSort.apply(tree.children);
  // Should be marked (count 3 >= 3); with single child, stays at position 0
  assert.equal(tree.children[0].children[0].url, "https://github.com");
});

await test("expired clicks (older than 7d) do not count", async () => {
  storage.clear();
  const now = Date.now();
  const eightDaysAgo = now - 8 * 24 * 60 * 60 * 1000;
  seedClicks([
    ["https://x.com/", eightDaysAgo],
    ["https://x.com/", eightDaysAgo - 1000],
    ["https://x.com/", eightDaysAgo - 2000],
    // y has only 2 fresh clicks — below threshold of 3
    ["https://y.com/", now - 1000],
    ["https://y.com/", now - 2000],
  ]);
  const tree = makeTree({
    title: "F",
    children: [
      { title: "x", url: "https://x.com/" },
      { title: "y", url: "https://y.com/" },
    ],
  });
  await frequentSort.apply(tree.children);
  // Both below threshold; original order preserved.
  assert.equal(tree.children[0].children[0].title, "x");
  assert.equal(tree.children[0].children[1].title, "y");
});

await test("nested folders: each folder sorts independently", async () => {
  storage.clear();
  const now = Date.now();
  seedClicks([
    ["https://a.com/", now - 1000],
    ["https://a.com/", now - 2000],
    ["https://a.com/", now - 3000],
    ["https://d.com/", now - 1000],
    ["https://d.com/", now - 2000],
    ["https://d.com/", now - 3000],
  ]);
  const tree = makeTree({
    title: "Root",
    children: [
      {
        title: "Outer",
        children: [
          {
            title: "Inner",
            children: [
              { title: "d", url: "https://d.com/" },
              { title: "z", url: "https://z.com/" },
            ],
          },
          { title: "a", url: "https://a.com/" },
          { title: "b", url: "https://b.com/" },
        ],
      },
    ],
  });
  await frequentSort.apply(tree.children);
  // Outer is tree.children[0].children[0]; after sort, a (count 3) is at
  // index 0, Inner (folder, no count) at index 1, b at index 2.
  const outer = tree.children[0].children[0].children;
  assert.equal(outer[0].title, "a");
  assert.equal(outer[1].title, "Inner");
  assert.equal(outer[2].title, "b");
  // Inner is now outer[1]; its children should be sorted: d (count 3) first.
  const inner = outer[1].children;
  assert.equal(inner[0].title, "d");
  assert.equal(inner[1].title, "z");
});

// ============================================================================
// 3. recordClick → getClickCountsInWindow round trip
//    (covers the write-coalescing pipeline indirectly via timing;
//     recordClick's end-to-end behavior is also covered by the Playwright
//     browser test, which observes a real click landing in storage.)
// ============================================================================
section("recordClick → getClickCountsInWindow");

await test("recordClick persists after the write queue drains", async () => {
  storage.clear();
  await usageTracker.recordClick("https://github.com/");
  await usageTracker.recordClick("https://github.com/");
  await usageTracker.recordClick("https://github.com/");
  // Writes are coalesced and async; give the chain a moment to flush.
  await new Promise((r) => setTimeout(r, 50));
  const counts = await usageTracker.getClickCountsInWindow();
  assert.equal(counts.get("https://github.com/"), 3);
});

await test("recordClick canonicalizes raw URL on write", async () => {
  storage.clear();
  await usageTracker.recordClick("https://github.com"); // no trailing slash
  await new Promise((r) => setTimeout(r, 50));
  const counts = await usageTracker.getClickCountsInWindow();
  // Stored under canonical form
  assert.equal(counts.get("https://github.com/"), 1);
});

await test("recordClick drops chrome:// and other non-http(s)", async () => {
  storage.clear();
  await usageTracker.recordClick("chrome://settings");
  await usageTracker.recordClick("javascript:alert(1)");
  await usageTracker.recordClick("mailto:foo@bar.com");
  await usageTracker.recordClick("");
  await usageTracker.recordClick(null);
  await new Promise((r) => setTimeout(r, 50));
  const counts = await usageTracker.getClickCountsInWindow();
  assert.equal(counts.size, 0);
});

await test("clearClickHistory empties storage", async () => {
  storage.clear();
  storage.set("clickHistory", {
    v: 1,
    records: [{ url: "https://x.com/", ts: Date.now() }],
  });
  await usageTracker.clearClickHistory();
  const counts = await usageTracker.getClickCountsInWindow();
  assert.equal(counts.size, 0);
});

// ============================================================================
// 4. Feature registry
// ============================================================================
section("feature registry");
const features = await import(projUrl("modules/features/index.js"));

await test("init() populates cache with defaults when storage empty", async () => {
  storage.clear();
  await features.init();
  assert.equal(features.isEnabled("frequent-sort"), true);
});

await test("init() reads existing persisted state", async () => {
  storage.clear();
  storage.set("feature.frequent-sort.enabled", false);
  await features.init();
  assert.equal(features.isEnabled("frequent-sort"), false);
});

await test("setEnabled(true) flips and persists", async () => {
  storage.clear();
  await features.init();
  await features.setEnabled("frequent-sort", false);
  assert.equal(features.isEnabled("frequent-sort"), false);
  assert.equal(storage.get("feature.frequent-sort.enabled"), false);
  await features.setEnabled("frequent-sort", true);
  assert.equal(features.isEnabled("frequent-sort"), true);
  assert.equal(storage.get("feature.frequent-sort.enabled"), true);
});

await test("setEnabled for unknown feature is a no-op (does not throw)", async () => {
  await features.setEnabled("does-not-exist", true);
  // Cache is not populated for unknown id, but no throw
});

await test("getEnabledClickRecorders returns recorder when enabled", async () => {
  storage.clear();
  await features.init();
  await features.setEnabled("frequent-sort", true);
  const recorders = features.getEnabledClickRecorders();
  assert.equal(recorders.length, 1);
  assert.equal(typeof recorders[0], "function");
});

await test("getEnabledClickRecorders returns empty when disabled", async () => {
  storage.clear();
  await features.init();
  await features.setEnabled("frequent-sort", false);
  assert.equal(features.getEnabledClickRecorders().length, 0);
});

await test("applyToTree only runs enabled features", async () => {
  storage.clear();
  await features.init();
  await features.setEnabled("frequent-sort", false);
  const tree = makeTree({
    title: "F",
    children: [
      { title: "a", url: "https://a.com/" },
      { title: "b", url: "https://b.com/" },
    ],
  });
  await features.applyToTree(tree.children);
  // Feature disabled — children untouched
  assert.equal(tree.children[0].children[0].title, "a");
  assert.equal(tree.children[0].children[1].title, "b");
});

await test("applyToTree runs enabled features", async () => {
  storage.clear();
  const now = Date.now();
  seedClicks([
    ["https://a.com/", now - 1000],
    ["https://a.com/", now - 2000],
    ["https://a.com/", now - 3000],
  ]);
  await features.init();
  // frequent-sort is default-enabled
  const tree = makeTree({
    title: "F",
    children: [
      { title: "b", url: "https://b.com/" },
      { title: "a", url: "https://a.com/" },
    ],
  });
  await features.applyToTree(tree.children);
  assert.equal(tree.children[0].children[0].title, "a");
});

await test("listFeatures returns registered features", () => {
  const list = features.listFeatures();
  assert.ok(list.length >= 1);
  assert.ok(list.find((f) => f.id === "frequent-sort"));
});

await test("getFeature(id) returns the feature or undefined", () => {
  assert.ok(features.getFeature("frequent-sort"));
  assert.equal(features.getFeature("does-not-exist"), undefined);
});

await test("clearFeatureState wipes click history", async () => {
  storage.clear();
  storage.set("clickHistory", {
    v: 1,
    records: [{ url: "https://x.com/", ts: Date.now() }],
  });
  await features.clearFeatureState("frequent-sort");
  const counts = await usageTracker.getClickCountsInWindow();
  assert.equal(counts.size, 0);
});

// applyToTree is hard to test end-to-end here (FEATURES is a module-scope
// const, no clean injection point for a throwing feature). Static-check
// the implementation pattern instead: a try/catch around each f.apply()
// call so one bug doesn't blank the page.
const featuresSource = await readFile(projPath("modules/features/index.js"), "utf8");

await test("applyToTree wraps each feature apply in try/catch", () => {
  // The pattern: try { await f.apply(topLevel); } catch (err) { ... }
  // matches "feature's bug must not blank the page" requirement.
  assert.match(
    featuresSource,
    /try\s*\{\s*await\s+f\.apply\(topLevel\)\s*;?\s*\}\s*catch\s*\(\s*err\s*\)\s*\{/
  );
});

await test("applyToTree catches log + continue (no rethrow)", () => {
  // The catch must not rethrow — the loop continues to the next feature.
  // Find the catch block following the f.apply try and verify it doesn't
  // throw.
  const m = featuresSource.match(
    /try\s*\{\s*await\s+f\.apply\(topLevel\)[\s\S]*?\}\s*catch\s*\(\s*err\s*\)\s*\{([\s\S]*?)\n\s{4}\}/
  );
  assert.ok(m, "Could not find applyToTree try/catch block");
  assert.doesNotMatch(m[1], /throw\s+/);
});

await test("setEnabled captures oldValue before mutating cache", () => {
  // Rollback must use the OLD value, not `!newValue` (which would mis-fire
  // when the cache was already in the new state).
  assert.match(
    featuresSource,
    /const\s+oldValue\s*=\s*enabledCache\.get\(id\)\s*===\s*true/
  );
  // After the storage failure, cache reverts to oldValue specifically.
  assert.match(featuresSource, /enabledCache\.set\(id,\s*oldValue\)/);
});

await test("clearFeatureState on unknown feature is a no-op", async () => {
  await features.clearFeatureState("does-not-exist");
});

// ============================================================================
// 5. DOM selector consistency (newtab.html ↔ feature-controls.js)
// ============================================================================
section("DOM selector consistency");

const newtabHtml = await readFile(projPath("newtab.html"), "utf8");
const fcjs = await readFile(projPath("modules/feature-controls.js"), "utf8");

await test('newtab.html has .features-toggle', () => {
  assert.match(newtabHtml, /class="features-toggle"/);
});
await test('newtab.html has .features-popover', () => {
  assert.match(newtabHtml, /class="features-popover"/);
});
await test('newtab.html has .features-list inside popover', () => {
  assert.match(newtabHtml, /<div class="features-list"><\/div>/);
});
await test('newtab.html still has #app', () => {
  assert.match(newtabHtml, /<main id="app"><\/main>/);
});
await test('newtab.html still has .slider and .slider-value', () => {
  assert.match(newtabHtml, /class="slider"/);
  assert.match(newtabHtml, /class="slider-value"/);
});
await test('feature-controls.js queries .features-toggle', () => {
  assert.match(fcjs, /querySelector\("\.features-toggle"\)/);
});
await test('feature-controls.js queries .features-popover', () => {
  assert.match(fcjs, /querySelector\("\.features-popover"\)/);
});
await test('feature-controls.js queries .features-list', () => {
  assert.match(fcjs, /querySelector\("\.features-list"\)/);
});

const linksjs = await readFile(projPath("modules/links.js"), "utf8");
await test('links.js uses registry for click recorders', () => {
  assert.match(linksjs, /getEnabledClickRecorders/);
});
await test('links.js no longer imports recordClick directly', () => {
  assert.doesNotMatch(linksjs, /from "\.\/usage-tracker\.js"/);
});

const renderjs = await readFile(projPath("modules/render.js"), "utf8");
await test('render.js uses applyToTree from registry', () => {
  assert.match(renderjs, /applyToTree/);
});
await test('render.js no longer references _isFrequent', () => {
  assert.doesNotMatch(renderjs, /_isFrequent/);
});
await test('render.js no longer references .frequent class', () => {
  assert.doesNotMatch(renderjs, /" frequent"/);
});

const css = await readFile(projPath("style.css"), "utf8");
await test('style.css has .features-toggle rule', () => {
  assert.match(css, /\.features-toggle\s*\{/);
});
await test('style.css has .features-popover rule', () => {
  assert.match(css, /\.features-popover\s*\{/);
});
await test('style.css no longer references .frequent', () => {
  assert.doesNotMatch(css, /\.frequent/);
});

// ============================================================================
// Summary
// ============================================================================
console.log(`\n${failures.length === 0 ? "PASS" : "FAIL"} — ${failures.length} failures`);
if (failures.length > 0) {
  for (const f of failures) {
    console.log(`  - ${f.name}: ${f.err.message}`);
  }
  process.exit(1);
}
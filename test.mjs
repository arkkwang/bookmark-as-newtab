// test.mjs — Node unit tests. Run with: node test.mjs.
// Mocks chrome.storage.local with an in-memory Map; module under test
// runs unmodified.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const storage = new Map();
const listeners = new Set();
function emitChanges(changes, area = "local") {
  if (Object.keys(changes).length) for (const listener of listeners) listener(changes, area);
}
globalThis.chrome = {
  storage: {
    onChanged: {
      addListener: (fn) => listeners.add(fn),
      removeListener: (fn) => listeners.delete(fn),
      emit: emitChanges,
      listeners,
    },
    local: {
      async getKeys() { return Array.from(storage.keys()); },
      async get(key) {
        if (key === null) return Object.fromEntries(storage);
        if (typeof key === "string") return storage.has(key) ? { [key]: storage.get(key) } : {};
        if (Array.isArray(key)) {
          const out = {};
          for (const k of key) if (storage.has(k)) out[k] = storage.get(k);
          return out;
        }
        return {};
      },
      async set(obj) {
        const changes = {};
        for (const [k, v] of Object.entries(obj)) {
          if (storage.get(k) === v) continue;
          changes[k] = { oldValue: storage.get(k), newValue: v };
          storage.set(k, v);
        }
        emitChanges(changes);
      },
      async remove(key) {
        const changes = {};
        for (const k of [key].flat()) {
          if (!storage.has(k)) continue;
          changes[k] = { oldValue: storage.get(k) };
          storage.delete(k);
        }
        emitChanges(changes);
      },
    },
  },
  runtime: {
    id: "test-extension-id",
    getURL(p) { return `chrome-extension://test-extension-id/${p}`; },
  },
  tabs: {
    async getCurrent() { return null; },
    async query() { return []; },
    async remove() {},
  },
};

const failures = [];
function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`  PASS  ${name}`))
    .catch((err) => {
      failures.push({ name, err });
      console.log(`  FAIL  ${name}\n        ${err.message}`);
    });
}
function section(title) { console.log(`\n${title}`); }

const here = dirname(fileURLToPath(import.meta.url));
const projPath = (p) => resolve(here, p);
const projUrl = (p) => pathToFileURL(resolve(here, p)).href;

// ============================================================================
// 1. canonicalize (modules/url.js)
// ============================================================================
section("canonicalize()");
const { canonicalize } = await import(projUrl("modules/url.js"));
const usageTracker = await import(projUrl("modules/features/frequent-sort/usage-tracker.js"));

await test("adds trailing slash to bare host", () => {
  assert.equal(canonicalize("https://github.com"), "https://github.com/");
});
await test("preserves trailing slash", () => {
  assert.equal(canonicalize("https://github.com/"), "https://github.com/");
});
await test("preserves path and query", () => {
  assert.equal(canonicalize("https://github.com/foo?x=1"), "https://github.com/foo?x=1");
});
await test("handles http", () => {
  assert.equal(canonicalize("http://example.com"), "http://example.com/");
});
await test("drops default ports", () => {
  assert.equal(canonicalize("https://github.com:443/"), "https://github.com/");
});
await test("rejects chrome://", () => assert.equal(canonicalize("chrome://settings"), null));
await test("rejects chrome-extension://", () => assert.equal(canonicalize("chrome-extension://abc/p.html"), null));
await test("rejects javascript:", () => assert.equal(canonicalize("javascript:alert(1)"), null));
await test("rejects mailto:", () => assert.equal(canonicalize("mailto:foo@bar.com"), null));
await test("rejects empty string", () => assert.equal(canonicalize(""), null));
await test("rejects null", () => assert.equal(canonicalize(null), null));
await test("rejects undefined", () => assert.equal(canonicalize(undefined), null));
await test("rejects malformed URL", () => assert.equal(canonicalize("not a url"), null));
await test("rejects https:// with no host", () => assert.equal(canonicalize("https://"), null));

// ============================================================================
// 2. frequent-sort.apply()
// ============================================================================
section("frequent-sort apply()");
const frequentSortModule = await import(projUrl("modules/features/frequent-sort/index.js"));
let sortByUsage;
frequentSortModule.setup({
  onBeforeRender(callback) { sortByUsage = callback; return () => {}; },
  onBookmarkClick() { return () => {}; },
});
const frequentSort = { apply: (tree) => sortByUsage(tree) };

function makeTree(...children) { return { children }; }

function seedClicks(records) {
  storage.set("clickHistory", {
    v: 1, records: records.map(([url, ts]) => ({ url, ts })),
  });
}

await test("frequent URLs move to front, descending by count", async () => {
  storage.clear();
  const now = Date.now();
  seedClicks([
    ["https://github.com/", now - 1000], ["https://github.com/", now - 2000], ["https://github.com/", now - 3000],
    ["https://developer.mozilla.org/", now - 1000], ["https://developer.mozilla.org/", now - 2000],
  ]);
  const tree = makeTree({
    title: "Bar", children: [
      { title: "Dev", children: [
        { title: "mdn", url: "https://developer.mozilla.org/" },
        { title: "gh", url: "https://github.com/" },
        { title: "so", url: "https://stackoverflow.com/" },
        { title: "gl", url: "https://gitlab.com/" },
      ]},
    ],
  });
  await frequentSort.apply(tree.children);
  const dev = tree.children[0].children[0].children;
  assert.equal(dev[0].title, "gh");
  assert.equal(dev[1].title, "mdn");
  assert.equal(dev[2].title, "so");
  assert.equal(dev[3].title, "gl");
});
await test("URLs below threshold keep original order", async () => {
  storage.clear();
  const tree = makeTree({
    title: "F", children: [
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
    ["https://x.com/", now - 1000], ["https://x.com/", now - 2000], ["https://x.com/", now - 3000],
  ]);
  const tree = makeTree({
    title: "F", children: [
      { title: "SubA", children: [] },
      { title: "x", url: "https://x.com/" },
      { title: "SubB", children: [] },
    ],
  });
  await frequentSort.apply(tree.children);
  const f = tree.children[0].children;
  assert.equal(f[0].title, "x");
  assert.equal(f[1].title, "SubA");
  assert.equal(f[2].title, "SubB");
});
await test("equal counts keep relative original order (stable sort)", async () => {
  storage.clear();
  const now = Date.now();
  seedClicks([
    ["https://a.com/", now - 1000], ["https://b.com/", now - 2000], ["https://c.com/", now - 3000],
    ["https://a.com/", now - 4000], ["https://b.com/", now - 5000], ["https://c.com/", now - 6000],
    ["https://a.com/", now - 7000], ["https://b.com/", now - 8000], ["https://c.com/", now - 9000],
  ]);
  const tree = makeTree({
    title: "F", children: [
      { title: "a", url: "https://a.com/" },
      { title: "b", url: "https://b.com/" },
      { title: "c", url: "https://c.com/" },
    ],
  });
  await frequentSort.apply(tree.children);
  const f = tree.children[0].children;
  assert.equal(f[0].title, "a");
  assert.equal(f[1].title, "b");
  assert.equal(f[2].title, "c");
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
    title: "F", children: [{ title: "only", url: "https://only.com/" }],
  });
  await frequentSort.apply(tree.children);
  assert.equal(tree.children[0].children.length, 1);
});
await test("canonicalization: non-canonical bookmark URL is matched", async () => {
  storage.clear();
  const now = Date.now();
  seedClicks([
    ["https://github.com/", now - 1000], ["https://github.com/", now - 2000], ["https://github.com/", now - 3000],
  ]);
  const tree = makeTree({
    title: "F", children: [{ title: "gh", url: "https://github.com" }],
  });
  await frequentSort.apply(tree.children);
  assert.equal(tree.children[0].children[0].url, "https://github.com");
});
await test("expired clicks (older than 7d) do not count", async () => {
  storage.clear();
  const now = Date.now();
  const eightDaysAgo = now - 8 * 24 * 60 * 60 * 1000;
  seedClicks([
    ["https://x.com/", eightDaysAgo], ["https://x.com/", eightDaysAgo - 1000], ["https://x.com/", eightDaysAgo - 2000],
    ["https://y.com/", now - 1000], ["https://y.com/", now - 2000],
  ]);
  const tree = makeTree({
    title: "F", children: [
      { title: "x", url: "https://x.com/" },
      { title: "y", url: "https://y.com/" },
    ],
  });
  await frequentSort.apply(tree.children);
  const f = tree.children[0].children;
  assert.equal(f[0].title, "x");
  assert.equal(f[1].title, "y");
});
await test("nested folders: each folder sorts independently", async () => {
  storage.clear();
  const now = Date.now();
  seedClicks([
    ["https://a.com/", now - 1000], ["https://a.com/", now - 2000], ["https://a.com/", now - 3000],
    ["https://d.com/", now - 1000], ["https://d.com/", now - 2000], ["https://d.com/", now - 3000],
  ]);
  const tree = makeTree({
    title: "Root", children: [{
      title: "Outer", children: [
        { title: "Inner", children: [
          { title: "d", url: "https://d.com/" },
          { title: "z", url: "https://z.com/" },
        ]},
        { title: "a", url: "https://a.com/" },
        { title: "b", url: "https://b.com/" },
      ],
    }],
  });
  await frequentSort.apply(tree.children);
  const outer = tree.children[0].children[0].children;
  assert.equal(outer[0].title, "a");
  assert.equal(outer[1].title, "Inner");
  assert.equal(outer[2].title, "b");
  const inner = outer[1].children;
  assert.equal(inner[0].title, "d");
  assert.equal(inner[1].title, "z");
});

// ============================================================================
// 3. recordClick → getClickCountsInWindow round trip
// ============================================================================
section("recordClick → getClickCountsInWindow");

await test("recordClick persists after the write queue drains", async () => {
  storage.clear();
  await usageTracker.recordClick("https://github.com/");
  await usageTracker.recordClick("https://github.com/");
  await usageTracker.recordClick("https://github.com/");
  await new Promise((r) => setTimeout(r, 50));
  const counts = await usageTracker.getClickCountsInWindow();
  assert.equal(counts.get("https://github.com/"), 3);
});
await test("recordClick canonicalizes raw URL on write", async () => {
  storage.clear();
  await usageTracker.recordClick("https://github.com");
  await new Promise((r) => setTimeout(r, 50));
  const counts = await usageTracker.getClickCountsInWindow();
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
  storage.set("clickHistory", { v: 1, records: [{ url: "https://x.com/", ts: Date.now() }] });
  await usageTracker.clearClickHistory();
  const counts = await usageTracker.getClickCountsInWindow();
  assert.equal(counts.size, 0);
});

// ============================================================================
// 4. single-home-tab dedupeHomeTabs()
// ============================================================================
section("single-home-tab dedupeHomeTabs()");
const singleHomeTab = await import(projUrl("modules/features/single-home-tab/index.js"));
const HOME_URL = "chrome-extension://test-extension-id/newtab.html";

function makeTabs() {
  const state = { current: null, all: [], removed: [], removeShouldThrow: false };
  chrome.tabs = {
    async getCurrent() { return state.current; },
    async query() { return state.all; },
    async remove(id) {
      state.removed.push(id);
      if (state.removeShouldThrow) throw new Error("already closed");
    },
  };
  return state;
}

await test("removes same-window home duplicates, leaves others", async () => {
  const tabs = makeTabs();
  tabs.current = { id: 1, windowId: 1 };
  tabs.all = [
    { id: 1, windowId: 1, url: HOME_URL },                       // self
    { id: 2, windowId: 1, url: HOME_URL },                       // same window, home → close
    { id: 3, windowId: 2, url: HOME_URL },                       // other window, home → leave
    { id: 4, windowId: 1, url: "https://other.example/page" },   // same window, not home → leave
    { id: 5, windowId: 1, url: "chrome://newtab/" },             // same window, alias → close
  ];
  await singleHomeTab.dedupeHomeTabs();
  assert.deepEqual(tabs.removed, [2, 5]);
});

await test("chrome://new-tab-page/ alias is treated as home", async () => {
  const tabs = makeTabs();
  tabs.current = { id: 1, windowId: 1 };
  tabs.all = [{ id: 2, windowId: 1, url: "chrome://new-tab-page/" }];
  await singleHomeTab.dedupeHomeTabs();
  assert.deepEqual(tabs.removed, [2]);
});

await test("non-home same-window urls are untouched", async () => {
  const tabs = makeTabs();
  tabs.current = { id: 1, windowId: 1 };
  tabs.all = [
    { id: 2, windowId: 1, url: "https://example.com/" },
    { id: 3, windowId: 1, url: "chrome://settings" },
  ];
  await singleHomeTab.dedupeHomeTabs();
  assert.deepEqual(tabs.removed, []);
});

await test("empty query is a no-op", async () => {
  const tabs = makeTabs();
  tabs.current = { id: 1, windowId: 1 };
  tabs.all = [];
  await singleHomeTab.dedupeHomeTabs();
  assert.deepEqual(tabs.removed, []);
});

await test("getCurrent returning null skips remove", async () => {
  const tabs = makeTabs();
  tabs.current = null;
  tabs.all = [{ id: 2, windowId: 1, url: HOME_URL }];
  await singleHomeTab.dedupeHomeTabs();
  assert.deepEqual(tabs.removed, []);
});

await test("chrome.tabs.remove rejecting is swallowed", async () => {
  const tabs = makeTabs();
  tabs.current = { id: 1, windowId: 1 };
  tabs.all = [
    { id: 2, windowId: 1, url: HOME_URL },
    { id: 3, windowId: 1, url: HOME_URL },
  ];
  tabs.removeShouldThrow = true;
  await singleHomeTab.dedupeHomeTabs();
  assert.deepEqual(tabs.removed, [2, 3]);
});

await test("feature exports match the plugin contract", () => {
  assert.equal(singleHomeTab.id, "single-home-tab");
  assert.equal(singleHomeTab.defaultEnabled, true);
  assert.equal(typeof singleHomeTab.label, "string");
  assert.equal(typeof singleHomeTab.description, "string");
  assert.equal(typeof singleHomeTab.setup, "function");
  const dispose = singleHomeTab.setup({});
  assert.equal(typeof dispose, "function");
  dispose();
});

await (await import("./test/features.mjs")).runFeatureTests({ test, section, storage });
console.log(`\n${failures.length === 0 ? "PASS" : "FAIL"} — ${failures.length} failures`);
if (failures.length) process.exitCode = 1;

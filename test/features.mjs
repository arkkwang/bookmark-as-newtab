import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createFeatureRuntime } from "../modules/features/runtime.js";
import * as config from "../modules/config.js";
import * as collapse from "../modules/features/folder-collapse/index.js";
import * as search from "../modules/features/search/index.js";
import { quickSelect, keyboardSwitch } from "../modules/features/search/options.js";
import * as frequentSort from "../modules/features/frequent-sort/index.js";
import * as tracker from "../modules/features/frequent-sort/usage-tracker.js";
import { makeQuery, indexItems, findMatches } from "../modules/features/search/match.js";
import { render } from "../modules/render.js";
import { createBookmarkView } from "../modules/bookmark-view.js";
import { setupLinkInterceptor } from "../modules/links.js";

// Small DOM double; production render/search run unmodified against it.
class Element {
  constructor(tag = "div") {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.listeners = new Map();
    this.attrs = {};
    this.className = "";
    this.value = "";
    this.ownText = "";
    this.classList = {
      add: (name) => { if (!this.classList.contains(name)) this.className += ` ${name}`; },
      remove: (name) => { this.className = this.className.split(/\s+/).filter((c) => c !== name).join(" "); },
      contains: (name) => this.className.split(/\s+/).includes(name),
    };
  }
  get firstElementChild() { return this.children[0]; }
  replaceWith(child) {
    child.remove();
    child.parent = this.parent;
    this.parent.children[this.parent.children.indexOf(this)] = child;
    this.parent = null;
  }
  get textContent() { return this.ownText + this.children.map((child) => child.textContent).join(""); }
  set textContent(text) { this.replaceChildren(); this.ownText = text; }
  appendChild(child) { child.remove(); child.parent = this; this.children.push(child); return child; }
  remove() {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  replaceChildren(...children) {
    for (const child of [...this.children]) child.remove();
    this.ownText = "";
    for (const child of children) this.appendChild(child);
  }
  setAttribute(name, value) { this.attrs[name] = value; }
  getAttribute(name) { return this.attrs[name] ?? this[name] ?? null; }
  addEventListener(name, callback, { signal } = {}) {
    signal?.addEventListener("abort", () => this.removeEventListener(name, callback));
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name).add(callback);
  }
  removeEventListener(name, callback) { this.listeners.get(name)?.delete(callback); }
  emit(type, event = {}) {
    for (const callback of [...(this.listeners.get(type) || [])]) callback({ type, target: this, ...event });
  }
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  closest(selector) {
    if (selector === "a.bookmark") return this.tagName === "A" && this.classList.contains("bookmark") ? this : this.parent?.closest(selector) || null;
    if (["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "LABEL"].includes(this.tagName)) return this;
    return this.parent?.closest(selector) || null;
  }
  focus() { document.activeElement = this; }
  select() { this.selectionStart = 0; this.selectionEnd = this.value.length; }
  click() { this.clickCount = (this.clickCount || 0) + 1; }
  scrollIntoView() { this.scrolled = true; }
}

const sleep = (ms = 100) => new Promise((resolve) => setTimeout(resolve, ms));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function installDOM() {
  globalThis.document = Object.assign(new Element("document"), {
    head: new Element("head"),
    createElement: (tag) => new Element(tag),
    createElementNS: (_, tag) => new Element(tag),
    createTextNode: (text) => { const node = new Element("#text"); node.textContent = text; return node; },
    getSelection: () => "",
  });
  chrome.runtime = { id: "test" };
  const controlsElement = new Element();
  const controlsSlot = new Element();
  controlsElement.appendChild(controlsSlot);
  return { controlsElement, controlsSlot };
}
const seed = () => [{ title: "书签栏", children: [
  { id: "folder", title: "工具", children: [
    { id: "mic", title: "麦克风测试", url: "https://audio.test/" },
    { id: "book", title: "微信读书", url: "https://books.test/" },
    { id: "git", title: "GitHub", url: "https://github.com/" },
  ] },
] }];
function flatten(nodes) { return nodes.flatMap((node) => [node, ...flatten(node.children || [])]); }
function ranked(nodes, value, composing = false) {
  return findMatches(indexItems(nodes.map((node) => ({ node }))), makeQuery(value, composing));
}
async function type(input, value, composing = false) {
  input.value = value;
  input.emit("input", { isComposing: composing });
  await sleep();
}

export async function runFeatureTests({ test, section, storage }) {
  section("search matching (pure, no bookmark annotations)");
  await test("combined score favors continuous hits over scattered full subsequences", () => {
    const nodes = [...Array.from({ length: 6 }, (_, id) => ({ id, title: "m-x-i-x-n-x-i" })), { id: "target", title: "MiniMax" }];
    const results = ranked(nodes, "mini");
    assert.equal(results[0].item.node.id, "target");
    assert.equal(results[0].score, 12);
    assert.equal(results[1].score, 6);
    assert.equal(results.length, 5);
  });
  await test("initials and repeated pinyin support abbreviation followed by full syllables", () => {
    const nodes = [{ title: "阿波次" }];
    assert.equal(ranked(nodes, "abc")[0].score, 9);
    assert.equal(ranked(nodes, "abci")[0].score, 10);
    assert.equal(ranked(nodes, "aboci")[0].score, 15);
  });
  await test("Chinese, mixed input, case and homophones normalize consistently", () => {
    const nodes = [...flatten(seed()), { title: "公司" }, { title: "公私" }];
    for (const [input, expected] of [["MAI克风", "maikefeng"], ["wx读书", "wxdushu"], ["输入", "shuru"], ["GITHUB", "github"]]) {
      assert.equal(makeQuery(input).phonetic, expected);
      assert.deepEqual(ranked(nodes, input).map((r) => [r.item.node, r.score]), ranked(nodes, expected).map((r) => [r.item.node, r.score]));
    }
    assert.equal(makeQuery("公司").phonetic, makeQuery("公私").phonetic);
  });
  await test("IME separators are removed only during composition", () => {
    for (const value of ["SHU'RU", "Shu’Ru", "shu ru", "shu,ru"]) assert.equal(makeQuery(value, true).phonetic, "shuru");
    assert.equal(makeQuery("O'REILLY").phonetic, "o'reilly");
    assert.equal(makeQuery("https://x.test/a?b=1").phonetic, "https://x.test/a?b=1");
    assert.equal(makeQuery("hello world").phonetic, "hello world");
  });
  await test("top five ties are stable, added input promotes target without mutating metadata", () => {
    const nodes = Array.from({ length: 8 }, (_, id) => ({ id, title: `麦克风${id}` }));
    const before = structuredClone(nodes);
    assert.deepEqual(ranked(nodes, "mkf").map((r) => r.item.node.id), [0, 1, 2, 3, 4]);
    assert.equal(ranked(nodes, "mkf7")[0].item.node.id, 7);
    assert.deepEqual(nodes, before);
  });
  await test("folder labels, URLs, empty query and missing matches work", () => {
    assert.equal(ranked([{ title: "麦克风", children: [] }], "mkf")[0].score, 9);
    assert.equal(ranked([{ title: "未命名", url: "https://AUDIO.test/" }], "audio.test")[0].score, 30);
    assert.deepEqual(ranked(flatten(seed()), "   "), []);
    assert.deepEqual(ranked(flatten(seed()), "☃"), []);
    assert.deepEqual(ranked([{ title: "🎤麦克风测试" }], "麦克风")[0].range, [2, 5]);
    assert.equal(ranked([{ title: "GitHub" }], "gith☃b")[0].score, 13);
  });

  section("feature lifecycle and rendering boundaries");
  await test("visibility combines independent declarations before notifying consumers and rejects stale writes", async () => {
    storage.clear();
    const views = [], writers = new Map();
    const consumer = {
      id: "consumer", defaultEnabled: true,
      setup: ({ onVisibleItems }) => onVisibleItems((items) => views.push(items.map(({ node }) => node.id))),
    };
    const producer = (id, indices) => ({
      id, defaultEnabled: true,
      setup: ({ onAfterRender }) => onAfterRender((items, setHiddenItems) => {
        writers.set(id, setHiddenItems);
        setHiddenItems(indices.map((i) => items[i]).filter(Boolean));
      }),
    });
    // Register the consumer first. It must never receive a partially filtered view.
    const runtime = createFeatureRuntime([consumer, producer("a", [0, 1]), producer("b", [1])]);
    await runtime.init(installDOM());
    const makeItems = () => [0, 1, 2].map((id) => ({ node: { id }, element: new Element() }));
    const items = makeItems();
    try {
      runtime.afterRender(items);
      assert.deepEqual(views, [[2]]);
      const stale = writers.get("a");
      stale([items[0]]);
      assert.equal(views.length, 1, "overlapping declarations still hide item 1");
      assert.equal(await runtime.setEnabled("a", false), false);
      stale(items);
      assert.deepEqual(views, [[2], [0, 2]]);
      assert.equal(items[1].element.hidden, true);
      const oldView = writers.get("b");
      const next = makeItems();
      runtime.afterRender(next);
      oldView([]);
      assert.equal(next[1].element.hidden, true);
      await runtime.setEnabled("consumer", false);
      writers.get("b")([]);
      assert.equal(views.length, 3);
      await runtime.setEnabled("consumer", true);
      assert.deepEqual(views.at(-1), [0, 1, 2]);
      writers.get("b")(next);
      assert.deepEqual(views.at(-1), []);
      await runtime.dispose();
      assert.ok(next.every(({ element }) => !element.hidden));
    } finally { await runtime.dispose(); }
  });
  await test("search follows any visible view without rereading or replacing bookmarks", async () => {
    storage.clear();
    const host = installDOM();
    let hide;
    const filter = { id: "filter", defaultEnabled: true, setup: ({ onAfterRender }) =>
      onAfterRender((items, setHiddenItems) => { hide = setHiddenItems; }) };
    const runtime = createFeatureRuntime([search, filter]);
    await runtime.init(host);
    try {
      const items = render(new Element(), seed());
      runtime.afterRender(items);
      const input = descendants(host.controlsSlot).find((el) => el.tagName === "INPUT");
      const git = items.at(-1);
      await type(input, "github");
      assert.ok(git.element.classList.contains("tile-search-selected"));
      hide([git]);
      assert.ok(!git.element.classList.contains("tile-search-hit"));
      assert.ok(!git.element.classList.contains("tile-search-selected"));
      await runtime.setEnabled(filter.id, false);
      assert.ok(git.element.classList.contains("tile-search-selected"));
      assert.equal(input.value, "github");
    } finally { await runtime.dispose(); }
  });
  await test("config filters local changes by prefix, batches deletes and unsubscribes", async () => {
    storage.clear();
    const batches = [];
    const stop = config.subscribe("demo.", (changes) => batches.push(changes));
    const { local, onChanged } = chrome.storage;
    const getKeys = local.getKeys;
    try {
      await config.set("other", true);
      onChanged.emit({ "demo.a": { newValue: 0 } }, "sync");
      assert.equal(batches.length, 0);
      await config.set("demo.a", false);
      assert.equal(await config.get("demo.a"), false);
      await local.set({ "demo.b": 1, other: false });
      assert.deepEqual(batches[1].map(([key]) => key), ["demo.b"]);
      local.getKeys = undefined;
      const keys = await config.keys("demo.");
      assert.deepEqual(keys, ["demo.a", "demo.b"]);
      await config.remove(keys);
      assert.deepEqual(batches[2].map(([key]) => key), keys);
    } finally { local.getKeys = getKeys; stop(); }
    await config.set("demo.a", 1);
    assert.equal(batches.length, 3);
  });
  await test("folder setup observes changes during the initial read and releases subscriptions", async () => {
    storage.clear();
    const { local, onChanged } = chrome.storage;
    const initial = onChanged.listeners.size;
    const getKeys = local.getKeys;
    const snapshot = deferred();
    const runtime = createFeatureRuntime([collapse]);
    const host = installDOM();
    const started = deferred();
    try {
      local.getKeys = () => { started.resolve(); return snapshot.promise; };
      const ready = runtime.init(host);
      await started.promise;
      onChanged.emit({ "folder.collapsed.folder": { oldValue: true }, "folder.collapsed.other": { newValue: true } });
      snapshot.resolve(["folder.collapsed.folder"]);
      await ready;
      const tree = seed();
      tree[0].children.push({ id: "other", children: [] });
      const items = render(new Element(), tree);
      runtime.afterRender(items);
      assert.equal(items[2].element.hidden, false);
      assert.equal(items.at(-1).element.firstElementChild.getAttribute("aria-expanded"), "false");
      await runtime.setEnabled(collapse.id, false);
      assert.equal(onChanged.listeners.size, initial);
      local.getKeys = async () => { throw new Error("read failed"); };
      await assert.rejects(runtime.setEnabled(collapse.id, true), /read failed/);
      assert.equal(onChanged.listeners.size, initial);
    } finally { local.getKeys = getKeys; await runtime.dispose(); }
  });
  await test("parent reset removes descendant keys even before another window's change arrives", async () => {
    storage.clear();
    const runtime = createFeatureRuntime([collapse]);
    await runtime.init(installDOM());
    try {
      const tree = seed();
      tree[0].children[0].children = [{ id: "sub", children: [{ id: "deep", children: [] }] }];
      const items = render(new Element(), tree);
      runtime.afterRender(items);
      for (const action of ["collapse", "expand"]) {
        // Persisted elsewhere, not yet in this window's event stream.
        storage.set("folder.collapsed.deep", true);
        storage.set("folder.collapsed.sub", true);
        items[1].element.firstElementChild.emit("click");
        assert.equal(storage.has("folder.collapsed.deep"), false, action);
        assert.equal(storage.has("folder.collapsed.sub"), false, action);
      }
    } finally { await runtime.dispose(); }
  });
  await test("parent toggles reset all descendant folds, preserving sibling state across reloads", async () => {
    storage.clear();
    const host = installDOM();
    const tree = seed();
    const folder = tree[0].children[0];
    const deep = { id: "deep", title: "三级", children: [folder.children.pop()] };
    folder.children.unshift({ id: "child", title: "工具", children: [deep] });
    tree[0].children.push({ id: "other", title: "工具", children: [] });
    const runtime = createFeatureRuntime([collapse]);
    const root = new Element();
    const mount = () => {
      const items = render(root, tree);
      runtime.afterRender(items);
      return items;
    };
    await runtime.init(host);
    try {
      const [, parent, child, nested, link, , , sibling] = mount();
      const button = (item) => item.element.firstElementChild;
      button(sibling).emit("click");
      button(nested).emit("click");
      assert.equal(link.element.hidden, true);
      button(parent).emit("click");
      assert.equal(button(nested).getAttribute("aria-expanded"), "true");
      button(parent).emit("click");
      assert.equal(link.element.hidden, false);
      button(child).emit("click");
      button(parent).emit("click");
      assert.equal(storage.has("folder.collapsed.child"), false);
      assert.equal(storage.has("folder.collapsed.deep"), false);
      const stale = button(parent);
      assert.equal(await runtime.setEnabled(collapse.id, false), false);
      assert.equal(storage.get("feature.folder-collapse.enabled"), false);
      assert.equal(button(parent).tagName, "SVG");
      assert.equal(link.element.hidden, false);
      stale.emit("click");
      assert.equal(storage.get("folder.collapsed.folder"), true);
      assert.equal(await runtime.setEnabled(collapse.id, true), false);
      assert.equal(link.element.hidden, true);
      button(parent).emit("click");
      assert.equal(link.element.hidden, false);
      const next = mount();
      assert.equal(button(next.at(-1)).getAttribute("aria-expanded"), "false");
      assert.equal(button(next[2]).getAttribute("aria-expanded"), "true");
      assert.equal(next[4].element.hidden, false);
    } finally { await runtime.dispose(); }
  });
  await test("folder reset clears only fold state, even when disabled", async () => {
    storage.clear();
    storage.set("folder.collapsed.folder", true);
    storage.set("folder.collapsed.deleted", true);
    storage.set("manualColumnCount", 6);
    const runtime = createFeatureRuntime([collapse]);
    await runtime.init(installDOM());
    try {
      const items = render(new Element(), seed());
      runtime.afterRender(items);
      const button = items[1].element.firstElementChild;
      assert.equal(items[2].element.hidden, true);
      assert.equal(await runtime.clearFeatureState(collapse.id), false);
      assert.equal(items[2].element.hidden, false);
      assert.equal(button.getAttribute("aria-expanded"), "true");
      assert.equal(storage.has("folder.collapsed.deleted"), false);
      button.emit("click");
      await runtime.setEnabled(collapse.id, false);
      await runtime.clearFeatureState(collapse.id);
      assert.equal(storage.has("folder.collapsed.folder"), false);
      assert.equal(storage.get("feature.folder-collapse.enabled"), false);
      assert.equal(storage.get("manualColumnCount"), 6);
      await runtime.setEnabled(collapse.id, true);
      assert.equal(items[2].element.hidden, false);
    } finally { await runtime.dispose(); }
  });
  await test("quick selection skips folders, switches, opens fresh results and obeys saved toggles", async () => {
    storage.clear();
    const host = installDOM();
    const runtime = createFeatureRuntime([search]);
    const root = new Element("main");
    const press = (key, overrides = {}) => {
      let prevented = false;
      document.emit("keydown", { key, preventDefault() { prevented = true; }, ...overrides });
      return prevented;
    };
    const selected = () => descendants(root).filter((el) => el.classList.contains("tile-search-selected"));
    try {
      await runtime.init(host);
      assert.deepEqual(runtime.listFeatures().map((feature) => feature.id), ["search"], "search settings are not registered as separate features");
      runtime.afterRender(render(root, [{ title: "栏", children: [
        ...Array.from({ length: 6 }, (_, i) => ({ title: "github", children: [{ id: `b${i}`, title: `github${i}`, url: `https://github${i}.test/` }] })),
        { title: "工具", children: [{ id: "other", title: "zzzz", url: "https://zzzz.test/" }] },
      ] }]));
      const input = descendants(host.controlsSlot).find((el) => el.tagName === "INPUT");
      await type(input, "github");
      const links = descendants(root).filter((el) => el.tagName === "A");
      assert.equal(links.filter((el) => el.classList.contains("tile-search-hit")).length, 5, "folders cannot displace bookmark candidates");
      assert.deepEqual(selected(), [links[0]]);
      assert.equal(press("Tab", { shiftKey: true }), true);
      assert.deepEqual(selected(), [links[4]]);
      assert.equal(links[4].scrolled, true);
      press("Tab");
      assert.deepEqual(selected(), [links[0]]);
      press("Tab");
      press("Enter");
      assert.equal(links[1].clickCount, 1);
      press("Enter", { repeat: true });
      assert.equal(links[1].clickCount, 1);
      assert.equal(press("ArrowDown"), false);
      assert.equal(press("Tab", { ctrlKey: true }), false);
      assert.equal(press("Escape"), true);
      assert.equal(input.value, "");
      assert.equal(press("Tab"), false);
      assert.equal(press("Tab", { shiftKey: true }), false);
      input.value = "zzzz"; input.emit("input");
      press("Enter");
      assert.equal(links[6].clickCount, 1, "Enter flushes pending query");
      input.emit("compositionstart");
      await type(input, "git'hub", true);
      assert.deepEqual(selected(), [links[0]], "IME pre-edit still previews the best bookmark");
      const hint = descendants(host.controlsSlot).find((el) => el.className === "search-hint");
      assert.match(hint.textContent, /确认文字后/);
      assert.equal(press("Enter"), false);
      assert.equal(press("Tab"), false);
      assert.equal(press("Tab", { shiftKey: true }), false);
      assert.equal(links[0].clickCount, undefined, "IME confirmation must not open the preview");
      assert.equal(links[6].clickCount, 1);
      input.value = "github";
      input.emit("compositionend");
      assert.equal(press("Enter", { keyCode: 229 }), false);
      assert.equal(press("Enter"), true, "a separate Enter opens the committed best result");
      assert.equal(links[0].clickCount, 1);
      await type(input, "github");
      await runtime.setEnabled(keyboardSwitch.id, false);
      assert.equal(press("Tab"), false);
      assert.equal(press("Tab", { shiftKey: true }), false);
      assert.equal(press("Enter"), true);
      assert.equal(storage.get(`feature.${keyboardSwitch.id}.enabled`), false);
      await runtime.setEnabled(quickSelect.id, false);
      assert.deepEqual(selected(), []);
      assert.equal(press("Enter"), false);
      await runtime.setEnabled(quickSelect.id, true);
      assert.deepEqual(selected(), [links[0]]);
      host.controlsElement.focus();
      assert.equal(press("Enter"), false);
      input.focus();
      await type(input, "☃");
      assert.deepEqual(selected(), []);
      assert.equal(press("Enter"), false);
      await type(input, "github");
      await runtime.setEnabled("search", false);
      assert.deepEqual(selected(), []);
      assert.equal(runtime.isEnabled(quickSelect.id), true, "parent disable preserves child preferences");
      assert.equal(runtime.isEnabled(keyboardSwitch.id), false);
      assert.equal(press("Enter"), false);
      await runtime.setEnabled("search", true);
      assert.deepEqual(selected(), []);
      const restoredInput = descendants(host.controlsSlot).find((el) => el.tagName === "INPUT");
      await type(restoredInput, "github");
      assert.deepEqual(selected(), [links[0]], "re-enabling parent restores quick selection");
    } finally { await runtime.dispose(); }
    const restored = createFeatureRuntime([search]);
    try {
      await restored.init(installDOM());
      assert.equal(restored.isEnabled(keyboardSwitch.id), false);
      assert.equal(restored.isEnabled(quickSelect.id), true);
    } finally { await restored.dispose(); }
  });
  await test("Find shortcut selects bookmark search only while the feature is enabled", async () => {
    storage.clear();
    const host = installDOM();
    const runtime = createFeatureRuntime([search]);
    const press = (overrides = {}) => {
      let prevented = false;
      document.emit("keydown", { key: "f", ctrlKey: true, preventDefault() { prevented = true; }, ...overrides });
      return prevented;
    };
    try {
      await runtime.init(host);
      const input = descendants(host.controlsSlot).find((el) => el.tagName === "INPUT");
      input.value = "微信读书";
      for (const modifiers of [{}, { ctrlKey: false, metaKey: true, key: "F" }]) {
        host.controlsElement.focus();
        assert.equal(press(modifiers), true);
        assert.equal(document.activeElement, input);
        assert.equal(input.value, "微信读书");
        assert.equal(input.selectionStart, 0);
        assert.equal(input.selectionEnd, input.value.length);
      }
      for (const modifiers of [{ ctrlKey: false }, { altKey: true }, { shiftKey: true }, { key: "g" }, { isComposing: true }, { defaultPrevented: true }]) {
        host.controlsElement.focus();
        assert.equal(press(modifiers), false);
        assert.equal(document.activeElement, host.controlsElement);
      }
      input.emit("compositionstart");
      assert.equal(press(), false);
      input.emit("compositionend");
      await runtime.setEnabled("search", false);
      assert.equal(press(), false);
      assert.equal(document.listeners.get("keydown").size, 0);
      await runtime.setEnabled("search", true);
      assert.equal(press(), true);
      assert.equal(document.listeners.get("keydown").size, 1);
    } finally { await runtime.dispose(); }
    assert.equal(press(), false);
    assert.equal(document.listeners.get("keydown").size, 0);
  });
  await test("typing updates existing DOM only; host rerender reuses query and metadata stays clean", async () => {
    storage.clear();
    const host = installDOM();
    const runtime = createFeatureRuntime([frequentSort, search]);
    const root = new Element("main");
    let treeReads = 0, storageReads = 0;
    const oldGet = chrome.storage.local.get;
    chrome.storage.local.get = async (...args) => { storageReads++; return oldGet(...args); };
    const source = seed(), original = structuredClone(source);
    const view = createBookmarkView(root, runtime, async () => { treeReads++; return [{ children: source }]; });
    try {
      await runtime.init(host);
      await view.refresh();
      const items = descendants(root), links = items.filter((el) => el.tagName === "A");
      const input = descendants(host.controlsSlot).find((el) => el.tagName === "INPUT");
      const reads = storageReads;
      await type(input, "mkf");
      assert.ok(links[0].classList.contains("tile-search-hit"));
      await type(input, "麦克风");
      assert.ok(descendants(links[0]).some((el) => el.tagName === "MARK"));
      await type(input, "github");
      assert.ok(!descendants(links[0]).some((el) => el.tagName === "MARK"), "old Chinese inline highlight is removed");
      assert.ok(links[2].classList.contains("tile-search-hit"));
      assert.equal(storageReads, reads, "typing must not read frequency history or preferences");
      assert.equal(treeReads, 1);
      assert.deepEqual(descendants(root).filter((el) => el.tagName === "A"), links, "anchor identities must stay intact");
      assert.deepEqual(source, original);
      await view.refresh();
      const newLinks = descendants(root).filter((el) => el.tagName === "A");
      assert.notEqual(newLinks[2], links[2]);
      assert.ok(newLinks[2].classList.contains("tile-search-hit"), "current query reapplies after host render");
      await type(input, "");
      assert.ok(newLinks.every((el) => !el.classList.contains("tile-search-hit")));
      assert.ok(!descendants(root).some((el) => el.tagName === "MARK"));
    } finally { await runtime.dispose(); chrome.storage.local.get = oldGet; }
  });
  await test("visual feature toggle does not request rendering; CSS and subscriptions do not leak", async () => {
    storage.clear();
    const host = installDOM();
    const runtime = createFeatureRuntime([search]);
    const root = new Element();
    try {
      await runtime.init(host);
      runtime.afterRender(render(root, seed()));
      let input = descendants(host.controlsSlot).find((el) => el.tagName === "INPUT");
      await type(input, "麦克风");
      assert.equal(document.head.children.length, 1);
      assert.equal(await runtime.setEnabled("search", false), false);
      assert.equal(host.controlsSlot.children.length, 0);
      assert.equal(document.head.children.length, 0);
      assert.equal(document.listeners.get("click").size, 0);
      assert.ok(!descendants(root).some((el) => el.tagName === "MARK" || el.classList.contains("tile-search-hit")));
      assert.equal(await runtime.setEnabled("search", true), false);
      input = descendants(host.controlsSlot).find((el) => el.tagName === "INPUT");
      await type(input, "github");
      assert.ok(descendants(root).some((el) => el.title === "GitHub" && el.classList.contains("tile-search-hit")), "new setup receives current view without host rerender");
      await runtime.setEnabled("search", true);
      assert.equal(document.head.children.length, 1);
    } finally { await runtime.dispose(); }
    assert.equal(document.head.children.length, 0);
    assert.equal(document.listeners.get("click").size, 0);
  });
  await test("rapid enable/disable transitions serialize including delayed setup", async () => {
    storage.clear();
    const host = installDOM();
    const started = deferred(), finish = deferred();
    let setups = 0, disposals = 0, clicks = 0;
    const feature = { id: "delayed", defaultEnabled: false, stylesheet: "test.css", async setup(ctx) {
      setups++; ctx.onBookmarkClick(() => clicks++); started.resolve(); await finish.promise;
      return () => { disposals++; };
    } };
    const runtime = createFeatureRuntime([feature]);
    await runtime.init(host);
    const enabling = runtime.setEnabled("delayed", true);
    await started.promise;
    const disabling = runtime.setEnabled("delayed", false);
    runtime.bookmarkClick("https://test/");
    assert.equal(clicks, 0, "staged setup subscriptions are not active");
    finish.resolve();
    await Promise.all([enabling, disabling]);
    assert.equal(runtime.isEnabled("delayed"), false);
    assert.equal(storage.get("feature.delayed.enabled"), false);
    assert.equal(setups, 1); assert.equal(disposals, 1);
    assert.equal(host.controlsSlot.children.length, 0);
    assert.equal(document.head.children.length, 0);
    runtime.bookmarkClick("https://test/"); assert.equal(clicks, 0);
    await runtime.dispose();
  });
  await test("setup failure removes staged resources and preserves disabled preference", async () => {
    storage.clear();
    const host = installDOM();
    let calls = 0;
    const runtime = createFeatureRuntime([{ id: "broken", defaultEnabled: false, stylesheet: "bad.css", setup(ctx) {
      ctx.controlsSlot.appendChild(new Element("input"));
      ctx.onBookmarkClick(() => calls++);
      throw new Error("setup failed");
    } }]);
    await runtime.init(host);
    await assert.rejects(runtime.setEnabled("broken", true), /setup failed/);
    runtime.bookmarkClick("x");
    assert.equal(calls, 0);
    assert.equal(runtime.isEnabled("broken"), false);
    assert.equal(host.controlsSlot.children.length, 0);
    assert.equal(document.head.children.length, 0);
    await runtime.dispose();
  });
  await test("search cleans its listeners when setup fails after attachment", () => {
    const host = installDOM();
    assert.throws(() => search.setup({ ...host, onVisibleItems() { throw new Error("subscribe failed"); } }), /subscribe failed/);
    assert.equal(document.listeners.get("click").size, 0);
    assert.equal(host.controlsSlot.children.length, 0);
  });
  await test("storage failure rolls back staged setup and queue remains usable", async () => {
    storage.clear();
    storage.set("feature.search.enabled", false);
    const host = installDOM(), runtime = createFeatureRuntime([search]);
    await runtime.init(host);
    const oldSet = chrome.storage.local.set;
    try {
      chrome.storage.local.set = async () => { throw new Error("write failed"); };
      await assert.rejects(runtime.setEnabled("search", true), /write failed/);
      assert.equal(runtime.isEnabled("search"), false);
      assert.equal(host.controlsSlot.children.length, 0);
      assert.equal(document.head.children.length, 0);
      assert.equal(document.listeners.get("click").size, 0);
      chrome.storage.local.set = oldSet;
      await runtime.setEnabled("search", true);
      assert.equal(runtime.isEnabled("search"), true);
    } finally { chrome.storage.local.set = oldSet; await runtime.dispose(); }
  });
  await test("beforeRender isolates failures and discards a disabled feature's pending result", async () => {
    storage.clear();
    const host = installDOM();
    const started = deferred(), finish = deferred();
    const runtime = createFeatureRuntime([{ id: "delayed", defaultEnabled: true, setup(ctx) {
      ctx.onBeforeRender(async (tree) => { started.resolve(); await finish.promise; tree[0].title = "changed"; });
    } }]);
    await runtime.init(host);
    const source = [{ title: "original" }];
    const preparing = runtime.beforeRender(source);
    await started.promise;
    assert.equal(await runtime.setEnabled("delayed", false), true);
    finish.resolve();
    assert.deepEqual(await preparing, source);
    assert.equal(source[0].title, "original");
    await runtime.dispose();
  });
  await test("a throwing before-render subscriber cannot leak partial edits to the next feature", async () => {
    storage.clear();
    const host = installDOM();
    const runtime = createFeatureRuntime([
      { id: "broken", defaultEnabled: true, setup(ctx) {
        ctx.onBeforeRender((tree) => { tree[0].title = "partial edit"; throw new Error("failed"); });
      } },
      { id: "good", defaultEnabled: true, setup(ctx) {
        ctx.onBeforeRender((tree) => { assert.equal(tree[0].title, "original"); tree[0].title += " ok"; });
      } },
    ]);
    await runtime.init(host);
    const oldError = console.error; console.error = () => {};
    try {
      assert.equal((await runtime.beforeRender([{ title: "original" }]))[0].title, "original ok");
    } finally { console.error = oldError; await runtime.dispose(); }
  });
  await test("a newer refresh also wins while an older before-render subscriber is pending", async () => {
    installDOM();
    const root = new Element(), started = deferred(), finish = deferred();
    let reads = 0, notifications = 0;
    const features = {
      async beforeRender(tree) {
        if (tree[0].title === "old") { started.resolve(); await finish.promise; }
        return tree;
      },
      afterRender() { notifications++; },
    };
    const view = createBookmarkView(root, features, async () => [{ children: [{ title: ++reads === 1 ? "old" : "new", children: [] }] }]);
    const old = view.refresh(); await started.promise;
    await view.refresh(); finish.resolve(); await old;
    assert.equal(root.textContent, "new");
    assert.equal(notifications, 1);
  });
  await test("render request version covers tree reads, transform and stale failures", async () => {
    installDOM();
    const root = new Element(), pending = [], shown = [];
    const features = { beforeRender: async (tree) => tree, afterRender: (items) => shown.push(items.map((i) => i.node.title)) };
    const view = createBookmarkView(root, features, () => { const request = deferred(); pending.push(request); return request.promise; });
    const a = view.refresh(), b = view.refresh();
    pending[1].resolve([{ children: [{ title: "new", children: [] }] }]); await b;
    pending[0].resolve([{ children: [{ title: "old", children: [] }] }]); await a;
    assert.equal(root.textContent, "new"); assert.equal(shown.length, 1);
    const c = view.refresh(), d = view.refresh();
    pending[3].resolve([{ children: [{ title: "newest", children: [] }] }]); await d;
    pending[2].reject(new Error("old failure")); await c;
    assert.equal(root.textContent, "newest"); assert.equal(shown.length, 2);
    const e = view.refresh(); pending[4].reject(new Error("current failure")); await e;
    assert.match(root.textContent, /current failure/);
    assert.deepEqual(shown.at(-1), []);
  });
  await test("IME live updates, blank-page focus and disposal remain feature-local", async () => {
    const host = installDOM();
    let notify;
    const dispose = search.setup({ ...host, onVisibleItems(callback) { notify = callback; return () => {}; } });
    const root = new Element();
    const items = render(root, [{ title: "输入", children: [] }]);
    notify(items);
    const input = descendants(host.controlsSlot).find((el) => el.tagName === "INPUT");
    input.emit("compositionstart");
    await type(input, "SHU'RU", true);
    assert.ok(items[0].element.classList.contains("tile-search-hit"));
    input.value = "输入"; input.emit("compositionend"); await sleep();
    assert.ok(descendants(root).some((el) => el.tagName === "MARK"));
    document.activeElement = null;
    document.emit("click", { target: new Element(), button: 0 });
    assert.equal(document.activeElement, input);
    const button = new Element("button"); document.activeElement = button;
    document.emit("click", { target: button, button: 0 }); assert.equal(document.activeElement, button);
    document.getSelection = () => "selected";
    document.emit("click", { target: new Element(), button: 0 }); assert.equal(document.activeElement, button);
    input.value = "pending"; input.emit("input"); dispose(); await sleep();
    assert.ok(!items[0].element.classList.contains("tile-search-hit"));
    assert.equal(host.controlsSlot.children.length, 0);
    assert.equal(document.listeners.get("click").size, 0);
  });
  await test("frequent-sort owns click tracking, reset and ordering; disabled feature does not record", async () => {
    storage.clear();
    const host = installDOM(), runtime = createFeatureRuntime([frequentSort]);
    await runtime.init(host);
    for (let i = 0; i < 3; i++) runtime.bookmarkClick("https://b.test/");
    await sleep();
    const source = [{ title: "bar", children: [{ title: "a", url: "https://a.test/" }, { title: "b", url: "https://b.test/" }] }];
    assert.equal((await runtime.beforeRender(source))[0].children[0].title, "b");
    assert.equal(source[0].children[0].title, "a");
    assert.equal(await runtime.clearFeatureState("frequent-sort"), true);
    assert.equal((await tracker.getClickCountsInWindow()).size, 0);
    assert.equal(await runtime.setEnabled("frequent-sort", false), true);
    runtime.bookmarkClick("https://b.test/"); await sleep();
    assert.equal((await tracker.getClickCountsInWindow()).size, 0);
    assert.deepEqual(await runtime.beforeRender(source), source);
    await runtime.dispose();
  });
  await test("bookmark notifications cannot block special URL navigation when a feature throws", async () => {
    storage.clear();
    const host = installDOM(), opened = [];
    chrome.tabs = { create(options) { opened.push(options); } };
    const runtime = createFeatureRuntime([{ id: "bad", defaultEnabled: true, setup(ctx) { ctx.onBookmarkClick(() => { throw new Error("recorder failed"); }); } }]);
    await runtime.init(host);
    const root = new Element(), link = new Element("a"); link.className = "bookmark"; link.href = "chrome://settings/";
    root.appendChild(link);
    const off = setupLinkInterceptor(root, (url) => runtime.bookmarkClick(url));
    let prevented = false;
    const oldError = console.error; console.error = () => {};
    try {
      root.emit("click", { target: link, button: 0, preventDefault() { prevented = true; } });
      assert.equal(prevented, true); assert.equal(opened[0].url, link.href);
    } finally { console.error = oldError; off(); await runtime.dispose(); }
  });
  await test("host modules have no search metadata or legacy feature interfaces", async () => {
    for (const name of ["main.js", "modules/render.js", "modules/bookmark-view.js", "modules/links.js", "modules/features/runtime.js", "style.css"]) {
      const text = await readFile(new URL(`../${name}`, import.meta.url), "utf8");
      assert.doesNotMatch(text, /_search|search-hit|search-input|applyFeaturesOnly|getEnabledClickRecorders|decorate\(/, name);
    }
    const renderer = await readFile(new URL("../modules/render.js", import.meta.url), "utf8");
    assert.doesNotMatch(renderer, /from .*features/);
    const input = await readFile(new URL("../modules/features/search/index.js", import.meta.url), "utf8");
    assert.doesNotMatch(input, /chrome\.|features-toggle|_search|export function apply|export function decorate/);
    const styles = await readFile(new URL(search.stylesheet), "utf8");
    assert.match(styles, /\.search-input/);
    assert.match(styles, /\.tile-search-hit/);
  });
}

function descendants(root) { return root.children.flatMap((child) => [child, ...descendants(child)]); }

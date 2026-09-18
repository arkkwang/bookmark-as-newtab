import assert from "node:assert/strict";
import { setup, connectSearchFocus, defaultEnabled } from "../modules/features/search/browser-shortcut.js";
import { restoreSearchValue, navigateToSearch } from "../modules/features/search/focus-navigation.js";

function event() {
  const listeners = new Set();
  return {
    listeners,
    addListener: (callback) => listeners.add(callback),
    removeListener: (callback) => listeners.delete(callback),
    emit: (...args) => Promise.all([...listeners].map((callback) => callback(...args))),
  };
}
const command = event(), activated = event(), updated = event(), windowChanged = event();
let own = { id: 1, windowId: 10 };
let foreground = { id: 10, focused: true };
let active = [{ id: 1 }];
let query = async () => active;
globalThis.chrome = {
  runtime: { getURL: (path) => `chrome-extension://test/${path}` },
  commands: { onCommand: command },
  tabs: { getCurrent: async () => own, query: (...args) => query(...args), onActivated: activated, onUpdated: updated },
  windows: { getLastFocused: async () => foreground, onFocusChanged: windowChanged },
};
globalThis.document = Object.assign(new EventTarget(), {
  visibilityState: "visible", hasFocus: () => true,
});
let focused = 0, raised = 0;
const navigations = [];
globalThis.location = {
  href: "chrome-extension://test/newtab.html",
  replace(url) { navigations.push(url); this.href = url; },
};
const session = new Map();
globalThis.sessionStorage = {
  getItem: (key) => session.get(key) ?? null,
  setItem: (key, value) => session.set(key, String(value)),
  removeItem: (key) => session.delete(key),
};
assert.equal(restoreSearchValue(), "");
globalThis.window = { focus: () => raised++ };
const flush = () => new Promise((resolve) => setImmediate(resolve));
assert.equal(defaultEnabled, false);
const offFocus = connectSearchFocus(() => { focused++; return "微信读书"; });
const dispose = setup();
await flush();
assert.equal(command.listeners.size, 1, "foreground bookmark page registers a command listener");
await command.emit("focus-bookmark-search", { id: 1 });
assert.equal(focused, 1);
await command.emit("focus-bookmark-search");
assert.equal(focused, 2, "optional tab argument must not prevent focusing");
await new Promise((resolve) => setTimeout(resolve, 10));
document.hasFocus = () => false;
await command.emit("focus-bookmark-search", { id: 1 });
await new Promise((resolve) => setTimeout(resolve, 10));
assert.deepEqual(navigations, ["chrome-extension://test/newtab.html?focus-search=1"]);
assert.equal(restoreSearchValue(), "微信读书");
assert.equal(restoreSearchValue(), "", "pending search is consumed only once");
assert.equal(navigateToSearch("again"), false, "fallback page must never loop navigation");
assert.equal(navigations.length, 1);
assert.equal(raised, 3);
await command.emit("other-command", { id: 1 });
await command.emit("focus-bookmark-search", { id: 2 });
assert.equal(focused, 3);

active = [{ id: 2 }];
const switching = activated.emit();
assert.equal(command.listeners.size, 0, "release synchronously before querying the active tab");
await switching;
assert.equal(command.listeners.size, 0, "ordinary tab has no command listener");
active = [{ id: 1 }];
await activated.emit();
assert.equal(command.listeners.size, 1);
foreground = { id: 20, focused: true };
await windowChanged.emit();
assert.equal(command.listeners.size, 0, "another Chrome window must not inherit interception");
foreground = { id: 10, focused: false };
await windowChanged.emit();
assert.equal(command.listeners.size, 0, "inactive Chrome window releases interception");
foreground.focused = true;
await windowChanged.emit();
assert.equal(command.listeners.size, 1);
document.visibilityState = "hidden";
document.dispatchEvent(new Event("visibilitychange"));
assert.equal(command.listeners.size, 0);
await flush();
document.visibilityState = "visible";
document.dispatchEvent(new Event("visibilitychange"));
await flush();
assert.equal(command.listeners.size, 1);

offFocus();
assert.equal(command.listeners.size, 0, "disabling search immediately releases its command");
const offAgain = connectSearchFocus(() => focused++);
await flush();
assert.equal(command.listeners.size, 1);

let finishOld;
query = () => new Promise((resolve) => { finishOld = resolve; });
const stale = activated.emit();
await flush();
document.visibilityState = "hidden";
document.dispatchEvent(new Event("visibilitychange"));
finishOld([{ id: 1 }]);
await stale;
assert.equal(command.listeners.size, 0, "stale query cannot register after switching away");
document.visibilityState = "visible";
query = async () => [{ id: 1 }];
await activated.emit();
assert.equal(command.listeners.size, 1);
await command.emit("focus-bookmark-search", { id: 1 });
dispose();
await new Promise((resolve) => setTimeout(resolve, 10));
assert.equal(navigations.length, 1, "disposing cancels pending focus fallback");
assert.equal(command.listeners.size, 0);
assert.equal(activated.listeners.size + updated.listeners.size + windowChanged.listeners.size, 0);
offAgain();
console.log("PASS — shortcut lifecycle, tab/window scope, stale queries and cleanup");

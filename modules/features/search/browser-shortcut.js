// No service-worker command listener: Chrome must be able to fall through
// when this page is not in the foreground. The user assigns the key in Chrome.
import { navigateToSearch } from "./focus-navigation.js";
export const id = "search-browser-shortcut";
export const label = "免点击 Ctrl+F";
export const description = "需开启搜索，并在 Chrome 扩展快捷键中手动绑定 Ctrl+F；仅当前书签页接管";
export const defaultEnabled = false;
const commandName = "focus-bookmark-search";
let focusSearch = null;
const subscribers = new Set();

export function connectSearchFocus(callback) {
  focusSearch = callback;
  for (const notify of subscribers) notify();
  return () => {
    if (focusSearch !== callback) return;
    focusSearch = null;
    for (const notify of subscribers) notify();
  };
}

export function setup() {
  if (!chrome.commands?.onCommand || !chrome.windows?.getLastFocused) {
    throw new Error("Browser shortcut requires the Chrome extension APIs");
  }
  let disposed = false;
  let revision = 0;
  let currentTab = null;
  let focusTimer;
  const onCommand = (command, tab) => {
    if (command !== commandName) return;
    if ((tab && tab.id !== currentTab?.id) || !focusSearch) return;
    // Chrome documents tab as optional; absence alone must not discard a
    // command while this foreground page owns the listener.
    window.focus();
    const searchValue = focusSearch();
    clearTimeout(focusTimer);
    const commandRevision = revision;
    focusTimer = setTimeout(() => {
      if (disposed || commandRevision !== revision || !focusSearch || document.visibilityState !== "visible") return;
      if (document.hasFocus()) return;
      // A single fallback: the destination never retries, so no reload loop.
      try { navigateToSearch(searchValue); }
      catch (error) { console.warn("search: focus fallback failed", error); }
    }, 0);
  };
  const remove = () => chrome.commands.onCommand.removeListener(onCommand);
  const sync = async () => {
    const version = ++revision;
    // Remove immediately on transitions, before any asynchronous tab query.
    remove();
    if (disposed) return;
    if (!focusSearch) return;
    if (document.visibilityState !== "visible") return;
    try {
      const [ownTab, focusedWindow] = await Promise.all([
        chrome.tabs.getCurrent(), chrome.windows.getLastFocused(),
      ]);
      if (disposed || version !== revision || !focusSearch || document.visibilityState !== "visible") return;
      if (!ownTab) return;
      if (!focusedWindow.focused || ownTab.windowId !== focusedWindow.id) return;
      const tabs = await chrome.tabs.query({ active: true, windowId: focusedWindow.id });
      if (disposed || version !== revision || !focusSearch || document.visibilityState !== "visible") return;
      if (tabs[0]?.id !== ownTab.id) return;
      currentTab = ownTab;
      chrome.commands.onCommand.addListener(onCommand);
    } catch (error) {
      console.warn("search: browser shortcut inactive", error);
    }
  };
  subscribers.add(sync);
  document.addEventListener("visibilitychange", sync);
  chrome.tabs.onActivated.addListener(sync);
  chrome.tabs.onUpdated.addListener(sync);
  chrome.windows.onFocusChanged.addListener(sync);
  void sync();
  return () => {
    disposed = true;
    revision++;
    remove();
    clearTimeout(focusTimer);
    subscribers.delete(sync);
    document.removeEventListener("visibilitychange", sync);
    chrome.tabs.onActivated.removeListener(sync);
    chrome.tabs.onUpdated.removeListener(sync);
    chrome.windows.onFocusChanged.removeListener(sync);
  };
}

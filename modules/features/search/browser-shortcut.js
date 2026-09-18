// No service-worker command listener: Chrome must be able to fall through
// when this page is not in the foreground. The user assigns the key in Chrome.
import { navigateToSearch } from "./focus-navigation.js";
export const id = "search-browser-shortcut";
export const label = "免点击 Ctrl+F（实验）";
export const description = "需开启搜索，并在 Chrome 扩展快捷键中手动绑定 Ctrl+F；仅当前书签页接管";
export const defaultEnabled = false;
export const stylesheet = new URL("./browser-shortcut.css", import.meta.url).href;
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

export function setup(ctx) {
  if (!chrome.commands?.onCommand || !chrome.windows?.getLastFocused) {
    throw new Error("Browser shortcut requires the Chrome extension APIs");
  }
  let disposed = false;
  let revision = 0;
  let currentTab = null;
  let binding = "检查中";
  let listening = "检查中";
  let received = 0;
  let lastResult = "尚未收到扩展快捷键";
  let focusTimer;
  const panel = ctx ? document.createElement("details") : null;
  const summary = ctx ? document.createElement("summary") : null;
  const status = ctx ? document.createElement("pre") : null;
  if (panel) {
    panel.className = "browser-shortcut-diagnostic";
    panel.open = true;
    panel.appendChild(summary);
    panel.appendChild(status);
    ctx.controlsSlot.appendChild(panel);
  }
  const report = () => {
    if (!panel || disposed) return;
    summary.textContent = `Ctrl+F 实验诊断 · ${binding}`;
    status.textContent = `版本：诊断版 3\n绑定：${binding}\n监听：${listening}\n收到命令：${received} 次\n最近结果：${lastResult}`;
  };
  const setListening = (value) => { listening = value; report(); };
  const readBinding = async () => {
    try {
      const commands = await chrome.commands.getAll();
      if (disposed) return;
      const command = commands.find((entry) => entry.name === commandName);
      binding = command ? command.shortcut || "未绑定，请在 Chrome 扩展快捷键中设置" : "未找到命令，请重新加载扩展";
    } catch (error) {
      if (disposed) return;
      binding = `读取失败：${error.message}`;
    }
    report();
  };
  const onCommand = (command, tab) => {
    if (command !== commandName) return;
    received++;
    if ((tab && tab.id !== currentTab?.id) || !focusSearch) {
      lastResult = "已收到，但目标标签页不符或搜索关闭";
      report();
      return;
    }
    // Chrome documents tab as optional; absence alone must not discard a
    // command while this foreground page owns the listener.
    window.focus();
    const searchValue = focusSearch();
    lastResult = "已请求聚焦搜索框";
    report();
    clearTimeout(focusTimer);
    const commandRevision = revision;
    focusTimer = setTimeout(() => {
      if (disposed || commandRevision !== revision || !focusSearch || document.visibilityState !== "visible") return;
      if (document.hasFocus()) {
        lastResult = "页面已获得焦点，请试着输入关键词";
      } else {
        try {
          lastResult = navigateToSearch(searchValue)
            ? "正在转到普通扩展页并恢复搜索内容"
            : "普通扩展页仍未获得焦点；已停止重试";
        } catch (error) {
          lastResult = `焦点转移失败：${error.message}`;
        }
      }
      report();
    }, 0);
  };
  const remove = () => chrome.commands.onCommand.removeListener(onCommand);
  const sync = async () => {
    const version = ++revision;
    // Remove immediately on transitions, before any asynchronous tab query.
    remove();
    if (disposed) return;
    if (!focusSearch) { setListening("未启用：搜索功能关闭"); return; }
    if (document.visibilityState !== "visible") { setListening("已释放：页面不可见"); return; }
    setListening("正在检查当前标签页和窗口");
    try {
      const [ownTab, focusedWindow] = await Promise.all([
        chrome.tabs.getCurrent(), chrome.windows.getLastFocused(),
      ]);
      if (disposed || version !== revision || !focusSearch || document.visibilityState !== "visible") return;
      if (!ownTab) { setListening("未启用：无法取得当前标签页"); return; }
      if (!focusedWindow.focused || ownTab.windowId !== focusedWindow.id) {
        setListening("已释放：当前 Chrome 窗口未获焦点"); return;
      }
      const tabs = await chrome.tabs.query({ active: true, windowId: focusedWindow.id });
      if (disposed || version !== revision || !focusSearch || document.visibilityState !== "visible") return;
      if (tabs[0]?.id !== ownTab.id) { setListening("已释放：当前标签不是书签页"); return; }
      currentTab = ownTab;
      chrome.commands.onCommand.addListener(onCommand);
      setListening("已注册，等待快捷键");
    } catch (error) {
      if (!disposed && version === revision) setListening(`注册失败：${error.message}`);
      console.warn("search: browser shortcut inactive", error);
    }
  };
  const onVisibility = () => { void readBinding(); void sync(); };
  subscribers.add(sync);
  document.addEventListener("visibilitychange", onVisibility);
  chrome.tabs.onActivated.addListener(sync);
  chrome.tabs.onUpdated.addListener(sync);
  chrome.windows.onFocusChanged.addListener(sync);
  void sync();
  void readBinding();
  return () => {
    disposed = true;
    revision++;
    remove();
    clearTimeout(focusTimer);
    panel?.remove();
    subscribers.delete(sync);
    document.removeEventListener("visibilitychange", onVisibility);
    chrome.tabs.onActivated.removeListener(sync);
    chrome.tabs.onUpdated.removeListener(sync);
    chrome.windows.onFocusChanged.removeListener(sync);
  };
}

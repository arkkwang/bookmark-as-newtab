// At most one home tab per window. Any tab showing this page IS a home tab
// (the extension overrides chrome://newtab), so a load announces itself by
// closing older home tabs in the same window. Page-side only — no service
// worker, no state; cross-window home tabs are left alone.
// Needs the `tabs` permission: without it chrome.tabs.query() reports url as
// undefined for every tab, including our own.
// docs/decisions/2026-09-06-single-home-tab.md

export const id = "single-home-tab";
export const label = "每窗口单首页";
export const description =
  "本标签页多次打开时，保留当前这一个并关闭同窗口的旧实例；跨窗口不打扰";
export const defaultEnabled = true;

// setup 只触发一次副作用；runtime 会在 init 阶段按注册顺序调用。
// 没有 controlsSlot、订阅、样式或持久数据，不需要 ctx 任何字段。
export function setup() {
  dedupeHomeTabs().catch((error) =>
    console.error("dedupeHomeTabs failed:", error)
  );
  return () => {};
}

const HOME_URL = chrome.runtime.getURL("newtab.html");

// chrome.tabs reports the new-tab host's URL, which has appeared as the
// extension page itself or as a chrome://newtab alias depending on the Chrome
// version. Any of the three means "parked on this page".
export function isHomeUrl(url) {
  url = typeof url === "string" ? url.split(/[?#]/, 1)[0] : url;
  return (
    url === HOME_URL ||
    url === "chrome://newtab/" ||
    url === "chrome://new-tab-page/"
  );
}

// Safe to run from any newtab.html load, including a background one.
// No sole-tab guard: a window holding another home tab has at least two tabs,
// so closing one can never empty the window (Chrome would replace it and
// oscillate).
export async function dedupeHomeTabs() {
  const [me, all] = await Promise.all([
    chrome.tabs.getCurrent(),
    chrome.tabs.query({}),
  ]);
  if (me?.id == null) return;

  for (const tab of all) {
    if (tab.id === me.id || tab.windowId !== me.windowId) continue;
    if (!isHomeUrl(tab.url)) continue;
    try {
      await chrome.tabs.remove(tab.id);
    } catch {
      // Another page's dedupe may have closed it first.
    }
  }
}

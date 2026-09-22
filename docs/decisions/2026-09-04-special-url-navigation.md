# 特殊 URL 导航 — 决策记录

**日期**：2026-09-04（提交 `e6ce9ea`，原始版本）
**更新**：2026-09-15 — 全部改为在新标签页打开；不再覆盖当前 home tab
**再更新**：2026-09-15 — `chrome://` 与 `chrome-extension://` 统一走 `chrome.tabs.create`，不再区分自己与第三方扩展页
**影响范围**：`modules/links.js`（唯一实现）、`modules/render.js`（普通链接加 `target="_blank"`）、`main.js`（头注释）、`README.md`「Special URL handling」

---

## 背景

新标签页允许把特殊 URL 存为书签：

- `chrome://settings`、`chrome://extensions` 等内置页
- `chrome-extension://<other-id>/options.html` 等第三方扩展页

从扩展页面的普通 `<a>` 点击这些 URL，导航是 renderer-initiated，受跨扩展 / 特权 URL 限制，会被 Chrome 拦截。同样的链接放在原生书签栏却可以打开——书签栏的导航是 browser-initiated，权限更高。这是行为差异的根因。

## 决策：所有点击都在新标签页打开

| URL 类 | 处理 |
|---|---|
| `http://` / `https://` | `render.js` 给 `<a>` 加 `target="_blank" rel="noopener"`，原生打开新标签页 |
| `chrome://...` / `chrome-extension://...` | `preventDefault` + `chrome.tabs.create({ url, active: true })` |

修饰键（Ctrl/Cmd/Shift/Alt）和中键一律放行原生行为。

> **与 `single-home-tab` Feature 的交互**：点 `https://...` 书签 → 原生 `target="_blank"` 开新 tab → 该 tab 因 `chrome_url_overrides` 加载 `newtab.html` → 该 Feature 的 `setup()` 在新加载中 fire-and-forget 调用 `dedupeHomeTabs()` 关闭老 home tab。用户视角是"老 home tab 在背景里被自动关掉，新 home tab 出现在前面"——这是 per-window dedup 的预期行为，不是 home tab 被替换；新 home tab 仍在窗口里，"每窗口一个首页"的承诺默认始终成立（Feature 默认开启）。详见 `docs/decisions/2026-09-06-single-home-tab.md`。

## 为什么是这些路径

1. **Home tab 必须保留**。新标签页扩展的核心价值就是「书签即首页」，被点一次就消失等于把这个价值用掉一次。所有打开路径都开新标签页，新首页留在原位。
2. **普通链接走原生 `target="_blank"`**。左键开新标签页是浏览器内置语义，中键 / Ctrl / 右键菜单 / 拖拽全免费，不需要任何 JS。
3. **`chrome://` 和 `chrome-extension://` 必须走 `chrome.tabs.create`**。这两种 URL 仍然被 Chrome 从扩展页面拦截，必须在浏览器侧发起导航。两者路径已经统一——`chrome.tabs.create({ url, active: true })`，不需要 `tabs.update`，也不需要先 create 再 remove。

## 不再需要「create 后 remove」

旧实现为了让第三方扩展页看起来「替换」当前新标签页，先 `tabs.create` 拿到 index、再 `tabs.remove(当前页)`。新决策直接开新标签页保留 home tab——`openThirdPartyExtensionPage` 这个 helper 整段删除，`chrome.tabs.getCurrent()` 也不再需要。失败时不再有「create 失败、remove 已发出」的风险需要考虑。

## 不需要 `tabs` 权限

`tabs.create` 的基础操作不要求 `tabs` 权限（`tabs` 权限只用于读取敏感 tab 字段，例如 `single-home-tab` Feature 里读 `tab.url`）。

## 实现时的简化（与探索方案的差异）

- **修饰键点击不拦截**。探索方案建议 JS 接管 Ctrl/Cmd 点击走 `tabs.create({ active: false })`；实现时改为对 Ctrl/Cmd/Shift/Alt 一律放行原生行为。理由：修饰键语义（新标签打开）由浏览器原生提供最稳；引入 JS 分支只会徒增 bug 面。
- **中键无需处理**。`click` 事件不覆盖中键（中键触发 `auxclick`），天然交给原生。

## 关键文件位置

- 拦截实现：`modules/links.js`
- 普通链接 `target="_blank"`：`modules/render.js` (`renderTile`)
- 探索细节在 git 历史（提交 `e6ce9ea`），本 ADR 是替代

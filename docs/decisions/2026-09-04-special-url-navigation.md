# 特殊 URL 导航 — 决策记录

**日期**：2026-09-04（提交 `e6ce9ea`）
**状态**：已实施
**影响范围**：`modules/links.js`（唯一实现）、`main.js`（头注释引用）、`README.md`「Special URL handling」

---

## 背景

新标签页允许把特殊 URL 存为书签：

- `chrome://settings`、`chrome://extensions` 等内置页
- `chrome-extension://<other-id>/options.html` 等第三方扩展页

从扩展页面的普通 `<a>` 点击这些 URL，导航是 renderer-initiated，受跨扩展 / 特权 URL 限制，会被 Chrome 拦截。同样的链接放在原生书签栏却可以打开——书签栏的导航是 browser-initiated，权限更高。这是行为差异的根因。

## 决策：按 URL 类选导航路径

| URL 类 | 处理 |
|---|---|
| `http://` / `https://` | 不拦截，保留原生 `<a>`（中键 / Ctrl / 右键菜单 / 拖拽全免费） |
| `chrome://...` | `preventDefault` + `chrome.tabs.update({ url })`——同页替换 |
| 第三方 `chrome-extension://...` | `chrome.tabs.create({ url, active: true, index: 当前tab.index })`，成功后 `chrome.tabs.remove(当前页)` |

## 为什么是这三条路

1. **`chrome://` 用 `tabs.update`**：直接替换当前新标签页，不产生多余 tab。
2. **第三方扩展页必须用 `tabs.create`**：`tabs.update` 仍携带本扩展的 initiator，Chrome 依旧按跨扩展导航拒绝；`tabs.create` 走浏览器侧路径，等同用户在地址栏输入，已验证可行。
3. **顺序必须是 create 后 remove**：先关再建的话，create 失败会同时丢掉原新标签页；在 create 成功回调里检查 `runtime.lastError` 再关旧页，失败则原页保留。

不需要 `tabs` 权限——`tabs.create` / `tabs.update` / `tabs.getCurrent` / `tabs.remove` 的基础操作不要求它（`tabs` 权限只用于读取敏感 tab 字段）。

## 实现时的两处简化（与探索方案的差异）

- **修饰键点击不拦截**。探索方案建议 JS 接管 Ctrl/Cmd 点击走 `tabs.create({ active: false })`；实现时改为对 Ctrl/Cmd/Shift/Alt 一律放行原生行为。理由：普通链接的修饰键语义（新标签打开）由浏览器原生提供最稳；特殊 URL 的修饰键打开是罕见场景，不值得为它引入 JS 分支。
- **中键无需处理**。`click` 事件不覆盖中键（中键触发 `auxclick`），天然交给原生。

## 关键文件位置

- 唯一实现：`modules/links.js`（路由 + create/remove 顺序）
- 原 689 行探索记录已删除（探索细节在本仓库 git 历史，提交 `e6ce9ea`），本 ADR 是替代

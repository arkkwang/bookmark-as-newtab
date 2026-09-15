# 单首页 Tab — 决策记录

**日期**：2026-09-06（首轮 E2E 失效后修正权限，本文为修正后版本）
**状态**：已实施，真实 Chrome E2E 验证通过
**代码**：`modules/home-dedupe.js`（机制完整推理见其头注释）、`main.js`（init 首行 fire-and-forget 调用）

## 决策

**同窗口最多保留一个本页**，跨窗口不打扰（符合 Chrome 每窗口一个首页的原生模型）。触发信号 = `newtab.html` 自身加载——主页键新开、就地导航、Ctrl+T、会话恢复任何路径都以一次加载结束，所以页面自报去重，**无 service worker、无 `tabs.onCreated` URL 猜测、无状态**。

## 与 `2026-09-04-special-url-navigation.md` 的耦合

`https://...` 书签走原生 `target="_blank"` 开新 tab，而该 tab 因 `chrome_url_overrides` 会再次加载 `newtab.html` → 本 dedupe 触发 → 老 home tab 被关。结果是：**每次点普通书签，老 home tab 在背景里被自动关掉、新 home tab 出现在前面**——用户看不到的副作用，但每窗口仍然只有且只有一个 home tab，"每窗口一个首页"的承诺始终成立。这不是 bug，是新策略下 dedup 的高频触发形态；旧策略（原地替换）下 dedup 只在 Ctrl+T / Home 键 / 会话恢复时触发。

## 已验证的关键事实（踩坑记录）

- `chrome.tabs.query` 在**无 `tabs` 权限时每个 tab 的 `url` 都是 `undefined`——包括扩展自己的页面**（Chrome 153 实测）。首版实现因此静默失效（过滤永不匹配，一个都不关）。加 `tabs` 权限后精确 URL 比较才可靠。
- **结构上不需要「不关最后 tab」守卫**：只关同窗口首页，另一首页存在 ⇒ 窗口 ≥ 2 tab，关掉永不空窗（空窗会触发 Chrome 立刻补开新首页，无限振荡）；该守卫只在跨窗口去重时才需要。

## 边界情况

- F5 / 会话恢复：自然无操作或维持 ≤1，无害。
- 极端并发（同窗两页毫秒级同时加载）：可能互相关闭——概率极低、后果无害，记为已知限制，**不为此引入次序仲裁**。

# 高频书签视觉标记 — 字体加粗方案

**日期**：2026-09-16
**状态**：已被 [2026-09-17-bookmark-frequent-sort.md](2026-09-17-bookmark-frequent-sort.md) 取代
**取代文档**：[2026-09-17-bookmark-frequent-sort.md](2026-09-17-bookmark-frequent-sort.md)

> 本文件保留作为历史记录，记录"散落加粗"方案的设计与被否决原因。
> 现行方案详见取代文档。

## 背景

新标签页加载后用户"扫得慢"——500-1000 条书签里眼睛找不到目标。最初的方向是"加大图标 / 加大字号 / 加背景色 / 加边框"等视觉差异化方案。

## 为什么最终选了"只调字重"

### 一、被否决的方案（按优先级）

| 方案 | 否决理由 |
|---|---|
| **整体加大图标（v2）** | 所有 tile 损失约 24% 密度，但只有 10 个真的需要差异化——**对绝大多数普通书签施加了没必要的代价** |
| **整体加大字号 / 行高（v4）** | 同行内 28px/40px tile 混排破坏对齐 |
| **只加大高频图标（v5）** | 同行其他 28px tile 不变，**但 pill 32px 在 28px 行内悬空**——视觉不齐 |
| **高频加淡橙背景色（v3 初版）** | 引入第三种背景色相，破坏"蓝 + 白"二色调色板 |
| **高频加淡橙底色 + 橙色边框（v3 第二版）** | 用户明确否决："页面已经出现三种颜色，很糟糕" |
| **高频加淡蓝文字药丸（v6）** | 用户最终选了字重方案，撤掉 |

### 二、最终方案

```css
.tile.bookmark.frequent .tile-label {
  font-weight: 700;
}
```

- **字号不变**（14px）
- **不加背景色**
- **不加边框**
- **不动图标 / 行高 / padding**
- **同色相家族保留**——只有蓝色文件夹 label 一种背景色

### 三、为什么不调字号

CLAUDE.md 第二条"少概念、少状态、少特例"——只改一个变量（`font-weight`），不引入字号/字重两个变量。**加粗是单变量，加粗+加字号是双变量**。

## 名单来源：本地点击计数

为了不依赖 `chrome.history` 权限（个人项目要保持轻量、不引入权限弹窗），新模块 `modules/usage-tracker.js` **在用户每次点击 bookmark 时自己计数**，存到 `chrome.storage.local`。

### 数据模型

```js
// chrome.storage.local["frequentBookmarks"]
{
  v: 1,
  records: [
    { url: "https://github.com", ts: 1700000000000 },
    ...
  ]
}
```

每次点击追加一条记录。**聚合（按 URL 计数）在读取时算**，不在写入时维护。

### 边界

| 常量 | 值 | 含义 |
|---|---|---|
| `WINDOW_MS` | 7 天 | 只有 7 天内的点击参与排名 |
| `RING_CAP` | 200 条 | 磁盘上最多保留 200 条记录，超出从最老丢弃 |
| `TOP_N` | 10 | "高频"集合最多 10 个 URL |
| `MIN_CLICKS` | 3 | 7 天内累计点击数 < 3 的 URL 不参与排名 |

### 为什么是 7 天 / 10 个 / 3 次

| 维度 | 决定 | 理由 |
|---|---|---|
| 时间窗 7 天 | 用户体感 | "最近常用"在心里的时间感是"这一两周"，再长就成"一直常用"——后者应该用搜索/快捷键 |
| Top 10 | 视觉密度 | 10 个高频在密集流里形成"提示带"，超过 10 视觉墙化（Dev 文件夹 6 个连成一片） |
| Min 3 次 | 防噪声 | 1-2 次的偶然点击不应被标为"高频"——否则用户每次随手点一个书签它就被永久标记 |
| Ring 200 条 | 配额 | 假设用户每天点 20 条书签，200 条 = 10 天的富余量；超出从最老丢 |

## ADR 边界遵守

| ADR | 本次是否违反 |
|---|---|
| 2026-09-04 — 不调顺序 | ✅ 不调顺序 |
| 2026-09-04 — 不动书签数据 | ✅ 只读 `chrome.bookmarks.getTree()`，从不写 |
| 2026-09-04 — 不加 chrome:// 管理功能 | ✅ 仅展示层 + 本地计数 |
| 2026-09-04 — 不引入 chrome.history 权限 | ✅ 自己计数，无需 history 权限 |
| 2026-09-04 — manifest 权限保持 | ✅ 仅用已有的 `storage` 权限 |

## 实施清单

- ✅ `modules/usage-tracker.js`（新增）— 点击埋点 + storage + top 10 计算
- ✅ `modules/render.js` — `render(root, topLevel)` 内部 `await getFrequentUrls()`；frequent 集合不经参数注入，无模块级缓存
- ✅ `main.js` — `init()` 串行 `await chrome.bookmarks.getTree()` → `await render(...)`（render 内部读 storage）
- ✅ `modules/links.js` — `onClick` 调用 `recordClick`，URL 取 `a.getAttribute("href")`（与 `node.url` 同源）
- ✅ `style.css` — 一行 `.tile.bookmark.frequent .tile-label { font-weight: 700 }`

## 已知未做的事

- **隐私/重置入口**：没有"清空我的点击历史"的 UI。如果未来需要，扩展 `usage-tracker.js` 加 `clearUsage()`，在 controls 旁挂一个按钮。
- **多窗口同步**：每个扩展实例读同一份 `chrome.storage.local`，自然同步——已 work。
- **跨设备同步**：`storage.local` 不跨设备。如要跨设备需 `storage.sync`（配额更小）——本次不做。
- **中键点击 `chrome://` / `chrome-extension://` 书签**：当前 `links.js` `onClick` 对 `event.button !== 0` 直接放行原生，但 chrome:// 从扩展页面原生点击仍被拦截——中键"在背景标签打开"会静默无反应。本次不动（pre-existing，未由本次 PR 引入）。
- **storage 配额超限路径**：`writeStore` 失败时会把 records 砍到 50 后重试一次，仍失败则只 `console.warn`。极端配额场景会丢历史，但本项目 200 条 × ~50B ≈ 10KB，离 10MB 配额很远。

## 关键教训

1. **方案密度迭代 7 轮才收敛**——v2/v3/v4/v5/v6 都作废，最终是 v3 字重版。CLAUDE.md "复杂度自省"里有过类似反思——**为"扫得慢"这一个目标，引入了 7 个变体**，最终发现最小代价（只改字重）就是答案。
2. **mock 数据会污染判断**——首字母彩色 pill 是 prototype 的占位，但 10 种彩色严重干扰了"高频背景色"的评估。**改成统一灰色后才看清真实效果**。下次 prototype 一开始就用中性占位。
3. **用户对"三种颜色"的反应很关键**——调色板色相数量 > 我预期的视觉权重。**单一背景色相是隐性约束**，写 ADR 时该明文。

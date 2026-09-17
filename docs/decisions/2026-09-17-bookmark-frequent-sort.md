# 常用书签视觉标记 — 文件夹内按点击次数排序方案

**日期**：2026-09-17
**状态**：已实施
**取代**：[2026-09-16-frequent-font-weight.md](2026-09-16-frequent-font-weight.md)

## 背景

新标签页加载后用户"扫得慢"——500-1000 条书签里眼睛找不到目标。

### 第一版（2026-09-16）的失败之处

原方案把 top-10 加粗（`font-weight: 700`），散落在 5+ 个文件夹里。评审发现：
- `font-weight: 700` 在密集 14px 流里是个弱 pop-out 信号
- 散落在不同位置，眼睛仍要扫全屏找加粗——把同一道题换了条轴，没真正解决
- 缺少 escape hatch（无 reset / toggle 入口）

详见 [2026-09-16-frequent-font-weight.md](2026-09-16-frequent-font-weight.md) 的设计过程与"散落加粗"评审记录。

## 新方案：文件夹内按点击次数降序排列

### 一、最终行为

对树中**每一个**有 `.children` 的节点（即每一个文件夹，包括 Bookmarks Bar / Other / Mobile 三个顶层容器）：

1. 子节点中的 URL 满足 `count ≥ MIN_COUNT` 的被取出
2. 这些 URL 按 `count` 降序排序
3. 排好的频用 URL 整体前置到文件夹最前面
4. 不满足阈值的 URL 和所有文件夹节点，**保持原顺序**留在后面

### 二、为什么这个方案

**用户的心智模型是"按文件夹分类"**——他们大概知道目标在哪个文件夹里，文件夹卡片已经把"找文件夹"这一步解决了。瓶颈是**文件夹内部的扫描**。

把频用书签挪到文件夹最前面：
- 单一眼动即可命中（"顶部 = 频用"）
- 自动传达强度（位置 = 排名 = count）
- 不引入新视觉变量（颜色 / 字重 / 图标大小全不动）
- 不破坏"在文件夹里找东西"的导航一致性

### 三、参数

| 常量 | 值 | 所在模块 |
|---|---|---|
| 时间窗口 | 7 天 | `modules/features/frequent-sort/usage-tracker.js` (`WINDOW_MS`) |
| 阈值 | 3 次 | `modules/features/frequent-sort/index.js` (`MIN_COUNT`) |
| 存储上限 | 200 条 | `modules/features/frequent-sort/usage-tracker.js` (`RING_CAP`) |

阈值定为 3 的理由：少于 3 次不构成"习惯"。1-2 次只是偶然——否则每次随手点一个就永久标记。

### 四、URL 规范化（修 2026-09-16 评审发现的 bug）

旧版"散落加粗"评审发现一个**真实的反向 bug**：
- 写盘用 `a.getAttribute("href")`——经 WHATWG 规范化（如 `github.com/`）
- 标注用 `node.url`——原始书签值（`github.com`，无尾斜杠）
- 结果：非规范 URL 的书签永远命中不到频繁集

新方案在 `modules/url.js` 的 `canonicalize()` 里**对两侧都做规范化**：
- `usage-tracker.js:recordClick(rawUrl)` → `canonicalize(rawUrl)` 后入队
- `frequent-sort.js:apply()` → `canonicalize(child.url)` 后再查 `counts.get()`

`canonicalize` 用 `new URL(url).href`，与 WHATWG 写回 `href` content attribute 时的形式一致。非 http(s) URL 返回 null（如 `chrome://`、`javascript:`）。canonicalize 单独放在 `modules/url.js`（不是 `usage-tracker.js`）是因为它不是"点击计数"概念，是"URL 身份"概念——任何未来需要 URL 比对的特性都应该从这里 import。

### 五、ADR 不变量遵守

| ADR | 本次是否违反 |
|---|---|
| 2026-09-04 — 不写 chrome.bookmarks 数据 | ✅ 仅展示层 + 本地点击计数 |
| 2026-09-04 — 不引入 chrome.history 权限 | ✅ 自己计数，无需 history 权限 |
| 2026-09-04 — 不加 chrome:// 管理功能 | ✅ 仅展示层 + 本地计数 |
| 2026-09-04 — 不动书签数据 | ✅ chrome 真实顺序从未被改动 |
| 2026-09-04 — 不调顺序 | ⚠️ **本次解除**——见 [2026-09-17-revise-bookmark-order.md](2026-09-17-revise-bookmark-order.md) |

### 六、特性开关与重置

用户可在页面右上角 ⚙ 弹出的特性设置面板里：
- 关闭"按使用频率排序"——立刻恢复 chrome 的原始顺序
- 点击"重置"——清空本地点击历史（开发调试用）

底层接口在 `modules/features/index.js`，具体特性实现在 `modules/features/frequent-sort/index.js`。详见 [2026-09-17-feature-plugin-architecture.md](2026-09-17-feature-plugin-architecture.md)。

## 关键教训

1. **基础原语（primitive）比样式细节重要**——加粗/颜色/图标都只是表面层；真正的解法是**空间结构**（顺序、位置、分组）。
2. **听用户解释他们的心智模型**——"我知道在哪个文件夹"是关键信号，让"文件夹内排序"成为唯一合理的选择，而不是"全局频繁区"或"散落高亮"。
3. **ADR 互相引用**——本次推翻 ADR 2026-09-04 的一条约束，专门写一份修订 ADR；不要在 ADR 里悄悄违反之前的 ADR。
4. **规范化 bug 是评审副产物**——主评审目标不是它，但对抗过程中发现了真实 bug。这种"评审副产物"值得显式记入 ADR，否则容易在重构中再次出现。
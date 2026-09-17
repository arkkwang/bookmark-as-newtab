# 修订 ADR 2026-09-04：解除"调顺序"约束

**日期**：2026-09-17
**状态**：已实施
**修订**：[2026-09-04-bookmark-hierarchy-visualization.md](2026-09-04-bookmark-hierarchy-visualization.md) 的"范围外"清单

## 原约束的精读

[2026-09-04-bookmark-hierarchy-visualization.md](2026-09-04-bookmark-hierarchy-visualization.md) 第 22 行明确把以下列为**范围外**：

> 增删改/移动书签、调顺序、重构层级、打标签、去重合并

理由是"本插件是书签访问工具（access），不是书签管理工具（management）"。判断标准：

> 这个功能是帮用户更快到达目标书签，还是改变书签本身？前者在范围内，后者不在。

## 为什么本次可以修订

本次新方案（[2026-09-17-bookmark-frequent-sort.md](2026-09-17-bookmark-frequent-sort.md)）具备以下性质，使它不违反原约束的**精神**：

1. **仍然是 access 工具**——目标是"帮用户更快到达目标书签"，与原 ADR 的范围标准一致
2. **不写 chrome.bookmarks**——chrome 真实书签顺序从未被改动
3. **仅在文件夹内部重排**——不跨文件夹调整，不打散文件夹结构
4. **数据驱动 + 过期窗口明确**——7 天窗口过了就重新评估，不会"永久改变"
5. **可解释**——按"近 7 天点击次数"排序是用户能验证的规则
6. **可逆**——通过特性设置关闭"按使用频率排序"即可瞬间恢复 chrome 原始顺序

原约束的"调顺序"主要担忧是**手动调整带来的隐性管理责任**（用户改了 chrome 顺序，扩展不知道，要同步/冲突/撤销）。本次是**展示层的派生顺序**，chrome 那边不知道也不需要知道——chrome 的真实顺序就是用户用 chrome 自己安排的样子，扩展只是在自己的视图里按本地数据做了临时排序。

## 保留的不变量

下列不变量**仍然成立**，本次修订不影响它们：

| 不变量 | 本次 |
|---|---|
| 不写 chrome.bookmarks 数据 | ✅ 仍然只读 `chrome.bookmarks.getTree()` |
| 不全局重排（不打散文件夹结构） | ✅ 仅在每个文件夹**内部**重排 |
| 不引入 chrome.history 权限 | ✅ 仍然本地计数 |
| 不引入新色相 | ✅ 仍然只有蓝白二色 |
| 不加 chrome:// 管理功能 | ✅ 仍然仅展示层 |

## 新约束（取代原"调顺序"那一项）

仅允许在文件夹**内部**按本地数据（当前为点击次数）做展示层重排，且必须满足：

- 不允许跨文件夹重排
- 不允许把任何节点从原文件夹移走
- 排序必须由本地数据驱动，不得"手动"硬编码
- 排序必须可在特性设置里关闭
- 不写 chrome.bookmarks

如果未来需要做任何超出上述范围的"顺序调整"，必须开新 ADR 重新讨论。

## 相关 ADR

- [2026-09-04-bookmark-hierarchy-visualization.md](2026-09-04-bookmark-hierarchy-visualization.md) — 原 ADR，本次修订其"范围外"清单
- [2026-09-17-bookmark-frequent-sort.md](2026-09-17-bookmark-frequent-sort.md) — 触发本次修订的具体方案
- [2026-09-17-feature-plugin-architecture.md](2026-09-17-feature-plugin-architecture.md) — 提供特性 toggle 入口的机制

## 关键教训

1. **ADR 的"约束"也需要被审视**——当年的约束可能基于当时的能力边界；能力扩展后，要主动评估是否值得修订，而不是默默绕过。
2. **修订 ADR 比悄悄违反 ADR 更尊重体系**——本次没在 2026-09-17-bookmark-frequent-sort.md 里直接"违反"原约束，而是显式开一份修订 ADR，理由与新约束一并写清楚。
3. **"access vs management" 这个边界仍然成立**——本次修订不打破 access/management 的边界，反而让 access 工具更纯粹（chrome 那边仍然是用户自己管理的）。展示层的派生顺序在 access 范围内。
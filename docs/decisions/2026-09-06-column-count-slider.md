# 列数滑动条 — 决策记录

**日期**：2026-09-06（评审后重构，本文为重构后最终版）
**状态**：已实施，真实 Chrome E2E 验证通过
**代码**：`modules/controls.js`（逻辑）、`newtab.html`（`.controls` 壳）、`style.css`（`:root` 配置与 `.controls` 样式）

## 决策

右上角滑动条直接控制网格列数，值持久化（跨重启保留）；重置按钮回到 auto。可调范围来自 `--columns-min/max/step`（`style.css :root`，现为 1–16），slider 元素自身就是运行时缓存。语义：**key 存在 = manual 且值为列数；key 不存在 = auto，存储本身就是模式标志**。

## 机制（完整推理在 controls.js 头注释与代码）

- 单源真理在 CSS。manual/auto 切换 = `:root` 上 `--user-columns` 的有无，`--columns: var(--user-columns, var(--columns-auto))` 由 CSS 完成回退与重算，JS 从不重渲染。
- 设变量必须放 `:root` 而非 `.folder-section`：元素自身声明压过继承值，用独立名字 + 祖先承载。
- 运行时状态只有一份 DOM，能派生的不镜像（v1 的 `manualActive` 模块变量已删）。
- 写流量分层：`input` 拖动走 200ms trailing debounce；`change`（松手）立即写穿——松手后马上点书签导航也不丢最后的值；reset 单击立即删。

## 已验证的关键事实（v1 踩坑，别再犯）

**自定义属性的 computed value 不解析数学表达式与容器单位**——`getPropertyValue("--columns-auto")` 返回变量替换后的原始 token 流（`"clamp(1, round(down, calc(...)), 14)"`），parseInt 必得 NaN，v1 因此「auto 模式滑块永不归位」。要「算出来的数」必须读真实属性的解析值：`gridTemplateColumns` 展开后就是 track 列表，**数 token 即列数，JS 零公式复制，天然免疫 drift**。

## 悬而未决

- cqi 在 `.folder-section` 实测解析为**视口宽**（`container-type` 元素回退到 viewport），auto 公式实际按视口宽而非卡片内容宽计算，style.css 推导注释「不严格成立」——修公式还是修注释，未定（与 responsive-column-width ADR 同一问题）。
- 触屏未优化（`:hover` 无意义；原生 range 可拖，够用）。

E2E 路径表与 v1→重构的完整过程在 git（提交 `9eb6b47`），需要时考古。

> **同日改版（部分 supersede）**：控件静默化——重置按钮并入数字点击、数字位常显数字、滑块去填充色。机制不变，交互见 `2026-09-06-quiet-column-controls.md`。

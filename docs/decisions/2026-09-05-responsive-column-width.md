# 响应式列宽 — 历史快照

**日期**：2026-09-05
**状态**：已实施；本文是探索记录。现码已漂移，**以 `style.css` 为准**：`--columns-auto` + `--columns: var(--user-columns, var(--columns-auto))` 可被列数滑动条覆盖（见 `2026-09-06-column-count-slider.md`），调参变量（`--columns-min/max`、`--col-min`、`--gap`）在 `style.css :root`，公式与就地推导注释在 `.folder-section`。

## 为什么其他方案不行（教训，不是历史）

- **离散 `@media` 断点**：1366/1536/1680 等尺寸落在断点缝里；分辨率 ≠ viewport 宽度（DevTools、半屏都会缩）。
- **vw / 精确像素公式**：漏算 padding/border/gap 会静默少列；任何 layout 改动都会让公式出错（曾实测 2K 屏只出 9 列）。
- **`auto-fill`**：列数不可 cap，4K 屏可到 25+ 列。

最终留下 **cqi + `round()` + `clamp()` 公式**：`N = (100cqi ∓ gap) / (col-min + gap)`，向下取整，卡在 min/max 内。浏览器算列数，CSS 一份公式。

## 复杂度自省（这份工作的主要教训）

为「4 个常见视口下不溢出」这一个目标，引入 3 个生僻 CSS 特性（`container-type` / `round()` / `cqi`）+ 7 行公式，改了 7 轮——**过度设计：把鲁棒性边界（开了 DevTools 的半屏 1366 等组合）当成了必须满足的硬约束**。个人项目只需要标准全屏下正确。

- **下次改列宽**：先改 `:root` 变量；别推翻方案，也别再往上加复杂度。若觉得公式是异味想换成浏览器原语，先想清楚 auto-fill 的 cap 问题怎么解决。
- 生僻特性门槛（`round()` Chrome 112+ / `cqi` Chrome 105+）对只跑自己 Chrome 的个人项目可接受。
- **悬而未决**：cqi 在 `.folder-section` 上实测解析为视口宽而非自身内容盒（见 column-count-slider ADR 反思），style.css 的推导注释因此「不严格成立」——修公式还是修注释，未定。

7 轮弯路细节在 git 历史，需要时考古。

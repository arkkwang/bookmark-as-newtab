# 列数控件静默化 — 决策记录

**日期**：2026-09-06
**状态**：已实施（待真实 Chrome 验证）
**代码**：`modules/controls.js`（逻辑）、`newtab.html`（`.controls` 壳）、`style.css`（`:root` 与 `.controls` 样式）
**取代**：`2026-09-06-column-count-slider.md` 的控件呈现与重置交互部分；机制（`--user-columns` = 模式、storage key = manual、auto 数字读 grid 真实解析值）不变

## 决策

右上角控件组继续降存在感，原则是**能派生的不画出来、能合并的控件不保留**：

1. **删掉重置按钮**（原圆形刷新图标）。"回自动"合并进数字：**点击数字 = 恢复自动**。
2. **删掉"自动"字样**。数字位永远显示数字——auto 模式下显示当时自动算出的列数（随窗口 resize 实时变化），manual 后显示拖到的数字。
3. **滑块轨道去填充色**：不再用彩色进度条表达"已选区间"，轨道是单色极浅灰；**位置只由中间的圆点（thumb）表达**。整组颜色用 muted slate 系。
4. 控件组常显（不悬停隐藏），靠"更少的元素 + 更素的颜色"减重，不做淡入动画这类额外的存在感。

交互收敛为一句：**拖 = 手动，点数字 = 回自动**。

## 交互规则

| 场景 | 数字位 | 滑块 thumb | 存储 |
|---|---|---|---|
| 打开页面，无手动记录 | auto 列数（随 resize 实时变） | 停在 auto 位置 | 无 key |
| 拖动滑块 | 拖到的数字 | 用户位置 | `manualColumnCount`（松手立即写穿） |
| 点击数字 | 回到当前 auto 列数 | 跳回 auto 位置 | key 删除 |
| 窗口 resize（auto 下） | 数字与 thumb 一起跟随重算 | 同左 | — |

> 有意为之的代价：自动/手动不再可区分。因为"点数字永远回 auto"，手动状态随时一键可撤，误拖不可怕。

## 机制要点（增量）

- **数字与 thumb 同源**：auto 读数统一走 `autoColumns()`（数 `.folder-section` 的 `gridTemplateColumns` token，见 v1 教训），`syncAutoUI()` 一次刷新 label + thumb。原 resize 只同步 thumb，现在数字同步跟随（改动点）。
- **点击数字 = 旧 reset 单击**：`applyAuto()`（删 `--user-columns`）+ `persistNow(null)`；在 auto 态点击是无害的 no-op（重新对齐当前布局）。
- `.slider-value` 从 `span` 改为 `button`（可聚焦、键盘可达）；可见数字即 accessible name，`title` 承载"点击恢复自动列数"提示。
- `syncThumb()` 不再写 `--value`：轨道无填充，CSS 里对应的 gradient 与 `--value` 回退已删。
- `:root` 调色板从"fill/empty"语义改为"track/thumb/hover/active"阶梯：静止最浅（thumb `#cbd5e1`），hover/拖动逐级加深，作为"可交互"的唯一反馈。

## 悬而未决

- 数字 hover 仅加深文字色（2026-09-06 微调：去掉底色 tint，hover 出现矩形色块与整页风格冲突），无任何盒子感；点击可发现性是否够，待真机感受后再调。
- thumb 静止色接近页面底色，能否"一眼定位"需真机确认；不行则把 `--ctrl-thumb` 上调一级。

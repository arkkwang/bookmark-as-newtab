# 响应式列宽 — 探索与决策记录

**日期**：2026-09-05
**状态**：已实施，但**过度复杂，需要后续简化**
**影响范围**：`style.css` 的 `.folder-section` 网格布局

**后续更新（2026-09-06）**：本文是历史快照，现码形态已漂移——`--columns` 改名 `--columns-auto`，新增 `--columns: var(--user-columns, var(--columns-auto))` 供列数滑动条覆盖（见 `2026-09-06-column-count-slider.md`），`--col-min` 改为 140px，`minmax()` 已移除。现码以 `style.css` `:root` 为准。

---

## 背景

新标签页的 `.folder-section` 是一个 CSS Grid，原本固定 10 列、每列 120px。在宽屏（2K/4K）上 10 列 × 大于 250px 的宽度会让单个 tile 过宽，密度反而太低。

**原始需求**：

> 屏幕宽的时候把卡片最大宽度提大一点，因为密度太高看得很糟心。

后续澄清为：宽屏要**更多列**（不是更宽的列），让每列维持 150-200px 的舒适宽度。

---

## 探索过程（一次很长的弯路）

为了把"宽屏多列"做对，**改了 7 轮**，每轮都试图修上一轮暴露的问题：

### 第 1 轮：离散 `@media` 断点

```css
@media (min-width: 1440px) { :root { --columns: 14; } }
@media (min-width: 1920px) { :root { --columns: 16; } }
```

**问题**：1366/1536/1680 这些常见尺寸都跳过了，没被任何断点覆盖。屏幕分辨率 ≠ viewport 宽度（DevTools、侧边栏、半屏都会缩）。

### 第 2 轮：把断点调低

```css
@media (min-width: 2560px) { :root { --columns: 14; } }
@media (min-width: 3840px) { :root { --columns: 20; } }
```

**问题**：阈值仍按"全屏 2K/4K"定，2K 屏带 DevTools 视口只有 ~2200，触发不到。

### 第 3 轮：vw 公式

```css
--tile-width: clamp(120px, 9vw, 320px);
```

**问题**：`9vw` 是个"调出来的数"，没有第一性原理推导。`320px` 等边界值也是魔法数。

### 第 4 轮：精确公式（带 vw 和 layout 减法）

```css
--tile-width: clamp(
  var(--tile-min),
  calc((100vw - 2 * var(--page-pad-x) - (var(--tiles-per-row) - 1) * var(--gap-x)) / var(--tiles-per-row)),
  var(--tile-max)
);
```

**问题**：用 2K 屏测试时只显示 9 列 + 右边空白。**漏算了 `.folder-section` 自己的 padding (8px) 和 border (4px)**。任何 layout 调整都会让公式静默出错。

### 第 5 轮：改用 Grid + auto-fill

```css
grid-template-columns: repeat(auto-fill, minmax(var(--tile-min), 1fr));
```

**问题**：浏览器算的列数没法 cap。4K 屏上可能塞 25+ 列。

### 第 6 轮：auto-fill 删了，回到 cqi 公式

```css
--columns: clamp(
  var(--columns-min),
  round(down, calc(100cqi / var(--col-target-w)), 1),
  var(--columns-max)
);
```

加了 `container-type: inline-size` 让 cqi 生效。

**问题**：在 1366 视口、target 150 的情况下溢出右边。**漏算了 gap**。`9 × 150 = 1350` 装得下，但 `9 × 150 + 8 × 4 = 1382` 装不下 cqi 的 1294。

### 第 7 轮：gap-aware 公式

```css
--columns: clamp(
  var(--columns-min),
  round(down, calc((100cqi + var(--gap)) / (var(--col-min) + var(--gap))), 1),
  var(--columns-max)
);
```

公式里把 gap 也算进去。**终于**在 1366/1920/2K/4K 都正确不溢出。

---

## 最终方案

`.folder-section`：

```css
.folder-section {
  container-type: inline-size;
  --columns: clamp(
    var(--columns-min),
    round(down, calc((100cqi + var(--gap)) / (var(--col-min) + var(--gap))), 1),
    var(--columns-max)
  );
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(var(--col-min), 1fr));
  gap: 0 var(--gap);
  padding: var(--gap);
  border: 2px solid var(--card-border);
  /* ... */
}
```

相关 `:root` 变量：

```css
--columns-min: 4;
--columns-max: 14;
--col-min: 150px;
--gap: 4px;
```

**公式含义**：`N = (cqi + gap) / (col-min + gap)`，向下取整，卡在 [4, 14] 范围内。`+gap` 项补偿了 `(N-1) × gap` 的间隙。

---

## 复杂度问题（**这是这次工作最该反思的部分**）

为了"在 4 个常见视口 + 各种边距情况下正确不溢出"这一个目标，引入的复杂度：

| 复杂度来源               | 表现                                                  |
| ------------------------ | ----------------------------------------------------- |
| 1 个新 CSS 概念          | `container-type: inline-size`                       |
| 1 个新的 CSS 函数        | `round(down, ..., 1)`                               |
| 1 个 cqi 容器查询单位    | 替换`100vw`                                         |
| 1 个`clamp()` 三元约束 | min/round/max                                         |
| 1 个有 gap 项的几何公式  | `(cqi + gap) / (col-min + gap)`                     |
| 3 个用户调参变量         | `--columns-min` / `--columns-max` / `--col-min` |

而**根本问题**只是：「根据视口宽度，列数从 4 到 14 之间自适应」。

### 为什么走到这一步

每轮都是**真实的 bug** 驱动的：

- 第 4 轮：用户报告"我 2K 屏只显示 9 列" → 实际是公式漏算 padding/border
- 第 6 轮：用户报告"150 target 右边溢出" → 实际是公式漏算 gap

所以每一轮迭代都是必要的，但**累加起来的总复杂度是不可接受的**。我们花了一整个对话迭代一个"列数自适应"问题，最终在 `.folder-section` 里塞了一个 7 行公式 + 一个不常见的 `round()` 函数 + 一个容器查询声明。

### 该有的对照

**问题**："宽屏多放几列，避免 tile 过宽。"

**最简方案**：用户写 3 行 `@media`，接受断点不连续的瑕疵。

- 优点：3 行代码，任何人立刻看懂
- 缺点：1366/1536/1680 没被覆盖，DevTools 缩窗口体验差

**实际方案**：cqi + 公式 + round + clamp。

- 优点：所有视口都正确
- 缺点：7 行公式 + 3 个非常用 CSS 特性 + 用户要懂 `round()` 和 `cqi` 才能调

**性价比明显是前者高**。这次过度设计，本质上是把"鲁棒性边界"当成了"必须满足的硬约束"，而忘了原始需求只是"宽屏密度调整"。

---

## 关键洞察

### 1. 鲁棒性边界 ≠ 硬约束

"在 1366 屏、target=150、开了 DevTools、半屏窗口、视口有滚动条"这些组合下，**不能保证 100% 不溢出**。但"在标准全屏状态下不溢出"是合理目标。为前者付出 7 行公式的代价，是把次要矛盾当主要矛盾。

### 2. 每个 bug 修复都在增加复杂度

`100vw → 100cqi`：+ 1 个 `container-type`
`100cqi 漏 padding` → `(100cqi + gap) / (col-min + gap)`：+ 1 个 `round()` + 1 个 `clamp()` 嵌套 + 多个变量

每一轮修复都"必须"，但**叠加起来整个机制变得难以维护**。下次有人改 gap 或 padding，可能又踩到同一个坑。

### 3. 复杂 CSS 公式是"代码异味"

CSS 里一旦出现 `calc(...) + var(--x) / (var(--y) + var(--z))` 这种嵌套表达式 + `round()` + `clamp()`，就说明在做 layout 引擎的工作——这部分应该用 `auto-fill` 这种**浏览器原语**完成，让浏览器知道意图（"塞到 150px 宽为止"）而不是给出公式。

### 4. 个人项目对"鲁棒性"的要求可以低

`chrome://bookmarks` 这种 chrome 自带组件需要处理 100 种奇怪 viewport + 200 种缩放组合。但**个人书签栏**只在 1 个用户（开发者自己）的几个常用尺寸下使用。过度设计是真实成本。

### 5. 复杂方案的"隐藏税"

`round()` 是 CSS Values 4 规范，Chrome 112+ / Firefox 118+ / Safari 15.4+ 才支持。`cqi` 需要 Chrome 105+ / Firefox 110+ / Safari 16+。**任何老浏览器直接显示回退值**——可能比"用 `@media` 但不完美"更糟。

---

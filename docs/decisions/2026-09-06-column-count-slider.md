# 列数滑动条 — 决策记录

**日期**：2026-09-06（同日评审后重构，本文为重构后的最终版）
**状态**：已实施，E2E 验证通过
**影响范围**：`newtab.html`、`style.css`（`.controls` 与 `:root` 列数变量）、`modules/controls.js`（新文件）、`main.js`、`manifest.json`、`README.md`

---

## 背景

新标签页的 `.folder-section` 是一个 CSS Grid，列数由 cqi 公式自动算（参考 `2026-09-05-responsive-column-width.md`）。auto 模式对 1366 / 1920 / 2K / 4K 都正确，但对**特定视口宽度下用户想要的密度**没有控制权——auto 永远按 140px 一列算，但用户可能想"再密一点"或"再松一点"。

**原始需求**：

> 在网页右上角做一个滑动条，然后滑动条旁边放一个刷新按钮。这边的逻辑是滑动条里边直接去控制我们当前页面显示的列数，并且这个数据需要持久化，如果用户不手动修改的话，它是一直生效的。如果说点击了旁边的刷新按钮，那就直接再次回到我们的自动计算的逻辑。

逐条拆开：
1. 右上角放一个滑动条（column count slider）
2. 滑动条旁边放一个刷新按钮（reset）
3. 滑动条直接控制页面显示的列数
4. 值需要持久化（跨浏览器重启保留）
5. 用户不主动改就一直生效（持久值的语义）
6. 刷新按钮点击 → 回到自动计算逻辑，**滑块滚动到自动列数对应的位置**

---

## 设计要点

### 1. 单源真理在 CSS

`style.css` 的 `:root` 定义了所有配置：

```css
:root {
  --columns-min:   1;
  --columns-max:   14;
  --columns-step:  1;
  --col-min:       140px;
  --gap:           4px;
}
```

- 滑动条的范围 / step 在 init 时读一次，直接写进 `slider.min/max/step` 属性——**slider 元素本身就是运行时缓存**，JS 不再持有模块级常量副本
- `.folder-section` 的 auto 公式也读这几个变量

### 2. 一个 CSS 变量镜像模式

```css
.folder-section {
  --columns-auto: clamp(1, round(down, calc(...), 1), 14);
  --columns: var(--user-columns, var(--columns-auto));
  grid-template-columns: repeat(var(--columns), 1fr);
}
```

- `manual` 模式：JS 在 `:root` 设 `--user-columns: <n>` → grid 用 N 列
- `auto` 模式：JS 移除 `--user-columns` → grid 用 `--columns-auto`（cqi 公式）

整个模式切换**只动一个 CSS 变量**，CSS 本身负责回退和重计算。设变量必须放在 `:root` 而不是 `.folder-section` 上——CSS 继承语义决定了元素自身的声明永远压过继承值，所以要用独立名字 + 祖先元素承载。

### 3. 运行时状态只有一份：DOM

- **mode**：`--user-columns` 在 `:root` 内联样式的有无就是 manual / auto，`isManual()` 直接读。v1 有一个 `manualActive` 模块变量镜像它——两份状态靠纪律同步，评审后删掉，只留 DOM 一份。**能派生的就别镜像。**
- **当前列数**：读 grid 的已解析属性（见 §5），JS 不算、不复制公式。
- **持久化值**：`chrome.storage.local` 是唯一副本，DOM 状态只在 init 时由它单向恢复。

### 4. 持久化用 `chrome.storage.local`，写流量分层

```js
chrome.storage.local.set({ [STORAGE_KEY]: n });    // manual
chrome.storage.local.remove(STORAGE_KEY);          // auto
```

key 存在 = manual 模式且值就是列数；key 不存在 = auto 模式。**存储本身就是模式标志**，不需要单独的 flag。

事件流 ≠ 写流量：

- 拖动过程的 `input` 事件流 → UI 即时更新（只动 DOM），持久化走 **200ms trailing debounce**——拖 10 秒也不会打几百次 storage IPC
- `change`（松手 / 键盘步进）→ **立即写穿**。保证松手后马上点书签导航，也丢不了最后的值
- reset 单击 → 立即 remove（单击不是风暴，不需要 debounce）

### 5. 读 grid 的解析值，而不是自定义属性（v1 的关键修正）

v1 实现读 `getComputedStyle(folder).getPropertyValue("--columns-auto")`，当时的假设是"自定义属性的计算值会解析出数字"。**实测不成立**：

```
getPropertyValue("--columns-auto")
→ "clamp( 1, round(down, calc((100cqi - 4px) / (140px + 4px)), 1), 14 )"
```

自定义属性的计算值是**变量替换后的原始 token 流**——数学表达式和容器单位在 computed-value 阶段不解析（这正是 `@property` 注册机制存在的原因）。所以 v1 的 `parseInt` 永远拿到 NaN → 滑块在 auto 模式永远不归位。**这就是"点击刷新按钮，滑块不动"的直接原因**——新需求其实是对这个 bug 的修复。

修正方案：读**真实属性**的解析值：

```js
const tracks = getComputedStyle(folder).gridTemplateColumns; // "112.5px 112.5px ..."（repeat 已展开）
const n = tracks === "none" ? 0 : tracks.trim().split(/\s+/).length;
```

浏览器自己完成了布局计算，JS 只数答案。好处：

1. **零公式复制**——JS 里没有 `(contentWidth - gap) / (colMin + gap)` 的影子，CSS 改公式 JS 自动跟随
2. **模式无关**——manual / auto 下读的都是实际布局结果，一个函数通用
3. **同步且新鲜**——`getComputedStyle` 强制 style recalc，模式切换后立刻拿到新值

### 6. 确定性时序：同步 setup + render 后 applyStored

`setupControls()` 完全同步（读 CSS 边界、挂监听器，无 IPC），返回 `applyStored()`：

```js
// main.js
const { applyStored } = setupControls();
const tree = await chrome.bookmarks.getTree();
render(root, topLevel);
applyStored(); // 此时 grid 已存在，thumb 定位必然成功
```

v1 是 fire-and-forget 的 async `setupControls()`，靠"同步段先跑完"的注释维持顺序，且存储值 `--user-columns` 实际写在 `await readStored()` 之后——和 `getTree()` 是并发 IPC，谁先完成不定。重构后**顺序是代码结构，不是注释承诺**。顺带修掉"首次加载 thumb 停在默认 50% 位置"的问题（v1 里 storage 先返回时 `.folder-section` 还不存在，读 thumb 静默返回后无人再同步）。

---

## 最终方案

### 文件改动清单

| 文件 | 改动 |
|---|---|
| `manifest.json` | permissions 加 `storage` |
| `newtab.html` | body 顶部加 `.controls`（滑动条 + 值 + 刷新按钮，`role="group"`） |
| `style.css` | `:root` 加列数配置与滑块配色；`.controls` 与 slider thumb 样式（含 `:focus-visible`）；`.folder-section` 公式 |
| `modules/controls.js` | 新文件。setupControls（同步）+ applyStored + setManual + setAuto + syncThumb + syncThumbToAuto + isManual + clamp + pctOf + persist/persistNow |
| `main.js` | `const { applyStored } = setupControls()`，render 之后调用 `applyStored()` |
| `README.md` | 文件树、CSS 变量、权限、新增列数滑动条说明 |

### 用户路径（E2E 实测）

| 触发 | 行为 |
|---|---|
| 首次访问 | label "自动"，slider 定位在实际自动列数上，page 自动列 |
| 拖到 12 | grid 立刻 12 列，label "12"，storage 在 debounce 后落 `manualColumnCount: 12` |
| 松手 | `change` → 立即持久化 |
| 刷新页面 | slider 回到 12（从 storage 读），page 12 列 |
| 点 ↻ | removeProperty → grid reflow 到 auto；thumb 读 grid 解析值跳到 auto 位置；label "自动"；storage 清除 |
| 拉宽窗口（auto 模式） | resize → thumb 跟随实际列数（只动 thumb，不写 storage） |
| 拉宽窗口（manual 模式） | 不响应，manual 是 sticky 覆盖 |

---

## 反思

### 1. 自定义属性的计算值不解析数学表达式

这是 v1 踩的坑，也是本次评审最大的发现。`var()` 替换发生在解析期，但 `clamp()` / `calc()` / `cqi` 这类需要在布局上下文里求值的表达式，在自定义属性的 computed-value 阶段保持原样。**需要读"算出来的数"时，读真实属性**（如 `grid-template-columns`），或者用 `@property` 注册类型（但容器单位在注册属性里同样不可用）。

### 2. 让浏览器算，JS 只数答案

v1 在"读 CSS 还是 JS 算"之间纠结（读 `--columns` 受 mode 切换影响；JS 算需要复制公式）。真正的第三条路：**读浏览器已经算好的真实属性**。`grid-template-columns` 展开后就是 track 列表，数 token 即列数。公式只在 CSS 一份，JS 零复制，天然免疫 drift。

### 3. 状态能派生的就别镜像

v1 的 `manualActive` 镜像 storage，代价是两份状态靠纪律维护。评审后改为从 DOM 派生（`--user-columns` 的有无）。派生 > 镜像：单一写入点，读永远一致。

### 4. 事件流 ≠ 写流量

`input` / `resize` 都是连续事件流，但只有**最后一个状态**需要持久化——trailing debounce + 提交事件（`change`）直写。resize 连"最后一个状态"都不需要写：模式没变，只需要 thumb 跟随。

### 5. 显式顺序优于并发 + 注释

v1 靠"同步段先跑完 + 注释解释"维持 `setupControls` 和 `render` 的顺序。重构后把依赖写进 API 形状里：同步 setup 返回 `applyStored`，main.js 在 render 后调用。

### 6. 另注：cqi 在 `.folder-section` 上解析为小视口宽度

E2E 中顺带确认：`container-type: inline-size` 元素**自身**的 cqi 并不解析为自己的内容盒宽度，而是解析为小视口宽度（最外层容器回退到 viewport）。所以 auto 公式实际是 `(视口宽 - 4px) / 144px` 取整，未计入页面 30px 内边距和卡片边框——实际列数比按内容宽度推导的多约半列。对现有视口验证过的宽度影响不明显，但这意味着 `style.css` 里的推导注释并不严格成立。是否修正（改公式或改注释）另议，见 `2026-09-05-responsive-column-width.md`。

---

## 仍有改进空间（下次顺手做）

1. **`--columns-max` 14 vs 4K**——4K 下 14 列封顶可能不够密。改 CSS 一行即可。
2. **触屏**——`:hover` 在触屏上没有意义；原生 range 触屏可用，未专门优化。
3. **cqi 视口回退**（见反思 6）——决定是修公式还是修注释。

---

## 关键文件位置

- 决策来源 / 推导：`docs/decisions/2026-09-05-responsive-column-width.md`（auto 公式的来历）
- 主入口：`main.js`
- 滑动条逻辑：`modules/controls.js`
- 公式 + slider 样式：`style.css` (`.folder-section` 和 `.controls` 块)
- 持久化 key：`chrome.storage.local["manualColumnCount"]`（存在 = manual + 值；不存在 = auto）

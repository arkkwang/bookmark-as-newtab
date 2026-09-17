# 特性插件架构

**日期**：2026-09-17
**状态**：已实施

## 背景

`frequent-sort` 是第一个对书签树做改动的"特性"。后续可能增加类似机制（如"最近添加置顶"、"长期未用变灰"、"手动置顶"）。如果每个特性都自己直接 hook 到 render / click handler / storage，会导致：

- render.js 与每个特性耦合
- links.js 与每个特性耦合
- 开关 / 重置逻辑散落
- 增加第 N 个特性时需要改 main.js / render.js / links.js

需要一套**最小**的抽象，让"加新特性"这件事不需要改框架代码。

## 方案：特性注册表 + 最小接口

### 一、模块结构

```
modules/
  features/
    index.js          ← 注册表：列出所有特性、缓存启用状态、分发调用
    frequent-sort.js  ← 一个具体特性（目前唯一）
  usage-tracker.js    ← 通用存储层，被 frequent-sort 使用
  url.js              ← canonicalize() — 共享的 URL 身份助手（写读两侧都要用）
  render.js           ← render() 入口处 await applyToTree()
  links.js            ← onClick 处 fan-out 到所有启用的 click recorder
  feature-controls.js ← ⚙ 按钮 + popover：列出所有特性 + 开关 + 重置
```

新增特性的流程：

**Tree-mutating 特性**（reorder / add / remove 子节点）—— 只动 2 个文件：

1. 在 `modules/features/` 加一个文件，实现下面的最小接口
2. 在 `features/index.js` 的 `FEATURES` 数组里追加

**Visual 特性**（给 tile 加 class / icon / style）—— 需要先扩 interface（增加如 `decorate(node, el)` 的 render hook），再按 tree-mutating 流程加。改动量 ≈ 3 文件（interface + 注册表 + render.js），但仍然不需要改 main.js / newtab.html / style.css 的整体结构。

视觉特性不会改 chrome.bookmarks 的元字段（url / title / dateAdded / dateLastModified / id / parentId / index）——只允许改 `.children` 顺序与节点的自定义字段。这是契约，由 review 把关，不是注册表强制。

### 二、特性接口（每个特性导出的最小契约）

```js
// 必填：
export const id = "frequent-sort";            // 唯一标识，用在 storage key
export const label = "...";                    // 设置 UI 显示名
export const defaultEnabled = true;            // 首次安装的默认状态

// 可选：
export const description = "...";              // 设置 UI 描述（tooltip / 副标题）
export function getClickRecorder() { ... }    // 返回 (url) => void
export async function apply(topLevel) { ... }  // 在 render() 入口前改树
export async function clear() { ... }          // 设置 UI 的"重置"按钮调用
```

注册表通过 `typeof === "function"` 检查决定是否调用可选方法——特性可以**只**用其中一部分。比如一个"长期未用变灰"特性可能不需要 `getClickRecorder`（它读 chrome.bookmarks 自带的 `dateLastUsed` / `lastVisitTime`），只需要 `apply()` 和 `clear()`。

### 三、注册表的关键决定

- **`FEATURES` 是单一来源**——增删改都在 `features/index.js` 的数组里。**顺序 = apply() 顺序** = 特性可观察到的修改顺序。
- **预加载 + 同步查询**——`init()` 一次性读 chrome.storage 把每个特性的启用状态载入内存；之后 `isEnabled()` 是同步的，点击 handler 不会阻塞。
- **`applyToTree(topLevel)` 是 async**——因为特性的 `apply()` 可能要读自己的存储（如 click history）。
- **存储 key 命名**——`feature.${id}.enabled` 在 chrome.storage.local 里。约定、不集中管理——每个特性对自己的 key 负责（如果它需要别的 key，自己管理）。
- **特性不应改 chrome.bookmarks 元字段**（url / title / dateAdded / dateLastModified / id / parentId / index）——只能改 `.children` 顺序、节点的自定义字段。**契约而非强制**，由 review 把关。

### 四、设置入口

页面右上角 ⚙ 按钮（与列数控制同一行）。点击展开一个简洁 popover，列出每个特性：

- 复选框（启用 / 关闭）
- 名称 + 一句话描述
- 如果特性有 `clear()`，显示"重置"按钮

特性切换 → 立刻触发 re-render（重新 `chrome.bookmarks.getTree()` + `applyToTree()` + 挂载）。不刷新整个页面，popover 不关闭。

popover 是 `.controls` 的子节点（不是 body 直接子元素）——`render()` 时 `root.replaceChildren(...)` 只清空 `#app` 内部，不会销毁打开的 popover。popover 用 `position: absolute; top: 100%; right: 0` 跟随 `.controls` 的位置，加新控件到 `.controls` 时不需要调 popover 偏移。

### 五、错误处理契约

- **`setEnabled(id, value)`** 写 storage 失败时回滚内存 cache 到原值，**并抛出错误**。调用方（`feature-controls.js` 的 checkbox change handler）必须 catch 并把 UI 回滚到 `isEnabled(id)`——否则 UI checkbox 会撒谎说"启用"但实际 storage 里没写。
- **`applyToTree(topLevel)`** 每个 feature 的 `apply()` 包独立 try/catch，抛错时 log + continue。一个 feature 的 bug 不应该空白整页。
- **`clearFeatureState(id)`** 抛错时由调用方（重置按钮）catch + warn；当前实现是 fire-and-log，但 UI 已经把重置作为单独动作处理。

### 六、不做的事（明确）

| 不做                              | 理由                                                      |
| --------------------------------- | --------------------------------------------------------- |
| 依赖注入容器                      | 特性是普通 ES module，import 是它的依赖获取方式           |
| 热注册 / 异步发现                 | 所有特性在`features/index.js` 数组里写死，编译期可见    |
| 特性优先级 / 冲突解决             | `FEATURES` 数组的顺序就是契约                           |
| 特性间通信                        | 特性 A 想读特性 B 的状态，自己 import B；不通过注册表间接 |
| 特性配置 UI（threshold 数字之类） | 常量写在特性文件里；调节用改代码 + git 提交的形式做       |

如果未来发现需要其中任何一项，再加。但**目前 YAGNI**——每个被否决的抽象都对应一个真实发生过的问题，没发生过的就不要提前建。

## ADR 不变量遵守

| ADR                        | 本次是否违反                                                                                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| 不写 chrome.bookmarks      | ✅ 特性只读不写                                                                                      |
| 不动书签数据               | ✅ 同上                                                                                              |
| 不引入 chrome.history 权限 | ✅                                                                                                   |
| 蓝白二色调色板             | ✅ 设置 UI 用现有色板，无新色相                                                                      |
| 不调顺序                   | ⚠️ 间接触发——具体方案见[2026-09-17-revise-bookmark-order.md](2026-09-17-revise-bookmark-order.md) |

## 关键教训

1. **抽象的边界 = 文件数 + 改动面**——这套抽象把"加新特性"的改动面收敛到一个新文件 + 一行 import。换以前的设计，加一个特性要改 4-5 个文件，diff 散落。
2. **预设不做的事比预设要做的事更重要**——明确写出"不做依赖注入 / 不做特性间通信"，让未来读代码的人知道这些不是疏漏，是有意识的选择。
3. **`typeof === "function"` 守卫 > 接口继承**——JS 没有真正的接口，多个特性可选方法自然用可选导出 + typeof 检查来表达，比 TypeScript interface 更轻。

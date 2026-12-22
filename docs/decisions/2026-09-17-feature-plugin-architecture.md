# Feature 架构：独立生命周期与宿主扩展点

日期：2026-09-17
状态：已实施；替代此前 apply / decorate / mount 与每次输入整页重渲染的方案。

## 设计原则：Feature 相互透明

独立 Feature 不直接依赖彼此。移除一个 Feature 及其注册项，不应要求修改其他 Feature 的实现。不要读取其他 Feature 的配置、私有 DOM、CSS 类或内部状态来推断其行为。

需要协作时，先找出不涉及具体业务的公共能力，由宿主提供。**如果无法自然地抽象出公共能力，优先放弃这项联动，而不是把跨 Feature 的业务判断搬进主干。** 评审时可检查：去掉具体 Feature 的名字后，接口及其规则是否仍能解释清楚？

例如，宿主可以合并条目的隐藏声明并发布可见列表，但不决定“搜索命中时是否展开文件夹”。折叠只声明隐藏范围，搜索只消费可见列表，两者都不需要知道对方是否启用。

## 职责边界

应用负责读取书签、构造基础 DOM、原生导航和发布通用事件。Feature 负责自己的 UI、计算、样式与状态。应用不读取 Feature 私有标记、不生成具体 Feature 的 CSS 类。

```text
main.js
  ├─ features/index.js             只注册具体 Feature
  │    └─ runtime.js               启停、持久化、样式、订阅和视图可见性
  ├─ bookmark-view.js              读取 → 渲染前订阅 → 基础渲染 → 渲染后通知
  ├─ render.js                     只生成 DOM 与 node/element 映射
  └─ links.js                      原生链接处理与通用点击通知

features/
  folder-collapse/
    index.js                       文件夹按钮、折叠记录与隐藏范围声明
  search/
    index.js                       输入、焦点、DOM 高亮与清理
    match.js                       纯匹配与排序
    style.css                      输入框与高亮样式
  frequent-sort/
    index.js                       频率排序策略与订阅
    usage-tracker.js                本 Feature 私有点击历史存储
```

## Feature 接口

```js
export const id = "example";
export const label = "特性名称";
export const defaultEnabled = true;
export const description = "可选说明";
export const stylesheet = new URL("./style.css", import.meta.url).href; // 可选

export function setup(ctx) {
  // 只订阅本 Feature 需要的事件。
  // 在 ctx.controlsSlot 内创建自己的控件。
  return () => { /* 清理自己的 UI、事件监听、计时器及视觉效果 */ };
}

export async function clear() { /* 可选：重置持久化数据 */ }
```

`setup` 与返回的 disposer 可以是同步或异步；afterRender、可见视图、bookmarkClick 回调是同步通知，beforeRender 回调允许异步。

ctx 仅提供：

| 能力 | 契约 |
| --- | --- |
| `controlsSlot` | 当前 Feature 独享的 DOM 插槽，由 runtime 创建和移除 |
| `controlsElement` | 宿主控件区元素；用于判断点击是否属于控件，不依赖宿主选择器 |
| `onBeforeRender(callback)` | 接收本次渲染的树副本，可调整顺序；不改书签元数据，不写 chrome.bookmarks |
| `onAfterRender(callback)` | 回调接收 `(items, setHiddenItems)`；`items` 为完整的 `{ node, element, labelElement }[]`，节点只读 |
| `onVisibleItems(callback)` | 接收按渲染顺序排列的可见条目，只消费结果，不反过来声明隐藏范围 |
| `onBookmarkClick(callback)` | 接收 URL；只处理主页面中无修饰键的左键书签点击 |

所有订阅均返回取消函数，runtime 也会在释放实例时统一清理。ctx 不提供重渲染、书签读取、根 DOM 替换等能力。

## 宿主渲染

`bookmark-view.refresh()` 从读取开始分配版本号。读取完成、beforeRender 完成以及异常路径都检查该版本，旧请求不能覆盖新页面或替换当前错误状态。

beforeRender 按 Feature 注册顺序执行。每个回调在独立副本上运行，成功后才采用结果；异常不保留部分修改。执行期间若 Feature 被关闭，也不采用它的结果。

`render()` 无 Feature import、无 Feature 字段条件判断。它构造标题、文件夹与书签元素，并返回数据和元素的映射。宿主在提交 DOM 后调用 `afterRender(items)`。当前渲染失败时通知空映射，让视觉 Feature 释放旧引用。

## 配置与跨窗口通知

`modules/config.js` 封装 `chrome.storage.local`，提供 `get(key)`、`set(key, value)`、`remove(keyOrKeys)`、`keys(prefix)` 和 `subscribe(prefix, callback)`。各 Feature 自己定义键名和业务规则。配置模块不保存第二份状态，也不决定是否刷新页面。

`subscribe` 只转发 local 区域匹配前缀的变更，每次通知提供一批 `[key, { oldValue, newValue }]`，删除时没有 `newValue`。本窗口写入也会收到通知，处理通知只更新视图，不回写存储。订阅方应在读取初始快照前开始监听，保护读取期间收到的变更，并在关闭及初始化失败时取消监听。

首个接入方是文件夹折叠。`folder.collapsed.<书签 ID>` 存在即表示折叠。切换父文件夹时按书签树删除全部后代文件夹的键，不依赖当前窗口的缓存。重置按前缀清除记录，其他窗口通过同一订阅恢复展开，无需重载。Feature 开关、布局和点击历史仍使用原有机制。

## 视图可见性

- `onAfterRender` 始终收到完整视图。调用 `setHiddenItems(items)` 用当前视图中的条目对象替换本 Feature 的整份隐藏声明；传空集合即撤回。每个 Feature 只有一份声明，不能直接写条目的 `hidden` 属性。
- 宿主等所有同步渲染回调完成后，合并各声明的并集，统一更新 DOM，再通过 `onVisibleItems` 发布结果。只要还有一个 Feature 声明隐藏，条目就不可见。这里的可见性不指滚动位置或是否在屏幕内。
- 每次提交新视图都会发布一次（包括空视图）。同一视图内只有可见列表发生变化时才再次发布；新启用的订阅者立即收到当前结果。更新可见性不重读书签、不重新排序、不替换 DOM。
- 关闭 Feature 时自动撤回它的声明；新视图提交后，先前的声明和旧回调持有的写入函数失效。

## 搜索

搜索只订阅 `onVisibleItems`，只匹配当前可见条目。可见列表变化时按条目身份复用拼音索引并重新应用当前查询。输入只计算匹配和更新已有元素，不调用宿主刷新、不重新读取书签或 storage、不触发排序，也不修改书签节点。

查询统一小写、中文转无声调拼音；输入法组合期间去除拼音分隔引号、空格和逗号。原始查询仅保留用于文字高亮。

匹配串：`标题 + URL + 全拼 + 首字母 + 全拼`，以空格分隔。得分：`2 × 最长公共子串长度 + 最长公共子序列长度`。仅高亮前 5 个正分结果，同分按页面顺序。无字段额外权重；同音中文采用相同拼音查询。

搜索保存自己的 DOM 效果，清空、禁用或重新收到视图时撤销；拼音命中用背景提示，原标题中实际出现的连续片段用 mark 提示。没有 `_searchHit` 等写入书签节点的中间字段。

Chrome 新标签页地址栏优先获得焦点。搜索挂载时尝试聚焦；点击页面非交互区域后聚焦搜索，尊重控件、链接、修饰键和文本选区。

## 频率排序与 Usage Tracker

频率排序在 setup 中订阅 beforeRender 与 bookmarkClick。使用记录、时间窗口、记录上限、聚合和持久化都由其目录内的 usage-tracker 管理。

Usage Tracker 当前没有独立用户功能或其他消费者，因此不独立注册成 Feature，也不放公共层。关闭频率排序同时停止接收新的点击；关闭前已经接收的记录允许完成写入。原有 `clickHistory` 存储键和数据格式保持不变。

## 启停与失败

- init、启停、重置和整体释放进入同一个生命周期队列，避免重叠挂载与关闭。
- 启用时先准备独立实例，再持久化启用状态，成功后才发布其订阅；准备或存储失败不会把关闭状态改成开启。
- runtime 回收插槽、样式和订阅；Feature 自己负责 setup 失败时的监听器/计时器等副作用回滚，正常路径通过 disposer 清理。
- 启动时某个 Feature 失败会记日志并保持该实例关闭，不阻断其余 Feature 或基础页面。
- 关闭实例后先撤下活动订阅再清理资源；单个回调或 disposer 抛错不阻断其他 Feature 或原生导航。
- 含 beforeRender 订阅的 Feature 启停/重置要求宿主刷新，runtime 返回布尔值给设置 UI。纯视觉 Feature 不重渲染；新启用时立即获得当前视图。
- CSS 随实例加载和移除。公共布局、配色与设置弹窗属于应用层，具体样式属于 Feature 自己。

## 验证

`node test/folder-windows.cjs` 使用 Playwright 在 Chromium 临时配置中加载真实扩展，验证三窗口同步、父级重置后新窗口读取的状态和跨窗口重置。可用 `BROWSER_EXECUTABLE` 指向支持加载解压扩展的完整 Chromium。

`node test.mjs` 覆盖匹配、输入法、原始树不变、输入不触发读取或重渲染、视图更新后重新高亮、启停并发、挂载失败清理、存储失败回滚、异步渲染旧结果丢弃，以及关闭频率排序停止记录点击。

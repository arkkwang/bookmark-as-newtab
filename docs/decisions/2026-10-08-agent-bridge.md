# Agent 书签访问：Agent 发起接入，Token 两种传入方式

状态：扩展 1.1.0 / MCP 0.2.0 源码与临时 npm 安装包的完整隔离验证通过；尚未发布 0.2.0，未切换用户当前安装。见[验证记录](2026-10-08-agent-bridge-verification.md)。

## 有效产品约定

- 扩展只管理“允许 Agent 访问书签”。页面没有“保存并连接”或“断开”操作。
- 默认把 Token 给 Agent，由 `bridge_pair(token)` 发起配对；可选用 `BOOKMARK_BRIDGE_TOKEN` 预配，首次书签操作自动使用。空 env 合法，不是配置错误。
- 两种方式使用相同校验，不能绕过本地开关。Token 在本机持久保存，但运行时授权仅由当前 MCP 进程持有；服务重启后需重新传入或由环境变量提供。
- 书签操作属于扩展后台，不依赖新标签页。Token 不开放日常编辑入口，提供复制 Token 和明确的配对指令。

## 接入结构

`Agent ⇄ stdio ⇄ MCP 动态回环服务 ⇄ 签名邀请唤起扩展入口 ⇄ 扩展后台 ⇄ chrome.bookmarks`

参考 Playwright 的 Agent 发起接入方式，而不是让扩展启动时持续寻找固定端口。保留 WebSocket 作为必要的进程间通道：STDIO 无法直接访问浏览器 API，Native Messaging 则增加宿主注册与进程协调。

1. MCP 启动时监听 `127.0.0.1:0`，由系统选择空闲端口；每进程生成随机路径。
2. Token 格式 `bm2.<extension-id>.<256-bit-secret>`，携带路由信息，避免硬编码开发目录对应的扩展 ID。
3. `bridge_pair` 或预配后的首次书签操作生成 60 秒 HMAC 邀请，绑定回环地址与过期时间。浏览器启动 URL 的 fragment 仅包含地址、过期时间和签名，不包含 Token。
4. 服务调用浏览器可执行文件打开扩展入口。后台检查地址、签名、时效、重放、本地开关和当前 Token 后才建通道。签名入口会从地址栏移除；成功后页面自动关闭。
5. MCP 等待真实握手成功才报告 `connected: true`。状态查询无启动/授权副作用。后台未就绪、Token 错误、浏览器选错等返回失败，不把发现工具当成接入成功。

默认选择标准安装位置的 Chrome。可用 BROWSER、USER_DATA_DIR、PROFILE 三个 BOOKMARK_BRIDGE 前缀环境变量指定浏览器/配置文件。不关闭用户浏览器、不要求调试端口、不读取 profile 文件。

## 生命周期与权限

- 浏览器后台启动不创建 WebSocket，也没有定时轮询或 alarms；manifest 移除 alarms 权限，保留 Chrome 116+ 的 WebSocket 活动保活能力。
- 每 20 秒心跳仅用于已获许可的通道。后台终止或浏览器重启后，由仍持 Token 的 MCP 在下一次操作之前重新唤起入口；不假定 worker 永久存活。
- 用户契约只有开关：开启时持 Token 的 MCP 可访问，关闭时全部读写失败。关闭会立即断开当前通道；重新开启后，仍持 Token 的 MCP 在下一次操作前自行重建通道，不需要用户再交一次 Token。没有额外的“撤销 / 重新授权”状态，也没有单独的撤销通知消息。开关关闭期间，MCP 的调用会拉起配对入口并在入口页显示被拒原因。
- 每次 Chrome 书签 API 调用前再次核验持久权限、Token 和会话状态。已经提交 Chrome 的在途操作无法取消；没有自动回滚。
- 每个浏览器配置文件仅接纳一个活跃 Agent 会话。多张书签页面共用后台，不竞争 socket；不同 MCP 进程可启动不同端口，但第二个会话须等待用户先关闭再开启开关。
- 重建通道只发生在发送书签请求之前；请求已发送后遇到断线或超时，绝不自动重放写入。

## 升级与诊断

本次协议版本为 2，必须配套扩展 1.1.0 与 MCP 0.2.0。旧 0.1.0 的固定端口、裸 Token 以及浏览器主动轮询协议不再使用。保留原本的 64 位密钥时，UI 会包装为包含扩展 ID 的新 Token；旧的非标准密钥重新生成。

CSP 只增加 `ws://127.0.0.1:*`；后台仍严格限制邀请地址与签名。UI 用 `getManifest()` 检查当前已加载的后台与 CSP，旧 manifest 或消息接收端不存在时保留面板并提示扩展管理页重载，不再抛出 setup 错误导致入口消失。

升级涉及 npm 发布、用户 MCP 配置/进程和浏览器扩展重载，均与代码交付分开授权。不能把临时 tarball 安装成功当成公共 npm 已可用，也不能把隔离浏览器结果当成用户当前安装已升级。

## 操作边界

保留 get/search、create/update/move/remove、status/pair 工具。写入接收 1–100 条 items，默认 dryRun，支持 expectedRevision；以实时 Chrome ID 定位。

`bookmarks_move` 的 `index` 是「移动后它位于目标位置的第几位」（0 起，省略即追加到末尾），不是 chrome.bookmarks.move 的原生序号。同父级向后移动时原生语义按移除前的列表计数（`BookmarkModel::Move` 会 `index--`，原位与后一位视为不动），直接透传会让预演与执行结果差一位、并拒掉“移到最后”。simulate() 为每个操作记录换算后的原生序号，预演与执行共用同一次计算。

Chrome 没有批次事务、回滚或 exactly-once 保证。超时/断线后先读回。4 MiB 消息上限，32 个在途请求；超大树未压测。修改后已有页面视图仍需刷新。包只包含九个 server 文件（含 package.json），不含扩展资产、用户凭据或书签；许可证仍为 UNLICENSED。

## 参考

- [Playwright 扩展说明](https://github.com/microsoft/playwright/blob/main/packages/extension/README.md)
- [MCP relay 与浏览器入口启动](https://github.com/microsoft/playwright/blob/main/packages/playwright-core/src/tools/mcp/cdpRelay.ts)
- [后台获准后才创建通道](https://github.com/microsoft/playwright/blob/main/packages/extension/src/pendingConnection.ts)

借鉴其进程职责与接入顺序，未直接复制实现；本项目的运行时 `bridge_pair`、签名邀请和书签权限控制是自己的协议。

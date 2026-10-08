# Agent 书签访问验证：协议 2

## 当前结论与发布状态

扩展 1.1.0 / MCP 0.2.0 的源码及临时 npm 安装包，均完成真实 Chromium 全链路验证。**尚未发布 0.2.0，也未升级用户当前安装。**本轮查询 npm latest 仍为 0.1.0；旧包不能使用新协议。未提交 Git、重载用户扩展、改动用户 MCP 配置/服务或真实书签。

本记录取代先前的“固定 18765 端口 + 扩展主动重连”验收。之前旧方案通过的测试不作为新协议可用证据；隔离测试通过也不代表真实用户安装已部署。

## 测试形态

- Windows 本机 chromium-1223，临时浏览器配置文件与扩展副本，真实产品 service worker。
- 正常全链路测试直接使用产品 manifest，不修改 CSP、端口或后台入口，不注入测试 worker。
- 真正调用 MCP 子进程的 `bridge_pair`/书签工具；MCP 真正通过浏览器可执行文件打开临时入口，测试代码不代替它打开入口。
- 两轮：直接运行本地源码；将 0.2.0 `npm pack` 后，在仓库外通过 `npx --package <tgz>` 安装并运行同一全链路测试。
- 图形浏览器窗口复用标准系统启动路径；不触碰用户 profile。成功后入口自动关闭，随后测试真实 Chrome 书签 API。

## 已通过的使用断言

| 场景 | 证据 |
| --- | --- |
| 扩展开启但没有 Agent 请求 | 无配对入口、无后台固定端口轮询；manifest 不含 alarms。 |
| 运行时 Token | 默认 MCP 配置无 env；无凭据读取返回 AUTH_REQUIRED；`bridge_pair` 接受完整 Token，真实入口鉴权后返回 connected。 |
| 环境变量 Token | 服务启动和 status 查询不拉起浏览器；首次书签读取自动发起配对，无需先调用 bridge_pair。 |
| UI 配置 | Token 可复制；可选勾选环境变量；没有“保存并连接”。查看了真实面板截图，凭据掩码、配置默认折叠。 |
| 不依赖页面 | 成功入口自动关闭；没有任何该扩展页面时，真实 get/search/create/update/move/remove 通过。 |
| 写入保护 | 默认预演不改变 revision；非空文件夹删除保护、显式应用和递归删除通过。 |
| 同父级调顺序 | 真实浏览器内对同一文件夹连续移动（前移两位、回到开头、前移一位、末位追加）后，读回顺序与 index 声明的落点一致；见下方的本轮修订。 |
| 空闲后台 | 无页面、无请求空闲 35 秒后仍可读取。 |
| worker 终止 | CDP 强制终止后立刻断开调试，MCP 下次读取前重新拉起入口并恢复，不依赖 alarm。 |
| 浏览器重启 | 重启同一隔离 profile 后，MCP 下次访问重新配对，真实读取成功。 |
| 用户关闭权限 | 两种模式的读写都失败；仅重新开启开关即恢复（下一次操作自行重建通道），不需要重新交 Token。 |
| 拒绝写入无副作用 | 重新开启后搜索确认关闭期间的 MUST NOT EXIST 书签不存在。 |
| 错误环境 Token | 扩展入口显示 INVALID_INVITATION，MCP 返回 PAIR_TIMEOUT，状态保持未认证，无书签访问。 |
| 错误与日志 | 两轮正常浏览器全链路均无页面 console error/pageerror；MCP stderr 不含 Token。 |

## 用户报告错误的升级回归

另用两份**故意损坏、独立临时副本**复现升级问题，不替换上面正常全链路的产品 manifest：

- 旧 CSP `connect-src 'self'`：新 UI 检查已加载 manifest 后提示在扩展管理页重载，Token 复制不可用，不尝试 WebSocket，不抛 feature setup 错误。
- 后台有注册但无消息接收端：新 UI 捕获 `Could not establish connection / Receiving end does not exist`，保留面板并提示检查后台与重载；不再令功能入口消失。

`upgrade-test.mjs` 两项通过。这验证错误处理，不等于已查明用户那三条历史错误各自发生的具体时刻。

## 自动测试与命令

- `node test.mjs`：PASS，0 failures。
- `node --test test/agent-bridge-connection.mjs modules/features/agent-bridge/server/test.mjs`：12 项通过。覆盖 Token 路由/签名/过期、拒绝非回环地址、动态端口隔离、Origin 和密钥校验、重复通道、超时不重试、两种授权方式、断线后的自动重建通道、握手失败/启动失败、真实 stdio 工具发现、每次 API 权限校验、异步鉴权期间关闭与重复写入拦截。
- `server/browser-test.mjs`：本地源码全链路通过。
- `server/package-test.mjs`：九文件发布白名单检查 + 仓库外 npx tarball + 同一全链路通过，无发布动作。
- `server/upgrade-test.mjs`：旧 manifest、缺少消息接收端的友好失败验证通过。
- `git diff --check`：通过；只有既有 CRLF 提示。

浏览器命令（默认使用普通窗口，临时 profile）：

```bash
export PLAYWRIGHT_MODULE='C:/Users/win11/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core/index.mjs'
export BROWSER_EXECUTABLE='C:/Users/win11/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe'
node modules/features/agent-bridge/server/browser-test.mjs
node modules/features/agent-bridge/server/package-test.mjs
node modules/features/agent-bridge/server/upgrade-test.mjs
```

可设置 `BOOKMARK_TEST_SCREENSHOT` 保存掩码面板截图。正常与升级测试均在结束时删除临时 profile 和扩展副本。

## 调试中发现的实际问题

最初用 headless 浏览器测试系统命令唤起入口，现有无头实例未接收该外部导航，导致 PAIR_TIMEOUT。切换为符合桌面用户场景的普通窗口后，真实配对通过；没有用 Playwright 的 page.goto 绕过产品启动器。

入口会立即清除 fragment 并在成功后关闭，原测试只统计带 fragment 的导航漏计成功访问；改为按入口路径统计。升级回归原先用 role 定位折叠区域内不可见按钮造成测试超时，改为按 DOM 检查 disabled；未放宽产品行为断言。

## 复核后的两处修订（同日）

复核发现协议承诺与工具语义各有一处需要收紧，按用户确认处理后重跑了全部验证。

1. **契约只保留开关。** 原先“关闭开关即撤销当前 MCP 凭据、重新开启后必须显式配对”的承诺在通道已经断开时无法成立（没有可通知的对象），实现也从未做到。现在只承诺：开关开启时持 Token 的 MCP 可访问，关闭时读写全部失败；重新开启后由仍持 Token 的 MCP 在下次操作前自行重建通道。随之删除 `unpair` 撤销消息、relay 的 `onRevoke`、`bridge.status().revoked` 与 `ACCESS_REVOKED`，并同步 agent-bridge README、server README 与 ADR 的文案。代价：开关关闭期间每次 MCP 调用都会拉起一次配对入口并在入口页显示被拒原因。
2. **`bookmarks_move` 的 index 改为“移动后所在的位置”。** Chromium `BookmarkModel::Move` 对同父级向后移动会 `index--`（且原位与后一位视为不动），原来把工具 index 原样透传给 `chrome.bookmarks.move`，使预演与实际差一位、“移到末位”被误判为越界。现在 simulate() 为每个操作记录换算后的原生序号，预演与执行共用同一次计算，工具说明写明 index 语义。

重跑结果（Node v22.23.2，chromium-1223，临时 profile）：

- `node test.mjs`：PASS，0 failures。新增同父级 index 用例；把换算改回透传，该用例即失败，确认它不是空断言。
- `node --test test/agent-bridge-connection.mjs modules/features/agent-bridge/server/test.mjs`：12 项通过（撤销用例改写为“断线后下次操作自动重建通道”）。
- `server/browser-test.mjs`：通过，含新增的 `PASS same-folder reorder: previewed position matches the applied order`；关闭开关阶段改为断言“读写失败，且仅重新开启开关即恢复访问”。
- `server/package-test.mjs`：通过，九个文件白名单不变，仓库外 npx tarball 全链路通过。
- `server/upgrade-test.mjs`：两项通过。
- `git diff --check`：通过（仅既有的 CRLF 提示）。

## 尚未完成与限制

- 发布 0.2.0、用户扩展重新加载，以及当前 Agent 的 MCP 升级/重启尚待明确授权；公共注册表安装后的实际用户环境验证未完成。
- Chrome 116 最低版本依据 WebSocket worker 生命周期支持要求，未单独安装该版本测试。系统休眠/唤醒、非 Windows、Edge、自定义多 profile 与 headless 唤起未验收。
- 旧裸 Token 需重新从新版 UI 复制为带扩展 ID 的 `bm2.…` Token；不能沿用旧配置值冒充兼容。
- 当前每个浏览器配置文件仅一个活跃 Agent 会话。错误邀请的具体原因显示在浏览器入口；为避免未认证回报通道，MCP 侧只收到限时等待失败。
- 4 MiB 上限和超大书签树未压测；批量写无事务/回滚，权限关闭不能撤回已提交 Chrome 的单次操作。
- `browser-test.mjs` 依赖 MCP 启动器把入口交给 Playwright 管理的那个浏览器实例。环境里若已残留启动器拉起的 Chromium（同一临时 profile 被占用），入口不再进入 Playwright 的页面集合，表现为 PAIR_TIMEOUT 或不同阶段的随机失败；清理残留进程后本轮全绿。仍未定位启动器何时会另起实例而不是交给已有实例。
- 测试结束时删除临时目录失败原先会抛错并掩盖真实断言结果，已改为打印路径与错误码后继续。

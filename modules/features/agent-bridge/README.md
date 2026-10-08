# 允许 Agent 访问书签

开启扩展中的访问开关，把 Token 给 Agent，由 Agent 发起配对。书签操作在扩展后台执行，**无需保持新标签页打开**。

本协议需要扩展 1.1.0 和 MCP 0.2.0、Chrome 116+、Node.js 22+。0.1.0 的固定端口协议不兼容；本次发布与真实用户环境升级状态见[验证记录](../../../docs/decisions/2026-10-08-agent-bridge-verification.md)。

## 安装 MCP

在 Agent 中添加以下 stdio 服务并启用 `bookmarks`。Token 不是必填配置，不需要手动启动服务。

```json
{
  "mcpServers": {
    "bookmarks": {
      "command": "npx",
      "args": [
        "-y", "--package", "@arkkwang/bookmark-agent-bridge@latest",
        "bookmark-agent-bridge", "--stdio"
      ]
    }
  }
}
```

首次下载需要联网；部分 Windows 客户端需将 `npx` 改为 `npx.cmd`。配置固定使用 npm `latest` 标签，不写死版本，装到的始终是当前最新发布版；未发布的改动不会被该命令拉取，不要用 npm 命令冒充已部署，开发时可将 command 设为 `node`、args 设为本仓库 `server/main.js` 的绝对路径。

## 两种 Token 方式

### 运行时交给 Agent（默认）

1. 在新标签页 ⚙ 开启 **允许 Agent 访问书签**。
2. 展开 **Agent 访问**，点击 **复制 Token** 或 **复制配对指令**，交给你信任的 Agent。
3. Agent 调用 `bridge_pair({"token":"完整的 bm2.… Token"})`。
4. MCP 自动打开一个临时扩展配对入口。验证成功后入口自动关闭；工具返回 `connected: true`，再调用 `bookmarks_get` 验证真实读取。

Token 包含扩展标识和随机密钥，不是书签 ID 或摘要。不要回显、记录或公开分享。MCP 进程重启后，运行时 Token 不会自动保留，需要再次提供。

### 环境变量预配（可选）

展开 **MCP 配置**，勾选 **在环境变量中预配 Token（可选）**，复制包含以下字段的配置到 Agent：

```json
"env": {
  "BOOKMARK_BRIDGE_TOKEN": "完整的 bm2.… Token"
}
```

首次调用书签工具时自动使用该 Token，无需先调用 `bridge_pair`。`bridge_status` 只读状态，不打开浏览器或自动授权。两种方式走同一验证流程，**空 env 是合法的运行时配对模式**。

## 访问与恢复

- 扩展不启动 Agent，也不轮询固定端口。MCP 先监听动态回环端口，再把签名邀请交给扩展。只有合法邀请且开关开启时，后台才建立通道。
- 配对后关闭书签页或临时入口不影响访问；浏览器需运行。后台终止或浏览器重启后，仍持有 Token 的 MCP 在下一次访问前重新发起接入，不重放已发送的操作。
- 契约只有开关：开启时持 Token 的 MCP 可访问，关闭时读写全部失败。重新开启后，仍持 Token 的 MCP 在下一次操作前自行重建通道，不需要再交一次 Token。开关关闭期间的调用会拉起配对入口并在入口页显示被拒原因。
- 已提交给 Chrome 的在途写入不能撤回。多个新标签页共享一个后台；每个浏览器配置文件同时接纳一个 Agent 会话。若要更换 Agent，先关闭再开启访问开关，再让新 Agent 配对。

## 浏览器选择与排障

默认查找标准安装位置的 Google Chrome（Linux 也尝试 Chromium）。服务通过浏览器可执行文件打开配对入口，不终止或重启已有浏览器。

如果扩展位于其他浏览器或配置文件，可在 MCP env 中指定：

| 变量 | 用途 |
| --- | --- |
| `BOOKMARK_BRIDGE_BROWSER` | 浏览器可执行文件的完整路径，如 Chrome、Edge 或 Chromium。 |
| `BOOKMARK_BRIDGE_USER_DATA_DIR` | 浏览器用户数据根目录；非默认数据目录时设置。 |
| `BOOKMARK_BRIDGE_PROFILE` | 配置文件目录名，如 `Default` 或 `Profile 1`；不是显示昵称。 |

| 现象 | 处理 |
| --- | --- |
| `AUTH_REQUIRED` | 把扩展 Token 给 Agent 调用 `bridge_pair`，或设置可选环境变量。 |
| `INVALID_TOKEN` | 从新版扩展复制完整的 `bm2.…` Token，旧的裸密钥不包含路由信息。 |
| `PAIR_TIMEOUT` | 查看浏览器配对页的具体拒绝原因；核对开关、Token、扩展是否重载、浏览器/配置文件是否选对。不要把超时说成成功。 |
| `INVALID_INVITATION` | Token 不匹配或邀请过期，请复制当前 Token 并重新配对；后台不会连接该地址。 |
| `SESSION_BUSY` | 另一 Agent 已占用该扩展，先关闭再开启访问开关，再让新 Agent 配对。 |
| CSP 仍为 `connect-src 'self'` / 后台不存在 | 在 `chrome://extensions` 重新加载扩展，刷新新标签页不会更新 manifest。面板会显示升级提示，不会因 setup 抛错而消失。 |
| npm 404 / 启动失败 | 确认 npm `latest` 至少为 0.2.0、网络和 Node 可用，查看 MCP 客户端启动日志。 |

## 安全边界

Token 不写入浏览器启动 URL；入口只携带短时 HMAC 签名邀请，绑定地址和过期时间。后台验证仅限 `ws://127.0.0.1:<动态端口>/bridge/<随机标识>`，检查签名、过期、重放和本地开关后才发送握手。服务再次校验 Host、扩展 Origin、随机路径与密钥。每次调用书签 API 前还会检查持久化权限和当前 Token。

## 工具

| 工具 | 输入与用途 |
|---|---|
| `bridge_status` | 无参数；真实鉴权状态、协议版本与动态端口；不触发配对 |
| `bridge_pair` | `token`；Agent 主动通知扩展并等待真实配对完成，不回显凭据 |
| `bookmarks_get` | 无 `ids` 时返回整树；`ids: [...]` 精确读取，`subtree: true` 包含子树 |
| `bookmarks_search` | `queries: [...]`；对标题和 URL 做不区分大小写的子串搜索，逐查询返回总数和结果。`limit` 默认 100，上限 200 |
| `bookmarks_create` | `items: [{parentId,title,url?,index?,ref?}]`；不传 URL 建文件夹，否则建书签 |
| `bookmarks_update` | `items: [{id,title?,url?}]`；至少修改一个字段，不把文件夹转为书签 |
| `bookmarks_move` | `items: [{id,parentId,index?}]`；index 是移动后所在的位置（0 起，第 1 位就是 0），不传 index 追加到末尾 |
| `bookmarks_remove` | `items: [{id,recursive?}]`；非空文件夹必须显式 `recursive: true` |

四种写工具均接受：

- `items`：1–100 条，输入顺序执行；单条也是一个元素的数组。
- `dryRun`：默认 `true`，只模拟并返回逐项变更；显式 `false` 才写入。
- `expectedRevision`：可选，使用 get/search/dryRun 返回的 `revision`；若当前树已变化则整批拒绝。建议从预演到写入时携带它。

按实时读取返回的 ID 定位，不按 URL 隐式批量匹配，也不假定书签栏是哪一个 ID。批量创建可声明 `ref: "folder"`，同批后续条目用 `parentId: "$folder"` 引用；实际写入结果返回 Chrome 分配的新 ID。ref 只在本次创建批次内有效。

## 示例：修改书签标题

先调用 `bookmarks_get({})`，取得目标书签 ID。以下以 `123` 为例，使用时换成实际 ID。

调用 `bookmarks_update` 预演：

```json
{"items":[{"id":"123","title":"工作邮箱"}],"dryRun":true}
```

检查返回的 `results`，确认修改正确。再调用同一工具，将预演返回的 `revision` 填入 `expectedRevision`：

```json
{
  "items": [{"id":"123","title":"工作邮箱"}],
  "dryRun": false,
  "expectedRevision": "替换为预演返回的revision"
}
```

## 结果与失败

读工具返回树或逐项结果，以及结构指纹 `revision`。写入成功返回：

```json
{"status":"applied","atomic":false,"results":[{"index":0,"status":"completed","node":{"id":"123","title":"工作邮箱"}}],"retrySafe":false,"revision":"执行前指纹"}
```

- 预演为 `status: "preview"`，逐项 `change` 显示 before/after；它不会保留一个待执行计划。
- 整批先校验，再执行。输入无效、节点不存在、受保护根节点、非法 URL、目录循环等，写入前拒绝。
- 运行中出错则停止，返回 `partial_failure`，逐项状态为 `completed`、`failed`、`not_executed`。MCP 结果同时标记 `isError`，已有成功操作不会回滚。
- `NOT_CONNECTED`：通道尚未就绪；由 Agent 用 Token 发起配对。
- `STALE_REVISION`：重新读取、检查变更，不沿用旧预演。
- `TIMEOUT_OUTCOME_UNKNOWN` / `DISCONNECTED_OUTCOME_UNKNOWN`：可能已有操作写入。**先读取当前状态，不自动重试写入。**

Chrome 不提供批次事务，revision 检查也不能锁住其他设备同步或用户同时编辑。没有自动撤销；删除前如需恢复依据，应由调用者保存读取结果。

## 技术边界

WebSocket 消息上限 4 MiB，最多 32 个在途请求；超大书签树未压测。书签修改后，已有页面视图需刷新。权限不涉及 Chrome debugger，不读取浏览器 profile 文件。

开发与验收见 [架构决定](../../../docs/decisions/2026-10-08-agent-bridge.md) 和 [验证记录](../../../docs/decisions/2026-10-08-agent-bridge-verification.md)。

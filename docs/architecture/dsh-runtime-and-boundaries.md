# DSH 运行机制与边界

[文档中心](../README.md) · [工作台与交付](../product/workbench-and-delivery.md) · [场景验收](../verification/acceptance-scenarios.md) · [五端统一架构](five-platform-architecture.md)

**Argo 负责把用户的目标、可用材料和决定组织成一项工作。DeepSeek Harness（DSH）负责在会话中调用模型和工具完成执行。** 运行时把进度、错误与文件清单通过 `Argo Protocol` 返回给客户端。

---

## 1. 一条请求怎样变成文件

| 环节 | Argo 的职责 | 用户可以核实什么 |
| --- | --- | --- |
| 发起 | 将要求、空间、当前身份和本轮材料送到本地运行时 | 在哪条对话里发起，带了哪些信息 |
| 调度 | 由单宿主内的 Supervisor / Worker 并发池按接管策略与并发额度分配会话，必要时排队；原对话回复走续聊流程 | 已开始、仍在排队，或没有启动 |
| 执行 | DSH 按需使用计划、资料读取、检索、脚本、子代理和文件写入能力 | 当前动作、已完成步骤、失败原因 |
| 交付 | 汇总回复和工作区文件，经视图投影推送到对应对话 | 能否打开实际文件，文件内容是否满足要求 |
| 决定 | 用户在原对话继续修改、停止或签收 | 本轮执行结果和交付决定各有记录 |

### 对话、运行和文件

一条对话对应一条工作记录（Ticket），关联 Argo 会话、DSH 会话和隔离工作区。`Main chat` 按空间保留，`Side chat` 单独创建。每次实际执行有独立的运行编号和追踪号。同一对话的多次执行可以共用工作区。

工作区中的 `docs/` 放置本轮参考快照，`MANIFEST.md` 记录资料清单，`output/` 用于生成交付文件。继续执行时会刷新参考快照，保留已有产物。用户保存文件会更新工作区内的当前内容，系统没有为每次保存自动生成不可变版本。

| 运行结果 | 对话阶段 | 对用户的含义 |
| --- | --- | --- |
| 尚未开始 | `waiting` 或 `queued` | 主对话待命，或新工作等待执行名额 |
| 正在处理 | `working` | 持续返回步骤、文字或文件清单 |
| 需要澄清 | `awaiting_answer` | 等待用户补充关键信息后再继续 |
| 本轮完成 | `awaiting_review` | 等用户核对，仍可追问和修改 |
| 失败、结果不确定或执行时运行时重启 | `blocked` | 先核对未完成步骤与已有产物 |
| 用户停止 | `ended / stopped_by_person` | 已中断，不能计为签收 |
| 用户签收 | `ended / completed` | 用户接受本次交付，没有触发对外发布 |

---

## 2. 单宿主并发池与接管策略

每个客户端只启动 **1 个** 本地运行时宿主，由 [`WorkerPoolManager`](../../runtime/src/kernel/pool.ts) 管理 **1 个 Super Agent（Supervisor）+ N 个隔离 Worker 节点**：

- 默认并发数为 **3**，可配置范围为 **1–8**。
- 新建并行任务超过并发上限时进入排队（`queued`），有空闲槽位后自动出队；人工续聊可直接进入原会话。
- 同一会话同时只允许一轮在途执行（单飞锁）。
- Supervisor 持有显式编排工具（`pool_dispatch`、`pool_list_workers`、`pool_inspect_worker`、`pool_send_worker`、`pool_stop_worker`）协调子任务，同时对外聚合星舟状态。

桌面端对话列表的更多菜单提供接管策略，决定自动触发是否启动工作（工具权限由另一套策略控制）：

| 策略 | 普通自动触发 | 工作台明确发送的要求 |
| --- | --- | --- |
| `AUTO` | 可以接管并执行 | 执行 |
| `OBSERVE` | 只记录判断 | 执行 |
| `OFF` | 忽略未明确指定的触发 | 仍可执行（不会中止已经在途的工作，需要停止请点击停止操作） |

---

## 3. BYOK 模型配置（零 `~/.dsh` 前置）

[`runtime/src/kernel/config.ts`](../../runtime/src/kernel/config.ts) 提供统一的 BYOK（Bring Your Own Key）配置能力：

- 客户端只需配置 `baseUrl` + `apiKey`（及可选 `model` / `protocol`），无需预先配置 `~/.dsh` 或依赖外部 Agent 服务。
- 自动识别并兼容 **Anthropic Messages**（如 `https://api.deepseek.com/anthropic`）与 **OpenAI Chat Completions**（如 `https://api.deepseek.com/v1`、`https://api.openai.com/v1`、OpenRouter、Ollama、vLLM 等）两类接口。
- 密钥仅存于宿主安全存储（Node 宿主采用 `0o600` 权限密钥文件，iOS 使用 Keychain，Android 使用 Keystore），协议与界面永远只暴露脱敏后的视图（`apiKeyMasked`）。
- Node 宿主把已保存的配置注册为 DSH 模型适配器 `argo-byok`（[`plugin/byokProvider.ts`](../../runtime/src/plugin/byokProvider.ts)、[`plugin/openaiWire.ts`](../../runtime/src/plugin/openaiWire.ts)），工单的 `modelLabel` 为 `argo-byok/<model>`。`POST /v1/config/test` 成功只说明地址与鉴权此刻可用；连接测试通过不代表执行器读取了同一份配置，保存后以实际执行的 `modelLabel` 和模型服务收到的请求为准（见 [UI09、UI10](../verification/ui-parity.md#按操作验收)）。
- 执行失败由运行时统一分类，并在工单、Worker 与运行事件上投影 `errorCode`（`ARGO_RUN_ERROR_CODES`，见 [`kernel/runErrors.ts`](../../runtime/src/kernel/runErrors.ts)）。客户端按该字段决定提示与恢复入口，不匹配上游返回的文本；`errorDetail` 已去除宿主已知的凭据。
- **Node 宿主的凭据桥接**（[`runtime/src/plugin/credentialBridge.ts`](../../runtime/src/plugin/credentialBridge.ts)）：经 harness 自身路由执行的情况（`deepseek-official`，例如没有在设置页保存配置、而以 `ARGO_DSH_PROVIDER=deepseek-official` 启动）由 harness 的 credentials 服务（`$DSH_HOME/.credentials.yaml`）或环境变量 `DEEPSEEK_API_KEY` 解析密钥，不读取 Argo 的配置存储。`PUT /v1/config` 保存密钥时同步写入该服务；运行时启动时把 Argo 已持有的密钥补交给尚无凭据的 harness，已有的 harness 凭据不会被启动覆盖。桥接只在 `baseUrl` 与该路由实际发往的部署同源时转发，第三方端点的密钥不会被送往 DeepSeek。在设置页保存过的配置由 `argo-byok` 适配器执行，不经过这条路。

---

## 4. 能否沿用原会话

| 运行时返回 | 客户端应怎样处理 |
| --- | --- |
| `resumed` | 已命中现有 DSH 会话或成功恢复原会话，可以提示继续处理 |
| `SESSION_BUSY` | 先核对当前运行，保留待发送内容，避免反复提交 |
| `CONTEXT_ISOLATION_REQUIRED` | 所有者变化或本轮缺少上轮的资料标识。重新核对可用资料，必要时创建干净的新会话 |
| `WORKSPACE_MISSING` | 工作区已丢失，说明原文件可能不可用，由用户选择重新开始 |

同一个对话标题、同一个事项编号或旧回复仍可见，都不足以证明 DSH 已恢复。对照时检查会话标识、工作区和本轮返回的恢复状态。

---

## 5. 当前实现的边界与限制

1. **运行环境与宿主形态**：
   - 桌面端（macOS / Windows）通过便携 Node 24 随包启动 DSH Cordis 插件（默认 `127.0.0.1:4310`，验收模式支持隔离端口与数据目录），暴露 `/v1/rpc`、`/v1/config`、`/v1/pool/*` 及兼容 `/v1/*` 接口与 SSE 事件流。
   - `runtime/src/host-embedded/` 是零 Node 依赖的嵌入式运行时核心：iOS 与 Android 已在端内 Headless WebView 中启动它并经 `Argo Protocol` 通信，纯静态 Web 目前仍通过 HTTP 连接本机或局域网网关，尚未接入 Worker 桥接。
2. **工具权限**：
   - 默认 `superagent` 模式允许工作区写入并可使用脚本、联网等工具，插件检查路径参数使操作收敛于隔离工作区。显式配置 `readonly` 才使用受限工具集。审批历史不能证明用户逐次授权了所有动作。
3. **资料传递**：
   - 新建 Side chat 时若未指定平台，可能带入已连接平台的本地快照。原对话追问只重新提交本轮所选文档，资料集合缩小时可能触发 `CONTEXT_ISOLATION_REQUIRED`。生成企业建议时会提交当前身份在空间内可读的资料正文，验收请使用非敏感材料。
4. **身份与记忆隔离**：
   - 目标、建议和偏好已支持按范围保存。建议生成使用空间规范，不主动注入个人记忆。当前本地身份与可选连接令牌尚未对接真实企业级鉴权、跨设备撤权与集中审计服务。
5. **大文件预览与防截断写保护**：
   - 运行时最多返回文本文件的前 256 KiB，超出后标记 `truncated: true`。`argo-rpc` 的 `workspace.write` 已在协议层强制校验 `expectedEtag` 并拒绝覆盖截断文件；各客户端 UI 需同步提示只读或部分预览状态，防止误覆盖完整文件。
6. **持久化现状**：
   - 当前仍基于工作区文件与本地 JSON 存储（`store.ts`、`identity.ts`），尚未完成向单库 SQLite（WAL）事件溯源的迁移。

---

## 6. 实现依据

- 协议与内核：[`protocol.ts`](../../runtime/src/protocol.ts) · [`kernel/config.ts`](../../runtime/src/kernel/config.ts) · [`kernel/pool.ts`](../../runtime/src/kernel/pool.ts) · [`kernel/router.ts`](../../runtime/src/kernel/router.ts) · [`kernel/llmClient.ts`](../../runtime/src/kernel/llmClient.ts) · [`kernel/runErrors.ts`](../../runtime/src/kernel/runErrors.ts)
- 宿主与插件：[`launcher.ts`](../../runtime/src/launcher.ts) · [`plugin/index.ts`](../../runtime/src/plugin/index.ts) · [`plugin/byokProvider.ts`](../../runtime/src/plugin/byokProvider.ts) · [`plugin/openaiWire.ts`](../../runtime/src/plugin/openaiWire.ts) · [`host-embedded/index.ts`](../../runtime/src/host-embedded/index.ts) · [`workspace.ts`](../../runtime/src/workspace.ts) · [`superagent.ts`](../../runtime/src/superagent.ts)
- 配置模板：[`argo-superagent-patch.yml`](../../runtime/config/argo-superagent-patch.yml) · [`argo-p0-patch.yml`](../../runtime/config/argo-p0-patch.yml)

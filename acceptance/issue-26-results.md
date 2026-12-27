# 五端验收记录 · #26

对应问题：Windows 在设置页保存模型配置后，发送与重试仍然失败。只记录实际执行过的路径。真实推理使用临时密钥，密钥只存在于仓库外的临时文件并在测试后删除；本文只保留脱敏结果。

## 复现与修复（Node 宿主运行时）

脚本：全新数据目录启动 `runtime/dist/launcher.js`，无环境变量凭据、无 DSH 登录。模型服务为回环替身，只记录收到的鉴权与模型名。

| 步骤 | `main`（fe09524） | 本分支 |
| --- | --- | --- |
| A 未配置直接发送 | HTTP 200，工单 `blocked`，`modelLabel=deepseek-official/deepseek-v4-flash`，`no API key for provider route "deepseek-official"` | HTTP 200，`blocked`，`modelLabel=argo-byok/deepseek-chat`，`errorCode=MISSING_CREDENTIAL` |
| B `PUT /v1/config` | HTTP 200，`configured:true`，`apiKeySet:true` | 同左，视图只含掩码 |
| C 保存后新会话 | `blocked`，模型路由仍为 `deepseek-official`，上游 0 次请求 | `awaiting_review`，上游收到保存的密钥与模型 |
| D 重试 A 的旧工单 | `blocked`，上游 0 次请求 | `awaiting_review`，上游收到保存的密钥与模型，`dshSessionId` 不变 |
| E 切换到 OpenAI 协议后新会话 | `blocked` | `awaiting_review`，`Authorization: Bearer` 为新密钥，不带 `x-api-key` |
| F 重启后新会话 | `blocked` | `awaiting_review`，沿用已保存配置 |

根因：保存的 BYOK 配置没有注册为 DSH 的模型适配器，会话实际使用 `deepseek-official` 路由。本分支把配置注册为 `argo-byok` 适配器，保存配置时释放空闲会话，重试时按已保存路由恢复。HTTP 层两种情况下都返回 200；差异在工单状态、实际模型路由与上游请求。回归用例见 [`byok-launcher.test.mjs`](../runtime/test/byok-launcher.test.mjs)（真实启动器 + 真实 DSH 会话落盘）。

## 真实模型（GLM，OpenAI 与 Anthropic 两种线路）

隔离的 Node 宿主，经 `PUT /v1/config` 保存配置，与设置页写入路径相同。

| 场景 | 结果 |
| --- | --- |
| `POST /v1/config/test` | HTTP 200，`ok:true`，返回模型列表 |
| 首次发送（配置后） | `awaiting_review`，`modelLabel=argo-byok/GLM-5.3-Flash`，工作区 `output/check9.md` 为 `1159` |
| 同一会话改用错误密钥回复 | `blocked`，`errorDetail=OpenAI-compatible endpoint returned HTTP 401`，`errorCode=INVALID_CREDENTIAL` |
| 恢复密钥后重试同一句 | `awaiting_review`，文件改为 `917`，`dshSessionId` 不变，`errorDetail`/`errorCode` 清空，用户消息不重复 |
| 签收 | `ended / completed` |
| 切换 Anthropic 线路新会话 | `awaiting_review`，`output/anth.md` 为 `1159` |
| 清除密钥后发送 | `blocked`，`errorCode=MISSING_CREDENTIAL` |
| 不存在的模型 | `blocked`，`errorCode=MODEL_OR_CONFIG` |
| 无法连接的地址（127.0.0.1:9） | `blocked`，`errorCode=NETWORK_UNAVAILABLE` |

失败分类对照真实上游：Anthropic 线路的错误文本是上游原文（`令牌已过期或验证不正确`、`[1211][模型不存在…]`），客户端无法按文本判断，因此由运行时统一投影 `errorCode`，Windows 只读该字段。回环用例另覆盖上游 401 响应体回显密钥的情况：`errorDetail` 中被替换为 `[REDACTED]`，启动器日志不含密钥。

## 本地检查

| 范围 | 命令 | 结果 |
| --- | --- | --- |
| 运行时 | `npm test`（含 `build:embedded`） | 33/33，通过 |
| Web | `npm run check && npm test && npm run build` | 通过，45 项测试 |
| macOS | `swift build`、`swift run ArgoCoreTests` | 通过 |
| iOS | `swift run ArgoIOSCoreTests` | 6/6 |
| Android | `./gradlew :app:testDebugUnitTest` | 25/25 |
| 演示数据 | `node acceptance/verify-no-demo-data.mjs` | 177 个文件通过（含 `web/dist`） |
| Windows `Argo.Core.Tests` | `dotnet test`（.NET 8.0.428 SDK，与 CI 同版本） | 17/17 |

## GitHub 工作流

UI Acceptance 在本分支上的运行结果、截图与 Apple 结果包以对应运行记录的 Artifacts 为准。合并前需核对四个作业全部通过，并确认 Windows 作业产出的 `byok-settings-saved.png`。

## 仍需单独判定的项目

- Windows 真实推理只在本地或 `windows-test-server` 上用本人账号验证；工作流使用回环模型替身，只证明界面、随包运行时、DSH 工具写入与恢复入口，不证明外部提供商可用。
- macOS 与 Web 当前直接展示 `errorDetail` 文本，尚未按 `errorCode` 映射为可操作提示。
- DSH 启动时的 `permission (@deepseek-ai/dsh-permission-presets)` 未激活告警在 `main` 上同样存在，与本问题无关，另行处理。

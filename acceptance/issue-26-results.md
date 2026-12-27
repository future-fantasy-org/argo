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

真实上游的限流也核对过一次：GLM 账户达到 5 小时用量上限时，OpenAI 线路返回 `HTTP 429`，Anthropic 线路返回 `[1308][已达到 5 小时的使用上限…]`，两者都投影为 `errorCode=QUOTA_OR_RATE_LIMIT`。上表的成功路径取自修复会话竞态之前的同一次运行；竞态修复之后再次用真实模型复测时账户仍在限流期内，成功路径以回环回归用例为准。

## 保存配置后立即重试

PR 的 Runtime 作业偶发失败：失败后保存新密钥并立刻重试，`POST …/reply` 返回 `500 session "…" is already owned by an active write handle`，工单停在 `blocked` 但 `errorDetail` 为空。本地用 1–5 ms 轮询可复现，12 次里出现 4 次。

原因有两处。保存配置时释放空闲会话调用的 `dispose()` 是异步的，会话写句柄要等循环退出后才释放，紧接着的 `resume` 撞上未完成的释放。回复处理先清空工单上的错误再派发，派发失败后工单没有任何原因。

修复：保存配置时等待释放完成（有上限）；仍被占用的会话返回 `409 SESSION_BUSY`；派发失败的回复把失败原因写回工单。同一压测 40 次全部返回 200 并到达 `awaiting_review`。回归用例见 [`byok-launcher.test.mjs`](../runtime/test/byok-launcher.test.mjs) 中的 `reconfiguring the provider and retrying at once…` 与 `a reply that cannot be dispatched…`。

## 本地检查

| 范围 | 命令 | 结果 |
| --- | --- | --- |
| 运行时 | `npm test`（含 `build:embedded`） | 35/35，通过 |
| Web | `npm run check && npm test && npm run build` | 通过，45 项测试 |
| macOS | `swift build`、`swift run ArgoCoreTests` | 通过 |
| iOS | `swift run ArgoIOSCoreTests` | 6/6 |
| Android | `./gradlew :app:testDebugUnitTest` | 25/25 |
| 演示数据 | `node acceptance/verify-no-demo-data.mjs` | 177 个文件通过（含 `web/dist`） |
| Windows `Argo.Core.Tests` | `dotnet test`（.NET 8.0.428 SDK，与 CI 同版本） | 17/17 |

## GitHub 工作流

PR CI（仓库检查与 DCO、运行时、Web、Apple 核心、Windows 核心）在 05346a1 上全部通过。UI Acceptance 为手动触发，按提交记录如下；只把四个作业都通过的运行记为通过。

| 运行 | 提交 | Web | Android | Windows | Apple |
| --- | --- | --- | --- | --- | --- |
| [52054109374](https://github.com/future-fantasy-org/argo/actions/runs/52054109374) | 63d1c95 | 通过 | 通过 | 通过（含零环境变量保存配置后的交付） | 失败：macOS 卡在 `descendants(matching: .any)` 全树查询，快照超时；iOS 被跳过 |
| [52056553786](https://github.com/future-fantasy-org/argo/actions/runs/52056553786) | f1c2da7 | 通过 | 通过 | 通过 | 失败：空态按 id 定位已通过；「关闭航海图」不可点击，见 #34；iOS 被跳过 |
| [52057990790](https://github.com/future-fantasy-org/argo/actions/runs/52057990790) | bcf23d3 | 通过 | 通过 | 通过（恢复路径） | 失败：显示器步骤把 `displayplacer` 输出当成 JSON |
| [52059049780](https://github.com/future-fantasy-org/argo/actions/runs/52059049780) | cc6670d | 通过 | 通过 | 通过 | 同上 |
| [52060375642](https://github.com/future-fantasy-org/argo/actions/runs/52060375642) | a37a15a | 通过 | 通过 | 通过 | 取消：macOS arm64 runner 排队 15 分钟未被分配（GitHub 容量） |
| [52062389169](https://github.com/future-fantasy-org/argo/actions/runs/52062389169) | a37a15a | 通过 | 通过 | 通过 | 失败：`displayplacer` 的同一屏幕选项必须放在一个参数里 |
| [52063466826](https://github.com/future-fantasy-org/argo/actions/runs/52063466826) | d568dcd | 通过 | 通过 | 通过（恢复路径） | 通过：显示器切到 1600×1200；`DesktopUI.testBundledDSH` 31.8 秒，只到输入框；`MobileUI.testDelivery` 85 秒，走网关夹具完成交付、预览、签收 |
| [52065529373](https://github.com/future-fantasy-org/argo/actions/runs/52065529373) | 05346a1 | 通过 | 通过 | 通过 | 取消：macOS arm64 runner 再次未被分配 |
| [52067093162](https://github.com/future-fantasy-org/argo/actions/runs/52067093162) | 05346a1 | 通过 | 通过 | 通过（恢复路径） | 通过：`DesktopUI.testBundledDSH` 44.8 秒，随包 DSH 加回环模型替身完成实时交付、预览、签收；`MobileUI.testDelivery` 77.5 秒 |

提交 175679e 的工作流文件有一处 YAML 语法错误（步骤名里的冒号），GitHub 在该提交上留下一条 `push` 触发的失败记录，已在其后修正。

Windows 作业的 `-ByokUi` 流程在真实 WinUI 窗口里走完：未配置时发送，出现写明缺少 API Key 的横幅并带「重试」和「配置模型与 API Key」；从横幅进入设置，保存并测试连接（状态栏只显示掩码）；回到横幅重试同一张工单；随包 DSH 把 `check9win.md` 写成 `1159`；预览正文为 `1159`；签收后显示「已签收」。截图 `byok-failure-banner.png`、`byok-settings-saved.png`、`approved.png` 已逐张核对。模型层是回环替身，不是真实推理。

macOS 作业把显示器切到 1600×1200 后运行实时用例。应用把 `TEST_RUNNER_ARGO_LLM_*` 交给随包运行时，由随包 DSH 调用自己的写工具落盘：`check9win.md` 为 `1159`，点击交付卡片后右侧画布正文为独立的 `1159`（预览、编辑、关闭按钮都在窗口内），关闭后「签收完成本次交付」可点击，签收后按钮消失、星舟显示「已靠岸完成」，`superagent-tickets.json` 中该 Side 工单为 `ended/completed`。截图 `04-file-preview.png`、`06-approved.png` 已核对。iOS `MobileUI.testDelivery` 走 CI 网关夹具，完成提交、预览 `9i.md`、关闭与签收。

本轮运行之后只有文档提交，工作流与被测代码未再改动。

## 仍需单独判定的项目

- Windows 与 macOS 的界面验收使用回环模型替身：能证明界面、随包运行时、DSH 工具写入、恢复入口、预览与签收，不证明外部提供商可用。真实模型的执行只在隔离的 Node 宿主上验证过（见上表），没有在 Windows 或 macOS 应用界面里用真实账号重跑。
- 应用默认窗口 1280×820，在更窄的显示器上 macOS 的航海图抽屉会被裁切、无法关闭，见 #34。界面验收是在切换到 1600×1200 的显示器上通过的，不代表窄屏布局正确。
- macOS 与 Web 当前直接展示 `errorDetail` 文本，尚未按 `errorCode` 映射为可操作提示。
- DSH 启动时的 `permission (@deepseek-ai/dsh-permission-presets)` 未激活告警在 `main` 上同样存在，与本问题无关，另行处理。

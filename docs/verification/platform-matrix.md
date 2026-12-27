# 多平台支持矩阵

[文档中心](../README.md) · [当前项目现状](../STATUS.md) · [工作台与交付](../product/workbench-and-delivery.md) · [五端统一架构](../architecture/five-platform-architecture.md)

**五端共用一套产品规则：桌面宽屏以 `macOS` 为基准，移动窄屏以 `iOS` 为基准。** 同一个动作在各端含义一致，布局和操作方式适配屏幕。下文将跨端设计目标与仓库当前真实实现分开记录。

---

## 1. 跨端设计约定

| 用户动作 | macOS、Windows、Web（宽屏） | iOS、Android、Web（窄屏） |
| --- | --- | --- |
| 开始工作 | 工作台直接进入对话，左栏切换 `Main chat` 和 `Side chats` | 首页直达对话与目标/建议入口，按需打开左侧对话列表 |
| 看进度、处理问题 | 顶栏星舟、当前对话折叠步骤摘要、航海图活动记录 | 顶部星舟胶囊、当前工作卡片显示状态，点入看详情 |
| 核对交付 | 文件卡片打开右侧画布，支持编辑、保存与全屏 | 全屏弹窗阅读单个文件，点「完成」返回原对话 |
| 管理长期工作 | 航海图分「航程」「船舱」两组五项 | 点击星舟打开航海图 Sheet，优先呈现目标、企业建议、审批与身份记忆 |
| 审阅建议 | 可讨论、采纳为草稿、修改、取消或确认执行 | 草稿在当前页展开，确认后返回工作台查看进度 |

---

## 2. 当前实现现状

> 下表区分 **端内便携运行时（脱离外部网关）** 与 **连接本机/局域网 DSH 网关（HTTP）**。详细实测证据见 [`acceptance/issue-9-results.md`](../../acceptance/issue-9-results.md)。

| 客户端 | 独立运行时状态 | 当前工作台与交付闭环 | 仍需对齐与推进 |
| --- | --- | --- | --- |
| **[macOS](../../macos/README.md)**（桌面基准） | **已端内集成**：`bundle-app.sh --with-runtime` 内嵌便携 Node 24 + DSH | 首页直达工作台；支持 Main/Side chats、选资料、流式步骤、停止、画布预览/编辑/保存、签收、转事项、航海图两组五项与快速面板；XCUITest 实测独立包 + 真实 DSH 通过 | 清理残留旧搜索命令跳转，补齐大文件（>256 KiB）截断提示与 `ArgoKit` 抽离 |
| **[Windows](../../windows/README.md)**（对齐 macOS） | **已端内集成**：`DshRuntimeSupervisor` 托管随包便携 `node.exe` + DSH | 独立包已支持拉起内嵌运行时、进入聊天工作台、预览/保存与签收；`Argo.Core.Tests` 6/6 通过，Windows Server 2025 UIA 已跑通独立包冷启动与落盘验证 | 持续收敛首页旧入口与导航分支，对齐建议先草稿再执行流程，补齐 JobObject 进程回收 |
| **[Web](../../web/README.md)**（宽/窄对齐双源） | **网关模式已通**；纯静态 Worker 嵌入式运行时待接入 | 支持桌面宽屏（1366×840）与移动窄屏（390×844）；多并行会话同名文件隔离预览、编辑、下载与签收已通过 Playwright 验收 | 接入 `argo-host-embedded`（`Dedicated Web Worker` + OPFS）实现零后端独立运行；回归首轮自动选中产物而非 `MANIFEST.md` |
| **[iOS](../../ios/README.md)**（移动基准） | **端内独立运行时 MVP 已落地**（`0x0 Headless WKWebView` + `argo-embedded.js` + `KeychainSecretStore` + `RuntimeBundleResolver`），同时保留外部网关模式 | 首页精简为目标与建议入口；设置页支持切换端内独立运行/外部网关与 BYOK 配置，查看引擎版本、来源与能力清单；连不上或未配置 Key 明确报错 | 补齐 WASM 虚拟工具箱、真机长时间运行与流式输出体验打磨 |
| **[Android](../../android/README.md)**（对齐 iOS） | **统一抽象层与 `EmbeddedRuntimeHost` 已落地**（`RuntimeBundleResolver` + `assets/argo-embedded.js` + `ArgoRuntimeTransport`）；`ForegroundService` 保活待接入 | 已按 iOS 基准完成对话首页、侧栏、弹层、星舟与航海图对齐；`ArgoRuntimeTransport` 统一网关与端内宿主抽象 | 将 `EmbeddedRuntimeHost` 接入设置页模式切换与 `ForegroundService` 后台保活，补齐真机验证 |

**已取消的旧入口**：独立的「执行全景」页面、泛资讯 Feed 与占位信箱均已移出产品设计范围。所有新功能、引导和验收均从工作台开始。

---

## 3. 多平台使用的实际边界

| 容易混淆的两件事 | 当前能确认的范围 |
| --- | --- |
| 切换设备与继续运行 | 客户端与本地运行时各自独立存储，尚无五端统一的云同步服务。另一台设备不能仅凭相同账号名找回同一聊天、附件或未保存草稿 |
| 网关模式与端内独立运行 | macOS 与 Windows 已支持随包内嵌便携运行时；iOS、Android 与 Web 当前通过 HTTP 连接网关执行，尚不能证明断开网关后可在设备端内独立执行 |
| 平台快照与在线连接 | 飞书、GitHub、Jira 等来源目前以示例快照为主，不代表已取得外部平台真实 OAuth 读写权限 |
| 计划开关与无人值守运行 | 尚无五端共享的后台常驻调度与补跑保障；移动端后台保活需在接入 `ForegroundService` / 系统后台机制后真机验收 |
| 本地身份与企业权限 | 当前本地身份与可选连接令牌用于本地隔离与演示，真实企业 SSO、跨设备撤权与集中审计仍需企业服务端配合 |

---

## 4. 实现核对入口

- **macOS**：[`MainShellView.swift`](../../macos/Sources/ArgoMac/MainShellView.swift) · [`SuperAgentChatView.swift`](../../macos/Sources/ArgoMac/SuperAgentChatView.swift) · [`AgentInspectorDrawer.swift`](../../macos/Sources/ArgoMac/AgentInspectorDrawer.swift)
- **Windows**：[`MainWindow.xaml.cs`](../../windows/src/Argo.Windows/MainWindow.xaml.cs) · [`SuperAgentWorkbenchView.cs`](../../windows/src/Argo.Windows/Views/SuperAgentWorkbenchView.cs)
- **Web**：[`main.tsx`](../../web/src/main.tsx) · [`SuperAgentPanel.tsx`](../../web/src/SuperAgentPanel.tsx) · [`dshRuntime.ts`](../../web/src/dshRuntime.ts)
- **iOS**：[`MobileViews.swift`](../../ios/App/MobileViews.swift) · [`ArgoMobileStore.swift`](../../ios/Sources/ArgoIOSCore/ArgoMobileStore.swift) · [`MobileDelivery.swift`](../../ios/Sources/ArgoIOSCore/MobileDelivery.swift)
- **Android**：[`MainScreen.kt`](../../android/app/src/main/kotlin/com/futurefantasy/argo/ui/main/MainScreen.kt) · [`ArgoEnterpriseStore.kt`](../../android/app/src/main/kotlin/com/futurefantasy/argo/data/ArgoEnterpriseStore.kt) · [`MobileDeliveryClient.kt`](../../android/app/src/main/kotlin/com/futurefantasy/argo/data/MobileDeliveryClient.kt)

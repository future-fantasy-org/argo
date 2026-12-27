# 多平台支持矩阵

[文档中心](../README.md) · [当前项目现状](../STATUS.md) · [工作台与交付](../product/workbench-and-delivery.md) · [五端统一架构](../architecture/five-platform-architecture.md)

**下表记录当前客户端。** [Electron 桌面迁移](../architecture/electron-desktop.md)以现有 macOS 为参照。新包须分别验收，原生版测试结果仅适用于原生版。移动窄屏以 iOS 为基准。 同一个动作在各端含义一致，布局和操作方式适配屏幕。下文将跨端设计目标与仓库当前真实实现分开记录。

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
| **[macOS](../../macos/README.md)**（迁移参照） | **已端内集成**：`bundle-app.sh --with-runtime` 内嵌便携 Node 24 + DSH | 首页直达工作台；支持 Main/Side chats、选资料、流式步骤、停止、画布预览/编辑/保存、签收、转事项、航海图两组五项与快速面板；XCUITest 实测独立包 + 真实 DSH 通过 | 清理残留旧搜索命令跳转，补齐大文件（>256 KiB）截断提示与 `ArgoKit` 抽离 |
| **[Windows](../../windows/README.md)**（对齐 macOS） | **已端内集成**：`DshRuntimeSupervisor` 托管随包便携 `node.exe` + DSH | 独立包已支持拉起内嵌运行时、进入聊天工作台、预览/保存与签收；发送失败按配置、网络、模型和会话错误分类并给出恢复入口；[UIA](../../acceptance/windows.ps1) 检查真实窗口，以及零环境变量下从失败横幅进入设置、保存模型配置后重试的落盘交付 | 升级时验证完整 DSH 历史、重试和凭据隔离，按 [UI09、UI10](ui-parity.md#按操作验收) 复测；补齐 JobObject 进程回收 |
| **macOS / Windows**（[Electron 候选](../../desktop/README.md)，未发布） | **已端内集成**：`RuntimeSupervisor` 托管单个便携 Node 24 + DSH；BYOK 密钥经 launcher 私有 IPC 存入 Keychain / DPAPI | 复用 `web/` 的 React 工作台；托盘、应用菜单、全局快捷键、QuickPanel、原生文件对话框与系统凭据已接入；提供 macOS arm64 DMG 与 Windows x64 ZIP 打包脚本，图标与原生应用一致 | 发布仍为原生包；切换前按[升级与回退](../architecture/electron-desktop.md#升级与回退)验证真实用户数据迁移、覆盖安装升级、签名与公证，候选包证据以演练产物为准 |
| **[Web](../../web/README.md)**（宽/窄双布局） | **网关模式已通**；纯静态 Worker 嵌入式运行时待接入 | 桌面遵循 macOS，窄屏遵循 iOS；[Playwright](../../acceptance/web.playwright.mjs) 检查四个桌面尺寸及 390×844 窄屏，点击交付卡片打开预览，校验同名文件隔离与签收 | 接入 `argo-host-embedded`（`Dedicated Web Worker` + OPFS）实现零后端独立运行 |
| **[iOS](../../ios/README.md)**（移动基准） | **端内独立运行时 MVP 已落地**（`0x0 Headless WKWebView` + `argo-embedded.js` + `KeychainSecretStore` + `RuntimeBundleResolver`），同时保留外部网关模式 | 首页精简为目标与建议入口；设置页支持切换端内独立运行/外部网关与 BYOK 配置，查看引擎版本、来源与能力清单；连不上或未配置 Key 明确报错 | 补齐 WASM 虚拟工具箱、真机长时间运行与流式输出体验打磨 |
| **[Android](../../android/README.md)**（对齐 iOS） | **统一抽象层与 `EmbeddedRuntimeHost` 已落地**（`RuntimeBundleResolver` + `assets/argo/argo-embedded.js` + `ArgoRuntimeTransport`），默认端内执行并可切换网关；`ForegroundService` 保活待接入 | 已按 iOS 基准完成对话首页、侧栏、弹层、星舟与航海图对齐；[仪器测试](../../acceptance/android.sh) 检查端内宿主启动、文件读写与网关交付 | 在实体设备上检查端内真实模型推理、`ForegroundService` 后台保活和恢复 |

**已取消的旧入口**：独立的「执行全景」页面、泛资讯 Feed 与占位信箱均已移出产品设计范围。所有新功能、引导和验收均从工作台开始。

---

## 3. 多平台使用的实际边界

| 容易混淆的两件事 | 当前能确认的范围 |
| --- | --- |
| 切换设备与继续运行 | 客户端与本地运行时各自独立存储，尚无五端统一的云同步服务。另一台设备不能仅凭相同账号名找回同一聊天、附件或未保存草稿 |
| 网关模式与端内独立运行 | macOS 和 Windows 随包启动 DSH。iOS、Android 与 Web 的网关交付仅验证网关路径。Android 单独检查端内启动与文件读写。详见[验收记录](../../acceptance/issue-26-results.md) |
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

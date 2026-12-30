# Argo 当前项目现状

[文档中心（TOC）](README.md) · [五端统一架构](architecture/five-platform-architecture.md) · [五端能力对照](verification/platform-matrix.md) · [五端 UI 验收手册](../acceptance/README.md)

> 本页记录当前实现。目标架构见[五端设计](architecture/five-platform-architecture.md)，迁移进度以[桌面实施任务](architecture/electron-desktop.md#实施顺序与验收)为准。

---

## 1. 总体进度摘要

Argo 已完成 **统一运行时协议与内核模块化**、**macOS 与 Windows 端内便携运行时打包**、**iOS 与 Android 移动 UI 对齐及真实网关交付闭环**、**Web 桌面/窄屏双布局与 Playwright 验收**，以及 **GitHub Actions CI + 四端自动发布流水线**。

**最新架构收敛（[#55](https://github.com/future-fantasy-org/argo/issues/55)）**：在桌面端已统一切换为 Electron 默认发布（v0.3.0，#53）的基础上，全平台正式收敛为 **唯一真内核 `argo-host-node`（真实 `@deepseek-ai/dsh` Cordis 内核）**——彻底放弃“移动端 WebView 内用 WASM 造假 Linux/Bash”的路线；iOS（SwiftUI）与 Android（Jetpack Compose）保持纯原生，聚焦**云端/自托管 `argo-host-node` 远程工作台、推送审批与画布签收**；已有 `host-embedded` 降级为**无网关轻对话 / 离线演示模式**；L3 个人认知控制面（Session 版本化、动态 Worker 生命周期、Tag 经验层）已在架构中预留边界，本阶段暂不动手实现。

**桌面架构升级为 v0.3.0：macOS 与 Windows 默认发布流程已切换为 Electron（#53），原生构建保留为回退选项。** macOS 与 Windows 共用 Electron 宿主和 `web/` 的 React 工作台：沙箱 preload 桥、首次启动密码框 API Key 配置与连接验证、系统集成（托盘、应用菜单、全局快捷键、QuickPanel、原生文件对话框）、系统凭据与双端打包脚本均已落地；DSH 在 macOS / Windows 上经私有 IPC 读写 Keychain / DPAPI 中的 BYOK 密钥，不再写入明文文件。安装包验收覆盖首次配置、已配置重启直达、以及隔离测试副本的旧版迁移、重复启动幂等与回退。手动触发 `release.yml` 时仍可选择 `desktop=native` 构建 SwiftUI + AppKit / WinUI 3 原生回退包。

---

## 2. 统一运行时（`runtime/`）现状

| 模块 / 能力 | 源码位置 | 当前状态 | 说明 |
| --- | --- | --- | --- |
| **Argo Protocol (`argo-rpc` v1.0)** | [`runtime/src/protocol.ts`](../runtime/src/protocol.ts) | **已落地** | 传输无关 JSON-RPC 2.0 + 递增 `seq` 事件流 + 能力清单 + `HostAdapter` 抽象，零 `node:*` 依赖 |
| **BYOK 模型配置（免 `~/.dsh`）** | [`runtime/src/kernel/config.ts`](../runtime/src/kernel/config.ts) · [`runtime/src/plugin/credentialBridge.ts`](../runtime/src/plugin/credentialBridge.ts) | **已落地** | 支持 `apiKey` + `baseUrl` 配置、脱敏视图、自动识别 Anthropic Messages / OpenAI Chat Completions 协议、连通性检测；Node 宿主保存密钥时同步桥接进 DSH 凭据查找（修复设置"已配置"却报 `MISSING_CREDENTIAL`，#26） |
| **单宿主多 Worker 并发池** | [`runtime/src/kernel/pool.ts`](../runtime/src/kernel/pool.ts) | **已落地** | 1 个运行时宿主承载 1 个 Supervisor + N 个隔离 Worker（默认 3，上限 8），提供 `pool_*` 编排工具与星舟聚合态 |
| **JSON-RPC 路由与防截断写保护** | [`runtime/src/kernel/router.ts`](../runtime/src/kernel/router.ts) | **已落地** | 统一 `/v1/rpc`、事件环形缓冲与 `fromSeq` 重放、工作区 `etag` 乐观锁与截断文件写保护 |
| **纯 JS LLM 客户端** | [`runtime/src/kernel/llmClient.ts`](../runtime/src/kernel/llmClient.ts) | **已落地** | 基于注入 `HostFetch` 的 Anthropic / OpenAI 兼容客户端，支持工具调用，零 Node 依赖 |
| **轻量嵌入式宿主（`host-embedded`）** | [`runtime/src/host-embedded/`](../runtime/src/host-embedded/index.ts) | **已降级为轻对话/离线演示模式** | 零 Node 依赖的极简 LLM 循环 + 3 个基础文本文件工具（非真实 DSH）；保留作无网关演示兜底，停止 WASM 虚拟 Bash/QuickJS 工具箱投入（[#59](https://github.com/future-fantasy-org/argo/issues/59)） |
| **移动端视图投影** | [`runtime/src/mobileProjection.ts`](../runtime/src/mobileProjection.ts) / [`mobileTicket.ts`](../runtime/src/mobileTicket.ts) | **已落地** | 服务端计算移动端状态、星舟摘要与 `allowedActions`，供 `GET /:id?view=mobile` 与移动端消费 |
| **DSH Cordis 插件与 Node 宿主** | [组装入口](../runtime/src/plugin/index.ts) · [HTTP 网关](../runtime/src/host-node/httpGateway.ts) · [JSON-RPC 与 SSE](../runtime/src/plugin/rpcRoutes.ts) | **已落地** | 网关统一处理鉴权、跨域、错误与路由分派。模型配置、工具守卫、会话事件各自独立。 |
| **SQLite WAL 与节点路由** | [数据库](../runtime/src/store/sqliteDatabase.ts) · [节点选择](../runtime/src/host-node/nodeRouting.ts) | **已落地** | 持久化会话、运行记录、工单、身份、节点和事件。支持旧状态导入、重启恢复与按序号重放。工作区文件、DSH Profile 和宿主凭据单独管理。 |

---

## 3. 五端客户端现状

| 客户端 | 工程与技术栈 | 独立运行时状态 | UI 与核心闭环现状 | 自动化验收状态 |
| --- | --- | --- | --- | --- |
| **macOS**（迁移参照） | [`macos/`](../macos/README.md) · SwiftUI + AppKit (Swift 6) | **已端内集成**：`bundle-app.sh --with-runtime` 内嵌便携 Node 24 + DSH | 首页直达工作台，支持 Main/Side chats、选资料、流式步骤、文件画布预览/编辑/保存、停止、签收、航海图两组五项、菜单栏与快速面板 | `swift run ArgoCoreTests` 通过；XCUITest（[`DesktopUI.swift`](../acceptance/apple/DesktopUI.swift)）在 CI 上以独立包、随包 DSH 和回环模型替身跑通实时交付、预览与签收，见[验收记录](../acceptance/issue-26-results.md) |
| **Windows**（对齐 macOS） | [`windows/`](../windows/README.md) · C# + WinUI 3 (.NET 8) | **已端内集成**：`DshRuntimeSupervisor` 托管随包便携 `node.exe` + DSH | 独立包已支持拉起内嵌运行时并进入聊天工作台、预览/保存/签收；模型配置和重试按会话校验，发送失败会区分缺少密钥、鉴权失败、模型或配置、网络、服务端错误并给出对应恢复入口；部分旧入口仍在持续收敛 | `Argo.Core.Tests` 检查错误分类和草稿隔离；Windows Server 2025 UIA（[`windows.ps1`](../acceptance/windows.ps1)）检查真实窗口，以及零环境变量下从失败横幅进入设置、保存模型配置后重试同一工单的落盘交付；[验收记录](../acceptance/issue-26-results.md) 区分回环模型与真实推理 |
| **Web**（宽/窄对齐双源） | [`web/`](../web/README.md) · React 19 + TS + Vite | **网关模式已通**；纯静态 Worker 嵌入式运行时待接入 | 支持桌面宽屏（1366×768）与移动窄屏（390×844）双布局，并行多会话同名文件隔离预览与签收已跑通 | `npm run check && npm test && npm run build` 通过；[Playwright](../acceptance/web.playwright.mjs) 检查 1280×650、1324×614、1366×768、1440×900、390×844，以及多会话同名文件隔离 |
| **macOS / Windows**（Electron 自 v0.3.0 起默认发布） | [`desktop/`](../desktop/README.md) · Electron + `web/` 的 React 工作台 | **已端内集成**：`RuntimeSupervisor` 托管单个便携 Node 24 + DSH；BYOK 密钥经 launcher 私有 IPC 存入 Keychain / DPAPI | 支持切换本机和远程节点，按节点隔离工作台状态，并通过插件面板管理 DSH 插件；首次启动通过密码框验证并保存 API Key，已配置用户直达工作台；系统集成提供托盘、应用菜单、全局快捷键、QuickPanel、原生文件对话框与系统凭据；输出 macOS arm64 DMG 与 Windows x64 ZIP | Linux CI（[`desktop.yml`](../.github/workflows/desktop.yml)）运行 Electron 全量测试、共享工作台双视口验收与[真实 DSH 交付闭环](../acceptance/electron.playwright.mjs)；发布前由[安装包验收脚本](../acceptance/desktop-package.mjs)在 macOS / Windows 执行机验证干净安装、重启恢复与隔离迁移回退 |
| **iOS** | [SwiftUI](../ios/README.md) | 默认连接远程节点，使用 Keychain 保存凭据 | 支持事件重放、审批、画布预览和签收，离线可选轻演示 | 在 ios 目录运行 `swift run ArgoIOSCoreTests`，模拟器验收见 [Apple 测试](../acceptance/apple/) |
| **Android** | [Jetpack Compose](../android/README.md) | 默认连接远程节点，使用 Android Keystore 保护凭据 | 支持事件重放、审批、画布预览和签收，离线可选轻演示 | 在 android 目录运行 `./gradlew testDebugUnitTest`，另有[模拟器验收](../acceptance/android.sh) |

> 详细对比与各端源码入口见 [五端能力对照矩阵](verification/platform-matrix.md)；最近一次五端实机/模拟器验收证据见 [`acceptance/issue-9-results.md`](../acceptance/issue-9-results.md)。

---

## 4. 工程基础设施、CI 与发布现状

| 能力 | 工作流文件 | 当前状态 |
| --- | --- | --- |
| **持续集成（CI）** | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) | 每次 `push` / `PR` 运行 5 项校验：`hygiene`（敏感文件与 DCO 签名检查）、`runtime`（Node 24）、`web`（TS + 单测 + 构建）、`apple`（macOS/iOS Swift 6，按变更路径条件触发）、`windows-core`（.NET 8） |
| **五端 UI 验收流水线** | [`.github/workflows/ui-acceptance.yml`](../.github/workflows/ui-acceptance.yml) | 已配置为手动 `workflow_dispatch` 触发，使用无密钥夹具网关（`acceptance/fixture-gateway.mjs`）覆盖五端 UI 与协议闭环 |
| **自动版本发布** | [`.github/workflows/auto-release.yml`](../.github/workflows/auto-release.yml) + [`release.yml`](../.github/workflows/release.yml) | 合并 `feat:` / `feature` PR 到 `main` 自动计算 `0.x` 版本、切 `release/vX.Y.Z` 分支与 Tag，并并行构建发布 macOS（arm64 DMG 含内嵌运行时）、Windows（x64 ZIP 含内嵌运行时）、Android（APK）、iOS（未签名 IPA + Simulator 包）及 `SHA256SUMS.txt` |
| **Electron 桌面检查** | [`.github/workflows/desktop.yml`](../.github/workflows/desktop.yml) | PR 按 `desktop/**`、`web/**`、`runtime/**`、`acceptance/**` 等路径触发，并由手动 UI 验收复用：Linux 上运行共享工作台双视口验收、Electron 全量测试与真实 DSH 交付闭环，归档截图。不构建安装包，不参与发布 |
| **四端发布与原生回退** | [`release.yml`](../.github/workflows/release.yml) | 自动发布与默认手动触发使用 `desktop=electron`，在 macOS 与 Windows 执行机上构建并验收 Electron 安装包（含首次配置、重启与隔离迁移回退），归档 `desktop-evidence-macos` 与 `desktop-evidence-windows`。手动触发仍支持选择 `desktop=native` 构建原生回退包，并可通过 `publish_release=false` 进行不发布演练 |
| **看板自动化** | [`.github/workflows/project-card-flow.yml`](../.github/workflows/project-card-flow.yml) | 新建 Issue / PR 自动入组 GitHub Project 看板 |

---

## 5. 架构变更与待验收项

[v0.3.2 预发布版](https://github.com/future-fantasy-org/argo/releases/tag/v0.3.2) 已包含以下变更。

| 卡片 | 已实现 | 仍需跟进 |
| --- | --- | --- |
| [#56](https://github.com/future-fantasy-org/argo/issues/56) · [#61](https://github.com/future-fantasy-org/argo/issues/61) | SQLite WAL、远程节点、Bearer 鉴权、TLS 和断线重放 | 在生产网络验证 HTTPS 代理、备份恢复和长期运行。参见[自托管说明](../runtime/SELF-HOST.md)。 |
| [#57](https://github.com/future-fantasy-org/argo/issues/57) | 持久化 Profile、内置 pnpm、插件热加载、安装日志和构建脚本审批 | 持续验证第三方插件兼容性。 |
| [#58](https://github.com/future-fantasy-org/argo/issues/58) | Electron 本机与远程节点切换、插件管理和交付闭环 | DSH 自定义 UI 插件槽位和隔离的 WebContentsView 承载。 |
| [#59](https://github.com/future-fantasy-org/argo/issues/59) | 原生远程工作台、审批和签收。系统提醒依赖连接存活及通知授权。 | 应用挂起或终止时的 APNs 与 FCM 推送。 |

[#67](https://github.com/future-fantasy-org/argo/issues/67) 补充网关模块拆分和容器重建测试。运行时回归测试使用隔离凭据和回环模型。线上模型与生产推送需要单独验收。

L3 个人认知工作流及 L2b ACP Client Adapter 保持[远期规划](architecture/five-platform-architecture.md)。

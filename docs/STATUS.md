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
| **DSH Cordis 插件与 Node 宿主** | [`runtime/src/plugin/index.ts`](../runtime/src/plugin/index.ts) / [`launcher.ts`](../runtime/src/launcher.ts) | **已落地（持续拆分中）** | 同时暴露 `/v1/*`、`/v1/rpc`、`/v1/config`、`/v1/pool/*` 与 SSE 事件流；`plugin/index.ts` 仍在逐步向 `kernel/` 收敛 |
| **单库 SQLite（WAL）持久化** | — | **待实施** | 当前仍使用工作区目录与本地 JSON 状态文件（`store.ts`、`identity.ts`），尚未迁移到统一 SQLite（WAL）事件溯源库 |

---

## 3. 五端客户端现状

| 客户端 | 工程与技术栈 | 独立运行时状态 | UI 与核心闭环现状 | 自动化验收状态 |
| --- | --- | --- | --- | --- |
| **macOS**（迁移参照） | [`macos/`](../macos/README.md) · SwiftUI + AppKit (Swift 6) | **已端内集成**：`bundle-app.sh --with-runtime` 内嵌便携 Node 24 + DSH | 首页直达工作台，支持 Main/Side chats、选资料、流式步骤、文件画布预览/编辑/保存、停止、签收、航海图两组五项、菜单栏与快速面板 | `swift run ArgoCoreTests` 通过；XCUITest（[`DesktopUI.swift`](../acceptance/apple/DesktopUI.swift)）在 CI 上以独立包、随包 DSH 和回环模型替身跑通实时交付、预览与签收，见[验收记录](../acceptance/issue-26-results.md) |
| **Windows**（对齐 macOS） | [`windows/`](../windows/README.md) · C# + WinUI 3 (.NET 8) | **已端内集成**：`DshRuntimeSupervisor` 托管随包便携 `node.exe` + DSH | 独立包已支持拉起内嵌运行时并进入聊天工作台、预览/保存/签收；模型配置和重试按会话校验，发送失败会区分缺少密钥、鉴权失败、模型或配置、网络、服务端错误并给出对应恢复入口；部分旧入口仍在持续收敛 | `Argo.Core.Tests` 检查错误分类和草稿隔离；Windows Server 2025 UIA（[`windows.ps1`](../acceptance/windows.ps1)）检查真实窗口，以及零环境变量下从失败横幅进入设置、保存模型配置后重试同一工单的落盘交付；[验收记录](../acceptance/issue-26-results.md) 区分回环模型与真实推理 |
| **Web**（宽/窄对齐双源） | [`web/`](../web/README.md) · React 19 + TS + Vite | **网关模式已通**；纯静态 Worker 嵌入式运行时待接入 | 支持桌面宽屏（1366×768）与移动窄屏（390×844）双布局，并行多会话同名文件隔离预览与签收已跑通 | `npm run check && npm test && npm run build` 通过；[Playwright](../acceptance/web.playwright.mjs) 检查 1280×650、1324×614、1366×768、1440×900、390×844，以及多会话同名文件隔离 |
| **macOS / Windows**（Electron 默认发布，v0.3.0） | [`desktop/`](../desktop/README.md) · Electron + `web/` 的 React 工作台 | **已端内集成**：`RuntimeSupervisor` 托管单个便携 Node 24 + DSH；BYOK 密钥经 launcher 私有 IPC 存入 Keychain / DPAPI | 共享 React 工作台经 preload 桥接桌面传输与交付闭环；首次启动通过密码框验证并保存 API Key，已配置用户直达工作台；系统集成提供托盘、应用菜单、全局快捷键、QuickPanel、原生文件对话框与系统凭据；输出 macOS arm64 DMG 与 Windows x64 ZIP | Linux CI（[`desktop.yml`](../.github/workflows/desktop.yml)）运行 Electron 全量测试、共享工作台双视口验收与[真实 DSH 交付闭环](../acceptance/electron.playwright.mjs)；发布前由[安装包验收脚本](../acceptance/desktop-package.mjs)在 macOS / Windows 执行机验证干净安装、重启恢复与隔离迁移回退 |
| **iOS**（移动基准） | [`ios/`](../ios/README.md) · SwiftUI (iOS 17+) | **端内独立运行时 MVP 已落地**（`0x0 Headless WKWebView` + `argo-embedded.js` + `KeychainSecretStore` + `RuntimeBundleResolver`），保留可选外部网关模式 | 默认走端内独立运行（BYOK `Base URL + API Key`），支持 `RuntimeBundleResolver` 自动回滚、工作区文件交付与签收；同时兼容外部网关 | `swift run ArgoIOSCoreTests` 通过；iOS 模拟器 XCUITest（[`MobileUI.swift`](../acceptance/apple/MobileUI.swift)）走网关交付闭环 |
| **Android**（对齐 iOS） | [`android/`](../android/README.md) · Kotlin + Compose (API 26+) | **统一抽象层与 `EmbeddedRuntimeHost` 已落地**（`RuntimeBundleResolver` + `assets/argo/argo-embedded.js` + `ArgoRuntimeTransport`），默认端内执行并可切换远程网关；`ForegroundService` 保活待接入 | 已按 iOS 基准完成对话首页、侧栏、弹层、星舟与航海图对齐；`ArgoRuntimeTransport` 统一网关与端内宿主抽象 | `./gradlew testDebugUnitTest assembleDebug` 通过（含 `RuntimeBundleResolverTest`）；[仪器测试](../acceptance/android.sh) 在 Android 模拟器上检查端内宿主与网关交付 |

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

## 5. 已知缺口与下一阶段重点

桌面迁移见 #41–#46，系统钥匙串桥接与候选包加固见 #49，图标统一与双端安装包验收见 #51。**#53 已补齐首次启动 API Key 密码框配置与隔离升级回退验收，并将默认桌面发布切换为 Electron（v0.3.0），后续功能合并按 `v0.3.1`、`v0.3.2` 自动递增**，同时保留 `desktop=native` 原生回退构建入口。

按最新架构收敛决策（[#55](https://github.com/future-fantasy-org/argo/issues/55)），下一阶段核心任务如下：

1. **唯一真内核 + 远程/云端节点 + SQLite WAL（[#56](https://github.com/future-fantasy-org/argo/issues/56)）**：
   - 将 `argo-host-node` 迁移至单库 **SQLite（WAL）** 持久化，支持崩溃重启 `reconcile` 与跨网络 `fromSeq` 事件重放；
   - 实现 `Local / Remote` 节点路由与自托管 Docker 安全远程接入（Token + TLS / Tailscale），打通 7×24 云端/自托管 Worker；
   - 继续拆解 `runtime/src/plugin/index.ts` 遗留大文件。
2. **DSH 插件管理集成（[#57](https://github.com/future-fantasy-org/argo/issues/57)）**：
   - 将 `launcher.ts` 演进为持久化应用级 Profile，随包内置便携 `pnpm.cjs`，启用 `@deepseek-ai/dsh-plugin-manager` 与 HMR，并桥接到 `argo-rpc` `plugin.*` 及 `pendingBuilds` 构建脚本审批。
3. **Electron 桌面增强（[#58](https://github.com/future-fantasy-org/argo/issues/58)）**：
   - 在已发布的 Electron + React 桌面端上补齐本机/远程节点一键切换、DSH 插件管理入口及 DSH UI 插件承载位。
4. **移动端纯原生远控收敛 & 降级 `host-embedded`（[#59](https://github.com/future-fantasy-org/argo/issues/59)）**：
   - iOS / Android 彻底放弃本地跑完整 DSH / WASM 工具箱，聚焦远程/云端 `argo-host-node` 连接、断线 `fromSeq` 恢复、推送审批与画布签收；`host-embedded` 降级为无网关轻对话/离线演示模式。
5. **远期预留（本阶段暂不动手）**：
   - L3 个人认知工作流（Session 版本化 Fork/Diff/Cherry-pick/Semantic Merge、显式 Context 面板、Worker 转正/休眠、Personal Taste & Domain Tags）与 L2b ACP Client Adapter。

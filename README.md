<div align="center">
  <img src="./assets/argo-starboat.svg" alt="Argo" width="76" height="76" />
  <h1>Argo</h1>
  <p><strong>Standalone Cross-Platform Super Agent powered by DeepSeek Harness (DSH)</strong></p>
  <p><strong>基于 DeepSeek Harness（DSH）的五端独立部署 Super Agent</strong></p>

  <p>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-blue.svg" alt="License: Apache-2.0" /></a>
    <a href="https://github.com/future-fantasy-org/argo/actions/workflows/ci.yml"><img src="https://github.com/future-fantasy-org/argo/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
    <img src="https://img.shields.io/badge/Platforms-macOS%20%7C%20iOS%20%7C%20Android%20%7C%20Windows%20%7C%20Web-0F766E.svg" alt="Platforms" />
    <img src="https://img.shields.io/badge/Runtime-DeepSeek%20Harness-2563EB.svg" alt="Runtime: DeepSeek Harness" />
  </p>

  <p><a href="#english">English</a> · <a href="#简体中文">简体中文</a></p>
</div>

---

## English

### Overview

**Argo** is an open-source, enterprise-ready **Super Agent** designed for **macOS, iOS, Android, Windows, and Web**. Built on top of **[DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness)**, every client is designed to be **independently deployable** with a local runtime—no external agent server or companion desktop required.

Users assign goals in a persistent workspace (**Main chat** / parallel **Side chats**), attach authorized materials, inspect step-by-step execution, preview and edit generated deliverables (Markdown reports, interactive HTML views, CSV tables, etc.) in a side canvas, and explicitly sign off on results.

### Target Architecture Highlights

Full design documentation: [`docs/architecture/five-platform-architecture.md`](./docs/architecture/five-platform-architecture.md) · Project status: [`docs/STATUS.md`](./docs/STATUS.md).

- **One DSH Kernel, One Protocol (`Argo Protocol`)**: Uses the pure-JS Cordis kernel from `@deepseek-ai/dsh` wrapped behind the `argo-runtime` plugin (anti-corruption layer) speaking transport-agnostic JSON-RPC 2.0 + typed event streams (`@futurefantasy/argo-protocol`).
- **Dual Standalone Local Host Profiles**:
  - **Node Host (`@futurefantasy/argo-host-node`)**: Embedded portable Node 24 sidecar for **macOS**, **Windows**, and single-container **self-hosted Web**—providing isolated workspace FS, native Bash/PowerShell/Python, web fetch, subagents, and MCP.
  - **Embedded Host (`@futurefantasy/argo-host-embedded`)**: Headless system WebView / Dedicated Web Worker utilizing platform-provided JS & WebAssembly JIT (no custom JIT binary bundling) with in-process WASM virtual tools for **iOS**, **Android**, and **zero-backend static Web**.
- **Five deployment targets, three UIs.** macOS and Windows share [Electron](./docs/architecture/electron-desktop.md) with the React workbench in `web/` (a release candidate that is not released yet). iOS keeps SwiftUI and Android keeps Compose. The current native desktop apps remain the release and rollback paths until the candidates pass acceptance.
- **Unified `futurefantasy` Naming**: NPM scope `@futurefantasy/argo-*`, Apple bundle IDs `com.futurefantasy.argo.{macos,ios}`, Android package `com.futurefantasy.argo`, and Windows namespace `FutureFantasy.Argo`.

### Repository Structure

| Path | Description | Current Status |
| --- | --- | --- |
| [`runtime/`](./runtime/) | `@futurefantasy/argo-runtime` — DSH Cordis plugin, `argo-rpc` protocol, BYOK config, worker pool, embedded host core | Active runtime + embedded core |
| [`macos/`](./macos/) | Native macOS client (`SwiftUI` + `AppKit`, menu bar & quick panel) — migration reference | Embedded Node 24 + DSH verified |
| [`ios/`](./ios/) | Native iOS client (`SwiftUI`, iOS 17+) — mobile reference | Gateway delivery verified, embedded host integrated |
| [`android/`](./android/) | Native Android client (`Kotlin` + `Jetpack Compose`, API 26+) | Gateway delivery verified, embedded host integrated |
| [`windows/`](./windows/) | Native Windows client (`C#` + `WinUI 3`, .NET 8) | Embedded Node 24 + DSH; UIA verified |
| [`desktop/`](./desktop/) | `@futurefantasy/argo-desktop` — Electron main process, preload bridge, OS integration, and candidate packaging | Candidate only; not released (automatic releases stay native) |
| [`web/`](./web/) | `@futurefantasy/argo-web` (`React` 19 + `TypeScript` + `Vite`) | Desktop/mobile gateway verified; Worker pending |
| [`acceptance/`](./acceptance/) | 5-platform UI acceptance scripts, keyless fixture gateway, and verification results | Active E2E suite |
| [`assets/`](./assets/) | Shared brand assets | Starboat SVG mark |
| [`docs/`](./docs/README.md) | Documentation hub (TOC), project status, architecture, product specs, and verification matrix | Source documentation |

> Note: See [`docs/STATUS.md`](./docs/STATUS.md) and [`docs/verification/platform-matrix.md`](./docs/verification/platform-matrix.md) for the exact per-platform status.

Before changing the interface, check the [five-client UI and interaction guide](./docs/verification/ui-parity.md) for reference screens, typography and regression cases.

### Quick Start & Verification

#### Runtime (`Node.js 24+`)

```bash
cd runtime
npm ci
npm test          # TypeScript build + unit tests
npm start         # Start local DSH runtime on 127.0.0.1:4310
```

#### Web (`Node.js 22+ / 24+`)

```bash
cd web
npm ci
npm run check     # Type check
npm test          # Unit & boundary tests
npm run dev       # Dev server at http://127.0.0.1:5173
```

#### macOS (`macOS 14+`, `Swift 6`)

```bash
cd macos
swift run ArgoCoreTests
swift run ArgoMac
# Optional app bundle: bash scripts/bundle-app.sh [--with-runtime]
```

#### iOS (`iOS 17+`, `macOS 14+`, `Swift 6`, `XcodeGen`)

```bash
cd ios
swift run ArgoIOSCoreTests
xcodegen generate && open ArgoIOS.xcodeproj
```

#### Android (`JDK 17+`, `Android SDK 36`)

```bash
cd android
./gradlew testDebugUnitTest assembleDebug
```

#### Windows (`.NET 8 SDK`, `Windows App SDK`)

```powershell
dotnet test windows/tests/Argo.Core.Tests/Argo.Core.Tests.csproj --configuration Release
dotnet build windows/src/Argo.Windows/Argo.Windows.csproj --configuration Release
```

### Security, Contributing & Governance

- **Security Policy**: Report vulnerabilities privately via GitHub Private Vulnerability Reporting. See [`SECURITY.md`](./SECURITY.md).
- **Contributing**: Please follow Conventional Commits and sign off all commits with DCO (`git commit -s`). See [`CONTRIBUTING.md`](./CONTRIBUTING.md).
- **Code of Conduct**: Participation is governed by the Contributor Covenant v2.1. See [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).
- **CI**: Automated checks run across Runtime (Node 24), Web, Apple Core (Swift 6), Windows Core (.NET 8), and repository hygiene on every push and pull request.
- **Automated Multi-Platform Releases**: Pushing a version tag (e.g. `git tag v0.2.0-alpha.1 && git push origin v0.2.0-alpha.1`) or running the [`Release`](.github/workflows/release.yml) workflow manually builds and publishes **macOS (arm64 DMG + embedded runtime)**, **Windows (x64 ZIP + embedded runtime)**, **Android (APK)**, and **iOS (unsigned IPA + Simulator archive)** with `SHA256SUMS.txt`. All `0.x` tags are automatically marked as GitHub Pre-releases.

### License

Licensed under the [Apache License, Version 2.0](./LICENSE). See [`NOTICE`](./NOTICE) for copyright and attribution notices.

---

## 简体中文

### 项目简介

**Argo** 是面向 **macOS、iOS、Android、Windows 和 Web** 五个平台的开源 **Super Agent** 应用，底层基于 **[DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness)**。五个平台均以**独立部署、内置本地运行时、不依赖外部 Agent 服务**为目标，直连大模型 API 即可完成从发起目标、分步执行、生成/编辑文件到明确签收的完整工作闭环。

- **Main chat / Side chats**：主对话承接日常工作，并行对话处理独立任务，各自拥有隔离工作区与运行记录。
- **可核验交付**：回复与交付文件（Markdown 报告、交互式 HTML 看板、CSV 表格等）回到原对话，在右侧画布或详情页预览、编辑与签收。
- **航海图与企业上下文**：集中查看活动记录、空间目标、企业建议草稿、工具审批记录以及分级规范与记忆。

### 目标架构亮点

完整架构方案见 [`docs/architecture/five-platform-architecture.md`](./docs/architecture/five-platform-architecture.md)，当前进展见 [`docs/STATUS.md`](./docs/STATUS.md)。

- **同一颗 DSH 内核 + 同一套协议（`Argo Protocol`）**：基于 `@deepseek-ai/dsh` 的纯 JS Cordis 内核，通过 `argo-runtime` 防腐层插件对外暴露传输无关的 JSON-RPC 2.0 + 强类型事件流（`@futurefantasy/argo-protocol`）。
- **双宿主独立部署形态**：
  - **Node 宿主（`@futurefantasy/argo-host-node`）**：面向 **macOS**、**Windows** 与**单容器自托管 Web**，内置便携 Node 24 Sidecar，提供隔离工作区、原生 Bash/PowerShell/Python、联网检索/抓取、子代理与 MCP 能力。
  - **嵌入式宿主（`@futurefantasy/argo-host-embedded`）**：面向 **iOS**、**Android** 与**纯静态零后端 Web**，复用系统自带无头 WebView / Dedicated Web Worker 的官方 JS + WebAssembly JIT 能力，配合进程内 WASM 虚拟工具箱（零 `fork/exec`、零重型引擎二进制体积）。
- **五端独立部署，三套 UI**。macOS 与 Windows 共用 [Electron](./docs/architecture/electron-desktop.md) 和浏览器所用的 `web/` React 工作台（候选包，尚未发布）。iOS 保留 SwiftUI，Android 保留 Compose。候选包通过验收前，仍发布现有原生桌面应用并保留回退路径。
- **统一 `futurefantasy` 命名规范**：NPM 包 `@futurefantasy/argo-*`、Apple Bundle ID `com.futurefantasy.argo.{macos,ios}`、Android 包名 `com.futurefantasy.argo`、Windows 命名空间 `FutureFantasy.Argo`。

### 仓库结构

| 目录 | 说明 | 当前状态 |
| --- | --- | --- |
| [`runtime/`](./runtime/) | `@futurefantasy/argo-runtime` — DSH Cordis 插件、`argo-rpc` 协议、BYOK 配置、Worker 并发池与嵌入式宿主核心 | 可运行 Node 宿主 + 嵌入式核心 |
| [`macos/`](./macos/) | 原生 macOS 客户端（`SwiftUI` + `AppKit`，含菜单栏与快速面板）— 迁移参照 | 已内嵌便携 Node 24 + DSH 并实测通过 |
| [`ios/`](./ios/) | 原生 iOS 客户端（`SwiftUI`，iOS 17+）— 移动基准端 | 网关闭环已通，端内宿主已接入 |
| [`android/`](./android/) | 原生 Android 客户端（`Kotlin` + `Jetpack Compose`，API 26+） | 网关闭环已通，端内宿主已接入 |
| [`windows/`](./windows/) | 原生 Windows 客户端（`C#` + `WinUI 3`，.NET 8） | 已内嵌便携 Node 24 + DSH，UIA 已验证 |
| [`desktop/`](./desktop/) | `@futurefantasy/argo-desktop` — Electron 主进程、preload 桥、系统集成与候选包打包 | 仅候选，未发布（自动发布仍为原生） |
| [`web/`](./web/) | `@futurefantasy/argo-web`（`React` 19 + `TypeScript` + `Vite`） | 宽/窄屏网关闭环已通；纯前端 Worker 待接入 |
| [`acceptance/`](./acceptance/) | 五端 UI 自动化验收脚本、无密钥测试夹具与实测记录 | 活跃验收套件 |
| [`assets/`](./assets/) | 共享品牌资源 | 星舟 SVG 标识 |
| [`docs/`](./docs/README.md) | 文档中心（TOC）、当前项目现状、架构设计、产品规格与多端验收矩阵 | 核心文档真源 |

> 说明：各端真实实现进度、端内独立运行时与网关模式的差异见 [`docs/STATUS.md`](./docs/STATUS.md) 与 [`docs/verification/platform-matrix.md`](./docs/verification/platform-matrix.md)。

新增功能前先看[五端 UI 与交互一致性指南](./docs/verification/ui-parity.md)，按基准界面核对字号、布局、状态与回归用例。

### 快速启动与验证

#### 运行时（`Node.js 24+`）

```bash
cd runtime
npm ci
npm test          # TypeScript 编译 + 单元测试
npm start         # 启动本机 DSH 运行时（127.0.0.1:4310）
```

#### Web 端（`Node.js 22+ / 24+`）

```bash
cd web
npm ci
npm run check     # 类型检查
npm test          # 单元与边界测试
npm run dev       # 本地开发服务 http://127.0.0.1:5173
```

#### macOS 端（`macOS 14+`、`Swift 6`）

```bash
cd macos
swift run ArgoCoreTests
swift run ArgoMac
# 可选打包：bash scripts/bundle-app.sh [--with-runtime]
```

#### iOS 端（`iOS 17+`、`macOS 14+`、`Swift 6`、`XcodeGen`）

```bash
cd ios
swift run ArgoIOSCoreTests
xcodegen generate && open ArgoIOS.xcodeproj
```

#### Android 端（`JDK 17+`、`Android SDK 36`）

```bash
cd android
./gradlew testDebugUnitTest assembleDebug
```

#### Windows 端（`.NET 8 SDK`、`Windows App SDK`）

```powershell
dotnet test windows/tests/Argo.Core.Tests/Argo.Core.Tests.csproj --configuration Release
dotnet build windows/src/Argo.Windows/Argo.Windows.csproj --configuration Release
```

### 安全、贡献与治理

- **安全策略**：请通过 GitHub 私密漏洞上报渠道提交安全问题，详见 [`SECURITY.md`](./SECURITY.md)。
- **参与贡献**：请遵循 Conventional Commits，并使用 `git commit -s` 进行 DCO 签名，详见 [`CONTRIBUTING.md`](./CONTRIBUTING.md)。
- **行为准则**：社区协作遵循 Contributor Covenant v2.1，详见 [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md)。
- **持续集成**：每次推送 `main` 与提交 PR 均自动校验 Runtime（Node 24）、Web、Apple Core（Swift 6）、Windows Core（.NET 8）及仓库卫生检查。
- **多平台自动发布（GitHub Release）**：推送版本标签（如 `git tag v0.2.0-alpha.1 && git push origin v0.2.0-alpha.1`）或在 Actions 手动触发 [`Release`](.github/workflows/release.yml) 工作流，即可自动构建并发布 **macOS（arm64 DMG，内嵌运行时）**、**Windows（x64 ZIP，内嵌运行时）**、**Android（APK）**、**iOS（未签名 IPA + Simulator 包）** 及 `SHA256SUMS.txt`。所有 `0.x` 版本默认标记为 GitHub Pre-release。

### 开源许可证

本项目基于 [Apache License, Version 2.0](./LICENSE) 开源，版权与归属声明见 [`NOTICE`](./NOTICE)。

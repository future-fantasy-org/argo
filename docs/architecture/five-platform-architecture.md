# 五端统一运行时与独立原生 UI 架构设计

[文档中心](../README.md) · [当前项目现状](../STATUS.md) · [DSH 运行机制与边界](dsh-runtime-and-boundaries.md) · [多平台支持矩阵](../verification/platform-matrix.md)

**本文档定义 Argo 面向 `macOS`、`iOS`、`Android`、`Windows`、`Web` 五个平台的目标技术架构。** 核心思路是：**同一颗本地 DSH Cordis 内核 + 同一套 `Argo Protocol` 传输无关协议 + 五套独立纯正原生 UI 工程**，在保证每一端均可独立部署、不依赖外部 Agent 服务的同时，通过“胖运行时视图投影 + Apple 双基准端先行 + AI Coding 对照复刻”锁死五端展示与交互一致性。

---

## 1. 架构目标与核心决策

| 目标 | 架构决策 | 解决的问题 |
| --- | --- | --- |
| **五端全部独立部署，不连接外部 Agent** | 每端均内置本地运行时，只需直连大模型 API（BYOK `apiKey` + `baseUrl`）即可独立完成规划、执行、交付与签收闭环，无需连接远程 Agent 或另一台电脑 | 消除移动端/纯 Web 对桌面端或外部服务的强依赖，真正做到单包即用 |
| **底层同一颗 DSH 内核、同一套协议** | 基于 `@deepseek-ai/dsh` 的纯 JS Cordis 内核，将内核与操作系统宿主解耦为 `argo-host-node` 与 `argo-host-embedded` 两种宿主实现，对外统一暴露 **`Argo Protocol`**（`argo-rpc`） | 不重写第二套 Agent 引擎；DSH 升级或宿主切换不波及上层协议与 UI |
| **单宿主 + 有界并发 Worker 池** | 每个客户端只运行 **1** 个本地运行时宿主，内部托管 **1 个 Super Agent（Supervisor / `Main chat`）+ N 个隔离 Worker 节点（`1..maxWorkers`）**，各自拥有独立会话与工作区 | 避免桌面端多进程内存暴涨及移动端系统强杀后台进程 |
| **五端 UI 代码独立，展示与交互严格一致** | 保留五套独立原生 UI 工程（macOS SwiftUI+AppKit、iOS SwiftUI、Android Kotlin+Compose、Windows C#+WinUI 3、Web React+TS）；采用 **胖运行时状态投影 + 瘦原生声明式 UI + Apple 双基准端（`macOS` / `iOS`）先行 + AI Coding 对照复刻 → 渐进式自动化** | 兼顾各平台原生质感与研发速度，避免多端各自重写业务状态机导致漂移 |

---

## 2. 统一组织与命名规范（`futurefantasy` 规范）

所有平台、包名与协议统一归入 **`futurefantasy`** 组织命名空间：

- **统一协议名称**：`Argo Protocol`（简称 `argo-rpc`，采用标准 JSON-RPC 2.0 信封 + 单调递增 `seq` 强类型事件流）
- **DSH Cordis 业务插件 ID**：`argo-runtime`

| 平台 / 维度 | 统一命名规范 | 说明 |
| --- | --- | --- |
| **TypeScript / NPM 包** | `@futurefantasy/argo-protocol` | 协议数据结构、方法名、事件流、ViewState 投影与错误码定义（当前真源位于 `runtime/src/protocol.ts`） |
| | `@futurefantasy/argo-runtime` / `@futurefantasy/argo-runtime-kernel` | 五端共享的 DSH Cordis 内核组装 + `argo-runtime` 业务、并发池、BYOK 与视图投影 |
| | `@futurefantasy/argo-host-node` | 面向桌面端与自托管 Web 的 Node 24 宿主层（FS / Shell / Python / MCP / 凭据） |
| | `@futurefantasy/argo-host-embedded` | 面向 iOS、Android 与纯静态 Web 的嵌入式单文件 Bundle 及进程内 WASM 工具箱 |
| | `@futurefantasy/argo-web` | Web 端独立应用（`web/`） |
| **macOS / iOS（Apple）** | Bundle ID：`com.futurefantasy.argo.macos` / `com.futurefantasy.argo.ios` | 两个独立的原生 UI 工程，分别作为桌面宽屏与移动窄屏的基准真源 |
| | 非 UI 共享 Swift Package：`ArgoKit`（规划中） | 仅封装 `Codable` 协议模型、`ArgoRuntimeTransport` 传输接口与事件流订阅，不包含 UI 视图 |
| **Android（Kotlin）** | Package：`com.futurefantasy.argo` | 独立 Jetpack Compose 原生 UI 工程与宿主桥接层 |
| **Windows（C# / WinUI 3）** | Namespace：`FutureFantasy.Argo`（如 `FutureFantasy.Argo.Core`、`FutureFantasy.Argo.Windows`） | 独立 WinUI 3 原生 UI 工程与 Node Sidecar 守护层 |

---

## 3. 五层全景架构图与分层职责

```text
┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
│ macOS 原生UI │ │ Windows原生UI│ │  Web 原生UI  │ │  iOS 原生UI  │ │Android 原生UI│
│SwiftUI+AppKit│ │ C# + WinUI 3 │ │  React + TS  │ │   SwiftUI    │ │Kotlin+Compose│
│ (桌面基准真源)│ │ (对齐 macOS) │ │(宽/窄对齐双源)│ │ (移动基准真源)│ │  (对齐 iOS)  │
└──────┬───────┘ └──────┬───────┘ └──────┬───────┘ └──────┬───────┘ └──────┬───────┘
       │                │                │                │                │
═══════╪════════════════╪════════════════╪════════════════╪════════════════╪═══════
  L4 独立原生 UI 层（纯声明式渲染：布局适配平台，组件语义/状态/文案/视觉严格一致）
═══════╪════════════════╪════════════════╪════════════════╪════════════════╪═══════
       ▼                ▼                ▼                ▼                ▼
┌──────────────────────────────────────────────────────────────────────────────────┐
│ L3 薄客户端通信层（ArgoKit / Kotlin / C# / TS 各语言原生 Transport 客户端）       │
│    仅负责收发 Argo Protocol JSON-RPC 包、断线重连与绑定运行时推送的 ViewState     │
│    严禁在各客户端本地重写会话隔离、单飞锁、权限推导或工具步骤翻译逻辑             │
└──────┬────────────────┬────────────────┬────────────────┬────────────────┬───────┘
       │ Local HTTP+SSE │ Local HTTP+SSE │ HTTP+SSE 或    │ WKScriptMsg    │ WebMessagePort
       │ / stdio IPC    │ / Named Pipe   │ Worker Port    │ + 流式回调桥接 │ (零拷贝 Bytes)
       ▼                ▼                ▼                ▼                ▼
╔══════════════════════════════════════════════════════════════════════════════════╗
║ L2 统一运行时协议层：Argo Protocol（argo-rpc，JSON-RPC 2.0 + Typed Event Stream） ║
║    传输无关 · 能力协商驱动 · seq 递增可重放 · 防腐层隔离 DSH 内部升级变化         ║
╠══════════════════════════════════════════════════════════════════════════════════╣
║ L1 共享 DSH 内核层（runtime/src/kernel/* + argo-runtime）                         ║
║    cordis + dsh-agent-loop + dsh-session + dsh-llm + dsh-tools + dsh-subagent    ║
║    + argo-runtime 插件（Worker 并发池 / BYOK 配置 / Ticket 状态机 / humanizer /  ║
║      航海图 / 视图投影）                                                          ║
╚══════════════╤════════════════════════════════════════════╤══════════════════════╝
               ▼                                            ▼
┌──────────────────────────────────────┐ ┌─────────────────────────────────────────┐
│ L0a 桌面/自托管宿主                  │ │ L0b 移动/纯前端嵌入式宿主（路线 A）       │
│ @futurefantasy/argo-host-node        │ │ @futurefantasy/argo-host-embedded       │
│ macOS / Windows：内嵌便携 Node 24     │ │ iOS：0x0 Headless WKWebView（系统 JIT） │
│ Web 自托管：单容器 Node 24 同源托管   │ │ Android：Headless WebView（V8 JIT）     │
│ 隔离 FS + 真机 Bash/PowerShell/Python│ │ Web 纯静态：Dedicated Web Worker        │
│ + MCP + 持久化存储 + 系统凭据库      │ │ + WASM 虚拟 Bash/QuickJS + 原生网络/FS  │
└──────────────────────────────────────┘ └─────────────────────────────────────────┘
```

| 分层 | 核心职责 | 严禁越界的行为 |
| --- | --- | --- |
| **L4 独立原生 UI** | 原生视图渲染、平台特色外壳（桌面三栏+菜单栏 / 移动对话首页+侧栏+弹层）、手势与可访问性 | 禁止硬编码业务状态迁移、禁止自行解析原始 LLM/tool 参数拼接步骤文案、禁止写 `if (isIOS)` 决定核心功能显隐 |
| **L3 薄客户端通信层** | 维护与本地运行时的 Transport 通道、JSON-RPC 序列化、订阅递增 `seq` 事件流与 `reconcile` 同步 | 禁止缓存多套真源状态、禁止吞掉 `SESSION_BUSY` / `CONTEXT_ISOLATION_REQUIRED` / `truncated` 错误 |
| **L2 `Argo Protocol`** | 定义跨语言稳定契约、错误码、能力清单与 View Projection 数据模型 | 禁止将契约绑定到 HTTP 路由细节或特定语言 RPC 框架 |
| **L1 共享 DSH 内核** | 运行 DSH Cordis 循环、管理 Worker 并发池、维护会话单飞锁与隔离校验、执行工具守卫、计算并广播 `ViewState` | 禁止直接调用 `child_process` 或 `node:fs`（全部通过 L0 `HostAdapter` 注入） |
| **L0 本地宿主与持久化** | 提供文件系统、原生 HTTP/SSE、本地数据库（目标 SQLite WAL）、安全凭据库、进程/前台保活与工具沙箱 | 禁止将 API Key 写入工作区或明文配置文件；禁止绕过工作区路径校验 |

---

## 4. 运行时层详解：五端如何独立内嵌 DSH

### 4.1 五端部署与宿主能力矩阵

| 平台 | 独立分发形态 | DSH 运行载体 | `Argo Protocol` 通道 | 文件 / 网络 / 存储 / 凭据桥接 | 可用工具集（均直连大模型 API） |
| --- | --- | --- | --- | --- | --- |
| **macOS** | `.app` / `.dmg`（`Resources/runtime/` 内嵌便携 Node 24） | `argo-host-node`（Sidecar 子进程） | `127.0.0.1` HTTP+SSE 或 `stdio` JSON-RPC | OS 隔离工作区、本地持久化、Keychain、菜单栏与快捷面板 | **Full**：工作区读写、Bash/Python、联网检索/抓取、子代理、MCP |
| **Windows** | `.zip` / `.msi`（`<AppDir>/runtime/` 内嵌便携 Node 24） | `argo-host-node`（`DshRuntimeSupervisor` 托管 Sidecar） | `127.0.0.1` HTTP+SSE 或 Named Pipe | OS 隔离工作区、本地持久化、Credential Manager | **Full**：工作区读写、PowerShell/Python、联网检索/抓取、子代理、MCP |
| **Web（自托管）** | 单容器 Docker / 单服务 | `argo-host-node`（同进程托管静态 UI + 运行时） | 同源 HTTP+SSE / WebSocket | 容器持久化卷、环境变量/密钥库 | **Full**：与桌面端同构，企业或个人一键内网独立部署 |
| **iOS** | App Store `.ipa`（零外部引擎二进制） | `argo-host-embedded`（`0x0 Headless WKWebView`） | `WKScriptMessageHandlerWithReply` + 流式回调桥接 | `Documents/argo/workspaces/`、`URLSession` 流式代理、原生 SQLite、Keychain | **Embedded（路线 A）**：沙箱文档读写、虚拟 Bash（TS/WASM）、QuickJS/按需 Pyodide、联网、子代理 |
| **Android** | `.apk` / `.aab`（零外部 `.so` 引擎包） | `argo-host-embedded`（隐藏 `Headless WebView`） | `WebViewCompat.createWebMessageChannel`（`WebMessagePort`） | `filesDir/argo/workspaces/` + SAF/`FileProvider`、`OkHttp` 流式代理、原生 SQLite、Keystore、`ForegroundService` 保活 | **Embedded（路线 A）**：同 iOS，外加任务期后台保活与通知栏实时星舟进度 |
| **Web（纯静态）** | 纯静态站点 / PWA（零后端） | `argo-host-embedded`（`Dedicated Web Worker`） | `MessagePort`（内存零拷贝） | OPFS 虚拟工作区、`sqlite-wasm`、浏览器直连（或可选代理） | **Embedded（路线 A）**：与移动端同一份内核 Bundle 与 WASM 工具箱 |

### 4.2 桌面与自托管 Web（`argo-host-node`）

1. **客户端托管生命周期（macOS / Windows）**：安装包内嵌对应平台与架构的便携版 Node 24 及生产依赖，新机器免装 Node / `dsh` CLI。应用启动时静默拉起 Sidecar（通过握手返回端口与一次性 Bearer Token），退出时优雅回收；Windows 端通过 `DshRuntimeSupervisor` 单例串行化管理启动与退出，并规划绑定 JobObject 防止异常退出遗留孤儿进程。
2. **单进程 Web 自托管版**：将 `@futurefantasy/argo-web` 构建产物与 `argo-host-node` 打包为单一服务/容器，同时提供静态页面与同源 `Argo Protocol` 接口。
3. **完整工具集**：继续沿用 DSH 的 `workspace-write` / `readonly` 分级策略，所有路径通过 `realpath` 规范化后收敛在当前会话隔离目录内，支持原生 Bash / PowerShell / Python 脚本执行与 MCP 扩展。

### 4.3 移动端与纯静态 Web（`argo-host-embedded` —— 路线 A）

**为什么选择路线 A，而不交叉编译无 JIT 的 Bun / Node 原生库？**

- iOS 禁止第三方 App 申请 `MAP_JIT` 可写可执行内存，也禁止 `fork` / `exec` 任意子进程。静态嵌入无 JIT 的 `libnode` / `C_LOOP` 运行时会显著增大包体并引入重型 C++/Zig 跨平台编译维护成本。
- **路线 A 的核心机制**：复用操作系统自带 WebView / Worker 的官方签名进程（iOS `WKWebView` 的 `WebContent` 进程、Android 常青 Chromium WebView）。它们**原生拥有系统级 JS JIT + WebAssembly JIT 加速，0 MB 引擎体积开销，零 `fork/exec` 调用，完全符合 App Store 与 Google Play 审核规范**。

#### iOS 端目标实现（SwiftUI + `Headless WKWebView`）
- 界面保持纯 SwiftUI，App 内维护一个不显示的 `0x0 Headless WKWebView`，加载随包内置的嵌入式运行时 Bundle。
- 通过 `WKScriptMessageHandlerWithReply` + 流式分片回调传递 `Argo Protocol` 消息，零网络端口占用。
- LLM 请求与 `web_fetch` 经 Swift `URLSession` 原生流式代理转发，彻底规避 CORS 并兼容系统代理/VPN。
- 工作区落盘于 `Documents/argo/workspaces/<spaceId>/<argoSessionId>/`，API Key 仅存 iOS Keychain。

#### Android 端目标实现（Jetpack Compose + `Headless WebView` + `ForegroundService`）
- 基于系统常青 `Android System WebView`（Chromium V8 JIT），加载与 iOS / 纯静态 Web 100% 同一份嵌入式运行时 Bundle。
- 通过 `WebViewCompat.createWebMessageChannel` 建立 `WebMessagePort`，二进制读写走 `Transferable ArrayBuffer`。
- 网络流代理转发给 Kotlin `OkHttp` 执行流式 SSE 与网页抓取。
- 不申请 `MANAGE_EXTERNAL_STORAGE`；工作区落盘于 `context.filesDir/argo/workspaces/`，外部导入走 SAF / `ACTION_SEND`，导出走 `FileProvider`；API Key 经 Android Keystore 加密存储。
- 任务执行期拉起 `ForegroundService`（`foregroundServiceType="dataSync"`）在通知栏展示进度与停止按钮，任务结束后立即释放。

#### Web（纯静态零后端模式）
- 在 `Dedicated Web Worker` 中加载同一份嵌入式运行时 Bundle，通过 `MessagePort` 与主线程通信；持久化基于 OPFS + `sqlite-wasm`。

#### 进程内沙箱工具箱（替代外部子进程）
- **虚拟 Bash（`just-bash` / BusyBox-WASM）**：在沙箱工作区上支持常用管道、`grep`、`jq`、`sed`、`awk` 与文本批处理。
- **轻量脚本沙箱**：默认内置 `QuickJS-WASM` 处理表格与 JSON 分析；重型 Python 场景可按需懒加载缓存 `Pyodide`。
- 所有工具调用统一受 `argo-runtime` 工作区路径校验与只读/可写策略守卫约束。

---

## 5. `Argo Protocol` 协议设计与防腐层机制

### 5.1 为什么用 `argo-runtime` 防腐层 + JSON-RPC 2.0

核查 `@deepseek-ai/dsh@0.3.0-rc.4` 后确认，DSH 原生接口（`dsh-acp` 与 `dsh-api-gateway`）偏底层 IDE 或强绑定 TypeScript 客户端，缺少 Argo 的空间、Main/Side chat、Ticket 签收、`docs/` + `MANIFEST.md` 物化、星舟聚合态和航海图概念。

因此由 `argo-runtime` 作为**防腐层（Anti-Corruption Layer）**：对下隔离 DSH 内部 API 演进，对上输出标准 **JSON-RPC 2.0** 信封（请求 `{ jsonrpc: "2.0", id, method, params }`、服务端事件 `{ jsonrpc: "2.0", method: "argo.event", params }`），Swift `Codable`、Kotlin `Serializable`、C# `System.Text.Json` 与 TypeScript 无需第三方 RPC 框架即可原生收发，且同一套报文可直接复用于 HTTP+SSE、stdio、Named Pipe、`WKScriptMessageHandler`、`WebMessagePort` 与 `MessagePort`。

### 5.2 核心协议域

| 协议域 | 核心方法 / 事件 | 关键契约约束 |
| --- | --- | --- |
| **`runtime.*`** | `handshake`、`health`、`config.get`、`config.set`、`config.test` | 返回协议版本、宿主类型（`node` / `embedded`）、**`capabilities` 能力清单**与脱敏 BYOK 配置视图。**UI 严格按能力清单渲染入口，禁写平台硬编码** |
| **`pool.*`** | `pool.snapshot`、`pool.dispatch`、`pool.inspect`、`pool.send`、`pool.stop` | 管理单宿主下的 Super Agent 与有界并发 Worker 池（默认 3，上限 8），输出星舟聚合态 |
| **`session.*`** | `create`、`resume`、`list`、`reconcile` | 保留单飞锁（`SESSION_BUSY`）、所有者/权限收缩隔离（`CONTEXT_ISOLATION_REQUIRED`）、工作区缺失（`WORKSPACE_MISSING`）；仅在真正恢复底层 `dshSessionId` 且工作区校验通过时才返回 `resumeState: "resumed"` |
| **`run.*`** | `start`、`cancel`、`answer`；事件流 `argo.event` | `answer` 回复 `awaiting_answer` 澄清问题。每条事件携带单调递增 **`seq`**（支持 `fromSeq` 断线重放），覆盖 `status`、`text_delta`、`step_card`、`todo_update`、`artifacts_update`、`awaiting_answer`、`approval_request`、`usage`、`completed`、`stopped`、`uncertain`、`failed` |
| **`workspace.*`** | `materialize`、`tree`、`read`、`write`、`export` | **协议级防截断覆写**：`workspace.read` 返回 `etag`（内容哈希）与 `truncated: boolean`；`workspace.write` 必须携带 `expectedEtag` 做乐观锁校验，且当 `truncated === true` 时禁止整文件覆写 |
| **`approval.*`** | `resolve` | 响应工具守卫挂起的 `approval_request` 事件，明确记录审批来源与动作结果并写入审计 |
| **`identity.*`** | `goals.*`、`proposals.*`、`memories.*`、`schedules.*`、`audit.list` | 统一承载航海图「航程 / 船舱」两组五项的长期目标、建议草稿、分级规范与记忆、自动化计划及审计记录 |

### 5.3 胖运行时视图投影（Server-Driven View Projection）

为防止五端各自推导状态产生分叉，下列数据统一在 `runtime/` 内计算完毕后推送给客户端，五端 UI 仅做声明式绑定：

- **会话阶段与允许动作**：输出当前阶段（`waiting` / `queued` / `working` / `awaiting_answer` / `awaiting_review` / `blocked` / `ended`）以及 **`allowedActions`** 白名单（如 `["reply", "open_canvas", "sign_off", "convert_to_task"]`）。
- **人性化步骤卡片（`step_card`）**：统一在内核侧（[`runtime/src/humanizer.ts`](../../runtime/src/humanizer.ts)）将底层工具调用转换为 `{ iconToken, title, summary, statusBadge, artifactRefs }`。
- **星舟顶栏聚合态**：统一广播 `{ activeCount, queuedCount, pendingReviewCount, pendingApprovalCount, bannerState }`。

### 5.4 目标统一 SQLite 持久化（WAL 模式）

规划用单库 SQLite（WAL）替代当前零散 JSON 状态文件：桌面与自托管端使用 Node 24 内置 `node:sqlite`，iOS / Android 使用原生 SQLite，纯静态 Web 使用 `sqlite-wasm`。表结构五端一致：

- `sessions` / `tickets` / `runs` / `run_events`（事件溯源，支撑断线重放与崩溃重启后 `reconcile`）
- `goals` / `proposals` / `memories` / `schedules` / `audit_logs`

---

## 6. 五端独立原生 UI 一致性工程机制

### 6.1 Apple 双基准端作为 Source of Truth

- **`macos/`（桌面端真源）**：定义桌面宽屏布局（左栏导航与会话 + 中栏工作台 + 右栏可全屏文件画布 + 顶栏星舟与航海图抽屉），`windows/` 与 `web/` 桌面布局严格对齐。
- **`ios/`（移动端真源）**：定义移动窄屏布局（对话首页 + 左侧会话与工作区抽屉 + 顶部星舟航海图弹层 + 全屏文件阅读编辑），`android/` 与 `web/` 移动布局严格对齐。
- **共享非 UI 包 `ArgoKit`（规划中）**：`macos/` 与 `ios/` 保持两套独立原生 SwiftUI UI，仅在非 UI 通信层共用本地 Swift Package `ArgoKit`。

### 6.2 面向跨端复刻的三个轻量锚点

1. **单一可读协议真源**：维护清晰的 [`runtime/src/protocol.ts`](../../runtime/src/protocol.ts)，各端对照翻译为地道的 Swift `Codable`、Kotlin `data class`、C# `record` 与 Web TypeScript 代码。
2. **1:1 页面与组件命名映射（Parity Map）**：

   | 核心组件语义 | 桌面端基准（`macos/`）及对齐端（`windows/`、`web/`） | 移动端基准（`ios/`）及对齐端（`android/`、`web/`） |
   | --- | --- | --- |
   | 工作台主页面 | `WorkbenchView` | `WorkbenchScreen` |
   | 顶栏星舟状态 | `StarboatStatusBar` | `StarboatCapsule` |
   | 主/并行对话列表 | `ChatSidebarList` | `ChatListSheet` |
   | 对话回合与折叠步骤 | `TurnCard` / `StepSummaryRow` | `TurnCard` / `StepSummaryRow` |
   | 澄清提问卡（`awaiting_answer`） | `ClarifyQuestionCard` | `ClarifyQuestionCard` |
   | 权限审批确认卡 | `ApprovalRequestCard` | `ApprovalRequestCard` |
   | 交付文件卡片芯片 | `ArtifactChip` | `ArtifactChip` |
   | 文件预览与编辑画布 | `ArtifactCanvasPane` | `ArtifactSheet` |
   | 航海图入口与五面板 | `VoyageInspectorDrawer` | `VoyageSheet` |
   | 资料选择器 | `MaterialPickerPopover` | `MaterialPickerSheet` |
   | 建议草稿审阅卡 | `ProposalDraftCard` | `ProposalDraftCard` |
   | 离线 / 错误与恢复提示条 | `RuntimeNoticeBanner` | `RuntimeNoticeBanner` |

3. **黄金录制流与五端 UI 自动化验收**：通过 `runtime/fixtures/*.jsonl` 录制流与 [`acceptance/`](../../acceptance/README.md) 中的五端自动化 UI 验收脚本（Playwright / XCUITest / Compose / Windows UIA）持续回归。

### 6.3 三阶段渐进自动化路线

| 阶段 | 核心工作方式 | 自动化范围 |
| --- | --- | --- |
| **Stage 1：基准定型期（当前）** | 打通 `runtime` 双宿主与 `macOS + iOS` 双基准端闭环，对齐 Android / Windows / Web | 零重型 Codegen 负担，依靠五端 UI 验收脚本与 `.jsonl` 夹具回放做跨端回归 |
| **Stage 2：高频项沉淀期** | 五端主体 UI 已对齐，进入日常需求迭代 | 将稳定的中英文词典（i18n）、语义图标映射与 Design Tokens 抽取为共享 JSON 同步至五端 |
| **Stage 3：协议稳态期** | `Argo Protocol` 字段趋于稳定 | 接入 CI 协议契约校验与跨端截图回归流水线 |

---

## 7. 仓库目录结构（当前与目标）

```text
argo/
├── docs/                        # 统一文档中心（TOC、现状、架构、产品、多端对照与验收）
├── acceptance/                  # 五端 UI 自动化验收脚本、无密钥夹具网关与验收记录
├── runtime/                     # 统一 DSH 运行时（@futurefantasy/argo-runtime）
│   ├── src/
│   │   ├── protocol.ts          # Argo Protocol (argo-rpc v1.0) 唯一可读真源（零 Node 依赖）
│   │   ├── kernel/              # 共享内核模块（config / llmClient / pool / router / nodeAdapters）
│   │   ├── host-embedded/       # 嵌入式零 Node 运行时入口与 Bundle 构建
│   │   └── plugin/              # DSH Cordis 插件（持续向 kernel/ 拆分收敛）
│   └── fixtures/                # 黄金协议事件流样本（.jsonl）
├── shared-apple/                # 【规划中】macOS 与 iOS 共用的非 UI Swift Package（ArgoKit）
├── macos/                       # 【桌面端基准真源】SwiftUI + AppKit + 内嵌 Node 24 Sidecar
├── ios/                         # 【移动端基准真源】SwiftUI（目标：Headless WKWebView）
├── android/                     # 【对齐 ios/】Kotlin Compose（目标：Headless WebView + ForegroundService）
├── windows/                     # 【对齐 macos/】C# WinUI 3 + 内嵌便携 Node 24 Sidecar
└── web/                         # 【对齐双基准】React 19 + TS（支持自托管 Node 网关；目标补齐纯前端 Worker）
```

---

## 8. 分阶段落地进度（Phase 1 → Phase 4）

> 各模块精确的当前状态详见 [当前项目现状](../STATUS.md)。

1. **Phase 1：固化 `Argo Protocol` 与核心内核模块（大部分已完成）**
   - 已落地 `runtime/src/protocol.ts`、`kernel/config.ts`（BYOK）、`kernel/pool.ts`（Worker 并发池）、`kernel/router.ts`（JSON-RPC 路由 + `seq` 重放 + ETag 防截断写保护）及 `host-embedded/` 核心。
   - 待完成：彻底拆解 `runtime/src/plugin/index.ts`、落地单库 SQLite（WAL）持久化。
2. **Phase 2：桌面端独立包闭环与移动端真源对齐（进行中）**
   - 已完成：`macos/` 与 `windows/` 随包内嵌便携 Node 24 + DSH 运行时；`ios/`、`android/`、`web/` 完成 UI 对齐与真实 HTTP 网关交付闭环。
   - 待完成：抽离 `shared-apple/ArgoKit`；在 `ios/` 跑通 `0x0 Headless WKWebView` + `URLSession` 原生流式桥接与 WASM 工具箱。
3. **Phase 3：全五端脱离网关独立运行（待推进）**
   - 在 `android/` 接入 `Headless WebView` + `WebMessagePort` + `OkHttp` + `ForegroundService`。
   - 在 `web/` 补齐纯静态 `Dedicated Web Worker` + OPFS 模式，与自托管 Node 模式并存。
4. **Phase 4：沉淀高频自动化与契约回归（待推进）**
   - 抽取共享 i18n 词典、语义图标与 Design Tokens，补全 CI 协议契约测试与跨端截图回归。

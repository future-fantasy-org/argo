# 五端统一运行时与多端 UI 架构设计

[文档中心](../README.md) · [当前项目现状](../STATUS.md) · [Electron 桌面架构决策](electron-desktop.md) · [DSH 运行机制与边界](dsh-runtime-and-boundaries.md) · [可升级运行时与插件扩展](upgradeable-runtime-and-plugins.md) · [多平台支持矩阵](../verification/platform-matrix.md)

**本文档定义 Argo 面向 `macOS`、`Windows`、`iOS`、`Android`、`Web` 五个平台收敛后的目标技术架构（[#55](https://github.com/future-fantasy-org/argo/issues/55)）。**

核心演进决策：
1. **全平台收敛为唯一一颗真内核**：只保留 **`argo-host-node`（真实 `@deepseek-ai/dsh` Cordis 内核）** 作为唯一的完整执行底座，彻底放弃“在移动端 WebView 里用 WASM 造假 Linux/Bash”的无底洞路线。
2. **桌面端统一 Electron（macOS / Windows）**：基于 `desktop/`（Electron，已于 v0.3.0 切换为默认发布）+ `web/`（React 工作台）统一桌面主工作台，本机内嵌 `argo-host-node` 保持 Local-First，支持一键切到云端/自托管 Remote Worker，并天然兼容 DSH 插件生态（含 `dsh-client-modules` / `ui-slots`）。
3. **移动端保留纯原生（iOS SwiftUI + Android Compose）**：彻底放弃在移动端本地运行完整 DSH 运行时，专注做 **云端 Worker 或用户自托管 `argo-host-node`（公司服务器 / 家里常开电脑）的纯原生远程工作台、推送审批与画布阅读签收终端**。
4. **已写好的 `host-embedded` 降级处置**：不浪费，降级为**无网关时的轻对话 / 离线演示模式**，不再往里面堆 WASM 工具箱，也不再对用户宣称它是完整 DSH 运行时。
5. **个人 Super Agent 控制面预留架构位**：在协议与控制面层明确四层结构（Session 版本层、生命周期层、Tag 经验层、节点路由层）及可选 ACP 外部执行器接口；其中 **Session 版本化与 Tag 认知方法论本阶段仅定义架构边界，暂不实施具体功能**。

---

## 1. 架构目标与核心决策

| 目标 | 架构决策 | 解决的问题 |
| --- | --- | --- |
| **唯一真内核，不维护两套重运行时** | 全平台唯一完整执行底座收敛为 `@futurefantasy/argo-host-node`（真实 `@deepseek-ai/dsh` Cordis 内核），桌面本机内嵌运行、云端/自托管节点 7×24 运行 | 彻底告别“移动端 WebView + WASM 假 Bash”的工程泥潭，确保所有端都能获得 100% 完整 DSH 能力（Shell / Python / MCP / DSH 插件） |
| **桌面 Local-First + 云端混合 Worker** | 桌面端默认本机内嵌 `argo-host-node`（敏感资料不出本机、BYOK 直连模型），同时支持按任务或会话一键切到云端/自托管 Remote Worker | 既保住个人数据主权与零云端锁定，又补齐 7×24 后台运行、定时自动化与重算力沙箱能力 |
| **桌面统一 Electron，移动保留纯原生** | macOS / Windows 桌面端已统一收敛至 `desktop/`（Electron）+ `web/`（React）；iOS（SwiftUI）与 Android（Jetpack Compose）保持纯原生远控、推送审批与画布签收体验 | 桌面端以一套前端同时支持重度画布、内嵌浏览器预览与 DSH React UI 插件生态；移动端保住一流的原生手感、软键盘联动与系统推送审批体验 |
| **保留 DSH 深度定制 + 预留外挂生态** | 通过 `@deepseek-ai/dsh-plugin-manager`（含内置便携 `pnpm` + HMR）允许用户直接通过 Argo 安装与管理 DSH 插件；同时在控制面下方预留 **ACP Client Adapter** 扩展口 | 避免陷入封闭黑盒（如消费级云管家），既可随时用 Cordis 插件深度定制，也能按需调度 Claude Code / Codex / Pi 等外部 Harness |
| **胖运行时投影 + 单库 SQLite 真源** | 控制面以单库 SQLite（WAL）为唯一真源，通过传输无关的 **`Argo Protocol`**（`argo-rpc`，JSON-RPC 2.0 + `seq` 可重放事件流）向各端推送 ViewState | 客户端保持瘦表现层，断网重连后通过 `reconcile` + `fromSeq` 无缝恢复进度、审批与待签收产物 |

---

## 2. 总体分层架构图

```text
┌──────────────────────────────────────────────────────────────────────┐
│ L4 多端 UI（瘦表现层，聚焦个人工作台）                                │
│    桌面端（Electron：macOS / Windows）：主工作台 + 交付画布 +         │
│      显式 Context 面板位 + DSH UI 插件承载                            │
│    移动端（iOS SwiftUI / Android Compose）& Web：                     │
│      纯原生远控、推送审批、星舟进度、画布预览与签收                   │
│      （无网关时可降级进入 host-embedded 轻对话 / 离线演示模式）       │
└───────────────────────────────┬──────────────────────────────────────┘
                                │  Argo Protocol（JSON-RPC 2.0 + seq 重放）
┌───────────────────────────────▼──────────────────────────────────────┐
│ L3 个人 Super Agent 控制面（单库 SQLite WAL 为唯一真源）              │
│  1. Session 版本层*：干净快照 Fork / Diff / Cherry-pick / Merge       │
│  2. 生命周期层*    ：动态 Worker（用完即弃）↔ 转正专职 Agent ↔ 休眠   │
│  3. Tag 经验层*    ：Personal Taste Tag（全局）+ Domain Tags（挂载）  │
│  4. 节点路由层     ：Local Host（本机） / Remote Host（自托管/云端）  │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
             ┌──────────────────┴──────────────────┐
             ▼                                     ▼
┌─────────────────────────────────┐  ┌─────────────────────────────────┐
│ L2a 核心引擎：DSH Cordis 内核     │  │ L2b 可选外挂：ACP Client Adapter │
│ （argo-host-node，唯一完整底座） │  │ （按需借力外部最强执行器）        │
│  · argo-context（上下文与隔离）   │  │  · Claude Code / Codex / Pi 等   │
│  · argo-isolation（认知硬隔离）   │  │  · 统一翻译为 argo.event 与产物  │
│  · argo-guard（审批 + 凭证代理）  │  │                                 │
│  · dsh-plugin-manager + HMR     │  │                                 │
│  · 自定义 DSH 插件 / MCP / Skills│  │                                 │
└─────────────────────────────────┘  └─────────────────────────────────┘
```

> `*` 标注的 L3 Session 版本层、动态 Worker 生命周期层与 Tag 经验层（个人认知方法论）**本阶段仅在整体架构中预留清晰边界，暂不实施具体功能**；当前优先完成唯一真内核 `argo-host-node`、远程/云端节点路由、DSH 插件管理、Electron 桌面增强与移动端纯原生远控收敛。

| 分层 | 核心职责 | 严禁越界的行为 |
| --- | --- | --- |
| **L4 多端 UI** | 声明式视图渲染、交付画布预览/编辑/签收、系统推送与审批确认、原生手势与快捷键 | 禁止在客户端重写业务状态机、权限推导或工具步骤翻译；禁止移动端宣称 `host-embedded` 为完整 DSH 运行时 |
| **L3 控制面与协议** | `Argo Protocol`（`argo-rpc`）契约、单库 SQLite（WAL）事件溯源、单宿主有界并发 Worker 池、Local/Remote 节点路由与断线 `fromSeq` 重放 | 禁止吞掉 `SESSION_BUSY` / `CONTEXT_ISOLATION_REQUIRED` / `truncated` 错误；禁止绕过 ETag 防截断保护 |
| **L2a `argo-host-node`** | 运行真实 `@deepseek-ai/dsh` Cordis 内核、持久化 Profile、内置便携 `pnpm` + `dsh-plugin-manager` + HMR、真实 Shell/Python/MCP 工具与沙箱守卫 | 禁止将明文大模型 `apiKey` 写入工作区或暴露给第三方插件 |
| **L2b ACP 外挂层（可选）** | 通过 Agent Client Protocol 桥接外部 Harness（Claude Code / Codex / Pi 等），将外部事件翻译为统一 `argo.event` | 禁止绕过 Argo 审批守卫与工作区隔离策略 |

---

## 3. 统一组织与命名规范（`futurefantasy` 规范）

所有平台、包名与协议统一归入 **`futurefantasy`** 组织命名空间：

- **统一协议名称**：`Argo Protocol`（简称 `argo-rpc`，标准 JSON-RPC 2.0 信封 + 单调递增 `seq` 强类型事件流）
- **DSH Cordis 业务插件 ID**：`argo-runtime`

| 平台 / 维度 | 统一命名规范 | 说明 |
| --- | --- | --- |
| **TypeScript / NPM 包** | `@futurefantasy/argo-protocol` | 协议数据结构、方法名、事件流、ViewState 投影与错误码定义（当前真源位于 `runtime/src/protocol.ts`） |
| | `@futurefantasy/argo-runtime` | 唯一真内核 `argo-host-node`（真实 DSH Cordis 内核组装、Worker 并发池、BYOK、节点路由、插件管理桥接与视图投影） |
| | `@futurefantasy/argo-desktop` | 统一 macOS / Windows 桌面端 Electron 工程（`desktop/`，内嵌便携 Node 24 + `pnpm` + `argo-host-node`，默认发布） |
| | `@futurefantasy/argo-web` | Web 端独立 React 应用（`web/`，与 Electron 共享核心工作台视图） |
| | `@futurefantasy/argo-host-embedded`（降级维护） | 零 Node 依赖的轻量 Bundle，**仅作为无网关时的轻对话 / 离线演示模式** |
| **Apple（iOS / 原有 macOS）** | Bundle ID：`com.futurefantasy.argo.ios`（移动端真源） | 独立 SwiftUI 原生移动端，专注远程节点控制、推送审批与画布签收；原 `macos/` 作为回退基线保留 |
| **Android（Kotlin）** | Package：`com.futurefantasy.argo` | 独立 Jetpack Compose 原生移动端（对齐 `ios/`），专注远程节点控制、通知栏进度与审批签收 |
| **Windows（回退基线）** | 原 `windows/`（WinUI 3） | 作为原生回退基线保留，日常迭代聚焦 `desktop/` + `web/` |

---

## 4. 平台分工与部署矩阵

| 平台 | 分发形态 | 运行时连接模式 | 核心职责与能力边界 |
| --- | --- | --- | --- |
| **桌面端（macOS / Windows）** | **统一 Electron 安装包**（`.dmg` / `.zip`，v0.3.0 默认发布），随包内嵌便携 **Node 24 + `pnpm.cjs` + `argo-host-node`** | **默认 Local-First（本机 `argo-host-node`）**；支持一键切换至 **Remote Worker**（自托管/云端 `argo-host-node`） | 完整个人主工作台：全量真实 DSH 工具（Bash/PowerShell/Python/MCP）、DSH 插件与 UI 插件安装（`dsh-plugin-manager` + HMR）、交付画布、内嵌网页预览、显式 Context 面板位 |
| **云端 / 自托管 Remote Node** | 单容器 Docker / 独立 Node 24 服务（`argo-host-node`） | 7×24 常驻监听安全远程通道（Bearer Token + TLS / Tailscale） | 承接移动端与桌面端派发的 7×24 长周期任务、定时自动化、重算力沙箱与远程插件管理；单库 SQLite（WAL）持久化支持断线 `fromSeq` 重放 |
| **iOS（移动端基准）** | App Store / TestFlight `.ipa`（纯原生 SwiftUI） | **默认连接云端或自托管 `argo-host-node`**；无网关时可降级进入 `host-embedded` 轻对话/离线演示模式 | 随时发任务、实时查看星舟进度、系统推送与高危审批（`approval.resolve`）、全屏画布阅读与签收；带自定义 Web UI 的 DSH 插件面板按需经 `WKWebView` 预览 |
| **Android（对齐 iOS）** | `.apk` / `.aab`（纯原生 Kotlin + Compose） | **默认连接云端或自托管 `argo-host-node`**；无网关时可降级进入 `host-embedded` 轻对话/离线演示模式 | 同 iOS，外加通知栏进度/审批快捷操作；自定义 Web UI 插件面板按需经系统 `WebView` 预览 |
| **Web** | 静态前端 / 同源托管 React 应用 | 连接自托管或云端 `argo-host-node`（无网关时可降级为轻演示模式） | 宽屏/窄屏响应式工作台，与 Electron 桌面端共享 React 组件 |

### 关于 `argo-host-embedded` 的明确边界

- **保留用途**：当移动端或纯静态 Web 尚未配置远程 `argo-host-node`、或处于离线体验阶段时，提供**轻量 BYOK 文本对话与演示能力**，避免首次打开变成白屏死胡同。
- **明确不再投入的方向**：不再往 `host-embedded` 堆砌 WASM 虚拟 Bash、QuickJS、Pyodide 或模拟 DSH 插件生态；UI 上必须明确区分「已连接完整 DSH 节点（Local / Remote）」与「轻对话/离线演示模式」，不向用户误导宣称其具备完整 DSH 能力。

---

## 5. `Argo Protocol`（`argo-rpc`）与核心机制

### 5.1 协议域总览

`argo-runtime` 作为 DSH 内部 API 之上的防腐层，对外暴露标准 **JSON-RPC 2.0** 与单调递增 `seq` 事件流，同一套报文复用于本机 IPC/HTTP+SSE 与远程 TLS/WebSocket 通道：

| 协议域 | 核心方法 / 事件 | 关键契约约束 |
| --- | --- | --- |
| **`runtime.*`** | `handshake`、`health`、`config.get`、`config.set`、`config.test`、`nodes.list`、`nodes.select` | 返回宿主类型、协议版本、**`capabilities` 能力清单**（含 `local_node` / `remote_node` / `dsh_plugins` / `light_demo`）与脱敏 BYOK 配置 |
| **`pool.*`** | `pool.snapshot`、`pool.dispatch`、`pool.inspect`、`pool.send`、`pool.stop` | 管理单宿主 1 Supervisor + N 隔离 Worker 池，支持指定 `targetNode`（`local` 或 `remote:<nodeId>`）并广播星舟聚合态 |
| **`session.*`** | `create`、`resume`、`list`、`reconcile` | 保留单飞锁（`SESSION_BUSY`）、上下文隔离校验（`CONTEXT_ISOLATION_REQUIRED`）、工作区缺失（`WORKSPACE_MISSING`）；未来承接 Session 版本化操作 |
| **`run.*`** | `start`、`cancel`、`answer`；事件流 `argo.event` | 携带单调递增 **`seq`**，支持跨网络断线后 `fromSeq` 无缝重放（`status`、`text_delta`、`step_card`、`artifacts_update`、`awaiting_answer`、`approval_request`、`completed`、`stopped`、`failed`） |
| **`workspace.*`** | `materialize`、`tree`、`read`、`write`、`export` | **协议级防截断覆写**：`read` 返回 `etag` 与 `truncated`；`write` 必须携带 `expectedEtag`，`truncated === true` 时禁止整文件覆写 |
| **`approval.*`** | `resolve` | 响应本地或云端 Worker 挂起的 `approval_request`（含高危工具调用与 DSH 插件 `pendingBuilds` 构建脚本审批） |
| **`plugin.*` / `mcp.*`** | `plugin.list`、`plugin.inspect`、`plugin.install`、`plugin.update`、`plugin.enable`、`plugin.disable`、`plugin.remove`、`mcp.*` | 直接桥接 `argo-host-node` 内的 `@deepseek-ai/dsh-plugin-manager`（含安装日志流与 `cancelInstall`）及 MCP 管理 |
| **`identity.*`** | `goals.*`、`proposals.*`、`memories.*`、`schedules.*`、`audit.list` | 承载航海图目标、建议、长期记忆（后续演进为 Personal Taste / Domain Tags）、自动化计划与审计记录 |

### 5.2 胖运行时视图投影 & 单库 SQLite（WAL）

- **胖运行时视图投影**：会话阶段（`waiting` / `queued` / `working` / `awaiting_answer` / `awaiting_review` / `blocked` / `ended`）、`allowedActions` 白名单、人性化步骤卡片（[`runtime/src/humanizer.ts`](../../runtime/src/humanizer.ts)）与星舟聚合态统一在 `runtime/` 计算并推送，桌面与移动端均做瘦声明式渲染。
- **单库 SQLite（WAL）持久化**：在 `argo-host-node` 内使用 Node 24 内置 `node:sqlite` 落地统一事件溯源库（`sessions`、`tickets`、`runs`、`run_events`、`goals`、`proposals`、`memories`、`schedules`、`audit_logs`），支撑崩溃重启恢复与移动端长断线后的 `fromSeq` 补齐。

---

## 6. 多端 UI 一致性与分工机制

- **桌面基准（`desktop/` Electron + `web/` React）**：macOS 与 Windows 共用一套桌面宽屏 React 工作台（三栏布局 + 可全屏交付画布 + 顶栏星舟与航海图 + 节点切换与插件管理），与 `web/` 桌面布局共享核心组件。详见 [Electron 桌面架构决策](electron-desktop.md)。
- **移动基准（iOS SwiftUI 真源 → Android Compose 对齐）**：`ios/` 定义移动窄屏纯原生布局（对话首页 + 左侧对话/节点抽屉 + 顶部星舟航海图弹层 + 全屏画布阅读/签收 + 远程审批确认），`android/` 严格对齐。
- **核心组件语义映射**：保持统一的组件语义与命名（`WorkbenchView`/`WorkbenchScreen`、`StarboatStatusBar`/`StarboatCapsule`、`TurnCard`、`ApprovalRequestCard`、`ArtifactCanvasPane`/`ArtifactSheet`、`VoyageInspectorDrawer`/`VoyageSheet`），通过 `runtime/fixtures/*.jsonl` 与 [`acceptance/`](../../acceptance/README.md) 持续回归。

---

## 7. 仓库目录结构

```text
argo/
├── docs/                        # 统一文档中心（TOC、现状、架构、产品、多端对照与验收）
├── acceptance/                  # 多端 UI 自动化验收脚本、无密钥夹具网关与验收记录
├── runtime/                     # 唯一真内核 @futurefantasy/argo-runtime (argo-host-node)
│   ├── src/
│   │   ├── protocol.ts          # Argo Protocol (argo-rpc v1.0) 唯一可读真源
│   │   ├── launcher.ts          # DSH 持久化 Profile 启动器（集成 dsh-plugin-manager + HMR）
│   │   ├── kernel/              # 内核模块（config / llmClient / pool / router / nodeAdapters）
│   │   ├── plugin/              # DSH Cordis 插件（逐步收敛并桥接 plugin-manager / SQLite）
│   │   └── host-embedded/       # 【降级维护】无网关轻对话 / 离线演示模式 Bundle
│   └── fixtures/                # 黄金协议事件流样本（.jsonl）
├── desktop/                     # 【桌面默认发布】统一 Electron 桌面壳（macOS / Windows，内嵌 Node 24）
├── web/                         # React 19 + TS 前端工作台（与 Electron 共享核心 UI）
├── ios/                         # 【移动端基准真源】纯原生 SwiftUI（远程节点控制 + 审批 + 签收）
├── android/                     # 【对齐 ios/】纯原生 Kotlin + Compose（远程节点控制 + 审批 + 签收）
├── macos/                       # 【原生回退基线】原 macOS SwiftUI 桌面实现
└── windows/                     # 【原生回退基线】原 Windows WinUI 3 桌面实现
```

---

## 8. 分阶段落地路线（Phase 1 → Phase 4）

> 各模块精确的当前状态与追踪 Issue 详见 [当前项目现状](../STATUS.md)。

1. **Phase 1：唯一真内核巩固与远程/云端节点（[#56](https://github.com/future-fantasy-org/argo/issues/56)）**
   - `argo-host-node` 落地单库 SQLite（WAL）持久化、重启 `reconcile` 与跨网络 `fromSeq` 重放；
   - 补齐 `Local / Remote` 节点路由与自托管 Docker 安全接入（Token + TLS / Tailscale），打通云端 Worker 基础形态。
2. **Phase 2：DSH 插件生态接入（[#57](https://github.com/future-fantasy-org/argo/issues/57)）**
   - `launcher.ts` 演进为持久化应用级 Profile + 随包便携 `pnpm.cjs` + `@deepseek-ai/dsh-plugin-manager` + HMR；
   - 经 `argo-rpc` `plugin.*` 暴露安装、更新、启停、流式日志与 `pendingBuilds` 审批。
3. **Phase 3：Electron 桌面增强 & 移动端纯原生远控收敛（[#58](https://github.com/future-fantasy-org/argo/issues/58)、[#59](https://github.com/future-fantasy-org/argo/issues/59)）**
   - 在已发布的 Electron 桌面端上补齐本机/远程节点一键切换、插件管理与 DSH UI 插件槽位承载；
   - iOS / Android 纯原生聚焦云端/自托管节点远控、推送审批与画布签收，`host-embedded` 明确降级为无网关轻演示模式。
4. **Phase 4：个人认知工作流深化与外挂生态（远期预留，暂不实施）**
   - 在稳定控制面之上逐步落地 Session 版本化（Fork / Diff / Cherry-pick / Semantic Merge）、显式 Context 面板、Worker 转正/休眠与 Personal Taste / Domain Tags；
   - 在 `argo-host-node` 增加 ACP Client Adapter 外挂 Claude Code / Codex / Pi 等外部 Harness。

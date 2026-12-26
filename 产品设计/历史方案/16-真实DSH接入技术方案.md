# 16　真实 DSH（DeepSeek Harness）接入技术方案（原生 Cordis 插件 + 单机内置运行时）

> **历史方案**　这份文档保留原桌面协作方案及当时的优先级。当前范围见 [Argo Super Agent 产品文档](../README.md)。

关联文档：[10-DSH能力与产品边界](10-DSH能力与产品边界.md) · [04-会话与工作区](../双端详设/04-会话与工作区.md) · [03a-消息卡片与任务处理](../双端详设/03a-消息卡片与任务处理.md)

---

## 1. 核心架构选型（已确认）

1. **接入方式：DSH 原生 Cordis 插件（路线 A，不走 ACP stdio）**
   - DeepSeek Harness 本身是“一切皆插件”的 Cordis 容器。我们编写 Argo 专属插件 `@argo/dsh-bridge-plugin`，通过 `dsh --profile headless --patch argo-p0-patch.yml`（或独立 profile）在 **DSH 同一个 Node 进程内直接挂载运行**。
   - 相比 ACP stdio 方案的优势：
     - **单进程零 IPC 损耗**：直接注入 `ctx.agents`、`ctx.sessions`、`ctx.sessionPersistence`、`ctx.llm`。
     - **真逐字流式输出**：直接订阅 `agent/assistant-stream` 拿到实时 `text-delta`（同时过滤 `thinking`/推理片段，不向员工展示）。
     - **原生单调权限守卫**：直接注册 `ctx.tools.guard()` / `tools/pre-execute` 与 `approval/request`，在工具执行前进程内硬拦截，与 `--patch` 禁用插件构成双层防线。
     - **直接暴露 HTTP + SSE 接口**：插件内启动本地 `127.0.0.1` HTTP+SSE 服务（支持一次性本地认证 Token，防本机其他进程访问），供 macOS / Windows / Web 原生客户端消费。
2. **部署与分发形态：单机本地版（新机器免装 `dsh` CLI）**
   - 借鉴 DSH 官方 Desktop 的运行时打包方案：
     - **用户新电脑零前置依赖**：不需要安装 `dsh` CLI，也不需要安装 Node.js 或 npm。
     - **应用内嵌便携运行时**：macOS（`Argo.app/Contents/Resources/runtime/`）与 Windows（`<AppDir>/runtime/`）随安装包内置对应架构的便携版 `node`、`@deepseek-ai/dsh` 依赖与 `@argo/dsh-bridge-plugin`。
     - **生命周期由客户端托管**：打开 `Argo.app` / `Argo.exe` 时静默拉起本地 DSH 单进程（通过 stdout 握手一行 JSON 返回监听端口与临时 Bearer Token），退出应用时优雅关闭。
     - **凭据与数据目录**：默认支持读取本机已有 `~/.dsh` 凭据（如已登录的 `deepseek-account`），也支持通过环境变量或 Argo 设置页写入独立 `DEEPSEEK_API_KEY` 到 Argo 专属 `DSH_HOME`。

---

## 2. 总体架构图

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Argo 原生客户端（Phase 1: macOS SwiftUI+AppKit / Phase 2: WinUI3, Web） │
│  - RuntimeProcessSupervisor：启动/守护/关闭内嵌便携 Node + DSH 单进程     │
│  - DshRuntimeClient：HTTP REST + SSE 消费真逐字流、工具进展与会话状态     │
│  - 保留「离线演示模式（Mock）」切换，不破坏原有离线测试与预览              │
└────────────────────────────────────┬────────────────────────────────────┘
                                     │ http://127.0.0.1:<port>/v1/*
                                     │ Authorization: Bearer <ephemeral-token>
┌────────────────────────────────────▼────────────────────────────────────┐
│  单进程 DSH 运行时（内嵌便携 Node 24 + @deepseek-ai/dsh@0.3.0-rc.4）      │
│  启动命令：node <dsh-bin> --profile acp/base --patch argo-p0-patch.yml   │
│                                                                         │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │  @argo/dsh-bridge-plugin（Argo 原生 Cordis 插件）                  │  │
│  │  1. HTTP/SSE Server：/v1/health, /v1/sessions/ask, /v1/tasks/exec │  │
│  │  2. Stream & Event Router：                                       │  │
│  │     - 订阅 `agent/assistant-stream` → 真逐字 `text-delta` SSE      │  │
│  │     - 过滤 `thinking` / 内部推理块，不外发                          │  │
│  │     - 订阅 `session/event` / `agent/status` / `agent/error`       │  │
│  │  3. Session Coordinator：                                         │  │
│  │     - `ArgoSessionId ↔ DshSessionId` 持久化映射 + 规范路径校验     │  │
│  │     - 单飞锁（同一会话一次一个在途请求）                            │  │
│  │     - 取消 / 超时转 `uncertain`（结果待核对）+ 迟到交付隔离         │  │
│  │  4. Workspace Materializer（隔离只读资料沙箱）：                    │  │
│  │     - 仅物化经办人有权访问的文档快照到独立目录（chmod 0444）        │  │
│  │  5. Native Permission Guard（`ctx.tools.guard` / `approval`）：    │  │
│  │     - P0 仅放行隔离工作区内的只读工具，其余一律单调拒绝并记审计      │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 3. P0 双层只读沙箱设计

对齐 [10-DSH能力与产品边界.md](10-DSH能力与产品边界.md) 的「能动哪些东西」契约，不依赖提示词口头约束：

### 第一层：`argo-p0-patch.yml` 插件树物理裁剪
启动 DSH 时叠加 `--patch runtime/config/argo-p0-patch.yml`：
- **禁用原 UI / 外部入口**：禁用 `acp` / `acp-app-startup`（改由 `@argo/dsh-bridge-plugin` 接管），禁用 `hmr`、`session-telemetry-otel`。
- **物理禁用高危工具插件**（`disabled: true`）：
  - 命令执行：`tool-bash`、`tool-pwsh`、`tool-jobs`、`bash-sandbox`、`pwsh-sandbox`
  - 外网访问：`tool-web`、`web`、`web-search-deepseek`、`web-fetch-http`
  - 子代理与多智能体扩张：`tool-subagent`、`tool-subagent-fork`、`tool-subagent-control`、`tool-agent-team`、`tool-workflow`
- **沙箱策略**：`sandbox-policy.mode = read-only`，`approval.policy = ask`。
- **挂载 Argo 插件**：挂载本地构建产物 `@argo/dsh-bridge-plugin`（含监听地址、端口、Token 与数据目录配置）。

### 第二层：Cordis 原生守卫 + 隔离只读工作区
1. **资料快照物化（Workspace Materializer）**：
   - 每个 Argo 会话分配独立隔离目录：`<runtimeData>/workspaces/<spaceId>/<argoSessionId>/`（路径统一经 `fs.realpathSync` 规范化，规避 macOS `/var` → `/private/var` 软链差异）。
   - 仅将当前经办人有权阅读的 `LibraryDoc` 写入 `docs/<docId>-v<version>-<safeName>.md`（`0o444` 只读），并生成 `MANIFEST.md`。绝不暴露用户本机任意目录。
2. **原生工具门禁（`tools/pre-execute` & `approval/request`）**：
   - 在 Cordis 进程内直接拦截工具执行：任何越界路径读取、文件写入、或未列入只读白名单的工具调用，直接返回 `{ kind: 'deny', reason: 'Argo P0 read-only policy' }`，同时推送 `permission_denied` SSE 事件并写入审计日志。

---

## 4. 会话连续性与状态机（对齐 C09 / C10 / R09）

### 4.1 持久化绑定记录（`sessions.json`）
```ts
export interface DshSessionRecord {
  argoSessionId: string;        // 如 S-02 或个人会话 ID
  spaceId: string;
  ownerId: string;              // 原经办人 / 所有者，变更即禁止沿用
  workId?: string;
  taskId?: string;
  dshSessionId: string;         // DSH 持久化的真实 SessionId (UUID)
  dshFingerprint: string;       // 前 8 位短指纹，如 dsh:dab8e9f4
  workspacePath: string;        // realpathSync 规范化后的绝对路径
  authorizedDocIds: string[];   // 上次授权的资料集合（检测权限收缩）
  modelRoute: [string, string]; // 例如 ["deepseek-account", "deepseek-flash"]
  activeRunId?: string;         // 非空表示单飞锁占用中
  lastResumeState: 'new' | 'resumed' | 'unverified' | 'forked';
  lastContextUsed?: number;
  lastContextSize?: number;
  updatedAt: string;
}
```

### 4.2 会话沿用判定（有证才标「已沿用原会话」）
- `activeRunId` 非空 → 返回 `409 SESSION_BUSY`（前端保留草稿，引导「核对状态」）。
- `ownerId` 变化或 `authorizedDocIds` 出现权限收缩 → 返回 `409 CONTEXT_ISOLATION_REQUIRED`（必须建立干净新会话 `S-02 → S-03`）。
- `workspacePath` 缺失 → 返回 `409 WORKSPACE_MISSING`（引导新建会话继续）。
- 通过 `ctx.agents` 真实恢复（resume）同一 `dshSessionId` 且工作区匹配成功后，才标记 `resumeState = "resumed"`；恢复失败不静默新建替代。

### 4.3 运行态与超时/取消保护
- `submitted → running → completed | stopping → stopped | uncertain | failed`
- 取消：调用 `agent.cancel()` 停止当前轮次，等待 `agent/status` 回到 idle。
- 超时或异常：进入 `uncertain`（「结果待核对」），保存 `traceId`，后续迟到的文本只落盘日志，**不覆盖**当前交付版本。

---

## 5. 本地 HTTP + SSE 契约（`http://127.0.0.1:<port>/v1`）

客户端与内嵌 DSH 插件之间通过极简本地 HTTP + SSE 通信（握手时由插件向 stdout 输出一行 `{"type":"argo-runtime-ready","port":4310,"token":"..."}`）：

| 接口 | 用途 |
| --- | --- |
| `GET /v1/health` | 返回就绪状态、DSH 版本、当前模型路由、可用模型列表、只读沙箱状态 |
| `POST /v1/sessions/ask` | 个人会话提问（新建或续跑），返回 `{ runId, traceId, argoSessionId, dshSessionId, dshFingerprint, resumeState }` |
| `POST /v1/tasks/:workId/:taskId/execute` | 正式任务首稿或返工续跑（支持 `initial` / `revision` / `new_session`） |
| `GET /v1/runs/:runId/events` | SSE 事件流：`status`、`text_delta`（真逐字流）、`tool`、`usage`、`permission_denied`、`completed`、`stopped`、`uncertain`、`failed` |
| `POST /v1/runs/:runId/cancel` | 停止进行中的执行 |
| `POST /v1/sessions/:argoSessionId/reconcile` | R09 / C10 核对会话占用、工作区与持久化状态 |
| `GET /v1/sessions/:argoSessionId` | 查询 C09 所需的真实 `dshSessionId`、工作区与恢复结果 |

---

## 6. 单机本地版打包与分发方案（免装 `dsh` CLI）

```text
Argo.app/
└── Contents/
    ├── MacOS/ArgoMac
    └── Resources/
        └── runtime/
            ├── bin/node                 # 随包内置便携版 Node 24 (darwin-arm64)
            ├── config/argo-p0-patch.yml # Argo P0 只读加固 + 插件挂载配置
            ├── dist/                    # 编译后的 @argo/dsh-bridge-plugin
            └── node_modules/            # 预装 @deepseek-ai/dsh@0.3.0-rc.4 等生产依赖
```

- **开发期**：`runtime/` 作为普通 Node/TS 工程，使用本机 Node 24 直接 `npm start` 启动，macOS 端既可自动拉起 `runtime/`，也可直连已手动启动的 `127.0.0.1:4310` 方便调试。
- **发布打包期**：`macos/scripts/bundle-app.sh` 新增 `--with-runtime` 参数，自动拷贝便携版 `node`（或当前本机 Node 二进制）与 `runtime/` 生产依赖到 `Argo.app/Contents/Resources/runtime/`；Windows 端采用同构目录结构随安装包分发。
- **全新机器体验**：双击 `Argo.app` → 自动启动内嵌运行时 → 若尚未登录 DeepSeek，在 Argo 设置页填入 `DEEPSEEK_API_KEY`（或引导登录）即可直接使用，全程零命令行、零手动装 CLI。

---

## 7. 实施步骤（Phase 1 立即落地）

1. **搭建 `runtime/` 工程与原生 Cordis 插件**：
   - 安装 `@deepseek-ai/dsh@0.3.0-rc.4`、`@deepseek-ai/cordis` 等依赖。
   - 实现 `@argo/dsh-bridge-plugin`（HTTP+SSE 服务、`ctx.agents` 创建/恢复/取消、`agent/assistant-stream` 真逐字流 + 推理过滤、`tools/pre-execute` 只读守卫、隔离工作区物化）。
   - 编写 `argo-p0-patch.yml` 并实测验证真实插件加载、逐字流式回复、跨重启 `resume` 与只读拦截。
2. **改造 macOS 客户端（`ArgoCore` + `ArgoMac`）**：
   - 新增 `DshRuntimeClient.swift`（原生 `URLSession` HTTP+SSE）与 `RuntimeProcessSupervisor.swift`（自动探测/托管本地 runtime 进程）。
   - 在设置页与顶栏支持切换「真实 DSH 模式 / 离线演示模式」，显示真实连接状态、模型名与只读沙箱标识。
   - 打通个人问答（逐字流式 + 停止按钮 + 真实 `dsh:xxxx` 指纹）与 M-07 T-2 返工续跑（真实生成 v2 并展示可核实会话信息），保持原有 4 组不变量单元测试全部通过。
3. **补齐打包脚本与 Phase 2 同步**：
   - 在 `macos/scripts/bundle-app.sh` 支持打入便携 runtime，验证离线/全新环境免 CLI 启动。
   - 随后将同一 HTTP+SSE 客户端同步到 Windows（WinUI 3）与 Web 端。

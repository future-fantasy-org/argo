# 可升级运行时与插件扩展架构设计

[文档中心](../README.md) · [架构索引](README.md) · [五端统一架构](five-platform-architecture.md) · [DSH 运行机制与边界](dsh-runtime-and-boundaries.md)

**本文档定义 Argo 本地运行时的独立版本升级机制与跨端插件扩展架构**，使五端客户端在保持原生壳稳定的前提下，能够安全升级 DSH 内核并按能力边界动态扩展插件与远程 MCP 工具。

---

## 1. 设计目标与核心原则

1. **原生壳稳定，引擎可独立演进**：五端原生 UI 与宿主桥接层仅依赖稳定的 [`Argo Protocol`](../../runtime/src/protocol.ts)（`argo-rpc`）；DSH 内核升级、步骤翻译优化与模型适配调整无需频繁发版原生壳。
2. **默认安全与可回滚**：所有运行时更新包与插件必须经完整性校验与签名验证；任何新版本握手失败时，宿主必须在一次启动周期内无感回滚到上一个可用版本或内置兜底版本。
3. **能力分级与最小权限**：插件禁止直接访问裸 `HostAdapter` 或凭据库（`Keychain` / `Keystore`）；所有外部网络与敏感工具调用必须声明权限并受 Argo 审批守卫（`approval_request`）约束。
4. **合规边界清晰**：明确区分技术可行能力与 iOS App Store 等渠道的审核政策边界，避免上架风险。

---

## 2. 运行时版本升级机制（`argo-embedded.js` / `argo-host-node`）

### 2.1 两级加载与原子回滚（`RuntimeBundleResolver`）

面向嵌入式宿主（iOS `Headless WKWebView`、Android `Headless WebView`、纯静态 Web Worker），原生宿主不写死从静态安装包读取 `argo-embedded.js`，而是通过统一的两级解析器加载：

```text
启动加载顺序：
1. 可写活跃层：<AppSupport>/argo/runtime/active/argo-embedded.js
   └── 读取 manifest.json（version, protocolVersion, sha256, signature）
   └── 校验 SHA-256 与发布公钥签名（Ed25519）
   └── 加载并等待 runtime.handshake（超时或 protocolVersion 不兼容即判定失败）
2. 自动回滚：
   └── 若 active 启动失败，回退至 previous/；仍失败则回退至安装包内置兜底版
       （iOS: Bundle.main / Android: assets/argo-embedded.js）
```

桌面端（`argo-host-node`）采用相同的版本目录结构（`<AppData>/argo/runtime/<version>/`）与 `active` / `previous` 原子切换，仅运行载体为随包或托管的 Node 24 依赖目录。

### 2.2 版本清单（`runtime-manifest.json`）

```json
{
  "runtimeVersion": "0.3.0",
  "dshVersion": "0.3.0-rc.4",
  "minProtocolVersion": "1.0",
  "maxProtocolVersion": "1.x",
  "hostProfile": "embedded",
  "entry": "argo-embedded.js",
  "sha256": "<hex>",
  "signature": "<ed25519-base64>",
  "publishedAt": "2026-12-26T00:00:00Z"
}
```

### 2.3 分发渠道与合规边界

| 分发渠道 | 运行时升级策略 |
| --- | --- |
| **macOS / Windows / Web / Android / iOS 企业分发与 TestFlight** | 支持在线下载签名校验后的运行时更新包并原子切换 |
| **iOS App Store 公开发布** | 遵循 Apple Guideline 2.5.2 与 WebKit/JS 规则：DSH 主版本大升级仍随 App 发版，在线更新聚焦于签名校验的引擎补丁、声明式 Skill 与配置层，绝不改变 App 主要用途 |

---

## 3. 插件扩展体系：分层支持矩阵

Argo 将扩展能力按运行形态分为四层，由 `runtime.handshake` 返回的 `capabilities` 决定各端可安装的插件类型：

| 插件形态 | 桌面端（`host-node`） | 移动端（`host-embedded`） | 纯静态 Web（Worker） | 载体与安全边界 |
| --- | --- | --- | --- | --- |
| **L1：声明式 Skill / Workflow**（Markdown + YAML + 编排规则） | ✅ 支持 | ✅ 支持 | ✅ 支持 | 纯文本/JSON，安装到 `skills/` 目录即刻生效，零执行风险、100% 符合全平台审核 |
| **L2：远程 MCP Server**（Streamable HTTP / SSE） | ✅ 支持 | ✅ 支持 | ✅ 支持（需 CORS 或代理） | 移动端经 Swift `URLSession` / Kotlin `OkHttp` 原生流式代理直连外部或企业 MCP 服务，无需本地二进制即可扩展海量工具 |
| **L3：纯 JS / WASM 工具插件**（Cordis 纯 JS 插件或工具包） | ✅ 支持 | ✅ 支持 | ✅ 支持 | 打包为单文件 ESM/IIFE 或 `.wasm`，安装到 `plugins/<id>/`，通过受控 `PluginContext` 注册工具与指令，受域名白名单和 `approval_request` 管控 |
| **L4：本地 `stdio` CLI / 原生二进制插件**（`npx`、`uvx`、Python、`.node`/`.so`） | ✅ 支持 | ❌ 不支持 | ❌ 不支持 | iOS 禁止 `fork/exec` 与未签名动态库；此类能力在移动端通过 L2 远程 MCP 替代，或将核心逻辑编译为 L3 WASM 模块 |

---

## 4. 插件安全沙箱与权限模型

### 4.1 宿主隔离（绝不暴露裸 `HostAdapter`）

嵌入式与桌面宿主在装载第三方插件时，通过内核向插件注入受限的 `PluginContext`：

- **文件系统隔离**：插件只能读写自身数据目录（`plugins/<plugin-id>/data/`）及当前任务显式授权的工作区路径（沿用 `realpath` 校验与 `etag` 防截断写保护）。
- **凭据完全隔离**：`HostSecretAdapter`（存放大模型 `API Key`）仅对内核 LLM 客户端可见，**绝不对任何插件暴露**；插件自有凭据按 `plugin.<id>.<key>` 命名空间隔离存储，且仅在用户显式配置后对该插件可读。
- **网络与工具审批**：插件必须在 `plugin.json` 中声明 `permissions.networkDomains`（域名白名单）与 `permissions.tools`；任何越界请求或高风险写操作均挂起并推送 `approval_request` 事件，由用户确认后放行并记入审计日志。

### 4.2 插件清单示例（`plugin.json`）

```json
{
  "id": "com.example.issue-triage",
  "version": "1.0.0",
  "kind": "js-tool",
  "runtimeCompatibility": ">=1.0 <2.0",
  "entry": "index.mjs",
  "sha256": "<hex>",
  "permissions": {
    "workspace": "read",
    "networkDomains": ["api.github.com"],
    "requiresApprovalFor": ["write_issue_comment"]
  }
}
```

---

## 5. 预留的 `Argo Protocol`（`argo-rpc`）扩展域

为避免五端后续重构通信层，在 [`runtime/src/protocol.ts`](../../runtime/src/protocol.ts) 中规划以下标准扩展协议域：

| 协议域 | 方法 | 用途 |
| --- | --- | --- |
| **`runtime.*`** | `runtime.version`、`runtime.upgrade.check`、`runtime.upgrade.apply`、`runtime.upgrade.rollback` | 查询当前运行时/DSH 版本、校验签名包、应用升级与触发回滚 |
| **`plugin.*`** | `plugin.list`、`plugin.install`、`plugin.enable`、`plugin.disable`、`plugin.remove` | 统一管理 L1 Skill、L3 JS/WASM 插件的生命周期与权限声明 |
| **`mcp.*`** | `mcp.list`、`mcp.connect`、`mcp.disconnect`、`mcp.tools` | 管理 L2 远程 MCP（HTTP/SSE）与桌面端 L4 本地 `stdio` MCP 连接及工具发现 |

---

## 6. 近期落地预留清单（面向首版嵌入式宿主）

在实现 iOS / Android 首批 `argo-host-embedded` MVP 时，只需顺手落实以下 3 个设计约束，即可无缝支持后续升级与插件化：

1. **Bundle 解析器解耦**：宿主启动时通过 `RuntimeBundleResolver` 查找 `active` 目录并兜底回退到内置资源，不直接硬编码静态文件路径。
2. **`HostAdapter` 预留 `plugins/` 根目录与来源标识**：`HostFetch` 请求携带 `caller: "kernel" | "plugin:<id>"`，便于后续统一施加域名白名单与审批拦截。
3. **协议能力协商驱动 UI**：客户端设置页根据 `runtime.handshake` 返回的 `capabilities`（如 `plugin.skill`、`plugin.js`、`mcp.http`、`mcp.stdio`）动态展示可安装扩展类型，禁止硬编码平台判断。

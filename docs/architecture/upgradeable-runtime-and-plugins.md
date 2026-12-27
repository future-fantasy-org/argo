# 可升级运行时与插件扩展架构设计

[文档中心](../README.md) · [架构索引](README.md) · [五端统一架构](five-platform-architecture.md) · [DSH 运行机制与边界](dsh-runtime-and-boundaries.md)

**本文档定义 Argo 基于唯一真内核 `argo-host-node`（真实 `@deepseek-ai/dsh`）的运行时升级机制、DSH 插件安装体系与多端 UI 扩展边界。**

---

## 1. 设计目标与核心原则

1. **全平台插件能力收敛到 `argo-host-node`**：真实 DSH 插件（Cordis 模块、MCP Server、Skills、带 React 视图的 UI 插件）统一安装并运行在桌面本机或云端/自托管的 `argo-host-node` 上，不再尝试在移动端 WebView 内模拟 Node/WASM 插件生态。
2. **直接复用 DSH 官方插件引擎**：通过 `@deepseek-ai/dsh-plugin-manager` + `@deepseek-ai/dsh-hmr` 实现插件检索、安装、升级、启停、热重载与失败自动回滚，不重复造轮子。
3. **安全透明与人工审批**：DSH Host 插件运行在宿主进程内，不受工作区沙箱限制；所有第三方安装必须经过装前 `inspect`、`engines.dsh` 兼容性校验与依赖构建脚本（`pendingBuilds`）人工审批。
4. **客户端零外部环境依赖**：桌面安装包与自托管容器除内嵌便携 Node 24 外，随包内置便携 `pnpm.cjs`，由启动器注入给 `dsh-plugin-manager`，不要求用户本机预先安装 `pnpm`。

---

## 2. 通过 Argo 安装与管理 DSH 插件

### 2.1 应用级持久化 Profile（`launcher.ts` 演进）

为支持运行时持久化安装与管理插件，`argo-host-node` 不再仅使用临时的 `--profile acp --patch` 启动，而是维护一个应用拥有的持久化可写 Profile 目录：

```text
<dataDir>/profile/
├── package.json            # 记录已安装 DSH 插件依赖与 dsh.profile.bundles 启用顺序
├── pnpm-lock.yaml          # 锁文件（安装失败/不兼容时由 plugin-manager 自动回滚）
├── cordis.patch.yml        # 单条插件启停覆盖与 Argo 桥接配置
├── compatibility.json      # 经用户显式 acceptRisk 确认的版本豁免记录
└── node_modules/           # 已安装插件包
```

启动器在拉起 DSH 时：
- 注入随包内置的便携包管理器调用参数（`[portableNode, bundledPnpmCjs]`），优先于系统 `PATH` 中的 `pnpm`；
- 启用 `@deepseek-ai/dsh-plugin-manager` 与 `@deepseek-ai/dsh-hmr`（开启 HMR 后插件安装与启停无需重启即可生效；未开 HMR 时协议返回 `restart-required` 提示重启）。

### 2.2 协议桥接（`argo-rpc` `plugin.*` 与 `mcp.*`）

Argo 的 DSH Cordis 插件直接调用进程内的 `dsh-plugin-manager` 服务，将其能力映射为跨端统一的 `Argo Protocol`（`argo-rpc`）方法，桌面端与移动端（远程控云端/自托管节点）均可使用同一套接口：

| 协议方法 / 事件 | 对应 DSH 能力 | 说明 |
| --- | --- | --- |
| `plugin.list` | `listBundles` / `listPlugins` | 列出官方按需组合包、已安装第三方包、单条插件状态、平台兼容性与错误诊断 |
| `plugin.inspect` | `inspect(spec)` | 安装前检查 npm 包名、Git URL 或本地路径的版本、描述、组合包声明与兼容性 |
| `plugin.install` | `installBundle(spec, opts)` | 触发安装，通过 `argo.event` 流式推送 `pnpm` 日志与阶段状态；支持 `cancelInstall` 中途取消 |
| `plugin.update` | `listVersions` / `updateBundle` | 查询较新版本并安全替换，失败自动恢复旧版本 |
| `plugin.enable` / `plugin.disable` | 插件/组合包启停 | 更新 `dsh.profile.bundles` 或 `cordis.patch.yml`，HMR 模式下即时生效 |
| `plugin.remove` | 移除组合包 | 先停用并卸载模块，再执行 `pnpm remove` |
| `approval.resolve`（构建脚本） | `pendingBuilds` / `approvedBuilds` | 当依赖包含构建脚本被 `pnpm` 拦截时，推送审批事件，用户明确批准后再重试安装 |
| `mcp.list` / `mcp.connect` / `mcp.disconnect` | MCP Client 管理 | 统一管理本地 `stdio` MCP 与远程 Streamable HTTP / SSE MCP |

---

## 3. DSH 插件定制 UI 的多端承载策略

DSH 的 UI 插件（`@deepseek-ai/dsh-client-modules` + `@deepseek-ai/dsh-client-ui-slots`）通过 `package.json` 中的 `dsh.client` 声明输出 React 19 浏览器端 `lib/client.js`，并按槽位（Slot）挂载。Argo 按端形态采用清晰的分层承载策略：

| 扩展类型 | 桌面端（Electron + React） & Web | 移动端（iOS SwiftUI / Android Compose） | 说明 |
| --- | --- | --- | --- |
| **DSH 后端插件**（新工具、钩子、数据源、Skill） | ✅ 全量支持（本机或远程节点） | ✅ 全量支持（经由远程 `argo-host-node`） | 工具执行与结果通过 `argo.event` 统一投影到所有端 |
| **DSH React UI 插件**（侧栏槽位、自定义面板、工具视图） | ✅ **原生支持**（可接入 `dsh-client-modules` / `ui-slots` + HMR） | ⚠️ **面板/画布级按需预览**（经内嵌 `WKWebView` / `WebView` 承载） | 纯原生 SwiftUI / Compose 视图树不直接挂载 React DOM，避免跨渲染树强行桥接 |
| **MCP 工具与沙箱卡片** | ✅ 支持（本地 `stdio` + 远程 HTTP/SSE） | ✅ 支持（在远程 `argo-host-node` 上执行） | 复杂交互卡片在桌面/移动端统一由受控 WebView 沙箱呈现 |

---

## 4. 安全边界与运行时升级

### 4.1 插件安全红线

1. **明文凭据隔离**：大模型 `API Key` 存储在宿主安全凭据库中，仅对内核 LLM 路由可见；第三方插件无法读取核心凭据，自有配置按命名空间隔离。
2. **明确风险提示**：由于 DSH Host 插件在宿主进程内运行（无工作区沙箱），Argo UI 在执行 `plugin.install`、允许 `pendingBuilds` 构建脚本或添加 `compatibility.json` 版本豁免（`acceptRisk: true`）前，必须向用户清晰展示来源、版本与风险并要求显式确认。
3. **失败自动回滚**：遵循 `dsh-plugin-manager` 原子性约束，安装失败、取消或校验不通过时自动还原 `package.json` 与 `pnpm-lock.yaml`。

### 4.2 运行时升级策略

- **`argo-host-node`（桌面端 & 自托管节点）**：随桌面端安装包版本原子更新（`<AppData>/argo/runtime/<version>/`，支持 `active` / `previous` 回滚），或通过自托管 Docker 镜像滚动升级。
- **`argo-host-embedded`（降级维护）**：仅保留为无网关时的轻对话/离线演示 Bundle，维持现有 `RuntimeBundleResolver` 内置兜底读取即可，不再扩展远程热更与 WASM 插件加载链。

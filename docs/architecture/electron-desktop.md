# 桌面架构决策 · macOS 和 Windows 统一使用 Electron

**决策已采纳，代码迁移待交付。** [决策记录 #35](https://github.com/future-fantasy-org/argo/issues/35) 确定五个独立部署目标、三套 UI 实现。现有 [macOS](../../macos/README.md) 和 [Windows](../../windows/README.md) 仍是当前发布与回退路径。各端已验证的能力见[支持矩阵](../verification/platform-matrix.md)。

## 为什么共享工作台

主副对话、流式步骤、航海图和交付画布目前需要在 SwiftUI、WinUI 和 React 分别实现和回归。只迁移 Windows 仍会保留两套桌面工作台。统一 Electron 后，桌面和浏览器共用 React 组件与交互测试。代价是桌面包随附 Chromium，团队还要维护 Electron 升级、系统集成和进程隔离。用候选包实测包体、冷启动和内存，分别记录 CI 排队与执行时间。

| 部署目标 | UI 归属 | 宿主 |
| --- | --- | --- |
| macOS arm64 DMG、Windows x64 ZIP | 规划中的 `desktop/` 加载随包的 `web/` React 资源 | Electron 主进程管理一个本地 Node 24 + DSH 子进程 |
| 独立 Web | 同一 `web/`，保留宽屏与窄屏 | 现有 HTTP 网关，静态 Worker 路线独立推进 |
| iOS | `ios/` SwiftUI | 无界面 WKWebView 运行嵌入式内核 |
| Android | `android/` Jetpack Compose | 无界面 WebView 运行嵌入式内核 |

移动端保留可选网关。移动端的 WebView 只承担运行时职责。浏览器构建不依赖 Electron 包或桌面全局对象。此决策不增加 Linux 发布目标。

## 一次请求如何走到 DSH

1. **渲染进程**由 `web/` 提供工作台。组件依赖注入的传输接口。浏览器走 Web 适配器，桌面走 preload 适配器。平台差异以能力声明呈现，避免复制页面。
2. **preload** 通过 `contextBridge` 暴露按用途划分的请求和可取消订阅。主进程校验调用窗口、来源 frame、方法与参数。禁止透传任意 IPC、URL、命令、文件路径或原始 Electron 对象。
3. **主进程**管理窗口、菜单栏或托盘、全局快捷键、QuickPanel、文件对话框及运行时生命周期。首版随包保留便携 Node 24 和生产依赖，沿用 [launcher](../../runtime/src/launcher.ts) 的握手。只连接本次启动的回环地址与动态端口，主进程持有会话令牌。主窗口与面板共用宿主，退出时回收进程树。崩溃后先确认旧进程退出，再恢复连接，禁止自动重发有副作用的操作。
4. **运行时**通过 [Argo Protocol](../../runtime/src/protocol.ts) 提供业务状态和操作。主进程连接 `POST /v1/rpc` 和 `GET /v1/rpc/events?fromSeq=…`。按 `seq` 去重，缺失历史时重新获取快照。一个 Supervisor 管理有界 Worker 池。会话隔离、工具授权、步骤文案和 `allowedActions` 继续由 `runtime/` 负责。

[现有 Web 客户端](../../web/src/dshRuntime.ts) 仍直接访问多条 HTTP 路由。迁移时逐项对照协议，缺少的方法在运行时补齐，过渡期兼容调用限定在适配器内。切换 Electron 内置 Node 或 Utility Process 前，另行验证 DSH、原生依赖、工具子进程及打包兼容性。

### 安全边界

- 生产环境只从受控本地来源加载工作台。设置 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false` 和明确的 CSP。默认阻止未知导航、新窗口和权限请求。产物 HTML 在无桌面桥的隔离环境中预览。参照 [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security)。
- BYOK 使用专用写入接口，保存后清空输入。宿主使用系统凭据存储，仅返回脱敏状态。禁止将明文密钥或本地运行时令牌写入 URL、持久化前端状态、日志、截图或测试产物。
- 打开授权文件与写入任务工作区分开处理。运行时继续检查工作区边界、文件版本及截断保护。用拒绝用例验证未授权窗口和产物无法调用桌面能力。

## 实施顺序与验收

| GitHub 任务 | 前置任务 | 完成证据 | 状态 |
| --- | --- | --- | --- |
| [#36 桌面宿主](https://github.com/future-fantasy-org/argo/issues/36) | 无 | 加载本地资源，握手、断开、重启、退出及多窗口单宿主测试通过 | 已合入 [#42](https://github.com/future-fantasy-org/argo/pull/42)；钥匙串桥接与退出加固见 [#49](https://github.com/future-fantasy-org/argo/pull/49) |
| [#37 共享工作台](https://github.com/future-fantasy-org/argo/issues/37) | #36 | 浏览器双视口与 Electron 交付闭环通过，覆盖重连、密钥恢复和预览隔离 | 已合入 [#45](https://github.com/future-fantasy-org/argo/pull/45)；Linux CI 校验见 [#43](https://github.com/future-fantasy-org/argo/pull/43) |
| [#38 Windows 候选包](https://github.com/future-fantasy-org/argo/issues/38) | #37 | x64 ZIP 验证托盘、快捷键、输入法、DPI、凭据与迁移回退 | 系统集成与打包脚本已合入 [#44](https://github.com/future-fantasy-org/argo/pull/44)、[#46](https://github.com/future-fantasy-org/argo/pull/46)；安装包验收进行中 [#48](https://github.com/future-fantasy-org/argo/issues/48) |
| [#39 macOS 候选包](https://github.com/future-fantasy-org/argo/issues/39) | #37 | arm64 DMG 验证签名、菜单栏、快捷键、Retina、Keychain 与迁移回退 | 系统集成、打包脚本与 Keychain 桥接已合入 [#44](https://github.com/future-fantasy-org/argo/pull/44)、[#46](https://github.com/future-fantasy-org/argo/pull/46)、[#49](https://github.com/future-fantasy-org/argo/pull/49)；安装包验收进行中 [#48](https://github.com/future-fantasy-org/argo/issues/48) |
| [#40 发布切换](https://github.com/future-fantasy-org/argo/issues/40) | #38 和 #39 | 四端产物及校验和演练通过，保留上一版原生包与构建入口 | CI 校验已合入 [#43](https://github.com/future-fantasy-org/argo/pull/43)；发布流程仍只构建原生包，切换待双端证据评审 |

共享交互优先在 Linux 跑：CI 的 `desktop.yml` 运行共享工作台双视口验收与 Electron 全量测试，[`acceptance/electron.playwright.mjs`](../../acceptance/electron.playwright.mjs) 是使用真实 DSH 和回环模型替身的本地入口，尚未接入 CI。每个桌面候选包都要在对应系统上、未安装 Node 且没有开发网关的环境中启动：使用随包 DSH 和可控模型完成生成、编辑、保存、签收与重新打开，确认 Keychain / DPAPI 可用、没有明文密钥文件、退出后不遗留宿主进程。这项安装包验收及其 macOS / Windows 执行机入口由 [#48](https://github.com/future-fantasy-org/argo/issues/48) 补充，目前尚未合入。对照当前 macOS 工作台，提交[适用 UI01–UI10](../verification/ui-parity.md) 的截图和差异说明，检查窄窗口抽屉、中文输入和键盘焦点。浏览器测试不能代替安装包验收。iOS、Android 继续独立回归与发布。

## 升级与回退

先用测试副本列出旧版应用标识、数据目录、工作区、历史会话、配置与凭据引用。候选包使用隔离目录，验证首次导入、重复启动不重复导入、中断可恢复。保留原数据与版本标记，禁止两版同时写同一份数据。系统凭据不可访问时提示重新授权，禁止导出明文。

双端证据齐全后单独评审发布切换。在干净环境及升级环境各演练一次。若出现数据丢失、凭据泄露、核心交付失败或遗留运行时进程，停止切换，保留新增数据副本，恢复上一版原生包和对应数据快照，复验会话与文件可读。另行评审旧客户端退役。

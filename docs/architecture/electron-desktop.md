# 桌面架构决策 · macOS 和 Windows 统一使用 Electron

**决策已采纳并完成默认发布切换（v0.3.0，#53）。** [决策记录 #35](https://github.com/future-fantasy-org/argo/issues/35) 确定五个独立部署目标、三套 UI 实现。Electron 宿主、`web/` 共享工作台、系统集成和双端打包脚本见 #42–#46、#49；[#51](https://github.com/future-fantasy-org/argo/pull/51) 提供图标统一、安装包验收脚本与演练入口；[#53](https://github.com/future-fantasy-org/argo/issues/53) 补齐首次启动密码框 API Key 配置与隔离升级回退验收，并将 macOS / Windows 默认发布切换为 Electron。现有 [macOS](../../macos/README.md) 和 [Windows](../../windows/README.md) 保留为 `desktop=native` 回退构建路径。各端已验证的能力见[支持矩阵](../verification/platform-matrix.md)。

## 为什么共享工作台

主副对话、流式步骤、航海图和交付画布此前需要在 SwiftUI、WinUI 和 React 分别实现和回归，当前发布的原生客户端仍是如此。只迁移 Windows 仍会保留两套桌面工作台。统一 Electron 后，桌面和浏览器共用 `web/` 的 React 组件与交互测试，这部分已合入。代价是桌面包随附 Chromium，团队还要维护 Electron 升级、系统集成和进程隔离。包体、冷启动、重启耗时和内存由安装包验收写入 `metrics.json`，读取方式见下文；CI 排队与执行时间另行记录。

| 部署目标 | UI 归属 | 宿主 |
| --- | --- | --- |
| macOS arm64 DMG、Windows x64 ZIP（默认发布，v0.3.0+） | `desktop/` 加载随包的 `web/` React 资源 | Electron 主进程管理一个本地 Node 24 + DSH 子进程 |
| 独立 Web | 同一 `web/`，保留宽屏与窄屏 | 现有 HTTP 网关，静态 Worker 路线独立推进 |
| iOS | `ios/` SwiftUI | 无界面 WKWebView 运行嵌入式内核 |
| Android | `android/` Jetpack Compose | 无界面 WebView 运行嵌入式内核 |

移动端保留可选网关。移动端的 WebView 只承担运行时职责。浏览器构建不依赖 Electron 包或桌面全局对象。此决策不增加 Linux 发布目标。

## 一次请求如何走到 DSH

1. **渲染进程**由 `web/` 提供工作台。组件依赖注入的传输接口。浏览器走 Web 适配器，桌面走 preload 适配器。平台差异以能力声明呈现，避免复制页面。
2. **preload** 通过 `contextBridge` 暴露按用途划分的请求和可取消订阅。主进程校验调用窗口、来源 frame、方法与参数。禁止透传任意 IPC、URL、命令、文件路径或原始 Electron 对象。
3. **主进程**管理窗口、菜单栏或托盘、全局快捷键、QuickPanel、文件对话框及运行时生命周期。首版随包保留便携 Node 24 和生产依赖，沿用 [launcher](../../runtime/src/launcher.ts) 的握手。只连接本次启动的回环地址与动态端口，主进程持有会话令牌。主窗口与面板共用宿主，退出时回收进程树。崩溃后先确认旧进程退出，再恢复连接，禁止自动重发有副作用的操作。
4. **运行时**通过 [Argo Protocol](../../runtime/src/protocol.ts) 提供业务状态和操作。主进程连接 `POST /v1/rpc` 和 `GET /v1/rpc/events?fromSeq=…`。按 `seq` 去重，缺失历史时重新获取快照。一个 Supervisor 管理有界 Worker 池。会话隔离、工具授权、步骤文案和 `allowedActions` 继续由 `runtime/` 负责。

工作台通过 [`web/src/runtimeTransport.ts`](../../web/src/runtimeTransport.ts) 的传输接口访问运行时：浏览器实现直接请求 HTTP 路由，桌面实现把同样的调用交给 preload 桥，再由主进程转发给回环运行时。带方法与路径的兼容调用限定在该适配层内，缺少的方法在运行时补齐。切换 Electron 内置 Node 或 Utility Process 前，另行验证 DSH、原生依赖、工具子进程及打包兼容性。

### 安全边界

- 生产环境只从受控本地来源加载工作台。设置 `contextIsolation: true`、`sandbox: true`、`nodeIntegration: false` 和明确的 CSP。默认阻止未知导航、新窗口和权限请求。产物 HTML 在无桌面桥的隔离环境中预览。参照 [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security)。
- BYOK 使用专用写入接口，保存后清空输入。宿主使用系统凭据存储，仅返回脱敏状态。禁止将明文密钥或本地运行时令牌写入 URL、持久化前端状态、日志、截图或测试产物。
- 打开授权文件与写入任务工作区分开处理。运行时继续检查工作区边界、文件版本及截断保护。用拒绝用例验证未授权窗口和产物无法调用桌面能力。

## 实施顺序与验收

| GitHub 任务 | 前置任务 | 完成证据 | 状态 |
| --- | --- | --- | --- |
| [#36 桌面宿主](https://github.com/future-fantasy-org/argo/issues/36) | 无 | 加载本地资源，握手、断开、重启、退出及多窗口单宿主测试通过 | [#42](https://github.com/future-fantasy-org/argo/pull/42) 已合入；[#49](https://github.com/future-fantasy-org/argo/pull/49) 补钥匙串桥接与退出加固 |
| [#37 共享工作台](https://github.com/future-fantasy-org/argo/issues/37) | #36 | 浏览器双视口与 Electron 交付闭环通过，覆盖重连、密钥恢复和预览隔离 | [#45](https://github.com/future-fantasy-org/argo/pull/45) 已合入；[#43](https://github.com/future-fantasy-org/argo/pull/43) 提供 Linux CI 校验；[#51](https://github.com/future-fantasy-org/argo/pull/51) 把真实 DSH 交付闭环接入 Linux CI |
| [#38 Windows 候选包](https://github.com/future-fantasy-org/argo/issues/38) | #37 | x64 ZIP 验证托盘、快捷键、输入法、DPI、凭据与迁移回退 | [#44](https://github.com/future-fantasy-org/argo/pull/44)、[#46](https://github.com/future-fantasy-org/argo/pull/46) 已合入系统集成与打包脚本；#51 提供可执行文件品牌信息、安装包验收脚本与执行机演练入口 |
| [#39 macOS 候选包](https://github.com/future-fantasy-org/argo/issues/39) | #37 | arm64 DMG 验证签名、菜单栏、快捷键、Retina、Keychain 与迁移回退 | #44、#46 与 #49 已合入系统集成、打包脚本与 Keychain 桥接；#51 提供图标统一、安装包验收脚本与执行机演练入口 |
| [#40 发布切换](https://github.com/future-fantasy-org/argo/issues/40) | #38 和 #39 | 四端产物及校验和演练通过，保留上一版原生包与构建入口 | #43 提供 Linux CI 校验；#51 提供演练入口；[#53](https://github.com/future-fantasy-org/argo/issues/53) 完成首次启动配置、隔离升级回退验收与 `v0.3.0` 默认 Electron 发布切换（保留 `desktop=native` 回退） |

共享交互优先在 Linux 跑。[`desktop.yml`](../../.github/workflows/desktop.yml) 运行共享工作台双视口验收、Electron 全量测试和真实 DSH 交付闭环，后者由 #51 接入 [`acceptance/electron.playwright.mjs`](../../acceptance/electron.playwright.mjs)。每个桌面候选包都要在对应系统的隔离目录中启动。验收脚本从应用的 PATH 排除开发机 Node，检查子进程使用包内的 Node 24，再用随包 DSH 与回环模型完成生成、编辑、保存、签收与重新打开，确认 Keychain / DPAPI 可用、没有明文密钥文件、退出后不遗留宿主进程。这项安装包验收由 #51 提供，在 macOS 与 Windows 执行机上运行；候选包的完成证据只认演练产物，本地跑通不作为发布依据。对照当前 macOS 工作台，提交[适用 UI01–UI10](../verification/ui-parity.md) 的截图和差异说明，检查窄窗口抽屉、中文输入和键盘焦点。浏览器测试不能代替安装包验收。iOS、Android 继续独立回归与发布。

### 候选包验收证据怎么读

#51 提供以下入口，本地运行方式见 [`acceptance/README.md`](../../acceptance/README.md#electron-候选包)。

- 安装包验收脚本 [`acceptance/desktop-package.mjs`](../../acceptance/desktop-package.mjs)：从 DMG 或 ZIP 安装后启动应用，本地与执行机运行同一份脚本。
- 发布与演练入口 [`release.yml`](../../.github/workflows/release.yml)：自动发布与默认手动触发使用 `desktop=electron`，在 macOS 与 Windows 执行机上构建并验收 Electron 安装包（覆盖首次密码框配置、已配置重启直达、以及隔离测试副本的升级迁移、重复启动与回退）。手动触发 `Release` 工作流并设置 `publish_release=false` 可进行四端不发布演练；选择 `desktop=native` 可构建原生回退包。
- Linux 检查 [`desktop.yml`](../../.github/workflows/desktop.yml)：Electron workbench 作业在真实 DSH 上执行交付闭环，产物名为 `desktop-linux-evidence`。

演练时 macOS 与 Windows 执行机各自运行验收脚本，分别归档产物 `desktop-evidence-macos` 与 `desktop-evidence-windows`。判断一次演练是否通过：

1. 两个作业的 `Package and test Electron from its distribution archive` 步骤都成功，且对应产物存在。
2. 下载产物后先看 `metrics.json`。`passed` 必须为 `true`；`keychain` 必须为 `system`，`mock` 只说明流程走通，不能作为 Keychain 或 DPAPI 的证据。`cleanMs` 与 `restartMs` 是冷启动和重启到可输入状态的耗时，`electronWorkingSetKiB` 是 Electron 各进程内存之和，`archiveBytes` 是安装包大小。`icon` 记录应用图标与仓库原图一致的校验结果，`system.backend` 与 `system.scale` 记录凭据后端与显示缩放。
3. 再逐张核对截图：`panel.png` 是快速面板，`narrow-chart.png` 是窄窗口下的航海图及关闭按钮，`preview.png` 是交付预览，`approved.png` 是签收后的状态，`reopened.png` 是重启后重新打开的交付物。
4. 失败时脚本会尝试写出 `clean-failure.png` 或 `restart-failure.png`，`metrics.json` 里没有 `passed`，作业日志附带过滤后的应用输出。

任何一项不满足都按未通过处理，不以作业结束或脚本退出代替结论。

### 双端干净安装记录

[候选包演练 52103952961](https://github.com/future-fantasy-org/argo/actions/runs/52103952961) 使用提交 `31150a1`，关闭发布。两个安装包的 `metrics.json` 均记录了 `passed=true` 和 `keychain=system`。下表是 GitHub 托管执行机各一次采样，启动时间从启动应用算到输入框可用，工作集只统计 Electron 进程。

| 安装包 | 系统凭据 | 大小 | 首次启动 | 重启 | 工作集 |
| --- | --- | ---: | ---: | ---: | ---: |
| macOS arm64 DMG | keychain | 656.5 MiB | 5823 ms | 4014 ms | 470.0 MiB |
| Windows x64 ZIP | dpapi | 403.6 MiB | 4615 ms | 2780 ms | 323.0 MiB |

两端均校验了小帆船图标、单个内置宿主及退出回收。两组截图中窄窗航海图的关闭按钮完整可见，重启后仍显示已签收和编辑后的 `1159 verified`。执行机缩放均为 1，中文检查采用文本插入。高分屏、真实输入法组合输入和旧版数据升级回退仍需单独验证。

[Linux 桌面检查](https://github.com/future-fantasy-org/argo/actions/runs/52104724488) 覆盖提交 `0ffccec`。提前签收用例在同一工作区暂停模型响应，核对拒绝前后的任务阶段与 `activeRunId`，再恢复执行。

## 升级与回退

先用测试副本列出旧版应用标识、数据目录、工作区、历史会话、配置与凭据引用。候选包使用隔离目录，验证首次导入、重复启动不重复导入、中断可恢复。保留原数据与版本标记，禁止两版同时写同一份数据。系统凭据不可访问时提示重新授权，禁止导出明文。

双端证据齐全后单独评审发布切换。在干净环境及升级环境各演练一次。若出现数据丢失、凭据泄露、核心交付失败或遗留运行时进程，停止切换，保留新增数据副本，恢复上一版原生包和对应数据快照，复验会话与文件可读。另行评审旧客户端退役。

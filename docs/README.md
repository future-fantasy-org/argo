# Argo 文档中心（TOC）

**Argo 是基于 DeepSeek Harness（DSH）的五端独立部署 Super Agent**，覆盖 **macOS、Windows、Web、iOS 和 Android**。本目录只保留当前 Argo 项目的架构、产品、多端对照与验收真源文档。

---

## 目录地图

```text
docs/
├── README.md                                  # 本文档：总目录地图（TOC）与阅读路径
├── STATUS.md                                  # 当前项目现状总览（五端进度、运行时能力、CI/发布与遗留项）
├── architecture/                              # 架构与运行机制
│   ├── README.md                              # 架构文档索引
│   ├── five-platform-architecture.md          # 五端统一运行时与三套 UI 架构设计
│   ├── electron-desktop.md                    # 桌面进程边界、任务依赖与发布切换
│   ├── dsh-runtime-and-boundaries.md          # DSH 运行机制、协议域、并发池与安全边界
│   └── upgradeable-runtime-and-plugins.md     # 可升级运行时与跨端插件扩展架构设计
├── product/                                   # 产品设计与交互规格
│   ├── README.md                              # 产品文档索引
│   ├── positioning-and-scope.md               # 产品定位、核心概念与桌面功能地图
│   ├── workbench-and-delivery.md              # 工作台、主/并行对话与交付闭环
│   └── voyage-and-context.md                  # 航海图（航程 / 船舱）与企业上下文
└── verification/                              # 多端对齐与验收
    ├── README.md                              # 验收文档索引
    ├── ui-parity.md                           # 桌面与移动端基准、字体、交互及 UI01–UI10 回归用例
    ├── platform-matrix.md                     # 五端能力对照矩阵与实现差距
    └── acceptance-scenarios.md                # Super Agent 核心场景与 16 条关键边界验收清单
```

> 自动化 UI 验收脚本、无密钥测试夹具与最新五端验收记录位于仓库根目录的 [`acceptance/`](../acceptance/README.md)。

---

## 按角色快速阅读

| 你的目标 | 推荐阅读顺序 |
| --- | --- |
| **快速了解项目现在做到哪一步** | [当前项目现状](STATUS.md) → [五端能力对照矩阵](verification/platform-matrix.md) |
| **理解产品定位与交互闭环** | [产品定位与范围](product/positioning-and-scope.md) → [工作台与交付](product/workbench-and-delivery.md) → [航海图与企业上下文](product/voyage-and-context.md) |
| **参与运行时 / 协议 / 架构开发** | [五端统一运行时架构](architecture/five-platform-architecture.md) → [DSH 运行机制与边界](architecture/dsh-runtime-and-boundaries.md) → [`runtime/README.md`](../runtime/README.md) |
| **参与工作台或移动 UI 开发** | [五端 UI 与交互一致性指南](verification/ui-parity.md) → [五端能力对照矩阵](verification/platform-matrix.md) → [五端统一运行时架构（组件映射）](architecture/five-platform-architecture.md#6-共享工作台与移动端一致性) → 各端 README |
| **执行功能与端到端验收** | [Super Agent 场景验收](verification/acceptance-scenarios.md) → [五端 UI 验收手册](../acceptance/README.md) → [五端实测记录](../acceptance/issue-9-results.md) |

---

## 完整文档索引

### 现状与总览

| 文档 | 说明 | 适用对象 |
| --- | --- | --- |
| [`STATUS.md`](STATUS.md) | 汇总当前版本、运行时模块完成度、五端真实实现与验收现状、CI/发布体系及近期里程碑 | 全员 / 贡献者 / AI Agent |

### 架构与运行机制（`docs/architecture/`）

| 文档 | 说明 | 适用对象 |
| --- | --- | --- |
| [Electron 桌面决策](architecture/electron-desktop.md) | macOS、Windows 与 Web 共享工作台，进程边界、验收及回退 | 桌面 / Web / CI |
| [`five-platform-architecture.md`](architecture/five-platform-architecture.md) | 五层全景架构、`futurefantasy` 命名规范、Node/Embedded 双宿主、Argo Protocol、运行时投影与共享工作台 | 架构 / 运行时 / 客户端 |
| [`dsh-runtime-and-boundaries.md`](architecture/dsh-runtime-and-boundaries.md) | 请求到文件的完整生命周期、单宿主多 Worker 池、会话恢复错误码、BYOK 配置与安全边界 | 运行时 / 客户端 / 验收 |
| [`upgradeable-runtime-and-plugins.md`](architecture/upgradeable-runtime-and-plugins.md) | `argo-embedded.js` 签名升级与自动回滚、L1–L4 插件扩展矩阵、沙箱权限与协议扩展域 | 架构 / 运行时 / 客户端 |

### 产品设计（`docs/product/`）

| 文档 | 说明 | 适用对象 |
| --- | --- | --- |
| [`positioning-and-scope.md`](product/positioning-and-scope.md) | 目标用户、最小可用闭环、核心交互原则、桌面功能地图与关键概念区分 | 产品 / 设计 / 研发 |
| [`workbench-and-delivery.md`](product/workbench-and-delivery.md) | 工作台三栏布局、Main chat 与 Side chats、发送→执行→画布预览/编辑→签收全流程 | 产品 / 桌面与移动 UI |
| [`voyage-and-context.md`](product/voyage-and-context.md) | 顶栏星舟与航海图「航程 / 船舱」两组五项（活动记录、企业建议、目标、审批、身份与记忆） | 产品 / 桌面与移动 UI |

### 多端对齐与验收（`docs/verification/`）

| 文档 | 说明 | 适用对象 |
| --- | --- | --- |
| [`platform-matrix.md`](verification/platform-matrix.md) | 五端跨端交互规则、当前代码真实落地状态、已知边界与各端源码核对入口 | 客户端研发 / QA |
| [`ui-parity.md`](verification/ui-parity.md) | 新增功能时按迁移期 macOS 与移动 iOS 基准核对布局、字体、交互与回归路径 | 设计 / 客户端研发 / QA |
| [`acceptance-scenarios.md`](verification/acceptance-scenarios.md) | 主交付冒烟流程 + `SA01`–`SA16` 关键边界验收清单与记录口径 | QA / 研发自测 |

---

## 各模块工程说明

| 模块 | 目录与说明 | 定位 |
| --- | --- | --- |
| 统一运行时 | [`runtime/README.md`](../runtime/README.md) | `@futurefantasy/argo-runtime`（DSH Cordis 内核、协议、Worker Pool、BYOK 与嵌入式宿主） |
| macOS 客户端 | [`macos/README.md`](../macos/README.md) | 桌面迁移参照（SwiftUI + AppKit + 内嵌 Node 24 Sidecar） |
| iOS 客户端 | [`ios/README.md`](../ios/README.md) | 移动端基准真源（SwiftUI，iOS 17+） |
| Android 客户端 | [`android/README.md`](../android/README.md) | Kotlin + Jetpack Compose（对齐 iOS） |
| Windows 客户端 | [`windows/README.md`](../windows/README.md) | C# + WinUI 3 + .NET 8（对齐 macOS，内嵌便携 Node 24） |
| Web 客户端 | [`web/README.md`](../web/README.md) | React 19 + TypeScript + Vite（浏览器宽窄屏及桌面共享工作台） |
| Electron 桌面宿主（候选） | [`desktop/README.md`](../desktop/README.md) | Electron 主进程、preload 桥、系统集成与候选包打包（尚未发布） |
| 五端 UI 验收 | [`acceptance/README.md`](../acceptance/README.md) | 无密钥夹具网关、Playwright / XCUITest / Compose / Windows UIA 验收脚本 |

---

## 文档维护约定

1. **单一真源**：`docs/` 仅维护当前 Argo Super Agent 项目的有效文档，不再保留外部竞品调研、竞品截图或已废弃的早期方案。
2. **代码优先**：任何架构或实现状态变更，应同步更新 [`STATUS.md`](STATUS.md) 与对应的 `architecture/` 或 `verification/` 文档，确保“目标设计”与“当前实现”清晰分离。
3. **相对路径链接**：文档间统一使用相对路径 Markdown 链接，目录变更需同步更新本 TOC、根 [`README.md`](../README.md) 与 [`AGENTS.md`](../AGENTS.md)。

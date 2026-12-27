# 架构与运行机制文档

[返回文档中心（TOC）](../README.md) · [当前项目现状](../STATUS.md)

本目录沉淀 Argo 五端统一本地运行时、协议契约与 DSH 执行边界的核心技术设计。

| 文档 | 核心内容 |
| --- | --- |
| [五端统一运行时与三套 UI 架构设计](five-platform-architecture.md) | 五层全景架构、`futurefantasy` 命名规范、Node/Embedded 双宿主方案、`Argo Protocol`（`argo-rpc`）、胖运行时投影、共享工作台与移动端一致性 |
| [Electron 桌面决策](electron-desktop.md) | 进程、凭据与运行时边界，迁移任务、验收、发布和回退 |
| [DSH 运行机制与边界](dsh-runtime-and-boundaries.md) | 任务到文件的完整执行链路、单宿主多 Worker 并发池、会话恢复错误码、BYOK 模型配置、文件截断保护与当前实现边界 |
| [可升级运行时与插件扩展架构设计](upgradeable-runtime-and-plugins.md) | `argo-embedded.js` 两级加载与签名回滚、L1–L4 插件分层支持矩阵、沙箱权限模型与 `runtime.*` / `plugin.*` / `mcp.*` 协议扩展 |

关联工程文档：[`runtime/README.md`](../../runtime/README.md)

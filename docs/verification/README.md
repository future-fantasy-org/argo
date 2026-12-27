# 多端对齐与验收文档

[返回文档中心（TOC）](../README.md) · [当前项目现状](../STATUS.md)

本目录维护五端客户端的能力对齐标准、实现差异跟踪与 Super Agent 场景验收清单。

| 文档 | 核心内容 |
| --- | --- |
| [五端 UI 与交互一致性指南](ui-parity.md) | 以现有 macOS 为桌面迁移参照，以 iOS 为触控基准，逐项检查布局、字体、交互和 UI01–UI10 回归用例 |
| [多平台支持矩阵](platform-matrix.md) | 桌面端（macOS / Windows / Web）与移动端（iOS / Android / 窄屏 Web）跨端设计规则、当前实现进度、实际边界与源码核对入口 |
| [Super Agent 场景验收](acceptance-scenarios.md) | 端到端主交付冒烟流程、`SA01`–`SA16` 关键边界验收表及各端验收记录口径 |

关联自动化验收目录：[`acceptance/README.md`](../../acceptance/README.md) · [`acceptance/issue-9-results.md`](../../acceptance/issue-9-results.md)

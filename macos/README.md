# Argo macOS

[文档中心](../docs/README.md) · [项目现状](../docs/STATUS.md) · [五端能力对照](../docs/verification/platform-matrix.md)

> [桌面统一 Electron 的迁移决策](../docs/architecture/electron-desktop.md)已采纳。本文记录当前 SwiftUI + AppKit 客户端的运行与验收。迁移期间保留此发布和回退路径。

## 使用 Super Agent

打开「工作台」，在「Main chat」输入目标并附上可读资料，或点「Side chats」旁的加号并行处理其他任务。可以在原会话追问、停止执行、预览和编辑产物，需要协作时再转为事项。

点顶部头像打开「航海图」，查看「活动记录」「企业建议」「目标」「审批」和「身份与记忆」。采纳建议会先打开草稿，确认后才开始执行。

客户端默认连接本机 DSH。运行时不可用时，新建任务可能回退到本地样例。平台连接使用本地只读快照，切换身份仅用于演示。

## 工程与快捷键

- `Sources/ArgoMac/` 包含 SwiftUI 工作台、菜单栏入口与 AppKit 快速面板。
- `Sources/ArgoCore/` 管理空间状态、资料与 DSH 连接，核心测试位于 `Tests/ArgoCoreTests/`。
- `⌥⇧A` 唤起快速面板，`⌘Return` 发送，`Esc` 关闭。按 `⌘K` 搜索空间，按 `⌘N` 新建事项草稿。

## 运行与打包

使用 macOS 14 及以上版本和 Swift 6。从项目根目录执行以下命令。

```bash
cd macos
swift run ArgoCoreTests
swift run ArgoMac
```

在 `macos/` 运行 `bash scripts/bundle-app.sh` 生成 `build/Argo.app`。如需内置 Node.js 和 DSH，先在 `runtime/` 运行 `npm ci` 和 `npm run build`，再回到 `macos/` 执行 `bash scripts/bundle-app.sh --with-runtime`。

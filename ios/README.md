# Argo iOS

[文档中心](../docs/README.md) · [项目现状](../docs/STATUS.md) · [五端能力对照](../docs/verification/platform-matrix.md)

## Super Agent 本地演示

在「工作台」直接输入目标即可模拟一次运行。点右上角「航海图」可管理目标与子目标、查看企业建议及其来源、查阅审批记录，并分别查看组织与空间规范、个人私有记忆。点「采纳为草稿」后可编辑或取消，确认后才生成演示运行记录。

底栏另有「资料库」「自动化」「平台连接」「设置」。自动化仅展示计划，平台连接仅展示本地只读快照。「设置」可切换演示身份、配置并检测 DSH 运行时连接。发送目标和生成建议仍由本地模拟，尚未接入服务端鉴权或跨端同步。

## 构建与测试

应用面向 iOS 17 及以上版本。`App/` 包含 SwiftUI 界面，`Sources/ArgoIOSCore/` 包含业务状态和运行时客户端。在 macOS 14 及以上版本安装 Swift 6，从项目根目录运行核心测试。

```bash
cd ios
swift run ArgoIOSCoreTests
```

安装 Xcode 和 XcodeGen 后，在 `ios/` 生成并打开工程，再选择模拟器或真机运行。

```bash
xcodegen generate
open ArgoIOS.xcodeproj
```

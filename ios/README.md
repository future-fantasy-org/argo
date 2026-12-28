# Argo iOS

[文档中心](../docs/README.md) · [项目现状](../docs/STATUS.md) · [五端能力对照](../docs/verification/platform-matrix.md)

## 连接远程节点

首次启动在设置中填写可信的 HTTPS 节点地址和 Bearer 令牌。通过握手后按节点地址存入钥匙串，应用只记住最后一次成功连接的地址。切换地址需要重新验证。可用「忘记节点」删除对应令牌。本机模拟器调试可使用回环地址。

远程工作台沿用原生的派活、星舟进度、画布阅读和签收。前台断线后从上次事件序号重连，并对活动会话请求恢复。需要用户确认的工具请求可允许一次或拒绝。节点提供插件管理时，可在设置中安装官方目录插件和卸载可移除包。没有网关时可手动选择离线轻演示。调用在线模型仍需网络。跨设备同步、系统推送及完整验收进度见 [#59](https://github.com/future-fantasy-org/argo/issues/59)。

设置中可选择「连接期间提醒我审批」。授权后，应用处于后台且节点事件流仍在运行时，会显示系统通知。通知只提示有待审批操作，具体内容和决定均在应用内完成。应用被挂起或终止时无法收到此类提醒，重新连接会同步待审批项。尚未接入 APNs 或 FCM。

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

# Argo Android

[文档中心](../docs/README.md) · [项目现状](../docs/STATUS.md) · [五端能力对照](../docs/verification/platform-matrix.md) · [五端统一架构](../docs/architecture/five-platform-architecture.md)

## 工作台

应用直接打开 Main chat。左上角打开对话列表，搜索 Side chats 或进入资料库、自动化、平台连接和设置。右上角新建 Side chat。在输入框左侧点「+」选择已授权资料。发送后可展开处理步骤、预览文稿、签收或关联目标。

点顶部星舟打开航海图。「航程」包含活动记录和企业建议，「船舱」包含目标、审批、身份与记忆。采纳建议只打开草稿，确认后才会生成一条本地演示记录。目标和子目标可独立管理。

「设置与空间切换」可切换组织、空间和演示身份。检测连接仅请求 `GET /v1/health`。模拟器默认通过 `http://10.0.2.2:4310` 探测宿主机，其他外部服务须使用 HTTPS。检测成功也不会向该地址发送对话、附件或记忆。会话和工作空间数据均为内存演示，未接入真实执行、服务端鉴权、持久化或跨端同步。

## 工程结构

- [MainScreen](app/src/main/kotlin/com/futurefantasy/argo/ui/main/MainScreen.kt) 组织原生 Compose 界面。布局和手势以 [iOS 移动界面](../ios/App/MobileViews.swift) 为准，采用对话首页、侧栏和弹层。
- [MainScreenViewModel](app/src/main/kotlin/com/futurefantasy/argo/ui/main/MainScreenViewModel.kt) 通过单一状态流提供界面数据，接收 `ArgoAction`。草稿输入、滚动位置和展开状态按对话保留，切换上下文时清除。[ArgoEnterpriseStore](app/src/main/kotlin/com/futurefantasy/argo/data/ArgoEnterpriseStore.kt) 提供本地演示数据和上下文隔离。
- [运行时投影](../runtime/src/mobileProjection.ts) 定义星舟状态与可用操作；[MobileDeliveryClient](app/src/main/kotlin/com/futurefantasy/argo/data/MobileDeliveryClient.kt) 负责连接运行时网关完成真实任务提交、轮询与签收。

## 构建与测试

工程使用 JDK 17、Android SDK 36、Kotlin 和 Jetpack Compose Material 3，最低支持 API 26。保留仓库中相邻的 `runtime/fixtures/mobile` 目录。构建 APK 无需 Node。

```bash
cd android
./gradlew testDebugUnitTest assembleDebug lintDebug
# 启动 Android 模拟器后
./gradlew connectedDebugAndroidTest
```

调试包位于 `app/build/outputs/apk/debug/app-debug.apk`。修改投影后，在 `runtime/` 目录执行以下命令更新并检查样例。

```bash
npm run build
node --input-type=module -e "import { mobileDemoJsonl } from './dist/mobileProjection.js'; process.stdout.write(mobileDemoJsonl())" > fixtures/mobile/argo-mobile-demo.jsonl
npm test
```

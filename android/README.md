# Argo Android

[文档中心](../docs/README.md) · [项目现状](../docs/STATUS.md) · [五端能力对照](../docs/verification/platform-matrix.md) · [五端统一架构](../docs/architecture/five-platform-architecture.md)

## 工作台

应用直接打开 Main chat。左上角打开对话列表，搜索 Side chats 或进入资料库、自动化、平台连接和设置。右上角新建 Side chat。在输入框左侧点「+」选择已授权资料。发送后可展开处理步骤、预览文稿、签收或关联目标。

点顶部星舟打开航海图。「航程」包含活动记录和企业建议，「船舱」包含目标、审批、身份与记忆。采纳建议只打开草稿，确认后才会生成一条本地演示记录。目标和子目标可独立管理。

「设置与空间切换」可切换组织、空间和演示身份，并选择执行位置。默认是**端内运行时**：任务由 APK 内置的 DSH 运行时在本机执行，不依赖任何网关，只需填写模型的 Base URL 与 API Key（密钥经系统 Keystore 加密保存，界面只显示掩码）。也可切换到「远程 DSH 网关」：检测连接仅请求 `GET /v1/health`，模拟器默认通过 `http://10.0.2.2:4310` 探测宿主机，其他外部服务须使用 HTTPS。会话和工作空间数据均为内存状态，尚未接入持久化或跨端同步。

## 工程结构

- [MainScreen](app/src/main/kotlin/com/futurefantasy/argo/ui/main/MainScreen.kt) 组织原生 Compose 界面。布局和手势以 [iOS 移动界面](../ios/App/MobileViews.swift) 为准，采用对话首页、侧栏和弹层。
- [MainScreenViewModel](app/src/main/kotlin/com/futurefantasy/argo/ui/main/MainScreenViewModel.kt) 通过单一状态流提供界面数据，接收 `ArgoAction`。草稿输入、滚动位置和展开状态按对话保留，切换上下文时清除。[ArgoEnterpriseStore](app/src/main/kotlin/com/futurefantasy/argo/data/ArgoEnterpriseStore.kt) 提供本地演示数据和上下文隔离。
- [EmbeddedRuntimeHost](app/src/main/kotlin/com/futurefantasy/argo/runtime/EmbeddedRuntimeHost.kt) 在隐藏的 Headless WebView 中启动内置内核 `assets/argo/argo-embedded.js`，经 `WebMessagePort` 收发 `Argo Protocol`；文件、Keystore 密钥与模型请求分别由 [AndroidHostBridge](app/src/main/kotlin/com/futurefantasy/argo/runtime/AndroidHostBridge.kt)、[KeystoreSecretStore](app/src/main/kotlin/com/futurefantasy/argo/runtime/KeystoreSecretStore.kt) 和 [NativeFetch](app/src/main/kotlin/com/futurefantasy/argo/runtime/NativeFetch.kt) 承接。
- [运行时投影](../runtime/src/mobileProjection.ts) 定义星舟状态与可用操作，端内与网关共用同一份；[MobileDeliveryClient](app/src/main/kotlin/com/futurefantasy/argo/data/MobileDeliveryClient.kt) 负责向网关或端内运行时提交任务、轮询与签收。

## 构建与测试

工程使用 JDK 17、Android SDK 36、Kotlin 和 Jetpack Compose Material 3，最低支持 API 26。保留仓库中相邻的 `runtime/` 与 `runtime/fixtures/mobile` 目录。**构建 APK 需要 Node 24**：Gradle 任务 `bundleEmbeddedRuntime` 会用 esbuild 把 `runtime/src/host-embedded` 打包成内核资产放进 APK，因此先在 `runtime/` 执行 `npm ci`。Android Studio 的图形化构建若找不到 `node`，可用 `-PargoNode=/path/to/node` 指定可执行文件。

```bash
(cd runtime && npm ci)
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

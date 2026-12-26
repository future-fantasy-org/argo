# Argo Android

[产品文档](../产品设计/README.md) · [五端能力对照](../产品设计/04-多平台支持矩阵.md)

## Super Agent 本地演示

在「工作台」直接输入目标即可模拟一次运行。点右上角「航海图」可创建目标、更新状态、查看企业建议及其来源、查阅审批记录，并分别查看组织与空间规范、个人私有记忆。点「采纳为草稿」后可编辑或取消，确认后才生成演示运行记录。

底栏另有「资料库」「自动化」「平台连接」「设置」。自动化仅展示计划，平台连接仅展示本地只读快照。「设置」可切换演示身份并填写 DSH 运行时地址。填写地址不会连接 DSH。运行和建议由本地模拟，尚未接入服务端鉴权或跨端同步。

## 构建与测试

工程使用 Kotlin 和 Jetpack Compose Material 3，最低支持 API 26，编译和目标 SDK 均为 36。`MainScreen.kt` 定义界面，`ArgoEnterpriseStore.kt` 管理本地状态。

配置 Java 17 工具链和 Android SDK 36 后，从项目根目录执行以下命令。

```bash
cd android
./gradlew testDebugUnitTest assembleDebug
```

调试包位于 `app/build/outputs/apk/debug/app-debug.apk`。

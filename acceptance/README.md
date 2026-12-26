# Argo 五端真实 UI 验收手册与 CI 说明

本目录包含五端（macOS、iOS、Android、Windows、Web 桌面 + 窄屏）真实启动应用并操作界面的 UI 验收测试、测试夹具与说明。

## 重要区分：CI 无密钥夹具 vs 真实 DSH 执行

| 维度 | GitHub CI 无密钥模式（`acceptance/fixture-gateway.mjs`） | 本机/独立包真实 DSH 验收 |
| --- | --- | --- |
| 运行时 | 仅测试用的确定性 HTTP 夹具（默认 `127.0.0.1:14310`） | 真实 DeepSeek Harness（DSH）与真实模型 API Key |
| 覆盖目标 | 验证五端真实启动、界面布局、无生产样例、发送/轮询/预览/签收协议闭环、同名不同会话防串线、截图与断言退出 | 除 UI 闭环外，额外验证真实模型推理、真实沙箱落盘与端内独立便携运行时 |
| 生产打包 | **严禁**打入任何生产安装包，仅限 CI / 测试启动 | macOS 与 Windows 已内嵌便携 Node 24 + `runtime/` |

---

## 各端独立 DSH 现状与明确遗留问题

- **macOS (`macos/`)**：已实现端内独立便携 Node 24 + DSH 运行时（`macos/scripts/bundle-app.sh --with-runtime`），验收用例 `acceptance/apple/DesktopUI.swift` 启动独立 `Argo.app` 并设置 `ARGO_SKIP_DEV_GATEWAY=1` 与隔离 `ARGO_RUNTIME_DATA_DIR`。
- **Windows (`windows/`)**：已实现端内独立便携 `node.exe` + DSH 运行时（`DshRuntimeSupervisor.Shared` 单例串行化防重复拉起，冷启动等待 95s），验收脚本 `acceptance/windows.ps1` 设置 `ARGO_SKIP_DEV_GATEWAY=1` 并验证独立包启动与 UIA 交互。
- **Web (`web/`)**：桌面宽屏（1366×840）对齐 macOS，窄屏（390×844）对齐 iOS；当前通过 HTTP 连接本机/自托管 DSH 网关（`argo-host-node`），零后端浏览器内嵌 `argo-host-embedded`（WASM/WebWorker 端内执行）为后续阶段遗留项，**绝不**用网关健康检查冒充端内执行。
- **iOS (`ios/`) & Android (`android/`)**：当前通过真实 HTTP 协议（`POST /v1/superagent/tickets` → `GET /:id?view=mobile` 轮询 → `POST /:id/approve` 后取回确认 `signedOff=true`）连接本机/企业 DSH 网关，连不上明确阻塞报错，绝不模拟成功。端内无头 WebView/QuickJS WASM 独立执行（`argo-host-embedded`）为后续阶段遗留项。

---

## 中文验收用例与步骤

### 1. Web 双尺寸（桌面 1366×840 + 窄屏 390×844）— `acceptance/web.playwright.mjs`

1. 启动测试夹具（或真实 DSH）与 Web 静态服务：
   ```bash
   node acceptance/fixture-gateway.mjs &
   (cd web && npm run build && npx vite preview --host 127.0.0.1 --port 4173) &
   ARGO_WEB_URL=http://127.0.0.1:4173 ARGO_RUNTIME_URL=http://127.0.0.1:14310 node acceptance/web.playwright.mjs
   ```
2. **桌面端断言**：首页无「远帆科技」「林澄」「切换演示身份」；空输入发送按钮禁用；新建会话 A 发送 `Compute 913+246 Save only the number to output/9same.md`，自动选中 `output/9same.md`（非 `MANIFEST.md`）并渲染 `1159`，点击签收后显示「已签收」；新建会话 B 发送 `Compute 400+223 Save only the number to output/9same.md`，验证正文为 `623` 且绝不串线显示 `1159`。
3. **窄屏端断言**：390×844 下首页仅展示目标（Goals）与建议（Ideas）两张入口；发送任务后点击交付卡片全屏预览 `1159`，点「完成」关闭弹窗并签收确认。
4. 截图输出：`output/web/*.png`。

### 2. Android（Compose 真机/模拟器）— `android/.../RuntimeUiTest.kt`

1. 构建并安装 Debug APK 与 AndroidTest APK，通过 `adb shell am instrument` 执行并拉取截图（避免 Gradle `connectedDebugAndroidTest` 卸载应用丢失外部目录截图）：
   ```bash
   cd android
   ./gradlew assembleDebug assembleDebugAndroidTest
   adb install -r app/build/outputs/apk/debug/app-debug.apk
   adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
   adb shell am instrument -w \
     -e class com.futurefantasy.argo.ui.main.RuntimeUiTest \
     -e runtimeEndpoint http://10.0.2.2:14310 \
     -e additionalTestOutputDir /sdcard/Android/data/com.futurefantasy.argo/files/acceptance \
     com.futurefantasy.argo.test/androidx.test.runner.AndroidJUnitRunner
   adb pull /sdcard/Android/data/com.futurefantasy.argo/files/acceptance output/android
   ```
2. **断言**：首页仅目标/想法两张入口、无「核对青屿合同与排期表差异」、无「工作台」；设置 `10.0.2.2:14310` 并检测健康成功；发送 `Compute 913+246 Save only the number to output/9a.md`；等待交付卡片出现，点击预览弹窗通过 `artifact.preview.body` 精确校验正文含 `1159` 且不含「本地演示」；点 `sheet.done` 关闭弹窗并签收，等待「已签收」。

### 3. iOS（SwiftUI 模拟器 XCUITest）— `acceptance/apple/MobileUI.swift`

1. 使用 XcodeGen 生成验收工程并运行 `MobileUI`：
   ```bash
   (cd acceptance/apple && xcodegen generate)
   xcodebuild test \
     -project acceptance/apple/ArgoAcceptance.xcodeproj \
     -scheme MobileUI \
     -destination 'platform=iOS Simulator,name=iPhone 16' \
     -resultBundlePath output/ios/MobileUI.xcresult
   ```
2. **断言**：首页仅目标/想法入口；设置端口 `14310` 检测健康；发送 `Compute 913+246. Save only the number to output/9i.md`；预览弹窗通过 `artifact.preview.body` 等待并验证 `1159`；通过精确 `sheet.done` 关闭弹窗；点击 `chat.signOff` 并等待「已签收」。

### 4. macOS（独立 `Argo.app` + 内嵌便携 DSH）— `acceptance/apple/DesktopUI.swift`

1. 构建带内嵌 Node 24/DSH 的 `macos/build/Argo.app` 并运行 `DesktopUI`：
   ```bash
   bash macos/scripts/bundle-app.sh --with-runtime
   codesign --force --deep --sign - macos/build/Argo.app
   (cd acceptance/apple && xcodegen generate)
   ARGO_APP_PATH="$PWD/macos/build/Argo.app" xcodebuild test \
     -project acceptance/apple/ArgoAcceptance.xcodeproj \
     -scheme DesktopUI \
     -destination 'platform=macOS' \
     -resultBundlePath output/macos/DesktopUI.xcresult
   ```
2. **断言**：在 `ARGO_SKIP_DEV_GATEWAY=1` 与隔离数据目录下启动独立包，等待「DSH 在线」，验证 `Main chat`、新建 Side chat、输入框粘贴与发送按钮状态，以及 `argo-plugin.patch.yml` 落盘；设置 `ARGO_LIVE_UI=1` 时进一步验证真实 DSH 落盘 `917` 与签收。

### 5. Windows（WinUI 3 独立包 + UIA）— `acceptance/windows.ps1`

1. 在 Windows 上执行（加 `-Live` 进行真实 DSH 落盘验收）：
   ```powershell
   pwsh -File acceptance/windows.ps1 -Exe dist/argo-windows-x64/Argo.Windows.exe -OutDir output/windows
   ```
2. **断言**：隔离 `ARGO_RUNTIME_DATA_DIR` 且 `ARGO_SKIP_DEV_GATEWAY=1`；通过 `MainWindowHandle` + `AutomationElement.FromHandle` 定位主窗（不扫描桌面全树、不强制 `SetFocus`）；等待内嵌便携运行时冷启动（最长 120s）直到 `chat.send` 就绪，验证空输入禁用、`chat.input` 写入后启用，以及 `argo-plugin.patch.yml` 落盘并保存截图。

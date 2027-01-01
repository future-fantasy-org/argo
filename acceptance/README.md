# Argo 五端 UI 验收

桌面以 macOS 为准，触控和窄屏以 iOS 为准。先看[一致性指南与 UI01–UI10](../docs/verification/ui-parity.md)，再按下表选择测试。每轮使用新的测试目录，保留版本、平台、屏幕尺寸、操作记录、截图与最终状态。不要在公开附件中放入配置文件、账号信息、运行时目录或未经检查的日志。

> 本手册记录现有工作流。按[桌面迁移验收要求](../docs/architecture/electron-desktop.md#实施顺序与验收)另附两端 Electron 候选包证据。现有原生测试继续覆盖当前发布路径。

## GitHub 工作流

- [CI](../.github/workflows/ci.yml) 在 PR 上执行仓库检查、图标校验、生产代码及 Web 构建产物的演示数据扫描、运行时测试、Web 检查与两端的核心测试。运行时测试包含[真实启动器与配置恢复](../runtime/test/byok-launcher.test.mjs)。
- [UI Acceptance](../.github/workflows/ui-acceptance.yml) 提供独立的界面验收。选择待审分支运行，核对执行的提交号和每个作业的结论。手动触发命令为 `gh workflow run ui-acceptance.yml --ref "$(git branch --show-current)"`。打开对应运行记录的 Artifacts 下载截图和 Apple 结果包。
- 新增界面用例要断言用户看得见的结果。涉及文件时，再从工作区校验正文与所属会话。失败后核对界面、请求次数与消息数，不以程序成功退出作为唯一依据。
- [Desktop checks](../.github/workflows/desktop.yml) 在 Linux 上运行共享 React 工作台的双视口验收、Electron 全量测试和[真实 DSH 交付闭环](electron.playwright.mjs)。[Release](../.github/workflows/release.yml) 以 `desktop=electron`、`publish_release=false` 手动触发时只在 macOS 与 Windows 执行机上构建候选包并运行[安装包验收](desktop-package.mjs)，不发布任何内容。

| 环境 | 验证了什么 | 另需验证 |
| --- | --- | --- |
| Web、iOS、Android 的 CI 网关 | [HTTP 夹具](fixture-gateway.mjs) 提供固定数据，客户端实际运行并点击、轮询、预览、签收 | 真实模型推理、工具执行、设备端离线能力 |
| Windows 的 `-TestModel` | 真实 WinUI、独立 Node 和 DSH，回环测试服务只扮演外部模型。DSH 工具写入工作区 | 外部提供商、真实用户配置、服务端限流及错误 |
| 原生 macOS（CI，回环模型替身） | 独立应用启动、DSH 在线、空态、导航、默认窗口与 1024×674 pt 窄窗下的航海图开关，以及随包 DSH 写文件、画布预览、签收与 `ended/completed` | 外部提供商、真实用户配置、不同物理显示器和缩放模式 |
| 本地真实网关 | 在完整 DSH 上执行工具并验证文件、预览与签收 | 网关运行在电脑时，移动端与浏览器仍依赖该电脑 |
| Electron 候选包（macOS、Windows 执行机，回环模型替身） | 从 DMG / ZIP 安装后启动：签名、应用图标、托盘与全局快捷键、快速面板、窄窗航海图、中文输入、Keychain / DPAPI 存取且无明文密钥文件、随包 DSH 交付、编辑保存、签收、重启恢复与宿主退出 | 外部提供商、真实用户数据迁移、覆盖安装升级 |
| Android WebView | 独立验证运行时启动、未授权失败、文件读写和配置脱敏 | 实体设备推理、后台保活与系统回收 |

## 先准备独立环境

在仓库根目录操作，准备 Node 24。桌面端内置模式用独立数据目录和 `ARGO_SKIP_DEV_GATEWAY=1`，脚本会为本次运行设置这些值。测试模型配置时使用干净的测试用户，避免已有 DSH 登录或环境变量让错误的执行路径也能通过。仅在测试环境使用夹具。

```bash
(cd runtime && npm ci && npm run build && npm run build:embedded)
(cd web && npm ci && npm run build)
node acceptance/verify-no-demo-data.mjs --require-web-dist
node acceptance/verify-brand-icons.mjs
```

Web 和移动端共用一个测试网关。在单独的终端启动下列任一种服务，完成后关闭。真实服务沿用当前授权的模型账号，发送任务会消耗模型用量。

```bash
# 确定性界面测试
node acceptance/fixture-gateway.mjs

# 或启动独立本地运行时
ARGO_RUNTIME_HOST=127.0.0.1 ARGO_RUNTIME_PORT=14310 \
  ARGO_RUNTIME_DATA_DIR="$(mktemp -d)" node runtime/dist/launcher.js
```

## Web

启动 `(cd web && npm run preview -- --strictPort)`。在另一终端运行 [Playwright 用例](web.playwright.mjs)，本地需要 Chrome 或 Playwright Chromium。

```bash
ARGO_WEB_URL=http://127.0.0.1:4173 ARGO_RUNTIME_URL=http://127.0.0.1:14310 \
  ARGO_OUT_DIR=output/web node acceptance/web.playwright.mjs
```

1. 在 1280×650、1366×768、1440×900 检查主侧栏、会话列、星舟、输入栏范围与草稿隔离。首页无预置身份、额外导航或空画布，空输入无法发送。
2. 在会话 A、B 各生成 `output/9same.md`。点击实际交付卡片打开预览。分别核对 1159 和 623，关闭后回到聊天。禁止用清单文件或消息中的数字替代正文。
3. 390×844 下只显示一个顶部栏，目标和建议为两个入口。发送后打开 `9m.md`，校验 1159，完成后签收，检查成功状态。

## Android

使用专用模拟器，设好 `ANDROID_SERIAL` 后执行[仪器测试脚本](android.sh)。若由脚本自行启动夹具，去掉下面的 `ARGO_USE_EXISTING_RUNTIME=1`，并确保 14310 空闲。

```bash
(cd android && ./gradlew assembleDebug assembleDebugAndroidTest)
ARGO_USE_EXISTING_RUNTIME=1 ARGO_ANDROID_ENDPOINT=http://10.0.2.2:14310 \
  ARGO_OUT_DIR=output/android bash acceptance/android.sh
```

检查设备端状态以及网关模式的首页、连接、交付、预览、签收六张截图。打开 `9a.md` 后用 `artifact.preview.body` 确认实际正文为 1159，点击 `sheet.done` 返回并签收。单独运行的 `EmbeddedRuntimeHostTest` 也必须通过。

## iOS

启动测试网关，选择本机可用的 iPhone 模拟器。由 [MobileUI](apple/MobileUI.swift) 在模拟器里完成配置、提交、预览 `9i.md`、关闭和签收。端口可通过 `TEST_RUNNER_ARGO_RUNTIME_PORT` 覆盖。

```bash
mkdir -p output/ios
(cd acceptance/apple && xcodegen generate)
TEST_RUNNER_ARGO_RUNTIME_PORT=14310 xcodebuild test \
  -project acceptance/apple/ArgoAcceptance.xcodeproj -scheme MobileUI \
  -destination 'platform=iOS Simulator,name=iPhone 16' \
  -resultBundlePath output/ios/MobileUI.xcresult
```

## macOS

在可交互的已登录桌面运行 [DesktopUI](apple/DesktopUI.swift)。真实执行用例会检查 `check9win.md` 的磁盘正文为 1159、画布内独立的 1159、预览和编辑按钮、关闭后可点击的签收按钮，以及 `ended/completed` 的最终记录。只做启动和交互检查时去掉 `TEST_RUNNER_ARGO_LIVE_UI=1`。

启用 `TEST_RUNNER_ARGO_LIVE_UI=1` 后，按下面的命令把 `TEST_RUNNER_ARGO_LLM_BASE_URL` 指向[本机模型替身](test-anthropic-model.mjs)，并设置测试密钥和模型名。DesktopUI 收到地址和密钥后会把 DSH 路由固定为 `argo-byok` 和指定模型，避免优先选中本机已登录的账号。CI 使用这种方式。替身只应答固定的 913 + 246 验收提示。

**未提供测试地址和密钥时，实时用例可能使用已登录的模型账号并消耗真实额度。** 只检查航海图时可省略 `TEST_RUNNER_ARGO_LIVE_UI`，并为 `xcodebuild test` 添加 `-only-testing:DesktopUI/DesktopUI/testNarrowWindowNauticalChart`。

CI 用 `displayplacer` 为默认的 1280×820 pt 窗口预留空间。[UI04 窄窗回归](../docs/verification/ui-parity.md#按操作验收) 会在主会话里留下草稿，把窗口拖到 1024×674 pt，再打开星舟、切到「船舱」并点击「关闭航海图」。用例检查实际窗口尺寸、按钮边界与可点击性，以及关闭后会话列和草稿是否恢复。初始窗口够大时，还会检查 1024×768 pt 和开着航海图拖宽的情况。

签收后，[DesktopUI 的签收断言](apple/TicketStoreAssertions.swift) 只读本次测试隔离目录里的 `argo.sqlite`，按完整提示词核对 Side 工单已进入 `ended/completed`。

```bash
node acceptance/test-anthropic-model.mjs &        # 读取输出里的 baseUrl
mkdir -p output/macos
bash macos/scripts/bundle-app.sh --with-runtime
codesign --force --deep --sign - macos/build/Argo.app
(cd acceptance/apple && xcodegen generate)
TEST_RUNNER_ARGO_APP_PATH="$PWD/macos/build/Argo.app" TEST_RUNNER_ARGO_LIVE_UI=1 \
  TEST_RUNNER_ARGO_LLM_BASE_URL="http://127.0.0.1:<port>/anthropic" \
  TEST_RUNNER_ARGO_LLM_API_KEY="sk-argo-local-desktop-ui-only" TEST_RUNNER_ARGO_LLM_MODEL=deepseek-chat \
  xcodebuild test -project acceptance/apple/ArgoAcceptance.xcodeproj \
  -scheme DesktopUI -destination 'platform=macOS' \
  -resultBundlePath output/macos/DesktopUI.xcresult
```

## Windows

用[工作流中的打包步骤](../.github/workflows/ui-acceptance.yml) 准备含 Node 24 和 DSH 的 x64 客户端。关闭上轮验收应用后，在交互式桌面运行 [Windows UIA](windows.ps1)。

```powershell
pwsh -File acceptance/windows.ps1 -Exe dist/argo-windows-x64/Argo.Windows.exe -OutDir output/windows -TestModel
```

- 默认模式检查启动、布局、空输入、草稿、深色主题、星舟与输入框。运行时应写入自己的启动配置。
- `-TestModel` 和 `-Live` 二选一。前者使用[本机模型替身](test-anthropic-model.mjs)，后者要求可用的模型账号。交付用例检查 `output/check9win.md`、预览 1159、关闭与签收。核对至少八张关键截图以及真实文件和最终状态。
- `-ByokUi` 走恢复路径：先清除模型环境变量，在未配置时发送，断言出现写明缺少 API Key 的失败横幅并带「重试」和「配置模型与 API Key」两个按钮；从横幅进入设置保存并测试连接，回到横幅重试同一张工单，再核对落盘、预览与签收。截图为 `byok-failure-banner.png`、`byok-settings-saved.png` 及交付三张。
- **升级回归** 先在旧版创建失败会话，保留真实 DSH 历史和工作区。新版打开同一目录，先重试旧会话，再新建会话。只记录脱敏结果。手工拼一个缺少 DSH 历史的票据无法覆盖恢复时的模型选择。

## Electron 候选包

先按 [desktop/README.md](../desktop/README.md) 构建候选包，再在仓库根目录运行[安装包验收](desktop-package.mjs)。脚本自行启动模型替身，用临时数据目录和不含开发机 Node 的 PATH 启动应用。

```bash
node desktop/scripts/package.mjs v0.3.0-rc.1
node acceptance/desktop-package.mjs dist/desktop/Argo-v0.3.0-rc.1-macos-arm64.dmg --mock-keychain
# Windows：node acceptance/desktop-package.mjs dist/desktop/Argo-v0.3.0-rc.1-windows-x64.zip
```

核对 `output/desktop` 中的 `panel.png`、`narrow-chart.png`、`preview.png`、`approved.png`、`reopened.png` 和 `metrics.json`（启动耗时、内存、凭据后端、图标校验）。只有 `metrics.json` 的 `keychain` 为 `system` 才证明系统钥匙串或 DPAPI 可用；`--mock-keychain` 只用于避免开发机产生钥匙串条目，不能作为凭据验收依据。

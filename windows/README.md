# Argo Windows

[文档中心](../docs/README.md) · [项目现状](../docs/STATUS.md) · [五端能力对照](../docs/verification/platform-matrix.md)

## Super Agent 对齐情况

产品以 Mac 工作台为准，直接在对话中输入目标、追问、查看执行过程与产物。当前 Windows 构建的首页仍是本地快照演示，DSH 组件尚待合入首页。

调试现有构建时，可在 `runtime/` 依次运行 `npm ci`、`npm run build`、`npm start`，从尚未清理的「执行全景」打开「Super-Agent (DSH)」并连接。该入口、「动态与建议」和「信箱」均属旧设计。当前建议卡会直接发起任务，尚无 Mac 的草稿确认步骤。

## 工程结构

- `ArgoWindows.sln` 是 Visual Studio 解决方案。`src/Argo.Core/` 包含业务状态和 DSH 客户端，`tests/Argo.Core.Tests/` 包含 xUnit 测试。
- `src/Argo.Windows/` 使用 WinUI 3 和 Windows App SDK 1.6。`MainWindow.xaml.cs` 管理导航，`QuickPanelWindow.xaml.cs` 管理快速面板。
- `Views/StudioPages.cs` 包含旧入口、自动化与平台连接，`Views/SuperAgentWorkbenchView.cs` 负责 DSH 对话和产物预览。

按 `Alt+Shift+A` 打开快速面板，`Ctrl+Enter` 发送，`Esc` 关闭。按 `Ctrl+K` 搜索空间，按 `Ctrl+N` 新建事项。

## 构建与测试

使用 Windows 10 19041 及以上版本或 Windows 11，安装 .NET 8 SDK 和 WinUI 开发工具。从项目根目录执行以下命令。ARM64 设备可将 `x64` 改为 `ARM64`。

```powershell
cd windows
dotnet test tests\Argo.Core.Tests\Argo.Core.Tests.csproj
dotnet build src\Argo.Windows\Argo.Windows.csproj -p:Platform=x64
dotnet run --project src\Argo.Windows\Argo.Windows.csproj -p:Platform=x64
```

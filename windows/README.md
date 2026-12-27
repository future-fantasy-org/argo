# Argo Windows

[文档中心](../docs/README.md) · [项目现状](../docs/STATUS.md) · [五端能力对照](../docs/verification/platform-matrix.md)

> [桌面统一 Electron 的迁移决策](../docs/architecture/electron-desktop.md)已采纳。本文记录当前 WinUI 3 客户端的运行与验收。迁移期间保留此发布和回退路径。

## Super Agent 对齐情况

当前 Windows 独立包内置 Node 24 和 DSH。从工作台发起任务，核对主副对话、文件预览、保存和签收。

新桌面功能在 `web/` 实现。迁移时用[现有 UIA 验收](../acceptance/windows.ps1)对照 Windows 的快捷窗口、配置恢复和文件落盘。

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

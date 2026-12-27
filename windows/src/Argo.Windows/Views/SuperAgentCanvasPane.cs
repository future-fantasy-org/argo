using Argo.Core;
using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;

namespace Argo.Windows.Views;

internal enum CanvasContentKind
{
    Artifact,
    Soul,
    Memory
}

/// <summary>
/// Right document & deliverable canvas matching macOS SuperAgentChatView.museDocumentCanvas.
/// Never displays MANIFEST.md as a deliverable; only shows genuine outputs or SOUL/MEMORY.
/// </summary>
internal static class SuperAgentCanvasPane
{
    public static Border Build(
        AppLanguage lang,
        CanvasContentKind kind,
        SuperAgentTicket? ticket,
        string title,
        string ext,
        string content,
        string editingText,
        bool isLoading,
        string? loadError,
        int canvasMode, // 0 = Preview, 1 = Edit, 2 = Mandate (artifact only)
        bool fullscreen,
        string? saveToast,
        string? activeArtifactPath,
        Action onToggleFullscreen,
        Action<int> onModeChanged,
        Action<string> onEditingTextChanged,
        Action<string> onSelectArtifact,
        Action onSave,
        Action onClose)
    {
        var layout = new Grid { Background = ArgoPalette.Paper };
        layout.RowDefinitions.Add(new RowDefinition { Height = new GridLength(48) });
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Optional artifact switcher
        layout.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

        var outputs = ticket?.OutputArtifacts ?? [];
        var isEditable = kind is CanvasContentKind.Soul or CanvasContentKind.Memory
            || (activeArtifactPath is not null && !activeArtifactPath.StartsWith("docs/", StringComparison.OrdinalIgnoreCase));
        var isHtml = ext is "html" or "htm";
        var isCsv = ext == "csv";

        // 1. Single-row 48px Document Toolbar
        var bar = new Grid { Padding = new Thickness(14, 0, 14, 0) };
        bar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        bar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        bar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var leftTools = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, VerticalAlignment = VerticalAlignment.Center };
        var fsBtn = new Button
        {
            Content = ArgoUI.Icon(fullscreen ? "\uE73F" : "\uE740", 12, ArgoPalette.Secondary),
            Padding = new Thickness(7, 5, 7, 5),
            CornerRadius = new CornerRadius(7),
            Background = ArgoPalette.Soft,
            BorderThickness = new Thickness(0)
        };
        ToolTipService.SetToolTip(fsBtn, fullscreen ? lang.T("恢复分栏", "Show chat") : lang.T("全屏阅读", "Expand document"));
        fsBtn.Click += (_, _) => onToggleFullscreen();
        leftTools.Children.Add(fsBtn);

        if (kind == CanvasContentKind.Artifact && outputs.Count > 1)
        {
            var picker = new Button
            {
                Content = new StackPanel
                {
                    Orientation = Orientation.Horizontal,
                    Spacing = 5,
                    Children =
                    {
                        new TextBlock { Text = title, FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, MaxWidth = 200, TextTrimming = TextTrimming.CharacterEllipsis },
                        ArgoUI.Icon("\uE70D", 9.5, ArgoPalette.Muted)
                    }
                },
                Background = new SolidColorBrush(Colors.Transparent),
                BorderThickness = new Thickness(0),
                Padding = new Thickness(4, 4, 4, 4)
            };
            AutomationProperties.SetAutomationId(picker, "canvas.title");
            AutomationProperties.SetName(picker, title);
            var flyout = new MenuFlyout();
            foreach (var art in outputs)
            {
                var captured = art;
                var item = new ToggleMenuFlyoutItem
                {
                    Text = art.Name,
                    IsChecked = art.Path == activeArtifactPath
                };
                item.Click += (_, _) => onSelectArtifact(captured.Path);
                flyout.Items.Add(item);
            }
            picker.Flyout = flyout;
            leftTools.Children.Add(picker);
        }
        else
        {
            var titleBlock = new TextBlock
            {
                Text = title,
                FontSize = 13.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = ArgoPalette.Ink,
                VerticalAlignment = VerticalAlignment.Center,
                MaxWidth = 220,
                TextTrimming = TextTrimming.CharacterEllipsis
            };
            AutomationProperties.SetAutomationId(titleBlock, "canvas.title");
            AutomationProperties.SetName(titleBlock, title);
            leftTools.Children.Add(titleBlock);
        }
        Grid.SetColumn(leftTools, 0);
        bar.Children.Add(leftTools);

        // Center segmented mode strip
        var modeContainer = new Border
        {
            Background = ArgoPalette.Soft,
            CornerRadius = new CornerRadius(8),
            Padding = new Thickness(3),
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center
        };
        var modeTabs = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 2 };
        var modes = new List<(int Idx, string Label)> { (0, lang.T("预览", "Preview")) };
        if (isEditable) modes.Add((1, isHtml ? lang.T("源码", "Source") : lang.T("编辑", "Edit")));
        if (kind == CanvasContentKind.Artifact && ticket is not null) modes.Add((2, lang.T("授权", "Mandate")));

        foreach (var (idx, label) in modes)
        {
            var capturedIdx = idx;
            var active = canvasMode == idx;
            var mBtn = new Button
            {
                Content = label,
                FontSize = 11.5,
                FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal,
                Padding = new Thickness(10, 4, 10, 4),
                CornerRadius = new CornerRadius(6),
                Background = active ? ArgoPalette.Paper : new SolidColorBrush(Colors.Transparent),
                Foreground = active ? ArgoPalette.Ink : ArgoPalette.Muted,
                BorderThickness = new Thickness(0)
            };
            mBtn.Click += (_, _) => onModeChanged(capturedIdx);
            modeTabs.Children.Add(mBtn);
        }
        modeContainer.Child = modeTabs;
        Grid.SetColumn(modeContainer, 1);
        bar.Children.Add(modeContainer);

        // Right actions: toast + Save + Close
        var rightTools = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, VerticalAlignment = VerticalAlignment.Center };
        if (!string.IsNullOrEmpty(saveToast))
        {
            rightTools.Children.Add(new TextBlock
            {
                Text = saveToast,
                FontSize = 11.5,
                FontWeight = FontWeights.Medium,
                Foreground = ArgoPalette.Good,
                VerticalAlignment = VerticalAlignment.Center
            });
        }
        if (canvasMode == 1 && isEditable)
        {
            var saveBtn = new Button
            {
                Content = "Save",
                FontSize = 12,
                FontWeight = FontWeights.SemiBold,
                Foreground = ArgoPalette.Paper,
                Background = ArgoPalette.Ink,
                BorderThickness = new Thickness(0),
                CornerRadius = new CornerRadius(14),
                Padding = new Thickness(13, 4, 13, 4)
            };
            AutomationProperties.SetAutomationId(saveBtn, "canvas.save");
            saveBtn.Click += (_, _) => onSave();
            rightTools.Children.Add(saveBtn);
        }
        var closeBtn = new Button
        {
            Content = ArgoUI.Icon("\uE711", 11.5, ArgoPalette.Secondary),
            Width = 28,
            Height = 28,
            Padding = new Thickness(0),
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(7)
        };
        ToolTipService.SetToolTip(closeBtn, lang.T("关闭预览，返回聊天", "Close preview"));
        AutomationProperties.SetAutomationId(closeBtn, "canvas.close");
        AutomationProperties.SetName(closeBtn, lang.T("关闭预览", "Close preview"));
        closeBtn.Click += (_, _) => onClose();
        rightTools.Children.Add(closeBtn);
        Grid.SetColumn(rightTools, 2);
        bar.Children.Add(rightTools);

        var barBorder = new Border
        {
            BorderBrush = ArgoPalette.Line,
            BorderThickness = new Thickness(0, 0, 0, 1),
            Child = bar
        };
        Grid.SetRow(barBorder, 0);
        layout.Children.Add(barBorder);

        // 2. Multi-output pill switcher bar (matching macOS)
        if (kind == CanvasContentKind.Artifact && outputs.Count > 1)
        {
            var pills = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6, Padding = new Thickness(14, 7, 14, 7) };
            foreach (var art in outputs)
            {
                var captured = art;
                var sel = art.Path == activeArtifactPath;
                var pill = new Button
                {
                    Content = new StackPanel
                    {
                        Orientation = Orientation.Horizontal,
                        Spacing = 5,
                        Children =
                        {
                            new TextBlock
                            {
                                Text = string.IsNullOrEmpty(art.Ext) ? "DOC" : art.Ext.ToUpperInvariant(),
                                FontSize = 9.5,
                                FontWeight = FontWeights.Bold,
                                Foreground = sel ? new SolidColorBrush(ArgoStarboatMark.DeepSeaColor) : ArgoPalette.Muted
                            },
                            new TextBlock
                            {
                                Text = art.Name,
                                FontSize = 11.5,
                                FontWeight = sel ? FontWeights.SemiBold : FontWeights.Normal,
                                Foreground = sel ? new SolidColorBrush(ArgoStarboatMark.DeepSeaColor) : ArgoPalette.Secondary
                            }
                        }
                    },
                    Padding = new Thickness(10, 4, 10, 4),
                    CornerRadius = new CornerRadius(14),
                    Background = sel ? new SolidColorBrush(global::Windows.UI.Color.FromArgb(62, 0x7C, 0xD9, 0xED)) : ArgoPalette.Soft,
                    BorderBrush = sel ? new SolidColorBrush(ArgoStarboatMark.CyanColor) : new SolidColorBrush(Colors.Transparent),
                    BorderThickness = new Thickness(1)
                };
                pill.Click += (_, _) => onSelectArtifact(captured.Path);
                pills.Children.Add(pill);
            }
            var switcherBar = new Border
            {
                Background = ArgoPalette.Surface,
                BorderBrush = ArgoPalette.Line,
                BorderThickness = new Thickness(0, 0, 0, 1),
                Child = new ScrollViewer
                {
                    HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
                    VerticalScrollBarVisibility = ScrollBarVisibility.Disabled,
                    Content = pills
                }
            };
            Grid.SetRow(switcherBar, 1);
            layout.Children.Add(switcherBar);
        }

        // 3. Canvas Body
        FrameworkElement body;
        if (isLoading)
        {
            body = new StackPanel
            {
                Spacing = 10,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                Children =
                {
                    new ProgressRing { IsActive = true, Width = 24, Height = 24 },
                    new TextBlock { Text = lang.T("正在加载文件预览…", "Loading preview…"), FontSize = 12.5, Foreground = ArgoPalette.Muted }
                }
            };
        }
        else if (!string.IsNullOrEmpty(loadError))
        {
            body = new StackPanel
            {
                Spacing = 8,
                MaxWidth = 360,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                Children =
                {
                    new TextBlock { Text = lang.T("文件预览加载失败", "Failed to load preview"), FontSize = 14, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, HorizontalAlignment = HorizontalAlignment.Center },
                    new TextBlock { Text = loadError, FontSize = 12, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap, HorizontalAlignment = HorizontalAlignment.Center }
                }
            };
        }
        else if (canvasMode == 2 && ticket is not null)
        {
            var md = $"## {lang.T("Super-Agent 授权与追踪信息", "Super-Agent Mandate & Trace")}\n\n"
                   + $"| {lang.T("字段", "Field")} | {lang.T("值", "Value")} |\n|---|---|\n"
                   + $"| {lang.T("Ticket 编号", "Ticket ID")} | {ticket.Id} |\n"
                   + $"| {lang.T("当前阶段", "Stage")} | {ticket.StageLabel(lang)} |\n"
                   + $"| {lang.T("Worker 会话", "Worker Session")} | {ticket.ArgoSessionId} |\n"
                   + $"| {lang.T("DSH 指纹", "DSH Fingerprint")} | {ticket.DshFingerprint ?? "unverified"} |\n"
                   + $"| {lang.T("模型", "Model")} | {ticket.ModelLabel ?? "-"} |\n"
                   + $"| {lang.T("策略版本", "Policy")} | v{ticket.Mandate?.PolicyVersion ?? 1} ({ticket.Mandate?.AcceptMode ?? "auto"}) |\n"
                   + $"| {lang.T("工作区目录", "Workspace")} | {ticket.WorkspacePath ?? "-"} |";
            body = new ScrollViewer
            {
                Content = new Border
                {
                    Padding = new Thickness(32, 24, 32, 32),
                    MaxWidth = 740,
                    HorizontalAlignment = HorizontalAlignment.Left,
                    Child = SuperAgentMarkdownRenderer.BuildMarkdown(md, compact: false)
                }
            };
        }
        else if (canvasMode == 1 && isEditable)
        {
            var editor = new TextBox
            {
                Text = editingText,
                AcceptsReturn = true,
                TextWrapping = TextWrapping.Wrap,
                FontFamily = ArgoTypography.MonoFont,
                FontSize = 13,
                Foreground = ArgoPalette.Ink,
                Background = ArgoPalette.Paper,
                Padding = new Thickness(24, 18, 24, 18),
                BorderThickness = new Thickness(0)
            };
            editor.TextChanged += (_, _) => onEditingTextChanged(editor.Text);
            body = editor;
        }
        else if (isCsv)
        {
            body = new ScrollViewer
            {
                HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
                Content = new Border
                {
                    Padding = new Thickness(28, 22, 28, 32),
                    Child = SuperAgentMarkdownRenderer.BuildCsvTable(content)
                }
            };
        }
        else if (isHtml)
        {
            body = BuildHtmlSafePreview(lang, content);
        }
        else
        {
            body = new ScrollViewer
            {
                Content = new Border
                {
                    Padding = new Thickness(32, 24, 32, 32),
                    MaxWidth = 760,
                    HorizontalAlignment = HorizontalAlignment.Left,
                    Child = SuperAgentMarkdownRenderer.BuildMarkdown(content, compact: false)
                }
            };
        }

        AutomationProperties.SetAutomationId(body, "canvas.body");
        Grid.SetRow(body, 2);
        layout.Children.Add(body);

        var wrapper = new Border
        {
            Background = ArgoPalette.Paper,
            BorderBrush = ArgoPalette.Line,
            BorderThickness = new Thickness(fullscreen ? 0 : 1, 0, 0, 0),
            Child = layout
        };
        AutomationProperties.SetAutomationId(wrapper, "canvas.pane");
        return wrapper;
    }

    private static FrameworkElement BuildHtmlSafePreview(AppLanguage lang, string html)
    {
        // Use WebView2 when available; gracefully fall back to readable source view if WebView2 runtime is absent.
        try
        {
            var wv = new WebView2();
            wv.Loaded += async (_, _) =>
            {
                try
                {
                    await wv.EnsureCoreWebView2Async();
                    wv.NavigateToString(html);
                }
                catch
                {
                    // Fallback handled by user switching to Source tab if WebView2 runtime is missing
                }
            };
            return wv;
        }
        catch
        {
            return new ScrollViewer
            {
                Content = new Border
                {
                    Padding = new Thickness(24),
                    Child = new StackPanel
                    {
                        Spacing = 8,
                        Children =
                        {
                            new TextBlock { Text = lang.T("HTML 源码视图（未检测到 WebView2 运行时）", "HTML Source View (WebView2 runtime unavailable)"), FontSize = 12, Foreground = ArgoPalette.Muted },
                            new TextBlock { Text = html, FontSize = 12, FontFamily = ArgoTypography.MonoFont, Foreground = ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap, IsTextSelectionEnabled = true }
                        }
                    }
                }
            };
        }
    }
}

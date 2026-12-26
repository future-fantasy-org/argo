using Argo.Core;
using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;

namespace Argo.Windows.Views;

/// <summary>
/// Muse-grade 2-Pane Split Super-Agent Workbench for WinUI 3 (1:1 aligned with macOS & Web):
/// - Left (~390px): Minimal `≡ Chats` flyout + Argo identity header, calm conversational stream
///   with collapsible tool-step summary, rendered Markdown + Deliverable File Cards, stacked
///   action pills, and floating `+ Message` pill composer.
/// - Right (expandable to fullscreen): Single-row Muse document toolbar (`filename` | Preview/Edit/Mandate | Save ×),
///   structured Markdown/table/CSV rendering, and direct Save back to workspace.
/// </summary>
public sealed class SuperAgentWorkbenchControl : UserControl
{
    private readonly ArgoStore _store;
    private readonly Action<string> _onTurnIntoWork;
    private readonly DshRuntimeSupervisor _supervisor = DshRuntimeSupervisor.Shared;

    private SuperAgentOverviewResponse? _overview;
    private AgentProfileState? _profile;
    private DshHealthResponse? _health;
    private bool _connecting = true;
    private string? _connectionError;
    private string? _selectedTicketId;
    private string? _selectedArtifactSessionId;
    private string? _selectedArtifactPath;
    private string? _selectedArtifactContent;
    private string _editingText = "";
    private bool _showCanvas = true;
    private bool _showInspector = false;
    private int _inspectorSection = 0; // 0 = 航程 · 进度与结果, 1 = 船舱 · 目标、记忆、审批
    private int _voyageSubTab = 0;     // 0 = Activity, 1 = Feed & Ideas
    private int _cabinSubTab = 0;      // 0 = Goals, 1 = Approvals, 2 = Identity, 3 = Inbox
    private string _feedInstructionsDraft = "";
    private bool _feedInstructionsLoaded = false;
    private bool _feedGenerating = false;
    private string? _feedError;
    private string _composerDraft = "";
    private bool _fullscreen = false;
    private bool _showSteps = false;
    private int _canvasMode = 0; // 0 = Preview, 1 = Edit, 2 = Mandate

    private static ArgoStarboatState ComputeStarboatState(SuperAgentTicket? ticket)
    {
        if (ticket is null) return ArgoStarboatState.Idle;
        if (ticket.Stage == "working") return ArgoStarboatState.Working;
        if (ticket.NeedsAttention || ticket.Outcome == "stopped_by_person" || ticket.Stage == "blocked") return ArgoStarboatState.NeedsAttention;
        if (ticket.Stage == "ended" && ticket.Outcome == "completed") return ArgoStarboatState.Completed;
        return ArgoStarboatState.Idle;
    }

    private readonly Grid _root = new();

    public SuperAgentWorkbenchControl(ArgoStore store, Action<string> onTurnIntoWork)
    {
        _store = store;
        _onTurnIntoWork = onTurnIntoWork;
        Content = _root;
        Render();
        _ = ConnectAndRefreshAsync();
    }

    private static WorkspaceArtifact? PreferredArtifact(SuperAgentTicket ticket)
    {
        var outputs = ticket.Artifacts.Where(a => a.IsOutput).ToList();
        return outputs.FirstOrDefault(a => a.Ext.Equals("md", StringComparison.OrdinalIgnoreCase))
               ?? outputs.FirstOrDefault(a => a.Ext is "html" or "htm")
               ?? outputs.FirstOrDefault()
               ?? ticket.Artifacts.FirstOrDefault(a => !string.Equals(a.Name, "MANIFEST.md", StringComparison.OrdinalIgnoreCase));
    }

    private async Task ConnectAndRefreshAsync()
    {
        _connecting = _health?.Ok != true;
        _connectionError = null;
        DispatcherQueue.TryEnqueue(Render);

        var connected = await _supervisor.EnsureStartedAsync();
        if (connected is not null)
        {
            _health = connected.Value.Health;
            _overview = await connected.Value.Client.GetOverviewAsync(_store.ActiveSpaceId);
            try { _profile = await connected.Value.Client.GetAgentProfileAsync(); } catch { }
            _selectedTicketId ??= _overview.Tickets.FirstOrDefault()?.Id;
            var sel = _overview.Tickets.FirstOrDefault(t => t.Id == _selectedTicketId);
            if (sel is not null && (_selectedArtifactPath is null || _selectedArtifactSessionId != sel.ArgoSessionId))
            {
                _selectedArtifactSessionId = sel.ArgoSessionId;
                _selectedArtifactPath = null;
                _selectedArtifactContent = null;
                var pref = PreferredArtifact(sel);
                if (pref is not null)
                {
                    var art = await connected.Value.Client.ReadArtifactAsync(sel.ArgoSessionId, pref.Path);
                    if (_selectedArtifactSessionId == sel.ArgoSessionId)
                    {
                        _selectedArtifactPath = art.Path;
                        _selectedArtifactContent = art.Content;
                        _editingText = art.Content;
                    }
                }
            }
        }
        else
        {
            _health = null;
            _connectionError = _supervisor.LastError;
        }
        _connecting = false;
        DispatcherQueue.TryEnqueue(Render);
    }

    private void Render()
    {
        var lang = _store.Language;
        _root.Children.Clear();
        _root.ColumnDefinitions.Clear();
        _root.RowDefinitions.Clear();

        if (_health?.Ok != true || _overview is null)
        {
            var box = new StackPanel { Spacing = 12, MaxWidth = 520, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
            if (_connecting)
            {
                box.Children.Add(new ProgressRing { IsActive = true, Width = 28, Height = 28, HorizontalAlignment = HorizontalAlignment.Center });
                box.Children.Add(new TextBlock { Text = lang.T("正在启动本机 DSH 运行时…", "Starting local DSH runtime…"), FontSize = 16, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, HorizontalAlignment = HorizontalAlignment.Center });
                box.Children.Add(new TextBlock { Text = lang.T("首次冷启动便携运行时可能需要 30–60 秒，请稍候。", "First cold start of the bundled runtime may take 30–60 seconds."), FontSize = 13, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap, HorizontalAlignment = HorizontalAlignment.Center });
            }
            else
            {
                box.Children.Add(new TextBlock { Text = lang.T("连接本地 DSH Super-Agent 运行时失败", "Failed to Connect DSH Super-Agent Runtime"), FontSize = 16, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
                box.Children.Add(new TextBlock { Text = _connectionError ?? lang.T("打包内置 runtime 或运行 `cd runtime && npm start` 后点击重新连接。", "Bundle runtime/ or run `cd runtime && npm start` then reconnect."), FontSize = 13, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap });
                var retry = ArgoUI.CreatePrimaryButton(lang.T("重新连接", "Reconnect"));
                retry.Click += (_, _) => _ = ConnectAndRefreshAsync();
                box.Children.Add(retry);
            }
            _root.Children.Add(new Border { Background = ArgoPalette.Paper, BorderBrush = ArgoPalette.Line, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(14), Padding = new Thickness(24), Child = box });
            return;
        }

        var selected = _overview.Tickets.FirstOrDefault(t => t.Id == _selectedTicketId)
                       ?? _overview.Tickets.FirstOrDefault();

        if (!_fullscreen)
        {
            var leftWidth = _showCanvas && selected is not null
                ? new GridLength(_showInspector ? 320 : 360)
                : new GridLength(1, GridUnitType.Star);
            _root.ColumnDefinitions.Add(new ColumnDefinition { Width = leftWidth, MinWidth = 280 });
        }
        if (_showCanvas && selected is not null)
        {
            _root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star), MinWidth = 260 });
        }
        if (_showInspector && _profile is not null)
        {
            _root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(320), MinWidth = 260 });
        }

        if (!_fullscreen)
        {
            var left = BuildLeftConversationPane(lang, selected);
            Grid.SetColumn(left, 0);
            _root.Children.Add(left);
        }

        if (_showCanvas && selected is not null)
        {
            var right = BuildRightDocumentCanvas(lang, selected);
            Grid.SetColumn(right, _fullscreen ? 0 : 1);
            _root.Children.Add(right);
        }

        if (_showInspector && _profile is not null)
        {
            var insp = BuildInspectorPane(lang, selected);
            Grid.SetColumn(insp, _root.ColumnDefinitions.Count - 1);
            _root.Children.Add(insp);
        }
    }

    private Border BuildLeftConversationPane(AppLanguage lang, SuperAgentTicket? selected)
    {
        var layout = new Grid();
        layout.RowDefinitions.Add(new RowDefinition { Height = new GridLength(48) });
        layout.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

        // Minimal 48px Muse Header: [≡ Chats] [Argo] [Policy]
        var header = new Grid { Padding = new Thickness(14, 0, 14, 0) };
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var attn = _overview!.Tickets.Count(t => t.NeedsAttention);
        var chatsBtn = new Button
        {
            Content = attn > 0 ? $"≡ Chats · {attn}" : "≡ Chats",
            FontSize = 12,
            CornerRadius = new CornerRadius(14),
            Padding = new Thickness(11, 5, 11, 5),
            Background = ArgoPalette.Soft,
            Foreground = ArgoPalette.Ink
        };
        var flyout = new MenuFlyout();
        var newItem = new MenuFlyoutItem { Text = lang.T("+ 新建 Super-Agent 任务", "+ New Mission") };
        newItem.Click += (_, _) => { _selectedTicketId = null; _selectedArtifactPath = null; _selectedArtifactContent = null; Render(); };
        flyout.Items.Add(newItem);
        flyout.Items.Add(new MenuFlyoutSeparator());
        foreach (var tk in _overview.Tickets)
        {
            var item = new MenuFlyoutItem { Text = $"{tk.Title} · {tk.StageLabel(lang)}" };
            item.Click += async (_, _) =>
            {
                _selectedTicketId = tk.Id;
                _selectedArtifactPath = null;
                _selectedArtifactContent = null;
                var pref = PreferredArtifact(tk);
                if (pref is not null && _supervisor.Client is not null)
                {
                    var art = await _supervisor.Client.ReadArtifactAsync(tk.ArgoSessionId, pref.Path);
                    _selectedArtifactPath = art.Path;
                    _selectedArtifactContent = art.Content;
                    _editingText = art.Content;
                }
                Render();
            };
            flyout.Items.Add(item);
        }
        chatsBtn.Flyout = flyout;
        Grid.SetColumn(chatsBtn, 0);
        header.Children.Add(chatsBtn);

        var boatState = ComputeStarboatState(selected);
        var boatStatusText = boatState switch
        {
            ArgoStarboatState.Working => lang.T("航行处理中", "Sailing"),
            ArgoStarboatState.Completed => lang.T("已靠岸完成", "Completed"),
            ArgoStarboatState.NeedsAttention => selected?.Outcome == "stopped_by_person"
                ? lang.T("停泊 · 已中断", "Docked · Interrupted")
                : lang.T("停泊 · 需确认", "Docked · Attention"),
            _ => $"{lang.T("待机", "Ready")} · {_overview.Slots.Used}/{_overview.Slots.Max}"
        };
        var centerBtn = new Button
        {
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            Background = _showInspector ? ArgoPalette.Soft : ArgoPalette.Surface,
            BorderBrush = boatState == ArgoStarboatState.NeedsAttention
                ? new SolidColorBrush(ArgoStarboatMark.AmberDockColor)
                : ArgoPalette.Line,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(18),
            Padding = new Thickness(8, 3, 12, 3)
        };
        var centerRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, VerticalAlignment = VerticalAlignment.Center };
        centerRow.Children.Add(new ArgoStarboatMark(boatState, 28));
        var centerTitle = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        centerTitle.Children.Add(new TextBlock { Text = _profile?.Name ?? "Argo", FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
        centerTitle.Children.Add(new TextBlock
        {
            Text = boatStatusText,
            FontSize = 10,
            Foreground = boatState == ArgoStarboatState.NeedsAttention
                ? new SolidColorBrush(ArgoStarboatMark.AmberDockColor)
                : ArgoPalette.Muted
        });
        centerRow.Children.Add(centerTitle);
        centerBtn.Content = centerRow;
        centerBtn.Click += (_, _) => { _showInspector = !_showInspector; Render(); };
        Grid.SetColumn(centerBtn, 1);
        header.Children.Add(centerBtn);

        var policyBtn = new Button { Content = _overview.Policy.AcceptMode.ToUpperInvariant(), FontSize = 11, CornerRadius = new CornerRadius(12), Padding = new Thickness(9, 4, 9, 4), Background = ArgoPalette.Soft };
        var policyFlyout = new MenuFlyout();
        foreach (var m in new[] { "auto", "observe", "off" })
        {
            var pItem = new MenuFlyoutItem { Text = m.ToUpperInvariant() };
            pItem.Click += async (_, _) =>
            {
                if (_supervisor.Client is null) return;
                await _supervisor.Client.UpdatePolicyAsync(m, _overview.Policy.MaxConcurrency);
                await ConnectAndRefreshAsync();
            };
            policyFlyout.Items.Add(pItem);
        }
        policyBtn.Flyout = policyFlyout;
        Grid.SetColumn(policyBtn, 2);
        header.Children.Add(policyBtn);

        Grid.SetRow(header, 0);
        layout.Children.Add(new Border { BorderBrush = ArgoPalette.Line, BorderThickness = new Thickness(0, 0, 0, 1), Child = header });

        // Calm Conversation Stream
        var stream = new StackPanel { Spacing = 12, Padding = new Thickness(16) };
        if (selected is not null)
        {
            stream.Children.Add(new Border
            {
                Background = ArgoPalette.Soft,
                CornerRadius = new CornerRadius(14),
                Padding = new Thickness(12, 9, 12, 9),
                HorizontalAlignment = HorizontalAlignment.Right,
                Child = new TextBlock { Text = selected.Prompt, FontSize = 13, Foreground = ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap }
            });

            // Collapsible execution summary pill (honest terminal state)
            var doneCount = selected.ToolSteps.Count(s => s.Status == "completed");
            var outputCount = selected.Artifacts.Count(a => a.IsOutput);
            var summaryLine = selected.Stage == "working"
                ? (selected.ToolSteps.LastOrDefault(s => s.Status == "in_progress")?.DisplayLabel(lang) ?? lang.T("正在处理中…", "Working…"))
                : selected.Outcome == "stopped_by_person"
                    ? lang.T($"已中断 · 已完成 {doneCount}/{selected.ToolSteps.Count} 项，产出 {outputCount} 个文件", $"Interrupted · {doneCount}/{selected.ToolSteps.Count} done · {outputCount} outputs")
                    : selected.Stage == "blocked"
                        ? lang.T($"执行未完成 · {doneCount}/{selected.ToolSteps.Count} 项完成", $"Incomplete · {doneCount}/{selected.ToolSteps.Count} done")
                        : lang.T($"已完成 {doneCount} 项处理 · 产出 {outputCount} 个文件", $"Completed {doneCount} steps · {outputCount} outputs");
            var stepSummary = new Button
            {
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Left,
                Background = ArgoPalette.Soft,
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(11, 7, 11, 7),
                Content = new TextBlock
                {
                    Text = $"{summaryLine} {(_showSteps ? "▴" : "▾")}",
                    FontSize = 12,
                    Foreground = ArgoPalette.Secondary
                }
            };
            stepSummary.Click += (_, _) => { _showSteps = !_showSteps; Render(); };
            stream.Children.Add(stepSummary);

            if (_showSteps)
            {
                var stepsBox = new StackPanel { Spacing = 6 };
                foreach (var s in selected.ToolSteps)
                {
                    var isErr = s.Status == "denied";
                    var isInt = s.Status == "interrupted";
                    var mark = s.Status == "completed" ? "✓" : isErr ? "✕" : isInt ? "■" : "⋯";
                    var exp = new Expander
                    {
                        HorizontalAlignment = HorizontalAlignment.Stretch,
                        Header = new TextBlock
                        {
                            Text = $"{mark} {s.DisplayLabel(lang)}",
                            FontSize = 12,
                            Foreground = isErr ? new SolidColorBrush(Colors.OrangeRed) : ArgoPalette.Ink,
                            TextWrapping = TextWrapping.Wrap
                        },
                        Content = new StackPanel
                        {
                            Spacing = 4,
                            Children =
                            {
                                new TextBlock
                                {
                                    Text = string.IsNullOrEmpty(s.ErrorMessage) ? s.ResolvedTechnicalDetail : $"{s.ErrorMessage}\n\n{s.ResolvedTechnicalDetail}",
                                    FontSize = 11,
                                    FontFamily = new FontFamily("Consolas"),
                                    Foreground = ArgoPalette.Secondary,
                                    TextWrapping = TextWrapping.Wrap
                                }
                            }
                        }
                    };
                    stepsBox.Children.Add(exp);
                }
                stream.Children.Add(new Border { Background = ArgoPalette.Surface, BorderBrush = ArgoPalette.Line, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(10), Padding = new Thickness(8), Child = stepsBox });
            }

            // Muse Deliverable Card with Rendered Markdown + Attached Files Footer
            if (!string.IsNullOrEmpty(selected.ResponseText))
            {
                var cardStack = new StackPanel { Spacing = 0 };
                cardStack.Children.Add(new Border { Padding = new Thickness(14), Child = BuildRenderedMarkdown(selected.ResponseText, compact: true) });

                var outputs = selected.Artifacts.Where(a => a.IsOutput).ToList();
                if (outputs.Count > 0)
                {
                    foreach (var art in outputs)
                    {
                        var fileBtn = new Button
                        {
                            HorizontalAlignment = HorizontalAlignment.Stretch,
                            HorizontalContentAlignment = HorizontalAlignment.Left,
                            Background = _selectedArtifactPath == art.Path ? ArgoPalette.AccentBg : new SolidColorBrush(Colors.Transparent),
                            BorderBrush = ArgoPalette.Line,
                            BorderThickness = new Thickness(0, 1, 0, 0),
                            Padding = new Thickness(12, 9, 12, 9)
                        };
                        var row = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10 };
                        row.Children.Add(new Border
                        {
                            Background = ArgoPalette.Paper,
                            BorderBrush = ArgoPalette.Border,
                            BorderThickness = new Thickness(1),
                            CornerRadius = new CornerRadius(6),
                            Padding = new Thickness(6, 3, 6, 3),
                            Child = new TextBlock { Text = (string.IsNullOrEmpty(art.Ext) ? "DOC" : art.Ext.ToUpperInvariant()), FontSize = 10, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink }
                        });
                        row.Children.Add(new TextBlock { Text = art.Name, FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, VerticalAlignment = VerticalAlignment.Center });
                        fileBtn.Content = row;
                        fileBtn.Click += async (_, _) =>
                        {
                            if (_supervisor.Client is null) return;
                            _showCanvas = true;
                            _canvasMode = 0;
                            var res = await _supervisor.Client.ReadArtifactAsync(selected.ArgoSessionId, art.Path);
                            _selectedArtifactPath = res.Path;
                            _selectedArtifactContent = res.Content;
                            _editingText = res.Content;
                            Render();
                        };
                        cardStack.Children.Add(fileBtn);
                    }
                }
                stream.Children.Add(new Border { Background = ArgoPalette.Surface, BorderBrush = ArgoPalette.Line, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(14), Child = cardStack });
            }

            if (selected.Stage == "blocked" || !string.IsNullOrEmpty(selected.ErrorDetail))
            {
                var errMsg = !string.IsNullOrEmpty(selected.ErrorDetail)
                    ? selected.ErrorDetail
                    : lang.T("执行受阻：未配置模型 API Key / Base URL 或运行时执行失败，请在设置中完成模型配置后重试。", "Execution blocked: model API key / Base URL missing or runtime execution failed. Configure model settings and retry.");
                var errBox = new Border
                {
                    Background = new SolidColorBrush(Windows.UI.Color.FromArgb(24, 220, 38, 38)),
                    BorderBrush = new SolidColorBrush(Windows.UI.Color.FromArgb(120, 220, 38, 38)),
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(10),
                    Padding = new Thickness(12, 10, 12, 10),
                    Child = new TextBlock
                    {
                        Text = errMsg,
                        FontSize = 12.5,
                        Foreground = new SolidColorBrush(Colors.OrangeRed),
                        TextWrapping = TextWrapping.Wrap,
                        IsTextSelectionEnabled = true
                    }
                };
                stream.Children.Add(errBox);
            }

            // Stacked Action Pills
            if (selected.Stage == "working")
            {
                var stopBtn = new Button { Content = lang.T("停止当前 Worker", "Stop Worker"), CornerRadius = new CornerRadius(10) };
                stopBtn.Click += async (_, _) => { if (_supervisor.Client is not null) { await _supervisor.Client.StopTicketAsync(selected.Id); await ConnectAndRefreshAsync(); } };
                stream.Children.Add(stopBtn);
            }
            else if (selected.Stage == "awaiting_review")
            {
                var approveBtn = new Button { Content = lang.T("✓ 签收完成本次交付", "✓ Approve & Complete"), CornerRadius = new CornerRadius(10) };
                approveBtn.Click += async (_, _) => { if (_supervisor.Client is not null) { await _supervisor.Client.ApproveTicketAsync(selected.Id); await ConnectAndRefreshAsync(); } };
                stream.Children.Add(approveBtn);
            }
        }
        else
        {
            stream.Children.Add(new TextBlock
            {
                Text = lang.T("在下方输入目标，Worker 将在右侧实时生成可预览、可编辑的报告与页面。", "Message below to delegate a Super-Agent goal."),
                FontSize = 13,
                Foreground = ArgoPalette.Muted,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 60, 0, 0)
            });
        }

        var scroll = new ScrollViewer { Content = stream };
        Grid.SetRow(scroll, 1);
        layout.Children.Add(scroll);

        // Floating + Message Pill Composer
        var composerRow = new Grid { ColumnSpacing = 8, Padding = new Thickness(12, 8, 12, 12) };
        composerRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        composerRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var inputBox = new TextBox { PlaceholderText = lang.T("Message…", "Message…"), Text = _composerDraft };
        Microsoft.UI.Xaml.Automation.AutomationProperties.SetAutomationId(inputBox, "chat.input");
        Grid.SetColumn(inputBox, 0);
        composerRow.Children.Add(inputBox);
        var sendBtn = ArgoUI.CreatePrimaryButton("↑");
        Microsoft.UI.Xaml.Automation.AutomationProperties.SetAutomationId(sendBtn, "chat.send");
        sendBtn.IsEnabled = !string.IsNullOrWhiteSpace(inputBox.Text);
        inputBox.TextChanged += (_, _) =>
        {
            _composerDraft = inputBox.Text;
            sendBtn.IsEnabled = !string.IsNullOrWhiteSpace(inputBox.Text);
        };
        sendBtn.Click += async (_, _) =>
        {
            var text = inputBox.Text.Trim();
            if (string.IsNullOrEmpty(text) || _supervisor.Client is null) return;
            _composerDraft = "";
            inputBox.Text = "";
            if (selected is not null)
            {
                var res = await _supervisor.Client.ReplyTicketAsync(selected.Id, _store.CurrentUserId, text);
                await ConnectAndRefreshAsync();
                _ = StreamRunAsync(res.Run.RunId);
            }
            else
            {
                var res = await _supervisor.Client.CreateTicketAsync(_store.ActiveSpaceId, _store.CurrentUserId, text, null, _store.Language);
                if (res.Ticket is not null)
                {
                    _selectedTicketId = res.Ticket.Id;
                    _selectedArtifactPath = null;
                    _showCanvas = true;
                    await ConnectAndRefreshAsync();
                    if (res.Run is not null) _ = StreamRunAsync(res.Run.RunId);
                }
            }
        };
        Grid.SetColumn(sendBtn, 1);
        composerRow.Children.Add(sendBtn);
        Grid.SetRow(composerRow, 2);
        layout.Children.Add(composerRow);

        return new Border { Background = ArgoPalette.Paper, BorderBrush = ArgoPalette.Line, BorderThickness = new Thickness(0, 0, 1, 0), Child = layout };
    }

    private Grid BuildRightDocumentCanvas(AppLanguage lang, SuperAgentTicket ticket)
    {
        var activeArt = ticket.Artifacts.FirstOrDefault(a => a.Path == _selectedArtifactPath) ?? PreferredArtifact(ticket);
        var layout = new Grid { Background = ArgoPalette.Paper };
        layout.RowDefinitions.Add(new RowDefinition { Height = new GridLength(48) });
        layout.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

        // Muse 48px Document Toolbar
        var bar = new Grid { Padding = new Thickness(16, 0, 16, 0) };
        bar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        bar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        bar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var leftTools = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, VerticalAlignment = VerticalAlignment.Center };
        var fsBtn = new Button { Content = _fullscreen ? "◧" : "⤢", Padding = new Thickness(8, 3, 8, 3), FontSize = 12, Foreground = ArgoPalette.Ink, Background = ArgoPalette.Soft };
        fsBtn.Click += (_, _) => { _fullscreen = !_fullscreen; Render(); };
        leftTools.Children.Add(fsBtn);

        var filePicker = new Button { Content = $"{activeArt?.Name ?? lang.T("产物", "Artifact")} ▾", FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, Background = new SolidColorBrush(Colors.Transparent), BorderThickness = new Thickness(0) };
        var fFlyout = new MenuFlyout();
        foreach (var art in ticket.Artifacts)
        {
            var fItem = new MenuFlyoutItem { Text = art.Name };
            fItem.Click += async (_, _) =>
            {
                if (_supervisor.Client is null) return;
                _canvasMode = 0;
                var res = await _supervisor.Client.ReadArtifactAsync(ticket.ArgoSessionId, art.Path);
                _selectedArtifactPath = res.Path;
                _selectedArtifactContent = res.Content;
                _editingText = res.Content;
                Render();
            };
            fFlyout.Items.Add(fItem);
        }
        filePicker.Flyout = fFlyout;
        leftTools.Children.Add(filePicker);
        Grid.SetColumn(leftTools, 0);
        bar.Children.Add(leftTools);

        var modeTabs = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 4, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
        foreach (var (idx, label) in new[] { (0, lang.T("预览", "Preview")), (1, lang.T("编辑", "Edit")), (2, lang.T("授权", "Mandate")) })
        {
            var mBtn = new Button
            {
                Content = label,
                FontSize = 11.5,
                Padding = new Thickness(10, 4, 10, 4),
                Background = _canvasMode == idx ? ArgoPalette.AccentBg : ArgoPalette.Soft,
                Foreground = _canvasMode == idx ? ArgoPalette.Accent : ArgoPalette.Secondary
            };
            mBtn.Click += (_, _) => { _canvasMode = idx; Render(); };
            modeTabs.Children.Add(mBtn);
        }
        Grid.SetColumn(modeTabs, 1);
        bar.Children.Add(modeTabs);

        var rightTools = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, VerticalAlignment = VerticalAlignment.Center };
        if (_canvasMode == 1 && activeArt is not null && !activeArt.Path.StartsWith("docs/"))
        {
            var saveBtn = ArgoUI.CreatePrimaryButton("Save");
            saveBtn.Click += async (_, _) =>
            {
                if (_supervisor.Client is null) return;
                await _supervisor.Client.SaveArtifactAsync(ticket.ArgoSessionId, activeArt.Path, _editingText);
                _selectedArtifactContent = _editingText;
                _canvasMode = 0;
                Render();
            };
            rightTools.Children.Add(saveBtn);
        }
        var closeBtn = new Button { Content = "×", FontSize = 14, Foreground = ArgoPalette.Ink, Background = new SolidColorBrush(Colors.Transparent), BorderThickness = new Thickness(0) };
        closeBtn.Click += (_, _) => { if (_fullscreen) _fullscreen = false; else _showCanvas = false; Render(); };
        rightTools.Children.Add(closeBtn);
        Grid.SetColumn(rightTools, 2);
        bar.Children.Add(rightTools);

        Grid.SetRow(bar, 0);
        layout.Children.Add(new Border { BorderBrush = ArgoPalette.Line, BorderThickness = new Thickness(0, 0, 0, 1), Child = bar });

        // Canvas Body
        UIElement body;
        if (_canvasMode == 2)
        {
            var md = $"## Super-Agent Mandate\n\n- **Ticket**: {ticket.Id}\n- **Stage**: {ticket.StageLabel(lang)}\n- **Worker Session**: {ticket.ArgoSessionId}\n- **DSH Fingerprint**: {ticket.DshFingerprint ?? "unverified"}\n- **Policy**: v{ticket.Mandate?.PolicyVersion ?? 1} ({ticket.Mandate?.AcceptMode ?? "auto"})";
            body = new ScrollViewer { Content = new Border { Padding = new Thickness(40, 28, 40, 32), MaxWidth = 760, Child = BuildRenderedMarkdown(md, false) } };
        }
        else if (_canvasMode == 1)
        {
            var editor = new TextBox
            {
                Text = _editingText,
                AcceptsReturn = true,
                TextWrapping = TextWrapping.Wrap,
                FontFamily = new FontFamily("Consolas"),
                FontSize = 13,
                Foreground = ArgoPalette.Ink,
                Background = ArgoPalette.Paper,
                Padding = new Thickness(28, 20, 28, 20),
                BorderThickness = new Thickness(0)
            };
            editor.TextChanged += (_, _) => _editingText = editor.Text;
            body = editor;
        }
        else if (!string.IsNullOrEmpty(_selectedArtifactContent) && _selectedArtifactSessionId == ticket.ArgoSessionId)
        {
            body = new ScrollViewer
            {
                HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
                Content = new Border
                {
                    Padding = new Thickness(28, 24, 28, 32),
                    MaxWidth = 780,
                    HorizontalAlignment = HorizontalAlignment.Stretch,
                    Child = BuildRenderedMarkdown(_selectedArtifactContent, false)
                }
            };
        }
        else
        {
            body = new TextBlock { Text = lang.T("生成的产物将在此实时呈现。", "Generated artifacts render live here."), Foreground = ArgoPalette.Muted, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
        }

        Grid.SetRow((FrameworkElement)body, 1);
        layout.Children.Add(body);
        return layout;
    }

    private static StackPanel BuildRenderedMarkdown(string raw, bool compact)
    {
        var panel = new StackPanel { Spacing = compact ? 8 : 14 };
        var lines = raw.Replace("\r\n", "\n").Split('\n');
        var i = 0;
        while (i < lines.Length)
        {
            var t = lines[i].Trim();
            if (string.IsNullOrEmpty(t)) { i++; continue; }

            if (t.StartsWith("#"))
            {
                var level = t.TakeWhile(c => c == '#').Count();
                var text = t[level..].Trim().Replace("**", "");
                panel.Children.Add(new TextBlock
                {
                    Text = text,
                    FontSize = compact ? (level == 1 ? 15.5 : 14) : (level == 1 ? 21 : level == 2 ? 17.5 : 15),
                    FontWeight = FontWeights.Bold,
                    Foreground = ArgoPalette.Ink,
                    TextWrapping = TextWrapping.Wrap,
                    Margin = new Thickness(0, compact ? 3 : 8, 0, 0)
                });
                i++;
                continue;
            }

            if (t.Contains('|') && i + 1 < lines.Length && lines[i + 1].Contains("---"))
            {
                var table = new StackPanel { Spacing = 0 };
                var headers = t.Trim('|').Split('|').Select(c => c.Trim().Replace("**", "")).ToList();
                table.Children.Add(BuildTableRow(headers, isHeader: true, compact));
                i += 2;
                while (i < lines.Length && lines[i].Trim().Contains('|'))
                {
                    var cols = lines[i].Trim().Trim('|').Split('|').Select(c => c.Trim().Replace("**", "")).ToList();
                    table.Children.Add(BuildTableRow(cols, isHeader: false, compact));
                    i++;
                }
                panel.Children.Add(table);
                continue;
            }

            var clean = t.Replace("**", "").Replace("`", "");
            panel.Children.Add(new TextBlock
            {
                Text = clean,
                FontSize = compact ? 13 : 14.5,
                LineHeight = compact ? 20 : 24,
                Foreground = ArgoPalette.Ink,
                TextWrapping = TextWrapping.Wrap,
                IsTextSelectionEnabled = true
            });
            i++;
        }
        return panel;
    }

    private static Border BuildTableRow(List<string> cols, bool isHeader, bool compact)
    {
        var grid = new Grid { ColumnSpacing = 12, Padding = new Thickness(0, compact ? 6 : 9, 0, compact ? 6 : 9) };
        for (var c = 0; c < cols.Count; c++)
        {
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            var tb = new TextBlock
            {
                Text = cols[c],
                FontSize = compact ? 12 : 13.5,
                FontWeight = isHeader ? FontWeights.SemiBold : FontWeights.Normal,
                Foreground = isHeader ? ArgoPalette.Secondary : ArgoPalette.Ink,
                TextWrapping = TextWrapping.Wrap
            };
            Grid.SetColumn(tb, c);
            grid.Children.Add(tb);
        }
        return new Border
        {
            BorderBrush = isHeader ? ArgoPalette.Border : ArgoPalette.Line,
            BorderThickness = new Thickness(0, 0, 0, 1),
            Child = grid
        };
    }

    private Border BuildInspectorPane(AppLanguage lang, SuperAgentTicket? selected)
    {
        if (!_feedInstructionsLoaded)
        {
            _feedInstructionsDraft = _profile?.FeedInstructions ?? "";
            _feedInstructionsLoaded = true;
        }

        var boatState = ComputeStarboatState(selected);
        var layout = new Grid { Background = ArgoPalette.Paper };
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        layout.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

        // 1. Top "航海图" Header + Argo Starboat + Current Route Card
        var headerStack = new StackPanel { Spacing = 10, Padding = new Thickness(14, 12, 14, 10) };
        var topRow = new Grid();
        var titleRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10, VerticalAlignment = VerticalAlignment.Center };
        titleRow.Children.Add(new ArgoStarboatMark(boatState, 40));
        var nameCol = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        nameCol.Children.Add(new TextBlock { Text = $"{_profile!.Name} · {lang.T("航海图", "Nautical Chart")}", FontSize = 14, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink });
        nameCol.Children.Add(new TextBlock { Text = _health?.Ok == true ? lang.T("DSH 已连接", "DSH Connected") : lang.T("DSH 未连接", "DSH Offline"), FontSize = 11, Foreground = ArgoPalette.Secondary });
        titleRow.Children.Add(nameCol);
        topRow.Children.Add(titleRow);

        var close = new Button { Content = "×", HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Background = new SolidColorBrush(Colors.Transparent), BorderThickness = new Thickness(0) };
        close.Click += (_, _) => { _showInspector = false; Render(); };
        topRow.Children.Add(close);
        headerStack.Children.Add(topRow);

        // Current Route / Task Status Card
        var routeCard = new Border
        {
            Background = ArgoPalette.Surface,
            BorderBrush = boatState == ArgoStarboatState.NeedsAttention ? new SolidColorBrush(ArgoStarboatMark.AmberDockColor) : ArgoPalette.Line,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(10),
            Padding = new Thickness(10, 8, 10, 8),
            Child = new StackPanel
            {
                Spacing = 3,
                Children =
                {
                    new TextBlock { Text = $"{lang.T("当前航线", "Current Route")} · {(selected is not null ? selected.StageLabel(lang) : lang.T("待命", "Standing by"))}", FontSize = 11, Foreground = boatState == ArgoStarboatState.NeedsAttention ? new SolidColorBrush(ArgoStarboatMark.AmberDockColor) : ArgoPalette.Muted },
                    new TextBlock { Text = selected?.Title ?? "Main chat", FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, TextTrimming = TextTrimming.CharacterEllipsis },
                    new TextBlock
                    {
                        Text = selected is not null
                            ? lang.T($"步骤 {selected.ToolSteps.Count(s => s.Status == "completed")}/{selected.ToolSteps.Count} 已确认 · 产物 {selected.Artifacts.Count(a => a.IsOutput)} 份", $"{selected.ToolSteps.Count(s => s.Status == "completed")}/{selected.ToolSteps.Count} steps · {selected.Artifacts.Count(a => a.IsOutput)} outputs")
                            : lang.T("等待下达新任务", "Ready for a new task"),
                        FontSize = 11,
                        Foreground = ArgoPalette.Secondary
                    }
                }
            }
        };
        headerStack.Children.Add(routeCard);
        Grid.SetRow(headerStack, 0);
        layout.Children.Add(headerStack);

        // 2. Primary Dual Section Switcher ("航程 · 进度与结果" | "船舱 · 目标、记忆、审批") + Sub-Entries
        var navStack = new StackPanel { Spacing = 8, Padding = new Thickness(14, 0, 14, 10) };
        var primaryGrid = new Grid { ColumnSpacing = 8 };
        primaryGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        primaryGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

        Button MakePrimaryBtn(int idx, string title, string subtitle)
        {
            var active = _inspectorSection == idx;
            var b = new Button
            {
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Left,
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(10, 7, 10, 7),
                Background = active ? new SolidColorBrush(ArgoStarboatMark.DeepSeaColor) : ArgoPalette.Soft,
                BorderBrush = active ? new SolidColorBrush(ArgoStarboatMark.CyanColor) : ArgoPalette.Line,
                BorderThickness = new Thickness(1),
                Content = new StackPanel
                {
                    Spacing = 1,
                    Children =
                    {
                        new TextBlock { Text = title, FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = active ? new SolidColorBrush(Colors.White) : ArgoPalette.Ink },
                        new TextBlock { Text = subtitle, FontSize = 10, Foreground = active ? new SolidColorBrush(ArgoStarboatMark.CyanColor) : ArgoPalette.Muted, TextTrimming = TextTrimming.CharacterEllipsis }
                    }
                }
            };
            b.Click += (_, _) => { _inspectorSection = idx; Render(); };
            return b;
        }

        var voyageBtn = MakePrimaryBtn(0, lang.T("航程", "Voyage"), lang.T("进度与结果", "Progress & Feed"));
        var cabinBtn = MakePrimaryBtn(1, lang.T("船舱", "Cabin"), lang.T("目标、记忆、审批", "Goals, Memory, Approvals"));
        Grid.SetColumn(voyageBtn, 0);
        Grid.SetColumn(cabinBtn, 1);
        primaryGrid.Children.Add(voyageBtn);
        primaryGrid.Children.Add(cabinBtn);
        navStack.Children.Add(primaryGrid);

        var subRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        if (_inspectorSection == 0)
        {
            foreach (var (idx, label) in new[] { (0, lang.T("活动记录", "Activity")), (1, lang.T("动态与建议", "Feed & Ideas")) })
            {
                var active = _voyageSubTab == idx;
                var b = new Button
                {
                    Content = label,
                    FontSize = 11.5,
                    CornerRadius = new CornerRadius(12),
                    Padding = new Thickness(10, 4, 10, 4),
                    Background = active ? new SolidColorBrush(global::Windows.UI.Color.FromArgb(60, 0x7C, 0xD9, 0xED)) : ArgoPalette.Soft,
                    Foreground = active ? new SolidColorBrush(ArgoStarboatMark.DeepSeaColor) : ArgoPalette.Secondary
                };
                b.Click += (_, _) => { _voyageSubTab = idx; Render(); };
                subRow.Children.Add(b);
            }
        }
        else
        {
            foreach (var (idx, label) in new[] { (0, lang.T("目标", "Goals")), (1, lang.T("审批", "Approvals")), (2, lang.T("身份与记忆", "Identity")), (3, lang.T("信箱", "Inbox")) })
            {
                var active = _cabinSubTab == idx;
                var b = new Button
                {
                    Content = label,
                    FontSize = 11.5,
                    CornerRadius = new CornerRadius(12),
                    Padding = new Thickness(10, 4, 10, 4),
                    Background = active ? new SolidColorBrush(global::Windows.UI.Color.FromArgb(60, 0x7C, 0xD9, 0xED)) : ArgoPalette.Soft,
                    Foreground = active ? new SolidColorBrush(ArgoStarboatMark.DeepSeaColor) : ArgoPalette.Secondary
                };
                b.Click += (_, _) => { _cabinSubTab = idx; Render(); };
                subRow.Children.Add(b);
            }
        }
        navStack.Children.Add(subRow);
        Grid.SetRow(navStack, 1);
        layout.Children.Add(new Border { BorderBrush = ArgoPalette.Line, BorderThickness = new Thickness(0, 0, 0, 1), Child = navStack });

        // 3. Section Body
        var body = new StackPanel { Spacing = 10, Padding = new Thickness(14) };
        if (_inspectorSection == 0 && _voyageSubTab == 0)
        {
            // Activity
            if (_profile.Activities.Count == 0)
            {
                body.Children.Add(new TextBlock { Text = lang.T("暂无活动记录。", "No activities yet."), FontSize = 12, Foreground = ArgoPalette.Muted });
            }
            foreach (var a in _profile.Activities)
            {
                body.Children.Add(new Border
                {
                    Background = ArgoPalette.Surface,
                    BorderBrush = ArgoPalette.Line,
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(9),
                    Padding = new Thickness(10),
                    Child = new StackPanel
                    {
                        Spacing = 2,
                        Children =
                        {
                            new TextBlock { Text = a.Title, FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap },
                            new TextBlock { Text = a.Subtitle, FontSize = 11.5, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap }
                        }
                    }
                });
            }
        }
        else if (_inspectorSection == 0 && _voyageSubTab == 1)
        {
            // Feed & Ideas (real DSH generated, zero fake cards)
            body.Children.Add(new TextBlock { Text = lang.T("Feed instructions（作用于未来生成）", "Feed instructions"), FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
            var instBox = new TextBox
            {
                Text = _feedInstructionsDraft,
                PlaceholderText = lang.T("设定未来动态与建议的关注重点…", "Guide future Feed & Ideas posts…"),
                AcceptsReturn = true,
                TextWrapping = TextWrapping.Wrap,
                MinHeight = 56
            };
            instBox.TextChanged += (_, _) => _feedInstructionsDraft = instBox.Text;
            body.Children.Add(instBox);

            var feedActions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
            var saveInstBtn = new Button { Content = lang.T("保存指令", "Save"), FontSize = 11.5 };
            saveInstBtn.Click += async (_, _) =>
            {
                if (_supervisor.Client is null) return;
                await _supervisor.Client.SaveFeedInstructionsAsync(_feedInstructionsDraft);
                await ConnectAndRefreshAsync();
            };
            var genBtn = ArgoUI.CreatePrimaryButton(_feedGenerating ? lang.T("DSH 生成中…", "Generating…") : lang.T("基于真实空间生成建议", "Generate via DSH"));
            genBtn.IsEnabled = !_feedGenerating;
            genBtn.Click += async (_, _) =>
            {
                if (_supervisor.Client is null) return;
                _feedGenerating = true;
                _feedError = null;
                Render();
                try
                {
                    await _supervisor.Client.SaveFeedInstructionsAsync(_feedInstructionsDraft);
                    var res = await _supervisor.Client.GenerateFeedAndIdeasAsync(_store.ActiveSpaceId, _store.CurrentUserId, _store.Language);
                    if (res.Generated == 0)
                        _feedError = lang.T("DSH 本次未返回结构化建议卡片，请调整指令后重试。", "DSH returned no structured cards.");
                }
                catch (Exception ex)
                {
                    _feedError = ex.Message;
                }
                finally
                {
                    _feedGenerating = false;
                    await ConnectAndRefreshAsync();
                }
            };
            feedActions.Children.Add(saveInstBtn);
            feedActions.Children.Add(genBtn);
            body.Children.Add(feedActions);

            if (!string.IsNullOrEmpty(_feedError))
            {
                body.Children.Add(new TextBlock { Text = _feedError, FontSize = 11.5, Foreground = new SolidColorBrush(Colors.OrangeRed), TextWrapping = TextWrapping.Wrap });
            }

            var items = (_profile.FeedItems ?? []).Where(i => i.Feedback != "not_interested").ToList();
            if (items.Count == 0)
            {
                body.Children.Add(new TextBlock
                {
                    Text = lang.T("暂无已生成的 Feed 或 Ideas。点击上方按钮后将调用真实 DSH 结合 SOUL、MEMORY、Goals 与工作区文档生成。", "No Feed or Ideas yet. Click above to generate via real DSH."),
                    FontSize = 12,
                    Foreground = ArgoPalette.Muted,
                    TextWrapping = TextWrapping.Wrap
                });
            }
            foreach (var fi in items)
            {
                var cardStack = new StackPanel { Spacing = 6 };
                cardStack.Children.Add(new TextBlock { Text = $"{fi.Kind.ToUpperInvariant()} · {fi.Category}", FontSize = 10.5, Foreground = ArgoPalette.Muted });
                cardStack.Children.Add(new TextBlock { Text = fi.Title, FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap });
                cardStack.Children.Add(new TextBlock { Text = fi.Summary, FontSize = 12, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap });

                var btnRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
                var likeBtn = new Button { Content = fi.Liked ? "♥ Liked" : "♡ Like", FontSize = 11, Padding = new Thickness(7, 3, 7, 3) };
                likeBtn.Click += async (_, _) => { if (_supervisor.Client is not null) { await _supervisor.Client.ToggleFeedLikeAsync(fi.Id); await ConnectAndRefreshAsync(); } };
                btnRow.Children.Add(likeBtn);

                var discussBtn = new Button { Content = "Discuss", FontSize = 11, Padding = new Thickness(7, 3, 7, 3) };
                discussBtn.Click += (_, _) =>
                {
                    _composerDraft = lang.T($"围绕《{fi.Title}》（{fi.Summary}）进一步讨论：", $"Let's discuss \"{fi.Title}\" ({fi.Summary}): ");
                    _showInspector = false;
                    Render();
                };
                btnRow.Children.Add(discussBtn);

                if (!string.IsNullOrWhiteSpace(fi.EffectivePrompt))
                {
                    var runBtn = ArgoUI.CreatePrimaryButton("Let's do it");
                    runBtn.FontSize = 11;
                    runBtn.Padding = new Thickness(8, 3, 8, 3);
                    runBtn.Click += async (_, _) =>
                    {
                        if (_supervisor.Client is null) return;
                        _showInspector = false;
                        var created = await _supervisor.Client.CreateTicketAsync(_store.ActiveSpaceId, _store.CurrentUserId, fi.EffectivePrompt!, null, _store.Language);
                        if (created.Ticket is not null)
                        {
                            _selectedTicketId = created.Ticket.Id;
                            _selectedArtifactPath = null;
                            _showCanvas = true;
                            await ConnectAndRefreshAsync();
                            if (created.Run is not null) _ = StreamRunAsync(created.Run.RunId);
                        }
                    };
                    btnRow.Children.Add(runBtn);
                }

                var moreBtn = new Button { Content = "⋯", FontSize = 11, Padding = new Thickness(6, 3, 6, 3) };
                var fbFlyout = new MenuFlyout();
                var m1 = new MenuFlyoutItem { Text = "More like this" };
                m1.Click += async (_, _) => { if (_supervisor.Client is not null) { await _supervisor.Client.SetFeedFeedbackAsync(fi.Id, "more_like_this"); await ConnectAndRefreshAsync(); } };
                var m2 = new MenuFlyoutItem { Text = "Not interested" };
                m2.Click += async (_, _) => { if (_supervisor.Client is not null) { await _supervisor.Client.SetFeedFeedbackAsync(fi.Id, "not_interested"); await ConnectAndRefreshAsync(); } };
                fbFlyout.Items.Add(m1);
                fbFlyout.Items.Add(m2);
                moreBtn.Flyout = fbFlyout;
                btnRow.Children.Add(moreBtn);

                cardStack.Children.Add(btnRow);
                body.Children.Add(new Border { Background = ArgoPalette.Surface, BorderBrush = ArgoPalette.Line, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(10), Padding = new Thickness(10), Child = cardStack });
            }
        }
        else if (_inspectorSection == 1 && _cabinSubTab == 0)
        {
            // Goals
            foreach (var g in _profile.Goals ?? [])
            {
                var gp = new StackPanel { Spacing = 4 };
                gp.Children.Add(new TextBlock { Text = $"{g.Title} ({g.Category})", FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap });
                if (!string.IsNullOrEmpty(g.Description))
                    gp.Children.Add(new TextBlock { Text = g.Description, FontSize = 12, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap });
                foreach (var d in g.LinkedDocs)
                    gp.Children.Add(new TextBlock { Text = $"• {d.Name} [{d.Status}]", FontSize = 11.5, Foreground = ArgoPalette.Accent });
                body.Children.Add(new Border { Background = ArgoPalette.Surface, BorderBrush = ArgoPalette.Line, BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(9), Padding = new Thickness(10), Child = gp });
            }
        }
        else if (_inspectorSection == 1 && _cabinSubTab == 1)
        {
            // Approvals
            foreach (var ap in _profile.Approvals)
            {
                var isDenied = ap.Scope == "denied";
                var exp = new Expander
                {
                    HorizontalAlignment = HorizontalAlignment.Stretch,
                    Header = new StackPanel
                    {
                        Spacing = 2,
                        Children =
                        {
                            new TextBlock { Text = (ap.Action is not null && ap.Target is not null) ? $"{ap.Action} · {ap.Target}" : ap.Title, FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = isDenied ? new SolidColorBrush(Colors.OrangeRed) : ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap },
                            new TextBlock { Text = $"{ap.Purpose ?? ap.Detail} ({ap.Scope})", FontSize = 11.5, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap }
                        }
                    },
                    Content = new TextBlock { Text = ap.TechnicalDetail ?? ap.Detail, FontSize = 11, FontFamily = new FontFamily("Consolas"), Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap }
                };
                body.Children.Add(exp);
            }
        }
        else if (_inspectorSection == 1 && _cabinSubTab == 2)
        {
            // Identity (SOUL & MEMORY in Argo Deep Sea + Warm Gold / Cyan nautical cards)
            var soulCard = new Border
            {
                Background = new SolidColorBrush(ArgoStarboatMark.DeepSeaColor),
                BorderBrush = new SolidColorBrush(ArgoStarboatMark.WarmGoldColor),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(12),
                Child = new StackPanel
                {
                    Spacing = 4,
                    Children =
                    {
                        new TextBlock { Text = "SOUL · 航行准则", FontSize = 13, FontWeight = FontWeights.Bold, Foreground = new SolidColorBrush(ArgoStarboatMark.WarmGoldColor) },
                        new TextBlock { Text = _profile.Soul.Content, FontSize = 11.5, Foreground = new SolidColorBrush(ArgoStarboatMark.SailWhiteColor), TextWrapping = TextWrapping.Wrap, IsTextSelectionEnabled = true }
                    }
                }
            };
            var memCard = new Border
            {
                Background = new SolidColorBrush(ArgoStarboatMark.DeepSeaColor),
                BorderBrush = new SolidColorBrush(ArgoStarboatMark.CyanColor),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(12),
                Child = new StackPanel
                {
                    Spacing = 4,
                    Children =
                    {
                        new TextBlock { Text = "MEMORY · 航海日志", FontSize = 13, FontWeight = FontWeights.Bold, Foreground = new SolidColorBrush(ArgoStarboatMark.CyanColor) },
                        new TextBlock { Text = _profile.Memory.Content, FontSize = 11.5, Foreground = new SolidColorBrush(ArgoStarboatMark.SailWhiteColor), TextWrapping = TextWrapping.Wrap, IsTextSelectionEnabled = true }
                    }
                }
            };
            body.Children.Add(soulCard);
            body.Children.Add(memCard);
        }
        else
        {
            // Honest Inbox
            body.Children.Add(new TextBlock
            {
                Text = lang.T("当前未配置助手外部邮箱，外部邮件收发能力尚未接入与验证。", "No external assistant mailbox configured. External send/receive is not verified."),
                FontSize = 12.5,
                Foreground = ArgoPalette.Secondary,
                TextWrapping = TextWrapping.Wrap
            });
        }

        var sc = new ScrollViewer { Content = body };
        Grid.SetRow(sc, 2);
        layout.Children.Add(sc);
        return new Border { BorderBrush = ArgoPalette.Line, BorderThickness = new Thickness(1, 0, 0, 0), Child = layout };
    }

    private async Task StreamRunAsync(string runId)
    {
        if (_supervisor.Client is null) return;
        try
        {
            await foreach (var ev in _supervisor.Client.StreamRunEventsAsync(runId))
            {
                if (ev.Type is "completed" or "stopped" or "failed" or "tool" or "artifacts_update" or "todo_update")
                {
                    await ConnectAndRefreshAsync();
                }
            }
        }
        catch { }
        await ConnectAndRefreshAsync();
    }
}

using Argo.Core;
using Microsoft.UI;
using Microsoft.UI.Input;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Shapes;
using Windows.System;
using Windows.UI.Core;

namespace Argo.Windows.Views;

/// <summary>
/// Primary Super-Agent Workbench for WinUI 3 — 1:1 aligned with macOS SuperAgentChatView.swift:
/// - Left (~210px, collapsible): Search + Main chat + Side chats (+)
/// - Center (spacious): Floating top-center Argo "星舟" status pill + calm conversational stream
///   (identical empty state + clickable suggestions when empty; zero empty bubbles / zero "0 steps")
///   + bottom rounded pill composer (+ attach docs, Enter send, Shift+Enter newline, IME-safe, blank disabled)
/// - Right (contextual, hidden by default when no file opened): Artifact Canvas or Nautical Chart Inspector.
///   Never displays MANIFEST.md as a deliverable.
/// </summary>
public sealed class SuperAgentWorkbenchControl : UserControl
{
    private enum RightDrawerMode
    {
        Hidden,
        Inspector,
        Artifact,
        Soul,
        Memory
    }

    private readonly ArgoStore _store;
    private readonly Action<string> _onTurnIntoWork;
    private readonly Action<bool, bool>? _onDshStatusChanged;
    private readonly Action? _onOpenSettings;
    private readonly DshRuntimeSupervisor _supervisor = DshRuntimeSupervisor.Shared;
    private readonly WorkbenchDraftStore _drafts = new();
    private readonly WorkbenchFailureStore _failures = new();

    private SuperAgentOverviewResponse? _overview;
    private AgentProfileState? _profile;
    private DshHealthResponse? _health;
    private bool _connecting = true;
    private string? _connectionError;

    private string? _selectedTicketId;
    private bool _creatingNewSideChat;
    private bool _userShowChatList = true;
    private string _chatSearchQuery = "";

    private RightDrawerMode _rightDrawer = RightDrawerMode.Hidden;
    private bool _canvasFullscreen;
    private int _canvasMode; // 0 = Preview, 1 = Edit, 2 = Mandate
    private string? _selectedArtifactSessionId;
    private string? _selectedArtifactPath;
    private string? _selectedArtifactContent;
    private bool _artifactLoading;
    private string? _artifactError;
    private string _editingText = "";
    private string? _saveToast;

    private bool _showSteps;
    private int _inspectorSection;
    private int _voyageSubTab;
    private int _cabinSubTab;
    private string _feedInstructionsDraft = "";
    private bool _feedInstructionsLoaded;
    private bool _feedGenerating;
    private string? _feedError;

    private double _lastContentWidth = 1140;
    private bool _imeComposing;
    private readonly Grid _root = new();

    public SuperAgentWorkbenchControl(
        ArgoStore store,
        Action<string> onTurnIntoWork,
        Action<bool, bool>? onDshStatusChanged = null,
        Action? onOpenSettings = null)
    {
        _store = store;
        _onTurnIntoWork = onTurnIntoWork;
        _onDshStatusChanged = onDshStatusChanged;
        _onOpenSettings = onOpenSettings;
        Content = _root;
        SizeChanged += (_, e) =>
        {
            if (Math.Abs(e.NewSize.Width - _lastContentWidth) > 24)
            {
                _lastContentWidth = e.NewSize.Width;
                Render();
            }
        };
        Render();
        _ = ConnectAndRefreshAsync();
    }

    public void RefreshThemeAndLanguage() => Render();

    public Task ReconnectRuntimeAsync() => ConnectAndRefreshAsync();

    private SuperAgentTicket? MainChatTicket =>
        _overview?.Tickets.FirstOrDefault(t => t.IsMainChat);

    private List<SuperAgentTicket> SideChatTickets =>
        _overview?.Tickets.Where(t => !t.IsMainChat).ToList() ?? [];

    private SuperAgentTicket? ActiveTicket
    {
        get
        {
            if (_creatingNewSideChat || _overview is null) return null;
            if (!string.IsNullOrEmpty(_selectedTicketId))
            {
                var found = _overview.Tickets.FirstOrDefault(t => t.Id == _selectedTicketId);
                if (found is not null) return found;
            }
            return MainChatTicket ?? _overview.Tickets.FirstOrDefault();
        }
    }

    private static ArgoStarboatState ComputeStarboatState(SuperAgentTicket? ticket)
    {
        if (ticket is null) return ArgoStarboatState.Idle;
        if (ticket.Stage == "working") return ArgoStarboatState.Working;
        if (ticket.NeedsAttention || ticket.Outcome == "stopped_by_person" || ticket.Stage == "blocked")
            return ArgoStarboatState.NeedsAttention;
        if (ticket.Stage == "ended" && ticket.Outcome == "completed")
            return ArgoStarboatState.Completed;
        return ArgoStarboatState.Idle;
    }

    private async Task ConnectAndRefreshAsync()
    {
        _connecting = _health?.Ok != true;
        _connectionError = null;
        _onDshStatusChanged?.Invoke(_health?.Ok == true, _connecting);
        DispatcherQueue.TryEnqueue(Render);

        var connected = await _supervisor.EnsureStartedAsync();
        if (connected is not null)
        {
            _health = connected.Value.Health;
            _overview = await connected.Value.Client.GetOverviewAsync(_store.ActiveSpaceId);
            try { _profile = await connected.Value.Client.GetAgentProfileAsync(); } catch { }

            if (!_creatingNewSideChat && string.IsNullOrEmpty(_selectedTicketId))
            {
                _selectedTicketId = MainChatTicket?.Id ?? _overview.Tickets.FirstOrDefault()?.Id;
            }

            // Refresh currently open artifact if still viewing one for this session
            var active = ActiveTicket;
            if (_rightDrawer == RightDrawerMode.Artifact && active is not null)
            {
                if (_selectedArtifactSessionId != active.ArgoSessionId)
                {
                    var pref = WorkbenchLayoutHelper.PreferredDeliverable(active);
                    if (pref is not null)
                    {
                        await LoadArtifactAsync(active, pref.Path);
                    }
                    else
                    {
                        _rightDrawer = RightDrawerMode.Hidden;
                        _selectedArtifactPath = null;
                        _selectedArtifactContent = null;
                    }
                }
                else if (!string.IsNullOrEmpty(_selectedArtifactPath))
                {
                    await LoadArtifactAsync(active, _selectedArtifactPath);
                }
            }
        }
        else
        {
            _health = null;
            _connectionError = _supervisor.LastError;
        }

        _connecting = false;
        _onDshStatusChanged?.Invoke(_health?.Ok == true, false);
        DispatcherQueue.TryEnqueue(Render);
    }

    private async Task LoadArtifactAsync(SuperAgentTicket ticket, string relPath)
    {
        if (_supervisor.Client is null) return;
        _selectedArtifactSessionId = ticket.ArgoSessionId;
        _selectedArtifactPath = relPath;
        _artifactLoading = true;
        _artifactError = null;
        DispatcherQueue.TryEnqueue(Render);

        try
        {
            var art = await _supervisor.Client.ReadArtifactAsync(ticket.ArgoSessionId, relPath);
            if (_selectedArtifactSessionId == ticket.ArgoSessionId && _selectedArtifactPath == relPath)
            {
                _selectedArtifactContent = art.Content;
                _editingText = art.Content;
            }
        }
        catch (Exception ex)
        {
            _artifactError = ex.Message;
        }
        finally
        {
            _artifactLoading = false;
            DispatcherQueue.TryEnqueue(Render);
        }
    }

    private void Render()
    {
        var lang = _store.Language;
        _root.Children.Clear();
        _root.ColumnDefinitions.Clear();
        _root.RowDefinitions.Clear();
        _root.Background = ArgoPalette.Paper;

        // Fault / Connecting State (real runtime status + recovery)
        if (_health?.Ok != true || _overview is null)
        {
            var box = new StackPanel
            {
                Spacing = 12,
                MaxWidth = 480,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            };
            if (_connecting)
            {
                box.Children.Add(new ProgressRing { IsActive = true, Width = 28, Height = 28, HorizontalAlignment = HorizontalAlignment.Center });
                box.Children.Add(new TextBlock
                {
                    Text = lang.T("正在启动本机 DSH 运行时…", "Starting local DSH runtime…"),
                    FontSize = 16,
                    FontWeight = FontWeights.SemiBold,
                    Foreground = ArgoPalette.Ink,
                    HorizontalAlignment = HorizontalAlignment.Center
                });
                box.Children.Add(new TextBlock
                {
                    Text = lang.T("首次冷启动便携运行时可能需要 30–60 秒，请稍候。", "First cold start of the bundled runtime may take 30–60 seconds."),
                    FontSize = 13,
                    Foreground = ArgoPalette.Secondary,
                    TextWrapping = TextWrapping.Wrap,
                    HorizontalAlignment = HorizontalAlignment.Center
                });
            }
            else
            {
                box.Children.Add(new TextBlock
                {
                    Text = lang.T("连接本地 DSH Super-Agent 运行时失败", "Failed to Connect DSH Super-Agent Runtime"),
                    FontSize = 16,
                    FontWeight = FontWeights.SemiBold,
                    Foreground = ArgoPalette.Ink
                });
                box.Children.Add(new TextBlock
                {
                    Text = _connectionError ?? lang.T("打包内置 runtime 或运行 `cd runtime && npm start` 后点击重新连接。", "Bundle runtime/ or run `cd runtime && npm start` then reconnect."),
                    FontSize = 13,
                    Foreground = ArgoPalette.Secondary,
                    TextWrapping = TextWrapping.Wrap
                });
                var retry = ArgoUI.CreatePrimaryButton(lang.T("重新连接", "Reconnect"));
                AutomationProperties.SetAutomationId(retry, "runtime.reconnect");
                retry.Click += (_, _) => _ = ConnectAndRefreshAsync();
                box.Children.Add(retry);
            }
            _root.Children.Add(new Border
            {
                Background = ArgoPalette.Paper,
                BorderBrush = ArgoPalette.Line,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(14),
                Padding = new Thickness(24),
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                Child = box
            });
            return;
        }

        var active = ActiveTicket;
        var showRightPane = _rightDrawer != RightDrawerMode.Hidden;
        var isInspector = _rightDrawer == RightDrawerMode.Inspector;
        var metrics = WorkbenchLayoutHelper.ComputePaneMetrics(
            _lastContentWidth,
            _userShowChatList,
            showRightPane,
            isInspector);

        var showChatList = metrics.EffectiveShowChatList && !_canvasFullscreen;
        var showCenter = !_canvasFullscreen || !showRightPane;

        var colIdx = 0;

        // Column 0: Left Collapsible Chat List (~210px)
        if (showChatList)
        {
            _root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(metrics.ChatListWidth) });
            var chatList = SuperAgentChatListPane.Build(
                lang: lang,
                width: metrics.ChatListWidth,
                searchQuery: _chatSearchQuery,
                mainTicket: MainChatTicket,
                sideTickets: SideChatTickets,
                selectedTicketId: active?.Id,
                creatingNewSideChat: _creatingNewSideChat,
                acceptMode: _overview.Policy.AcceptMode,
                onSearchChanged: q => { _chatSearchQuery = q; Render(); },
                onSelectTicket: id => SelectTicket(id),
                onStartNewSideChat: StartNewSideChat,
                onDeleteSideChat: id => _ = DeleteSideChatAsync(id),
                onChangePolicy: mode => _ = ChangePolicyAsync(mode));
            Grid.SetColumn(chatList, colIdx++);
            _root.Children.Add(chatList);
        }

        // Column 1: Center Chat Canvas
        if (showCenter)
        {
            _root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star), MinWidth = 300 });
            var center = BuildCenterChatCanvas(lang, active, showChatList);
            Grid.SetColumn(center, colIdx++);
            _root.Children.Add(center);
        }

        // Column 2: Right Contextual Pane (Inspector OR Document Canvas)
        if (showRightPane)
        {
            if (_canvasFullscreen)
            {
                _root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            }
            else if (isInspector)
            {
                _root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(metrics.RightPaneWidth) });
            }
            else
            {
                _root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(metrics.RightPaneWidth), MinWidth = 340 });
            }

            UIElement? rightPane = BuildRightPane(lang, active, metrics.RightPaneWidth);
            if (rightPane is not null)
            {
                Grid.SetColumn((FrameworkElement)rightPane, colIdx);
                _root.Children.Add(rightPane);
            }
        }
    }

    private Grid BuildCenterChatCanvas(AppLanguage lang, SuperAgentTicket? active, bool chatListVisible)
    {
        var layout = new Grid { Background = ArgoPalette.Paper };
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Floating top bar (≡ | Starboat | Preview pill)
        layout.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // Scrollable stream
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Attached chips + Pill composer

        // 1. Top Overlay Header: Left [≡ / ≡ Chats] | Center [Argo 星舟] | Right [右侧预览 (N)]
        var header = new Grid { Padding = new Thickness(14, 10, 14, 8) };
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

        var toggleRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 5, VerticalAlignment = VerticalAlignment.Center };
        toggleRow.Children.Add(ArgoUI.Icon("\uE700", 12, ArgoPalette.Secondary));
        if (!chatListVisible)
        {
            toggleRow.Children.Add(new TextBlock { Text = "Chats", FontSize = 12, FontWeight = FontWeights.Medium, Foreground = ArgoPalette.Secondary });
        }
        var toggleListBtn = new Button
        {
            Content = toggleRow,
            HorizontalAlignment = HorizontalAlignment.Left,
            VerticalAlignment = VerticalAlignment.Center,
            Background = ArgoPalette.Soft,
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(14),
            Padding = new Thickness(10, 5, 10, 5)
        };
        AutomationProperties.SetAutomationId(toggleListBtn, "chat.toggleList");
        ToolTipService.SetToolTip(toggleListBtn, lang.T("展开/收起会话列表", "Toggle chat list"));
        toggleListBtn.Click += (_, _) =>
        {
            _userShowChatList = !_userShowChatList;
            if (_userShowChatList && _rightDrawer != RightDrawerMode.Hidden && _lastContentWidth < 1100)
            {
                // Make room on compact viewports if user explicitly asks for chat list
                _rightDrawer = RightDrawerMode.Hidden;
                _canvasFullscreen = false;
            }
            Render();
        };
        Grid.SetColumn(toggleListBtn, 0);
        header.Children.Add(toggleListBtn);

        // Center Floating Argo "星舟" Companion Pill
        var boatState = ComputeStarboatState(active);
        var boatStatusText = boatState switch
        {
            ArgoStarboatState.Working => lang.T("航行处理中", "Sailing"),
            ArgoStarboatState.Completed => lang.T("已靠岸完成", "Completed"),
            ArgoStarboatState.NeedsAttention => active?.Outcome == "stopped_by_person"
                ? lang.T("停泊 · 已中断", "Docked · Interrupted")
                : lang.T("停泊 · 待确认", "Docked · Attention"),
            _ => lang.T("待机", "Ready")
        };

        var starboatRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 9, VerticalAlignment = VerticalAlignment.Center };
        starboatRow.Children.Add(new ArgoStarboatMark(boatState, 34));
        var nameCol = new StackPanel { Spacing = 1, VerticalAlignment = VerticalAlignment.Center };
        var titleLine = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 5 };
        titleLine.Children.Add(new TextBlock
        {
            Text = _profile?.Name ?? "Argo",
            FontSize = 13,
            FontWeight = FontWeights.SemiBold,
            Foreground = ArgoPalette.Ink
        });
        if (boatState != ArgoStarboatState.Idle)
        {
            titleLine.Children.Add(new Ellipse
            {
                Width = 6,
                Height = 6,
                Fill = boatState == ArgoStarboatState.NeedsAttention
                    ? new SolidColorBrush(ArgoStarboatMark.AmberDockColor)
                    : boatState == ArgoStarboatState.Working
                        ? new SolidColorBrush(ArgoStarboatMark.CyanColor)
                        : new SolidColorBrush(ArgoStarboatMark.WarmGoldColor),
                VerticalAlignment = VerticalAlignment.Center
            });
        }
        nameCol.Children.Add(titleLine);
        nameCol.Children.Add(new TextBlock
        {
            Text = boatStatusText,
            FontSize = 11,
            FontWeight = FontWeights.Medium,
            Foreground = boatState == ArgoStarboatState.NeedsAttention
                ? new SolidColorBrush(ArgoStarboatMark.AmberDockColor)
                : ArgoPalette.Secondary
        });
        starboatRow.Children.Add(nameCol);
        starboatRow.Children.Add(ArgoUI.Icon("\uE707", 11, ArgoPalette.Muted));

        var starboatBtn = new Button
        {
            Content = starboatRow,
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            Background = _rightDrawer == RightDrawerMode.Inspector ? ArgoPalette.Soft : ArgoPalette.Surface,
            BorderBrush = boatState == ArgoStarboatState.NeedsAttention
                ? new SolidColorBrush(ArgoStarboatMark.AmberDockColor)
                : ArgoPalette.Border,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(22),
            Padding = new Thickness(10, 4, 14, 4)
        };
        AutomationProperties.SetAutomationId(starboatBtn, "starboat.trigger");
        AutomationProperties.SetName(starboatBtn, $"{_profile?.Name ?? "Argo"} · {boatStatusText}");
        ToolTipService.SetToolTip(starboatBtn, lang.T("点击展开 Argo 航海图面板", "Click to open Argo Nautical Chart"));
        starboatBtn.Click += (_, _) =>
        {
            _canvasFullscreen = false;
            _rightDrawer = _rightDrawer == RightDrawerMode.Inspector ? RightDrawerMode.Hidden : RightDrawerMode.Inspector;
            Render();
        };
        Grid.SetColumn(starboatBtn, 1);
        header.Children.Add(starboatBtn);

        // Right Output Preview Trigger (ONLY when genuine output deliverables exist!)
        var outputs = active?.OutputArtifacts ?? [];
        if (outputs.Count > 0)
        {
            var previewBtn = new Button
            {
                Content = new StackPanel
                {
                    Orientation = Orientation.Horizontal,
                    Spacing = 5,
                    Children =
                    {
                        ArgoUI.Icon("\uE8A1", 11.5, new SolidColorBrush(ArgoStarboatMark.DeepSeaColor)),
                        new TextBlock
                        {
                            Text = lang.T($"右侧预览 ({outputs.Count})", $"Preview ({outputs.Count})"),
                            FontSize = 11.5,
                            FontWeight = FontWeights.Medium,
                            Foreground = new SolidColorBrush(ArgoStarboatMark.DeepSeaColor)
                        }
                    }
                },
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Center,
                Background = new SolidColorBrush(global::Windows.UI.Color.FromArgb(62, 0x7C, 0xD9, 0xED)),
                BorderBrush = new SolidColorBrush(ArgoStarboatMark.CyanColor),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(14),
                Padding = new Thickness(10, 5, 10, 5)
            };
            AutomationProperties.SetAutomationId(previewBtn, "canvas.open");
            previewBtn.Click += (_, _) =>
            {
                var pref = WorkbenchLayoutHelper.PreferredDeliverable(active);
                if (active is not null && pref is not null)
                    OpenArtifactPreview(active, pref.Path);
            };
            Grid.SetColumn(previewBtn, 2);
            header.Children.Add(previewBtn);
        }

        Grid.SetRow(header, 0);
        layout.Children.Add(header);

        // 2. Scrollable Conversation Stream (centered maxWidth 660, matching macOS)
        var streamContainer = new StackPanel
        {
            Spacing = 14,
            MaxWidth = 660,
            HorizontalAlignment = HorizontalAlignment.Stretch,
            Padding = new Thickness(24, 12, 24, 16)
        };

        if (active is not null && active.HasConversationContent)
        {
            // Render conversation turns
            if (active.Messages.Count > 0)
            {
                var lastAssistantId = active.Messages.LastOrDefault(m => m.Role != "user")?.Id;
                foreach (var msg in active.Messages)
                {
                    if (msg.Role == "user")
                    {
                        if (!string.IsNullOrWhiteSpace(msg.Text))
                            streamContainer.Children.Add(BuildUserBubble(msg.Text));
                    }
                    else
                    {
                        streamContainer.Children.Add(BuildAssistantBlock(
                            lang,
                            msg.Text,
                            active,
                            attachArtifacts: msg.Id == lastAssistantId));
                    }
                }
            }
            else if (!string.IsNullOrWhiteSpace(active.Prompt))
            {
                streamContainer.Children.Add(BuildUserBubble(active.Prompt));
            }

            // Quiet collapsible execution steps pill (ONLY when steps exist or actively working!)
            if (active.ToolSteps.Count > 0 || active.Stage == "working")
            {
                streamContainer.Children.Add(BuildQuietStepsPill(lang, active));
            }

            // Live streaming response (if not yet committed into active.Messages)
            var lastMsgText = active.Messages.LastOrDefault()?.Text;
            if (!string.IsNullOrWhiteSpace(active.ResponseText) && lastMsgText != active.ResponseText)
            {
                streamContainer.Children.Add(BuildAssistantBlock(lang, active.ResponseText, active, attachArtifacts: true));
            }

            // Single per-session classified error banner (no duplicate bubbles, no cross-session bleeding)
            var failure = _failures.ResolveDisplayFailure(active, creatingNewSideChat: false);
            if (failure is not null)
            {
                streamContainer.Children.Add(BuildFailureBanner(lang, failure.Error, failure.RetryPrompt ?? ""));
            }

            // Stacked dashed action pills (matching macOS)
            var actionStack = new StackPanel { Spacing = 8, Margin = new Thickness(0, 2, 0, 0) };
            if (active.Stage == "working")
            {
                actionStack.Children.Add(BuildDashedActionPill(lang.T("停止当前执行", "Stop execution"), () =>
                {
                    _ = StopTicketAsync(active.Id);
                }));
            }
            else if (active.Stage == "awaiting_review")
            {
                var signoff = BuildDashedActionPill(lang.T("签收完成本次交付", "Approve & complete"), () =>
                {
                    _ = ApproveTicketAsync(active.Id);
                });
                AutomationProperties.SetAutomationId(signoff, "chat.signoff");
                actionStack.Children.Add(signoff);
            }
            else if (active.Stage == "ended" && active.Outcome == "completed")
            {
                var approvedText = new TextBlock
                {
                    Text = lang.T("✓ 已签收", "✓ Approved"),
                    FontSize = 12.5,
                    FontWeight = FontWeights.SemiBold,
                    Foreground = ArgoPalette.Good
                };
                AutomationProperties.SetAutomationId(approvedText, "chat.approved");
                AutomationProperties.SetName(approvedText, lang.T("已签收", "Approved"));
                actionStack.Children.Add(approvedText);
            }
            if (!string.IsNullOrWhiteSpace(active.ResponseText))
            {
                actionStack.Children.Add(BuildDashedActionPill(lang.T("转为正式协作事项", "Convert to formal work item"), () =>
                {
                    _onTurnIntoWork(active.ResponseText);
                }));
            }
            if (actionStack.Children.Count > 0)
            {
                streamContainer.Children.Add(actionStack);
            }
        }
        else
        {
            // macOS-identical Empty Chat Prompt + Clickable Suggestions
            streamContainer.Children.Add(BuildEmptyChatPrompt(lang));
            var emptyFailure = _failures.ResolveDisplayFailure(activeTicket: null, creatingNewSideChat: _creatingNewSideChat);
            if (emptyFailure is not null)
            {
                streamContainer.Children.Add(BuildFailureBanner(lang, emptyFailure.Error, emptyFailure.RetryPrompt ?? ""));
            }
        }

        var scroll = new ScrollViewer
        {
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            Content = streamContainer
        };
        Grid.SetRow(scroll, 1);
        layout.Children.Add(scroll);

        // 3. Bottom Attached Chips + Rounded Capsule Composer (macOS: maxWidth 680, height 46, bottom 16)
        var composerArea = new StackPanel
        {
            Spacing = 6,
            MaxWidth = 680,
            HorizontalAlignment = HorizontalAlignment.Stretch,
            Padding = new Thickness(24, 6, 24, 16)
        };

        var attachedIds = _drafts.GetAttachments(active?.Id, _creatingNewSideChat);
        if (attachedIds.Count > 0)
        {
            var chips = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
            foreach (var docId in attachedIds)
            {
                var doc = _store.SpaceDocs.FirstOrDefault(d => d.Id == docId);
                if (doc is null) continue;
                var capturedId = docId;
                var chipRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 5 };
                chipRow.Children.Add(ArgoUI.Icon("\uE723", 10, ArgoPalette.Accent));
                chipRow.Children.Add(new TextBlock { Text = $"{doc.Name} v{doc.Version}", FontSize = 11.5, FontWeight = FontWeights.Medium, Foreground = ArgoPalette.Accent });
                var rm = new Button
                {
                    Content = "×",
                    FontSize = 11,
                    Padding = new Thickness(2, 0, 2, 0),
                    Background = new SolidColorBrush(Colors.Transparent),
                    BorderThickness = new Thickness(0),
                    Foreground = ArgoPalette.Accent
                };
                rm.Click += (_, _) =>
                {
                    _drafts.RemoveAttachment(active?.Id, _creatingNewSideChat, capturedId);
                    Render();
                };
                chipRow.Children.Add(rm);
                chips.Children.Add(new Border
                {
                    Background = ArgoPalette.AccentBg,
                    CornerRadius = new CornerRadius(12),
                    Padding = new Thickness(9, 3, 6, 3),
                    Child = chipRow
                });
            }
            composerArea.Children.Add(new ScrollViewer
            {
                HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
                VerticalScrollBarVisibility = ScrollBarVisibility.Disabled,
                Content = chips
            });
        }

        composerArea.Children.Add(BuildPillComposer(lang, active, attachedIds));
        Grid.SetRow(composerArea, 2);
        layout.Children.Add(composerArea);

        return layout;
    }

    private StackPanel BuildEmptyChatPrompt(AppLanguage lang)
    {
        var box = new StackPanel { Spacing = 10, Margin = new Thickness(0, 20, 0, 0) };
        AutomationProperties.SetAutomationId(box, "chat.emptyState");

        box.Children.Add(new TextBlock
        {
            Text = _creatingNewSideChat
                ? lang.T("新建一个并行的 Side chat", "Start a parallel Side chat")
                : lang.T("这里是你的 Main chat", "Welcome to Main chat"),
            FontSize = 17,
            FontWeight = FontWeights.SemiBold,
            Foreground = ArgoPalette.Ink
        });

        box.Children.Add(new TextBlock
        {
            Text = lang.T(
                "直接发消息即可驱动真实 DSH Super-Agent；点击顶部星舟可随时查看活动轨迹、企业建议、审批记录或编辑 SOUL / MEMORY。",
                "Send a message to run real DSH Super-Agent. Click the top Starboat button to open Activity, Ideas, Approvals, and SOUL / MEMORY."),
            FontSize = 13,
            LineHeight = 20,
            Foreground = ArgoPalette.Muted,
            TextWrapping = TextWrapping.Wrap
        });

        var suggestions = new StackPanel { Spacing = 8, Margin = new Thickness(0, 6, 0, 0) };
        var s1Prompt = lang.T(
            "整理当前项目本周进展，在 output/ 中生成 Markdown 风险周报和交互 HTML 看板。",
            "Summarize project progress and build a Markdown report and interactive HTML dashboard in output/.");
        var s1 = BuildDashedActionPill(
            lang.T("整理项目本周进展并生成交互 HTML 看板", "Summarize project progress & build HTML dashboard"),
            () => _ = SubmitPromptAsync(s1Prompt));
        AutomationProperties.SetAutomationId(s1, "chat.suggestion.1");
        suggestions.Children.Add(s1);

        var s2Prompt = lang.T(
            "检查当前空间已授权资料中的关键日期与待确认项，在 output/ 中输出正式书面说明草稿。",
            "Audit key dates and open items in authorized workspace docs and draft a formal notice in output/.");
        var s2 = BuildDashedActionPill(
            lang.T("核对资料关键日期并起草书面说明", "Audit key dates and draft formal note"),
            () => _ = SubmitPromptAsync(s2Prompt));
        AutomationProperties.SetAutomationId(s2, "chat.suggestion.2");
        suggestions.Children.Add(s2);

        box.Children.Add(suggestions);
        return box;
    }

    private Border BuildPillComposer(AppLanguage lang, SuperAgentTicket? active, List<string> attachedIds)
    {
        var rawDraft = _drafts.GetDraft(active?.Id, _creatingNewSideChat);
        var currentDraft = rawDraft.Replace("\r\n", "\n").Replace("\r", "\n").Replace("\n", "\r\n");

        var grid = new Grid { ColumnSpacing = 8 };
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        // Left '+' attach / new side chat button
        var attachBtn = new Button
        {
            Content = ArgoUI.Icon("\uE710", 13.5, ArgoPalette.Secondary),
            Width = 30,
            Height = 30,
            Padding = new Thickness(0),
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(15),
            VerticalAlignment = VerticalAlignment.Bottom,
            Margin = new Thickness(0, 0, 0, 1)
        };
        AutomationProperties.SetAutomationId(attachBtn, "chat.attach");
        ToolTipService.SetToolTip(attachBtn, lang.T("附加资料或新建 Side chat", "Attach files or start Side chat"));
        var attachFlyout = new MenuFlyout();
        var newSideItem = new MenuFlyoutItem { Text = lang.T("新建 Side chat", "New Side chat") };
        newSideItem.Click += (_, _) => StartNewSideChat();
        attachFlyout.Items.Add(newSideItem);
        var readableDocs = _store.SpaceDocs.Where(d => d.CanRead(_store.CurrentUserId)).ToList();
        if (readableDocs.Count > 0)
        {
            attachFlyout.Items.Add(new MenuFlyoutSeparator());
            foreach (var doc in readableDocs)
            {
                var capturedDoc = doc;
                var docItem = new ToggleMenuFlyoutItem
                {
                    Text = $"{doc.Name} (v{doc.Version})",
                    IsChecked = attachedIds.Contains(doc.Id)
                };
                docItem.Click += (_, _) =>
                {
                    _drafts.ToggleAttachment(active?.Id, _creatingNewSideChat, capturedDoc.Id);
                    Render();
                };
                attachFlyout.Items.Add(docItem);
            }
        }
        attachBtn.Flyout = attachFlyout;
        Grid.SetColumn(attachBtn, 0);
        grid.Children.Add(attachBtn);

        // Multi-line IME-safe TextBox: set AcceptsReturn BEFORE Text so WinUI never truncates lines after the first \r/\n.
        var inputBox = new TextBox
        {
            PlaceholderText = lang.T("Message", "Message"),
            AcceptsReturn = true,
            TextWrapping = TextWrapping.Wrap,
            MinHeight = rawDraft.Contains('\n') ? 54 : 32,
            MaxHeight = 110,
            FontSize = 14,
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            Padding = new Thickness(4, 5, 4, 5),
            Foreground = ArgoPalette.Ink,
            VerticalAlignment = VerticalAlignment.Stretch
        };
        ScrollViewer.SetVerticalScrollBarVisibility(inputBox, ScrollBarVisibility.Auto);
        inputBox.Text = currentDraft;
        AutomationProperties.SetAutomationId(inputBox, "chat.input");
        Grid.SetColumn(inputBox, 1);
        grid.Children.Add(inputBox);

        // Right circular Send or Stop button (explicit visible gray disabled brush so empty state never turns invisible)
        var isWorking = active?.Stage == "working";
        var disabledBg = ArgoPalette.IsDark ? ArgoPalette.Brush(0x3B4458) : ArgoPalette.Brush(0xCBD2DF);
        var actionBtn = new Button
        {
            Width = 30,
            Height = 30,
            Padding = new Thickness(0),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(15),
            VerticalAlignment = VerticalAlignment.Bottom,
            Margin = new Thickness(0, 0, 0, 1)
        };
        actionBtn.Resources["ButtonBackgroundDisabled"] = disabledBg;
        actionBtn.Resources["ButtonBorderBrushDisabled"] = new SolidColorBrush(Colors.Transparent);
        actionBtn.Resources["ButtonForegroundDisabled"] = new SolidColorBrush(Colors.White);
        actionBtn.Resources["ButtonBackgroundPointerOver"] = isWorking ? ArgoPalette.Bad : ArgoPalette.AccentDark;
        actionBtn.Resources["ButtonBackgroundPressed"] = isWorking ? ArgoPalette.Bad : ArgoPalette.AccentDark;

        if (isWorking && active is not null)
        {
            actionBtn.Content = ArgoUI.Icon("\uE71A", 10.5, new SolidColorBrush(Colors.White));
            actionBtn.Background = ArgoPalette.Bad;
            AutomationProperties.SetAutomationId(actionBtn, "chat.stop");
            actionBtn.Click += (_, _) => _ = StopTicketAsync(active.Id);
        }
        else
        {
            var hasText = !string.IsNullOrWhiteSpace(currentDraft);
            actionBtn.Content = ArgoUI.Icon("\uE74A", 12, new SolidColorBrush(Colors.White));
            actionBtn.Background = hasText ? ArgoPalette.Accent : disabledBg;
            actionBtn.IsEnabled = hasText;
            AutomationProperties.SetAutomationId(actionBtn, "chat.send");
            AutomationProperties.SetName(actionBtn, lang.T("发送", "Send"));
            actionBtn.Click += (_, _) => _ = SubmitPromptAsync(inputBox.Text);
        }

        inputBox.TextChanged += (_, _) =>
        {
            var normalized = inputBox.Text.Replace("\r\n", "\n").Replace("\r", "\n");
            _drafts.SetDraft(active?.Id, _creatingNewSideChat, normalized);
            if (!isWorking)
            {
                var nonEmpty = !string.IsNullOrWhiteSpace(normalized);
                actionBtn.IsEnabled = nonEmpty;
                actionBtn.Background = nonEmpty ? ArgoPalette.Accent : disabledBg;
            }
        };

        inputBox.PreviewKeyDown += (_, e) =>
        {
            // VirtualKey 229 (VK_PROCESSKEY) indicates IME composition is active
            if ((int)e.Key == 229 || (int)e.OriginalKey == 229)
            {
                _imeComposing = true;
                return;
            }
            if (e.Key == VirtualKey.Enter)
            {
                var shiftDown = InputKeyboardSource.GetKeyStateForCurrentThread(VirtualKey.Shift)
                    .HasFlag(CoreVirtualKeyStates.Down);
                if (shiftDown || _imeComposing)
                {
                    _imeComposing = false;
                    return;
                }
                e.Handled = true;
                if (!isWorking && !string.IsNullOrWhiteSpace(inputBox.Text))
                {
                    _ = SubmitPromptAsync(inputBox.Text);
                }
            }
        };
        inputBox.KeyUp += (_, e) =>
        {
            if ((int)e.Key != 229 && e.Key != VirtualKey.Enter)
            {
                _imeComposing = false;
            }
        };

        Grid.SetColumn(actionBtn, 2);
        grid.Children.Add(actionBtn);

        return new Border
        {
            Background = ArgoPalette.Surface,
            BorderBrush = ArgoPalette.Border,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(23),
            MinHeight = 46,
            Padding = new Thickness(12, 6, 12, 6),
            Child = grid
        };
    }

    private Border BuildFailureBanner(AppLanguage lang, ClassifiedRuntimeError error, string retryPrompt)
    {
        var stack = new StackPanel { Spacing = 8 };
        stack.Children.Add(new TextBlock
        {
            Text = error.Title(lang),
            FontSize = 13,
            FontWeight = FontWeights.SemiBold,
            Foreground = ArgoPalette.Bad
        });
        stack.Children.Add(new TextBlock
        {
            Text = error.Summary(lang),
            FontSize = 12.5,
            LineHeight = 19,
            Foreground = ArgoPalette.Ink,
            TextWrapping = TextWrapping.Wrap,
            IsTextSelectionEnabled = true
        });
        var actions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
        if (!string.IsNullOrWhiteSpace(retryPrompt))
        {
            var retryBtn = ArgoUI.CreatePrimaryButton(lang.T("重试", "Retry"));
            AutomationProperties.SetAutomationId(retryBtn, "chat.retry");
            retryBtn.Click += (_, _) => _ = SubmitPromptAsync(retryPrompt);
            actions.Children.Add(retryBtn);
        }
        if (error.SuggestOpenSettings && _onOpenSettings is not null)
        {
            var cfgBtn = ArgoUI.CreateSecondaryButton(lang.T("配置模型与 API Key", "Model & API Key"));
            AutomationProperties.SetAutomationId(cfgBtn, "chat.openSettings");
            cfgBtn.Click += (_, _) => _onOpenSettings();
            actions.Children.Add(cfgBtn);
        }
        if (actions.Children.Count > 0) stack.Children.Add(actions);

        var banner = new Border
        {
            Background = ArgoPalette.BadBg,
            BorderBrush = ArgoPalette.Brush(0xDE5359, 120),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(12),
            Padding = new Thickness(14, 11, 14, 11),
            Child = stack
        };
        AutomationProperties.SetAutomationId(banner, "chat.errorBanner");
        return banner;
    }

    private UIElement? BuildRightPane(AppLanguage lang, SuperAgentTicket? active, double width)
    {
        return _rightDrawer switch
        {
            RightDrawerMode.Inspector when _profile is not null => BuildInspectorPane(lang, active, width),
            RightDrawerMode.Soul when _profile is not null => SuperAgentCanvasPane.Build(
                lang: lang,
                kind: CanvasContentKind.Soul,
                ticket: null,
                title: "SOUL.md",
                ext: "md",
                content: _profile.Soul.Content,
                editingText: _editingText,
                isLoading: false,
                loadError: null,
                canvasMode: _canvasMode,
                fullscreen: _canvasFullscreen,
                saveToast: _saveToast,
                activeArtifactPath: "SOUL.md",
                onToggleFullscreen: () => { _canvasFullscreen = !_canvasFullscreen; Render(); },
                onModeChanged: m => { if (m == 1) _editingText = _profile.Soul.Content; _canvasMode = m; Render(); },
                onEditingTextChanged: txt => _editingText = txt,
                onSelectArtifact: _ => { },
                onSave: () => _ = SaveCanvasAsync(),
                onClose: () => { _canvasFullscreen = false; _rightDrawer = RightDrawerMode.Inspector; Render(); }),
            RightDrawerMode.Memory when _profile is not null => SuperAgentCanvasPane.Build(
                lang: lang,
                kind: CanvasContentKind.Memory,
                ticket: null,
                title: "MEMORY.md",
                ext: "md",
                content: _profile.Memory.Content,
                editingText: _editingText,
                isLoading: false,
                loadError: null,
                canvasMode: _canvasMode,
                fullscreen: _canvasFullscreen,
                saveToast: _saveToast,
                activeArtifactPath: "MEMORY.md",
                onToggleFullscreen: () => { _canvasFullscreen = !_canvasFullscreen; Render(); },
                onModeChanged: m => { if (m == 1) _editingText = _profile.Memory.Content; _canvasMode = m; Render(); },
                onEditingTextChanged: txt => _editingText = txt,
                onSelectArtifact: _ => { },
                onSave: () => _ = SaveCanvasAsync(),
                onClose: () => { _canvasFullscreen = false; _rightDrawer = RightDrawerMode.Inspector; Render(); }),
            RightDrawerMode.Artifact when active is not null => BuildArtifactCanvas(lang, active),
            _ => null
        };
    }

    private Border BuildArtifactCanvas(AppLanguage lang, SuperAgentTicket ticket)
    {
        var activeArt = ticket.OutputArtifacts.FirstOrDefault(a => a.Path == _selectedArtifactPath)
            ?? WorkbenchLayoutHelper.PreferredDeliverable(ticket);
        var title = activeArt?.Name ?? lang.T("交付文件", "Deliverable");
        var ext = activeArt?.Ext.ToLowerInvariant() ?? "md";
        var content = _selectedArtifactSessionId == ticket.ArgoSessionId ? (_selectedArtifactContent ?? "") : "";

        return SuperAgentCanvasPane.Build(
            lang: lang,
            kind: CanvasContentKind.Artifact,
            ticket: ticket,
            title: title,
            ext: ext,
            content: content,
            editingText: _editingText,
            isLoading: _artifactLoading,
            loadError: _artifactError,
            canvasMode: _canvasMode,
            fullscreen: _canvasFullscreen,
            saveToast: _saveToast,
            activeArtifactPath: activeArt?.Path,
            onToggleFullscreen: () => { _canvasFullscreen = !_canvasFullscreen; Render(); },
            onModeChanged: m => { if (m == 1) _editingText = content; _canvasMode = m; Render(); },
            onEditingTextChanged: txt => _editingText = txt,
            onSelectArtifact: relPath => OpenArtifactPreview(ticket, relPath),
            onSave: () => _ = SaveCanvasAsync(),
            onClose: () =>
            {
                if (_canvasFullscreen)
                    _canvasFullscreen = false;
                else
                    _rightDrawer = RightDrawerMode.Hidden;
                Render();
            });
    }

    private Border BuildInspectorPane(AppLanguage lang, SuperAgentTicket? active, double width)
    {
        if (!_feedInstructionsLoaded)
        {
            _feedInstructionsDraft = _profile?.FeedInstructions ?? "";
            _feedInstructionsLoaded = true;
        }
        return SuperAgentInspectorPane.Build(
            lang: lang,
            width: width,
            profile: _profile!,
            selected: active,
            boatState: ComputeStarboatState(active),
            dshConnected: _health?.Ok == true,
            inspectorSection: _inspectorSection,
            voyageSubTab: _voyageSubTab,
            cabinSubTab: _cabinSubTab,
            feedInstructionsDraft: _feedInstructionsDraft,
            feedGenerating: _feedGenerating,
            feedError: _feedError,
            onSectionChanged: idx => { _inspectorSection = idx; Render(); },
            onVoyageSubTabChanged: idx => { _voyageSubTab = idx; Render(); },
            onCabinSubTabChanged: idx => { _cabinSubTab = idx; Render(); },
            onFeedInstructionsChanged: txt => _feedInstructionsDraft = txt,
            onSaveFeedInstructions: () => _ = SaveFeedInstructionsAsync(),
            onGenerateFeed: () => _ = GenerateFeedAsync(),
            onToggleLike: fi => _ = ToggleFeedLikeAsync(fi.Id),
            onDiscussFeed: fi =>
            {
                _drafts.SetDraft(active?.Id, _creatingNewSideChat, lang.T($"围绕《{fi.Title}》（{fi.Summary}）进一步讨论：", $"Let's discuss \"{fi.Title}\" ({fi.Summary}): "));
                _rightDrawer = RightDrawerMode.Hidden;
                Render();
            },
            onRunFeed: fi =>
            {
                if (!string.IsNullOrWhiteSpace(fi.EffectivePrompt))
                {
                    _rightDrawer = RightDrawerMode.Hidden;
                    _creatingNewSideChat = true;
                    _ = SubmitPromptAsync(fi.EffectivePrompt!);
                }
            },
            onFeedFeedback: (fi, fb) => _ = SendFeedFeedbackAsync(fi.Id, fb),
            onOpenSoul: () =>
            {
                _editingText = _profile!.Soul.Content;
                _canvasMode = 0;
                _rightDrawer = RightDrawerMode.Soul;
                Render();
            },
            onOpenMemory: () =>
            {
                _editingText = _profile!.Memory.Content;
                _canvasMode = 0;
                _rightDrawer = RightDrawerMode.Memory;
                Render();
            },
            onClose: () => { _rightDrawer = RightDrawerMode.Hidden; Render(); });
    }

    private static Border BuildUserBubble(string text) => new()
    {
        Background = ArgoPalette.Soft,
        CornerRadius = new CornerRadius(16),
        Padding = new Thickness(14, 9, 14, 9),
        HorizontalAlignment = HorizontalAlignment.Right,
        MaxWidth = 520,
        Child = new TextBlock
        {
            Text = text,
            FontSize = 13.5,
            LineHeight = 20,
            Foreground = ArgoPalette.Ink,
            TextWrapping = TextWrapping.Wrap,
            IsTextSelectionEnabled = true
        }
    };

    private Border BuildAssistantBlock(AppLanguage lang, string text, SuperAgentTicket ticket, bool attachArtifacts)
    {
        var cardStack = new StackPanel { Spacing = 0 };
        cardStack.Children.Add(new Border
        {
            Padding = new Thickness(16),
            Child = SuperAgentMarkdownRenderer.BuildMarkdown(text, compact: true)
        });

        if (attachArtifacts)
        {
            var outputs = ticket.OutputArtifacts;
            foreach (var art in outputs)
            {
                var captured = art;
                var isOpened = _rightDrawer == RightDrawerMode.Artifact && _selectedArtifactPath == art.Path;
                var row = new Grid { ColumnSpacing = 10 };
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

                var extBadge = new Border
                {
                    Background = ArgoPalette.Paper,
                    BorderBrush = ArgoPalette.Border,
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(7),
                    Width = 34,
                    Height = 34,
                    Child = new TextBlock
                    {
                        Text = string.IsNullOrEmpty(art.Ext) ? "DOC" : art.Ext.ToUpperInvariant()[..Math.Min(4, art.Ext.Length)],
                        FontSize = 9.5,
                        FontWeight = FontWeights.Bold,
                        Foreground = art.Ext is "html" or "htm" ? ArgoPalette.Accent : ArgoPalette.Ink,
                        HorizontalAlignment = HorizontalAlignment.Center,
                        VerticalAlignment = VerticalAlignment.Center
                    }
                };
                Grid.SetColumn(extBadge, 0);
                row.Children.Add(extBadge);

                var info = new StackPanel { Spacing = 1, VerticalAlignment = VerticalAlignment.Center };
                info.Children.Add(new TextBlock
                {
                    Text = art.Name,
                    FontSize = 13,
                    FontWeight = FontWeights.SemiBold,
                    Foreground = ArgoPalette.Ink,
                    TextTrimming = TextTrimming.CharacterEllipsis
                });
                info.Children.Add(new TextBlock
                {
                    Text = string.IsNullOrEmpty(art.Ext) ? "FILE" : art.Ext.ToUpperInvariant(),
                    FontSize = 11,
                    Foreground = ArgoPalette.Muted
                });
                Grid.SetColumn(info, 1);
                row.Children.Add(info);

                var chevron = ArgoUI.Icon(isOpened ? "\uE890" : "\uE76C", 11, isOpened ? ArgoPalette.Accent : ArgoPalette.Muted);
                chevron.VerticalAlignment = VerticalAlignment.Center;
                Grid.SetColumn(chevron, 2);
                row.Children.Add(chevron);

                var fileBtn = new Button
                {
                    Content = row,
                    HorizontalAlignment = HorizontalAlignment.Stretch,
                    HorizontalContentAlignment = HorizontalAlignment.Stretch,
                    Background = isOpened ? ArgoPalette.AccentBg : new SolidColorBrush(Colors.Transparent),
                    BorderBrush = ArgoPalette.Line,
                    BorderThickness = new Thickness(0, 1, 0, 0),
                    CornerRadius = new CornerRadius(0),
                    Padding = new Thickness(14, 10, 14, 10)
                };
                AutomationProperties.SetName(fileBtn, art.Name);
                fileBtn.Click += (_, _) => OpenArtifactPreview(ticket, captured.Path);
                cardStack.Children.Add(fileBtn);
            }
        }

        return new Border
        {
            Background = ArgoPalette.Surface,
            BorderBrush = ArgoPalette.Line,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(14),
            Child = cardStack
        };
    }

    private StackPanel BuildQuietStepsPill(AppLanguage lang, SuperAgentTicket ticket)
    {
        var stack = new StackPanel { Spacing = 6 };
        var doneCount = ticket.ToolSteps.Count(s => s.Status == "completed");
        var outputCount = ticket.OutputArtifacts.Count;
        var summaryLine = ticket.Stage == "working"
            ? (ticket.ToolSteps.LastOrDefault(s => s.Status == "in_progress")?.DisplayLabel(lang) ?? lang.T("正在处理中…", "Working…"))
            : ticket.Outcome == "stopped_by_person"
                ? lang.T($"已中断 · 已完成 {doneCount}/{ticket.ToolSteps.Count} 项，产出 {outputCount} 个文件", $"Interrupted · {doneCount}/{ticket.ToolSteps.Count} done · {outputCount} outputs")
                : ticket.Stage == "blocked"
                    ? lang.T($"执行未完成 · {doneCount}/{ticket.ToolSteps.Count} 项完成", $"Incomplete · {doneCount}/{ticket.ToolSteps.Count} done")
                    : lang.T($"已完成 {doneCount} 项处理 · 产出 {outputCount} 个文件", $"Completed {doneCount} steps · {outputCount} outputs");

        var pillBtn = new Button
        {
            HorizontalAlignment = HorizontalAlignment.Stretch,
            HorizontalContentAlignment = HorizontalAlignment.Left,
            Background = ArgoPalette.Soft,
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(10),
            Padding = new Thickness(12, 7, 12, 7),
            Content = new TextBlock
            {
                Text = $"{summaryLine} {(_showSteps ? "▴" : "▾")}",
                FontSize = 12,
                FontWeight = FontWeights.Medium,
                Foreground = ArgoPalette.Secondary
            }
        };
        pillBtn.Click += (_, _) => { _showSteps = !_showSteps; Render(); };
        stack.Children.Add(pillBtn);

        if (_showSteps)
        {
            var stepsBox = new StackPanel { Spacing = 6 };
            foreach (var s in ticket.ToolSteps)
            {
                var isErr = s.Status == "denied";
                var isInt = s.Status == "interrupted";
                var mark = s.Status == "completed" ? "✓" : isErr ? "✕" : isInt ? "■" : "⋯";
                stepsBox.Children.Add(new Expander
                {
                    HorizontalAlignment = HorizontalAlignment.Stretch,
                    Header = new TextBlock
                    {
                        Text = $"{mark} {s.DisplayLabel(lang)}",
                        FontSize = 12,
                        Foreground = isErr ? ArgoPalette.Bad : ArgoPalette.Ink,
                        TextWrapping = TextWrapping.Wrap
                    },
                    Content = new TextBlock
                    {
                        Text = string.IsNullOrEmpty(s.ErrorMessage) ? s.ResolvedTechnicalDetail : $"{s.ErrorMessage}\n\n{s.ResolvedTechnicalDetail}",
                        FontSize = 11,
                        FontFamily = ArgoTypography.MonoFont,
                        Foreground = ArgoPalette.Secondary,
                        TextWrapping = TextWrapping.Wrap
                    }
                });
            }
            stack.Children.Add(new Border
            {
                Background = ArgoPalette.Surface,
                BorderBrush = ArgoPalette.Line,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(8),
                Child = stepsBox
            });
        }
        return stack;
    }

    private static Button BuildDashedActionPill(string title, Action onClick)
    {
        var host = new Grid();
        host.Children.Add(new Rectangle
        {
            Fill = ArgoPalette.Surface,
            Stroke = ArgoPalette.Border,
            StrokeThickness = 1,
            StrokeDashArray = new DoubleCollection { 4, 3 },
            RadiusX = 12,
            RadiusY = 12,
            IsHitTestVisible = false
        });
        host.Children.Add(new TextBlock
        {
            Text = title,
            FontSize = 13.5,
            FontWeight = FontWeights.Medium,
            Foreground = ArgoPalette.Ink,
            TextWrapping = TextWrapping.Wrap,
            Margin = new Thickness(16, 10, 16, 10)
        });
        var btn = new Button
        {
            Content = host,
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(12),
            Padding = new Thickness(0)
        };
        btn.Click += (_, _) => onClick();
        return btn;
    }

    // =========================================================================
    // Actions & Runtime Operations
    // =========================================================================

    private void SelectTicket(string ticketId)
    {
        _creatingNewSideChat = false;
        _selectedTicketId = ticketId;
        _showSteps = false;
        _canvasFullscreen = false;
        if (_rightDrawer == RightDrawerMode.Artifact)
        {
            // Close artifact canvas on session switch; user clicks deliverable to open
            _rightDrawer = RightDrawerMode.Hidden;
            _selectedArtifactPath = null;
            _selectedArtifactContent = null;
        }
        Render();
    }

    private void StartNewSideChat()
    {
        _creatingNewSideChat = true;
        _showSteps = false;
        _canvasFullscreen = false;
        if (_rightDrawer == RightDrawerMode.Artifact)
            _rightDrawer = RightDrawerMode.Hidden;
        Render();
    }

    private void OpenArtifactPreview(SuperAgentTicket ticket, string relPath)
    {
        _canvasMode = 0;
        _rightDrawer = RightDrawerMode.Artifact;
        _ = LoadArtifactAsync(ticket, relPath);
    }

    private async Task SubmitPromptAsync(string rawText)
    {
        var text = rawText.Trim();
        if (string.IsNullOrEmpty(text)) return;

        var active = ActiveTicket;
        var originTicketId = active?.Id;
        var originCreatingSide = _creatingNewSideChat;

        if (_supervisor.Client is null)
        {
            _failures.RecordFailure(originTicketId, originCreatingSide, RuntimeErrorClassifier.RuntimeDisconnected(), text);
            Render();
            return;
        }

        _failures.ClearFailure(originTicketId, originCreatingSide);
        var attachedIds = _drafts.GetAttachments(originTicketId, originCreatingSide);
        var docs = _store.SpaceDocs
            .Where(d => attachedIds.Contains(d.Id) && d.CanRead(_store.CurrentUserId))
            .Select(d => new DshDocPayload(d.Id, d.Name, d.Version, d.Body))
            .ToList();

        _drafts.ClearDraft(originTicketId, originCreatingSide);
        Render();

        try
        {
            if (!originCreatingSide && active is not null)
            {
                var res = await _supervisor.Client.ReplyTicketAsync(active.Id, _store.CurrentUserId, text, docs);
                await ConnectAndRefreshAsync();
                _ = StreamRunAsync(active.Id, res.Run.RunId, text);
            }
            else
            {
                _creatingNewSideChat = false;
                var res = await _supervisor.Client.CreateTicketAsync(_store.ActiveSpaceId, _store.CurrentUserId, text, docs, _store.Language);
                if (res.Accepted && res.Ticket is not null)
                {
                    _failures.ClearFailure(res.Ticket.Id, creatingNewSideChat: false);
                    _selectedTicketId = res.Ticket.Id;
                    _selectedArtifactPath = null;
                    await ConnectAndRefreshAsync();
                    if (res.Run is not null) _ = StreamRunAsync(res.Ticket.Id, res.Run.RunId, text);
                }
                else
                {
                    var classified = RuntimeErrorClassifier.ClassifyErrorDetail(res.EvalDecision?.Reason);
                    _failures.RecordFailure(originTicketId, originCreatingSide, classified, text);
                    DispatcherQueue.TryEnqueue(Render);
                }
            }
        }
        catch (Exception ex)
        {
            var classified = RuntimeErrorClassifier.ClassifyException(ex);
            _failures.RecordFailure(originTicketId, originCreatingSide, classified, text);
            DispatcherQueue.TryEnqueue(Render);
        }
    }

    private async Task StopTicketAsync(string ticketId)
    {
        if (_supervisor.Client is null) return;
        await _supervisor.Client.StopTicketAsync(ticketId);
        await ConnectAndRefreshAsync();
    }

    private async Task ApproveTicketAsync(string ticketId)
    {
        if (_supervisor.Client is null) return;
        await _supervisor.Client.ApproveTicketAsync(ticketId);
        await ConnectAndRefreshAsync();
    }

    private async Task DeleteSideChatAsync(string ticketId)
    {
        if (_supervisor.Client is null) return;
        try
        {
            await _supervisor.Client.DeleteTicketAsync(ticketId);
            _drafts.ClearDraft(ticketId, false);
            if (_selectedTicketId == ticketId)
            {
                _selectedTicketId = MainChatTicket?.Id;
                if (_rightDrawer == RightDrawerMode.Artifact)
                    _rightDrawer = RightDrawerMode.Hidden;
            }
            await ConnectAndRefreshAsync();
        }
        catch { }
    }

    private async Task ChangePolicyAsync(string mode)
    {
        if (_supervisor.Client is null || _overview is null) return;
        await _supervisor.Client.UpdatePolicyAsync(mode, _overview.Policy.MaxConcurrency);
        await ConnectAndRefreshAsync();
    }

    private async Task SaveCanvasAsync()
    {
        if (_supervisor.Client is null) return;
        try
        {
            if (_rightDrawer == RightDrawerMode.Soul)
            {
                await _supervisor.Client.SaveSoulAsync(_editingText);
            }
            else if (_rightDrawer == RightDrawerMode.Memory)
            {
                await _supervisor.Client.SaveMemoryAsync(_editingText);
            }
            else if (_rightDrawer == RightDrawerMode.Artifact && ActiveTicket is { } tk && !string.IsNullOrEmpty(_selectedArtifactPath))
            {
                await _supervisor.Client.SaveArtifactAsync(tk.ArgoSessionId, _selectedArtifactPath, _editingText);
                _selectedArtifactContent = _editingText;
            }
            _canvasMode = 0;
            _saveToast = _store.Language.T("已保存", "Saved");
            await ConnectAndRefreshAsync();
            await Task.Delay(1500);
            _saveToast = null;
            DispatcherQueue.TryEnqueue(Render);
        }
        catch (Exception ex)
        {
            _saveToast = ex.Message;
            DispatcherQueue.TryEnqueue(Render);
        }
    }

    private async Task SaveFeedInstructionsAsync()
    {
        if (_supervisor.Client is null) return;
        await _supervisor.Client.SaveFeedInstructionsAsync(_feedInstructionsDraft);
        await ConnectAndRefreshAsync();
    }

    private async Task GenerateFeedAsync()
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
                _feedError = _store.Language.T("DSH 本次未返回结构化建议卡片，请调整指令后重试。", "DSH returned no structured cards.");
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
    }

    private async Task ToggleFeedLikeAsync(string id)
    {
        if (_supervisor.Client is null) return;
        await _supervisor.Client.ToggleFeedLikeAsync(id);
        await ConnectAndRefreshAsync();
    }

    private async Task SendFeedFeedbackAsync(string id, string feedback)
    {
        if (_supervisor.Client is null) return;
        await _supervisor.Client.SetFeedFeedbackAsync(id, feedback);
        await ConnectAndRefreshAsync();
    }

    private async Task StreamRunAsync(string ticketId, string runId, string submittedPrompt)
    {
        if (_supervisor.Client is null) return;
        try
        {
            await foreach (var ev in _supervisor.Client.StreamRunEventsAsync(runId))
            {
                if (ev.Type is "failed" or "error")
                {
                    // The runtime classifies once (`errorCode`). An event without failure facts must not
                    // record a generic banner that shadows the ticket's own projected error below.
                    var streamFailure = RuntimeErrorClassifier.FromRunEventPayload(ev.Payload);
                    if (streamFailure is not null)
                    {
                        _failures.RecordFailure(ticketId, creatingNewSideChat: false, streamFailure, submittedPrompt);
                    }
                    await ConnectAndRefreshAsync();
                }
                else if (ev.Type is "completed" or "stopped" or "tool" or "artifacts_update" or "todo_update")
                {
                    if (ev.Type == "completed")
                    {
                        _failures.ClearFailure(ticketId, creatingNewSideChat: false);
                    }
                    await ConnectAndRefreshAsync();
                }
            }
        }
        catch (Exception ex)
        {
            _failures.RecordFailure(
                ticketId,
                creatingNewSideChat: false,
                RuntimeErrorClassifier.ClassifyException(ex),
                submittedPrompt);
        }
        await ConnectAndRefreshAsync();
    }
}

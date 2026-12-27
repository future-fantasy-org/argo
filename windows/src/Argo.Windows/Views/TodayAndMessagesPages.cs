using System.Numerics;
using Argo.Core;
using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Windows.UI;

namespace Argo.Windows.Views;

// ============================================================================
// 1. Workbench Home Page (工作台 — 1:1 parity with Argo-Web.png & macOS)
// ============================================================================

public sealed class TodayPage : Page
{
    private readonly ArgoStore _store;
    private readonly Action<string> _onNewWork;
    private readonly Action<NavDestination> _navigate;

    private int _composerMode; // 0 = 自动调度, 1 = 问一问, 2 = 分配任务
    private int _activeTab;    // 0 = 最近任务, 1 = 待我处理
    private readonly List<string> _selectedDocIds = [];
    private string _promptText = "";

    private readonly ScrollViewer _scroll;
    private readonly StackPanel _container;

    private sealed record TemplateChip(string Id, string Zh, string En, string LucideName, string Tone, string PromptZh, string PromptEn);

    private static readonly TemplateChip[] Templates =
    [
        new("weekly", "生成周报", "Weekly report", "chart-column", "accent",
            "汇总本周当前项目进展与合同风险，整理一份包含风险和后续行动的周报。",
            "Summarize this week's project project progress, risks, and next steps."),
        new("meeting", "准备会议", "Prep meeting", "calendar", "purple",
            "根据当前空间已授权资料和沟通纪要，准备周五项目评审例会的议程与待确认项。",
            "Prepare Friday's review meeting agenda and open items from authorized docs and notes."),
        new("email", "起草邮件", "Draft email", "mail", "good",
            "基于当前项目延期说明，起草一封给客户的正式沟通邮件草稿。",
            "Draft a formal customer update email based on the project schedule notice."),
        new("track", "跟进项目", "Follow up", "list-todo", "warn",
            "梳理当前当前项目所有待确认与待验收事项，列出负责人与截止时间。",
            "List all pending approvals and follow-up items for the project project.")
    ];

    public TodayPage(ArgoStore store, Action<string> onNewWork, Action<NavDestination> navigate)
    {
        _store = store;
        _onNewWork = onNewWork;
        _navigate = navigate;
        Background = ArgoPalette.Paper;

        _container = new StackPanel
        {
            Spacing = 24,
            MaxWidth = 900,
            HorizontalAlignment = HorizontalAlignment.Stretch,
            Margin = new Thickness(44, 24, 44, 32)
        };
        _scroll = new ScrollViewer
        {
            Content = _container,
            HorizontalAlignment = HorizontalAlignment.Stretch,
            Background = ArgoPalette.Paper
        };
        Content = _scroll;
        Build();
    }

    private void Build()
    {
        _container.Children.Clear();
        var lang = _store.Language;

        // 1. Hero Greeting + Sailboat Wave Illustration
        var hero = new Grid { Height = 108 };
        var illus = ArgoUI.CreateHeroIllustration(400, 118);
        illus.HorizontalAlignment = HorizontalAlignment.Right;
        illus.VerticalAlignment = VerticalAlignment.Bottom;
        illus.Margin = new Thickness(0, 0, -8, -8);
        hero.Children.Add(illus);

        var greetStack = new StackPanel { Spacing = 6, VerticalAlignment = VerticalAlignment.Center };
        greetStack.Children.Add(new TextBlock
        {
            Text = lang.T($"早上好，{_store.CurrentUser.Name}", $"Good morning, {_store.CurrentUser.Name}"),
            FontSize = 30,
            FontWeight = FontWeights.Bold,
            Foreground = ArgoPalette.Ink
        });
        greetStack.Children.Add(new TextBlock
        {
            Text = lang.T("今天想让 Argo 帮你完成什么？", "What would you like Argo to help with today?"),
            FontSize = 14.5,
            Foreground = ArgoPalette.Sub
        });
        hero.Children.Add(greetStack);
        _container.Children.Add(hero);

        // 2. Elevated Floating Goal Composer Card (18px radius + soft ThemeShadow)
        var composerCard = new Border
        {
            Background = ArgoPalette.Paper,
            BorderBrush = ArgoPalette.Border,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(18),
            Padding = new Thickness(18, 14, 18, 14),
            Translation = new Vector3(0, 0, 24),
            Shadow = new ThemeShadow()
        };

        var composerStack = new StackPanel { Spacing = 10 };

        var promptBox = new TextBox
        {
            Text = _promptText,
            PlaceholderText = lang.T("把任务交给 Argo，输入 @ 指定平台或添加资料…", "Hand a goal to Argo, type @ to pick platforms or attach docs…"),
            AcceptsReturn = true,
            TextWrapping = TextWrapping.Wrap,
            MinHeight = 76,
            MaxHeight = 128,
            FontSize = 14.5,
            Foreground = ArgoPalette.Ink,
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            Padding = new Thickness(2, 4, 2, 4)
        };
        promptBox.TextChanged += (_, _) => _promptText = promptBox.Text;
        composerStack.Children.Add(promptBox);

        // Attached docs chips
        if (_selectedDocIds.Count > 0)
        {
            var attachRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
            foreach (var fid in _selectedDocIds.ToList())
            {
                var doc = _store.SpaceDocs.FirstOrDefault(d => d.Id == fid);
                if (doc is null) continue;
                var captured = fid;
                var chipContent = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 5 };
                chipContent.Children.Add(ArgoUI.Icon("\uE8A5", 11, ArgoPalette.Accent));
                chipContent.Children.Add(new TextBlock { Text = $"{doc.Name} v{doc.Version}", FontSize = 11.5, Foreground = ArgoPalette.Accent });
                chipContent.Children.Add(ArgoUI.Icon("\uE711", 9, ArgoPalette.Accent));
                var chipBtn = new Button
                {
                    Content = chipContent,
                    Background = ArgoPalette.AccentBg,
                    BorderThickness = new Thickness(0),
                    CornerRadius = new CornerRadius(12),
                    Padding = new Thickness(9, 4, 9, 4)
                };
                chipBtn.Click += (_, _) => { _selectedDocIds.Remove(captured); Build(); };
                attachRow.Children.Add(chipBtn);
            }
            composerStack.Children.Add(attachRow);
        }

        // Bottom control bar inside composer card
        var bar = new Grid();
        bar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        bar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        bar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var leftControls = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10, VerticalAlignment = VerticalAlignment.Center };

        // '+' Attach doc button
        var attachBtn = new Button
        {
            Width = 32,
            Height = 32,
            Padding = new Thickness(0),
            Background = ArgoPalette.Paper,
            BorderBrush = ArgoPalette.Border,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(9),
            Content = ArgoUI.Lucide("plus", "default", 15)
        };
        var docFlyout = new MenuFlyout();
        foreach (var doc in _store.SpaceDocs.Where(d => d.CanRead(_store.CurrentUserId)))
        {
            var captured = doc;
            var item = new ToggleMenuFlyoutItem
            {
                Text = $"{doc.Name} v{doc.Version}",
                IsChecked = _selectedDocIds.Contains(doc.Id)
            };
            item.Click += (_, _) =>
            {
                if (_selectedDocIds.Contains(captured.Id)) _selectedDocIds.Remove(captured.Id);
                else _selectedDocIds.Add(captured.Id);
                Build();
            };
            docFlyout.Items.Add(item);
        }
        attachBtn.Flyout = docFlyout;
        leftControls.Children.Add(attachBtn);

        // Mode selector pill ("自动调度 ⌄")
        var modeLabel = _composerMode switch
        {
            1 => lang.T("问一问", "Ask Argo"),
            2 => lang.T("分配任务", "Assign work"),
            _ => lang.T("自动调度", "Auto dispatch")
        };
        var modeLucide = _composerMode switch { 1 => "message-square", 2 => "square-check-big", _ => "blocks" };
        var modeRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        modeRow.Children.Add(ArgoUI.Lucide(modeLucide, "accent", 14));
        modeRow.Children.Add(new TextBlock { Text = modeLabel, FontSize = 12.5, FontWeight = FontWeights.Medium, Foreground = ArgoPalette.Ink, VerticalAlignment = VerticalAlignment.Center });
        modeRow.Children.Add(ArgoUI.Icon("\uE70D", 9.5, ArgoPalette.Muted));
        var modeBtn = new Button
        {
            Content = modeRow,
            Background = ArgoPalette.Soft,
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(9),
            Padding = new Thickness(11, 6, 11, 6)
        };
        var modeFlyout = new MenuFlyout();
        var m0 = new MenuFlyoutItem { Text = lang.T("自动调度（跨平台只读整理）", "Auto dispatch (cross-platform)") };
        m0.Click += (_, _) => { _composerMode = 0; Build(); };
        var m1 = new MenuFlyoutItem { Text = lang.T("问一问（留在个人会话）", "Ask (stays private)") };
        m1.Click += (_, _) => { _composerMode = 1; Build(); };
        var m2 = new MenuFlyoutItem { Text = lang.T("分配任务（转为事项）", "Assign work item") };
        m2.Click += (_, _) => { _composerMode = 2; Build(); };
        modeFlyout.Items.Add(m0);
        modeFlyout.Items.Add(m1);
        modeFlyout.Items.Add(m2);
        modeBtn.Flyout = modeFlyout;
        leftControls.Children.Add(modeBtn);

        Grid.SetColumn(leftControls, 0);
        bar.Children.Add(leftControls);

        // Right controls: connected platform avatars + circular blue send button
        var rightControls = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10, VerticalAlignment = VerticalAlignment.Center };

        var connected = _store.SpacePlatforms.Where(p => p.Connected).ToList();
        if (connected.Count > 0)
        {
            var platRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 4, VerticalAlignment = VerticalAlignment.Center };
            foreach (var p in connected.Take(3))
                platRow.Children.Add(ArgoUI.CreatePlatformBadge(p.Id, 24));
            if (connected.Count > 3)
            {
                platRow.Children.Add(new Border
                {
                    Background = ArgoPalette.Soft,
                    BorderBrush = ArgoPalette.Line,
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(12),
                    Padding = new Thickness(6, 2, 6, 2),
                    VerticalAlignment = VerticalAlignment.Center,
                    Child = new TextBlock { Text = $"+{connected.Count - 3}", FontSize = 11, Foreground = ArgoPalette.Secondary }
                });
            }
            rightControls.Children.Add(platRow);
        }

        var sendBtn = new Button
        {
            Width = 34,
            Height = 34,
            Padding = new Thickness(0),
            CornerRadius = new CornerRadius(17),
            BorderThickness = new Thickness(0),
            Background = ArgoPalette.Accent,
            Content = ArgoUI.Lucide("arrow-up", "white", 16)
        };
        sendBtn.Click += (_, _) => SubmitComposer();
        rightControls.Children.Add(sendBtn);

        Grid.SetColumn(rightControls, 2);
        bar.Children.Add(rightControls);

        composerStack.Children.Add(bar);
        composerCard.Child = composerStack;
        _container.Children.Add(composerCard);

        // 3. Quick Template Pills Row
        var tplRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10 };
        foreach (var tpl in Templates)
        {
            var captured = tpl;
            var chipInner = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
            chipInner.Children.Add(ArgoUI.Lucide(tpl.LucideName, tpl.Tone, 14));
            chipInner.Children.Add(new TextBlock
            {
                Text = lang.T(tpl.Zh, tpl.En),
                FontSize = 13,
                FontWeight = FontWeights.Medium,
                Foreground = ArgoPalette.Secondary
            });
            var chipBtn = new Button
            {
                Content = chipInner,
                Background = ArgoPalette.Paper,
                BorderBrush = ArgoPalette.Line,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(18),
                Padding = new Thickness(14, 8, 14, 8)
            };
            chipBtn.Click += (_, _) =>
            {
                _promptText = lang.T(captured.PromptZh, captured.PromptEn);
                Build();
            };
            tplRow.Children.Add(chipBtn);
        }
        tplRow.Children.Add(new Button
        {
            Content = ArgoUI.Icon("\uE712", 12, ArgoPalette.Muted),
            Background = ArgoPalette.Paper,
            BorderBrush = ArgoPalette.Line,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(17),
            Width = 34,
            Height = 34,
            Padding = new Thickness(0)
        });
        _container.Children.Add(tplRow);

        // 4. Recent Tasks / Waiting for Me Tabs + Divider List
        var listSection = new StackPanel { Spacing = 0, Margin = new Thickness(0, 6, 0, 0) };

        var tabHeader = new Grid();
        tabHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        tabHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        tabHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var tabs = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 22 };
        tabs.Children.Add(CreateTabButton(0, lang.T("最近任务", "Recent tasks"), null));
        tabs.Children.Add(CreateTabButton(1, lang.T("待我处理", "Waiting for me"), _store.PendingInboxItems.Count));
        Grid.SetColumn(tabs, 0);
        tabHeader.Children.Add(tabs);

        var panLink = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 5 };
        panLink.Children.Add(ArgoUI.Icon("\uE701", 12, ArgoPalette.Secondary));
        panLink.Children.Add(new TextBlock { Text = lang.T("执行全景", "Panorama"), FontSize = 12.5, Foreground = ArgoPalette.Secondary });
        panLink.Children.Add(ArgoUI.Icon("\uE8A7", 10.5, ArgoPalette.Muted));
        var panBtn = new Button
        {
            Content = panLink,
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            Padding = new Thickness(6, 4, 6, 4),
            VerticalAlignment = VerticalAlignment.Center
        };
        panBtn.Click += (_, _) => _navigate(NavDestination.Panorama);
        Grid.SetColumn(panBtn, 2);
        tabHeader.Children.Add(panBtn);

        listSection.Children.Add(tabHeader);
        listSection.Children.Add(ArgoUI.HDivider());

        if (_activeTab == 1)
        {
            if (_store.PendingInboxItems.Count == 0)
            {
                listSection.Children.Add(new TextBlock
                {
                    Text = lang.T("当前没有等待你处理的待办。", "All caught up — no pending items."),
                    FontSize = 13.5,
                    Foreground = ArgoPalette.Muted,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    Margin = new Thickness(0, 28, 0, 28)
                });
            }
            else
            {
                foreach (var item in _store.PendingInboxItems)
                {
                    var captured = item;
                    listSection.Children.Add(CreateWorkbenchRow(
                        "\uE8A5", ArgoPalette.Hex(0x4168F6),
                        item.WorkTitle,
                        string.IsNullOrEmpty(item.TaskId) ? item.TaskTitle : $"{item.TaskId} · {item.TaskTitle}",
                        item.WorkId, null,
                        item.ActionLabel(lang), ArgoPalette.Hex(0xE38827), "\uE916",
                        item.Version.HasValue ? $"v{item.Version}" : "",
                        () =>
                        {
                            _store.SelectedWorkId = captured.WorkId;
                            if (!string.IsNullOrEmpty(captured.TaskId)) _store.SelectedTaskId = captured.TaskId;
                            _navigate(NavDestination.Work);
                        }));
                }
            }
        }
        else
        {
            foreach (var work in _store.SpaceWorks)
            {
                var captured = work;
                var pendingTask = work.Tasks.FirstOrDefault(t => t.Stage != TaskStage.Approved);
                var statusText = work.AllTasksApproved
                    ? lang.T("已完成", "Completed")
                    : (pendingTask?.Stage == TaskStage.NeedsRevision ? lang.T("确认修改", "Needs revision") : lang.T("待验收", "In review"));
                var statusColor = work.AllTasksApproved ? ArgoPalette.Hex(0x16A47C) : ArgoPalette.Hex(0xE38827);
                var statusGlyph = work.AllTasksApproved ? "\uE73E" : "\uE916";
                var subtitle = pendingTask is not null
                    ? (pendingTask.LatestVersion?.ReviewNote is not null ? $"{_store.PersonName(pendingTask.ReviewerId)} 提出了修改意见" : $"{pendingTask.Id} {pendingTask.Title} · {pendingTask.Stage.Label(lang)}")
                    : work.Goal;

                listSection.Children.Add(CreateWorkbenchRow(
                    "\uE8A5", ArgoPalette.Hex(0x4168F6),
                    work.Title, subtitle,
                    work.Id, null,
                    statusText, statusColor, statusGlyph,
                    work.UpdatedAt.ToString("HH:mm"),
                    () =>
                    {
                        _store.SelectedWorkId = captured.Id;
                        _store.SelectedTaskId = pendingTask?.Id ?? captured.Tasks.FirstOrDefault()?.Id;
                        _navigate(NavDestination.Work);
                    }));
            }

            foreach (var run in _store.SpaceRuns)
            {
                var glyph = run.PlatformIds.Contains("gcal") ? "\uE787"
                    : run.PlatformIds.Contains("gmail") ? "\uE715"
                    : run.PlatformIds.Contains("notion") && !run.PlatformIds.Contains("github") ? "\uE8FD"
                    : "\uE9D2";
                var color = run.PlatformIds.Contains("gcal") ? ArgoPalette.Hex(0x7C5CFF)
                    : run.PlatformIds.Contains("gmail") ? ArgoPalette.Hex(0x16A47C)
                    : run.PlatformIds.Contains("notion") && !run.PlatformIds.Contains("github") ? ArgoPalette.Hex(0xE38827)
                    : ArgoPalette.Hex(0x16A47C);

                listSection.Children.Add(CreateWorkbenchRow(
                    glyph, color,
                    run.Title, run.SummaryLine,
                    null, run.PlatformIds,
                    run.Status.Label(lang), ArgoPalette.Hex(0x16A47C), "\uE73E",
                    run.CreatedAt.ToString("HH:mm"),
                    () => _navigate(NavDestination.Panorama)));
            }
        }

        _container.Children.Add(listSection);
    }

    private Button CreateTabButton(int index, string title, int? count)
    {
        var active = _activeTab == index;
        var v = new StackPanel { Spacing = 8 };
        var row = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        row.Children.Add(new TextBlock
        {
            Text = title,
            FontSize = 14,
            FontWeight = active ? FontWeights.SemiBold : FontWeights.Medium,
            Foreground = active ? ArgoPalette.Ink : ArgoPalette.Secondary
        });
        if (count is > 0)
        {
            row.Children.Add(new Border
            {
                Background = ArgoPalette.AccentBg,
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(6, 1, 6, 1),
                Child = new TextBlock { Text = count.Value.ToString(), FontSize = 11, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Accent }
            });
        }
        v.Children.Add(row);
        v.Children.Add(new Border
        {
            Height = 2,
            Background = active ? ArgoPalette.Accent : new SolidColorBrush(Colors.Transparent),
            CornerRadius = new CornerRadius(1)
        });

        var btn = new Button
        {
            Content = v,
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            Padding = new Thickness(0, 4, 0, 0)
        };
        btn.Click += (_, _) => { _activeTab = index; Build(); };
        return btn;
    }

    private UIElement CreateWorkbenchRow(
        string glyph, Color iconColor, string title, string subtitle,
        string? tag, IReadOnlyList<string>? platforms,
        string statusText, Color statusColor, string statusGlyph, string time,
        Action onClick)
    {
        var wrapper = new StackPanel { Spacing = 0 };
        var grid = new Grid { ColumnSpacing = 14, Padding = new Thickness(4, 14, 4, 14) };
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(46) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var iconBox = new Border
        {
            Width = 38,
            Height = 38,
            CornerRadius = new CornerRadius(10),
            Background = new SolidColorBrush(Color.FromArgb(26, iconColor.R, iconColor.G, iconColor.B)),
            Child = ArgoUI.Icon(glyph, 15, new SolidColorBrush(iconColor))
        };
        Grid.SetColumn(iconBox, 0);
        grid.Children.Add(iconBox);

        var textCol = new StackPanel { Spacing = 3, VerticalAlignment = VerticalAlignment.Center };
        textCol.Children.Add(new TextBlock { Text = title, FontSize = 14.5, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
        textCol.Children.Add(new TextBlock { Text = subtitle, FontSize = 12.5, Foreground = ArgoPalette.Muted, TextTrimming = TextTrimming.CharacterEllipsis });
        Grid.SetColumn(textCol, 1);
        grid.Children.Add(textCol);

        if (!string.IsNullOrEmpty(tag))
        {
            var pill = ArgoUI.CreateTagPill(tag);
            Grid.SetColumn(pill, 2);
            grid.Children.Add(pill);
        }
        else if (platforms is { Count: > 0 })
        {
            var pRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 5, VerticalAlignment = VerticalAlignment.Center };
            foreach (var pid in platforms.Take(3))
                pRow.Children.Add(ArgoUI.CreatePlatformBadge(pid, 22));
            Grid.SetColumn(pRow, 2);
            grid.Children.Add(pRow);
        }

        var badge = ArgoUI.CreateStatusBadge(statusText, statusColor, statusGlyph);
        Grid.SetColumn(badge, 3);
        grid.Children.Add(badge);

        var timeTxt = new TextBlock
        {
            Text = time,
            FontSize = 12,
            FontFamily = ArgoTypography.MonoFont,
            Foreground = ArgoPalette.Muted,
            HorizontalAlignment = HorizontalAlignment.Right,
            VerticalAlignment = VerticalAlignment.Center
        };
        Grid.SetColumn(timeTxt, 4);
        grid.Children.Add(timeTxt);

        var chev = ArgoUI.Icon("\uE76C", 11, ArgoPalette.Muted);
        chev.VerticalAlignment = VerticalAlignment.Center;
        Grid.SetColumn(chev, 5);
        grid.Children.Add(chev);

        var btn = new Button
        {
            Content = grid,
            HorizontalAlignment = HorizontalAlignment.Stretch,
            HorizontalContentAlignment = HorizontalAlignment.Stretch,
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(10),
            Padding = new Thickness(0)
        };
        btn.Click += (_, _) => onClick();
        wrapper.Children.Add(btn);
        wrapper.Children.Add(ArgoUI.HDivider());
        return wrapper;
    }

    private void SubmitComposer()
    {
        var text = _promptText.Trim();
        if (string.IsNullOrEmpty(text)) return;
        if (_composerMode == 0)
        {
            _store.RunCrossPlatformGoal(text);
            _promptText = "";
            _selectedDocIds.Clear();
            _navigate(NavDestination.Panorama);
        }
        else if (_composerMode == 1)
        {
            _store.AskAssistant(text, _selectedDocIds);
            _promptText = "";
            _selectedDocIds.Clear();
            _navigate(NavDestination.Sessions);
        }
        else
        {
            _promptText = "";
            _onNewWork(text);
        }
    }
}

// ============================================================================
// 2. Messages Page (消息 — 3-column Studio chat with real avatars & bubbles)
// ============================================================================

public sealed class MessagesPage : Page
{
    private readonly ArgoStore _store;
    private readonly Action<NavDestination> _navigate;
    private int _roomFilter;
    private string _roomSearch = "";

    public MessagesPage(ArgoStore store, Action<NavDestination> navigate)
    {
        _store = store;
        _navigate = navigate;
        Background = ArgoPalette.Paper;
        Build();
    }

    private string RoomTitle(ChatRoom room)
    {
        if (room.Kind == ChatRoomKind.Assistant)
            return _store.Language.T("Argo 助手", "Argo Assistant");
        if (room.Kind == ChatRoomKind.Direct)
        {
            var other = room.ParticipantIds.FirstOrDefault(id => id != _store.CurrentUserId);
            return other is null ? room.Title : _store.PersonName(other);
        }
        return room.Title;
    }

    private FrameworkElement RoomAvatar(ChatRoom room, double size)
    {
        if (room.Kind == ChatRoomKind.Assistant) return ArgoUI.CreateAvatar("argo", "Argo", size);
        if (room.Kind == ChatRoomKind.Direct)
        {
            var other = room.ParticipantIds.FirstOrDefault(id => id != _store.CurrentUserId) ?? "lin";
            return ArgoUI.CreateAvatar(other, _store.PersonName(other), size, online: true);
        }
        return new Border
        {
            Width = size,
            Height = size,
            CornerRadius = new CornerRadius(size * 0.28),
            Background = ArgoPalette.AccentBg,
            Child = ArgoUI.Icon("\uE8BD", size * 0.45, ArgoPalette.Accent)
        };
    }

    private void Build()
    {
        var lang = _store.Language;
        var rooms = _store.VisibleRooms.Where(r =>
        {
            var okTab = _roomFilter switch
            {
                1 => r.Kind is ChatRoomKind.Assistant or ChatRoomKind.Direct,
                2 => r.Kind == ChatRoomKind.Channel,
                _ => true
            };
            var q = _roomSearch.Trim().ToLowerInvariant();
            return okTab && (string.IsNullOrEmpty(q) || RoomTitle(r).ToLowerInvariant().Contains(q) || r.Subtitle.ToLowerInvariant().Contains(q));
        }).ToList();

        var activeRoom = _store.VisibleRooms.FirstOrDefault(r => r.Id == _store.SelectedRoomId) ?? rooms.FirstOrDefault() ?? _store.VisibleRooms.FirstOrDefault();

        var root = new Grid();
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(274) });
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(270) });

        // Left: Conversation List (#FAFBFD)
        var leftCol = new Grid { Background = ArgoPalette.Surface };
        leftCol.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        leftCol.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        leftCol.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        leftCol.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

        var leftTitle = new TextBlock
        {
            Text = lang.T("消息", "Messages"),
            FontSize = 18,
            FontWeight = FontWeights.Bold,
            Foreground = ArgoPalette.Ink,
            Margin = new Thickness(16, 16, 16, 10)
        };
        Grid.SetRow(leftTitle, 0);
        leftCol.Children.Add(leftTitle);

        var searchBox = new TextBox
        {
            Text = _roomSearch,
            PlaceholderText = lang.T("搜索对话…", "Search chats…"),
            FontSize = 13,
            Background = ArgoPalette.Hover,
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(9),
            Margin = new Thickness(14, 0, 14, 10)
        };
        searchBox.TextChanged += (_, _) => { _roomSearch = searchBox.Text; Build(); };
        Grid.SetRow(searchBox, 1);
        leftCol.Children.Add(searchBox);

        var filterRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 4, Margin = new Thickness(14, 0, 14, 10) };
        filterRow.Children.Add(CreateFilterChip(0, lang.T("全部", "All")));
        filterRow.Children.Add(CreateFilterChip(1, lang.T("私信", "Direct")));
        filterRow.Children.Add(CreateFilterChip(2, lang.T("频道", "Channels")));
        Grid.SetRow(filterRow, 2);
        leftCol.Children.Add(filterRow);

        var roomStack = new StackPanel { Spacing = 3, Margin = new Thickness(10, 0, 10, 14) };
        if (rooms.Count == 0)
        {
            roomStack.Children.Add(new TextBlock
            {
                Text = lang.T("当前空间暂无消息会话", "No conversations yet"),
                FontSize = 12.5,
                Foreground = ArgoPalette.Muted,
                Margin = new Thickness(6, 8, 6, 0)
            });
        }
        foreach (var room in rooms)
        {
            var captured = room;
            var selected = room.Id == activeRoom?.Id;
            var lastMsg = _store.Messages.LastOrDefault(m => m.RoomId == room.Id);
            var unread = _store.UnreadCount(room.Id);

            var rowGrid = new Grid { ColumnSpacing = 11 };
            rowGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            rowGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            var av = RoomAvatar(room, 38);
            Grid.SetColumn(av, 0);
            rowGrid.Children.Add(av);

            var info = new StackPanel { Spacing = 3, VerticalAlignment = VerticalAlignment.Center };
            var topLine = new Grid();
            topLine.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            topLine.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            topLine.Children.Add(new TextBlock
            {
                Text = RoomTitle(room),
                FontSize = 13.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = selected ? ArgoPalette.Accent : ArgoPalette.Ink,
                TextTrimming = TextTrimming.CharacterEllipsis
            });
            if (lastMsg is not null)
            {
                var ts = new TextBlock { Text = lastMsg.Timestamp.ToString("HH:mm"), FontSize = 11, Foreground = ArgoPalette.Muted };
                Grid.SetColumn(ts, 1);
                topLine.Children.Add(ts);
            }
            info.Children.Add(topLine);

            var bottomLine = new Grid();
            bottomLine.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            bottomLine.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            bottomLine.Children.Add(new TextBlock
            {
                Text = lastMsg?.Text ?? room.Subtitle,
                FontSize = 12,
                Foreground = selected ? ArgoPalette.Secondary : ArgoPalette.Muted,
                TextTrimming = TextTrimming.CharacterEllipsis
            });
            if (unread > 0)
            {
                var uBadge = new Border
                {
                    Background = ArgoPalette.Accent,
                    CornerRadius = new CornerRadius(10),
                    Padding = new Thickness(6, 1, 6, 1),
                    Child = new TextBlock { Text = unread.ToString(), FontSize = 10.5, FontWeight = FontWeights.Bold, Foreground = new SolidColorBrush(Colors.White) }
                };
                Grid.SetColumn(uBadge, 1);
                bottomLine.Children.Add(uBadge);
            }
            info.Children.Add(bottomLine);

            Grid.SetColumn(info, 1);
            rowGrid.Children.Add(info);

            var rBtn = new Button
            {
                Content = rowGrid,
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Stretch,
                Background = selected ? ArgoPalette.AccentBg : new SolidColorBrush(Colors.Transparent),
                BorderThickness = new Thickness(0),
                CornerRadius = new CornerRadius(11),
                Padding = new Thickness(10, 9, 10, 9)
            };
            rBtn.Click += (_, _) =>
            {
                _store.SelectedRoomId = captured.Id;
                _store.MarkRoomRead(captured.Id);
                Build();
            };
            roomStack.Children.Add(rBtn);
        }
        var roomScroll = new ScrollViewer { Content = roomStack };
        Grid.SetRow(roomScroll, 3);
        leftCol.Children.Add(roomScroll);

        Grid.SetColumn(leftCol, 0);
        root.Children.Add(leftCol);

        var d1 = ArgoUI.VDivider();
        Grid.SetColumn(d1, 1);
        root.Children.Add(d1);

        // Center: Chat Canvas
        var center = new Grid { Background = ArgoPalette.Paper };
        center.RowDefinitions.Add(new RowDefinition { Height = new GridLength(62) });
        center.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        center.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        center.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

        if (activeRoom is not null)
        {
            var header = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 11, Padding = new Thickness(22, 0, 22, 0), VerticalAlignment = VerticalAlignment.Center };
            header.Children.Add(RoomAvatar(activeRoom, 34));
            var hText = new StackPanel { Spacing = 2, VerticalAlignment = VerticalAlignment.Center };
            var nameRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
            nameRow.Children.Add(new TextBlock { Text = RoomTitle(activeRoom), FontSize = 15, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
            if (activeRoom.Kind == ChatRoomKind.Assistant)
            {
                nameRow.Children.Add(new Border
                {
                    Background = ArgoPalette.AccentBg,
                    CornerRadius = new CornerRadius(5),
                    Padding = new Thickness(5, 1, 5, 1),
                    VerticalAlignment = VerticalAlignment.Center,
                    Child = new TextBlock { Text = "AI", FontSize = 10.5, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Accent }
                });
            }
            hText.Children.Add(nameRow);
            hText.Children.Add(new TextBlock { Text = activeRoom.Subtitle, FontSize = 12, Foreground = ArgoPalette.Muted });
            header.Children.Add(hText);
            Grid.SetRow(header, 0);
            center.Children.Add(header);

            var hd = ArgoUI.HDivider();
            Grid.SetRow(hd, 1);
            center.Children.Add(hd);

            var feed = new StackPanel { Spacing = 18, MaxWidth = 800, Margin = new Thickness(26, 20, 26, 16) };
            var roomMessages = _store.Messages.Where(m => m.RoomId == activeRoom.Id).ToList();
            if (roomMessages.Count == 0)
            {
                feed.Children.Add(ArgoUI.CreateEmptyState(
                    "\uE8BD",
                    lang.T("当前会话暂无消息", "No messages yet"),
                    lang.T("在下方输入消息即可开始沟通，聊天内容不会自动签收或修改事项版本。", "Send a message below to start chatting. Messages never auto-approve deliverables.")));
            }
            foreach (var msg in roomMessages)
            {
                var isMine = msg.SenderId == _store.CurrentUserId;
                var msgGrid = new Grid { ColumnSpacing = 11, HorizontalAlignment = isMine ? HorizontalAlignment.Right : HorizontalAlignment.Left };
                msgGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                msgGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

                if (!isMine)
                {
                    var av = ArgoUI.CreateAvatar(msg.SenderId, _store.PersonName(msg.SenderId), 32);
                    av.VerticalAlignment = VerticalAlignment.Top;
                    Grid.SetColumn(av, 0);
                    msgGrid.Children.Add(av);
                }

                var bubbleStack = new StackPanel { Spacing = 5, MaxWidth = 540 };
                var meta = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, HorizontalAlignment = isMine ? HorizontalAlignment.Right : HorizontalAlignment.Left };
                meta.Children.Add(new TextBlock { Text = _store.PersonName(msg.SenderId), FontSize = 12, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Secondary });
                meta.Children.Add(new TextBlock { Text = msg.Timestamp.ToString("HH:mm"), FontSize = 11, Foreground = ArgoPalette.Muted });
                bubbleStack.Children.Add(meta);

                var bubbleBody = new StackPanel { Spacing = 8 };
                bubbleBody.Children.Add(new TextBlock
                {
                    Text = msg.Text,
                    FontSize = 13.5,
                    Foreground = ArgoPalette.Ink,
                    TextWrapping = TextWrapping.Wrap,
                    IsTextSelectionEnabled = true
                });

                if (msg.WorkId is not null && msg.TaskId is not null)
                {
                    var wid = msg.WorkId;
                    var tid = msg.TaskId;
                    var openBtn = ArgoUI.CreateSecondaryButton(lang.T($"前往处理 {wid} · {tid}", $"Open {wid} · {tid}"), "\uE8A7");
                    openBtn.Click += (_, _) =>
                    {
                        _store.SelectedWorkId = wid;
                        _store.SelectedTaskId = tid;
                        _navigate(NavDestination.Work);
                    };
                    bubbleBody.Children.Add(openBtn);
                }

                bubbleStack.Children.Add(new Border
                {
                    Background = isMine ? ArgoPalette.BubbleMine : ArgoPalette.BubbleOther,
                    CornerRadius = isMine ? new CornerRadius(14, 4, 14, 14) : new CornerRadius(4, 14, 14, 14),
                    Padding = new Thickness(14, 10, 14, 10),
                    Child = bubbleBody
                });

                Grid.SetColumn(bubbleStack, isMine ? 0 : 1);
                msgGrid.Children.Add(bubbleStack);
                feed.Children.Add(msgGrid);
            }

            var feedScroll = new ScrollViewer { Content = feed };
            Grid.SetRow(feedScroll, 2);
            center.Children.Add(feedScroll);

            // Floating Composer
            var composerCard = new Border
            {
                Background = ArgoPalette.Paper,
                BorderBrush = ArgoPalette.Border,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(15),
                Padding = new Thickness(14, 10, 12, 10),
                Margin = new Thickness(26, 6, 26, 18),
                MaxWidth = 800
            };
            var cGrid = new Grid { ColumnSpacing = 10 };
            cGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            cGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var input = new TextBox
            {
                PlaceholderText = activeRoom.Kind == ChatRoomKind.Assistant
                    ? lang.T("告诉 Argo 你的需求，或输入任务要求…", "Tell Argo what you need…")
                    : lang.T($"发消息给 {RoomTitle(activeRoom)}…（聊天讨论不会自动签收任务）", $"Message {RoomTitle(activeRoom)}…"),
                FontSize = 13.5,
                Background = new SolidColorBrush(Colors.Transparent),
                BorderThickness = new Thickness(0)
            };
            Grid.SetColumn(input, 0);
            cGrid.Children.Add(input);

            var sendBtn = new Button
            {
                Width = 34,
                Height = 34,
                CornerRadius = new CornerRadius(10),
                Background = ArgoPalette.Accent,
                BorderThickness = new Thickness(0),
                Padding = new Thickness(0),
                Content = ArgoUI.Icon("\uE74A", 13.5, new SolidColorBrush(Colors.White))
            };
            sendBtn.Click += (_, _) =>
            {
                if (string.IsNullOrWhiteSpace(input.Text)) return;
                _store.SendMessage(activeRoom.Id, input.Text);
                Build();
            };
            Grid.SetColumn(sendBtn, 1);
            cGrid.Children.Add(sendBtn);
            composerCard.Child = cGrid;
            Grid.SetRow(composerCard, 3);
            center.Children.Add(composerCard);
        }
        else
        {
            var emptyCenter = ArgoUI.CreateEmptyState(
                "\uE8BD",
                lang.T("当前空间暂无消息会话", "No message threads yet"),
                lang.T("可前往工作台与 Argo 直接协作，或待成员加入空间后发起沟通。", "Head to Workbench to collaborate with Argo, or start a conversation once members join."));
            Grid.SetRow(emptyCenter, 2);
            center.Children.Add(emptyCenter);
        }

        Grid.SetColumn(center, 2);
        root.Children.Add(center);

        var d2 = ArgoUI.VDivider();
        Grid.SetColumn(d2, 3);
        root.Children.Add(d2);

        // Right: Assistant Inbox Panel
        var inboxPanel = new StackPanel { Spacing = 10, Padding = new Thickness(16), Background = ArgoPalette.Surface };
        inboxPanel.Children.Add(new TextBlock
        {
            Text = lang.T($"助手收件箱 ({_store.PendingInboxItems.Count})", $"Assistant Inbox ({_store.PendingInboxItems.Count})"),
            FontSize = 14.5,
            FontWeight = FontWeights.SemiBold,
            Foreground = ArgoPalette.Ink
        });
        if (_store.PendingInboxItems.Count == 0)
        {
            inboxPanel.Children.Add(new TextBlock
            {
                Text = lang.T("当前没有待处理事项。", "No pending items."),
                FontSize = 12.5,
                Foreground = ArgoPalette.Muted
            });
        }
        else
        {
            foreach (var item in _store.PendingInboxItems)
            {
                var captured = item;
                var cardStack = new StackPanel { Spacing = 6 };
                cardStack.Children.Add(ArgoUI.CreateTagPill(item.WorkId));
                cardStack.Children.Add(new TextBlock { Text = item.WorkTitle, FontSize = 13.5, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap });
                cardStack.Children.Add(new TextBlock { Text = $"{item.TaskId} · {item.TaskTitle}", FontSize = 12, Foreground = ArgoPalette.Secondary });
                var goBtn = ArgoUI.CreatePrimaryButton(item.ActionLabel(lang));
                goBtn.HorizontalAlignment = HorizontalAlignment.Stretch;
                goBtn.Click += (_, _) =>
                {
                    _store.SelectedWorkId = captured.WorkId;
                    _store.SelectedTaskId = captured.TaskId;
                    _navigate(NavDestination.Work);
                };
                cardStack.Children.Add(goBtn);
                inboxPanel.Children.Add(ArgoUI.CreateCard(cardStack, new Thickness(12), 12));
            }
        }

        Grid.SetColumn(inboxPanel, 4);
        root.Children.Add(inboxPanel);

        Content = root;
    }

    private Button CreateFilterChip(int idx, string title)
    {
        var active = _roomFilter == idx;
        var btn = new Button
        {
            Content = new TextBlock { Text = title, FontSize = 12, FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal, Foreground = active ? ArgoPalette.Accent : ArgoPalette.Secondary },
            Background = active ? ArgoPalette.AccentBg : new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(7),
            Padding = new Thickness(10, 5, 10, 5)
        };
        btn.Click += (_, _) => { _roomFilter = idx; Build(); };
        return btn;
    }
}

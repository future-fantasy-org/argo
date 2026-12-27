using Argo.Core;
using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;

namespace Argo.Windows.Views;

// ============================================================================
// 1. Panorama Page (执行全景 — 1:1 parity with Argo-执行全景.png & macOS)
// ============================================================================

public sealed class PanoramaPage : Page
{
    private readonly ArgoStore _store;
    private readonly Action _onNewTask;
    private readonly Action<string> _onTurnIntoWork;
    private readonly Action<NavDestination> _navigate;

    private RunStatus? _filterStatus;
    private string _query = "";
    private bool _sideBySide = true;
    private bool _superAgentMode = false;
    private readonly List<string> _comparedIds = [];

    public PanoramaPage(ArgoStore store, Action onNewTask, Action<string> onTurnIntoWork, Action<NavDestination> navigate)
    {
        _store = store;
        _onNewTask = onNewTask;
        _onTurnIntoWork = onTurnIntoWork;
        _navigate = navigate;
        Background = ArgoPalette.Paper;
        Build();
    }

    private void Build()
    {
        var lang = _store.Language;
        var q = _query.Trim().ToLowerInvariant();
        var filteredRuns = _store.SpaceRuns.Where(r =>
            (_filterStatus is null || r.Status == _filterStatus) &&
            (string.IsNullOrEmpty(q) || r.Title.ToLowerInvariant().Contains(q) || r.SummaryLine.ToLowerInvariant().Contains(q)))
            .ToList();

        var compared = _comparedIds
            .Select(id => filteredRuns.FirstOrDefault(r => r.Id == id))
            .Where(r => r is not null)
            .Cast<AgentRun>()
            .ToList();
        if (compared.Count == 0) compared = filteredRuns.Take(3).ToList();

        var root = new StackPanel { Spacing = 20, Padding = new Thickness(28, 22, 28, 32) };

        // Header
        var header = new Grid();
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        header.Children.Add(new TextBlock
        {
            Text = lang.T("执行全景", "Execution Panorama"),
            FontSize = 22,
            FontWeight = FontWeights.Bold,
            Foreground = ArgoPalette.Ink,
            VerticalAlignment = VerticalAlignment.Center
        });
        var headerActions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
        var saBtn = new Button
        {
            Content = _superAgentMode ? lang.T("返回示例全景", "Demo panorama") : lang.T("Super-Agent (DSH)", "Super-Agent (DSH)"),
            Background = _superAgentMode ? ArgoPalette.Accent : ArgoPalette.Soft,
            Foreground = _superAgentMode ? new SolidColorBrush(Colors.White) : ArgoPalette.Ink
        };
        saBtn.Click += (_, _) => { _superAgentMode = !_superAgentMode; Build(); };
        headerActions.Children.Add(saBtn);

        var newBtn = ArgoUI.CreatePrimaryButton(lang.T("新建任务", "New task"), "\uE710");
        newBtn.Click += (_, _) => _onNewTask();
        headerActions.Children.Add(newBtn);
        Grid.SetColumn(headerActions, 1);
        header.Children.Add(headerActions);

        if (_superAgentMode)
        {
            var grid = new Grid();
            grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            grid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
            var topWrap = new Border { Padding = new Thickness(28, 18, 28, 8), Child = header };
            Grid.SetRow(topWrap, 0);
            grid.Children.Add(topWrap);
            var saControl = new SuperAgentWorkbenchControl(_store, _onTurnIntoWork);
            Grid.SetRow(saControl, 1);
            grid.Children.Add(saControl);
            Content = grid;
            return;
        }
        root.Children.Add(header);

        // Filter & Search bar
        var filterBar = new Grid();
        filterBar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        filterBar.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        filterBar.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var chips = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        chips.Children.Add(StatusChip(null, lang.T("全部", "All")));
        chips.Children.Add(StatusChip(RunStatus.Running, lang.T("执行中 0", "Running 0")));
        chips.Children.Add(StatusChip(RunStatus.Completed, lang.T("已完成", "Completed")));
        chips.Children.Add(StatusChip(RunStatus.Archived, lang.T("归档", "Archived")));
        Grid.SetColumn(chips, 0);
        filterBar.Children.Add(chips);

        var search = new TextBox
        {
            Text = _query,
            PlaceholderText = lang.T("搜索任务、平台或结果", "Search runs, apps, or results"),
            Width = 240,
            FontSize = 13,
            Background = ArgoPalette.Soft,
            BorderBrush = ArgoPalette.Line,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(9)
        };
        search.TextChanged += (_, _) => { _query = search.Text; Build(); };
        Grid.SetColumn(search, 2);
        filterBar.Children.Add(search);
        root.Children.Add(filterBar);

        // Section Header + View Toggle
        var secHeader = new Grid();
        secHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        secHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        secHeader.Children.Add(new TextBlock
        {
            Text = lang.T($"平台调度  {filteredRuns.Count}", $"Platform runs  {filteredRuns.Count}"),
            FontSize = 15,
            FontWeight = FontWeights.SemiBold,
            Foreground = ArgoPalette.Ink,
            VerticalAlignment = VerticalAlignment.Center
        });

        var toggleRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10, VerticalAlignment = VerticalAlignment.Center };
        var latest3 = new Button
        {
            Content = new TextBlock { Text = lang.T("最近三项", "Latest 3"), FontSize = 12.5, FontWeight = FontWeights.Medium, Foreground = ArgoPalette.Accent },
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            Padding = new Thickness(6, 4, 6, 4)
        };
        latest3.Click += (_, _) =>
        {
            _comparedIds.Clear();
            _comparedIds.AddRange(filteredRuns.Take(3).Select(r => r.Id));
            Build();
        };
        toggleRow.Children.Add(latest3);

        var modeBox = new Border
        {
            Background = ArgoPalette.Soft,
            CornerRadius = new CornerRadius(8),
            Padding = new Thickness(2),
            Child = BuildViewToggle()
        };
        toggleRow.Children.Add(modeBox);
        Grid.SetColumn(toggleRow, 1);
        secHeader.Children.Add(toggleRow);
        root.Children.Add(secHeader);

        // Compare Chips + 3-Column Comparison Cards
        if (_sideBySide && filteredRuns.Count > 0)
        {
            var hintAndChips = new StackPanel { Spacing = 8 };
            hintAndChips.Children.Add(new TextBlock
            {
                Text = lang.T($"{compared.Count} / 3 · 再选一项会替换最先选中的任务。", $"{compared.Count} / 3 · Selecting a fourth replaces the earliest one."),
                FontSize = 12,
                Foreground = ArgoPalette.Muted
            });
            var chipStrip = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
            foreach (var run in filteredRuns)
            {
                var captured = run;
                var chosen = compared.Any(c => c.Id == run.Id);
                var cInner = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 5 };
                if (chosen) cInner.Children.Add(ArgoUI.Icon("\uE73E", 10.5, ArgoPalette.Accent));
                cInner.Children.Add(new TextBlock
                {
                    Text = $"{run.Title} {run.CreatedAt:HH:mm}",
                    FontSize = 12.5,
                    FontWeight = chosen ? FontWeights.SemiBold : FontWeights.Normal,
                    Foreground = chosen ? ArgoPalette.Accent : ArgoPalette.Secondary
                });
                var btn = new Button
                {
                    Content = cInner,
                    Background = chosen ? ArgoPalette.AccentBg : ArgoPalette.Paper,
                    BorderBrush = chosen ? ArgoPalette.Brush(0x4168F6, 90) : ArgoPalette.Line,
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(14),
                    Padding = new Thickness(11, 5.5, 11, 5.5)
                };
                btn.Click += (_, _) =>
                {
                    var list = compared.Select(x => x.Id).ToList();
                    if (list.Contains(captured.Id)) list.Remove(captured.Id);
                    else { if (list.Count >= 3) list.RemoveAt(0); list.Add(captured.Id); }
                    _comparedIds.Clear();
                    _comparedIds.AddRange(list);
                    Build();
                };
                chipStrip.Children.Add(btn);
            }
            hintAndChips.Children.Add(new ScrollViewer { Content = chipStrip, HorizontalScrollBarVisibility = ScrollBarVisibility.Auto, VerticalScrollBarVisibility = ScrollBarVisibility.Disabled });
            root.Children.Add(hintAndChips);

            // 3-Column Grid (matching Argo-执行全景.png)
            var cardsGrid = new Grid { ColumnSpacing = 14 };
            for (int i = 0; i < Math.Max(1, compared.Count); i++)
                cardsGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            for (int i = 0; i < compared.Count; i++)
            {
                var card = BuildPanoramaCard(compared[i]);
                Grid.SetColumn(card, i);
                cardsGrid.Children.Add(card);
            }
            root.Children.Add(cardsGrid);
        }
        else if (filteredRuns.Count > 0)
        {
            var listStack = new StackPanel { Spacing = 0 };
            foreach (var run in filteredRuns)
            {
                var captured = run;
                var row = new Grid { ColumnSpacing = 12, Padding = new Thickness(8, 12, 8, 12) };
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

                var b = ArgoUI.CreateStatusBadge(run.Status.Label(lang), ArgoPalette.Hex(0x16A47C), "\uE73E");
                Grid.SetColumn(b, 0);
                row.Children.Add(b);

                var info = new StackPanel { Spacing = 2 };
                info.Children.Add(new TextBlock { Text = run.Title, FontSize = 14, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
                info.Children.Add(new TextBlock { Text = run.SummaryLine, FontSize = 12.5, Foreground = ArgoPalette.Muted });
                Grid.SetColumn(info, 1);
                row.Children.Add(info);

                var dur = new TextBlock { Text = run.DurationLabel, FontSize = 12, Foreground = ArgoPalette.Muted, VerticalAlignment = VerticalAlignment.Center };
                Grid.SetColumn(dur, 2);
                row.Children.Add(dur);

                var btn = new Button
                {
                    Content = row,
                    HorizontalAlignment = HorizontalAlignment.Stretch,
                    HorizontalContentAlignment = HorizontalAlignment.Stretch,
                    Background = new SolidColorBrush(Colors.Transparent),
                    BorderThickness = new Thickness(0)
                };
                btn.Click += (_, _) => _ = ShowRunDetailAsync(captured);
                listStack.Children.Add(btn);
                listStack.Children.Add(ArgoUI.HDivider());
            }
            root.Children.Add(listStack);
        }

        // My Assigned Tasks underneath (matching bottom of Argo-执行全景.png)
        var myTasks = _store.SpaceWorks
            .SelectMany(w => w.Tasks.Where(t => t.AssigneeId == _store.CurrentUserId).Select(t => (Work: w, Task: t)))
            .ToList();

        var mySection = new StackPanel { Spacing = 10, Margin = new Thickness(0, 6, 0, 0) };
        var myHeader = new Grid();
        myHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        myHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        myHeader.Children.Add(new TextBlock { Text = lang.T("我经办的任务", "My assigned tasks"), FontSize = 15, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
        var allBtn = new Button
        {
            Content = new TextBlock { Text = lang.T("全部事项 >", "All work >"), FontSize = 12.5, FontWeight = FontWeights.Medium, Foreground = ArgoPalette.Accent },
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0)
        };
        allBtn.Click += (_, _) => _navigate(NavDestination.Work);
        Grid.SetColumn(allBtn, 1);
        myHeader.Children.Add(allBtn);
        mySection.Children.Add(myHeader);

        foreach (var (work, task) in myTasks)
        {
            var cw = work;
            var ct = task;
            var row = new Grid { ColumnSpacing = 12 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var ic = new Border
            {
                Width = 34, Height = 34, CornerRadius = new CornerRadius(9),
                Background = ArgoPalette.AccentBg,
                Child = ArgoUI.Icon("\uE8A5", 14, ArgoPalette.Accent)
            };
            Grid.SetColumn(ic, 0);
            row.Children.Add(ic);

            var txt = new StackPanel { Spacing = 2, VerticalAlignment = VerticalAlignment.Center };
            txt.Children.Add(new TextBlock { Text = $"{task.Id} · {task.Title}（{work.Title}）", FontSize = 13.5, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
            txt.Children.Add(new TextBlock { Text = $"{task.SessionId} · {lang.T("验收人", "Reviewer")} {_store.PersonName(task.ReviewerId)}", FontSize = 12, Foreground = ArgoPalette.Muted });
            Grid.SetColumn(txt, 1);
            row.Children.Add(txt);

            var badge = ArgoUI.CreateStatusBadge(task.Stage.Label(lang),
                task.Stage == TaskStage.Approved ? ArgoPalette.Hex(0x16A47C) : ArgoPalette.Hex(0xE38827),
                task.Stage == TaskStage.Approved ? "\uE73E" : "\uE916");
            Grid.SetColumn(badge, 2);
            row.Children.Add(badge);

            if (task.LatestVersion is not null)
            {
                var vPill = ArgoUI.CreateTagPill($"v{task.LatestVersion.Version}");
                Grid.SetColumn(vPill, 3);
                row.Children.Add(vPill);
            }

            var chev = ArgoUI.Icon("\uE76C", 11, ArgoPalette.Muted);
            chev.VerticalAlignment = VerticalAlignment.Center;
            Grid.SetColumn(chev, 4);
            row.Children.Add(chev);

            var cardBtn = new Button
            {
                Content = row,
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Stretch,
                Background = ArgoPalette.Paper,
                BorderBrush = ArgoPalette.Line,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(14, 11, 14, 11)
            };
            cardBtn.Click += (_, _) =>
            {
                _store.SelectedWorkId = cw.Id;
                _store.SelectedTaskId = ct.Id;
                _navigate(NavDestination.Work);
            };
            mySection.Children.Add(cardBtn);
        }

        root.Children.Add(mySection);
        Content = new ScrollViewer { Content = root, Background = ArgoPalette.Paper };
    }

    private Border BuildPanoramaCard(AgentRun run)
    {
        var lang = _store.Language;
        var card = new StackPanel { Spacing = 12 };

        // Top row: badge + duration + popout
        var top = new Grid();
        top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        top.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var st = ArgoUI.CreateStatusBadge(run.Status.Label(lang), ArgoPalette.Hex(0x16A47C), "\uE73E");
        Grid.SetColumn(st, 0);
        top.Children.Add(st);

        var dur = new TextBlock
        {
            Text = run.DurationLabel,
            FontSize = 11.5,
            FontFamily = new FontFamily("Cascadia Mono, Consolas"),
            Foreground = ArgoPalette.Muted,
            VerticalAlignment = VerticalAlignment.Center,
            Margin = new Thickness(0, 0, 8, 0)
        };
        Grid.SetColumn(dur, 2);
        top.Children.Add(dur);

        var popBtn = new Button
        {
            Content = ArgoUI.Icon("\uE8A7", 11.5, ArgoPalette.Muted),
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            Padding = new Thickness(4)
        };
        popBtn.Click += (_, _) => _ = ShowRunDetailAsync(run);
        Grid.SetColumn(popBtn, 3);
        top.Children.Add(popBtn);
        card.Children.Add(top);

        // Title + timestamp
        var titleBlock = new StackPanel { Spacing = 3 };
        titleBlock.Children.Add(new TextBlock { Text = run.Title, FontSize = 15, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink });
        titleBlock.Children.Add(new TextBlock { Text = $"{lang.T("今天", "Today")} {run.CreatedAt:HH:mm} · {run.TriggerLabel}", FontSize = 11.5, Foreground = ArgoPalette.Muted });
        card.Children.Add(titleBlock);

        // Step 1: Parallel collect sources
        var s1Header = new Grid();
        s1Header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        s1Header.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        s1Header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var b1 = StepCircle("1");
        Grid.SetColumn(b1, 0);
        s1Header.Children.Add(b1);
        var l1 = new TextBlock { Text = lang.T("并行收集资料", "Collect sources"), FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, Margin = new Thickness(8, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
        Grid.SetColumn(l1, 1);
        s1Header.Children.Add(l1);
        var c1 = new TextBlock { Text = $"{run.PlatformIds.Count} / {run.PlatformIds.Count}", FontSize = 11, FontFamily = new FontFamily("Cascadia Mono, Consolas"), Foreground = ArgoPalette.Muted, VerticalAlignment = VerticalAlignment.Center };
        Grid.SetColumn(c1, 2);
        s1Header.Children.Add(c1);
        card.Children.Add(s1Header);

        // Nested platform cards
        var platList = new StackPanel { Spacing = 7, Margin = new Thickness(12, 0, 0, 0) };
        foreach (var pid in run.PlatformIds)
        {
            var conn = _store.Platforms.FirstOrDefault(p => p.Id == pid);
            var pGrid = new Grid { ColumnSpacing = 9 };
            pGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            pGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            pGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var pIcon = ArgoUI.CreatePlatformBadge(pid, 24);
            Grid.SetColumn(pIcon, 0);
            pGrid.Children.Add(pIcon);

            var pTxt = new StackPanel { Spacing = 1, VerticalAlignment = VerticalAlignment.Center };
            pTxt.Children.Add(new TextBlock { Text = conn?.Name ?? pid, FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
            pTxt.Children.Add(new TextBlock { Text = conn?.ScopeLabel ?? lang.T("只读快照", "Read-only snapshot"), FontSize = 10.5, Foreground = ArgoPalette.Muted, TextTrimming = TextTrimming.CharacterEllipsis });
            Grid.SetColumn(pTxt, 1);
            pGrid.Children.Add(pTxt);

            var ok = ArgoUI.Icon("\uE73E", 12, ArgoPalette.Good);
            ok.VerticalAlignment = VerticalAlignment.Center;
            Grid.SetColumn(ok, 2);
            pGrid.Children.Add(ok);

            platList.Children.Add(new Border
            {
                Background = ArgoPalette.Paper,
                BorderBrush = ArgoPalette.Line,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(9),
                Padding = new Thickness(10, 8, 10, 8),
                Child = pGrid
            });
        }
        card.Children.Add(platList);

        // Step 2 & Step 3
        card.Children.Add(StepDoneRow("2", lang.T("整理与核对", "Synthesize & cite")));
        card.Children.Add(StepDoneRow("3", lang.T("生成结果", "Draft output")));

        // View result link
        var viewLink = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 5 };
        viewLink.Children.Add(new TextBlock { Text = lang.T("查看结果", "View result"), FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Accent });
        viewLink.Children.Add(ArgoUI.Icon("\uE72A", 11, ArgoPalette.Accent));
        var viewBtn = new Button
        {
            Content = viewLink,
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            Padding = new Thickness(0, 4, 0, 0)
        };
        viewBtn.Click += (_, _) => _ = ShowRunDetailAsync(run);
        card.Children.Add(viewBtn);

        return ArgoUI.CreateCard(card, new Thickness(16), 14, ArgoPalette.Surface);
    }

    private static Border StepCircle(string num) => new()
    {
        Width = 18,
        Height = 18,
        CornerRadius = new CornerRadius(9),
        Background = ArgoPalette.GoodBg,
        Child = new TextBlock
        {
            Text = num,
            FontSize = 10.5,
            FontWeight = FontWeights.Bold,
            Foreground = ArgoPalette.Good,
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center
        }
    };

    private static Grid StepDoneRow(string num, string title)
    {
        var g = new Grid();
        g.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        g.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        g.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var c = StepCircle(num);
        Grid.SetColumn(c, 0);
        g.Children.Add(c);
        var t = new TextBlock { Text = title, FontSize = 12.5, Foreground = ArgoPalette.Secondary, Margin = new Thickness(8, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center };
        Grid.SetColumn(t, 1);
        g.Children.Add(t);
        var ok = ArgoUI.Icon("\uE73E", 11, ArgoPalette.Good);
        ok.VerticalAlignment = VerticalAlignment.Center;
        Grid.SetColumn(ok, 2);
        g.Children.Add(ok);
        return g;
    }

    private StackPanel BuildViewToggle()
    {
        var sp = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 2 };
        var bList = new Button
        {
            Width = 28, Height = 26, Padding = new Thickness(0), BorderThickness = new Thickness(0), CornerRadius = new CornerRadius(6),
            Background = !_sideBySide ? ArgoPalette.AccentBg : new SolidColorBrush(Colors.Transparent),
            Content = ArgoUI.Icon("\uE8FD", 12.5, !_sideBySide ? ArgoPalette.Accent : ArgoPalette.Muted)
        };
        bList.Click += (_, _) => { _sideBySide = false; Build(); };

        var bCols = new Button
        {
            Width = 28, Height = 26, Padding = new Thickness(0), BorderThickness = new Thickness(0), CornerRadius = new CornerRadius(6),
            Background = _sideBySide ? ArgoPalette.AccentBg : new SolidColorBrush(Colors.Transparent),
            Content = ArgoUI.Icon("\uE8A9", 12.5, _sideBySide ? ArgoPalette.Accent : ArgoPalette.Muted)
        };
        bCols.Click += (_, _) => { _sideBySide = true; Build(); };

        sp.Children.Add(bList);
        sp.Children.Add(bCols);
        return sp;
    }

    private Button StatusChip(RunStatus? status, string title)
    {
        var active = _filterStatus == status;
        var btn = new Button
        {
            Content = new TextBlock { Text = title, FontSize = 12.5, FontWeight = active ? FontWeights.SemiBold : FontWeights.Medium, Foreground = active ? ArgoPalette.Accent : ArgoPalette.Secondary },
            Background = active ? ArgoPalette.AccentBg : new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(8),
            Padding = new Thickness(11, 6, 11, 6)
        };
        btn.Click += (_, _) => { _filterStatus = status; Build(); };
        return btn;
    }

    private async Task ShowRunDetailAsync(AgentRun run)
    {
        var lang = _store.Language;
        var sp = new StackPanel { Spacing = 12, Width = 540 };
        sp.Children.Add(new TextBlock { Text = $"{run.DurationLabel} · {run.TriggerLabel}", FontSize = 12, Foreground = ArgoPalette.Muted });
        sp.Children.Add(ArgoUI.CreateCard(new TextBlock { Text = run.Prompt, FontSize = 13, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap }, new Thickness(12), 10, ArgoPalette.Soft));
        sp.Children.Add(ArgoUI.CreateCard(new TextBlock { Text = run.ResultBody, FontSize = 13.5, Foreground = ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap, IsTextSelectionEnabled = true }, new Thickness(14), 12));

        var dlg = new ContentDialog
        {
            Title = run.Title,
            Content = sp,
            PrimaryButtonText = lang.T("转为事项交给同事验收", "Turn into work item"),
            CloseButtonText = lang.T("关闭", "Close"),
            XamlRoot = XamlRoot
        };
        if (await dlg.ShowAsync() == ContentDialogResult.Primary)
            _onTurnIntoWork(run.ResultBody);
    }
}

// ============================================================================
// 2. Automations Page (自动化)
// ============================================================================

public sealed class AutomationsPage : Page
{
    private readonly ArgoStore _store;
    private readonly Action<NavDestination> _navigate;
    private string? _selectedId;

    public AutomationsPage(ArgoStore store, Action<NavDestination> navigate)
    {
        _store = store;
        _navigate = navigate;
        Background = ArgoPalette.Paper;
        Build();
    }

    private void Build()
    {
        var lang = _store.Language;
        var plans = _store.SpaceAutomations;
        var current = plans.FirstOrDefault(p => p.Id == _selectedId) ?? plans.FirstOrDefault();

        var root = new Grid();
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(280) });
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

        var left = new StackPanel { Spacing = 8, Padding = new Thickness(12), Background = ArgoPalette.Surface };
        left.Children.Add(new TextBlock { Text = lang.T($"自动化 ({plans.Count})", $"Automations ({plans.Count})"), FontSize = 16, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink, Margin = new Thickness(4, 4, 4, 8) });
        foreach (var p in plans)
        {
            var captured = p;
            var sel = p.Id == current?.Id;
            var stack = new StackPanel { Spacing = 6 };
            var top = new Grid();
            top.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            top.Children.Add(new TextBlock { Text = p.Title, FontSize = 13.5, FontWeight = FontWeights.SemiBold, Foreground = sel ? ArgoPalette.Accent : ArgoPalette.Ink });
            var b = ArgoUI.CreateStatusBadge(p.Enabled ? lang.T("运行中", "Active") : lang.T("已暂停", "Paused"), p.Enabled ? ArgoPalette.Hex(0x16A47C) : ArgoPalette.Hex(0x8A94A6), p.Enabled ? "\uE945" : "\uE769");
            Grid.SetColumn(b, 1);
            top.Children.Add(b);
            stack.Children.Add(top);
            stack.Children.Add(new TextBlock { Text = p.ScheduleLabel, FontSize = 12, Foreground = ArgoPalette.Muted });

            var btn = new Button
            {
                Content = stack,
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Stretch,
                Background = sel ? ArgoPalette.AccentBg : ArgoPalette.Paper,
                BorderBrush = ArgoPalette.Line,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(11),
                Padding = new Thickness(12)
            };
            btn.Click += (_, _) => { _selectedId = captured.Id; Build(); };
            left.Children.Add(btn);
        }
        if (plans.Count == 0)
        {
            left.Children.Add(new TextBlock
            {
                Text = lang.T("当前空间暂无定时计划", "No scheduled plans yet"),
                FontSize = 12.5,
                Foreground = ArgoPalette.Muted,
                Margin = new Thickness(4, 4, 4, 0)
            });
        }
        Grid.SetColumn(left, 0);
        root.Children.Add(left);

        var div = ArgoUI.VDivider();
        Grid.SetColumn(div, 1);
        root.Children.Add(div);

        var right = new StackPanel { Spacing = 18, Padding = new Thickness(28), Background = ArgoPalette.Paper };
        if (current is not null)
        {
            var head = new Grid();
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var titles = new StackPanel { Spacing = 4 };
            titles.Children.Add(new TextBlock { Text = current.Title, FontSize = 22, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink });
            titles.Children.Add(new TextBlock { Text = $"{current.ScheduleLabel} · {TimeZoneInfo.Local.Id}", FontSize = 13, Foreground = ArgoPalette.Muted });
            head.Children.Add(titles);

            var btns = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
            var toggleBtn = ArgoUI.CreateSecondaryButton(current.Enabled ? lang.T("暂停计划", "Pause") : lang.T("启用计划", "Enable"));
            toggleBtn.Click += (_, _) => { _store.ToggleAutomation(current.Id); Build(); };
            var runBtn = ArgoUI.CreatePrimaryButton(lang.T("立即运行", "Run now"));
            runBtn.Click += (_, _) =>
            {
                _store.RunCrossPlatformGoal(current.Prompt, current.Title, current.PlatformIds, lang.T("定时手动触发", "Manual run"));
                _navigate(NavDestination.Panorama);
            };
            btns.Children.Add(toggleBtn);
            btns.Children.Add(runBtn);
            Grid.SetColumn(btns, 1);
            head.Children.Add(btns);
            right.Children.Add(head);

            right.Children.Add(new TextBlock { Text = lang.T("执行目标", "Prompt"), FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Secondary });
            right.Children.Add(ArgoUI.CreateCard(new TextBlock { Text = current.Prompt, FontSize = 14, Foreground = ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap }, new Thickness(14), 11, ArgoPalette.Surface));

            right.Children.Add(new TextBlock { Text = lang.T("未来三次运行预览（只读不自动写回）", "Next 3 scheduled runs (read-only)"), FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Secondary });
            var nr = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
            foreach (var t in current.NextRuns) nr.Children.Add(ArgoUI.CreateTagPill(t));
            right.Children.Add(nr);
        }
        else
        {
            right.Children.Add(ArgoUI.CreateEmptyState(
                "\uE945",
                lang.T("当前空间暂无定时计划", "No scheduled automations"),
                lang.T("当前空间尚未创建定时自动化计划，系统不会在后台静默发起未授权执行。", "No scheduled automations are configured in this space yet.")));
        }

        Grid.SetColumn(right, 2);
        root.Children.Add(right);
        Content = root;
    }
}

// ============================================================================
// 3. Platforms Page (平台连接)
// ============================================================================

public sealed class PlatformsPage : Page
{
    private readonly ArgoStore _store;
    private int _filter;

    public PlatformsPage(ArgoStore store)
    {
        _store = store;
        Background = ArgoPalette.Surface;
        Build();
    }

    private void Build()
    {
        var lang = _store.Language;
        var items = _store.SpacePlatforms.Where(p => _filter switch { 1 => p.Connected, 2 => !p.Connected, _ => true }).ToList();

        var root = new StackPanel { Spacing = 18, Padding = new Thickness(28) };
        root.Children.Add(new TextBlock { Text = lang.T("平台连接", "Platform connections"), FontSize = 22, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink });
        root.Children.Add(new TextBlock { Text = lang.T("默认仅授权本地只读快照；断开平台会自动暂停关联定时计划。", "Read-only local snapshots by default; disconnecting pauses dependent automations."), FontSize = 13, Foreground = ArgoPalette.Muted });

        var filters = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        filters.Children.Add(FilterBtn(0, lang.T($"全部 ({_store.SpacePlatforms.Count})", "All")));
        filters.Children.Add(FilterBtn(1, lang.T($"已连接 ({_store.SpacePlatforms.Count(p => p.Connected)})", "Connected")));
        filters.Children.Add(FilterBtn(2, lang.T("未连接", "Not connected")));
        root.Children.Add(filters);

        // 2-column responsive grid
        var grid = new Grid { ColumnSpacing = 16, RowSpacing = 16 };
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        int rows = (items.Count + 1) / 2;
        for (int r = 0; r < rows; r++) grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

        for (int i = 0; i < items.Count; i++)
        {
            var conn = items[i];
            var cardStack = new StackPanel { Spacing = 12 };
            var head = new Grid { ColumnSpacing = 12 };
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var badgeIcon = ArgoUI.CreatePlatformBadge(conn.Id, 40);
            Grid.SetColumn(badgeIcon, 0);
            head.Children.Add(badgeIcon);

            var titles = new StackPanel { Spacing = 2, VerticalAlignment = VerticalAlignment.Center };
            titles.Children.Add(new TextBlock { Text = lang.T(conn.Name, conn.NameEn), FontSize = 15, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
            titles.Children.Add(new TextBlock { Text = $"{lang.T(conn.CategoryZh, conn.CategoryEn)} · {conn.ScopeLabel}", FontSize = 12, Foreground = ArgoPalette.Muted });
            Grid.SetColumn(titles, 1);
            head.Children.Add(titles);

            var st = ArgoUI.CreateStatusBadge(conn.Connected ? lang.T("已连接", "Connected") : lang.T("未连接", "Disconnected"),
                conn.Connected ? ArgoPalette.Hex(0x16A47C) : ArgoPalette.Hex(0x8A94A6),
                conn.Connected ? "\uE73E" : "\uE916");
            Grid.SetColumn(st, 2);
            head.Children.Add(st);
            cardStack.Children.Add(head);

            cardStack.Children.Add(ArgoUI.CreateCard(new TextBlock { Text = conn.SampleText, FontSize = 12.5, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap, MaxLines = 2 }, new Thickness(10), 8, ArgoPalette.Soft));

            var foot = new Grid();
            foot.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            foot.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            foot.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            foot.Children.Add(ArgoUI.CreateTagPill($"v{conn.SnapshotVersion}"));
            var toggle = ArgoUI.CreateSecondaryButton(conn.Connected ? lang.T("断开连接", "Disconnect") : lang.T("连接只读快照", "Connect"));
            toggle.Click += (_, _) => { _store.TogglePlatformConnection(conn.Id); Build(); };
            Grid.SetColumn(toggle, 2);
            foot.Children.Add(toggle);
            cardStack.Children.Add(foot);

            var card = ArgoUI.CreateCard(cardStack, new Thickness(16), 14);
            Grid.SetRow(card, i / 2);
            Grid.SetColumn(card, i % 2);
            grid.Children.Add(card);
        }

        if (items.Count == 0)
        {
            root.Children.Add(ArgoUI.CreateEmptyState(
                "\uE774",
                lang.T("当前筛选下暂无平台连接", "No matching platform connections"),
                lang.T("可切换上方筛选条件，或在授权后连接只读快照。", "Switch filter above or connect a read-only snapshot when needed.")));
        }
        else
        {
            root.Children.Add(grid);
        }
        Content = new ScrollViewer { Content = root, Background = ArgoPalette.Surface };
    }

    private Button FilterBtn(int idx, string title)
    {
        var active = _filter == idx;
        var btn = new Button
        {
            Content = new TextBlock { Text = title, FontSize = 12.5, FontWeight = active ? FontWeights.SemiBold : FontWeights.Medium, Foreground = active ? ArgoPalette.Accent : ArgoPalette.Secondary },
            Background = active ? ArgoPalette.AccentBg : new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(8),
            Padding = new Thickness(12, 6, 12, 6)
        };
        btn.Click += (_, _) => { _filter = idx; Build(); };
        return btn;
    }
}

// ============================================================================
// 4. Admin Console Page (管理后台)
// ============================================================================

public sealed class AdminPage : Page
{
    private readonly ArgoStore _store;
    public AdminPage(ArgoStore store)
    {
        _store = store;
        Background = ArgoPalette.Paper;
        Build();
    }

    private void Build()
    {
        var lang = _store.Language;
        if (!_store.CurrentUser.IsAdmin)
        {
            Content = new StackPanel
            {
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                Spacing = 10,
                Children =
                {
                    ArgoUI.Icon("\uEA18", 34, ArgoPalette.Muted),
                    new TextBlock { Text = lang.T("仅企业管理员可访问管理后台", "Enterprise admin access required"), FontSize = 16, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, HorizontalAlignment = HorizontalAlignment.Center }
                }
            };
            return;
        }

        var root = new StackPanel { Spacing = 20, Padding = new Thickness(28) };
        root.Children.Add(new TextBlock { Text = lang.T($"管理后台 · {_store.ActiveSpace.OrgName}", $"Admin Console · {_store.ActiveSpace.OrgName}"), FontSize = 22, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink });
        root.Children.Add(new TextBlock { Text = lang.T("管理员仅查看元数据与策略，不开放成员私人问答正文。", "Admins inspect metadata and policies only; private Q&A stays isolated."), FontSize = 13, Foreground = ArgoPalette.Muted });

        var stats = new Grid { ColumnSpacing = 14 };
        for (int i = 0; i < 4; i++) stats.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        AddMetric(stats, 0, lang.T("空间成员", "Members"), _store.SpaceMembers.Count.ToString());
        AddMetric(stats, 1, lang.T("已连接平台", "Connected apps"), $"{_store.SpacePlatforms.Count(p => p.Connected)} / {_store.SpacePlatforms.Count}");
        AddMetric(stats, 2, lang.T("平台调度次数", "Platform runs"), _store.SpaceRuns.Count.ToString());
        AddMetric(stats, 3, lang.T("活跃事项", "Active works"), _store.SpaceWorks.Count(w => w.Status == WorkStatus.Active).ToString());
        root.Children.Add(stats);

        var audit = new StackPanel { Spacing = 0 };
        audit.Children.Add(new TextBlock { Text = lang.T($"审计日志 ({_store.SpaceAuditEvents.Count})", "Audit log"), FontSize = 15, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, Margin = new Thickness(0, 4, 0, 10) });
        if (_store.SpaceAuditEvents.Count == 0)
        {
            audit.Children.Add(new TextBlock { Text = lang.T("当前空间暂无审计事件。", "No audit events recorded yet."), FontSize = 13, Foreground = ArgoPalette.Muted });
        }
        foreach (var ev in _store.SpaceAuditEvents)
        {
            var row = new Grid { ColumnSpacing = 12, Padding = new Thickness(0, 10, 0, 10) };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.Children.Add(new TextBlock { Text = ev.Timestamp.ToString("HH:mm"), FontSize = 12, FontFamily = ArgoTypography.MonoFont, Foreground = ArgoPalette.Muted });
            var act = new TextBlock { Text = _store.PersonName(ev.ActorId), FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink };
            Grid.SetColumn(act, 1);
            row.Children.Add(act);
            var desc = new TextBlock { Text = ev.Action, FontSize = 13, Foreground = ArgoPalette.Secondary };
            Grid.SetColumn(desc, 2);
            row.Children.Add(desc);
            var tgt = ArgoUI.CreateTagPill(ev.Target);
            Grid.SetColumn(tgt, 3);
            row.Children.Add(tgt);
            audit.Children.Add(row);
            audit.Children.Add(ArgoUI.HDivider());
        }
        root.Children.Add(audit);
        Content = new ScrollViewer { Content = root, Background = ArgoPalette.Paper };
    }

    private static void AddMetric(Grid grid, int col, string label, string value)
    {
        var sp = new StackPanel { Spacing = 4 };
        sp.Children.Add(new TextBlock { Text = label, FontSize = 12.5, Foreground = ArgoPalette.Muted });
        sp.Children.Add(new TextBlock { Text = value, FontSize = 24, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink });
        var card = ArgoUI.CreateCard(sp, new Thickness(16), 12, ArgoPalette.Surface);
        Grid.SetColumn(card, col);
        grid.Children.Add(card);
    }
}

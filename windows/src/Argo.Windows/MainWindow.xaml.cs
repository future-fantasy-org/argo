using Argo.Core;
using Argo.Windows.Views;
using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Shapes;
using Windows.Graphics;

namespace Argo.Windows;

public sealed partial class MainWindow : Window
{
    private readonly ArgoStore _store;

    public MainWindow(ArgoStore store)
    {
        _store = store;
        InitializeComponent();

        // Modern frameless Studio titlebar (matching macOS/Web unified topbar)
        ExtendsContentIntoTitleBar = true;
        SetTitleBar(TitleBarDragRegion);
        if (AppWindowTitleBar.IsCustomizationSupported())
        {
            var tb = AppWindow.TitleBar;
            tb.ButtonBackgroundColor = Colors.Transparent;
            tb.ButtonInactiveBackgroundColor = Colors.Transparent;
            tb.ButtonForegroundColor = ArgoPalette.Hex(0x535F73);
            tb.ButtonHoverBackgroundColor = ArgoPalette.Hex(0xEEF1F6);
            tb.ButtonHoverForegroundColor = ArgoPalette.Hex(0x1C2436);
        }

        var workArea = DisplayArea.GetFromWindowId(AppWindow.Id, DisplayAreaFallback.Primary).WorkArea;
        var winW = Math.Min(1340, Math.Max(960, workArea.Width - 48));
        var winH = Math.Min(820, Math.Max(640, workArea.Height - 48));
        AppWindow.MoveAndResize(new RectInt32(
            workArea.X + (workArea.Width - winW) / 2,
            workArea.Y + (workArea.Height - winH) / 2,
            winW,
            winH));

        BrandLogoHost.Content = ArgoUI.CreateLogoMark(24);
        LockLogoHost.Content = ArgoUI.CreateLogoMark(42);
        CollapseSidebarBtn.Content = ArgoUI.Lucide("panel-left-close", "muted", 16);
        ExpandSidebarBtn.Content = ArgoUI.Lucide("panel-left-close", "default", 16);
        OrgIconHost.Content = ArgoUI.Lucide("building-2", "muted", 14);
        SearchIconHost.Content = ArgoUI.Lucide("search", "muted", 13);
        InboxIconHost.Content = ArgoUI.Lucide("inbox", "default", 16);
        SettingsUtilBtn.Content = ArgoUI.Lucide("settings-2", "default", 15);
        LangUtilBtn.Content = ArgoUI.Lucide("languages", "default", 15);
        LockUtilBtn.Content = ArgoUI.Lucide("lock", "default", 15);

        _store.StateChanged += () => DispatcherQueue.TryEnqueue(() =>
        {
            RefreshChrome();
            NavigateTo(_store.SelectedDestination);
        });

        RefreshChrome();
        NavigateTo(NavDestination.Today);
        Closed += (_, _) => DshRuntimeSupervisor.Shared.Dispose();
    }

    public void NavigateTo(NavDestination destination, string? draftGoal = null)
    {
        _store.SelectedDestination = destination;
        RebuildSidebarNav();

        Page page = destination switch
        {
            NavDestination.Today => new Page { Content = new SuperAgentWorkbenchControl(_store, goal => _ = ShowNewWorkDialogAsync(goal)) },
            NavDestination.Panorama => new PanoramaPage(_store, () => App.ToggleQuickPanel(), body => _ = ShowNewWorkDialogAsync(body), dest => NavigateTo(dest)),
            NavDestination.Messages => new MessagesPage(_store, dest => NavigateTo(dest)),
            NavDestination.Work => new WorkItemsPage(_store, () => _ = ShowNewWorkDialogAsync(""), dest => NavigateTo(dest)),
            NavDestination.Sessions => new SessionsPage(_store, dest => NavigateTo(dest)),
            NavDestination.Automations => new AutomationsPage(_store, dest => NavigateTo(dest)),
            NavDestination.Platforms => new PlatformsPage(_store),
            NavDestination.Library => new LibraryPage(_store, this),
            NavDestination.Members => new MembersPage(_store),
            NavDestination.Admin => new AdminPage(_store),
            _ => new TodayPage(_store, goal => _ = ShowNewWorkDialogAsync(goal), dest => NavigateTo(dest))
        };
        ContentFrame.Content = page;

        if (!string.IsNullOrWhiteSpace(draftGoal))
            _ = ShowNewWorkDialogAsync(draftGoal);
    }

    private void ApplyTheme()
    {
        var dark = _store.Theme == AppTheme.Dark;
        ArgoPalette.IsDark = dark;
        RootGrid.RequestedTheme = dark ? ElementTheme.Dark : ElementTheme.Light;
        RootGrid.Background = ArgoPalette.Paper;
        RightMainGrid.Background = ArgoPalette.Paper;
        ContentFrame.Background = ArgoPalette.Paper;
        TopBarGrid.Background = ArgoPalette.Paper;
        TopBarDivider.Background = ArgoPalette.Line;
        SidebarHost.Background = ArgoPalette.Soft;
        SidebarDivider.Background = ArgoPalette.Line;
        UtilStripGrid.BorderBrush = ArgoPalette.Line;
        PersonaFooterBorder.BorderBrush = ArgoPalette.Line;

        BrandTitleText.Foreground = ArgoPalette.Ink;
        OrgNameText.Foreground = ArgoPalette.Secondary;
        SpaceNameText.Foreground = ArgoPalette.Ink;
        PreviewModeText.Foreground = ArgoPalette.Muted;
        SearchPillBtn.Background = ArgoPalette.Soft;
        SearchPillBtn.BorderBrush = ArgoPalette.Line;
        SearchPlaceholderText.Foreground = ArgoPalette.Muted;
        PersonaNameText.Foreground = ArgoPalette.Ink;
        PersonaRoleText.Foreground = ArgoPalette.Muted;

        LockOverlay.Background = dark ? ArgoPalette.Brush(0x151923, 245) : ArgoPalette.Brush(0xFAFBFD, 245);
        LockCardBorder.Background = ArgoPalette.Paper;
        LockCardBorder.BorderBrush = ArgoPalette.Line;
        LockTitle.Foreground = ArgoPalette.Ink;
        LockSubtitle.Foreground = ArgoPalette.Secondary;

        if (AppWindowTitleBar.IsCustomizationSupported())
        {
            var tb = AppWindow.TitleBar;
            tb.ButtonBackgroundColor = Colors.Transparent;
            tb.ButtonInactiveBackgroundColor = Colors.Transparent;
            tb.ButtonForegroundColor = dark ? ArgoPalette.Hex(0xA6B0C3) : ArgoPalette.Hex(0x535F73);
            tb.ButtonHoverBackgroundColor = dark ? ArgoPalette.Hex(0x232938) : ArgoPalette.Hex(0xEEF1F6);
            tb.ButtonHoverForegroundColor = dark ? ArgoPalette.Hex(0xECEFF5) : ArgoPalette.Hex(0x1C2436);
        }

        CollapseSidebarBtn.Content = ArgoUI.Lucide("panel-left-close", "muted", 16);
        ExpandSidebarBtn.Content = ArgoUI.Lucide("panel-left-close", "default", 16);
        OrgIconHost.Content = ArgoUI.Lucide("building-2", "muted", 14);
        SearchIconHost.Content = ArgoUI.Lucide("search", "muted", 13);
        InboxIconHost.Content = ArgoUI.Lucide("inbox", "default", 16);
        SettingsUtilBtn.Content = ArgoUI.Lucide("settings-2", "default", 15);
        ThemeUtilBtn.Content = ArgoUI.Lucide(dark ? "sun" : "moon", "default", 15);
        LangUtilBtn.Content = ArgoUI.Lucide("languages", "default", 15);
        AdminUtilBtn.Content = ArgoUI.Lucide("shield-check", _store.SelectedDestination == NavDestination.Admin ? "accent" : "default", 15);
        LockUtilBtn.Content = ArgoUI.Lucide("lock", "default", 15);
    }

    private void RefreshChrome()
    {
        ApplyTheme();
        var lang = _store.Language;

        SidebarCtaText.Text = lang.T("新建任务", "New task");
        OrgNameText.Text = _store.ActiveSpace.OrgName;
        SpaceNameText.Text = _store.ActiveSpace.Name;
        PreviewModeText.Text = lang.T("本地", "Local preview");
        SearchPlaceholderText.Text = lang.T("搜索", "Search");
        InboxDot.Visibility = _store.PendingInboxItems.Count > 0 ? Visibility.Visible : Visibility.Collapsed;

        PersonaAvatarHost.Content = ArgoUI.CreateAvatar(_store.CurrentUser.Id, _store.CurrentUser.Name, 34, online: true);
        PersonaNameText.Text = _store.CurrentUser.Name;
        PersonaRoleText.Text = _store.CurrentUser.Role(lang);

        AdminUtilBtn.Content = ArgoUI.Lucide("shield-check", _store.SelectedDestination == NavDestination.Admin ? "accent" : "default", 15);

        LockTitle.Text = lang.T("工作台已锁定", "Workspace locked");
        LockSubtitle.Text = lang.T(
            $"已遮蔽当前空间内容。点击解锁并核对身份（{_store.CurrentUser.Name}）。",
            $"Workspace content is hidden. Unlock to verify identity ({_store.CurrentUser.Name}).");
        UnlockBtn.Content = lang.T("解锁工作台", "Unlock workspace");
        LockOverlay.Visibility = _store.IsLocked ? Visibility.Visible : Visibility.Collapsed;

        // Space switcher MenuFlyout
        var spaceFlyout = new MenuFlyout();
        foreach (var sp in _store.Spaces)
        {
            var captured = sp;
            var item = new ToggleMenuFlyoutItem
            {
                Text = $"{sp.OrgName} / {sp.Name}",
                IsChecked = sp.Id == _store.ActiveSpaceId
            };
            item.Click += (_, _) => _store.SwitchSpace(captured.Id);
            spaceFlyout.Items.Add(item);
        }
        SpaceBreadcrumbBtn.Flyout = spaceFlyout;

        // Persona switcher MenuFlyout
        var personaFlyout = new MenuFlyout();
        foreach (var member in _store.SpaceMembers)
        {
            var captured = member;
            var item = new ToggleMenuFlyoutItem
            {
                Text = $"{member.Name} · {member.Role(lang)}",
                IsChecked = member.Id == _store.CurrentUserId
            };
            item.Click += (_, _) => _store.SwitchUser(captured.Id);
            personaFlyout.Items.Add(item);
        }
        PersonaBtn.Flyout = personaFlyout;

        RebuildSidebarNav();
    }

    private void RebuildSidebarNav()
    {
        var lang = _store.Language;
        SidebarNavStack.Children.Clear();

        // Primary group (exact 1-to-1 Lucide icons with Web Shell.tsx)
        SidebarNavStack.Children.Add(CreateNavButton(NavDestination.Today, lang.T("工作台", "Workbench"), "house"));
        SidebarNavStack.Children.Add(CreateNavButton(NavDestination.Panorama, lang.T("执行全景", "Panorama"), "panels-top-left"));
        SidebarNavStack.Children.Add(CreateNavButton(NavDestination.Work, lang.T("事项", "Work items"), "square-check-big"));
        SidebarNavStack.Children.Add(CreateNavButton(NavDestination.Sessions, lang.T("会话", "Sessions"), "clock-3"));
        SidebarNavStack.Children.Add(CreateNavButton(NavDestination.Automations, lang.T("自动化", "Automations"), "zap"));

        SidebarNavStack.Children.Add(ArgoUI.HDivider(new Thickness(8, 10, 8, 10)));

        // Secondary group
        SidebarNavStack.Children.Add(CreateNavButton(NavDestination.Platforms, lang.T("平台连接", "Platforms"), "blocks"));
        SidebarNavStack.Children.Add(CreateNavButton(NavDestination.Library, lang.T("资料库", "Library"), "folder-closed"));
        SidebarNavStack.Children.Add(CreateNavButton(NavDestination.Messages, lang.T("消息", "Messages"), "message-square", _store.TotalUnreadCount));
        SidebarNavStack.Children.Add(CreateNavButton(NavDestination.Members, lang.T("成员", "Members"), "users-round"));

        // Recent tasks quick list (matching Argo-Web.png bottom-left)
        if (_store.SpaceRuns.Count > 0)
        {
            SidebarNavStack.Children.Add(ArgoUI.HDivider(new Thickness(8, 10, 8, 10)));

            var recentHeader = new Grid { Margin = new Thickness(10, 0, 8, 4) };
            recentHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            recentHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            recentHeader.Children.Add(new TextBlock
            {
                Text = lang.T("最近任务", "Recent tasks"),
                FontSize = 11.5,
                FontWeight = FontWeights.Medium,
                Foreground = ArgoPalette.Muted,
                VerticalAlignment = VerticalAlignment.Center
            });
            var jumpBtn = new Button
            {
                Content = ArgoUI.Icon("\uE8A7", 10.5, ArgoPalette.Muted),
                Background = new SolidColorBrush(Colors.Transparent),
                BorderThickness = new Thickness(0),
                Padding = new Thickness(4)
            };
            jumpBtn.Click += (_, _) => NavigateTo(NavDestination.Panorama);
            Grid.SetColumn(jumpBtn, 1);
            recentHeader.Children.Add(jumpBtn);
            SidebarNavStack.Children.Add(recentHeader);

            foreach (var run in _store.SpaceRuns.Take(4))
            {
                var row = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
                row.Children.Add(new Ellipse
                {
                    Width = 4.5,
                    Height = 4.5,
                    Fill = ArgoPalette.Brush(0x8A94A6, 160),
                    VerticalAlignment = VerticalAlignment.Center
                });
                row.Children.Add(new TextBlock
                {
                    Text = run.Title,
                    FontSize = 12.5,
                    Foreground = ArgoPalette.Secondary,
                    TextTrimming = TextTrimming.CharacterEllipsis,
                    VerticalAlignment = VerticalAlignment.Center
                });
                var btn = new Button
                {
                    Content = row,
                    HorizontalAlignment = HorizontalAlignment.Stretch,
                    HorizontalContentAlignment = HorizontalAlignment.Left,
                    Background = new SolidColorBrush(Colors.Transparent),
                    BorderThickness = new Thickness(0),
                    CornerRadius = new CornerRadius(7),
                    Padding = new Thickness(10, 5.5, 10, 5.5)
                };
                btn.Click += (_, _) => NavigateTo(NavDestination.Panorama);
                SidebarNavStack.Children.Add(btn);
            }
        }
    }

    private Button CreateNavButton(NavDestination dest, string title, string lucideName, int badge = 0)
    {
        var active = _store.SelectedDestination == dest;
        var grid = new Grid { ColumnSpacing = 10 };
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(20) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var icon = ArgoUI.Lucide(lucideName, active ? "accent" : "default", 16);
        icon.HorizontalAlignment = HorizontalAlignment.Center;
        Grid.SetColumn(icon, 0);
        grid.Children.Add(icon);

        var label = new TextBlock
        {
            Text = title,
            FontSize = 13.5,
            FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal,
            Foreground = active ? ArgoPalette.Accent : ArgoPalette.Ink,
            VerticalAlignment = VerticalAlignment.Center
        };
        Grid.SetColumn(label, 1);
        grid.Children.Add(label);

        if (badge > 0)
        {
            var pill = new Border
            {
                Background = active ? ArgoPalette.Brush(0x4168F6, 42) : ArgoPalette.Line,
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(7, 1.5, 7, 1.5),
                VerticalAlignment = VerticalAlignment.Center,
                Child = new TextBlock
                {
                    Text = badge.ToString(),
                    FontSize = 11,
                    FontWeight = FontWeights.SemiBold,
                    Foreground = active ? ArgoPalette.Accent : ArgoPalette.Secondary
                }
            };
            Grid.SetColumn(pill, 2);
            grid.Children.Add(pill);
        }

        var btn = new Button
        {
            Content = grid,
            HorizontalAlignment = HorizontalAlignment.Stretch,
            HorizontalContentAlignment = HorizontalAlignment.Stretch,
            Background = active ? ArgoPalette.AccentBg : new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(9),
            Padding = new Thickness(10, 8.5, 10, 8.5)
        };
        btn.Click += (_, _) => NavigateTo(dest);
        return btn;
    }

    private void OnCollapseSidebarClick(object sender, RoutedEventArgs e)
    {
        SidebarCol.Width = new GridLength(0);
        SidebarHost.Visibility = Visibility.Collapsed;
        SidebarDivider.Visibility = Visibility.Collapsed;
        ExpandSidebarBtn.Visibility = Visibility.Visible;
    }

    private void OnExpandSidebarClick(object sender, RoutedEventArgs e)
    {
        SidebarCol.Width = new GridLength(232);
        SidebarHost.Visibility = Visibility.Visible;
        SidebarDivider.Visibility = Visibility.Visible;
        ExpandSidebarBtn.Visibility = Visibility.Collapsed;
    }

    private void OnToggleThemeClick(object sender, RoutedEventArgs e)
    {
        _store.Theme = _store.Theme == AppTheme.Dark ? AppTheme.Light : AppTheme.Dark;
        RefreshChrome();
        NavigateTo(_store.SelectedDestination);
    }

    private void OnToggleThemeAccelerator(KeyboardAccelerator s, KeyboardAcceleratorInvokedEventArgs a)
    {
        a.Handled = true;
        OnToggleThemeClick(this, new RoutedEventArgs());
    }

    private void OnToggleLanguageClick(object sender, RoutedEventArgs e)
    {
        _store.Language = _store.Language == AppLanguage.Zh ? AppLanguage.En : AppLanguage.Zh;
        RefreshChrome();
        NavigateTo(_store.SelectedDestination);
    }

    private void OnAdminClick(object sender, RoutedEventArgs e) => NavigateTo(NavDestination.Admin);
    private void OnInboxIconClick(object sender, RoutedEventArgs e)
    {
        _store.SelectedRoomId = $"bot:{_store.CurrentUserId}";
        NavigateTo(NavDestination.Messages);
    }

    private async void OnSettingsClick(object sender, RoutedEventArgs e)
    {
        var lang = _store.Language;
        var sp = new StackPanel { Spacing = 10, Width = 420 };
        sp.Children.Add(new TextBlock { Text = lang.T($"当前企业与空间：{_store.ActiveSpace.OrgName} / {_store.ActiveSpace.Name}", $"Active space: {_store.ActiveSpace.OrgName} / {_store.ActiveSpace.Name}"), Foreground = ArgoPalette.Ink });
        sp.Children.Add(new TextBlock { Text = lang.T("快捷键：Alt+Shift+A 快速面板 · Ctrl+K 搜索 · Ctrl+N 新建事项", "Shortcuts: Alt+Shift+A Quick Panel · Ctrl+K Search · Ctrl+N New work"), Foreground = ArgoPalette.Secondary, FontSize = 12.5 });
        sp.Children.Add(new TextBlock { Text = lang.T("切换界面语言不会改写人名、消息正文或已确认交付语言。", "Switching language preserves names, messages, and deliverables."), Foreground = ArgoPalette.Muted, FontSize = 12, TextWrapping = TextWrapping.Wrap });
        var dlg = new ContentDialog
        {
            Title = lang.T("个人设置", "Settings"),
            Content = sp,
            CloseButtonText = lang.T("完成", "Done"),
            XamlRoot = RootGrid.XamlRoot
        };
        await dlg.ShowAsync();
    }

    private void OnQuickPanelClick(object sender, RoutedEventArgs e) => App.ToggleQuickPanel();
    private void OnQuickPanelAccelerator(KeyboardAccelerator sender, KeyboardAcceleratorInvokedEventArgs args) { args.Handled = true; App.ToggleQuickPanel(); }
    private void OnSearchClick(object sender, RoutedEventArgs e) => _ = ShowSearchDialogAsync();
    private void OnSearchAccelerator(KeyboardAccelerator sender, KeyboardAcceleratorInvokedEventArgs args) { args.Handled = true; _ = ShowSearchDialogAsync(); }
    private void OnNewWorkClick(object sender, RoutedEventArgs e) => _ = ShowNewWorkDialogAsync("");
    private void OnNewWorkAccelerator(KeyboardAccelerator sender, KeyboardAcceleratorInvokedEventArgs args) { args.Handled = true; _ = ShowNewWorkDialogAsync(""); }
    private void OnLockClick(object sender, RoutedEventArgs e) { _store.IsLocked = true; RefreshChrome(); }
    private void OnUnlockClick(object sender, RoutedEventArgs e) { _store.IsLocked = false; RefreshChrome(); }

    private void OnShortcutWorkbench(KeyboardAccelerator s, KeyboardAcceleratorInvokedEventArgs a) { a.Handled = true; NavigateTo(NavDestination.Today); }
    private void OnShortcutPanorama(KeyboardAccelerator s, KeyboardAcceleratorInvokedEventArgs a) { a.Handled = true; NavigateTo(NavDestination.Panorama); }
    private void OnShortcutMessages(KeyboardAccelerator s, KeyboardAcceleratorInvokedEventArgs a) { a.Handled = true; NavigateTo(NavDestination.Messages); }
    private void OnShortcutWork(KeyboardAccelerator s, KeyboardAcceleratorInvokedEventArgs a) { a.Handled = true; NavigateTo(NavDestination.Work); }

    private async Task ShowSearchDialogAsync()
    {
        var lang = _store.Language;
        var input = new TextBox { PlaceholderText = lang.T("搜索事项、任务、资料或会话…", "Search work items, tasks, docs, or sessions…") };
        var results = new ListView { Height = 240 };

        void UpdateList()
        {
            var q = input.Text.Trim().ToLowerInvariant();
            var items = new List<string>();
            items.AddRange(_store.SpaceWorks
                .Where(w => string.IsNullOrEmpty(q) || w.Id.ToLowerInvariant().Contains(q) || w.Title.ToLowerInvariant().Contains(q))
                .Select(w => $"[事项] {w.Id} · {w.Title} ({w.ApprovedCount}/{w.Tasks.Count})"));
            items.AddRange(_store.SpaceDocs
                .Where(d => d.CanRead(_store.CurrentUserId) && (string.IsNullOrEmpty(q) || d.Name.ToLowerInvariant().Contains(q) || d.Body.ToLowerInvariant().Contains(q)))
                .Select(d => $"[资料] {d.Name} v{d.Version}"));
            results.ItemsSource = items;
        }

        input.TextChanged += (_, _) => UpdateList();
        UpdateList();

        var panel = new StackPanel { Spacing = 10, Width = 500 };
        panel.Children.Add(input);
        panel.Children.Add(results);

        var dialog = new ContentDialog
        {
            Title = lang.T("搜索当前空间", "Search current space"),
            Content = panel,
            CloseButtonText = lang.T("关闭", "Close"),
            XamlRoot = RootGrid.XamlRoot
        };
        await dialog.ShowAsync();
    }

    private async Task ShowNewWorkDialogAsync(string initialGoal)
    {
        var lang = _store.Language;
        var titleBox = new TextBox { Header = lang.T("事项标题（可选）", "Title (optional)") };
        var goalBox = new TextBox { Header = lang.T("工作要求", "Goal & requirements"), Text = initialGoal, AcceptsReturn = true, Height = 72 };
        var taskTitleBox = new TextBox { Header = lang.T("首项任务名称", "Task name"), Text = lang.T("起草交付稿", "Draft deliverable") };

        var members = _store.SpaceMembers.ToList();
        var assigneeBox = new ComboBox { Header = lang.T("经办人", "Assignee"), ItemsSource = members.Select(m => m.Name).ToList(), SelectedIndex = Math.Max(0, members.FindIndex(m => m.Id == _store.CurrentUserId)) };
        var reviewerIdx = members.FindIndex(m => m.Id != _store.CurrentUserId);
        var reviewerBox = new ComboBox { Header = lang.T("验收人", "Reviewer"), ItemsSource = members.Select(m => m.Name).ToList(), SelectedIndex = reviewerIdx >= 0 ? reviewerIdx : 0 };
        var errorBlock = new TextBlock { Foreground = ArgoPalette.Bad, TextWrapping = TextWrapping.Wrap };

        var panel = new StackPanel { Spacing = 10, Width = 460 };
        panel.Children.Add(titleBox);
        panel.Children.Add(goalBox);
        panel.Children.Add(taskTitleBox);
        panel.Children.Add(assigneeBox);
        panel.Children.Add(reviewerBox);
        panel.Children.Add(errorBlock);

        var dialog = new ContentDialog
        {
            Title = lang.T("新建事项与分配确认", "New work item & assignment"),
            Content = panel,
            PrimaryButtonText = lang.T("确认分配", "Confirm assignment"),
            CloseButtonText = lang.T("取消", "Cancel"),
            XamlRoot = RootGrid.XamlRoot
        };

        dialog.PrimaryButtonClick += (_, args) =>
        {
            try
            {
                var assignee = members[assigneeBox.SelectedIndex].Id;
                var reviewer = members[reviewerBox.SelectedIndex].Id;
                _store.CreateWorkItem(titleBox.Text, goalBox.Text, [new DraftTaskInput(taskTitleBox.Text, assignee, reviewer)]);
                NavigateTo(NavDestination.Work);
            }
            catch (WorkflowException ex)
            {
                args.Cancel = true;
                errorBlock.Text = ex.Message;
            }
        };

        await dialog.ShowAsync();
    }
}

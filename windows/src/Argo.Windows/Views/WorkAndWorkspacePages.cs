using Argo.Core;
using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Windows.Storage.Pickers;
using WinRT.Interop;

namespace Argo.Windows.Views;

// ============================================================================
// 1. Work Items Page (事项 — Studio card styling + v1/v2 review workflow)
// ============================================================================

public sealed class WorkItemsPage : Page
{
    public WorkItemsPage(ArgoStore store, Action onNewWork, Action<NavDestination> navigate)
    {
        var lang = store.Language;
        Background = ArgoPalette.Paper;

        var root = new Grid();
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(286) });
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        root.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

        // Left list
        var left = new StackPanel { Spacing = 8, Padding = new Thickness(12), Background = ArgoPalette.Surface };
        var newBtn = ArgoUI.CreatePrimaryButton(lang.T("新建事项", "New work item"), "\uE710");
        newBtn.HorizontalAlignment = HorizontalAlignment.Stretch;
        newBtn.Click += (_, _) => onNewWork();
        left.Children.Add(newBtn);

        var activeWork = store.SpaceWorks.FirstOrDefault(w => w.Id == store.SelectedWorkId) ?? store.SpaceWorks.FirstOrDefault();
        foreach (var work in store.SpaceWorks)
        {
            var captured = work;
            var sel = work.Id == activeWork?.Id;
            var s = new StackPanel { Spacing = 5 };
            var head = new Grid();
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            head.Children.Add(ArgoUI.CreateTagPill(work.Id));
            var prog = new TextBlock { Text = $"{work.ApprovedCount}/{work.Tasks.Count}", FontSize = 11.5, Foreground = ArgoPalette.Muted, VerticalAlignment = VerticalAlignment.Center };
            Grid.SetColumn(prog, 2);
            head.Children.Add(prog);
            s.Children.Add(head);
            s.Children.Add(new TextBlock { Text = work.Title, FontSize = 13.5, FontWeight = FontWeights.SemiBold, Foreground = sel ? ArgoPalette.Accent : ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap });

            var btn = new Button
            {
                Content = s,
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Stretch,
                Background = sel ? ArgoPalette.AccentBg : ArgoPalette.Paper,
                BorderBrush = ArgoPalette.Line,
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(11),
                Padding = new Thickness(12)
            };
            btn.Click += (_, _) =>
            {
                store.SelectedWorkId = captured.Id;
                store.SelectedTaskId = captured.Tasks.FirstOrDefault()?.Id;
                navigate(NavDestination.Work);
            };
            left.Children.Add(btn);
        }
        if (store.SpaceWorks.Count == 0)
        {
            left.Children.Add(new TextBlock
            {
                Text = lang.T("当前空间暂无事项", "No work items yet"),
                FontSize = 12.5,
                Foreground = ArgoPalette.Muted,
                Margin = new Thickness(4, 8, 4, 0)
            });
        }
        Grid.SetColumn(left, 0);
        root.Children.Add(left);

        var div = ArgoUI.VDivider();
        Grid.SetColumn(div, 1);
        root.Children.Add(div);

        // Right detail
        var detail = new StackPanel { Spacing = 16, Padding = new Thickness(28) };
        if (activeWork is not null)
        {
            var header = new Grid();
            header.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            var hLeft = new StackPanel { Spacing = 4 };
            hLeft.Children.Add(new TextBlock { Text = $"{activeWork.Id} · {activeWork.Title}", FontSize = 22, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink });
            hLeft.Children.Add(new TextBlock { Text = activeWork.Goal, FontSize = 13.5, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap });
            header.Children.Add(hLeft);

            var actions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, VerticalAlignment = VerticalAlignment.Top };
            if (activeWork.Status == WorkStatus.Active && activeWork.AllTasksApproved)
            {
                var doneBtn = ArgoUI.CreatePrimaryButton(lang.T("完成事项", "Complete"));
                doneBtn.Click += (_, _) => { store.CompleteWork(activeWork.Id); navigate(NavDestination.Work); };
                actions.Children.Add(doneBtn);
            }
            if (activeWork.Status == WorkStatus.Archived)
            {
                var unarch = ArgoUI.CreateSecondaryButton(lang.T("取消归档", "Unarchive"));
                unarch.Click += (_, _) => { store.UnarchiveWork(activeWork.Id); navigate(NavDestination.Work); };
                actions.Children.Add(unarch);
            }
            else if (activeWork.Status == WorkStatus.Completed)
            {
                var arch = ArgoUI.CreateSecondaryButton(lang.T("归档", "Archive"));
                arch.Click += (_, _) => { store.ArchiveWork(activeWork.Id); navigate(NavDestination.Work); };
                actions.Children.Add(arch);
            }
            Grid.SetColumn(actions, 1);
            header.Children.Add(actions);
            detail.Children.Add(header);

            // Task tabs
            var taskTabs = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
            var activeTask = activeWork.Tasks.FirstOrDefault(t => t.Id == store.SelectedTaskId) ?? activeWork.Tasks.FirstOrDefault();
            foreach (var t in activeWork.Tasks)
            {
                var captured = t;
                var active = t.Id == activeTask?.Id;
                var b = new Button
                {
                    Content = new TextBlock { Text = $"{t.Id} {t.Title} · {t.Stage.Label(lang)}", FontSize = 12.5, FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal, Foreground = active ? ArgoPalette.Accent : ArgoPalette.Secondary },
                    Background = active ? ArgoPalette.AccentBg : ArgoPalette.Soft,
                    BorderThickness = new Thickness(0),
                    CornerRadius = new CornerRadius(9),
                    Padding = new Thickness(12, 7, 12, 7)
                };
                b.Click += (_, _) => { store.SelectedTaskId = captured.Id; navigate(NavDestination.Work); };
                taskTabs.Children.Add(b);
            }
            detail.Children.Add(taskTabs);

            if (activeTask is not null)
            {
                var meta = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10 };
                meta.Children.Add(ArgoUI.CreateTagPill($"{lang.T("经办", "Assignee")}: {store.PersonName(activeTask.AssigneeId)}"));
                meta.Children.Add(ArgoUI.CreateTagPill($"{lang.T("验收", "Reviewer")}: {store.PersonName(activeTask.ReviewerId)}"));
                meta.Children.Add(ArgoUI.CreateStatusBadge(activeTask.Stage.Label(lang),
                    activeTask.Stage == TaskStage.Approved ? ArgoPalette.Hex(0x16A47C) : ArgoPalette.Hex(0xE38827),
                    activeTask.Stage == TaskStage.Approved ? "\uE73E" : "\uE916"));
                detail.Children.Add(meta);

                var taskActions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
                if (activeTask.AssigneeId == store.CurrentUserId && activeTask.Stage == TaskStage.NeedsRevision)
                {
                    var btn = ArgoUI.CreatePrimaryButton(lang.T("确认修改并生成新版本", "Confirm revision & draft next version"));
                    btn.Click += (_, _) => { store.ConfirmRevision(activeWork.Id, activeTask.Id); navigate(NavDestination.Work); };
                    taskActions.Children.Add(btn);
                }
                if (activeTask.ReviewerId == store.CurrentUserId &&
                    (activeTask.Stage == TaskStage.PendingReview || (activeTask.Stage == TaskStage.Approved && activeTask.NeedsRecheck)) &&
                    activeTask.LatestVersion is not null)
                {
                    var vNum = activeTask.LatestVersion.Version;
                    var approveBtn = ArgoUI.CreatePrimaryButton(lang.T($"验收通过 v{vNum}", $"Approve v{vNum}"));
                    approveBtn.Click += (_, _) => { store.ApproveDeliverable(activeWork.Id, activeTask.Id, vNum); navigate(NavDestination.Work); };
                    taskActions.Children.Add(approveBtn);

                    var reqBtn = ArgoUI.CreateSecondaryButton(lang.T("要求修改", "Request changes"));
                    reqBtn.Click += (_, _) => { store.RequestChanges(activeWork.Id, activeTask.Id, vNum, "", lang.T("请核对日期并补充书面确认条件。", "Please clarify dates and written confirmation requirement.")); navigate(NavDestination.Work); };
                    taskActions.Children.Add(reqBtn);
                }
                if (taskActions.Children.Count > 0) detail.Children.Add(taskActions);

                if (activeTask.LatestVersion is not null)
                {
                    var v = activeTask.LatestVersion;
                    var vCard = new StackPanel { Spacing = 8 };
                    vCard.Children.Add(new TextBlock { Text = $"v{v.Version} · {v.TraceId}", FontSize = 14, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
                    if (!string.IsNullOrWhiteSpace(v.ReviewNote))
                    {
                        vCard.Children.Add(ArgoUI.CreateCard(
                            new TextBlock { Text = $"{lang.T("验收意见：", "Review note: ")}{v.ReviewNote}", FontSize = 13, Foreground = ArgoPalette.Warn, TextWrapping = TextWrapping.Wrap },
                            new Thickness(12), 10, ArgoPalette.WarnBg));
                    }
                    vCard.Children.Add(new TextBlock { Text = v.Text, FontSize = 13.5, Foreground = ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap, IsTextSelectionEnabled = true });
                    detail.Children.Add(ArgoUI.CreateCard(vCard, new Thickness(16), 14, ArgoPalette.Surface));
                }
            }
        }
        else
        {
            var cta = ArgoUI.CreatePrimaryButton(lang.T("新建事项", "New work item"), "\uE710");
            cta.Click += (_, _) => onNewWork();
            detail.Children.Add(ArgoUI.CreateEmptyState(
                "\uE73A",
                lang.T("当前空间暂无事项", "No work items in this space"),
                lang.T("可点击新建事项起草并分配交付任务，或在工作台与 Argo 完成交付后转为正式协作事项。", "Create a work item to assign deliverables, or convert a completed Super-Agent output from Workbench."),
                cta));
        }

        var detailScroll = new ScrollViewer { Content = detail, Background = ArgoPalette.Paper };
        Grid.SetColumn(detailScroll, 2);
        root.Children.Add(detailScroll);
        Content = root;
    }
}

// ============================================================================
// 2. Sessions Page (会话)
// ============================================================================

public sealed class SessionsPage : Page
{
    public SessionsPage(ArgoStore store, Action<NavDestination> navigate)
    {
        var lang = store.Language;
        Background = ArgoPalette.Paper;
        var root = new StackPanel { Spacing = 16, Padding = new Thickness(28), MaxWidth = 900 };
        root.Children.Add(new TextBlock { Text = lang.T($"我的个人会话 ({store.CurrentUser.Name})", $"My personal sessions ({store.CurrentUser.Name})"), FontSize = 22, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink });
        root.Children.Add(new TextBlock { Text = lang.T("个人问答仅自己可见，不会向同事或管理员公开。", "Private Q&A is isolated to you."), FontSize = 13, Foreground = ArgoPalette.Muted });

        if (store.SpaceSessions.Count == 0)
        {
            root.Children.Add(ArgoUI.CreateEmptyState(
                "\uE8F2",
                lang.T("暂无个人会话", "No personal sessions yet"),
                lang.T("在下方直接输入问题即可开启仅自己可见的私有会话。", "Ask a question below to start a private session visible only to you.")));
        }
        foreach (var session in store.SpaceSessions)
        {
            var sp = new StackPanel { Spacing = 8 };
            sp.Children.Add(new TextBlock { Text = session.Title, FontSize = 15, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
            foreach (var turn in session.Turns)
            {
                sp.Children.Add(new TextBlock { Text = $"Q: {turn.Question}", FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Accent, TextWrapping = TextWrapping.Wrap });
                sp.Children.Add(new TextBlock { Text = turn.Answer, FontSize = 13, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap, IsTextSelectionEnabled = true });
            }
            root.Children.Add(ArgoUI.CreateCard(sp, new Thickness(16), 14, ArgoPalette.Surface));
        }

        var inputRow = new Grid { ColumnSpacing = 10 };
        inputRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        inputRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var qBox = new TextBox { PlaceholderText = lang.T("向个人会话提问…", "Ask in a private session…"), CornerRadius = new CornerRadius(10) };
        Grid.SetColumn(qBox, 0);
        inputRow.Children.Add(qBox);
        var askBtn = ArgoUI.CreatePrimaryButton(lang.T("发送", "Send"));
        askBtn.Click += (_, _) =>
        {
            if (string.IsNullOrWhiteSpace(qBox.Text)) return;
            store.AskAssistant(qBox.Text, store.SpaceDocs.Where(d => d.CanRead(store.CurrentUserId)).Select(d => d.Id).ToList());
            navigate(NavDestination.Sessions);
        };
        Grid.SetColumn(askBtn, 1);
        inputRow.Children.Add(askBtn);
        root.Children.Add(inputRow);

        Content = new ScrollViewer { Content = root, Background = ArgoPalette.Paper };
    }
}

// ============================================================================
// 3. Library Page (资料库)
// ============================================================================

public sealed class LibraryPage : Page
{
    public LibraryPage(ArgoStore store, Window hostWindow)
    {
        var lang = store.Language;
        Background = ArgoPalette.Paper;
        var root = new StackPanel { Spacing = 16, Padding = new Thickness(28) };

        var header = new Grid();
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        header.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        header.Children.Add(new TextBlock { Text = lang.T($"资料库 ({store.SpaceDocs.Count})", $"Library ({store.SpaceDocs.Count})"), FontSize = 22, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink });

        var importBtn = ArgoUI.CreatePrimaryButton(lang.T("导入本机文本 (≤64 KB)", "Import local text (≤64 KB)"), "\uE898");
        importBtn.Click += async (_, _) =>
        {
            var picker = new FileOpenPicker();
            InitializeWithWindow.Initialize(picker, WindowNative.GetWindowHandle(hostWindow));
            picker.FileTypeFilter.Add(".txt");
            picker.FileTypeFilter.Add(".md");
            picker.FileTypeFilter.Add(".csv");
            picker.FileTypeFilter.Add(".json");
            var file = await picker.PickSingleFileAsync();
            if (file is null) return;
            var text = await global::Windows.Storage.FileIO.ReadTextAsync(file);
            store.ImportLocalText(file.Name, text);
        };
        Grid.SetColumn(importBtn, 1);
        header.Children.Add(importBtn);
        root.Children.Add(header);

        if (store.SpaceDocs.Count == 0)
        {
            root.Children.Add(ArgoUI.CreateEmptyState(
                "\uE8B7",
                lang.T("资料库为空", "Library is empty"),
                lang.T("点击右上角导入本机文本资料（TXT / MD / CSV / JSON ≤ 64 KB），即可在工作台与事项中授权引用。", "Import local text files (TXT / MD / CSV / JSON ≤ 64 KB) to reference them in Workbench and Work items.")));
        }
        foreach (var doc in store.SpaceDocs)
        {
            var sp = new StackPanel { Spacing = 6 };
            var top = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
            top.Children.Add(ArgoUI.Icon("\uE8A5", 15, ArgoPalette.Accent));
            top.Children.Add(new TextBlock { Text = doc.Name, FontSize = 14.5, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
            top.Children.Add(ArgoUI.CreateTagPill($"v{doc.Version}"));
            top.Children.Add(ArgoUI.CreateTagPill(doc.SizeLabel));
            sp.Children.Add(top);
            sp.Children.Add(new TextBlock
            {
                Text = doc.CanRead(store.CurrentUserId) ? doc.Body : lang.T("无权查看正文", "Access restricted"),
                FontSize = 13,
                Foreground = ArgoPalette.Secondary,
                TextWrapping = TextWrapping.Wrap,
                IsTextSelectionEnabled = true
            });
            root.Children.Add(ArgoUI.CreateCard(sp, new Thickness(16), 14, ArgoPalette.Surface));
        }

        Content = new ScrollViewer { Content = root, Background = ArgoPalette.Paper };
    }
}

// ============================================================================
// 4. Members Page (成员 — real portraits)
// ============================================================================

public sealed class MembersPage : Page
{
    public MembersPage(ArgoStore store)
    {
        var lang = store.Language;
        Background = ArgoPalette.Paper;
        var root = new StackPanel { Spacing = 16, Padding = new Thickness(28) };
        root.Children.Add(new TextBlock { Text = lang.T($"成员 ({store.SpaceMembers.Count})", $"Members ({store.SpaceMembers.Count})"), FontSize = 22, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink });

        foreach (var m in store.SpaceMembers)
        {
            var row = new Grid { ColumnSpacing = 14 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var av = ArgoUI.CreateAvatar(m.Id, m.Name, 40, online: true);
            Grid.SetColumn(av, 0);
            row.Children.Add(av);

            var info = new StackPanel { Spacing = 2, VerticalAlignment = VerticalAlignment.Center };
            info.Children.Add(new TextBlock { Text = m.Name, FontSize = 14.5, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink });
            info.Children.Add(new TextBlock { Text = $"{m.Role(lang)} · {m.Team(lang)}", FontSize = 12.5, Foreground = ArgoPalette.Muted });
            Grid.SetColumn(info, 1);
            row.Children.Add(info);

            if (m.IsAdmin)
            {
                var badge = ArgoUI.CreateStatusBadge(lang.T("空间管理员", "Space admin"), ArgoPalette.Hex(0x4168F6), "\uEA18");
                Grid.SetColumn(badge, 2);
                row.Children.Add(badge);
            }

            root.Children.Add(ArgoUI.CreateCard(row, new Thickness(14), 13, ArgoPalette.Surface));
        }

        Content = new ScrollViewer { Content = root, Background = ArgoPalette.Paper };
    }
}

using Argo.Core;
using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;

namespace Argo.Windows.Views;

/// <summary>
/// Argo "航海图" (Nautical Chart) Inspector Drawer matching macOS AgentInspectorDrawer.swift:
/// - Argo Starboat status + Current Route summary card
/// - Dual primary switcher: 航程 (活动记录 | 企业建议) and 船舱 (目标 | 审批 | 身份与记忆)
/// </summary>
internal static class SuperAgentInspectorPane
{
    public static Border Build(
        AppLanguage lang,
        double width,
        AgentProfileState profile,
        SuperAgentTicket? selected,
        ArgoStarboatState boatState,
        bool dshConnected,
        int inspectorSection,
        int voyageSubTab,
        int cabinSubTab,
        string feedInstructionsDraft,
        bool feedGenerating,
        string? feedError,
        Action<int> onSectionChanged,
        Action<int> onVoyageSubTabChanged,
        Action<int> onCabinSubTabChanged,
        Action<string> onFeedInstructionsChanged,
        Action onSaveFeedInstructions,
        Action onGenerateFeed,
        Action<AgentFeedItem> onToggleLike,
        Action<AgentFeedItem> onDiscussFeed,
        Action<AgentFeedItem> onRunFeed,
        Action<AgentFeedItem, string> onFeedFeedback,
        Action onOpenSoul,
        Action onOpenMemory,
        Action onClose)
    {
        var layout = new Grid { Width = width, Background = ArgoPalette.Paper };
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        layout.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

        // 1. Header + Starboat + Current Route Card
        var headerStack = new StackPanel { Spacing = 10, Padding = new Thickness(14, 12, 14, 10) };

        var topBar = new Grid();
        var titleRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6, VerticalAlignment = VerticalAlignment.Center };
        titleRow.Children.Add(new TextBlock
        {
            Text = lang.T("航海图", "Nautical Chart"),
            FontSize = 13.5,
            FontWeight = FontWeights.SemiBold,
            Foreground = ArgoPalette.Ink
        });
        topBar.Children.Add(titleRow);

        var closeBtn = new Button
        {
            Content = ArgoUI.Icon("\uE711", 11.5, ArgoPalette.Secondary),
            Width = 26,
            Height = 26,
            Padding = new Thickness(0),
            HorizontalAlignment = HorizontalAlignment.Right,
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(7)
        };
        AutomationProperties.SetAutomationId(closeBtn, "inspector.close");
        closeBtn.Click += (_, _) => onClose();
        topBar.Children.Add(closeBtn);
        headerStack.Children.Add(topBar);

        var boatRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10, VerticalAlignment = VerticalAlignment.Center };
        boatRow.Children.Add(new ArgoStarboatMark(boatState, 44));
        var nameCol = new StackPanel { Spacing = 2, VerticalAlignment = VerticalAlignment.Center };
        nameCol.Children.Add(new TextBlock { Text = profile.Name, FontSize = 16, FontWeight = FontWeights.Bold, Foreground = ArgoPalette.Ink });
        var statusLine = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 5 };
        statusLine.Children.Add(new Microsoft.UI.Xaml.Shapes.Ellipse
        {
            Width = 6.5,
            Height = 6.5,
            Fill = dshConnected ? ArgoPalette.Good : ArgoPalette.Warn,
            VerticalAlignment = VerticalAlignment.Center
        });
        statusLine.Children.Add(new TextBlock
        {
            Text = dshConnected ? lang.T("DSH 在线", "DSH Live") : lang.T("DSH 未连接", "DSH Offline"),
            FontSize = 11.5,
            Foreground = ArgoPalette.Secondary
        });
        nameCol.Children.Add(statusLine);
        boatRow.Children.Add(nameCol);
        headerStack.Children.Add(boatRow);

        var doneSteps = selected?.ToolSteps.Count(s => s.Status == "completed") ?? 0;
        var totalSteps = selected?.ToolSteps.Count ?? 0;
        var outputCount = selected?.OutputArtifacts.Count ?? 0;

        var routeCard = new Border
        {
            Background = ArgoPalette.Surface,
            BorderBrush = boatState == ArgoStarboatState.NeedsAttention
                ? new SolidColorBrush(ArgoStarboatMark.AmberDockColor)
                : ArgoPalette.Line,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(10),
            Padding = new Thickness(10, 8, 10, 8),
            Child = new StackPanel
            {
                Spacing = 3,
                Children =
                {
                    new TextBlock
                    {
                        Text = $"{lang.T("当前航线", "Current Route")} · {(selected is not null ? selected.StageLabel(lang) : lang.T("待命", "Standing by"))}",
                        FontSize = 11,
                        Foreground = boatState == ArgoStarboatState.NeedsAttention
                            ? new SolidColorBrush(ArgoStarboatMark.AmberDockColor)
                            : ArgoPalette.Muted
                    },
                    new TextBlock
                    {
                        Text = selected?.Title ?? "Main chat",
                        FontSize = 13,
                        FontWeight = FontWeights.SemiBold,
                        Foreground = ArgoPalette.Ink,
                        TextTrimming = TextTrimming.CharacterEllipsis
                    },
                    new TextBlock
                    {
                        Text = totalSteps > 0 || outputCount > 0
                            ? lang.T($"步骤 {doneSteps}/{totalSteps} 已确认 · 产物 {outputCount} 份", $"{doneSteps}/{totalSteps} steps · {outputCount} outputs")
                            : lang.T("等待下达新航线", "Ready for a new task"),
                        FontSize = 11,
                        Foreground = ArgoPalette.Secondary
                    }
                }
            }
        };
        headerStack.Children.Add(routeCard);
        Grid.SetRow(headerStack, 0);
        layout.Children.Add(headerStack);

        // 2. Dual Section Switcher + Sub-tabs (aligned with macOS AgentInspectorDrawer)
        var navStack = new StackPanel { Spacing = 8, Padding = new Thickness(14, 0, 14, 10) };
        var primaryGrid = new Grid { ColumnSpacing = 8 };
        primaryGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        primaryGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

        Button MakePrimaryBtn(int idx, string title, string subtitle)
        {
            var active = inspectorSection == idx;
            var activeBg = new SolidColorBrush(ArgoStarboatMark.DeepSeaColor);
            var activeBorder = new SolidColorBrush(ArgoStarboatMark.CyanColor);
            var b = new Button
            {
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Left,
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(10, 7, 10, 7),
                Background = active ? activeBg : ArgoPalette.Soft,
                BorderBrush = active ? activeBorder : ArgoPalette.Line,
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
            b.Resources["ButtonBackgroundPointerOver"] = active ? ArgoPalette.Brush(0x183654) : ArgoPalette.Hover;
            b.Resources["ButtonBackgroundPressed"] = active ? ArgoPalette.Brush(0x0B1B2B) : ArgoPalette.Line;
            b.Resources["ButtonBorderBrushPointerOver"] = active ? activeBorder : ArgoPalette.Border;
            b.Resources["ButtonBorderBrushPressed"] = active ? activeBorder : ArgoPalette.Border;
            b.Click += (_, _) => onSectionChanged(idx);
            return b;
        }

        var voyageBtn = MakePrimaryBtn(0, lang.T("航程", "Voyage"), lang.T("进度与建议", "Progress & Ideas"));
        AutomationProperties.SetAutomationId(voyageBtn, "inspector.voyage");
        var cabinBtn = MakePrimaryBtn(1, lang.T("船舱", "Cabin"), lang.T("目标、记忆、审批", "Goals, Memory, Approvals"));
        AutomationProperties.SetAutomationId(cabinBtn, "inspector.cabin");
        Grid.SetColumn(voyageBtn, 0);
        Grid.SetColumn(cabinBtn, 1);
        primaryGrid.Children.Add(voyageBtn);
        primaryGrid.Children.Add(cabinBtn);
        navStack.Children.Add(primaryGrid);

        var subRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        if (inspectorSection == 0)
        {
            foreach (var (idx, label) in new[] { (0, lang.T("活动记录", "Activity")), (1, lang.T("企业建议", "Ideas")) })
            {
                var captured = idx;
                var active = voyageSubTab == idx;
                var b = MakeSubPill(label, active, () => onVoyageSubTabChanged(captured));
                subRow.Children.Add(b);
            }
        }
        else
        {
            foreach (var (idx, label) in new[] { (0, lang.T("目标", "Goals")), (1, lang.T("审批", "Approvals")), (2, lang.T("身份与记忆", "Identity")) })
            {
                var captured = idx;
                var active = cabinSubTab == idx;
                var b = MakeSubPill(label, active, () => onCabinSubTabChanged(captured));
                subRow.Children.Add(b);
            }
        }
        navStack.Children.Add(subRow);
        var navBorder = new Border
        {
            BorderBrush = ArgoPalette.Line,
            BorderThickness = new Thickness(0, 0, 0, 1),
            Child = navStack
        };
        Grid.SetRow(navBorder, 1);
        layout.Children.Add(navBorder);

        // 3. Section Body
        var body = new StackPanel { Spacing = 10, Padding = new Thickness(14) };
        if (inspectorSection == 0 && voyageSubTab == 0)
        {
            if (profile.Activities.Count == 0)
            {
                body.Children.Add(new TextBlock
                {
                    Text = lang.T("今天还没有执行活动，在左侧发消息即可实时记录。", "No activity recorded yet today."),
                    FontSize = 12,
                    Foreground = ArgoPalette.Muted,
                    TextWrapping = TextWrapping.Wrap
                });
            }
            foreach (var a in profile.Activities)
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
        else if (inspectorSection == 0 && voyageSubTab == 1)
        {
            body.Children.Add(new TextBlock
            {
                Text = lang.T("建议关注方向（作用于未来生成）", "Feed instructions"),
                FontSize = 12.5,
                FontWeight = FontWeights.SemiBold,
                Foreground = ArgoPalette.Ink
            });
            var instBox = new TextBox
            {
                Text = feedInstructionsDraft,
                PlaceholderText = lang.T("设定未来企业建议的关注重点…", "Guide future ideas…"),
                AcceptsReturn = true,
                TextWrapping = TextWrapping.Wrap,
                MinHeight = 54
            };
            instBox.TextChanged += (_, _) => onFeedInstructionsChanged(instBox.Text);
            body.Children.Add(instBox);

            var feedActions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
            var saveInstBtn = ArgoUI.CreateSecondaryButton(lang.T("保存指令", "Save"));
            saveInstBtn.Click += (_, _) => onSaveFeedInstructions();
            var genBtn = ArgoUI.CreatePrimaryButton(feedGenerating ? lang.T("DSH 生成中…", "Generating…") : lang.T("基于真实空间生成建议", "Generate via DSH"));
            genBtn.IsEnabled = !feedGenerating;
            genBtn.Click += (_, _) => onGenerateFeed();
            feedActions.Children.Add(saveInstBtn);
            feedActions.Children.Add(genBtn);
            body.Children.Add(feedActions);

            if (!string.IsNullOrEmpty(feedError))
            {
                body.Children.Add(new TextBlock { Text = feedError, FontSize = 11.5, Foreground = ArgoPalette.Bad, TextWrapping = TextWrapping.Wrap });
            }

            var items = (profile.FeedItems ?? []).Where(i => i.Feedback != "not_interested").ToList();
            if (items.Count == 0)
            {
                body.Children.Add(new TextBlock
                {
                    Text = lang.T("暂无已生成的企业建议。点击上方按钮后将调用真实 DSH 结合 SOUL、MEMORY、Goals 与工作区文档生成。", "No ideas yet. Click above to generate via real DSH."),
                    FontSize = 12,
                    Foreground = ArgoPalette.Muted,
                    TextWrapping = TextWrapping.Wrap
                });
            }
            foreach (var fi in items)
            {
                var captured = fi;
                var cardStack = new StackPanel { Spacing = 6 };
                cardStack.Children.Add(new TextBlock { Text = $"{fi.Kind.ToUpperInvariant()} · {fi.Category}", FontSize = 10.5, Foreground = ArgoPalette.Muted });
                cardStack.Children.Add(new TextBlock { Text = fi.Title, FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap });
                cardStack.Children.Add(new TextBlock { Text = fi.Summary, FontSize = 12, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap });

                var btnRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
                var likeBtn = new Button { Content = fi.Liked ? "♥ Liked" : "♡ Like", FontSize = 11, Padding = new Thickness(7, 3, 7, 3) };
                likeBtn.Click += (_, _) => onToggleLike(captured);
                btnRow.Children.Add(likeBtn);

                var discussBtn = new Button { Content = lang.T("讨论", "Discuss"), FontSize = 11, Padding = new Thickness(7, 3, 7, 3) };
                discussBtn.Click += (_, _) => onDiscussFeed(captured);
                btnRow.Children.Add(discussBtn);

                if (!string.IsNullOrWhiteSpace(fi.EffectivePrompt))
                {
                    var runBtn = ArgoUI.CreatePrimaryButton(lang.T("立即执行", "Run"));
                    runBtn.FontSize = 11;
                    runBtn.Padding = new Thickness(8, 3, 8, 3);
                    runBtn.Click += (_, _) => onRunFeed(captured);
                    btnRow.Children.Add(runBtn);
                }

                var moreBtn = new Button { Content = "⋯", FontSize = 11, Padding = new Thickness(6, 3, 6, 3) };
                var fbFlyout = new MenuFlyout();
                var m1 = new MenuFlyoutItem { Text = "More like this" };
                m1.Click += (_, _) => onFeedFeedback(captured, "more_like_this");
                var m2 = new MenuFlyoutItem { Text = "Not interested" };
                m2.Click += (_, _) => onFeedFeedback(captured, "not_interested");
                fbFlyout.Items.Add(m1);
                fbFlyout.Items.Add(m2);
                moreBtn.Flyout = fbFlyout;
                btnRow.Children.Add(moreBtn);

                cardStack.Children.Add(btnRow);
                body.Children.Add(new Border
                {
                    Background = ArgoPalette.Surface,
                    BorderBrush = ArgoPalette.Line,
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(10),
                    Padding = new Thickness(10),
                    Child = cardStack
                });
            }
        }
        else if (inspectorSection == 1 && cabinSubTab == 0)
        {
            var goals = profile.Goals ?? [];
            if (goals.Count == 0)
            {
                body.Children.Add(new TextBlock { Text = lang.T("暂无目标记录。", "No goals yet."), FontSize = 12, Foreground = ArgoPalette.Muted });
            }
            foreach (var g in goals)
            {
                var gp = new StackPanel { Spacing = 4 };
                gp.Children.Add(new TextBlock { Text = $"{g.Title} ({g.Category})", FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = ArgoPalette.Ink, TextWrapping = TextWrapping.Wrap });
                if (!string.IsNullOrEmpty(g.Description))
                    gp.Children.Add(new TextBlock { Text = g.Description, FontSize = 12, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap });
                foreach (var d in g.LinkedDocs)
                    gp.Children.Add(new TextBlock { Text = $"• {d.Name} [{d.Status}]", FontSize = 11.5, Foreground = ArgoPalette.Accent });
                body.Children.Add(new Border
                {
                    Background = ArgoPalette.Surface,
                    BorderBrush = ArgoPalette.Line,
                    BorderThickness = new Thickness(1),
                    CornerRadius = new CornerRadius(9),
                    Padding = new Thickness(10),
                    Child = gp
                });
            }
        }
        else if (inspectorSection == 1 && cabinSubTab == 1)
        {
            if (profile.Approvals.Count == 0)
            {
                body.Children.Add(new TextBlock { Text = lang.T("暂无审批记录。", "No approvals yet."), FontSize = 12, Foreground = ArgoPalette.Muted });
            }
            foreach (var ap in profile.Approvals)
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
                            new TextBlock
                            {
                                Text = (ap.Action is not null && ap.Target is not null) ? $"{ap.Action} · {ap.Target}" : ap.Title,
                                FontSize = 12.5,
                                FontWeight = FontWeights.SemiBold,
                                Foreground = isDenied ? ArgoPalette.Bad : ArgoPalette.Ink,
                                TextWrapping = TextWrapping.Wrap
                            },
                            new TextBlock { Text = $"{ap.Purpose ?? ap.Detail} ({ap.Scope})", FontSize = 11.5, Foreground = ArgoPalette.Secondary, TextWrapping = TextWrapping.Wrap }
                        }
                    },
                    Content = new TextBlock
                    {
                        Text = ap.TechnicalDetail ?? ap.Detail,
                        FontSize = 11,
                        FontFamily = ArgoTypography.MonoFont,
                        Foreground = ArgoPalette.Secondary,
                        TextWrapping = TextWrapping.Wrap
                    }
                };
                body.Children.Add(exp);
            }
        }
        else
        {
            // Identity: SOUL & MEMORY clickable cards (open in right canvas for editing)
            var soulBtn = new Button
            {
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Stretch,
                Background = new SolidColorBrush(ArgoStarboatMark.DeepSeaColor),
                BorderBrush = new SolidColorBrush(ArgoStarboatMark.WarmGoldColor),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(12),
                Content = new StackPanel
                {
                    Spacing = 4,
                    Children =
                    {
                        new TextBlock { Text = "SOUL.md · 航行准则", FontSize = 13, FontWeight = FontWeights.Bold, Foreground = new SolidColorBrush(ArgoStarboatMark.WarmGoldColor) },
                        new TextBlock { Text = profile.Soul.Content, FontSize = 11.5, Foreground = new SolidColorBrush(ArgoStarboatMark.SailWhiteColor), TextWrapping = TextWrapping.Wrap, MaxLines = 6, TextTrimming = TextTrimming.CharacterEllipsis }
                    }
                }
            };
            soulBtn.Click += (_, _) => onOpenSoul();

            var memBtn = new Button
            {
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Stretch,
                Background = new SolidColorBrush(ArgoStarboatMark.DeepSeaColor),
                BorderBrush = new SolidColorBrush(ArgoStarboatMark.CyanColor),
                BorderThickness = new Thickness(1),
                CornerRadius = new CornerRadius(12),
                Padding = new Thickness(12),
                Content = new StackPanel
                {
                    Spacing = 4,
                    Children =
                    {
                        new TextBlock { Text = "MEMORY.md · 航海日志", FontSize = 13, FontWeight = FontWeights.Bold, Foreground = new SolidColorBrush(ArgoStarboatMark.CyanColor) },
                        new TextBlock { Text = profile.Memory.Content, FontSize = 11.5, Foreground = new SolidColorBrush(ArgoStarboatMark.SailWhiteColor), TextWrapping = TextWrapping.Wrap, MaxLines = 6, TextTrimming = TextTrimming.CharacterEllipsis }
                    }
                }
            };
            memBtn.Click += (_, _) => onOpenMemory();

            body.Children.Add(soulBtn);
            body.Children.Add(memBtn);
        }

        var sc = new ScrollViewer { Content = body };
        Grid.SetRow(sc, 2);
        layout.Children.Add(sc);

        var wrapper = new Border
        {
            BorderBrush = ArgoPalette.Line,
            BorderThickness = new Thickness(1, 0, 0, 0),
            Child = layout
        };
        AutomationProperties.SetAutomationId(wrapper, "inspector.pane");
        return wrapper;
    }

    private static Button MakeSubPill(string label, bool active, Action onClick)
    {
        var activeBg = new SolidColorBrush(global::Windows.UI.Color.FromArgb(ArgoPalette.IsDark ? (byte)56 : (byte)60, 0x7C, 0xD9, 0xED));
        var activeFg = ArgoPalette.IsDark
            ? new SolidColorBrush(ArgoStarboatMark.CyanColor)
            : new SolidColorBrush(ArgoStarboatMark.DeepSeaColor);
        var b = new Button
        {
            Content = label,
            FontSize = 11.5,
            FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal,
            CornerRadius = new CornerRadius(12),
            Padding = new Thickness(10, 4, 10, 4),
            Background = active ? activeBg : ArgoPalette.Soft,
            Foreground = active ? activeFg : ArgoPalette.Secondary,
            BorderThickness = new Thickness(0)
        };
        b.Resources["ButtonBackgroundPointerOver"] = active
            ? new SolidColorBrush(global::Windows.UI.Color.FromArgb(88, 0x7C, 0xD9, 0xED))
            : ArgoPalette.Hover;
        b.Resources["ButtonBackgroundPressed"] = active
            ? new SolidColorBrush(global::Windows.UI.Color.FromArgb(105, 0x7C, 0xD9, 0xED))
            : ArgoPalette.Line;
        b.Resources["ButtonForegroundPointerOver"] = active ? activeFg : ArgoPalette.Ink;
        b.Resources["ButtonForegroundPressed"] = active ? activeFg : ArgoPalette.Ink;
        b.Click += (_, _) => onClick();
        return b;
    }
}

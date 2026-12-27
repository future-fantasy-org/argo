using Argo.Core;
using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Shapes;

namespace Argo.Windows.Views;

/// <summary>
/// Collapsible ~210px left chat column matching macOS SuperAgentChatView.chatListSidebar:
/// - Search capsule + More (`⋯`) policy menu
/// - Pinned `Main chat` row
/// - `Side chats` section header + `+` button
/// - Single-line side chats list with status dot and right-click delete
/// </summary>
internal static class SuperAgentChatListPane
{
    public static Border Build(
        AppLanguage lang,
        double width,
        string searchQuery,
        SuperAgentTicket? mainTicket,
        IReadOnlyList<SuperAgentTicket> sideTickets,
        string? selectedTicketId,
        bool creatingNewSideChat,
        string acceptMode,
        Action<string> onSearchChanged,
        Action<string> onSelectTicket,
        Action onStartNewSideChat,
        Action<string> onDeleteSideChat,
        Action<string> onChangePolicy)
    {
        var layout = new Grid { Width = width, Background = ArgoPalette.Paper };
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Search + More
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Main chat
        layout.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Side chats header
        layout.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // Scroll list

        // 1. Search capsule + More menu
        var searchRow = new Grid { ColumnSpacing = 6, Padding = new Thickness(10, 10, 10, 10) };
        searchRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        searchRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var searchPill = new Border
        {
            Background = ArgoPalette.Soft,
            CornerRadius = new CornerRadius(16),
            Padding = new Thickness(10, 2, 8, 2)
        };
        var searchInner = new Grid { ColumnSpacing = 6 };
        searchInner.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        searchInner.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        var searchIcon = ArgoUI.Lucide("search", "muted", 12);
        Grid.SetColumn(searchIcon, 0);
        searchInner.Children.Add(searchIcon);

        var searchBox = new TextBox
        {
            PlaceholderText = lang.T("搜索", "Search"),
            Text = searchQuery,
            FontSize = 12.5,
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            Padding = new Thickness(0, 4, 0, 4),
            MinHeight = 26,
            Foreground = ArgoPalette.Ink
        };
        AutomationProperties.SetAutomationId(searchBox, "chat.search");
        searchBox.TextChanged += (_, _) => onSearchChanged(searchBox.Text);
        Grid.SetColumn(searchBox, 1);
        searchInner.Children.Add(searchBox);
        searchPill.Child = searchInner;
        Grid.SetColumn(searchPill, 0);
        searchRow.Children.Add(searchPill);

        var moreBtn = new Button
        {
            Content = new TextBlock { Text = "⋯", FontSize = 14, Foreground = ArgoPalette.Muted },
            Width = 26,
            Height = 26,
            Padding = new Thickness(0),
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(7)
        };
        var moreFlyout = new MenuFlyout();
        var newItem = new MenuFlyoutItem { Text = lang.T("新建 Side chat", "New side chat") };
        newItem.Click += (_, _) => onStartNewSideChat();
        moreFlyout.Items.Add(newItem);
        moreFlyout.Items.Add(new MenuFlyoutSeparator());
        foreach (var mode in new[] { "auto", "observe", "off" })
        {
            var captured = mode;
            var pItem = new ToggleMenuFlyoutItem
            {
                Text = $"{lang.T("策略", "Policy")}: {mode.ToUpperInvariant()}",
                IsChecked = string.Equals(acceptMode, mode, StringComparison.OrdinalIgnoreCase)
            };
            pItem.Click += (_, _) => onChangePolicy(captured);
            moreFlyout.Items.Add(pItem);
        }
        moreBtn.Flyout = moreFlyout;
        Grid.SetColumn(moreBtn, 1);
        searchRow.Children.Add(moreBtn);
        Grid.SetRow(searchRow, 0);
        layout.Children.Add(searchRow);

        // 2. Pinned Main chat row
        var isMainSelected = !creatingNewSideChat && mainTicket is not null && selectedTicketId == mainTicket.Id;
        var mainGrid = new Grid { ColumnSpacing = 8 };
        mainGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        mainGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        mainGrid.Children.Add(new TextBlock
        {
            Text = "Main chat",
            FontSize = 13.5,
            FontWeight = isMainSelected ? FontWeights.SemiBold : FontWeights.Medium,
            Foreground = ArgoPalette.Ink,
            TextTrimming = TextTrimming.CharacterEllipsis,
            VerticalAlignment = VerticalAlignment.Center
        });
        if (mainTicket?.Stage == "working")
        {
            var dot = new Ellipse { Width = 6, Height = 6, Fill = ArgoPalette.Accent, VerticalAlignment = VerticalAlignment.Center };
            Grid.SetColumn(dot, 1);
            mainGrid.Children.Add(dot);
        }
        var mainBtn = new Button
        {
            Content = mainGrid,
            HorizontalAlignment = HorizontalAlignment.Stretch,
            HorizontalContentAlignment = HorizontalAlignment.Stretch,
            Background = isMainSelected ? ArgoPalette.Soft : new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(9),
            Padding = new Thickness(12, 8.5, 12, 8.5),
            Margin = new Thickness(8, 0, 8, 0)
        };
        AutomationProperties.SetAutomationId(mainBtn, "chat.main");
        AutomationProperties.SetName(mainBtn, "Main chat");
        mainBtn.Click += (_, _) =>
        {
            if (mainTicket is not null) onSelectTicket(mainTicket.Id);
        };
        Grid.SetRow(mainBtn, 1);
        layout.Children.Add(mainBtn);

        // 3. Side chats header + '+' button
        var sideHeader = new Grid { Padding = new Thickness(16, 16, 10, 6) };
        sideHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        sideHeader.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        sideHeader.Children.Add(new TextBlock
        {
            Text = "Side chats",
            FontSize = 12,
            FontWeight = FontWeights.Medium,
            Foreground = ArgoPalette.Muted,
            VerticalAlignment = VerticalAlignment.Center
        });
        var newSideBtn = new Button
        {
            Content = ArgoUI.Icon("\uE710", 11.5, ArgoPalette.Secondary),
            Width = 24,
            Height = 24,
            Padding = new Thickness(0),
            Background = new SolidColorBrush(Colors.Transparent),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(6)
        };
        ToolTipService.SetToolTip(newSideBtn, lang.T("新建并行 Side chat", "New Side chat"));
        AutomationProperties.SetAutomationId(newSideBtn, "chat.newSide");
        AutomationProperties.SetName(newSideBtn, lang.T("新建并行 Side chat", "New Side chat"));
        newSideBtn.Click += (_, _) => onStartNewSideChat();
        Grid.SetColumn(newSideBtn, 1);
        sideHeader.Children.Add(newSideBtn);
        Grid.SetRow(sideHeader, 2);
        layout.Children.Add(sideHeader);

        // 4. Side chats scrollable list
        var q = searchQuery.Trim().ToLowerInvariant();
        var filtered = string.IsNullOrEmpty(q)
            ? sideTickets
            : sideTickets.Where(tk =>
                tk.Title.ToLowerInvariant().Contains(q)
                || tk.Prompt.ToLowerInvariant().Contains(q)
                || tk.Messages.Any(m => m.Text.ToLowerInvariant().Contains(q))).ToList();

        var listStack = new StackPanel { Spacing = 2, Padding = new Thickness(8, 0, 8, 14) };

        if (creatingNewSideChat)
        {
            listStack.Children.Add(new Border
            {
                Background = ArgoPalette.AccentBg,
                CornerRadius = new CornerRadius(9),
                Padding = new Thickness(12, 8, 12, 8),
                Child = new TextBlock
                {
                    Text = lang.T("新会话…", "New side chat…"),
                    FontSize = 13,
                    FontWeight = FontWeights.SemiBold,
                    Foreground = ArgoPalette.AccentText
                }
            });
        }

        foreach (var tk in filtered)
        {
            var captured = tk;
            var sel = !creatingNewSideChat && selectedTicketId == tk.Id;
            var rowGrid = new Grid { ColumnSpacing = 6 };
            rowGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            rowGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            rowGrid.Children.Add(new TextBlock
            {
                Text = string.IsNullOrWhiteSpace(tk.Title) ? lang.T("未命名会话", "Untitled chat") : tk.Title,
                FontSize = 13,
                FontWeight = sel ? FontWeights.SemiBold : FontWeights.Normal,
                Foreground = ArgoPalette.Ink,
                TextTrimming = TextTrimming.CharacterEllipsis,
                VerticalAlignment = VerticalAlignment.Center
            });

            if (tk.Stage == "working")
            {
                var dot = new Ellipse { Width = 6, Height = 6, Fill = ArgoPalette.Accent, VerticalAlignment = VerticalAlignment.Center };
                Grid.SetColumn(dot, 1);
                rowGrid.Children.Add(dot);
            }
            else if (tk.NeedsAttention)
            {
                var dot = new Ellipse { Width = 6, Height = 6, Fill = ArgoPalette.Warn, VerticalAlignment = VerticalAlignment.Center };
                Grid.SetColumn(dot, 1);
                rowGrid.Children.Add(dot);
            }

            var itemBtn = new Button
            {
                Content = rowGrid,
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Stretch,
                Background = sel ? ArgoPalette.Soft : new SolidColorBrush(Colors.Transparent),
                BorderThickness = new Thickness(0),
                CornerRadius = new CornerRadius(9),
                Padding = new Thickness(12, 8, 10, 8)
            };
            ToolTipService.SetToolTip(itemBtn, tk.Title);
            itemBtn.Click += (_, _) => onSelectTicket(captured.Id);

            var ctx = new MenuFlyout();
            var del = new MenuFlyoutItem { Text = lang.T("删除此 Side chat", "Delete Side chat") };
            del.Click += (_, _) => onDeleteSideChat(captured.Id);
            ctx.Items.Add(del);
            itemBtn.ContextFlyout = ctx;

            listStack.Children.Add(itemBtn);
        }

        var scroll = new ScrollViewer
        {
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            Content = listStack
        };
        Grid.SetRow(scroll, 3);
        layout.Children.Add(scroll);

        var host = new Border
        {
            Background = ArgoPalette.Paper,
            BorderBrush = ArgoPalette.Line,
            BorderThickness = new Thickness(0, 0, 1, 0),
            Child = layout
        };
        AutomationProperties.SetAutomationId(host, "chat.sidebar");
        return host;
    }
}

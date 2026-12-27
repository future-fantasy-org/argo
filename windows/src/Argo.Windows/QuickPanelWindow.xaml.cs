using Argo.Core;
using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Windows.Graphics;
using Windows.System;

namespace Argo.Windows;

public sealed partial class QuickPanelWindow : Window
{
    private readonly ArgoStore _store;
    private readonly Action<NavDestination, string?> _openWorkspace;
    private bool _isAskMode = true;

    public QuickPanelWindow(ArgoStore store, Action<NavDestination, string?> openWorkspace)
    {
        _store = store;
        _openWorkspace = openWorkspace;
        InitializeComponent();

        // Frameless floating Spotlight-style panel with native Win11 rounded corners & shadow
        ExtendsContentIntoTitleBar = true;
        SetTitleBar(DragArea);
        var appIconPath = System.IO.Path.Combine(AppContext.BaseDirectory, "Assets", "AppIcon.ico");
        if (System.IO.File.Exists(appIconPath))
        {
            AppWindow.SetIcon(appIconPath);
        }
        if (AppWindow.Presenter is OverlappedPresenter presenter)
        {
            presenter.IsAlwaysOnTop = true;
            presenter.IsMinimizable = false;
            presenter.IsMaximizable = false;
            presenter.IsResizable = false;
            presenter.SetBorderAndTitleBar(true, false);
        }

        // Upper-center positioning (matching macOS QuickPanelController.positionUpperCenter)
        var workArea = DisplayArea.GetFromWindowId(AppWindow.Id, DisplayAreaFallback.Primary).WorkArea;
        const int width = 548;
        const int height = 356;
        var x = workArea.X + (workArea.Width - width) / 2;
        var y = workArea.Y + Math.Max(48, (int)(workArea.Height * 0.16));
        AppWindow.MoveAndResize(new RectInt32(x, y, width, height));

        PanelLogoHost.Content = ArgoUI.CreateLogoMark(18);
        OpenWsIconHost.Content = ArgoUI.Lucide("app-window", "default", 13);
        TopCloseBtn.Content = ArgoUI.Lucide("x", "muted", 14);
        AttachIconHost.Content = ArgoUI.Lucide("paperclip", "default", 13);

        RefreshLocalizedText();
        PromptInput.Text = _store.QuickAskDraft;
        PromptInput.TextChanged += (_, _) => UpdateSubmitState();
        UpdateSubmitState();
        DispatcherQueue.TryEnqueue(() => PromptInput.Focus(FocusState.Programmatic));
    }

    private void UpdateSubmitState()
    {
        var hasText = !string.IsNullOrWhiteSpace(PromptInput.Text);
        var disabledBg = ArgoPalette.IsDark ? ArgoPalette.Brush(0x3B4458) : ArgoPalette.Brush(0xCBD2DF);
        SubmitBtn.Resources["ButtonBackgroundDisabled"] = disabledBg;
        SubmitBtn.Resources["ButtonBorderBrushDisabled"] = new SolidColorBrush(Colors.Transparent);
        SubmitBtn.Resources["ButtonForegroundDisabled"] = new SolidColorBrush(Colors.White);
        SubmitBtn.Resources["ButtonBackgroundPointerOver"] = ArgoPalette.AccentDark;
        SubmitBtn.Resources["ButtonBackgroundPressed"] = ArgoPalette.AccentDark;
        SubmitBtn.IsEnabled = hasText;
        SubmitBtn.Background = hasText ? ArgoPalette.Accent : disabledBg;
    }

    private void RefreshLocalizedText()
    {
        var dark = _store.Theme == AppTheme.Dark;
        ArgoPalette.IsDark = dark;
        PanelRoot.RequestedTheme = dark ? ElementTheme.Dark : ElementTheme.Light;
        PanelRoot.Background = ArgoPalette.Paper;
        PanelRoot.BorderBrush = ArgoPalette.Border;
        SpaceHeader.Foreground = ArgoPalette.Ink;
        OpenWorkspaceBtn.Background = ArgoPalette.Paper;
        OpenWorkspaceBtn.BorderBrush = ArgoPalette.Border;
        OpenWorkspaceText.Foreground = ArgoPalette.Ink;
        InputBorder.Background = ArgoPalette.Paper;
        InputBorder.BorderBrush = ArgoPalette.Border;
        PromptInput.Foreground = ArgoPalette.Ink;
        AttachDocBtn.Background = ArgoPalette.Paper;
        AttachDocBtn.BorderBrush = ArgoPalette.Border;
        AttachDocText.Foreground = ArgoPalette.Ink;
        CloseBtn.Background = ArgoPalette.Paper;
        CloseBtn.BorderBrush = ArgoPalette.Border;
        CloseBtn.Foreground = ArgoPalette.Ink;
        AnswerCard.Background = ArgoPalette.Soft;
        AnswerCard.BorderBrush = ArgoPalette.Line;
        AnswerText.Foreground = ArgoPalette.Ink;
        OpenWsIconHost.Content = ArgoUI.Lucide("app-window", "default", 13);
        AttachIconHost.Content = ArgoUI.Lucide("paperclip", "default", 13);

        var lang = _store.Language;
        SpaceHeader.Text = $"{_store.ActiveSpace.OrgName} / {_store.ActiveSpace.Name}";
        OpenWorkspaceText.Text = lang.T("在工作台打开", "Open workspace");

        AskModeBtn.Content = new TextBlock
        {
            Text = lang.T("问一问", "Ask"),
            FontSize = 12.5,
            FontWeight = _isAskMode ? FontWeights.SemiBold : FontWeights.Medium,
            Foreground = _isAskMode ? ArgoPalette.AccentText : ArgoPalette.Secondary
        };
        AskModeBtn.Background = _isAskMode ? ArgoPalette.AccentBg : ArgoPalette.Soft;
        AskModeBtn.Resources["ButtonBackgroundPointerOver"] = _isAskMode ? ArgoPalette.AccentBg : ArgoPalette.Hover;

        NewWorkModeBtn.Content = new TextBlock
        {
            Text = lang.T("新建事项", "New work item"),
            FontSize = 12.5,
            FontWeight = !_isAskMode ? FontWeights.SemiBold : FontWeights.Medium,
            Foreground = !_isAskMode ? ArgoPalette.AccentText : ArgoPalette.Secondary
        };
        NewWorkModeBtn.Background = !_isAskMode ? ArgoPalette.AccentBg : ArgoPalette.Soft;
        NewWorkModeBtn.Resources["ButtonBackgroundPointerOver"] = !_isAskMode ? ArgoPalette.AccentBg : ArgoPalette.Hover;

        PromptInput.PlaceholderText = _isAskMode
            ? lang.T("问一个问题，仅保存在个人会话…", "Ask a question (stays private in Sessions)…")
            : lang.T("想达成什么结果，交给谁验收？", "What outcome do you want, and who will review it?");
        AttachDocText.Text = lang.T("资料", "Doc");
        PrivacyHint.Text = lang.T("不自动抓取屏幕或剪贴板", "Never auto-captures screen");
        CloseBtn.Content = lang.T("关闭", "Close");
        SubmitBtn.Content = _isAskMode ? lang.T("发送", "Send") : lang.T("查看草稿", "Preview draft");
        OpenSessionLink.Content = lang.T("在会话中查看", "Open in Sessions");
        TurnIntoWorkBtn.Content = lang.T("转为事项", "Turn into work item");

        // Rebuild doc attach flyout & chips
        var flyout = new MenuFlyout();
        foreach (var doc in _store.SpaceDocs.Where(d => d.CanRead(_store.CurrentUserId)))
        {
            var captured = doc;
            var item = new ToggleMenuFlyoutItem
            {
                Text = $"{doc.Name} v{doc.Version}",
                IsChecked = _store.QuickAttachedFileIds.Contains(doc.Id)
            };
            item.Click += (_, _) =>
            {
                if (_store.QuickAttachedFileIds.Contains(captured.Id)) _store.QuickAttachedFileIds.Remove(captured.Id);
                else _store.QuickAttachedFileIds.Add(captured.Id);
                RefreshLocalizedText();
            };
            flyout.Items.Add(item);
        }
        AttachDocBtn.Flyout = flyout;

        AttachedDocsRow.Children.Clear();
        foreach (var fid in _store.QuickAttachedFileIds.ToList())
        {
            var doc = _store.SpaceDocs.FirstOrDefault(d => d.Id == fid);
            if (doc is null) continue;
            var captured = fid;
            var sp = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 4 };
            sp.Children.Add(new TextBlock { Text = $"{doc.Name} v{doc.Version}", FontSize = 11.5, Foreground = ArgoPalette.Accent });
            sp.Children.Add(ArgoUI.Lucide("x", "accent", 10));
            var chip = new Button
            {
                Content = sp,
                Background = ArgoPalette.AccentBg,
                BorderThickness = new Thickness(0),
                CornerRadius = new CornerRadius(11),
                Padding = new Thickness(8, 3, 8, 3)
            };
            chip.Click += (_, _) => { _store.QuickAttachedFileIds.Remove(captured); RefreshLocalizedText(); };
            AttachedDocsRow.Children.Add(chip);
        }
        AttachedDocsRow.Visibility = AttachedDocsRow.Children.Count > 0 ? Visibility.Visible : Visibility.Collapsed;
        UpdateSubmitState();
    }

    private void SaveCurrentDraft()
    {
        if (_isAskMode) _store.QuickAskDraft = PromptInput.Text;
        else _store.QuickNewWorkDraft = PromptInput.Text;
    }

    private void OnAskModeClick(object sender, RoutedEventArgs e)
    {
        SaveCurrentDraft();
        _isAskMode = true;
        PromptInput.Text = _store.QuickAskDraft;
        RefreshLocalizedText();
    }

    private void OnNewWorkModeClick(object sender, RoutedEventArgs e)
    {
        SaveCurrentDraft();
        _isAskMode = false;
        PromptInput.Text = _store.QuickNewWorkDraft;
        AnswerCard.Visibility = Visibility.Collapsed;
        RefreshLocalizedText();
    }

    private void OnPromptKeyDown(object sender, KeyRoutedEventArgs e)
    {
        if (e.Key == VirtualKey.Escape)
        {
            SaveCurrentDraft();
            Close();
        }
        else if (e.Key == VirtualKey.Enter &&
                 Microsoft.UI.Input.InputKeyboardSource.GetKeyStateForCurrentThread(VirtualKey.Control)
                     .HasFlag(global::Windows.UI.Core.CoreVirtualKeyStates.Down))
        {
            e.Handled = true;
            Submit();
        }
    }

    private void OnSubmitClick(object sender, RoutedEventArgs e) => Submit();

    private void Submit()
    {
        var text = PromptInput.Text.Trim();
        if (string.IsNullOrEmpty(text)) return;

        if (_isAskMode)
        {
            var session = _store.AskAssistant(text, _store.QuickAttachedFileIds);
            AnswerText.Text = session.Turns[^1].Answer;
            AnswerCard.Visibility = Visibility.Visible;
            _store.QuickAskDraft = "";
            PromptInput.Text = "";
            UpdateSubmitState();
        }
        else
        {
            _store.QuickNewWorkDraft = "";
            Close();
            _openWorkspace(NavDestination.Work, text);
        }
    }

    private void OnOpenWorkspaceClick(object sender, RoutedEventArgs e)
    {
        SaveCurrentDraft();
        Close();
        _openWorkspace(NavDestination.Today, null);
    }

    private void OnOpenSessionClick(object sender, RoutedEventArgs e)
    {
        Close();
        _openWorkspace(NavDestination.Sessions, null);
    }

    private void OnTurnIntoWorkClick(object sender, RoutedEventArgs e)
    {
        _store.QuickNewWorkDraft = AnswerText.Text;
        OnNewWorkModeClick(sender, e);
    }

    private void OnPanelLoaded(object sender, RoutedEventArgs e)
    {
        PromptInput.Focus(FocusState.Programmatic);
    }

    private void OnEscapeAccelerator(KeyboardAccelerator sender, KeyboardAcceleratorInvokedEventArgs args)
    {
        args.Handled = true;
        SaveCurrentDraft();
        Close();
    }

    private void OnCloseClick(object sender, RoutedEventArgs e)
    {
        SaveCurrentDraft();
        Close();
    }
}

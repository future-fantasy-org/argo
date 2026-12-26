using Argo.Core;
using Microsoft.UI.Xaml;

namespace Argo.Windows;

public partial class App : Application
{
    public static ArgoStore Store { get; } = new(seed: false);
    public static MainWindow? MainWorkspaceWindow { get; private set; }
    private static QuickPanelWindow? _quickPanel;

    public App()
    {
        InitializeComponent();
    }

    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        MainWorkspaceWindow = new MainWindow(Store);
        MainWorkspaceWindow.Activate();
    }

    public static void ToggleQuickPanel()
    {
        if (_quickPanel is null)
        {
            _quickPanel = new QuickPanelWindow(Store, (dest, draftGoal) =>
            {
                Store.SelectedDestination = dest;
                MainWorkspaceWindow?.NavigateTo(dest, draftGoal);
                MainWorkspaceWindow?.Activate();
            });
            _quickPanel.Closed += (_, _) => _quickPanel = null;
        }
        _quickPanel.Activate();
    }
}

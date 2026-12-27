using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;

namespace Argo.Windows.Views;

/// <summary>
/// Editorial Markdown and CSV block renderer for WinUI 3 matching macOS RichDocumentView.swift.
/// Uses unified Segoe UI Variable / Microsoft YaHei UI typography and hairline tables.
/// </summary>
internal static class SuperAgentMarkdownRenderer
{
    public static StackPanel BuildMarkdown(string raw, bool compact)
    {
        var panel = new StackPanel { Spacing = compact ? 8 : 14 };
        var lines = raw.Replace("\r\n", "\n").Split('\n');
        var i = 0;

        while (i < lines.Length)
        {
            var t = lines[i].Trim();
            if (string.IsNullOrEmpty(t))
            {
                i++;
                continue;
            }

            // Fenced code block
            if (t.StartsWith("```"))
            {
                var langTag = t.Length > 3 ? t[3..].Trim() : "";
                i++;
                var codeLines = new List<string>();
                while (i < lines.Length && !lines[i].Trim().StartsWith("```"))
                {
                    codeLines.Add(lines[i]);
                    i++;
                }
                if (i < lines.Length) i++;

                var codeStack = new StackPanel { Spacing = 4 };
                if (!string.IsNullOrEmpty(langTag))
                {
                    codeStack.Children.Add(new TextBlock
                    {
                        Text = langTag,
                        FontSize = 10.5,
                        FontFamily = ArgoTypography.MonoFont,
                        FontWeight = FontWeights.Medium,
                        Foreground = ArgoPalette.Muted
                    });
                }
                codeStack.Children.Add(new ScrollViewer
                {
                    HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
                    VerticalScrollBarVisibility = ScrollBarVisibility.Disabled,
                    Content = new TextBlock
                    {
                        Text = string.Join('\n', codeLines),
                        FontSize = 12,
                        FontFamily = ArgoTypography.MonoFont,
                        Foreground = ArgoPalette.Ink,
                        IsTextSelectionEnabled = true
                    }
                });
                panel.Children.Add(new Border
                {
                    Background = ArgoPalette.Soft,
                    CornerRadius = new CornerRadius(8),
                    Padding = new Thickness(12, 10, 12, 10),
                    Child = codeStack
                });
                continue;
            }

            // Horizontal divider
            if (t is "---" or "***" or "___")
            {
                panel.Children.Add(ArgoUI.HDivider(new Thickness(0, 4, 0, 4)));
                i++;
                continue;
            }

            // Headings
            if (t.StartsWith('#'))
            {
                var level = Math.Min(4, t.TakeWhile(c => c == '#').Count());
                var text = StripInlineMarkers(t[level..].Trim());
                if (!string.IsNullOrEmpty(text))
                {
                    panel.Children.Add(new TextBlock
                    {
                        Text = text,
                        FontSize = compact ? (level == 1 ? 15.5 : 14) : (level == 1 ? 21 : level == 2 ? 17.5 : 15),
                        FontWeight = FontWeights.Bold,
                        Foreground = ArgoPalette.Ink,
                        TextWrapping = TextWrapping.Wrap,
                        Margin = new Thickness(0, compact ? 3 : 8, 0, 0),
                        IsTextSelectionEnabled = true
                    });
                }
                i++;
                continue;
            }

            // Markdown table
            if (t.Contains('|') && i + 1 < lines.Length && IsTableSeparator(lines[i + 1].Trim()))
            {
                var headers = SplitPipeRow(t);
                i += 2;
                var rows = new List<List<string>>();
                while (i < lines.Length && lines[i].Trim().Contains('|'))
                {
                    rows.Add(SplitPipeRow(lines[i].Trim()));
                    i++;
                }
                panel.Children.Add(BuildTable(headers, rows, compact));
                continue;
            }

            // Blockquote
            if (t.StartsWith('>'))
            {
                var qLines = new List<string>();
                while (i < lines.Length && lines[i].Trim().StartsWith('>'))
                {
                    qLines.Add(StripInlineMarkers(lines[i].Trim()[1..].Trim()));
                    i++;
                }
                var qGrid = new Grid { ColumnSpacing = 10 };
                qGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(3) });
                qGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
                var bar = new Border { Background = ArgoPalette.Border, CornerRadius = new CornerRadius(2) };
                Grid.SetColumn(bar, 0);
                qGrid.Children.Add(bar);
                var qText = new TextBlock
                {
                    Text = string.Join('\n', qLines),
                    FontSize = compact ? 12.5 : 14,
                    LineHeight = compact ? 20 : 23,
                    Foreground = ArgoPalette.Secondary,
                    TextWrapping = TextWrapping.Wrap,
                    IsTextSelectionEnabled = true
                };
                Grid.SetColumn(qText, 1);
                qGrid.Children.Add(qText);
                panel.Children.Add(qGrid);
                continue;
            }

            // Bullet list
            if (t.StartsWith("- ") || t.StartsWith("* ") || t.StartsWith("• ") || t.StartsWith("· "))
            {
                var listStack = new StackPanel { Spacing = compact ? 4 : 7 };
                while (i < lines.Length)
                {
                    var lt = lines[i].Trim();
                    if (!(lt.StartsWith("- ") || lt.StartsWith("* ") || lt.StartsWith("• ") || lt.StartsWith("· ")))
                        break;
                    var itemGrid = new Grid { ColumnSpacing = 8 };
                    itemGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
                    itemGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
                    var dot = new TextBlock
                    {
                        Text = "·",
                        FontSize = compact ? 14 : 16,
                        FontWeight = FontWeights.Bold,
                        Foreground = ArgoPalette.Muted
                    };
                    Grid.SetColumn(dot, 0);
                    itemGrid.Children.Add(dot);
                    var itemText = new TextBlock
                    {
                        Text = StripInlineMarkers(lt[2..].Trim()),
                        FontSize = compact ? 13 : 14.5,
                        LineHeight = compact ? 20 : 24,
                        Foreground = ArgoPalette.Ink,
                        TextWrapping = TextWrapping.Wrap,
                        IsTextSelectionEnabled = true
                    };
                    Grid.SetColumn(itemText, 1);
                    itemGrid.Children.Add(itemText);
                    listStack.Children.Add(itemGrid);
                    i++;
                }
                panel.Children.Add(listStack);
                continue;
            }

            // Paragraph
            var clean = StripInlineMarkers(t);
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

    public static UIElement BuildCsvTable(string csvText)
    {
        var lines = csvText.Replace("\r\n", "\n")
            .Split('\n', StringSplitOptions.RemoveEmptyEntries)
            .Select(l => l.Split(',').Select(c => c.Trim().Trim('"')).ToList())
            .Where(r => r.Count > 0)
            .ToList();
        if (lines.Count == 0)
        {
            return new TextBlock
            {
                Text = csvText,
                FontSize = 12.5,
                FontFamily = ArgoTypography.MonoFont,
                Foreground = ArgoPalette.Ink,
                TextWrapping = TextWrapping.Wrap
            };
        }
        return BuildTable(lines[0], lines.Skip(1).ToList(), compact: false);
    }

    private static UIElement BuildTable(List<string> headers, List<List<string>> rows, bool compact)
    {
        var colCount = Math.Max(headers.Count, rows.Count > 0 ? rows.Max(r => r.Count) : 1);
        var tableStack = new StackPanel { Spacing = 0 };
        tableStack.Children.Add(BuildTableRow(headers, colCount, isHeader: true, compact));
        for (var r = 0; r < rows.Count; r++)
        {
            tableStack.Children.Add(BuildTableRow(rows[r], colCount, isHeader: false, compact, isLast: r == rows.Count - 1));
        }
        var bordered = new Border
        {
            BorderBrush = ArgoPalette.Line,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(8),
            Child = tableStack
        };
        if (colCount >= 4)
        {
            return new ScrollViewer
            {
                HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
                VerticalScrollBarVisibility = ScrollBarVisibility.Disabled,
                Content = bordered
            };
        }
        return bordered;
    }

    private static Border BuildTableRow(List<string> cols, int colCount, bool isHeader, bool compact, bool isLast = false)
    {
        var grid = new Grid { ColumnSpacing = 12, Padding = new Thickness(10, compact ? 6 : 9, 10, compact ? 6 : 9) };
        for (var c = 0; c < colCount; c++)
        {
            grid.ColumnDefinitions.Add(new ColumnDefinition
            {
                Width = new GridLength(1, GridUnitType.Star),
                MinWidth = colCount >= 4 ? 110 : 60
            });
            var tb = new TextBlock
            {
                Text = c < cols.Count ? StripInlineMarkers(cols[c]) : "",
                FontSize = compact ? 12 : 13,
                FontWeight = isHeader ? FontWeights.SemiBold : FontWeights.Normal,
                Foreground = isHeader ? ArgoPalette.Secondary : ArgoPalette.Ink,
                TextWrapping = TextWrapping.Wrap,
                IsTextSelectionEnabled = true
            };
            Grid.SetColumn(tb, c);
            grid.Children.Add(tb);
        }
        return new Border
        {
            Background = isHeader ? ArgoPalette.Soft : new SolidColorBrush(Microsoft.UI.Colors.Transparent),
            BorderBrush = isHeader ? ArgoPalette.Border : ArgoPalette.Line,
            BorderThickness = new Thickness(0, 0, 0, isLast ? 0 : 1),
            Child = grid
        };
    }

    private static bool IsTableSeparator(string s) =>
        s.Contains('|') && s.Contains('-') && s.All(c => c is '|' or '-' or ':' or ' ');

    private static List<string> SplitPipeRow(string line) =>
        line.Trim().Trim('|').Split('|').Select(c => c.Trim()).ToList();

    private static string StripInlineMarkers(string s) =>
        s.Replace("**", "").Replace("`", "");
}

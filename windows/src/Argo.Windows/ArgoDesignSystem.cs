using Microsoft.UI;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Imaging;
using Microsoft.UI.Xaml.Shapes;
using Windows.Foundation;
using Windows.UI;

namespace Argo.Windows;

public static class ArgoPalette
{
    public static bool IsDark { get; set; }

    public static Color Hex(uint rgb, byte alpha = 255) =>
        Color.FromArgb(alpha, (byte)((rgb >> 16) & 0xFF), (byte)((rgb >> 8) & 0xFF), (byte)(rgb & 0xFF));

    public static SolidColorBrush Brush(uint rgb, byte alpha = 255) => new(Hex(rgb, alpha));
    private static SolidColorBrush Adaptive(uint lightHex, uint darkHex) => Brush(IsDark ? darkHex : lightHex);

    // Exact 1-to-1 Light & Dark palette matching macOS ArgoDesignSystem.swift
    public static SolidColorBrush Ink => Adaptive(0x1C2436, 0xECEFF5);
    public static SolidColorBrush Secondary => Adaptive(0x535F73, 0xA6B0C3);
    public static SolidColorBrush Muted => Adaptive(0x8A94A6, 0x7E889B);
    public static SolidColorBrush Sub => Adaptive(0x727E92, 0x909AB0);
    public static SolidColorBrush Line => Adaptive(0xE8EBF1, 0x262D3D);
    public static SolidColorBrush Border => Adaptive(0xD9DFE9, 0x30384B);
    public static SolidColorBrush Soft => Adaptive(0xF5F7FA, 0x151923);
    public static SolidColorBrush Hover => Adaptive(0xEEF1F6, 0x232938);
    public static SolidColorBrush Surface => Adaptive(0xFAFBFD, 0x1B202C);
    public static SolidColorBrush Paper => Adaptive(0xFFFFFF, 0x1F2533);
    public static SolidColorBrush BubbleOther => Adaptive(0xF3F5F8, 0x252C3D);
    public static SolidColorBrush BubbleMine => Adaptive(0xE8EFFF, 0x243466);

    public static SolidColorBrush Accent => Brush(0x4168F6);
    public static SolidColorBrush AccentDark => Brush(0x3157DF);
    public static SolidColorBrush AccentText => Adaptive(0x4168F6, 0x8AB4FF);
    public static SolidColorBrush AccentBg => Adaptive(0xEBF0FF, 0x223059);
    public static SolidColorBrush Good => Brush(0x16A47C);
    public static SolidColorBrush GoodBg => Brush(0x16A47C, 30);
    public static SolidColorBrush Warn => Brush(0xE38827);
    public static SolidColorBrush WarnBg => Brush(0xE38827, 33);
    public static SolidColorBrush Bad => Brush(0xDE5359);
    public static SolidColorBrush BadBg => Brush(0xDE5359, 30);
    public static SolidColorBrush Purple => Brush(0x7C5CFF);
    public static SolidColorBrush PurpleBg => Brush(0x7C5CFF, 28);
    public static SolidColorBrush OnlineDot => Brush(0x20BA81);

    public static LinearGradientBrush PrimaryGradient()
    {
        var g = new LinearGradientBrush { StartPoint = new Point(0, 0), EndPoint = new Point(1, 1) };
        g.GradientStops.Add(new GradientStop { Color = Hex(0x456DF8), Offset = 0 });
        g.GradientStops.Add(new GradientStop { Color = Hex(0x355CEB), Offset = 1 });
        return g;
    }

    public static Color PlatformColor(string id) => id switch
    {
        "github" => Hex(0x24292F),
        "jira" => Hex(0x2684FF),
        "feishu" => Hex(0x00B6F0),
        "notion" => Hex(0x1C2436),
        "gcal" => Hex(0x4285F4),
        "gmail" => Hex(0xEA4335),
        "slack" => Hex(0x611F69),
        "figma" => Hex(0xA259FF),
        _ => Hex(0x4168F6)
    };

    public static string PlatformGlyph(string id) => id switch
    {
        "github" => "\uE943",
        "jira" => "\uE762",
        "feishu" => "\uE724",
        "notion" => "\uE8A5",
        "gcal" => "\uE787",
        "gmail" => "\uE715",
        "slack" => "\uE8BD",
        "figma" => "\uE790",
        _ => "\uE774"
    };
}

public static class ArgoTypography
{
    public static readonly FontFamily UiFont = new("Segoe UI Variable, Microsoft YaHei UI, Segoe UI");
    public static readonly FontFamily MonoFont = new("Cascadia Mono, Consolas, Microsoft YaHei UI");
}

public static class ArgoUI
{
    public static FontIcon Icon(string glyph, double size = 14, Brush? foreground = null) => new()
    {
        Glyph = glyph,
        FontFamily = new FontFamily("Segoe Fluent Icons, Segoe MDL2 Assets"),
        FontSize = size,
        Foreground = foreground ?? ArgoPalette.Secondary
    };

    public static FrameworkElement Svg(string relativePath, double size)
    {
        var fullPath = System.IO.Path.Combine(AppContext.BaseDirectory, "Assets", "Icons", relativePath);
        if (System.IO.File.Exists(fullPath))
        {
            var src = new SvgImageSource(new Uri(fullPath))
            {
                RasterizePixelWidth = size * 2,
                RasterizePixelHeight = size * 2
            };
            return new Image
            {
                Source = src,
                Width = size,
                Height = size,
                Stretch = Stretch.Uniform,
                VerticalAlignment = VerticalAlignment.Center,
                HorizontalAlignment = HorizontalAlignment.Center
            };
        }
        return Icon("\uE774", size, ArgoPalette.Secondary);
    }

    /// <summary>Exact Lucide icon exported from Web's lucide-react package.</summary>
    public static FrameworkElement Lucide(string name, string tone = "default", double size = 16)
    {
        var resolvedTone = (tone == "default" && ArgoPalette.IsDark) ? "dark" : tone;
        return Svg(System.IO.Path.Combine("UI", $"{name}-{resolvedTone}.svg"), size);
    }

    /// <summary>Exact Argo brand mark from web/public/argo.svg.</summary>
    public static FrameworkElement CreateLogoMark(double size = 24) => Svg("argo.svg", size);

    /// <summary>Flowing wave + geometric sailboat hero illustration matching Argo-Web.png.</summary>
    public static FrameworkElement CreateHeroIllustration(double w = 390, double h = 116)
    {
        var canvas = new Canvas { Width = w, Height = h, IsHitTestVisible = false };

        for (int i = 0; i < 7; i++)
        {
            var offset = i * 5.2;
            var geo = new PathGeometry();
            var fig = new PathFigure { StartPoint = new Point(0, h * 0.78 + offset * 0.35), IsClosed = false };
            fig.Segments.Add(new BezierSegment
            {
                Point1 = new Point(w * 0.32, h * 0.42 + offset),
                Point2 = new Point(w * 0.68, h * 0.96 - offset * 0.45),
                Point3 = new Point(w, h * 0.72 + offset * 0.3)
            });
            geo.Figures.Add(fig);
            var alpha = (byte)Math.Max(14, 58 - i * 6);
            var stroke = new LinearGradientBrush { StartPoint = new Point(0, 0.5), EndPoint = new Point(1, 0.5) };
            stroke.GradientStops.Add(new GradientStop { Color = ArgoPalette.Hex(0x4168F6, 8), Offset = 0 });
            stroke.GradientStops.Add(new GradientStop { Color = ArgoPalette.Hex(0x4168F6, alpha), Offset = 0.55 });
            stroke.GradientStops.Add(new GradientStop { Color = ArgoPalette.Hex(0x7EA4FF, 10), Offset = 1 });
            canvas.Children.Add(new Microsoft.UI.Xaml.Shapes.Path { Data = geo, Stroke = stroke, StrokeThickness = 1.35 });
        }

        var bx = w * 0.64;
        var by = h * 0.76;
        var sc = Math.Min(w, h) * 0.62;

        var bigSail = new PathGeometry();
        var bsf = new PathFigure { StartPoint = new Point(bx, by - sc), IsClosed = true };
        bsf.Segments.Add(new LineSegment { Point = new Point(bx + sc * 0.62, by - sc * 0.08) });
        bsf.Segments.Add(new LineSegment { Point = new Point(bx + sc * 0.04, by - sc * 0.14) });
        bigSail.Figures.Add(bsf);
        var bsGrad = new LinearGradientBrush { StartPoint = new Point(0, 0), EndPoint = new Point(1, 1) };
        bsGrad.GradientStops.Add(new GradientStop { Color = ArgoPalette.Hex(0x90C2FF, 220), Offset = 0 });
        bsGrad.GradientStops.Add(new GradientStop { Color = ArgoPalette.Hex(0x4F80FF, 195), Offset = 1 });
        canvas.Children.Add(new Microsoft.UI.Xaml.Shapes.Path { Data = bigSail, Fill = bsGrad });

        var jib = new PathGeometry();
        var jf = new PathFigure { StartPoint = new Point(bx - sc * 0.05, by - sc * 0.86), IsClosed = true };
        jf.Segments.Add(new LineSegment { Point = new Point(bx - sc * 0.05, by - sc * 0.14) });
        jf.Segments.Add(new LineSegment { Point = new Point(bx - sc * 0.44, by - sc * 0.06) });
        jib.Figures.Add(jf);
        var jGrad = new LinearGradientBrush { StartPoint = new Point(0.5, 0), EndPoint = new Point(0.2, 1) };
        jGrad.GradientStops.Add(new GradientStop { Color = ArgoPalette.Hex(0x3D6BFF), Offset = 0 });
        jGrad.GradientStops.Add(new GradientStop { Color = ArgoPalette.Hex(0x264CE0), Offset = 1 });
        canvas.Children.Add(new Microsoft.UI.Xaml.Shapes.Path { Data = jib, Fill = jGrad });

        var hull = new PathGeometry();
        var hf = new PathFigure { StartPoint = new Point(bx - sc * 0.52, by - sc * 0.02), IsClosed = true };
        hf.Segments.Add(new LineSegment { Point = new Point(bx + sc * 0.70, by - sc * 0.02) });
        hf.Segments.Add(new LineSegment { Point = new Point(bx + sc * 0.45, by + sc * 0.14) });
        hf.Segments.Add(new LineSegment { Point = new Point(bx - sc * 0.34, by + sc * 0.14) });
        hull.Figures.Add(hf);
        var hGrad = new LinearGradientBrush { StartPoint = new Point(0, 0), EndPoint = new Point(1, 1) };
        hGrad.GradientStops.Add(new GradientStop { Color = ArgoPalette.Hex(0x2954EC), Offset = 0 });
        hGrad.GradientStops.Add(new GradientStop { Color = ArgoPalette.Hex(0x1A38B8), Offset = 1 });
        canvas.Children.Add(new Microsoft.UI.Xaml.Shapes.Path { Data = hull, Fill = hGrad });

        return canvas;
    }

    public static FrameworkElement CreateAvatar(string id, string name, double size = 34, bool online = false)
    {
        var grid = new Grid { Width = size, Height = size };

        if (id == "argo")
        {
            grid.Children.Add(Svg("assistant.svg", size));
        }
        else
        {
            var avatarPath = System.IO.Path.Combine(AppContext.BaseDirectory, "Assets", "Avatars", $"{id}.png");
            if (System.IO.File.Exists(avatarPath))
            {
                var imgBrush = new ImageBrush
                {
                    ImageSource = new BitmapImage(new Uri(avatarPath)),
                    Stretch = Stretch.UniformToFill
                };
                grid.Children.Add(new Ellipse
                {
                    Width = size,
                    Height = size,
                    Fill = imgBrush,
                    Stroke = ArgoPalette.Brush(0x000000, 20),
                    StrokeThickness = 0.8
                });
            }
            else
            {
                grid.Children.Add(new Border
                {
                    Width = size,
                    Height = size,
                    CornerRadius = new CornerRadius(size / 2),
                    Background = ArgoPalette.AccentBg,
                    Child = new TextBlock
                    {
                        Text = name.Length > 0 ? name[..1] : "?",
                        FontSize = size * 0.4,
                        FontWeight = FontWeights.SemiBold,
                        Foreground = ArgoPalette.Accent,
                        HorizontalAlignment = HorizontalAlignment.Center,
                        VerticalAlignment = VerticalAlignment.Center
                    }
                });
            }
        }

        if (online)
        {
            var dotSize = Math.Max(8, size * 0.26);
            grid.Children.Add(new Border
            {
                Width = dotSize,
                Height = dotSize,
                CornerRadius = new CornerRadius(dotSize / 2),
                Background = ArgoPalette.OnlineDot,
                BorderBrush = ArgoPalette.Paper,
                BorderThickness = new Thickness(1.6),
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Bottom
            });
        }

        return grid;
    }

    public static Border CreateStatusBadge(string text, Color color, string glyph)
    {
        var row = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 5 };
        row.Children.Add(Icon(glyph, 11, new SolidColorBrush(color)));
        row.Children.Add(new TextBlock
        {
            Text = text,
            FontSize = 12,
            FontWeight = FontWeights.Medium,
            Foreground = new SolidColorBrush(color),
            VerticalAlignment = VerticalAlignment.Center
        });
        return new Border
        {
            Background = new SolidColorBrush(Color.FromArgb(28, color.R, color.G, color.B)),
            CornerRadius = new CornerRadius(12),
            Padding = new Thickness(9, 4, 9, 4),
            VerticalAlignment = VerticalAlignment.Center,
            Child = row
        };
    }

    public static Border CreateTagPill(string text) => new()
    {
        Background = ArgoPalette.Soft,
        BorderBrush = ArgoPalette.Line,
        BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(6),
        Padding = new Thickness(7, 3, 7, 3),
        VerticalAlignment = VerticalAlignment.Center,
        Child = new TextBlock
        {
            Text = text,
            FontSize = 11,
            FontFamily = ArgoTypography.MonoFont,
            Foreground = ArgoPalette.Secondary
        }
    };

    public static Border CreatePlatformBadge(string platformId, double size = 24)
    {
        var iconSize = Math.Round(size * 0.72);
        return new Border
        {
            Width = size,
            Height = size,
            CornerRadius = new CornerRadius(size * 0.28),
            Background = ArgoPalette.Paper,
            BorderBrush = ArgoPalette.Line,
            BorderThickness = new Thickness(0.8),
            Child = Svg(System.IO.Path.Combine("Platforms", $"{platformId}.svg"), iconSize)
        };
    }

    public static Button CreatePrimaryButton(string text, string? glyph = null)
    {
        var sp = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        if (!string.IsNullOrEmpty(glyph))
            sp.Children.Add(Icon(glyph, 12.5, new SolidColorBrush(Colors.White)));
        sp.Children.Add(new TextBlock
        {
            Text = text,
            FontSize = 13,
            FontWeight = FontWeights.Medium,
            Foreground = new SolidColorBrush(Colors.White),
            VerticalAlignment = VerticalAlignment.Center
        });
        return new Button
        {
            Content = sp,
            Background = ArgoPalette.PrimaryGradient(),
            BorderThickness = new Thickness(0),
            CornerRadius = new CornerRadius(10),
            Padding = new Thickness(14, 8, 14, 8)
        };
    }

    public static Button CreateSecondaryButton(string text, string? glyph = null)
    {
        var sp = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        if (!string.IsNullOrEmpty(glyph))
            sp.Children.Add(Icon(glyph, 12.5, ArgoPalette.Secondary));
        sp.Children.Add(new TextBlock
        {
            Text = text,
            FontSize = 13,
            FontWeight = FontWeights.Medium,
            Foreground = ArgoPalette.Ink,
            VerticalAlignment = VerticalAlignment.Center
        });
        return new Button
        {
            Content = sp,
            Background = ArgoPalette.Paper,
            BorderBrush = ArgoPalette.Border,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(9),
            Padding = new Thickness(12, 7, 12, 7)
        };
    }

    public static Border CreateCard(UIElement child, Thickness? padding = null, double radius = 14, Brush? background = null) => new()
    {
        Background = background ?? ArgoPalette.Paper,
        BorderBrush = ArgoPalette.Line,
        BorderThickness = new Thickness(1),
        CornerRadius = new CornerRadius(radius),
        Padding = padding ?? new Thickness(16),
        Child = child
    };

    /// <summary>Clean, centered empty-state placeholder shared across Windows subpages (no fabricated demo data).</summary>
    public static Border CreateEmptyState(string glyph, string title, string subtitle, Button? primaryAction = null)
    {
        var stack = new StackPanel
        {
            Spacing = 10,
            MaxWidth = 380,
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center
        };
        stack.Children.Add(new Border
        {
            Width = 44,
            Height = 44,
            CornerRadius = new CornerRadius(12),
            Background = ArgoPalette.Soft,
            HorizontalAlignment = HorizontalAlignment.Center,
            Child = Icon(glyph, 20, ArgoPalette.Muted)
        });
        stack.Children.Add(new TextBlock
        {
            Text = title,
            FontSize = 16,
            FontWeight = FontWeights.SemiBold,
            Foreground = ArgoPalette.Ink,
            HorizontalAlignment = HorizontalAlignment.Center,
            TextAlignment = TextAlignment.Center
        });
        stack.Children.Add(new TextBlock
        {
            Text = subtitle,
            FontSize = 13,
            LineHeight = 20,
            Foreground = ArgoPalette.Muted,
            TextWrapping = TextWrapping.Wrap,
            HorizontalAlignment = HorizontalAlignment.Center,
            TextAlignment = TextAlignment.Center
        });
        if (primaryAction is not null)
        {
            primaryAction.HorizontalAlignment = HorizontalAlignment.Center;
            primaryAction.Margin = new Thickness(0, 6, 0, 0);
            stack.Children.Add(primaryAction);
        }
        return new Border
        {
            Padding = new Thickness(28, 48, 28, 48),
            HorizontalAlignment = HorizontalAlignment.Stretch,
            VerticalAlignment = VerticalAlignment.Center,
            Child = stack
        };
    }

    public static Border HDivider(Thickness? margin = null) => new()
    {
        Height = 1,
        Background = ArgoPalette.Line,
        HorizontalAlignment = HorizontalAlignment.Stretch,
        Margin = margin ?? new Thickness(0)
    };

    public static Border VDivider() => new()
    {
        Width = 1,
        Background = ArgoPalette.Line,
        VerticalAlignment = VerticalAlignment.Stretch
    };
}

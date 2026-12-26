using Microsoft.UI;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Animation;
using Microsoft.UI.Xaml.Shapes;
using Windows.Foundation;
using Windows.UI;
using Windows.UI.ViewManagement;

namespace Argo.Windows.Views;

public enum ArgoStarboatState
{
    Idle,
    Working,
    Completed,
    NeedsAttention
}

/// <summary>
/// Scalable, accessible WinUI 3 vector mark for Argo "星舟" (transparent background, no black circle).
/// Palette: Deep Sea Blue #10263D, Sail White #F8FAFC, Cyan Blue #7CD9ED, Warm Gold #F8CF80, Amber Dock #F59E0B.
/// Honors Windows system UISettings.AnimationsEnabled (Reduce Motion -> static silhouette + text status).
/// </summary>
public sealed class ArgoStarboatMark : UserControl
{
    public static readonly Color DeepSeaColor = Color.FromArgb(255, 0x10, 0x26, 0x3D);
    public static readonly Color SailWhiteColor = Color.FromArgb(255, 0xF8, 0xFA, 0xFC);
    public static readonly Color CyanColor = Color.FromArgb(255, 0x7C, 0xD9, 0xED);
    public static readonly Color WarmGoldColor = Color.FromArgb(255, 0xF8, 0xCF, 0x80);
    public static readonly Color AmberDockColor = Color.FromArgb(255, 0xF5, 0x9E, 0x0B);

    private readonly UISettings _uiSettings = new();

    public ArgoStarboatMark(ArgoStarboatState state, double size = 34)
    {
        Width = size;
        Height = size;
        AutomationProperties.SetName(this, "Argo 星舟");

        var canvas = new Canvas { Width = 120, Height = 120, Background = new SolidColorBrush(Colors.Transparent) };
        var showFace = size >= 38;

        // 1. Light Wake Line (#7CD9ED)
        var wakeFig = new PathFigure { StartPoint = new Point(14, 96), IsClosed = false };
        wakeFig.Segments.Add(new BezierSegment { Point1 = new Point(30, 99), Point2 = new Point(52, 99), Point3 = new Point(76, 96) });
        wakeFig.Segments.Add(new BezierSegment { Point1 = new Point(88, 94.6), Point2 = new Point(98, 95.5), Point3 = new Point(106, 97) });
        var wakeGeo = new PathGeometry();
        wakeGeo.Figures.Add(wakeFig);
        canvas.Children.Add(new Microsoft.UI.Xaml.Shapes.Path
        {
            Data = wakeGeo,
            Stroke = new SolidColorBrush(CyanColor),
            StrokeThickness = 2.6,
            StrokeStartLineCap = PenLineCap.Round,
            StrokeEndLineCap = PenLineCap.Round,
            Opacity = state == ArgoStarboatState.Working ? 0.95 : 0.72
        });

        // 2. Wake dot(s)
        var wakeDot1 = new Ellipse { Width = 4.6, Height = 4.6, Fill = new SolidColorBrush(CyanColor), Opacity = state == ArgoStarboatState.Working ? 0.95 : 0.55 };
        Canvas.SetLeft(wakeDot1, 22);
        Canvas.SetTop(wakeDot1, 99);
        canvas.Children.Add(wakeDot1);

        if (state == ArgoStarboatState.Working)
        {
            var wakeDot2 = new Ellipse { Width = 4.0, Height = 4.0, Fill = new SolidColorBrush(WarmGoldColor) };
            Canvas.SetLeft(wakeDot2, 42);
            Canvas.SetTop(wakeDot2, 100.5);
            canvas.Children.Add(wakeDot2);
        }

        // 3. Mast (#10263D)
        canvas.Children.Add(new Line
        {
            X1 = 56, Y1 = 27, X2 = 56, Y2 = 76,
            Stroke = new SolidColorBrush(DeepSeaColor),
            StrokeThickness = 3.2,
            StrokeStartLineCap = PenLineCap.Round,
            StrokeEndLineCap = PenLineCap.Round
        });

        // 4. Larger Main Sail (Sail White #F8FAFC)
        var mainFig = new PathFigure { StartPoint = new Point(54, 31), IsClosed = true };
        mainFig.Segments.Add(new BezierSegment { Point1 = new Point(36, 39), Point2 = new Point(25, 56), Point3 = new Point(24, 72) });
        mainFig.Segments.Add(new BezierSegment { Point1 = new Point(35, 70), Point2 = new Point(46, 70), Point3 = new Point(54, 72) });
        var mainGeo = new PathGeometry();
        mainGeo.Figures.Add(mainFig);
        canvas.Children.Add(new Microsoft.UI.Xaml.Shapes.Path
        {
            Data = mainGeo,
            Fill = new SolidColorBrush(SailWhiteColor),
            Stroke = new SolidColorBrush(DeepSeaColor),
            StrokeThickness = 2.1,
            StrokeLineJoin = PenLineJoin.Round
        });

        // 5. Smaller Forward Jib Sail (Cyan Blue #7CD9ED)
        var jibFig = new PathFigure { StartPoint = new Point(59, 38), IsClosed = true };
        jibFig.Segments.Add(new BezierSegment { Point1 = new Point(72, 46), Point2 = new Point(82, 58), Point3 = new Point(86, 71) });
        jibFig.Segments.Add(new BezierSegment { Point1 = new Point(77, 70), Point2 = new Point(67, 70), Point3 = new Point(59, 71) });
        var jibGeo = new PathGeometry();
        jibGeo.Figures.Add(jibFig);
        canvas.Children.Add(new Microsoft.UI.Xaml.Shapes.Path
        {
            Data = jibGeo,
            Fill = new SolidColorBrush(CyanColor),
            Stroke = new SolidColorBrush(DeepSeaColor),
            StrokeThickness = 2.1,
            StrokeLineJoin = PenLineJoin.Round
        });

        // 6. Shallow Curved Hull with Upturned Bow (#10263D)
        var hullFig = new PathFigure { StartPoint = new Point(18, 75), IsClosed = true };
        hullFig.Segments.Add(new BezierSegment { Point1 = new Point(32, 76), Point2 = new Point(70, 76), Point3 = new Point(98, 70) });
        hullFig.Segments.Add(new BezierSegment { Point1 = new Point(101, 69.2), Point2 = new Point(103, 71.5), Point3 = new Point(100.5, 74.5) });
        hullFig.Segments.Add(new BezierSegment { Point1 = new Point(92, 85), Point2 = new Point(78, 90), Point3 = new Point(56, 90) });
        hullFig.Segments.Add(new BezierSegment { Point1 = new Point(35, 90), Point2 = new Point(23, 85), Point3 = new Point(17, 77.8) });
        hullFig.Segments.Add(new BezierSegment { Point1 = new Point(15.8, 76.4), Point2 = new Point(16.5, 74.9), Point3 = new Point(18, 75) });
        var hullGeo = new PathGeometry();
        hullGeo.Figures.Add(hullFig);
        canvas.Children.Add(new Microsoft.UI.Xaml.Shapes.Path
        {
            Data = hullGeo,
            Fill = new SolidColorBrush(DeepSeaColor)
        });

        // 7. Minimal Friendly Eyes & Smile (only at medium/large sizes)
        if (showFace)
        {
            var eyeL = new Ellipse { Width = 3.4, Height = 3.4, Fill = new SolidColorBrush(SailWhiteColor) };
            Canvas.SetLeft(eyeL, 70.3);
            Canvas.SetTop(eyeL, 78.8);
            canvas.Children.Add(eyeL);

            var eyeR = new Ellipse { Width = 3.4, Height = 3.4, Fill = new SolidColorBrush(SailWhiteColor) };
            Canvas.SetLeft(eyeR, 79.8);
            Canvas.SetTop(eyeR, 77.8);
            canvas.Children.Add(eyeR);

            var smileFig = new PathFigure { StartPoint = new Point(74.5, 83.2), IsClosed = false };
            smileFig.Segments.Add(new QuadraticBezierSegment { Point1 = new Point(77.2, 85.4), Point2 = new Point(80.2, 82.6) });
            var smileGeo = new PathGeometry();
            smileGeo.Figures.Add(smileFig);
            canvas.Children.Add(new Microsoft.UI.Xaml.Shapes.Path
            {
                Data = smileGeo,
                Stroke = new SolidColorBrush(CyanColor),
                StrokeThickness = 1.5,
                StrokeStartLineCap = PenLineCap.Round,
                StrokeEndLineCap = PenLineCap.Round
            });
        }

        // 8. Warm Gold Masthead Star Beacon (#F8CF80)
        var star = new Polygon
        {
            Fill = new SolidColorBrush(WarmGoldColor),
            Points =
            {
                new Point(56, 12), new Point(58.4, 18.2), new Point(64.8, 20.5), new Point(58.4, 22.8),
                new Point(56, 29), new Point(53.6, 22.8), new Point(47.2, 20.5), new Point(53.6, 18.2)
            }
        };
        canvas.Children.Add(star);

        // 9. Docked Amber Lantern when NeedsAttention
        if (state == ArgoStarboatState.NeedsAttention)
        {
            var halo = new Ellipse { Width = 16, Height = 16, Fill = new SolidColorBrush(AmberDockColor), Opacity = 0.28 };
            Canvas.SetLeft(halo, 91);
            Canvas.SetTop(halo, 55);
            canvas.Children.Add(halo);

            var lamp = new Ellipse { Width = 8, Height = 8, Fill = new SolidColorBrush(AmberDockColor) };
            Canvas.SetLeft(lamp, 95);
            Canvas.SetTop(lamp, 59);
            canvas.Children.Add(lamp);
        }

        var viewbox = new Viewbox { Child = canvas, Stretch = Stretch.Uniform };
        var transform = new TranslateTransform();
        viewbox.RenderTransform = transform;
        Content = viewbox;

        // Subtle, low-disturbance animation honoring Windows AnimationsEnabled
        if (_uiSettings.AnimationsEnabled && state is ArgoStarboatState.Idle or ArgoStarboatState.Working)
        {
            Loaded += (_, _) =>
            {
                var sb = new Storyboard { RepeatBehavior = RepeatBehavior.Forever, AutoReverse = true };
                var anim = new DoubleAnimation
                {
                    From = 0,
                    To = state == ArgoStarboatState.Working ? -1.4 : -1.8,
                    Duration = new Duration(TimeSpan.FromMilliseconds(state == ArgoStarboatState.Working ? 1100 : 1400)),
                    EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut }
                };
                Storyboard.SetTarget(anim, transform);
                Storyboard.SetTargetProperty(anim, "Y");
                sb.Children.Add(anim);
                sb.Begin();
            };
        }
    }
}

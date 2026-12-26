import SwiftUI
import ArgoIOSCore

/// Argo "星舟" brand palette (1:1 parity with macOS & Web).
enum ArgoStarboatPalette {
    static let deepSea = Color(red: 16.0 / 255.0, green: 38.0 / 255.0, blue: 61.0 / 255.0)     // #10263D
    static let sailWhite = Color(red: 248.0 / 255.0, green: 250.0 / 255.0, blue: 252.0 / 255.0) // #F8FAFC
    static let cyan = Color(red: 124.0 / 255.0, green: 217.0 / 255.0, blue: 237.0 / 255.0)      // #7CD9ED
    static let warmGold = Color(red: 248.0 / 255.0, green: 207.0 / 255.0, blue: 128.0 / 255.0)  // #F8CF80
    static let amberDock = Color(red: 245.0 / 255.0, green: 158.0 / 255.0, blue: 11.0 / 255.0)  // #F59E0B
}

enum ArgoStarboatState: Equatable {
    case idle
    case working
    case completed
    case needsAttention

    func statusText(_ lang: AppLanguage) -> String {
        switch self {
        case .idle: return lang.t("待机", "Ready")
        case .working: return lang.t("航行处理中", "Sailing")
        case .completed: return lang.t("已靠岸完成", "Completed")
        case .needsAttention: return lang.t("停泊 · 需确认", "Docked · Attention")
        }
    }
}

/// Scalable vector Argo "星舟" mini sailboat (transparent background, identical to macOS/Web).
struct ArgoStarboatMark: View {
    let state: ArgoStarboatState
    var size: CGFloat = 46

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var floatPhase: Bool = false

    private var showFace: Bool { size >= 38 }

    var body: some View {
        Canvas { context, canvasSize in
            let w = canvasSize.width
            let h = canvasSize.height
            let sx = w / 120.0
            let sy = h / 120.0
            func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x * sx, y: y * sy) }

            // 1. Light Wake Line beneath Hull (#7CD9ED)
            var wake = Path()
            wake.move(to: pt(14, 96))
            wake.addCurve(to: pt(76, 96), control1: pt(30, 99), control2: pt(52, 99))
            wake.addCurve(to: pt(106, 97), control1: pt(88, 94.6), control2: pt(98, 95.5))
            context.stroke(
                wake,
                with: .color(ArgoStarboatPalette.cyan.opacity(state == .working ? 0.95 : 0.72)),
                style: StrokeStyle(lineWidth: max(1.6, 2.6 * sx), lineCap: .round)
            )

            // 2. Wake Sparkle
            let d1 = CGRect(x: 24 * sx, y: 100.5 * sy, width: 3.4 * sx, height: 3.4 * sy)
            context.fill(Path(ellipseIn: d1), with: .color(ArgoStarboatPalette.cyan.opacity(0.55)))

            // 3. Mast (#10263D)
            var mast = Path()
            mast.move(to: pt(56, 27))
            mast.addLine(to: pt(56, 76))
            context.stroke(
                mast,
                with: .color(ArgoStarboatPalette.deepSea),
                style: StrokeStyle(lineWidth: max(1.8, 3.2 * sx), lineCap: .round)
            )

            // 4. Main Sail (white sail)
            var mainSail = Path()
            mainSail.move(to: pt(54, 31))
            mainSail.addCurve(to: pt(24, 72), control1: pt(36, 39), control2: pt(25, 56))
            mainSail.addCurve(to: pt(54, 72), control1: pt(35, 70), control2: pt(46, 70))
            mainSail.closeSubpath()
            context.fill(mainSail, with: .color(ArgoStarboatPalette.sailWhite))
            context.stroke(
                mainSail,
                with: .color(ArgoStarboatPalette.deepSea.opacity(0.88)),
                style: StrokeStyle(lineWidth: max(1.1, 2.0 * sx), lineJoin: .round)
            )

            // 5. Forward Jib Sail (cyan sail #7CD9ED)
            var jibSail = Path()
            jibSail.move(to: pt(59, 38))
            jibSail.addCurve(to: pt(86, 71), control1: pt(72, 46), control2: pt(82, 58))
            jibSail.addCurve(to: pt(59, 71), control1: pt(77, 70), control2: pt(67, 70))
            jibSail.closeSubpath()
            context.fill(jibSail, with: .color(ArgoStarboatPalette.cyan))
            context.stroke(
                jibSail,
                with: .color(ArgoStarboatPalette.deepSea.opacity(0.88)),
                style: StrokeStyle(lineWidth: max(1.1, 2.0 * sx), lineJoin: .round)
            )

            // 6. Shallow Curved Hull (#10263D)
            var hull = Path()
            hull.move(to: pt(18, 75))
            hull.addCurve(to: pt(98, 70), control1: pt(32, 76), control2: pt(70, 76))
            hull.addCurve(to: pt(100.5, 74.5), control1: pt(101, 69.2), control2: pt(103, 71.5))
            hull.addCurve(to: pt(56, 90), control1: pt(92, 85), control2: pt(78, 90))
            hull.addCurve(to: pt(17, 77.8), control1: pt(35, 90), control2: pt(23, 85))
            hull.addCurve(to: pt(18, 75), control1: pt(15.8, 76.4), control2: pt(16.5, 74.9))
            hull.closeSubpath()
            context.fill(hull, with: .color(ArgoStarboatPalette.deepSea))

            // 7. Minimal Friendly Eyes & Smile
            if showFace {
                let eyeL = CGRect(x: 70.3 * sx, y: 78.8 * sy, width: 3.4 * sx, height: 3.4 * sy)
                let eyeR = CGRect(x: 79.8 * sx, y: 77.8 * sy, width: 3.4 * sx, height: 3.4 * sy)
                context.fill(Path(ellipseIn: eyeL), with: .color(ArgoStarboatPalette.sailWhite))
                context.fill(Path(ellipseIn: eyeR), with: .color(ArgoStarboatPalette.sailWhite))
                var smile = Path()
                smile.move(to: pt(74.5, 83.2))
                smile.addQuadCurve(to: pt(80.2, 82.6), control: pt(77.2, 85.4))
                context.stroke(
                    smile,
                    with: .color(ArgoStarboatPalette.cyan),
                    style: StrokeStyle(lineWidth: max(1.0, 1.5 * sx), lineCap: .round)
                )
            }

            // 8. Masthead Warm Gold Star Beacon (#F8CF80)
            var star = Path()
            let cx: CGFloat = 56
            let cy: CGFloat = 20.5
            let outerR: CGFloat = 8.8
            let innerR: CGFloat = 2.6
            star.move(to: pt(cx, cy - outerR))
            star.addLine(to: pt(cx + innerR, cy - innerR))
            star.addLine(to: pt(cx + outerR, cy))
            star.addLine(to: pt(cx + innerR, cy + innerR))
            star.addLine(to: pt(cx, cy + outerR))
            star.addLine(to: pt(cx - innerR, cy + innerR))
            star.addLine(to: pt(cx - outerR, cy))
            star.addLine(to: pt(cx - innerR, cy - innerR))
            star.closeSubpath()
            context.fill(star, with: .color(ArgoStarboatPalette.warmGold))

            // 9. Docked Amber Lantern (when needsAttention)
            if state == .needsAttention {
                let halo = CGRect(x: 91 * sx, y: 55 * sy, width: 16 * sx, height: 16 * sy)
                let lamp = CGRect(x: 95 * sx, y: 59 * sy, width: 8 * sx, height: 8 * sy)
                context.fill(Path(ellipseIn: halo), with: .color(ArgoStarboatPalette.amberDock.opacity(0.28)))
                context.fill(Path(ellipseIn: lamp), with: .color(ArgoStarboatPalette.amberDock))
            }
        }
        .frame(width: size, height: size)
        .offset(y: reduceMotion ? 0 : (floatPhase ? -1.6 : 1.2))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Argo 星舟"))
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.easeInOut(duration: 2.6).repeatForever(autoreverses: true)) {
                floatPhase = true
            }
        }
    }
}

import SwiftUI
import ArgoCore

/// Argo "星舟" brand palette (Deep Sea Blue, Sail White, Cyan Blue, Warm Gold, Amber Dock Light).
enum ArgoStarboatPalette {
    static let deepSea = Color(hex: 0x10263D)
    static let sailWhite = Color(hex: 0xF8FAFC)
    static let cyan = Color(hex: 0x7CD9ED)
    static let warmGold = Color(hex: 0xF8CF80)
    static let amberDock = Color(hex: 0xF59E0B)
}

/// Real event-driven visual states for Argo "星舟" (never fabricated).
enum ArgoStarboatState: Equatable {
    case idle
    case working
    case completed
    case needsAttention

    func statusText(_ lang: AppLanguage, detail: String? = nil) -> String {
        switch self {
        case .idle:
            return lang.t("待机", "Ready")
        case .working:
            if let d = detail, !d.isEmpty { return d }
            return lang.t("航行处理中", "Sailing")
        case .completed:
            return lang.t("已靠岸完成", "Completed")
        case .needsAttention:
            return detail ?? lang.t("停泊 · 需确认", "Docked · Attention")
        }
    }
}

/// Scalable, accessible vector Argo "星舟" mini sailboat (transparent background, zero black circle).
/// Recognizable at small icon sizes (24pt+) with optional minimal eyes & smile at larger sizes (40pt+).
struct ArgoStarboatMark: View {
    let state: ArgoStarboatState
    var size: CGFloat = 46

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var floatPhase: Bool = false
    @State private var wakeOffset: CGFloat = 0
    @State private var completedBurst: Bool = false

    private var showFace: Bool { size >= 38 }

    var body: some View {
        ZStack {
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

                // 2. Working Wake Light Dots (gliding gently when working & motion allowed)
                if state == .working {
                    let shift = reduceMotion ? 0.0 : wakeOffset
                    let dot1X = 18 + (shift * 76).truncatingRemainder(dividingBy: 82)
                    let dot2X = 18 + ((shift + 0.45) * 76).truncatingRemainder(dividingBy: 82)
                    let d1 = CGRect(x: (dot1X - 2.4) * sx, y: 98.5 * sy, width: 4.8 * sx, height: 4.8 * sy)
                    let d2 = CGRect(x: (dot2X - 2.0) * sx, y: 100.5 * sy, width: 4.0 * sx, height: 4.0 * sy)
                    context.fill(Path(ellipseIn: d1), with: .color(ArgoStarboatPalette.cyan))
                    context.fill(Path(ellipseIn: d2), with: .color(ArgoStarboatPalette.warmGold))
                } else {
                    // Calm subtle wake sparkle
                    let d1 = CGRect(x: 24 * sx, y: 100.5 * sy, width: 3.4 * sx, height: 3.4 * sy)
                    context.fill(Path(ellipseIn: d1), with: .color(ArgoStarboatPalette.cyan.opacity(0.5)))
                }

                // 3. Mast (#10263D)
                var mast = Path()
                mast.move(to: pt(56, 27))
                mast.addLine(to: pt(56, 76))
                context.stroke(
                    mast,
                    with: .color(ArgoStarboatPalette.deepSea),
                    style: StrokeStyle(lineWidth: max(1.8, 3.2 * sx), lineCap: .round)
                )

                // 4. Main Sail (larger asymmetrical white sail, slight billow on completion)
                let billow: CGFloat = (state == .completed && completedBurst && !reduceMotion) ? 3.5 : 0.0
                var mainSail = Path()
                mainSail.move(to: pt(54, 31))
                mainSail.addCurve(
                    to: pt(24 - billow * 0.6, 72),
                    control1: pt(36 - billow, 39),
                    control2: pt(25 - billow, 56)
                )
                mainSail.addCurve(to: pt(54, 72), control1: pt(35, 70), control2: pt(46, 70))
                mainSail.closeSubpath()
                context.fill(mainSail, with: .color(ArgoStarboatPalette.sailWhite))
                context.stroke(
                    mainSail,
                    with: .color(ArgoStarboatPalette.deepSea.opacity(0.88)),
                    style: StrokeStyle(lineWidth: max(1.1, 2.0 * sx), lineJoin: .round)
                )

                // 5. Forward Jib Sail (smaller cyan sail #7CD9ED)
                var jibSail = Path()
                jibSail.move(to: pt(59, 38))
                jibSail.addCurve(
                    to: pt(86 + billow * 0.5, 71),
                    control1: pt(72 + billow, 46),
                    control2: pt(82 + billow, 58)
                )
                jibSail.addCurve(to: pt(59, 71), control1: pt(77, 70), control2: pt(67, 70))
                jibSail.closeSubpath()
                context.fill(jibSail, with: .color(ArgoStarboatPalette.cyan))
                context.stroke(
                    jibSail,
                    with: .color(ArgoStarboatPalette.deepSea.opacity(0.88)),
                    style: StrokeStyle(lineWidth: max(1.1, 2.0 * sx), lineJoin: .round)
                )

                // 6. Shallow Curved Hull with Slightly Upturned Bow (#10263D)
                var hull = Path()
                hull.move(to: pt(18, 75))
                hull.addCurve(to: pt(98, 70), control1: pt(32, 76), control2: pt(70, 76))
                hull.addCurve(to: pt(100.5, 74.5), control1: pt(101, 69.2), control2: pt(103, 71.5))
                hull.addCurve(to: pt(56, 90), control1: pt(92, 85), control2: pt(78, 90))
                hull.addCurve(to: pt(17, 77.8), control1: pt(35, 90), control2: pt(23, 85))
                hull.addCurve(to: pt(18, 75), control1: pt(15.8, 76.4), control2: pt(16.5, 74.9))
                hull.closeSubpath()
                context.fill(hull, with: .color(ArgoStarboatPalette.deepSea))

                // 7. Minimal Friendly Eyes & Smile (only at medium/large sizes so small icons stay crisp)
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
                let starScale: CGFloat = (state == .completed && completedBurst && !reduceMotion) ? 1.28 : 1.0
                if state == .completed && completedBurst && !reduceMotion {
                    let halo = CGRect(x: (56 - 13) * sx, y: (20.5 - 13) * sy, width: 26 * sx, height: 26 * sy)
                    context.fill(Path(ellipseIn: halo), with: .color(ArgoStarboatPalette.warmGold.opacity(0.32)))
                }
                var star = Path()
                let cx: CGFloat = 56
                let cy: CGFloat = 20.5
                let outerR: CGFloat = 8.8 * starScale
                let innerR: CGFloat = 2.6 * starScale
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

                // 9. Docked Amber Lantern (only when needsAttention)
                if state == .needsAttention {
                    let halo = CGRect(x: 91 * sx, y: 55 * sy, width: 16 * sx, height: 16 * sy)
                    let lamp = CGRect(x: 95 * sx, y: 59 * sy, width: 8 * sx, height: 8 * sy)
                    context.fill(Path(ellipseIn: halo), with: .color(ArgoStarboatPalette.amberDock.opacity(0.28)))
                    context.fill(Path(ellipseIn: lamp), with: .color(ArgoStarboatPalette.amberDock))
                }
            }
            .frame(width: size, height: size)
            .offset(y: bobOffset)
            .rotationEffect(.degrees(sailTilt))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Argo 星舟"))
        .onAppear { startAnimations() }
        .onChange(of: state) { _, newState in
            handleStateTransition(newState)
        }
    }

    private var bobOffset: CGFloat {
        guard !reduceMotion else { return 0 }
        switch state {
        case .idle:
            return floatPhase ? -1.8 : 1.2
        case .working:
            return floatPhase ? -1.2 : 0.8
        case .completed, .needsAttention:
            return 0
        }
    }

    private var sailTilt: Double {
        guard !reduceMotion else { return 0 }
        switch state {
        case .working:
            return floatPhase ? 1.8 : -1.2
        default:
            return 0
        }
    }

    private func startAnimations() {
        guard !reduceMotion else { return }
        withAnimation(.easeInOut(duration: 2.6).repeatForever(autoreverses: true)) {
            floatPhase = true
        }
        if state == .working {
            startWakeLoop()
        }
        if state == .completed {
            triggerCompletionBurst()
        }
    }

    private func handleStateTransition(_ newState: ArgoStarboatState) {
        guard !reduceMotion else { return }
        if newState == .working {
            startWakeLoop()
        } else {
            wakeOffset = 0
        }
        if newState == .completed {
            triggerCompletionBurst()
        } else {
            completedBurst = false
        }
    }

    private func startWakeLoop() {
        wakeOffset = 0
        withAnimation(.linear(duration: 2.2).repeatForever(autoreverses: false)) {
            wakeOffset = 1.0
        }
    }

    private func triggerCompletionBurst() {
        withAnimation(.easeOut(duration: 0.35)) {
            completedBurst = true
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.1) {
            withAnimation(.easeInOut(duration: 0.55)) {
                completedBurst = false
            }
        }
    }
}

/// Top-center floating Argo "星舟" companion trigger (transparent sailboat mark + crisp nautical status pill).
struct FloatingArgoMascotPill: View {
    let name: String
    let state: ArgoStarboatState
    let statusDetail: String?
    let lang: AppLanguage
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            HStack(spacing: 10) {
                ArgoStarboatMark(state: state, size: 40)

                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(name)
                            .font(.system(size: 13.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.ink)
                        if state == .needsAttention {
                            Circle()
                                .fill(ArgoStarboatPalette.amberDock)
                                .frame(width: 7, height: 7)
                        } else if state == .working {
                            Circle()
                                .fill(ArgoStarboatPalette.cyan)
                                .frame(width: 6, height: 6)
                        } else if state == .completed {
                            Circle()
                                .fill(ArgoStarboatPalette.warmGold)
                                .frame(width: 6, height: 6)
                        }
                    }
                    Text(state.statusText(lang, detail: statusDetail))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(state == .needsAttention ? ArgoStarboatPalette.amberDock : ArgoPalette.secondary)
                        .lineLimit(1)
                }

                Image(systemName: "map")
                    .font(.system(size: 11.5, weight: .medium))
                    .foregroundStyle(ArgoPalette.muted)
                    .padding(.leading, 2)
            }
            .padding(.leading, 10)
            .padding(.trailing, 14)
            .padding(.vertical, 6)
            .background(.ultraThinMaterial)
            .background(ArgoPalette.surface.opacity(0.86))
            .overlay(
                Capsule()
                    .stroke(
                        state == .needsAttention
                            ? ArgoStarboatPalette.amberDock.opacity(0.55)
                            : ArgoPalette.border.opacity(0.75),
                        lineWidth: 1
                    )
            )
            .clipShape(Capsule())
            .shadow(color: ArgoStarboatPalette.deepSea.opacity(0.12), radius: 12, y: 4)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("\(name) · \(state.statusText(lang, detail: statusDetail))"))
        .accessibilityHint(Text(lang.t("点击展开 Argo 航海图面板", "Click to open Argo Nautical Chart")))
    }
}

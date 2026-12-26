import SwiftUI
import AppKit

enum ArgoPalette {
    static let ink = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0xECEFF5) : NSColor(hex: 0x1C2436)
    })
    static let secondary = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0xA6B0C3) : NSColor(hex: 0x535F73)
    })
    static let muted = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0x7E889B) : NSColor(hex: 0x8A94A6)
    })
    static let sub = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0x909AB0) : NSColor(hex: 0x727E92)
    })
    static let line = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0x262D3D) : NSColor(hex: 0xE8EBF1)
    })
    static let border = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0x30384B) : NSColor(hex: 0xD9DFE9)
    })
    static let soft = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0x151923) : NSColor(hex: 0xF5F7FA)
    })
    static let hover = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0x232938) : NSColor(hex: 0xEEF1F6)
    })
    static let surface = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0x1B202C) : NSColor(hex: 0xFAFBFD)
    })
    static let paper = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0x1F2533) : NSColor(hex: 0xFFFFFF)
    })
    static let bubbleOther = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0x252C3D) : NSColor(hex: 0xF3F5F8)
    })
    static let bubbleMine = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0x243466) : NSColor(hex: 0xE8EFFF)
    })
    static let accent = Color(hex: 0x4168F6)
    static let accentDark = Color(hex: 0x3157DF)
    static let accentFocus = Color(hex: 0x96ADFF)
    static let accentBg = Color(nsColor: NSColor(name: nil) { a in
        a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(hex: 0x223059) : NSColor(hex: 0xEBF0FF)
    })
    static let good = Color(hex: 0x16A47C)
    static let goodBg = Color(hex: 0x16A47C).opacity(0.12)
    static let warn = Color(hex: 0xE38827)
    static let warnBg = Color(hex: 0xE38827).opacity(0.13)
    static let bad = Color(hex: 0xDE5359)
    static let badBg = Color(hex: 0xDE5359).opacity(0.12)
    static let purple = Color(hex: 0x7C5CFF)
    static let cardShadow = Color(hex: 0x213563).opacity(0.08)
}

extension Color {
    init(hex: UInt32, opacity: Double = 1.0) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255.0,
            green: Double((hex >> 8) & 0xFF) / 255.0,
            blue: Double(hex & 0xFF) / 255.0,
            opacity: opacity
        )
    }
}

extension NSColor {
    convenience init(hex: UInt32, alpha: CGFloat = 1.0) {
        self.init(
            srgbRed: CGFloat((hex >> 16) & 0xFF) / 255.0,
            green: CGFloat((hex >> 8) & 0xFF) / 255.0,
            blue: CGFloat(hex & 0xFF) / 255.0,
            alpha: alpha
        )
    }
}

// MARK: - Real Portrait Sprite Loader (crops 3x3 team.webp just like Web)

@MainActor
enum ArgoPortraitCache {
    private static let order = ["lin", "zhou", "chen", "su", "xu", "li", "wu", "song", "yang"]
    private static var cache: [String: NSImage] = [:]
    private static var loadedSheet: CGImage?
    private static var attemptedLoad = false

    static func image(for id: String, size: CGFloat) -> NSImage? {
        let key = "\(id)-\(Int(size.rounded()))"
        if let hit = cache[key] { return hit }
        guard let index = order.firstIndex(of: id) else { return nil }
        guard let sheet = loadSheet() else { return nil }

        let col = index % 3
        let row = index / 3
        let tileW = CGFloat(sheet.width) / 3.0
        let tileH = CGFloat(sheet.height) / 3.0
        // Slight 2% inset matching Web's 303% sprite zoom so tile seams never show
        let inset = tileW * 0.015
        let rect = CGRect(
            x: CGFloat(col) * tileW + inset,
            y: CGFloat(row) * tileH + inset,
            width: tileW - inset * 2,
            height: tileH - inset * 2
        )
        guard let cropped = sheet.cropping(to: rect) else { return nil }

        // Render at exact 2x Retina pixel dimensions so AppKit controls never blow up intrinsic size
        let targetPx = Int(max(32, (size * 2).rounded()))
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: nil,
            width: targetPx,
            height: targetPx,
            bitsPerComponent: 8,
            bytesPerRow: 0,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }

        ctx.interpolationQuality = .high
        let bounds = CGRect(x: 0, y: 0, width: targetPx, height: targetPx)
        ctx.addEllipse(in: bounds)
        ctx.clip()
        ctx.draw(cropped, in: bounds)

        guard let rendered = ctx.makeImage() else { return nil }
        let nsImg = NSImage(cgImage: rendered, size: NSSize(width: size, height: size))
        cache[key] = nsImg
        return nsImg
    }

    private static func loadSheet() -> CGImage? {
        if let loadedSheet { return loadedSheet }
        if attemptedLoad { return nil }
        attemptedLoad = true

        let candidates: [URL?] = [
            Bundle.main.url(forResource: "team", withExtension: "webp"),
            Bundle.module.url(forResource: "team", withExtension: "webp"),
            Bundle.main.resourceURL?.appendingPathComponent("team.webp"),
            URL(fileURLWithPath: FileManager.default.currentDirectoryPath).appendingPathComponent("Sources/ArgoMac/Resources/team.webp")
        ]
        for url in candidates.compactMap({ $0 }) {
            if let nsImg = NSImage(contentsOf: url),
               let cg = nsImg.cgImage(forProposedRect: nil, context: nil, hints: nil) {
                loadedSheet = cg
                return cg
            }
        }
        return nil
    }
}

/// Sleek Argo dual-sail + flowing wave brand mark matching argo.svg.
struct ArgoLogoMark: View {
    var size: CGFloat = 24

    var body: some View {
        Canvas { context, sz in
            let s = min(sz.width, sz.height) / 48.0
            let ox = (sz.width - 48 * s) / 2
            let oy = (sz.height - 48 * s) / 2
            func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: ox + x * s, y: oy + y * s) }

            // Left main sail (#6d93ff -> #304dea)
            var leftSail = Path()
            leftSail.move(to: pt(23.5, 3.2))
            leftSail.addQuadCurve(to: pt(25.2, 4.6), control: pt(24.9, 2.8))
            leftSail.addLine(to: pt(24.5, 29.6))
            leftSail.addQuadCurve(to: pt(23.2, 31.1), control: pt(24.4, 30.8))
            leftSail.addLine(to: pt(4.7, 35.8))
            leftSail.addQuadCurve(to: pt(3.5, 34.1), control: pt(3.4, 35.9))
            leftSail.closeSubpath()
            context.fill(leftSail, with: .linearGradient(
                Gradient(colors: [Color(hex: 0x6D93FF), Color(hex: 0x304DEA)]),
                startPoint: pt(23, 2),
                endPoint: pt(12, 38)
            ))

            // Right jib sail (#39ceff -> #4265ff)
            var rightSail = Path()
            rightSail.move(to: pt(28.8, 9.2))
            rightSail.addQuadCurve(to: pt(30.4, 8.8), control: pt(29.3, 8.1))
            rightSail.addLine(to: pt(43.7, 32.6))
            rightSail.addQuadCurve(to: pt(42.6, 34.0), control: pt(44.0, 33.7))
            rightSail.addLine(to: pt(29.0, 30.1))
            rightSail.addQuadCurve(to: pt(27.9, 28.5), control: pt(27.9, 29.6))
            rightSail.closeSubpath()
            context.fill(rightSail, with: .linearGradient(
                Gradient(colors: [Color(hex: 0x39CEFF), Color(hex: 0x4265FF)]),
                startPoint: pt(30, 10),
                endPoint: pt(35, 40)
            ))

            // Flowing ocean wave ribbon
            var wave = Path()
            wave.move(to: pt(5.1, 39.2))
            wave.addCurve(to: pt(27.5, 34.1), control1: pt(13.9, 38.5), control2: pt(19.5, 33.5))
            wave.addCurve(to: pt(44.5, 37.4), control1: pt(33.4, 34.5), control2: pt(38.0, 37.9))
            wave.addQuadCurve(to: pt(45.0, 38.9), control: pt(45.5, 37.7))
            wave.addCurve(to: pt(28.8, 41.0), control1: pt(40.0, 43.1), control2: pt(34.6, 42.1))
            wave.addCurve(to: pt(5.0, 40.6), control1: pt(18.7, 38.9), control2: pt(14.1, 45.3))
            wave.addQuadCurve(to: pt(5.1, 39.2), control: pt(4.2, 40.0))
            wave.closeSubpath()
            context.fill(wave, with: .color(Color(hex: 0x365AEA)))
        }
        .frame(width: size, height: size)
    }
}

/// Glossy 3D pearl & sapphire-glass AI assistant avatar matching assistant.svg.
struct ArgoAssistantBadge: View {
    var size: CGFloat = 36

    var body: some View {
        Canvas { context, sz in
            let s = min(sz.width, sz.height) / 80.0
            func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: x * s, y: y * s) }

            let bgRect = CGRect(x: 0, y: 0, width: 80 * s, height: 80 * s)
            let bgPath = Path(roundedRect: bgRect, cornerRadius: 23 * s)
            context.fill(bgPath, with: .linearGradient(
                Gradient(colors: [Color(hex: 0x82BAFF), Color(hex: 0x507AFF), Color(hex: 0x4545E6)]),
                startPoint: pt(10, 1),
                endPoint: pt(64, 80)
            ))

            // Subtle glossy sheen
            var sheen = Path()
            sheen.move(to: pt(1, 33))
            sheen.addQuadCurve(to: pt(78, 21), control: pt(42, -6))
            sheen.addLine(to: pt(78, 40))
            sheen.addQuadCurve(to: pt(1, 54), control: pt(44, 19))
            sheen.closeSubpath()
            context.fill(sheen, with: .color(.white.opacity(0.10)))

            // Antenna
            var antenna = Path()
            antenna.move(to: pt(37, 24))
            antenna.addQuadCurve(to: pt(31, 15), control: pt(38, 16))
            context.stroke(antenna, with: .color(Color(hex: 0xECFAFF)), style: StrokeStyle(lineWidth: 3.6 * s, lineCap: .round))
            context.fill(Path(ellipseIn: CGRect(x: 26 * s, y: 10 * s, width: 8.2 * s, height: 8.2 * s)), with: .color(.white))

            // Side ears
            context.fill(Path(roundedRect: CGRect(x: 8 * s, y: 38 * s, width: 10 * s, height: 17 * s), cornerRadius: 5 * s), with: .color(Color(hex: 0x9DCCFF)))
            context.fill(Path(roundedRect: CGRect(x: 62 * s, y: 38 * s, width: 10 * s, height: 17 * s), cornerRadius: 5 * s), with: .color(Color(hex: 0xA6D8FF)))

            // Pearl bot head
            let headRect = CGRect(x: 13.5 * s, y: 21 * s, width: 53 * s, height: 43 * s)
            context.fill(Path(roundedRect: headRect, cornerRadius: 18 * s), with: .linearGradient(
                Gradient(colors: [.white, Color(hex: 0xF5FAFF), Color(hex: 0xB8DAFF)]),
                startPoint: pt(14, 21),
                endPoint: pt(40, 64)
            ))

            // Sapphire glass visor
            let visorRect = CGRect(x: 21 * s, y: 32 * s, width: 38 * s, height: 25 * s)
            context.fill(Path(roundedRect: visorRect, cornerRadius: 11.5 * s), with: .linearGradient(
                Gradient(colors: [Color(hex: 0x223674), Color(hex: 0x101F56), Color(hex: 0x223683)]),
                startPoint: pt(40, 30),
                endPoint: pt(40, 58)
            ))

            // Glowing cyan eyes
            var leftEye = Path()
            leftEye.move(to: pt(32, 41.5))
            leftEye.addLine(to: pt(32, 48.0))
            context.stroke(leftEye, with: .color(Color(hex: 0x65F5FF)), style: StrokeStyle(lineWidth: 5.2 * s, lineCap: .round))

            var rightEye = Path()
            rightEye.move(to: pt(48, 41.5))
            rightEye.addLine(to: pt(48, 48.0))
            context.stroke(rightEye, with: .color(Color(hex: 0x65F5FF)), style: StrokeStyle(lineWidth: 5.2 * s, lineCap: .round))

            // 4-point sparkle
            var star = Path()
            star.move(to: pt(62, 8))
            star.addLine(to: pt(64.2, 14.3))
            star.addLine(to: pt(70, 16.5))
            star.addLine(to: pt(64.2, 18.5))
            star.addLine(to: pt(62, 25))
            star.addLine(to: pt(59.8, 18.5))
            star.addLine(to: pt(54, 16.5))
            star.addLine(to: pt(59.8, 14.3))
            star.closeSubpath()
            context.fill(star, with: .color(.white))
        }
        .frame(width: size, height: size)
    }
}

/// Subtle flowing wave + geometric sailboat hero illustration matching Argo-Web.png.
struct ArgoHeroIllustration: View {
    var body: some View {
        Canvas { context, size in
            let w = size.width
            let h = size.height

            for i in 0..<7 {
                let offset = CGFloat(i) * 5.5
                var wave = Path()
                wave.move(to: CGPoint(x: 0, y: h * 0.76 + offset * 0.4))
                wave.addCurve(
                    to: CGPoint(x: w, y: h * 0.72 + offset * 0.35),
                    control1: CGPoint(x: w * 0.32, y: h * 0.42 + offset),
                    control2: CGPoint(x: w * 0.68, y: h * 0.98 - offset * 0.5)
                )
                context.stroke(
                    wave,
                    with: .linearGradient(
                        Gradient(colors: [
                            Color(hex: 0x4168F6, opacity: 0.03),
                            Color(hex: 0x4168F6, opacity: 0.22 - Double(i) * 0.022),
                            Color(hex: 0x7EA4FF, opacity: 0.04)
                        ]),
                        startPoint: CGPoint(x: 0, y: h * 0.5),
                        endPoint: CGPoint(x: w, y: h * 0.5)
                    ),
                    lineWidth: 1.3
                )
            }

            let bx = w * 0.64
            let by = h * 0.74
            let s: CGFloat = min(w, h) * 0.62

            var bigSail = Path()
            bigSail.move(to: CGPoint(x: bx, y: by - s))
            bigSail.addLine(to: CGPoint(x: bx + s * 0.62, y: by - s * 0.08))
            bigSail.addLine(to: CGPoint(x: bx + s * 0.04, y: by - s * 0.14))
            bigSail.closeSubpath()
            context.fill(bigSail, with: .linearGradient(
                Gradient(colors: [Color(hex: 0x90C2FF, opacity: 0.85), Color(hex: 0x4F80FF, opacity: 0.75)]),
                startPoint: CGPoint(x: bx, y: by - s),
                endPoint: CGPoint(x: bx + s * 0.6, y: by)
            ))

            var jib = Path()
            jib.move(to: CGPoint(x: bx - s * 0.05, y: by - s * 0.86))
            jib.addLine(to: CGPoint(x: bx - s * 0.05, y: by - s * 0.14))
            jib.addLine(to: CGPoint(x: bx - s * 0.44, y: by - s * 0.06))
            jib.closeSubpath()
            context.fill(jib, with: .linearGradient(
                Gradient(colors: [Color(hex: 0x3D6BFF), Color(hex: 0x264CE0)]),
                startPoint: CGPoint(x: bx - s * 0.05, y: by - s * 0.86),
                endPoint: CGPoint(x: bx - s * 0.44, y: by)
            ))

            var hull = Path()
            hull.move(to: CGPoint(x: bx - s * 0.52, y: by - s * 0.02))
            hull.addLine(to: CGPoint(x: bx + s * 0.70, y: by - s * 0.02))
            hull.addLine(to: CGPoint(x: bx + s * 0.45, y: by + s * 0.14))
            hull.addLine(to: CGPoint(x: bx - s * 0.34, y: by + s * 0.14))
            hull.closeSubpath()
            context.fill(hull, with: .linearGradient(
                Gradient(colors: [Color(hex: 0x2954EC), Color(hex: 0x1A38B8)]),
                startPoint: CGPoint(x: bx - s * 0.5, y: by),
                endPoint: CGPoint(x: bx + s * 0.7, y: by + s * 0.14)
            ))
        }
        .allowsHitTesting(false)
    }
}

/// Real photo portrait avatar (using team.webp sprite) or crisp Argo assistant badge.
struct ArgoAvatar: View {
    let id: String
    let name: String
    var size: CGFloat = 34
    var online: Bool = false

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            if id == "argo" {
                ArgoAssistantBadge(size: size)
            } else if let portrait = ArgoPortraitCache.image(for: id, size: size) {
                Image(nsImage: portrait)
                    .resizable()
                    .interpolation(.high)
                    .scaledToFill()
                    .frame(width: size, height: size)
                    .clipShape(Circle())
                    .overlay(Circle().stroke(Color.black.opacity(0.08), lineWidth: 0.8))
            } else {
                ZStack {
                    Circle().fill(ArgoPalette.accentBg)
                    Text(String(name.prefix(1)))
                        .font(.system(size: size * 0.4, weight: .semibold))
                        .foregroundStyle(ArgoPalette.accent)
                }
                .frame(width: size, height: size)
            }

            if online {
                Circle()
                    .fill(Color(hex: 0x20BA81))
                    .frame(width: max(8, size * 0.26), height: max(8, size * 0.26))
                    .overlay(Circle().stroke(ArgoPalette.paper, lineWidth: 1.8))
                    .offset(x: 1, y: 1)
            }
        }
        .frame(width: size, height: size)
    }
}

/// Asymmetric chat bubble shape matching Web chat.css (14/4/14/14).
struct ArgoBubbleShape: Shape {
    let isMine: Bool
    func path(in rect: CGRect) -> Path {
        let r: CGFloat = 14
        let sharp: CGFloat = 4
        return UnevenRoundedRectangle(
            topLeadingRadius: isMine ? r : sharp,
            bottomLeadingRadius: r,
            bottomTrailingRadius: r,
            topTrailingRadius: isMine ? sharp : r
        ).path(in: rect)
    }
}

struct HoverSurfaceModifier: ViewModifier {
    var cornerRadius: CGFloat = 10
    var active: Bool = false
    var activeColor: Color = ArgoPalette.accentBg
    var hoverColor: Color = ArgoPalette.hover
    @State private var isHovered = false

    func body(content: Content) -> some View {
        content
            .background(active ? activeColor : (isHovered ? hoverColor : Color.clear))
            .clipShape(RoundedRectangle(cornerRadius: cornerRadius))
            .animation(.easeOut(duration: 0.14), value: isHovered)
            .onHover { isHovered = $0 }
    }
}

extension View {
    func argoHover(cornerRadius: CGFloat = 10, active: Bool = false, activeColor: Color = ArgoPalette.accentBg, hoverColor: Color = ArgoPalette.hover) -> some View {
        modifier(HoverSurfaceModifier(cornerRadius: cornerRadius, active: active, activeColor: activeColor, hoverColor: hoverColor))
    }
}

struct ArgoStatusBadge: View {
    let text: String
    let color: Color
    let systemImage: String

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: systemImage)
                .font(.system(size: 11, weight: .semibold))
            Text(text)
                .font(.system(size: 12, weight: .medium))
        }
        .foregroundStyle(color)
        .padding(.horizontal, 9)
        .padding(.vertical, 4)
        .background(color.opacity(0.11))
        .clipShape(Capsule())
    }
}

struct ArgoTagPill: View {
    let text: String
    var body: some View {
        Text(text)
            .font(.system(size: 11, weight: .medium, design: .monospaced))
            .foregroundStyle(ArgoPalette.secondary)
            .padding(.horizontal, 7)
            .padding(.vertical, 3)
            .background(ArgoPalette.soft)
            .overlay(RoundedRectangle(cornerRadius: 6).stroke(ArgoPalette.line, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 6))
    }
}

struct ArgoPrimaryButtonStyle: ButtonStyle {
    var fullWidth: Bool = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(.white)
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .frame(maxWidth: fullWidth ? .infinity : nil)
            .background(configuration.isPressed ? ArgoPalette.accentDark : ArgoPalette.accent)
            .clipShape(RoundedRectangle(cornerRadius: 10))
            .opacity(configuration.isPressed ? 0.92 : 1.0)
    }
}

struct ArgoSecondaryButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(ArgoPalette.ink)
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(configuration.isPressed ? ArgoPalette.soft : ArgoPalette.paper)
            .overlay(RoundedRectangle(cornerRadius: 9).stroke(ArgoPalette.border, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 9))
    }
}

#!/usr/bin/env swift
import AppKit
import CoreGraphics
import Foundation

func color(_ hex: UInt32, _ alpha: CGFloat = 1.0) -> CGColor {
    CGColor(
        colorSpace: CGColorSpaceCreateDeviceRGB(),
        components: [
            CGFloat((hex >> 16) & 0xFF) / 255.0,
            CGFloat((hex >> 8) & 0xFF) / 255.0,
            CGFloat(hex & 0xFF) / 255.0,
            alpha
        ]
    )!
}

func renderIcon(size: Int) -> CGImage {
    let cs = CGColorSpaceCreateDeviceRGB()
    let ctx = CGContext(
        data: nil,
        width: size,
        height: size,
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: cs,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
    ctx.setAllowsAntialiasing(true)
    ctx.setShouldAntialias(true)
    ctx.interpolationQuality = .high

    let s = CGFloat(size)
    // Flip to top-left origin for clean SVG-like math
    ctx.translateBy(x: 0, y: s)
    ctx.scaleBy(x: 1, y: -1)

    // macOS standard icon inset (~100/1024 margin) and continuous squircle corner radius (~22.5% of inner box)
    let margin = s * 0.0976
    let inner = CGRect(x: margin, y: margin, width: s - margin * 2, height: s - margin * 2)
    let radius = inner.width * 0.228
    let squircle = CGPath(roundedRect: inner, cornerWidth: radius, cornerHeight: radius, transform: nil)

    // Outer ambient drop shadow
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.022), blur: s * 0.036, color: color(0x0B1A4A, 0.32))
    ctx.addPath(squircle)
    ctx.setFillColor(color(0x284BE5))
    ctx.fillPath()
    ctx.restoreGState()

    // Clip to squircle for rich layered background
    ctx.saveGState()
    ctx.addPath(squircle)
    ctx.clip()

    // Base rich ocean-to-royal-blue gradient
    let bgGrad = CGGradient(
        colorsSpace: cs,
        colors: [color(0x5DA0FF), color(0x3B66F7), color(0x2238B8)] as CFArray,
        locations: [0.0, 0.52, 1.0]
    )!
    ctx.drawLinearGradient(
        bgGrad,
        start: CGPoint(x: inner.minX, y: inner.minY),
        end: CGPoint(x: inner.maxX, y: inner.maxY),
        options: []
    )

    // Soft top-right radial cyan glow
    let glowGrad = CGGradient(
        colorsSpace: cs,
        colors: [color(0x7EE6FF, 0.48), color(0x46B8FF, 0.0)] as CFArray,
        locations: [0.0, 1.0]
    )!
    ctx.drawRadialGradient(
        glowGrad,
        startCenter: CGPoint(x: inner.maxX * 0.85, y: inner.minY + inner.height * 0.16),
        startRadius: 0,
        endCenter: CGPoint(x: inner.maxX * 0.85, y: inner.minY + inner.height * 0.16),
        endRadius: inner.width * 0.65,
        options: []
    )

    // Subtle glass sheen arc across top half
    let sheen = CGMutablePath()
    sheen.move(to: CGPoint(x: inner.minX - 20, y: inner.minY + inner.height * 0.36))
    sheen.addQuadCurve(
        to: CGPoint(x: inner.maxX + 20, y: inner.minY + inner.height * 0.20),
        control: CGPoint(x: inner.midX, y: inner.minY - inner.height * 0.04)
    )
    sheen.addLine(to: CGPoint(x: inner.maxX + 20, y: inner.minY - 20))
    sheen.addLine(to: CGPoint(x: inner.minX - 20, y: inner.minY - 20))
    sheen.closeSubpath()
    ctx.addPath(sheen)
    ctx.setFillColor(color(0xFFFFFF, 0.10))
    ctx.fillPath()

    // Map 48x48 argo.svg coordinate space into centered hero area inside squircle
    let scale = (inner.width * 0.68) / 48.0
    let ox = inner.midX - 24.0 * scale
    let oy = inner.midY - 23.0 * scale

    func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        CGPoint(x: ox + x * scale, y: oy + y * scale)
    }

    // Left main sail (pearl-white to soft ice-blue) with crisp shadow
    let leftSail = CGMutablePath()
    leftSail.move(to: pt(23.5, 3.2))
    leftSail.addQuadCurve(to: pt(25.2, 4.6), control: pt(24.9, 2.8))
    leftSail.addLine(to: pt(24.5, 29.6))
    leftSail.addQuadCurve(to: pt(23.2, 31.1), control: pt(24.4, 30.8))
    leftSail.addLine(to: pt(4.7, 35.8))
    leftSail.addQuadCurve(to: pt(3.5, 34.1), control: pt(3.4, 35.9))
    leftSail.closeSubpath()

    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.012), blur: s * 0.025, color: color(0x0E1D64, 0.35))
    ctx.addPath(leftSail)
    ctx.clip()
    let leftGrad = CGGradient(
        colorsSpace: cs,
        colors: [color(0xFFFFFF, 1.0), color(0xE1EEFF, 0.96), color(0xBFD9FF, 0.94)] as CFArray,
        locations: [0.0, 0.65, 1.0]
    )!
    ctx.drawLinearGradient(leftGrad, start: pt(23, 3), end: pt(6, 36), options: [])
    ctx.restoreGState()

    // Right jib sail (bright cyan-white translucent glass)
    let rightSail = CGMutablePath()
    rightSail.move(to: pt(28.8, 9.2))
    rightSail.addQuadCurve(to: pt(30.4, 8.8), control: pt(29.3, 8.1))
    rightSail.addLine(to: pt(43.7, 32.6))
    rightSail.addQuadCurve(to: pt(42.6, 34.0), control: pt(44.0, 33.7))
    rightSail.addLine(to: pt(29.0, 30.1))
    rightSail.addQuadCurve(to: pt(27.9, 28.5), control: pt(27.9, 29.6))
    rightSail.closeSubpath()

    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.010), blur: s * 0.022, color: color(0x0E1D64, 0.28))
    ctx.addPath(rightSail)
    ctx.clip()
    let rightGrad = CGGradient(
        colorsSpace: cs,
        colors: [color(0x9DF3FF, 0.98), color(0x59D6FF, 0.92), color(0x79A9FF, 0.90)] as CFArray,
        locations: [0.0, 0.55, 1.0]
    )!
    ctx.drawLinearGradient(rightGrad, start: pt(29, 9), end: pt(42, 34), options: [])
    ctx.restoreGState()

    // Flowing wave ribbon underneath (matches argo.svg)
    let wave = CGMutablePath()
    wave.move(to: pt(5.1, 39.2))
    wave.addCurve(to: pt(27.5, 34.1), control1: pt(13.9, 38.5), control2: pt(19.5, 33.5))
    wave.addCurve(to: pt(44.5, 37.4), control1: pt(33.4, 34.5), control2: pt(38.0, 37.9))
    wave.addQuadCurve(to: pt(45.0, 38.9), control: pt(45.5, 37.7))
    wave.addCurve(to: pt(28.8, 41.0), control1: pt(40.0, 43.1), control2: pt(34.6, 42.1))
    wave.addCurve(to: pt(5.0, 40.6), control1: pt(18.7, 38.9), control2: pt(14.1, 45.3))
    wave.addQuadCurve(to: pt(5.1, 39.2), control: pt(4.2, 40.0))
    wave.closeSubpath()

    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.008), blur: s * 0.018, color: color(0x0B1A5C, 0.30))
    ctx.addPath(wave)
    ctx.clip()
    let waveGrad = CGGradient(
        colorsSpace: cs,
        colors: [color(0xFFFFFF, 0.96), color(0xB9E9FF, 0.92), color(0x7BD8FF, 0.88)] as CFArray,
        locations: [0.0, 0.55, 1.0]
    )!
    ctx.drawLinearGradient(waveGrad, start: pt(5, 39), end: pt(45, 38), options: [])
    ctx.restoreGState()

    // Crisp subtle inner rim highlight
    ctx.addPath(squircle)
    ctx.setStrokeColor(color(0xFFFFFF, 0.24))
    ctx.setLineWidth(max(1.5, s * 0.004))
    ctx.strokePath()

    ctx.restoreGState()
    return ctx.makeImage()!
}

func savePNG(_ cg: CGImage, to url: URL) throws {
    let rep = NSBitmapImageRep(cgImage: cg)
    guard let data = rep.representation(using: .png, properties: [:]) else {
        throw NSError(domain: "IconGen", code: 1)
    }
    try data.write(to: url)
}

let args = CommandLine.arguments
let outDir = URL(fileURLWithPath: args.count > 1 ? args[1] : "Sources/ArgoMac/Resources")
let iconset = outDir.appendingPathComponent("AppIcon.iconset")
try FileManager.default.createDirectory(at: iconset, withIntermediateDirectories: true)

let specs: [(String, Int)] = [
    ("icon_16x16.png", 16),
    ("icon_16x16@2x.png", 32),
    ("icon_32x32.png", 32),
    ("icon_32x32@2x.png", 64),
    ("icon_128x128.png", 128),
    ("icon_128x128@2x.png", 256),
    ("icon_256x256.png", 256),
    ("icon_256x256@2x.png", 512),
    ("icon_512x512.png", 512),
    ("icon_512x512@2x.png", 1024)
]

for (name, px) in specs {
    try savePNG(renderIcon(size: px), to: iconset.appendingPathComponent(name))
}
print("Generated iconset at \(iconset.path)")

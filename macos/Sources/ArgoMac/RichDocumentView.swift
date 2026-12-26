import AppKit
import SwiftUI
import WebKit

// MARK: - Block-level Markdown Parser & Muse-style Renderer

private enum MdBlock: Identifiable {
    case heading(id: Int, level: Int, text: String)
    case paragraph(id: Int, text: String)
    case bulletList(id: Int, items: [String])
    case orderedList(id: Int, items: [(Int, String)])
    case table(id: Int, headers: [String], rows: [[String]])
    case codeBlock(id: Int, lang: String, code: String)
    case quote(id: Int, text: String)
    case divider(id: Int)

    var id: Int {
        switch self {
        case .heading(let id, _, _),
             .paragraph(let id, _),
             .bulletList(let id, _),
             .orderedList(let id, _),
             .table(let id, _, _),
             .codeBlock(let id, _, _),
             .quote(let id, _),
             .divider(let id):
            return id
        }
    }
}

private func parseMarkdownBlocks(_ source: String) -> [MdBlock] {
    let lines = source.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
    var blocks: [MdBlock] = []
    var idx = 0
    var nextId = 0

    func takeId() -> Int { defer { nextId += 1 }; return nextId }

    while idx < lines.count {
        let raw = lines[idx]
        let trimmed = raw.trimmingCharacters(in: .whitespaces)

        if trimmed.isEmpty {
            idx += 1
            continue
        }

        // Fenced code block
        if trimmed.hasPrefix("```") {
            let lang = String(trimmed.dropFirst(3)).trimmingCharacters(in: .whitespaces)
            idx += 1
            var codeLines: [String] = []
            while idx < lines.count && !lines[idx].trimmingCharacters(in: .whitespaces).hasPrefix("```") {
                codeLines.append(lines[idx])
                idx += 1
            }
            if idx < lines.count { idx += 1 }
            blocks.append(.codeBlock(id: takeId(), lang: lang, code: codeLines.joined(separator: "\n")))
            continue
        }

        // Horizontal rule
        if trimmed == "---" || trimmed == "***" || trimmed == "___" {
            blocks.append(.divider(id: takeId()))
            idx += 1
            continue
        }

        // Headings (H1–H6)
        if trimmed.hasPrefix("#") {
            let hashes = trimmed.prefix(while: { $0 == "#" })
            let level = min(hashes.count, 4)
            let rest = trimmed.dropFirst(hashes.count).trimmingCharacters(in: .whitespaces)
            if !rest.isEmpty {
                blocks.append(.heading(id: takeId(), level: level, text: rest))
                idx += 1
                continue
            }
        }

        // Markdown Table: header row with | followed by separator row |---|
        if trimmed.contains("|"), idx + 1 < lines.count {
            let nextTrim = lines[idx + 1].trimmingCharacters(in: .whitespaces)
            if nextTrim.contains("|") && nextTrim.contains("-") && nextTrim.allSatisfy({ "|:- ".contains($0) }) {
                let headers = splitTableRow(trimmed)
                idx += 2
                var rows: [[String]] = []
                while idx < lines.count {
                    let rowTrim = lines[idx].trimmingCharacters(in: .whitespaces)
                    if rowTrim.isEmpty || !rowTrim.contains("|") { break }
                    rows.append(splitTableRow(rowTrim))
                    idx += 1
                }
                blocks.append(.table(id: takeId(), headers: headers, rows: rows))
                continue
            }
        }

        // Blockquote
        if trimmed.hasPrefix(">") {
            var qLines: [String] = []
            while idx < lines.count && lines[idx].trimmingCharacters(in: .whitespaces).hasPrefix(">") {
                let t = lines[idx].trimmingCharacters(in: .whitespaces).dropFirst().trimmingCharacters(in: .whitespaces)
                qLines.append(t)
                idx += 1
            }
            blocks.append(.quote(id: takeId(), text: qLines.joined(separator: "\n")))
            continue
        }

        // Unordered list
        if trimmed.hasPrefix("- ") || trimmed.hasPrefix("* ") || trimmed.hasPrefix("• ") || trimmed.hasPrefix("· ") {
            var items: [String] = []
            while idx < lines.count {
                let t = lines[idx].trimmingCharacters(in: .whitespaces)
                if t.hasPrefix("- ") || t.hasPrefix("* ") || t.hasPrefix("• ") || t.hasPrefix("· ") {
                    items.append(String(t.dropFirst(2)).trimmingCharacters(in: .whitespaces))
                    idx += 1
                } else {
                    break
                }
            }
            blocks.append(.bulletList(id: takeId(), items: items))
            continue
        }

        // Ordered list (1. 2. ...)
        if let firstOrdered = parseOrderedItem(trimmed) {
            var items: [(Int, String)] = [firstOrdered]
            idx += 1
            while idx < lines.count, let next = parseOrderedItem(lines[idx].trimmingCharacters(in: .whitespaces)) {
                items.append(next)
                idx += 1
            }
            blocks.append(.orderedList(id: takeId(), items: items))
            continue
        }

        // Paragraph
        var pLines: [String] = [trimmed]
        idx += 1
        while idx < lines.count {
            let t = lines[idx].trimmingCharacters(in: .whitespaces)
            if t.isEmpty || t.hasPrefix("#") || t.hasPrefix("```") || t.hasPrefix(">") || t.hasPrefix("- ") || t.hasPrefix("* ") || t.hasPrefix("|") || parseOrderedItem(t) != nil {
                break
            }
            pLines.append(t)
            idx += 1
        }
        blocks.append(.paragraph(id: takeId(), text: pLines.joined(separator: "\n")))
    }

    return blocks
}

private func splitTableRow(_ line: String) -> [String] {
    var s = line
    if s.hasPrefix("|") { s.removeFirst() }
    if s.hasSuffix("|") { s.removeLast() }
    return s.components(separatedBy: "|").map { $0.trimmingCharacters(in: .whitespaces) }
}

private func parseOrderedItem(_ line: String) -> (Int, String)? {
    guard let dotIdx = line.firstIndex(of: ".") else { return nil }
    let numPart = line[..<dotIdx]
    guard !numPart.isEmpty, let num = Int(numPart) else { return nil }
    let afterDot = line.index(after: dotIdx)
    guard afterDot < line.endIndex, line[afterDot] == " " else { return nil }
    let rest = line[line.index(after: afterDot)...].trimmingCharacters(in: .whitespaces)
    return (num, rest)
}

private func inlineAttributed(_ text: String) -> AttributedString {
    if let attr = try? AttributedString(
        markdown: text,
        options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
    ) {
        return attr
    }
    return AttributedString(text)
}

/// Muse-grade editorial Markdown view: crisp headings, hairline tables, generous line spacing, zero box clutter.
struct RichMarkdownView: View {
    let text: String
    var compact: Bool = false

    var body: some View {
        let blocks = parseMarkdownBlocks(text)
        VStack(alignment: .leading, spacing: compact ? 10 : 16) {
            ForEach(blocks) { block in
                blockView(block)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.enabled)
    }

    @ViewBuilder
    private func blockView(_ block: MdBlock) -> some View {
        switch block {
        case .heading(_, let level, let content):
            Text(inlineAttributed(content))
                .font(.system(
                    size: compact ? (level == 1 ? 16 : 14) : (level == 1 ? 22 : (level == 2 ? 18 : 15.5)),
                    weight: .bold
                ))
                .foregroundStyle(ArgoPalette.ink)
                .padding(.top, compact ? 4 : (level <= 2 ? 12 : 6))

        case .paragraph(_, let content):
            Text(inlineAttributed(content))
                .font(.system(size: compact ? 13 : 14.5))
                .lineSpacing(compact ? 4 : 6)
                .foregroundStyle(ArgoPalette.ink.opacity(0.92))

        case .bulletList(_, let items):
            VStack(alignment: .leading, spacing: compact ? 5 : 8) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    HStack(alignment: .firstTextBaseline, spacing: 9) {
                        Text("·")
                            .font(.system(size: compact ? 14 : 16, weight: .bold))
                            .foregroundStyle(ArgoPalette.muted)
                        Text(inlineAttributed(item))
                            .font(.system(size: compact ? 13 : 14.5))
                            .lineSpacing(compact ? 4 : 6)
                            .foregroundStyle(ArgoPalette.ink.opacity(0.92))
                    }
                }
            }

        case .orderedList(_, let items):
            VStack(alignment: .leading, spacing: compact ? 5 : 8) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, pair in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text("\(pair.0).")
                            .font(.system(size: compact ? 12.5 : 14, weight: .medium))
                            .foregroundStyle(ArgoPalette.muted)
                            .frame(minWidth: 18, alignment: .trailing)
                        Text(inlineAttributed(pair.1))
                            .font(.system(size: compact ? 13 : 14.5))
                            .lineSpacing(compact ? 4 : 6)
                            .foregroundStyle(ArgoPalette.ink.opacity(0.92))
                    }
                }
            }

        case .table(_, let headers, let rows):
            MuseTableView(headers: headers, rows: rows, compact: compact)

        case .codeBlock(_, let lang, let code):
            VStack(alignment: .leading, spacing: 6) {
                if !lang.isEmpty {
                    Text(lang)
                        .font(.system(size: 10.5, weight: .medium, design: .monospaced))
                        .foregroundStyle(ArgoPalette.muted)
                }
                ScrollView(.horizontal, showsIndicators: false) {
                    Text(code)
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundStyle(ArgoPalette.ink)
                }
            }
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(ArgoPalette.soft)
            .clipShape(RoundedRectangle(cornerRadius: 8))

        case .quote(_, let content):
            HStack(spacing: 12) {
                RoundedRectangle(cornerRadius: 2)
                    .fill(ArgoPalette.border)
                    .frame(width: 3)
                Text(inlineAttributed(content))
                    .font(.system(size: compact ? 12.5 : 14))
                    .foregroundStyle(ArgoPalette.secondary)
                    .lineSpacing(5)
            }
            .padding(.vertical, 2)

        case .divider:
            Divider().overlay(ArgoPalette.line).padding(.vertical, 4)
        }
    }
}

/// Muse-style borderless hairline table with horizontal scrolling for wide tables (4+ columns).
struct MuseTableView: View {
    let headers: [String]
    let rows: [[String]]
    var compact: Bool = false

    var body: some View {
        let colCount = max(headers.count, rows.map(\.count).max() ?? 1)
        let needsHorizontalScroll = colCount >= 4
        let tableContent = VStack(spacing: 0) {
            if !headers.isEmpty {
                HStack(alignment: .top, spacing: 14) {
                    ForEach(0..<colCount, id: \.self) { ci in
                        Text(inlineAttributed(ci < headers.count ? headers[ci] : ""))
                            .font(.system(size: compact ? 11.5 : 12.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.secondary)
                            .frame(minWidth: needsHorizontalScroll ? 120 : 60, maxWidth: .infinity, alignment: .leading)
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, compact ? 7 : 10)
                .background(ArgoPalette.soft.opacity(0.65))
                Divider().overlay(ArgoPalette.border)
            }
            ForEach(Array(rows.enumerated()), id: \.offset) { rIdx, row in
                HStack(alignment: .top, spacing: 14) {
                    ForEach(0..<colCount, id: \.self) { ci in
                        Text(inlineAttributed(ci < row.count ? row[ci] : ""))
                            .font(.system(size: compact ? 12 : 13))
                            .lineSpacing(4)
                            .foregroundStyle(ArgoPalette.ink.opacity(0.92))
                            .frame(minWidth: needsHorizontalScroll ? 120 : 60, maxWidth: .infinity, alignment: .leading)
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, compact ? 8 : 10)
                if rIdx < rows.count - 1 {
                    Divider().overlay(ArgoPalette.line)
                }
            }
        }
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .stroke(ArgoPalette.line, lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: 8))

        if needsHorizontalScroll {
            ScrollView(.horizontal, showsIndicators: true) {
                tableContent
                    .frame(minWidth: CGFloat(colCount) * 145)
            }
            .padding(.vertical, 4)
        } else {
            tableContent
                .padding(.vertical, 4)
        }
    }
}

/// CSV renderer using MuseTableView.
struct CsvTableView: View {
    let csvText: String

    var body: some View {
        let parsed = parseCsv(csvText)
        if let first = parsed.first {
            ScrollView(.horizontal, showsIndicators: true) {
                MuseTableView(headers: first, rows: Array(parsed.dropFirst()))
                    .frame(minWidth: max(560, CGFloat(first.count) * 140))
            }
        } else {
            Text(csvText)
                .font(.system(size: 12.5, design: .monospaced))
        }
    }

    private func parseCsv(_ raw: String) -> [[String]] {
        var rows: [[String]] = []
        var row: [String] = []
        var field = ""
        var inQuotes = false
        let chars = Array(raw.replacingOccurrences(of: "\r\n", with: "\n"))
        var i = 0
        while i < chars.count {
            let c = chars[i]
            if inQuotes {
                if c == "\"" {
                    if i + 1 < chars.count && chars[i + 1] == "\"" {
                        field.append("\"")
                        i += 1
                    } else {
                        inQuotes = false
                    }
                } else {
                    field.append(c)
                }
            } else {
                if c == "\"" {
                    inQuotes = true
                } else if c == "," {
                    row.append(field.trimmingCharacters(in: .whitespaces))
                    field = ""
                } else if c == "\n" {
                    row.append(field.trimmingCharacters(in: .whitespaces))
                    if row.contains(where: { !$0.isEmpty }) { rows.append(row) }
                    row = []
                    field = ""
                } else {
                    field.append(c)
                }
            }
            i += 1
        }
        if !field.isEmpty || !row.isEmpty {
            row.append(field.trimmingCharacters(in: .whitespaces))
            if row.contains(where: { !$0.isEmpty }) { rows.append(row) }
        }
        return rows
    }
}

/// Native WKWebView for rendering generated interactive HTML dashboards (e.g. 当前项目风险看板.html).
struct HtmlArtifactWebView: NSViewRepresentable {
    let html: String
    var baseURL: URL? = nil

    func makeNSView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        let webView = WKWebView(frame: .zero, configuration: config)
        context.coordinator.lastHtml = html
        webView.loadHTMLString(html, baseURL: baseURL)
        return webView
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {
        if context.coordinator.lastHtml != html {
            context.coordinator.lastHtml = html
            nsView.loadHTMLString(html, baseURL: baseURL)
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator {
        var lastHtml: String = ""
    }
}

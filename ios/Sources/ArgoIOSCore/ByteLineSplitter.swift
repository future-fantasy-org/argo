import Foundation

/// Byte-level line splitter for the node's event stream.
///
/// `URLSession.AsyncBytes.lines` drops blank lines, and a blank line is exactly what ends an SSE frame, so
/// frames read through it never completed (`SseParser.feed` saw `id:` and `data:` but never the empty line).
/// Terminators are LF, CRLF, and a bare CR; empty lines are preserved.
///
/// Lines are cut on `0x0A` / `0x0D`, which never occur inside a UTF-8 multi-byte sequence, so a character the
/// network split across reads is reassembled before decoding.
public struct ByteLineSplitter: Sendable {
    private static let lf: UInt8 = 0x0A
    private static let cr: UInt8 = 0x0D

    private var line: [UInt8] = []
    /// A CR was read and the next byte is not available yet: it may be the first half of CRLF.
    private var pendingCR = false

    public init() {}

    /// Feeds one byte and returns the line it terminates, if any. An unterminated tail is kept for the next call.
    public mutating func feed(_ byte: UInt8) -> String? {
        guard pendingCR else { return consume(byte) }
        pendingCR = false
        if byte == Self.lf { return takeLine() }
        // A bare CR ended the previous line; this byte already belongs to the next one.
        let ended = takeLine()
        _ = consume(byte)
        return ended
    }

    /// Feeds one network read (or test fixture chunk) and returns every line it terminates, in order.
    public mutating func feed<S: Sequence>(_ bytes: S) -> [String] where S.Element == UInt8 {
        var lines: [String] = []
        for byte in bytes {
            if let ended = feed(byte) { lines.append(ended) }
        }
        return lines
    }

    private mutating func consume(_ byte: UInt8) -> String? {
        switch byte {
        case Self.cr:
            pendingCR = true
            return nil
        case Self.lf:
            return takeLine()
        default:
            line.append(byte)
            return nil
        }
    }

    private mutating func takeLine() -> String {
        defer { line.removeAll(keepingCapacity: true) }
        guard !line.isEmpty else { return "" }
        // `String(decoding:as:)` replaces malformed bytes with U+FFFD instead of trapping on a damaged frame.
        return String(decoding: line, as: UTF8.self)
    }
}

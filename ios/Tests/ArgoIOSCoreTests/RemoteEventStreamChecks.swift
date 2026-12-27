import Foundation
import ArgoIOSCore
#if canImport(Darwin)
import Darwin
#endif

// MARK: - Byte-level framing (regression: URLSession.AsyncBytes.lines dropped the blank line that ends a frame)

func checkByteLineSplitter() {
    var splitter = ByteLineSplitter()
    expect(splitter.feed(Array("a\n\nb\r\n\r\n".utf8)) == ["a", "", "b", ""], "keeps blank lines for LF and CRLF frames")
    splitter = ByteLineSplitter()
    expect(splitter.feed(Array("a\rb\rc".utf8)) == ["a", "b"], "accepts a bare CR as a terminator")
    splitter = ByteLineSplitter()
    expect(splitter.feed(Array("a\r".utf8)).isEmpty, "holds a trailing CR until the next byte is known")
    expect(splitter.feed(Array("\nb\n".utf8)) == ["a", "b"], "CRLF split across reads yields one terminator")
    splitter = ByteLineSplitter()
    _ = splitter.feed(Array("a\r".utf8))
    expect(splitter.feed(Array("x\n".utf8)) == ["a", "x"], "bare CR followed by text does not swallow the text")

    // A character cut at every possible byte position must reassemble into the same text.
    let text = "星舟已保存 🚀 résumé\r\n第二行\n"
    let bytes = Array(text.utf8)
    let expected = ["星舟已保存 🚀 résumé", "第二行"]
    for cut in 0...bytes.count {
        var piecewise = ByteLineSplitter()
        let lines = piecewise.feed(bytes[..<cut]) + piecewise.feed(bytes[cut...])
        expect(lines == expected, "chunked UTF-8 survives a cut at byte \(cut)")
    }
    var bytewise = ByteLineSplitter()
    expect(bytes.flatMap { bytewise.feed($0).map { [$0] } ?? [] } == expected, "one byte per read is equivalent")

    var parser = SseParser()
    splitter = ByteLineSplitter()
    var messages: [SseMessage] = []
    for line in splitter.feed(Array("id: 7\ndata: {\"seq\":7}".utf8)) {
        if let message = parser.feed(line) { messages.append(message) }
    }
    expect(messages.isEmpty, "a frame without its blank line must not dispatch")
    for line in splitter.feed(Array("\r\n\r\n: heartbeat\r\n\r\n".utf8)) {
        if let message = parser.feed(line) { messages.append(message) }
    }
    expect(messages.map(\.id) == [7], "the blank line dispatches exactly one frame; comments dispatch nothing")
    expect(messages.first?.data == "{\"seq\":7}", "CRLF leaves no carriage return in the data")
}

// MARK: - Raw HTTP fixture (POSIX sockets; serves exact bytes in controlled chunks)

/// First index range of `needle` inside `haystack` (`[UInt8]` has no `range(of:)`).
func firstRange(of needle: [UInt8], in haystack: [UInt8]) -> Range<Int>? {
    guard !needle.isEmpty, haystack.count >= needle.count else { return nil }
    return (0...(haystack.count - needle.count)).first {
        Array(haystack[$0..<$0 + needle.count]) == needle
    }.map { $0..<$0 + needle.count }
}

enum FixtureError: Error {
    case socket
    case timeout
}

/// One-shot HTTP fixture. The handler chooses status, headers and body chunks, so multi-byte UTF-8 can be
/// cut across network reads and every request head is recorded for assertions.
final class RawHttpFixture: @unchecked Sendable {
    struct Response: Sendable {
        var status: Int
        var headers: [String: String]
        var chunks: [[UInt8]]
        /// Pause between chunks so TCP delivers them as separate reads.
        var chunkDelayUs: useconds_t = 0

        static func json(_ body: String, status: Int = 200) -> Response {
            Response(status: status, headers: ["Content-Type": "application/json"], chunks: [Array(body.utf8)])
        }
    }

    typealias Handler = @Sendable (_ requestLine: String, _ headers: [String: String], _ body: Data) -> Response

    private let fd: Int32
    private let port: UInt16
    private let handler: Handler
    private let source: DispatchSourceRead
    private let lock = NSLock()
    private var recorded: [String] = []

    var baseURL: String { "http://127.0.0.1:\(port)" }
    var requestLines: [String] {
        lock.lock()
        defer { lock.unlock() }
        return recorded
    }

    init(handler: @escaping Handler) throws {
        self.handler = handler
        let listener = socket(AF_INET, SOCK_STREAM, 0)
        guard listener >= 0 else { throw FixtureError.socket }
        var reuse: Int32 = 1
        _ = setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &reuse, socklen_t(MemoryLayout<Int32>.size))
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        let bound = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(listener, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bound == 0, listen(listener, 16) == 0 else {
            close(listener)
            throw FixtureError.socket
        }
        var name = sockaddr_in()
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        let named = withUnsafeMutablePointer(to: &name) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(listener, $0, &length) }
        }
        guard named == 0 else {
            close(listener)
            throw FixtureError.socket
        }
        fd = listener
        port = UInt16(bigEndian: name.sin_port)
        source = DispatchSource.makeReadSource(
            fileDescriptor: listener,
            queue: DispatchQueue(label: "com.futurefantasy.argo.tests.raw-http")
        )
        source.setCancelHandler { close(listener) }
        source.setEventHandler { [weak self] in self?.acceptPending() }
        source.resume()
    }

    func stop() {
        source.cancel()
    }

    private func acceptPending() {
        while true {
            let client = accept(fd, nil, nil)
            guard client >= 0 else { return }
            serve(client)
        }
    }

    private func serve(_ client: Int32) {
        defer { close(client) }
        var timeout = timeval(tv_sec: 5, tv_usec: 0)
        _ = setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size))
        var received: [UInt8] = []
        var buffer = [UInt8](repeating: 0, count: 4096)
        var headEnd = -1
        var contentLength = 0
        while headEnd < 0 || received.count < headEnd + contentLength {
            let count = read(client, &buffer, buffer.count)
            guard count > 0 else { return }
            received.append(contentsOf: buffer[..<count])
            if headEnd < 0, let blank = firstRange(of: [0x0D, 0x0A, 0x0D, 0x0A], in: received)?.upperBound {
                headEnd = blank
                contentLength = Self.header(received[..<blank], "content-length").flatMap { Int($0) } ?? 0
                if contentLength == 0 { break }
            }
        }
        guard headEnd > 0 else { return }
        let head = String(decoding: received[..<headEnd], as: UTF8.self)
        let lines = head.split(separator: "\r\n", omittingEmptySubsequences: false)
        let requestLine = String(lines.first ?? "")
        var headers: [String: String] = [:]
        for line in lines.dropFirst() {
            let parts = line.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
            guard parts.count == 2 else { continue }
            headers[parts[0].lowercased()] = parts[1].trimmingCharacters(in: .whitespaces)
        }
        lock.lock()
        recorded.append(requestLine)
        lock.unlock()
        let response = handler(requestLine, headers, Data(received[headEnd...]))

        var headText = "HTTP/1.1 \(response.status) \(HTTPURLResponse.localizedString(forStatusCode: response.status))\r\n"
        for (name, value) in response.headers.sorted(by: { $0.key < $1.key }) {
            headText += "\(name): \(value)\r\n"
        }
        if !response.headers.keys.contains("Content-Length") {
            headText += "Content-Length: \(response.chunks.reduce(0) { $0 + $1.count })\r\n"
        }
        headText += "Connection: close\r\n\r\n"
        write(client, Array(headText.utf8))
        for chunk in response.chunks {
            if response.chunkDelayUs > 0 { usleep(response.chunkDelayUs) }
            write(client, chunk)
        }
        shutdown(client, SHUT_WR)
    }

    private static func header<S: Collection>(_ bytes: S, _ name: String) -> String? where S.Element == UInt8 {
        for line in String(decoding: bytes, as: UTF8.self).split(separator: "\r\n").dropFirst() {
            let parts = line.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
            if parts.count == 2, parts[0].lowercased() == name {
                return parts[1].trimmingCharacters(in: .whitespaces)
            }
        }
        return nil
    }

    private func write(_ client: Int32, _ bytes: [UInt8]) {
        var offset = 0
        while offset < bytes.count {
            let sent = bytes.withUnsafeBytes { raw in
                send(client, raw.baseAddress!.advanced(by: offset), bytes.count - offset, 0)
            }
            guard sent > 0 else { return }
            offset += sent
        }
    }
}

/// Runs `body` and throws `FixtureError.timeout` instead of hanging when a regression stalls a read.
func withDeadline<T: Sendable>(seconds: Double, _ body: @escaping @Sendable () async throws -> T) async throws -> T {
    let task = Task { try await body() }
    return try await withThrowingTaskGroup(of: T.self) { group in
        group.addTask { try await task.value }
        group.addTask {
            try await Task.sleep(for: .seconds(seconds))
            task.cancel()
            throw FixtureError.timeout
        }
        let first = try await group.next()!
        group.cancelAll()
        return first
    }
}

// MARK: - Real reads through URLSession (mirrors the argo-host-node repro: handshake latestSeq=2, replay from 1)

private func eventFrame(_ seq: Int, _ payload: String, crlf: Bool = false) -> String {
    let newline = crlf ? "\r\n" : "\n"
    return "id: \(seq)\(newline)data: {\"jsonrpc\":\"2.0\",\"method\":\"argo.event\",\"params\":{\"seq\":\(seq),\(payload)}}\(newline)\(newline)"
}

private typealias FixtureResponse = RawHttpFixture.Response

func checkRealEventStreamRead() async throws {
    let frameOne = eventFrame(2, "\"type\":\"config_update\",\"payload\":{\"model\":\"deepseek-chat\",\"statusBadge\":{\"zh\":\"已保存\",\"en\":\"Saved\"}}")
    let frameTwo = "id: 3\r\ndata: {\"jsonrpc\":\"2.0\",\"method\":\"argo.event\",\"params\":{\"seq\":3,\r\ndata: \"type\":\"approval_request\",\"payload\":{\"id\":\"apr-1\",\"action\":\"删除文件\"}}}\r\n\r\n"
    let frameThree = eventFrame(4, "\"type\":\"completed\",\"payload\":{\"chars\":1159,\"emoji\":\"⛵\"}")
    let body = Array((": heartbeat\n\n" + frameOne + frameTwo + frameThree).utf8)

    // Cut inside 已 (3 bytes), between CR and LF, and between the two LFs that end a frame.
    func cut(after needle: String, advancing split: Int) -> Int {
        firstRange(of: Array(needle.utf8), in: body)!.lowerBound + split
    }
    let sortedCuts = ([0, cut(after: "已保存", advancing: 1), cut(after: "\r\n", advancing: 1), body.count - 2, body.count]).sorted()
    let chunks = zip(sortedCuts, sortedCuts.dropFirst()).map { Array(body[$0..<$1]) }

    let fixture = try RawHttpFixture { requestLine, headers, body in
        if requestLine.hasPrefix("GET /v1/health ") {
            return .json(#"{"ok":true,"protocolVersion":"1.0","hostProfile":"node"}"#)
        }
        if requestLine.hasPrefix("GET /v1/rpc/events") {
            guard headers["authorization"] == "Bearer probe-token" else {
                return .json(#"{"error":"unauthorized"}"#, status: 401)
            }
            return FixtureResponse(
                status: 200,
                headers: ["Content-Type": "text/event-stream; charset=utf-8"],
                chunks: chunks,
                chunkDelayUs: 15_000
            )
        }
        guard let request = try? JSONSerialization.jsonObject(with: body) as? [String: Any],
              let id = request["id"] as? String else {
            return .json("{}", status: 400)
        }
        let envelope: (String) -> String = { payload in #"{"jsonrpc":"2.0","id":"\#(id)",\#(payload)}"# }
        switch request["method"] as? String {
        case "runtime.handshake":
            return .json(envelope(#""result":{"protocolVersion":"1.0","hostProfile":"node","dshVersion":"0.3.0-rc.4","capabilities":["worker_pool"],"latestSeq":2}"#))
        default:
            return .json(envelope(#""error":{"code":-32601,"message":"Method not found"}"#))
        }
    }
    defer { fixture.stop() }

    let configuration = URLSessionConfiguration.ephemeral
    configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
    let client = ArgoRuntimeClient(baseURLString: fixture.baseURL, authToken: "probe-token", session: URLSession(configuration: configuration))

    let health = await client.probeHealth()
    expect(health?.ok == true && health?.hostProfile == "node", "health over a real socket")
    let handshake = try await withDeadline(seconds: 10) { try await client.handshake() }
    expect(handshake.latestSeq == 2 && handshake.isFullNode, "handshake replays the node's latestSeq")

    let events: [ArgoStreamEvent] = try await withDeadline(seconds: 20) {
        var collected: [ArgoStreamEvent] = []
        for try await event in client.events(fromSeq: 1) {
            collected.append(event)
            if collected.count == 3 { break }
        }
        return collected
    }
    expect(events.map(\.seq) == [2, 3, 4], "blank-line-delimited frames arrive over a real read; got \(events.map(\.seq))")
    expect(events.map(\.type) == ["config_update", "approval_request", "completed"], "frame types in replay order")
    expect(events[0].payload?["statusBadge"]?["zh"]?.stringValue == "已保存", "a character split across reads is reassembled")
    expect(events[1].approvalRequest?.id == "apr-1" && events[1].approvalRequest?.action == "删除文件", "CRLF and multi-line data frames decode")
    expect(events[2].payload?["emoji"]?.stringValue == "⛵" && events[2].payload?["chars"]?.intValue == 1159, "keep-alive comment does not disturb the frame after it")
    let streamRequests = fixture.requestLines.filter { $0.hasPrefix("GET /v1/rpc/events") }
    expect(streamRequests == ["GET /v1/rpc/events?fromSeq=1 HTTP/1.1"], "replay starts at fromSeq")

    let closedWith: String? = try await withDeadline(seconds: 20) {
        do {
            for try await _ in client.events(fromSeq: 3) {}
            return nil
        } catch {
            return String(describing: error)
        }
    }
    expect(closedWith == "network(\"Event stream closed by node\")", "a node closing the stream ends it with a network error, got \(closedWith ?? "no error")")

    let anonymous = ArgoRuntimeClient(baseURLString: fixture.baseURL, session: URLSession(configuration: configuration))
    let rejectedWith: String? = try await withDeadline(seconds: 20) {
        do {
            for try await _ in anonymous.events(fromSeq: 0) {}
            return nil
        } catch {
            return String(describing: error)
        }
    }
    expect(rejectedWith == "unauthorized", "401 on the stream is reported as unauthorized, got \(rejectedWith ?? "no error")")

    do {
        _ = try await client.rpc(JSONValue.self, method: "session.nope")
        expect(false, "an RPC error body must throw")
    } catch let error as ArgoRpcError {
        expect(error.isMethodNotFound, "error bodies decode into typed RPC errors")
    }
}

import Foundation

extension ArgoRuntimeClient: ArgoNodeApi {}

// MARK: - Argo Protocol over HTTP (`POST /v1/rpc` + `GET /v1/rpc/events`)

extension ArgoRuntimeClient {
    /// Single JSON-RPC 2.0 call. Throws `ArgoRpcError` for `error` bodies and `ArgoTransportError` otherwise.
    public func rpc<T: Decodable>(_ type: T.Type = T.self, method: String, params: [String: JSONValue] = [:]) async throws -> T {
        let id = UUID().uuidString
        let envelope: JSONValue = .object([
            "jsonrpc": .string("2.0"),
            "id": .string(id),
            "method": .string(method),
            "params": .object(params),
        ])
        var request = makeRequest(path: "v1/rpc", method: "POST", body: try envelope.encoded())
        if method == "plugin.install" || method == "plugin.remove" { request.timeoutInterval = 180 }
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw ArgoTransportError.malformedResponse }
        switch http.statusCode {
        case 401, 403: throw ArgoTransportError.unauthorized
        case 200: break
        case let code: throw ArgoTransportError.httpStatus(code)
        }
        return try Self.decodeRpc(T.self, from: data, id: id)
    }

    static func decodeRpc<T: Decodable>(_ type: T.Type, from data: Data, id: String) throws -> T {
        guard let tree = try? JSONDecoder().decode(JSONValue.self, from: data), case .object(let envelope) = tree else {
            throw ArgoTransportError.invalidEnvelope("response is not a JSON object")
        }
        if case .object(let error)? = envelope["error"] {
            throw ArgoRpcError(
                code: error["code"]?.intValue ?? ArgoRpcErrorCode.internalError,
                message: error["message"]?.stringValue ?? "Unknown RPC error"
            )
        }
        guard envelope["jsonrpc"]?.stringValue == "2.0", envelope["id"]?.stringValue == id, let result = envelope["result"] else {
            throw ArgoTransportError.invalidEnvelope("missing jsonrpc/id/result")
        }
        return try JSONDecoder().decode(T.self, from: try result.encoded())
    }

    public func handshake() async throws -> ArgoHandshake {
        try await rpc(ArgoHandshake.self, method: "runtime.handshake")
    }

    public func events(fromSeq: Int) -> AsyncThrowingStream<ArgoStreamEvent, Error> {
        var streamRequest = makeRequest(path: "v1/rpc/events?fromSeq=\(max(0, fromSeq))")
        // The stream is long-lived; liveness comes from the store's heartbeat, not from the request timeout.
        streamRequest.timeoutInterval = 24 * 60 * 60
        let request = streamRequest
        return AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    let (bytes, response) = try await session.bytes(for: request)
                    if let http = response as? HTTPURLResponse, http.statusCode == 401 || http.statusCode == 403 {
                        throw ArgoTransportError.unauthorized
                    }
                    guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
                        throw ArgoTransportError.httpStatus((response as? HTTPURLResponse)?.statusCode ?? -1)
                    }
                    var parser = SseParser()
                    var splitter = ByteLineSplitter()
                    // Read bytes, not `.lines`: AsyncLineSequence swallows the blank line that ends every SSE frame.
                    for try await byte in bytes {
                        if Task.isCancelled {
                            continuation.finish()
                            return
                        }
                        guard let line = splitter.feed(byte) else { continue }
                        if let message = parser.feed(line), let event = ArgoEventDecoder.decode(message) {
                            continuation.yield(event)
                        }
                    }
                    continuation.finish(throwing: ArgoTransportError.network("Event stream closed by node"))
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    public func getTicket(ticketId: String, language: AppLanguage) async throws -> MobileDelivery {
        try await rpc(MobileDelivery.self, method: "ticket.get", params: [
            "ticketId": .string(ticketId),
            "language": .string(language.rawValue),
        ])
    }

    public func reconcileSession(argoSessionId: String) async throws -> ArgoReconcileResult {
        try await rpc(ArgoReconcileResult.self, method: "session.reconcile", params: ["argoSessionId": .string(argoSessionId)])
    }

    public func listSessions(spaceId: String) async throws -> [ArgoSessionSummary] {
        struct ListResult: Decodable { let sessions: [ArgoSessionSummary] }
        return try await rpc(ListResult.self, method: "session.list", params: ["spaceId": .string(spaceId)]).sessions
    }

    public func resolveApproval(id: String, decision: ArgoApprovalDecision) async throws -> ArgoApprovalResolution {
        try await rpc(ArgoApprovalResolution.self, method: "approval.resolve", params: [
            "approvalId": .string(id),
            "decision": .string(decision.rawValue),
        ])
    }

    public func installPlugin(name: String) async throws -> ArgoPluginView {
        struct Inspection: Decodable { let status: String; let official: Bool }
        let check = try await rpc(Inspection.self, method: "plugin.inspect", params: ["name": .string(name)])
        guard check.status == "accepted", check.official else { throw ArgoTransportError.malformedResponse }
        let result = try await rpc(Change.self, method: "plugin.install", params: [
            "name": .string(name), "requestId": .string(UUID().uuidString),
        ])
        guard result.ok, result.application == "applied" else { throw ArgoTransportError.malformedResponse }
        guard let item = try await listPlugins().first(where: { $0.name == name && $0.installed == true })
            else { throw ArgoTransportError.malformedResponse }
        return item
    }

    private struct Change: Decodable { let ok: Bool; let application: String }

    public func removePlugin(name: String) async throws -> String {
        let result = try await rpc(Change.self, method: "plugin.remove", params: ["name": .string(name)])
        guard result.ok, result.application == "applied",
              try await !listPlugins().contains(where: { $0.name == name && $0.installed == true }) else {
            throw ArgoTransportError.malformedResponse
        }
        return name
    }

    public func listPlugins() async throws -> [ArgoPluginView] {
        struct ListResult: Decodable { let bundles: [ArgoPluginView] }
        return try await rpc(ListResult.self, method: "plugin.list").bundles
    }
}

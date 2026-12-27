import Foundation

// MARK: - Error Codes (mirror `runtime/src/protocol.ts` ARGO_RPC_ERROR_CODES; never branch on message text)

public enum ArgoRpcErrorCode {
    public static let invalidRequest = -32600
    public static let methodNotFound = -32601
    public static let invalidParams = -32602
    public static let internalError = -32603
    public static let sessionBusy = -32001
    public static let notFound = -32010
}

/// A JSON-RPC 2.0 `error` body returned by `argo-host-node`.
public struct ArgoRpcError: Error, Equatable, Sendable, LocalizedError {
    public let code: Int
    public let message: String

    public init(code: Int, message: String) {
        self.code = code
        self.message = message
    }

    /// The node does not implement the method at all (e.g. `plugin.install` before `dsh_plugins` ships).
    public var isMethodNotFound: Bool { code == ArgoRpcErrorCode.methodNotFound }

    public var isInvalidParams: Bool { code == ArgoRpcErrorCode.invalidParams }

    public var isNotFound: Bool { code == ArgoRpcErrorCode.notFound }

    public var errorDescription: String? { "RPC \(code): \(message)" }
}

/// Transport-level failures: HTTP status, network, or a malformed JSON-RPC envelope.
public enum ArgoTransportError: Error, Equatable, Sendable, LocalizedError {
    /// HTTP 401/403 from the node: the saved token was rejected.
    case unauthorized
    case httpStatus(Int)
    case invalidEnvelope(String)
    case malformedResponse
    case network(String)

    public var errorDescription: String? {
        switch self {
        case .unauthorized: return "Node rejected the access token (HTTP 401/403)"
        case .httpStatus(let code): return "Node returned HTTP \(code)"
        case .invalidEnvelope(let detail): return "Invalid JSON-RPC envelope: \(detail)"
        case .malformedResponse: return "Node returned a malformed response"
        case .network(let detail): return detail
        }
    }
}

// MARK: - Remote Node Endpoint Validation

public enum ArgoNodeEndpointError: Error, Equatable, Sendable {
    case empty
    case unsupportedScheme(String?)
    /// `http://` is only tolerated for loopback (simulator / local dev); remote nodes must use HTTPS.
    case insecureRemoteHost
    case containsUserInfo
    case containsQueryOrFragment

    public var messageKey: String {
        switch self {
        case .empty: return "empty"
        case .unsupportedScheme: return "scheme"
        case .insecureRemoteHost: return "insecure"
        case .containsUserInfo: return "userinfo"
        case .containsQueryOrFragment: return "query"
        }
    }
}

/// A validated `argo-host-node` base URL (no path requirements, trailing slashes trimmed).
public struct ArgoNodeEndpoint: Equatable, Sendable, Hashable {
    public let url: URL

    public static func parse(_ raw: String) -> Result<ArgoNodeEndpoint, ArgoNodeEndpointError> {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return .failure(.empty) }
        guard !trimmed.contains("@") else { return .failure(.containsUserInfo) }
        guard var components = URLComponents(string: trimmed), let scheme = components.scheme?.lowercased() else {
            return .failure(.unsupportedScheme(nil))
        }
        guard scheme == "https" || scheme == "http" else { return .failure(.unsupportedScheme(scheme)) }
        guard components.query == nil, components.fragment == nil else { return .failure(.containsQueryOrFragment) }
        guard let host = components.host, !host.isEmpty,
              let url = components.url, url.host != nil else {
            return .failure(.unsupportedScheme(scheme))
        }
        if scheme == "http" && !isLoopback(host) { return .failure(.insecureRemoteHost) }
        var encodedPath = components.percentEncodedPath
        while encodedPath.hasSuffix("/") { encodedPath.removeLast() }
        components.percentEncodedPath = encodedPath
        guard let normalized = components.url else { return .failure(.unsupportedScheme(scheme)) }
        return .success(ArgoNodeEndpoint(url: normalized))
    }

    public var displayString: String {
        var text = url.absoluteString
        while text.hasSuffix("/") { text.removeLast() }
        return text
    }

    static func isLoopback(_ host: String) -> Bool {
        let lower = host.lowercased()
        if lower == "localhost" || lower == "::1" || lower == "[::1]" { return true }
        let parts = lower.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 4, parts[0] == "127" else { return false }
        return parts.dropFirst().allSatisfy { part in
            UInt8(part).map { String($0) == String(part) } ?? false
        }
    }
}

// MARK: - Handshake, Approvals, Sessions, Plugins (Argo Protocol payloads)

/// `runtime.handshake` result. `latestSeq` is the node's current event-log position and seeds `fromSeq` replay.
public struct ArgoHandshake: Decodable, Equatable, Sendable {
    public let protocolVersion: String
    public let hostProfile: String
    public let dshVersion: String
    public let runtimeMode: String?
    public let capabilities: [String]
    public let latestSeq: Int?

    public init(
        protocolVersion: String = "1.0",
        hostProfile: String = "node",
        dshVersion: String = "",
        runtimeMode: String? = nil,
        capabilities: [String] = [],
        latestSeq: Int? = nil
    ) {
        self.protocolVersion = protocolVersion
        self.hostProfile = hostProfile
        self.dshVersion = dshVersion
        self.runtimeMode = runtimeMode
        self.capabilities = capabilities
        self.latestSeq = latestSeq
    }

    /// True for the only full execution host. `embedded` is the downgraded light demo, never a full DSH runtime.
    public var isFullNode: Bool { hostProfile == "node" }

    /// The node advertises DSH plugin management (see docs/architecture/five-platform-architecture.md §5.1).
    public var declaresPluginManagement: Bool { capabilities.contains("dsh_plugins") }
}

/// Capabilities the mobile workbench needs from a node, resolved once per connection and bound declaratively.
public struct ArgoCapabilitySupport: Equatable, Sendable {
    public let hostProfile: String
    public let capabilities: [String]

    public init(handshake: ArgoHandshake) {
        self.hostProfile = handshake.hostProfile
        self.capabilities = handshake.capabilities
    }

    public var isFullNode: Bool { hostProfile == "node" }
    /// Advisory only: `plugin.install` / `plugin.remove` are authoritative on the RPC result, never on this flag.
    public var declaresPluginManagement: Bool { capabilities.contains("dsh_plugins") }
}

public enum ArgoApprovalDecision: String, Sendable, Equatable {
    case allow
    case deny
}

/// A high-risk operation paused for a person (`approval_request` event payload + stream meta).
public struct ArgoApprovalRequest: Decodable, Equatable, Sendable, Identifiable {
    public let id: String
    public let action: String
    public let target: String?
    public let purpose: String?
    public let risk: String?
    public let ticketId: String?
    public let argoSessionId: String?
    public let runId: String?
    public let workerId: String?

    public init(
        id: String,
        action: String,
        target: String? = nil,
        purpose: String? = nil,
        risk: String? = nil,
        ticketId: String? = nil,
        argoSessionId: String? = nil,
        runId: String? = nil,
        workerId: String? = nil
    ) {
        self.id = id
        self.action = action
        self.target = target
        self.purpose = purpose
        self.risk = risk
        self.ticketId = ticketId
        self.argoSessionId = argoSessionId
        self.runId = runId
        self.workerId = workerId
    }

    enum CodingKeys: String, CodingKey {
        case id, approvalId, action, target, purpose, risk, ticketId, argoSessionId, runId, workerId
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let id = (try? container.decode(String.self, forKey: .id)) ?? (try? container.decode(String.self, forKey: .approvalId))
        guard let id, !id.isEmpty else {
            throw DecodingError.dataCorruptedError(forKey: .id, in: container, debugDescription: "approval_request requires id")
        }
        self.id = id
        action = (try? container.decode(String.self, forKey: .action)) ?? ""
        target = try? container.decode(String.self, forKey: .target)
        purpose = try? container.decode(String.self, forKey: .purpose)
        risk = try? container.decode(String.self, forKey: .risk)
        ticketId = try? container.decode(String.self, forKey: .ticketId)
        argoSessionId = try? container.decode(String.self, forKey: .argoSessionId)
        runId = try? container.decode(String.self, forKey: .runId)
        workerId = try? container.decode(String.self, forKey: .workerId)
    }
}

/// `approval.resolve` result. `ok` is optional because older nodes may omit it; a resolved decision is still required.
public struct ArgoApprovalResolution: Decodable, Equatable, Sendable {
    public let approvalId: String?
    public let decision: String?
    public let ok: Bool?

    public init(approvalId: String?, decision: String?, ok: Bool? = nil) {
        self.approvalId = approvalId
        self.decision = decision
        self.ok = ok
    }
}

/// `session.reconcile` result for one session after a reconnect.
public struct ArgoReconcileResult: Decodable, Equatable, Sendable {
    public let argoSessionId: String?
    public let status: String?
    public let stage: String?
    public let latestSeq: Int?
    public let ticketId: String?

    public init(argoSessionId: String?, status: String?, stage: String? = nil, latestSeq: Int? = nil, ticketId: String? = nil) {
        self.argoSessionId = argoSessionId
        self.status = status
        self.stage = stage
        self.latestSeq = latestSeq
        self.ticketId = ticketId
    }
}

/// One entry of `session.list` (used to re-sync when a node predates `session.reconcile`).
public struct ArgoSessionSummary: Decodable, Equatable, Sendable, Identifiable {
    public var id: String { argoSessionId }
    public let argoSessionId: String
    public let dshSessionId: String?
    public let ticketId: String?
    public let spaceId: String?
    public let title: String?
    public let stage: String?

    public init(argoSessionId: String, dshSessionId: String? = nil, ticketId: String? = nil, spaceId: String? = nil, title: String? = nil, stage: String? = nil) {
        self.argoSessionId = argoSessionId
        self.dshSessionId = dshSessionId
        self.ticketId = ticketId
        self.spaceId = spaceId
        self.title = title
        self.stage = stage
    }
}

/// Bundle metadata from the remote plugin catalog.
/// A result without an identifier is NOT treated as success (no fake success).
public struct ArgoPluginView: Decodable, Equatable, Sendable, Identifiable {
    public var id: String { primaryId }
    public let primaryId: String
    public let name: String
    public let version: String
    public let kind: String?
    public let enabled: Bool?
    public let installable: Bool
    public let installed: Bool?
    public let official: Bool?
    public let removable: Bool?
    public let description: String?

    public init(id: String, name: String, version: String, kind: String? = nil, enabled: Bool? = nil, description: String? = nil) {
        self.primaryId = id
        self.name = name
        self.version = version
        self.kind = kind
        self.enabled = enabled
        self.installable = false
        self.installed = nil
        self.official = nil
        self.removable = nil
        self.description = description
    }

    enum CodingKeys: String, CodingKey { case id, name, version, kind, enabled, description, installed, official, removable, installTarget }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let rawId = (try? container.decode(String.self, forKey: .id)) ?? ""
        let rawName = (try? container.decode(String.self, forKey: .name)) ?? ""
        guard !rawId.isEmpty || !rawName.isEmpty else {
            throw DecodingError.dataCorruptedError(forKey: .id, in: container, debugDescription: "plugin result requires id or name")
        }
        primaryId = rawId.isEmpty ? rawName : rawId
        name = rawName.isEmpty ? rawId : rawName
        version = (try? container.decode(String.self, forKey: .version)) ?? ""
        kind = try? container.decode(String.self, forKey: .kind)
        installable = (try? container.decode([String: String].self, forKey: .installTarget))?["spec"] != nil
        installed = try? container.decode(Bool.self, forKey: .installed)
        official = try? container.decode(Bool.self, forKey: .official)
        removable = try? container.decode(Bool.self, forKey: .removable)
        enabled = try? container.decode(Bool.self, forKey: .enabled)
        description = try? container.decode(String.self, forKey: .description)
    }
}

// MARK: - Results

/// How a reconnect restored state. Surfaced verbatim so the UI never claims `session.reconcile` ran when it did not.
public enum ArgoReconcilePath: Equatable, Sendable {
    case sessionReconcile
    /// The node answered `-32601 METHOD_NOT_FOUND`; re-synced through `session.list` + `ticket.get` instead.
    case ticketFallback
    case nothingToReconcile
}

/// Explicit outcome of `plugin.install` / `plugin.remove`. There is no success case without a real node response.
public enum PluginOperationResult: Equatable, Sendable {
    case installed(ArgoPluginView)
    case removed(name: String, id: String)
    /// The node does not expose plugin management (`-32601`). Nothing changed.
    case capabilityUnavailable(detail: String)
    /// The node rejected the request (`-32602` invalid `{name}`, unknown plugin, build refused, …). Nothing changed.
    case rejected(detail: String)
    /// Offline / unauthorized / malformed answer. Nothing changed.
    case failed(detail: String)

    public var isSuccess: Bool {
        switch self {
        case .installed, .removed: return true
        case .capabilityUnavailable, .rejected, .failed: return false
        }
    }

    public var messageKey: String {
        switch self {
        case .installed: return "installed"
        case .removed: return "removed"
        case .capabilityUnavailable: return "capability"
        case .rejected: return "rejected"
        case .failed: return "failed"
        }
    }
}

/// Explicit outcome of `approval.resolve`.
public enum ApprovalResolutionResult: Equatable, Sendable {
    case resolved(ArgoApprovalResolution)
    case capabilityUnavailable(detail: String)
    case failed(detail: String)

    public var isSuccess: Bool { if case .resolved = self { return true }; return false }
}

// MARK: - Remote Node API

/// Everything the remote workbench needs from an `argo-host-node`. Implemented by `ArgoRuntimeClient`
/// (HTTP + SSE) and by in-memory fakes in tests.
public protocol ArgoNodeApi: ArgoRuntimeTransport, Sendable {
    func handshake() async throws -> ArgoHandshake
    /// Monotonic `seq` event stream replayed from `fromSeq` (`GET /v1/rpc/events?fromSeq=`), then live events.
    func events(fromSeq: Int) -> AsyncThrowingStream<ArgoStreamEvent, Error>
    func getTicket(ticketId: String, language: AppLanguage) async throws -> MobileDelivery
    func reconcileSession(argoSessionId: String) async throws -> ArgoReconcileResult
    func listSessions(spaceId: String) async throws -> [ArgoSessionSummary]
    func resolveApproval(id: String, decision: ArgoApprovalDecision) async throws -> ArgoApprovalResolution
    func installPlugin(name: String) async throws -> ArgoPluginView
    func removePlugin(name: String) async throws -> String
    func listPlugins() async throws -> [ArgoPluginView]
}

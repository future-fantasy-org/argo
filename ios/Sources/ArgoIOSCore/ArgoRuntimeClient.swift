import Foundation

public struct RuntimeHealth: Decodable, Sendable {
    public let ok: Bool
    public let protocolVersion: String?
    public let hostProfile: String?
    public let runtimeMode: String?
    public let runtimeVersion: String?
    public let bundleSource: String?
    public let providerConfigured: Bool?
    public let defaultModel: String?
    public let capabilities: [String]?

    public init(
        ok: Bool,
        protocolVersion: String? = "1.0",
        hostProfile: String? = nil,
        runtimeMode: String? = nil,
        runtimeVersion: String? = nil,
        bundleSource: String? = nil,
        providerConfigured: Bool? = nil,
        defaultModel: String? = nil,
        capabilities: [String]? = nil
    ) {
        self.ok = ok
        self.protocolVersion = protocolVersion
        self.hostProfile = hostProfile
        self.runtimeMode = runtimeMode
        self.runtimeVersion = runtimeVersion
        self.bundleSource = bundleSource
        self.providerConfigured = providerConfigured
        self.defaultModel = defaultModel
        self.capabilities = capabilities
    }
}

public struct ArgoProviderConfigView: Decodable, Sendable {
    public let configured: Bool
    public let baseUrl: String
    public let `protocol`: String
    public let model: String
    public let apiKeySet: Bool
    public let apiKeyMasked: String
    public let availableModels: [String]
    public let source: String
}

public struct ArgoProviderTestResult: Decodable, Sendable {
    public let ok: Bool
    public let status: Int?
    public let latencyMs: Int
    public let resolvedProtocol: String
    public let endpoint: String
    public let models: [String]
    public let error: String?
}

public struct ArgoStarboatAggregate: Decodable, Sendable {
    public let state: String
    public let activeCount: Int
    public let queuedCount: Int
    public let pendingReviewCount: Int
    public let pendingAnswerCount: Int
    public let pendingApprovalCount: Int
    public let blockedCount: Int
}

public struct ArgoPoolSnapshot: Decodable, Sendable {
    public let supervisorId: String
    public let maxWorkers: Int
    public let activeCount: Int
    public let queuedCount: Int
    public let attentionCount: Int
    public let idleCapacity: Int
    public let starboat: ArgoStarboatAggregate
}

private final class NodeSessionDelegate: NSObject, URLSessionTaskDelegate {
    static let transport = URLSession(configuration: .ephemeral, delegate: NodeSessionDelegate(), delegateQueue: nil)
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

/// HTTP + SSE client for a remote `argo-host-node`. Every request carries the saved Bearer token;
/// the token lives in `KeychainSecretStore` and is never logged or echoed.
public struct ArgoRuntimeClient: ArgoRuntimeTransport, Sendable {
    public var mode: RuntimeExecutionMode { .gateway }
    public let baseURL: URL
    private let authToken: String
    public let session: URLSession

    public init(baseURLString: String = "http://127.0.0.1:4310", authToken: String = "", session: URLSession? = nil) {
        let endpoint = try? ArgoNodeEndpoint.parse(baseURLString).get()
        self.baseURL = endpoint?.url ?? URL(string: "about:blank")!
        self.authToken = endpoint == nil ? "" : authToken
        self.session = session ?? NodeSessionDelegate.transport
    }

    func makeRequest(path: String, method: String = "GET", body: Data? = nil) -> URLRequest {
        let url = URL(string: "\(baseURL.absoluteString)/\(path)") ?? baseURL
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.timeoutInterval = 20
        if !authToken.isEmpty {
            req.setValue("Bearer \(authToken)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = body
        }
        return req
    }

    public func probeHealth() async -> RuntimeHealth? {
        do {
            let (data, resp) = try await session.data(for: makeRequest(path: "v1/health"))
            guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { return nil }
            return try JSONDecoder().decode(RuntimeHealth.self, from: data)
        } catch {
            return nil
        }
    }

    public func getProviderConfig() async throws -> ArgoProviderConfigView {
        let (data, resp) = try await session.data(for: makeRequest(path: "v1/config"))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(ArgoProviderConfigView.self, from: data)
    }

    public func saveProviderConfig(baseUrl: String, apiKey: String? = nil, model: String? = nil) async throws -> ArgoProviderConfigView {
        var payload: [String: Any] = ["baseUrl": baseUrl]
        if let apiKey { payload["apiKey"] = apiKey }
        if let model, !model.isEmpty { payload["model"] = model }
        let body = try JSONSerialization.data(withJSONObject: payload)
        let (data, resp) = try await session.data(for: makeRequest(path: "v1/config", method: "PUT", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(ArgoProviderConfigView.self, from: data)
    }

    public func testProviderConfig(baseUrl: String? = nil, apiKey: String? = nil) async throws -> ArgoProviderTestResult {
        var payload: [String: Any] = [:]
        if let baseUrl, !baseUrl.isEmpty { payload["baseUrl"] = baseUrl }
        if let apiKey, !apiKey.isEmpty { payload["apiKey"] = apiKey }
        let body = try JSONSerialization.data(withJSONObject: payload)
        let (data, _) = try await session.data(for: makeRequest(path: "v1/config/test", method: "POST", body: body))
        return try JSONDecoder().decode(ArgoProviderTestResult.self, from: data)
    }

    public func fetchPoolOverview(spaceId: String? = nil) async throws -> ArgoPoolSnapshot {
        let query = spaceId.map { "?spaceId=\($0)" } ?? ""
        let (data, resp) = try await session.data(for: makeRequest(path: "v1/pool/overview\(query)"))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(ArgoPoolSnapshot.self, from: data)
    }

    public func versionInfo() async throws -> RuntimeVersionInfo {
        let health = await probeHealth()
        return RuntimeVersionInfo(
            runtimeVersion: health?.runtimeVersion ?? "gateway",
            dshVersion: "0.3.0-rc.4",
            protocolVersion: health?.protocolVersion ?? "1.0",
            hostProfile: health?.hostProfile ?? "node",
            bundleSource: health?.bundleSource ?? "remote",
            capabilities: health?.capabilities ?? []
        )
    }

    public func fetchScopedGoals(orgId: String, spaceId: String) async throws -> [EnterpriseGoal] {
        struct Resp: Decodable { let goals: [EnterpriseGoal] }
        let path = "v1/agent/goals?orgId=\(orgId)&spaceId=\(spaceId)"
        let (data, resp) = try await session.data(for: makeRequest(path: path))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(Resp.self, from: data).goals
    }

    public func fetchScopedIdeas(orgId: String, spaceId: String, actorId: String) async throws -> [EnterpriseIdea] {
        struct Resp: Decodable { let items: [EnterpriseIdea] }
        let path = "v1/agent/feed?orgId=\(orgId)&spaceId=\(spaceId)&actorId=\(actorId)"
        let (data, resp) = try await session.data(for: makeRequest(path: path))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(Resp.self, from: data).items.filter { $0.kind == "idea" }
    }
}

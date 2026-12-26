import Foundation

public struct RuntimeHealth: Decodable, Sendable {
    public let ok: Bool
    public let runtimeMode: String?
    public let defaultModel: String?
}

public struct ArgoRuntimeClient: Sendable {
    public let baseURL: URL
    public let authToken: String

    public init(baseURLString: String = "http://127.0.0.1:4310", authToken: String = "") {
        self.baseURL = URL(string: baseURLString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))) ?? URL(string: "http://127.0.0.1:4310")!
        self.authToken = authToken
    }

    private func makeRequest(path: String, method: String = "GET", body: Data? = nil) -> URLRequest {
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
            let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/health"))
            guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { return nil }
            return try JSONDecoder().decode(RuntimeHealth.self, from: data)
        } catch {
            return nil
        }
    }

    public func fetchScopedGoals(orgId: String, spaceId: String) async throws -> [EnterpriseGoal] {
        struct Resp: Decodable { let goals: [EnterpriseGoal] }
        let path = "v1/agent/goals?orgId=\(orgId)&spaceId=\(spaceId)"
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: path))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(Resp.self, from: data).goals
    }

    public func fetchScopedIdeas(orgId: String, spaceId: String, actorId: String) async throws -> [EnterpriseIdea] {
        struct Resp: Decodable { let items: [EnterpriseIdea] }
        let path = "v1/agent/feed?orgId=\(orgId)&spaceId=\(spaceId)&actorId=\(actorId)"
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: path))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try JSONDecoder().decode(Resp.self, from: data).items.filter { $0.kind == "idea" }
    }
}

import Foundation

struct MobileDelivery: Decodable {
    let id, stage, responseText, artifactTitle, artifactExt, artifactBody: String
    let outcome: String?
    let pending, signedOff: Bool
    let allowedActions, stepSummary: [String]
    let boatState: String
}

extension ArgoRuntimeClient {
    private func request<T: Decodable>(_ type: T.Type, _ suffix: String, body: Data? = nil) async throws -> T {
        let req = makeRequest(path: "v1/superagent/tickets" + suffix, method: body == nil ? "GET" : "POST", body: body)
        let (data, response) = try await URLSession.shared.data(for: req)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(type, from: data)
    }

    func start(_ run: AgentRunItem, docs: [EnterpriseDoc], language: AppLanguage) async throws -> String {
        struct Ticket: Decodable { let id: String }
        struct Created: Decodable { let ticket: Ticket }
        let payload: [String: Any] = [
            "spaceId": run.spaceId, "actorId": run.actorId, "prompt": run.prompt, "language": language.rawValue,
            "docs": docs.map { ["id": $0.id, "name": $0.name, "version": $0.version, "body": $0.body] as [String: Any] }
        ]
        let result = try await request(Created.self, "", body: JSONSerialization.data(withJSONObject: payload))
        guard result.ticket.id.range(of: "^[A-Za-z0-9_-]+$", options: .regularExpression) != nil else {
            throw URLError(.cannotParseResponse)
        }
        return result.ticket.id
    }

    func delivery(_ id: String, approve: Bool = false) async throws -> MobileDelivery {
        if approve {
            struct Receipt: Decodable { let id: String }
            _ = try await request(Receipt.self, "/\(id)/approve", body: Data("{}".utf8))
        }
        let view = try await request(MobileDelivery.self, "/\(id)?view=mobile")
        guard view.id == id, !approve || view.signedOff else { throw URLError(.badServerResponse) }
        return view
    }
}

extension ArgoMobileStore {
    func follow(_ run: AgentRunItem, docs: [EnterpriseDoc], approve: Bool = false) {
        let endpoint = runtimeEndpoint
        let client = ArgoRuntimeClient(baseURLString: endpoint)
        Task {
            do {
                let id: String
                if approve {
                    guard let ticket = run.ticketID, run.runtimeURL == endpoint else { throw URLError(.badURL) }
                    id = ticket
                } else {
                    id = try await client.start(run, docs: docs, language: language)
                }
                for _ in 0..<180 {
                    let view = try await client.delivery(id, approve: approve)
                    guard let index = runs.firstIndex(where: { $0.id == run.id }) else { return }
                    var updated = run
                    updated.ticketID = id
                    updated.runtimeURL = endpoint
                    updated.stage = view.stage
                    updated.outcome = view.outcome
                    updated.responseText = view.responseText
                    updated.stepSummary = view.stepSummary
                    updated.allowedActions = view.allowedActions
                    updated.signedOff = view.signedOff
                    updated.boatState = view.boatState
                    if view.allowedActions.contains("open_canvas") {
                        updated.artifactTitle = view.artifactTitle
                        updated.artifactBody = view.artifactBody
                        updated.artifactExt = view.artifactExt
                    }
                    runs[index] = updated
                    if !view.pending { return }
                    try await Task.sleep(for: .seconds(1))
                }
                throw URLError(.timedOut)
            } catch {
                guard let index = runs.firstIndex(where: { $0.id == run.id }) else { return }
                if approve {
                    runs[index].responseText = run.responseText + "\n签收未确认，请检查运行时连接。"
                } else {
                    runs[index].stage = "blocked"
                    runs[index].boatState = "NeedsAttention"
                    runs[index].responseText = "未收到 DSH 执行结果，请检查运行时地址和版本。"
                }
            }
        }
    }
}

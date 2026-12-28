import Foundation

extension ArgoRuntimeClient {
    private func request<T: Decodable>(_ type: T.Type, _ suffix: String, body: Data? = nil) async throws -> T {
        let req = makeRequest(path: "v1/superagent/tickets" + suffix, method: body == nil ? "GET" : "POST", body: body)
        let (data, response) = try await session.data(for: req)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(type, from: data)
    }

    public func startDelivery(run: AgentRunItem, docs: [EnterpriseDoc], language: AppLanguage) async throws -> String {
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

    public func fetchDelivery(ticketId: String, language: AppLanguage) async throws -> MobileDelivery {
        let view = try await request(MobileDelivery.self, "/\(ticketId)?view=mobile")
        guard view.id == ticketId else { throw URLError(.badServerResponse) }
        return view
    }

    public func approveDelivery(ticketId: String, language: AppLanguage) async throws -> MobileDelivery {
        struct Receipt: Decodable { let id: String }
        _ = try await request(Receipt.self, "/\(ticketId)/approve", body: Data("{}".utf8))
        let view = try await request(MobileDelivery.self, "/\(ticketId)?view=mobile")
        guard view.id == ticketId, view.signedOff else { throw URLError(.badServerResponse) }
        return view
    }
}

extension ArgoMobileStore {
    func follow(_ run: AgentRunItem, docs: [EnterpriseDoc], approve: Bool = false) {
        guard runtimeMode == .embedded || runtimeConnected else { return }
        let transport = activeTransport
        let routeKey = transport.mode == .embedded ? "embedded://local" : runtimeEndpoint
        let lang = language
        Task {
            do {
                let id: String
                if approve {
                    guard let ticket = run.ticketID, run.runtimeURL == routeKey else { throw URLError(.badURL) }
                    id = ticket
                } else {
                    id = try await transport.startDelivery(run: run, docs: docs, language: lang)
                }
                for attempt in 0..<180 {
                    guard transport.mode == runtimeMode, transport.mode == .embedded || runtimeEndpoint == routeKey else { return }
                    let view: MobileDelivery
                    do {
                        view = approve
                            ? try await transport.approveDelivery(ticketId: id, language: lang)
                            : try await transport.fetchDelivery(ticketId: id, language: lang)
                    } catch let error as URLError where !approve && transport.mode == .gateway && attempt < 179 &&
                        [.networkConnectionLost, .timedOut, .notConnectedToInternet, .cannotConnectToHost].contains(error.code) {
                        try await Task.sleep(for: .seconds(2))
                        continue
                    }
                    guard let index = runs.firstIndex(where: { $0.id == run.id }) else { return }
                    var updated = run
                    updated.ticketID = id
                    updated.runtimeURL = routeKey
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
                    if approve || !view.pending { return }
                    try await Task.sleep(for: .seconds(1))
                }
                throw URLError(.timedOut)
            } catch {
                guard let index = runs.firstIndex(where: { $0.id == run.id }) else { return }
                let detail = error.localizedDescription
                if approve {
                    runs[index].responseText = run.responseText + "\n签收未确认：\(detail)"
                } else {
                    runs[index].stage = "blocked"
                    runs[index].boatState = "NeedsAttention"
                    runs[index].responseText = transport.mode == .embedded
                        ? "端内运行时未完成执行：\(detail)（请在设置中确认已填写 Base URL 与 API Key）"
                        : "未收到 DSH 执行结果，请检查运行时地址和版本。"
                }
            }
        }
    }
}

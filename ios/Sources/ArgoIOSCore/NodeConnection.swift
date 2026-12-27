import Foundation

private struct PendingRequests: Decodable {
    let approvals: [ArgoApprovalRequest]
}

extension ArgoMobileStore {
    var nodeClient: ArgoRuntimeClient {
        ArgoRuntimeClient(baseURLString: runtimeEndpoint, authToken: nodeSecrets.getSecret(key: runtimeEndpoint) ?? "")
    }

    public func connectNode(token: String) async {
        let input = runtimeEndpoint
        guard let endpoint = try? ArgoNodeEndpoint.parse(input).get() else {
            providerStatus = language.t("请填写安全的 HTTPS 节点地址", "Enter a secure HTTPS node URL")
            return
        }
        let address = endpoint.displayString
        let secret = token.isEmpty ? nodeSecrets.getSecret(key: address) ?? "" : token
        let client = ArgoRuntimeClient(baseURLString: address, authToken: secret)
        guard !secret.isEmpty, let hello = try? await client.handshake(), hello.isFullNode,
              hello.protocolVersion.hasPrefix("1."), input == runtimeEndpoint, runtimeMode == .gateway else {
            if input == runtimeEndpoint { providerStatus = language.t("连接失败，请检查节点与令牌", "Check the node and token") }
            return
        }
        if !token.isEmpty { nodeSecrets.setSecret(key: address, value: secret) }
        guard nodeSecrets.getSecret(key: address) == secret else {
            providerStatus = language.t("无法保存凭据", "Credential storage unavailable")
            return
        }
        runtimeEndpoint = address
        UserDefaults.standard.set(address, forKey: "argo.lastNode")
        runtimeCapabilities = hello.capabilities
        runtimeVersionLabel = hello.dshVersion
        runtimeBundleSource = "argo-host-node"
        runtimeConnected = true
        providerStatus = language.t("已连接远程节点", "Remote node connected")
        nodeStream = Task { [weak self] in
            var cursor = hello.latestSeq ?? 0
            while !Task.isCancelled {
                do {
                    let current = try await client.handshake()
                    cursor = min(cursor, current.latestSeq ?? cursor)
                    try Task.checkCancellation()
                    if let sessions = try? await client.listSessions(spaceId: self?.activeSpaceId ?? "local") {
                        for session in sessions where self?.runs.contains(where: { $0.runtimeURL == address && $0.ticketID == session.ticketId }) == true {
                            try Task.checkCancellation()
                            _ = try? await client.reconcileSession(argoSessionId: session.argoSessionId)
                        }
                    }
                    await self?.refreshApprovals(client)
                    try Task.checkCancellation()
                    self?.runtimeConnected = true
                    for try await event in client.events(fromSeq: cursor) {
                        try Task.checkCancellation()
                        guard event.seq > cursor else { continue }
                        cursor = event.seq
                        if event.type == "approval_request" || event.payload?.objectValue?["approvalId"] != nil {
                            await self?.refreshApprovals(client)
                        }
                    }
                } catch {
                    if Task.isCancelled { return }
                    self?.runtimeConnected = false
                    try? await Task.sleep(for: .seconds(3))
                }
            }
        }
    }

    private func refreshApprovals(_ client: ArgoRuntimeClient) async {
        let list = try? await client.rpc(PendingRequests.self, method: "approval.list")
        guard !Task.isCancelled, client.baseURL.absoluteString == runtimeEndpoint, runtimeMode == .gateway else { return }
        pendingRequests = list?.approvals ?? []
    }

    public func decide(_ request: ArgoApprovalRequest, _ decision: ArgoApprovalDecision) async {
        guard runtimeConnected, runtimeMode == .gateway, pendingRequests.contains(request) else { return }
        let client = nodeClient
        let result = try? await client.resolveApproval(id: request.id, decision: decision)
        if result?.ok != true { providerStatus = language.t("审批未确认", "Decision unconfirmed") }
        await refreshApprovals(client)
    }

    public func updateCatalog(_ item: ArgoPluginView? = nil) async {
        guard runtimeMode == .gateway, runtimeConnected, runtimeCapabilities.contains("dsh_plugins") else { return }
        let client = nodeClient
        do {
            if let item {
                guard bundles.contains(item) else { return }
                if item.removable == true { _ = try await client.removePlugin(name: item.name) }
                else if item.official == true && item.installed == false { _ = try await client.installPlugin(name: item.name) }
            }
            let list = try await client.listPlugins()
            guard client.baseURL.absoluteString == runtimeEndpoint, runtimeMode == .gateway else { return }
            bundles = list.filter { $0.removable == true || ($0.official == true && $0.installable && $0.installed == false) }
        } catch {
            providerStatus = language.t("插件操作未确认，请刷新目录", "Plugin change unconfirmed. Refresh the catalog.")
        }
    }

    public func forgetNode() {
        nodeSecrets.deleteSecret(key: runtimeEndpoint)
        UserDefaults.standard.removeObject(forKey: "argo.lastNode")
        runtimeEndpoint = ""
    }

    func resetConnection() {
        bundles = []
        nodeStream?.cancel()
        nodeStream = nil
        pendingRequests = []
        runtimeConnected = false
        runtimeCapabilities = []
        runtimeVersionLabel = ""
        poolSummary = ""
        providerStatus = ""
        llmApiKey = ""
    }
}

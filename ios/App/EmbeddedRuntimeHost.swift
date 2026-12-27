import Foundation
import WebKit
import ArgoIOSCore

/// On-device standalone Argo runtime host (`@futurefantasy/argo-host-embedded`, Route A).
///
/// Runs `argo-embedded.js` inside a `0x0` Headless `WKWebView` using system JavaScript JIT,
/// bridging `kv`, Keychain `secrets` (kernel-only), sandboxed `Documents/argo/` `fs`, and
/// CORS-free `URLSession` `fetch` (with `caller` tagging) over `WKScriptMessageHandlerWithReply`.
@MainActor
final class EmbeddedRuntimeHost: NSObject, ArgoRuntimeTransport, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    nonisolated let mode: RuntimeExecutionMode = .embedded

    static let shared = EmbeddedRuntimeHost()

    private let resolver: RuntimeBundleResolver
    private let secrets = KeychainSecretStore()
    private let kvDefaults = UserDefaults.standard
    private let kvPrefix = "argo.embedded.kv."
    private let dataRootURL: URL
    private let pluginsRootURL: URL

    private var webView: WKWebView?
    private var bootTask: Task<Void, Error>?
    private var navContinuation: CheckedContinuation<Void, Error>?
    private var rpcIdCounter = 0
    private var activeResolution: RuntimeBundleResolution?

    private struct EmbeddedTicketState {
        let id: String
        var argoSessionId: String
        var stage: String
        var outcome: String?
        var pending: Bool
        var signedOff: Bool
        var responseText: String
        var stepSummary: [String]
        var artifactTitle: String
        var artifactExt: String
        var artifactBody: String
        var boatState: String
    }

    private var tickets: [String: EmbeddedTicketState] = [:]

    override init() {
        let fm = FileManager.default
        let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? fm.temporaryDirectory
        let docs = fm.urls(for: .documentDirectory, in: .userDomainMask).first
            ?? fm.temporaryDirectory

        self.dataRootURL = docs.appendingPathComponent("argo", isDirectory: true)
        self.pluginsRootURL = dataRootURL.appendingPathComponent("plugins", isDirectory: true)
        let runtimeRoot = appSupport.appendingPathComponent("argo/runtime", isDirectory: true)
        let bundled = Bundle.main.url(forResource: "argo-embedded", withExtension: "js")
        self.resolver = RuntimeBundleResolver(runtimeRootURL: runtimeRoot, bundledFallbackURL: bundled)
        super.init()
    }

    // MARK: - Lifecycle & Two-Tier Bundle Boot with Auto-Rollback

    func ensureBooted() async throws {
        if let existing = bootTask {
            try await existing.value
            return
        }
        let task = Task<Void, Error> { @MainActor [weak self] in
            guard let self else { return }
            try await self.bootWithRollback()
        }
        self.bootTask = task
        do {
            try await task.value
        } catch {
            self.bootTask = nil
            throw error
        }
    }

    private func bootWithRollback() async throws {
        try FileManager.default.createDirectory(at: dataRootURL, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: pluginsRootURL, withIntermediateDirectories: true)

        var resolution = try resolver.resolve()
        do {
            try await startWebView(with: resolution)
            let _: [String: Any] = try await callRpcRaw(method: "runtime.handshake", params: [:])
            self.activeResolution = resolution
        } catch {
            if resolution.source != .bundled {
                resolution = try resolver.rollback()
                try await startWebView(with: resolution)
                let _: [String: Any] = try await callRpcRaw(method: "runtime.handshake", params: [:])
                self.activeResolution = resolution
            } else {
                throw error
            }
        }
    }

    private func startWebView(with resolution: RuntimeBundleResolution) async throws {
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "argoBridge")
        webView = nil

        let bundleSource = try String(contentsOf: resolution.bundleURL, encoding: .utf8)
        let config = WKWebViewConfiguration()
        let ucc = WKUserContentController()
        ucc.addScriptMessageHandler(self, contentWorld: .page, name: "argoBridge")
        ucc.addUserScript(WKUserScript(source: bundleSource, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        ucc.addUserScript(WKUserScript(source: Self.bootstrapScript(
            dataDir: dataRootURL.path,
            pluginsDir: pluginsRootURL.path,
            runtimeVersion: resolution.runtimeVersion,
            bundleSource: resolution.source.rawValue,
            sha256: resolution.sha256
        ), injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        config.userContentController = ucc

        let wv = WKWebView(frame: .zero, configuration: config)
        wv.navigationDelegate = self
        self.webView = wv

        try await withCheckedThrowingContinuation { (cont: CheckedContinuation<Void, Error>) in
            self.navContinuation = cont
            wv.loadHTMLString("<!doctype html><html><head><meta charset='utf-8'></head><body></body></html>", baseURL: nil)
        }
    }

    nonisolated func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        Task { @MainActor [weak self] in
            self?.navContinuation?.resume()
            self?.navContinuation = nil
        }
    }

    nonisolated func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        Task { @MainActor [weak self] in
            self?.navContinuation?.resume(throwing: error)
            self?.navContinuation = nil
        }
    }

    // MARK: - WKScriptMessageHandlerWithReply (Native HostAdapter Bridge)

    nonisolated func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) async -> (Any?, String?) {
        guard let body = message.body as? [String: Any],
              let op = body["op"] as? String else {
            return (nil, "Invalid bridge payload")
        }
        return await handleBridgeCall(op: op, payload: body)
    }

    private func handleBridgeCall(op: String, payload: [String: Any]) async -> (Any?, String?) {
        let caller = RuntimeCallerTag(rawValue: (payload["caller"] as? String) ?? "kernel")

        switch op {
        case "kv.get":
            guard let key = payload["key"] as? String else { return (nil, "Missing key") }
            return (kvDefaults.string(forKey: kvPrefix + key) ?? NSNull(), nil)
        case "kv.set":
            guard let key = payload["key"] as? String, let val = payload["value"] as? String else { return (nil, "Missing kv params") }
            kvDefaults.set(val, forKey: kvPrefix + key)
            return (true, nil)
        case "kv.delete":
            guard let key = payload["key"] as? String else { return (nil, "Missing key") }
            kvDefaults.removeObject(forKey: kvPrefix + key)
            return (true, nil)

        case "secret.get":
            guard caller.isKernel else { return (nil, "Forbidden: plugins cannot access kernel secrets") }
            guard let key = payload["key"] as? String else { return (nil, "Missing key") }
            return (secrets.getSecret(key: key, caller: caller) ?? NSNull(), nil)
        case "secret.set":
            guard caller.isKernel else { return (nil, "Forbidden: plugins cannot modify kernel secrets") }
            guard let key = payload["key"] as? String, let val = payload["value"] as? String else { return (nil, "Missing secret params") }
            secrets.setSecret(key: key, value: val, caller: caller)
            return (true, nil)
        case "secret.delete":
            guard caller.isKernel else { return (nil, "Forbidden: plugins cannot delete kernel secrets") }
            guard let key = payload["key"] as? String else { return (nil, "Missing key") }
            secrets.deleteSecret(key: key, caller: caller)
            return (true, nil)

        case "fs.exists":
            guard let path = payload["path"] as? String, isSafePath(path) else { return (false, nil) }
            return (FileManager.default.fileExists(atPath: path), nil)
        case "fs.mkdir":
            guard let path = payload["path"] as? String, isSafePath(path) else { return (nil, "Path outside sandbox") }
            do {
                try FileManager.default.createDirectory(atPath: path, withIntermediateDirectories: true)
                return (true, nil)
            } catch {
                return (nil, error.localizedDescription)
            }
        case "fs.readText":
            guard let path = payload["path"] as? String, isSafePath(path) else { return (nil, "Path outside sandbox") }
            do {
                return (try String(contentsOfFile: path, encoding: .utf8), nil)
            } catch {
                return (nil, error.localizedDescription)
            }
        case "fs.writeText":
            guard let path = payload["path"] as? String, let content = payload["content"] as? String, isSafePath(path) else {
                return (nil, "Invalid fs.writeText params")
            }
            do {
                let url = URL(fileURLWithPath: path)
                try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
                try content.write(to: url, atomically: true, encoding: .utf8)
                return (true, nil)
            } catch {
                return (nil, error.localizedDescription)
            }
        case "fs.listDir":
            guard let path = payload["path"] as? String, isSafePath(path) else { return ([], nil) }
            let fm = FileManager.default
            guard let names = try? fm.contentsOfDirectory(atPath: path) else { return ([], nil) }
            let iso = ISO8601DateFormatter()
            let entries: [[String: Any]] = names.map { name in
                let full = (path as NSString).appendingPathComponent(name)
                var isDir: ObjCBool = false
                fm.fileExists(atPath: full, isDirectory: &isDir)
                let attrs = try? fm.attributesOfItem(atPath: full)
                let size = (attrs?[.size] as? NSNumber)?.intValue ?? 0
                let mod = (attrs?[.modificationDate] as? Date) ?? Date()
                return [
                    "name": name,
                    "isDir": isDir.boolValue,
                    "sizeBytes": size,
                    "updatedAt": iso.string(from: mod)
                ]
            }
            return (entries, nil)

        case "fetch":
            guard let urlStr = payload["url"] as? String, let url = URL(string: urlStr) else {
                return (nil, "Invalid fetch URL")
            }
            var req = URLRequest(url: url)
            req.httpMethod = (payload["method"] as? String) ?? "GET"
            req.timeoutInterval = 90
            if let headers = payload["headers"] as? [String: String] {
                for (k, v) in headers { req.setValue(v, forHTTPHeaderField: k) }
            }
            if let bodyStr = payload["body"] as? String {
                req.httpBody = Data(bodyStr.utf8)
            }
            do {
                let (data, resp) = try await URLSession.shared.data(for: req)
                let http = resp as? HTTPURLResponse
                var respHeaders: [String: String] = [:]
                if let all = http?.allHeaderFields {
                    for (k, v) in all { respHeaders[String(describing: k)] = String(describing: v) }
                }
                let text = String(data: data, encoding: .utf8) ?? ""
                return ([
                    "status": http?.statusCode ?? 200,
                    "headers": respHeaders,
                    "body": text
                ] as [String: Any], nil)
            } catch {
                return (nil, error.localizedDescription)
            }

        default:
            return (nil, "Unsupported bridge op: \(op)")
        }
    }

    private func isSafePath(_ path: String) -> Bool {
        let standardized = URL(fileURLWithPath: path).standardizedFileURL.path
        let root = dataRootURL.standardizedFileURL.path
        return standardized == root || standardized.hasPrefix(root + "/")
    }

    // MARK: - JSON-RPC 2.0 Invocation into Headless WKWebView

    private func callRpcRaw(method: String, params: [String: Any]) async throws -> [String: Any] {
        guard let wv = webView else { throw URLError(.cannotConnectToHost) }
        rpcIdCounter += 1
        let reqObj: [String: Any] = [
            "jsonrpc": "2.0",
            "id": rpcIdCounter,
            "method": method,
            "params": params
        ]
        let reqData = try JSONSerialization.data(withJSONObject: reqObj)
        let reqJson = String(data: reqData, encoding: .utf8) ?? "{}"
        let result = try await wv.callAsyncJavaScript(
            "return await globalThis.__argoDispatch(reqJson);",
            arguments: ["reqJson": reqJson],
            in: nil,
            contentWorld: .page
        )
        guard let respStr = result as? String,
              let respData = respStr.data(using: .utf8),
              let respObj = try JSONSerialization.jsonObject(with: respData) as? [String: Any] else {
            throw URLError(.cannotParseResponse)
        }
        if let err = respObj["error"] as? [String: Any], let msg = err["message"] as? String {
            throw NSError(domain: "ArgoEmbeddedRpc", code: (err["code"] as? Int) ?? -32603, userInfo: [NSLocalizedDescriptionKey: msg])
        }
        return (respObj["result"] as? [String: Any]) ?? [:]
    }

    private func callRpc<T: Decodable>(_ type: T.Type, method: String, params: [String: Any] = [:]) async throws -> T {
        try await ensureBooted()
        let dict = try await callRpcRaw(method: method, params: params)
        let data = try JSONSerialization.data(withJSONObject: dict)
        return try JSONDecoder().decode(T.self, from: data)
    }

    // MARK: - ArgoRuntimeTransport Conformance

    func probeHealth() async -> RuntimeHealth? {
        try? await callRpc(RuntimeHealth.self, method: "runtime.health")
    }

    func versionInfo() async throws -> RuntimeVersionInfo {
        try await callRpc(RuntimeVersionInfo.self, method: "runtime.version")
    }

    func getProviderConfig() async throws -> ArgoProviderConfigView {
        try await callRpc(ArgoProviderConfigView.self, method: "runtime.config.get")
    }

    func saveProviderConfig(baseUrl: String, apiKey: String?, model: String?) async throws -> ArgoProviderConfigView {
        var params: [String: Any] = ["baseUrl": baseUrl]
        if let apiKey { params["apiKey"] = apiKey }
        if let model, !model.isEmpty { params["model"] = model }
        return try await callRpc(ArgoProviderConfigView.self, method: "runtime.config.set", params: params)
    }

    func testProviderConfig(baseUrl: String?, apiKey: String?) async throws -> ArgoProviderTestResult {
        var params: [String: Any] = [:]
        if let baseUrl, !baseUrl.isEmpty { params["baseUrl"] = baseUrl }
        if let apiKey, !apiKey.isEmpty { params["apiKey"] = apiKey }
        return try await callRpc(ArgoProviderTestResult.self, method: "runtime.config.test", params: params)
    }

    func fetchPoolOverview(spaceId: String?) async throws -> ArgoPoolSnapshot {
        var params: [String: Any] = [:]
        if let spaceId { params["spaceId"] = spaceId }
        return try await callRpc(ArgoPoolSnapshot.self, method: "pool.overview", params: params)
    }

    func listPlugins() async throws -> [RuntimePluginRecord] {
        struct Resp: Decodable { let plugins: [RuntimePluginRecord] }
        return try await callRpc(Resp.self, method: "plugin.list").plugins
    }

    func listMcpServers() async throws -> [RuntimeMcpServerRecord] {
        struct Resp: Decodable { let servers: [RuntimeMcpServerRecord] }
        return try await callRpc(Resp.self, method: "mcp.list").servers
    }

    func startDelivery(run: AgentRunItem, docs: [EnterpriseDoc], language: AppLanguage) async throws -> String {
        try await ensureBooted()
        let ticketId = "EMB-\(UUID().uuidString.prefix(8).uppercased())"
        tickets[ticketId] = EmbeddedTicketState(
            id: ticketId,
            argoSessionId: "",
            stage: "working",
            outcome: nil,
            pending: true,
            signedOff: false,
            responseText: language.t("端内运行时正在处理…", "On-device runtime is working…"),
            stepSummary: [language.t("已启动端内独立 DSH 运行时", "Started on-device standalone runtime")],
            artifactTitle: "",
            artifactExt: "",
            artifactBody: "",
            boatState: "Working"
        )

        var fullPrompt = run.prompt
        if !docs.isEmpty {
            let refs = docs.map { "- \($0.name) (v\($0.version)): \($0.body)" }.joined(separator: "\n")
            fullPrompt += "\n\nAuthorized reference documents:\n\(refs)"
        }

        Task { @MainActor [weak self] in
            guard let self else { return }
            do {
                let res = try await self.callRpcRaw(method: "run.start", params: [
                    "spaceId": run.spaceId,
                    "actorId": run.actorId,
                    "title": run.title,
                    "prompt": fullPrompt,
                    "role": "worker"
                ])
                let sessionId = (res["argoSessionId"] as? String) ?? ""
                let responseText = (res["response"] as? String) ?? ""
                var artTitle = ""
                var artExt = ""
                var artBody = ""

                if !sessionId.isEmpty {
                    let tree = try? await self.callRpcRaw(method: "workspace.tree", params: ["argoSessionId": sessionId])
                    if let artifacts = tree?["artifacts"] as? [[String: Any]] {
                        let preferred = artifacts.first(where: { ($0["isOutput"] as? Bool) == true }) ?? artifacts.first
                        if let path = preferred?["path"] as? String {
                            let read = try? await self.callRpcRaw(method: "workspace.read", params: [
                                "argoSessionId": sessionId,
                                "path": path
                            ])
                            artTitle = (preferred?["name"] as? String) ?? path
                            artExt = (preferred?["ext"] as? String) ?? "md"
                            artBody = (read?["content"] as? String) ?? ""
                        }
                    }
                }

                self.tickets[ticketId] = EmbeddedTicketState(
                    id: ticketId,
                    argoSessionId: sessionId,
                    stage: "awaiting_review",
                    outcome: nil,
                    pending: false,
                    signedOff: false,
                    responseText: responseText.isEmpty ? language.t("端内执行已完成。", "On-device run completed.") : responseText,
                    stepSummary: [
                        language.t("端内 DSH 运行时已完成处理", "Completed in on-device runtime"),
                        artTitle.isEmpty
                            ? language.t("已生成文字回复", "Generated text response")
                            : language.t("已生成文件 \(artTitle)", "Generated deliverable \(artTitle)")
                    ],
                    artifactTitle: artTitle,
                    artifactExt: artExt,
                    artifactBody: artBody,
                    boatState: "NeedsAttention"
                )
            } catch {
                self.tickets[ticketId] = EmbeddedTicketState(
                    id: ticketId,
                    argoSessionId: "",
                    stage: "blocked",
                    outcome: "failed",
                    pending: false,
                    signedOff: false,
                    responseText: error.localizedDescription,
                    stepSummary: [language.t("端内执行失败", "On-device execution failed")],
                    artifactTitle: "",
                    artifactExt: "",
                    artifactBody: "",
                    boatState: "NeedsAttention"
                )
            }
        }

        return ticketId
    }

    func fetchDelivery(ticketId: String, language: AppLanguage) async throws -> MobileDelivery {
        guard let st = tickets[ticketId] else { throw URLError(.resourceUnavailable) }
        var actions: [String] = []
        if !st.artifactTitle.isEmpty { actions.append("open_canvas") }
        if !st.pending && !st.signedOff && st.stage == "awaiting_review" { actions.append("sign_off") }
        return MobileDelivery(
            id: st.id,
            stage: st.stage,
            responseText: st.responseText,
            artifactTitle: st.artifactTitle,
            artifactExt: st.artifactExt,
            artifactBody: st.artifactBody,
            outcome: st.outcome,
            pending: st.pending,
            signedOff: st.signedOff,
            allowedActions: actions,
            stepSummary: st.stepSummary,
            boatState: st.boatState
        )
    }

    func approveDelivery(ticketId: String, language: AppLanguage) async throws -> MobileDelivery {
        guard var st = tickets[ticketId] else { throw URLError(.resourceUnavailable) }
        st.signedOff = true
        st.stage = "ended"
        st.outcome = "completed"
        st.boatState = "Completed"
        tickets[ticketId] = st
        return try await fetchDelivery(ticketId: ticketId, language: language)
    }

    // MARK: - JS Bridge Bootstrap

    private static func bootstrapScript(
        dataDir: String,
        pluginsDir: String,
        runtimeVersion: String,
        bundleSource: String,
        sha256: String
    ) -> String {
        let esc: (String) -> String = { s in
            let data = (try? JSONSerialization.data(withJSONObject: [s])) ?? Data()
            let arr = String(data: data, encoding: .utf8) ?? "[\"\"]"
            return String(arr.dropFirst().dropLast())
        }
        return """
        (function () {
          const bridge = (op, payload) =>
            window.webkit.messageHandlers.argoBridge.postMessage(Object.assign({ op }, payload || {}));

          const adapter = {
            profile: 'embedded',
            capabilities: ['fs.workspace', 'web.fetch', 'subagent', 'worker_pool', 'byok.config', 'runtime.upgrade', 'plugin.skill', 'plugin.js', 'mcp.http'],
            dataDir: \(esc(dataDir)),
            pluginsDir: \(esc(pluginsDir)),
            runtimeVersion: \(esc(runtimeVersion)),
            bundleSource: \(esc(bundleSource)),
            activeSha256: \(esc(sha256)),
            kv: {
              get: async (key) => { const v = await bridge('kv.get', { key, caller: 'kernel' }); return v === null ? undefined : v; },
              set: async (key, value) => { await bridge('kv.set', { key, value, caller: 'kernel' }); },
              delete: async (key) => { await bridge('kv.delete', { key, caller: 'kernel' }); }
            },
            secrets: {
              getSecret: async (key) => { const v = await bridge('secret.get', { key, caller: 'kernel' }); return v === null ? undefined : v; },
              setSecret: async (key, value) => { await bridge('secret.set', { key, value, caller: 'kernel' }); },
              deleteSecret: async (key) => { await bridge('secret.delete', { key, caller: 'kernel' }); }
            },
            fs: {
              exists: async (path) => Boolean(await bridge('fs.exists', { path, caller: 'kernel' })),
              mkdir: async (path) => { await bridge('fs.mkdir', { path, caller: 'kernel' }); },
              readText: async (path) => String(await bridge('fs.readText', { path, caller: 'kernel' })),
              writeText: async (path, content) => { await bridge('fs.writeText', { path, content, caller: 'kernel' }); },
              listDir: async (path) => (await bridge('fs.listDir', { path, caller: 'kernel' })) || []
            },
            fetch: async (url, init, ctx) => {
              const headers = {};
              if (init && init.headers) {
                if (typeof init.headers.forEach === 'function') {
                  init.headers.forEach((v, k) => { headers[k] = String(v); });
                } else {
                  Object.assign(headers, init.headers);
                }
              }
              const res = await bridge('fetch', {
                url: String(url),
                method: (init && init.method) || 'GET',
                headers,
                body: init && init.body ? String(init.body) : undefined,
                caller: (ctx && ctx.caller) || 'kernel'
              });
              return new Response(res.body || '', { status: res.status || 200, headers: res.headers || {} });
            },
            env: {}
          };

          const rt = globalThis.ArgoEmbeddedRuntime.createRuntime(adapter, { maxWorkers: 3 });
          globalThis.__argoRuntime = rt;
          globalThis.__argoDispatch = async (reqJson) => {
            const req = JSON.parse(reqJson);
            const resp = await rt.handleRpc(req);
            return JSON.stringify(resp);
          };
        })();
        """
    }
}

import Foundation

public enum RuntimeExecutionMode: String, Codable, CaseIterable, Sendable {
    case embedded
    case gateway

    public func label(_ lang: AppLanguage) -> String {
        switch self {
        case .embedded: return lang.t("端内独立运行（无需网关）", "On-device standalone")
        case .gateway: return lang.t("外部 DSH 网关", "External DSH gateway")
        }
    }
}

public enum RuntimeCallerTag: Equatable, Sendable {
    case kernel
    case plugin(String)

    public var rawValue: String {
        switch self {
        case .kernel: return "kernel"
        case .plugin(let id): return "plugin:\(id)"
        }
    }

    public init(rawValue: String) {
        if rawValue.hasPrefix("plugin:") {
            self = .plugin(String(rawValue.dropFirst("plugin:".count)))
        } else {
            self = .kernel
        }
    }

    public var isKernel: Bool {
        if case .kernel = self { return true }
        return false
    }
}

public struct RuntimeVersionInfo: Codable, Sendable, Equatable {
    public let runtimeVersion: String
    public let dshVersion: String
    public let protocolVersion: String
    public let hostProfile: String
    public let bundleSource: String
    public let activeSha256: String?
    public let capabilities: [String]

    public init(
        runtimeVersion: String,
        dshVersion: String,
        protocolVersion: String,
        hostProfile: String,
        bundleSource: String,
        activeSha256: String? = nil,
        capabilities: [String] = []
    ) {
        self.runtimeVersion = runtimeVersion
        self.dshVersion = dshVersion
        self.protocolVersion = protocolVersion
        self.hostProfile = hostProfile
        self.bundleSource = bundleSource
        self.activeSha256 = activeSha256
        self.capabilities = capabilities
    }
}

public struct RuntimePluginRecord: Codable, Identifiable, Sendable, Equatable {
    public let id: String
    public let version: String
    public let kind: String
    public let name: String
    public let enabled: Bool
}

public struct RuntimeMcpServerRecord: Codable, Identifiable, Sendable, Equatable {
    public let id: String
    public let name: String
    public let transport: String
    public let url: String?
    public let enabled: Bool
    public let connected: Bool
    public let toolNames: [String]
}

public struct MobileDelivery: Decodable, Sendable {
    public let id, stage, responseText, artifactTitle, artifactExt, artifactBody: String
    public let outcome: String?
    public let pending, signedOff: Bool
    public let allowedActions, stepSummary: [String]
    public let boatState: String

    public init(
        id: String,
        stage: String,
        responseText: String,
        artifactTitle: String,
        artifactExt: String,
        artifactBody: String,
        outcome: String?,
        pending: Bool,
        signedOff: Bool,
        allowedActions: [String],
        stepSummary: [String],
        boatState: String
    ) {
        self.id = id
        self.stage = stage
        self.responseText = responseText
        self.artifactTitle = artifactTitle
        self.artifactExt = artifactExt
        self.artifactBody = artifactBody
        self.outcome = outcome
        self.pending = pending
        self.signedOff = signedOff
        self.allowedActions = allowedActions
        self.stepSummary = stepSummary
        self.boatState = boatState
    }
}

/// Unified runtime transport abstraction shared by embedded (Headless WKWebView) and gateway (HTTP) hosts.
public protocol ArgoRuntimeTransport: Sendable {
    var mode: RuntimeExecutionMode { get }
    func probeHealth() async -> RuntimeHealth?
    func versionInfo() async throws -> RuntimeVersionInfo
    func getProviderConfig() async throws -> ArgoProviderConfigView
    func saveProviderConfig(baseUrl: String, apiKey: String?, model: String?) async throws -> ArgoProviderConfigView
    func testProviderConfig(baseUrl: String?, apiKey: String?) async throws -> ArgoProviderTestResult
    func fetchPoolOverview(spaceId: String?) async throws -> ArgoPoolSnapshot
    func startDelivery(run: AgentRunItem, docs: [EnterpriseDoc], language: AppLanguage) async throws -> String
    func fetchDelivery(ticketId: String, language: AppLanguage) async throws -> MobileDelivery
    func approveDelivery(ticketId: String, language: AppLanguage) async throws -> MobileDelivery
    func listPlugins() async throws -> [RuntimePluginRecord]
    func listMcpServers() async throws -> [RuntimeMcpServerRecord]
}

extension ArgoRuntimeTransport {
    public func listPlugins() async throws -> [RuntimePluginRecord] { [] }
    public func listMcpServers() async throws -> [RuntimeMcpServerRecord] { [] }
}

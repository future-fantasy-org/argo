import Foundation

public enum RuntimeExecutionMode: String, Codable, CaseIterable, Sendable {
    case embedded
    case gateway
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

/// Unified runtime transport abstraction shared by macOS Node sidecar (`argo-host-node`)
/// and future embedded / remote transports.
public protocol ArgoRuntimeTransport: Sendable {
    var mode: RuntimeExecutionMode { get }
    func health() async throws -> DshHealthResponse
    func versionInfo() async throws -> RuntimeVersionInfo
    func listPlugins() async throws -> [RuntimePluginRecord]
    func listMcpServers() async throws -> [RuntimeMcpServerRecord]
}

extension DshRuntimeClient: ArgoRuntimeTransport {
    public var mode: RuntimeExecutionMode { .embedded }

    public func versionInfo() async throws -> RuntimeVersionInfo {
        let h = try await health()
        return RuntimeVersionInfo(
            runtimeVersion: "0.2.2",
            dshVersion: h.dshVersion ?? "0.3.0-rc.4",
            protocolVersion: "1.0",
            hostProfile: "node",
            bundleSource: "bundled",
            activeSha256: nil,
            capabilities: h.capabilities ?? []
        )
    }

    public func listPlugins() async throws -> [RuntimePluginRecord] { [] }
    public func listMcpServers() async throws -> [RuntimeMcpServerRecord] { [] }
}

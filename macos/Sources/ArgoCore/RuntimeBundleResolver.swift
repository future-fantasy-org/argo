import Foundation
import CryptoKit

public enum RuntimeBundleSource: String, Codable, Sendable, Equatable {
    case active
    case previous
    case bundled
}

public struct RuntimeBundleManifest: Codable, Sendable, Equatable {
    public let runtimeVersion: String
    public let dshVersion: String
    public let minProtocolVersion: String
    public let maxProtocolVersion: String
    public let hostProfile: String
    public let entry: String
    public let sha256: String
    public let signature: String?
    public let publishedAt: String?

    public init(
        runtimeVersion: String,
        dshVersion: String,
        minProtocolVersion: String = "1.0",
        maxProtocolVersion: String = "1.x",
        hostProfile: String = "node",
        entry: String = "dist/launcher.js",
        sha256: String,
        signature: String? = nil,
        publishedAt: String? = nil
    ) {
        self.runtimeVersion = runtimeVersion
        self.dshVersion = dshVersion
        self.minProtocolVersion = minProtocolVersion
        self.maxProtocolVersion = maxProtocolVersion
        self.hostProfile = hostProfile
        self.entry = entry
        self.sha256 = sha256
        self.signature = signature
        self.publishedAt = publishedAt
    }
}

public struct RuntimeBundleResolution: Sendable, Equatable {
    public let source: RuntimeBundleSource
    public let runtimeDirectoryURL: URL
    public let entryURL: URL
    public let runtimeVersion: String
    public let dshVersion: String
    public let sha256: String
    public let manifest: RuntimeBundleManifest?

    public init(
        source: RuntimeBundleSource,
        runtimeDirectoryURL: URL,
        entryURL: URL,
        runtimeVersion: String,
        dshVersion: String,
        sha256: String,
        manifest: RuntimeBundleManifest? = nil
    ) {
        self.source = source
        self.runtimeDirectoryURL = runtimeDirectoryURL
        self.entryURL = entryURL
        self.runtimeVersion = runtimeVersion
        self.dshVersion = dshVersion
        self.sha256 = sha256
        self.manifest = manifest
    }
}

public enum RuntimeBundleError: Error, LocalizedError, Equatable {
    case bundledRuntimeMissing
    case checksumMismatch(expected: String, actual: String)
    case incompatibleProtocol(String)

    public var errorDescription: String? {
        switch self {
        case .bundledRuntimeMissing:
            return "Bundled Node runtime directory is missing."
        case .checksumMismatch(let expected, let actual):
            return "Runtime checksum mismatch (expected \(expected), got \(actual))."
        case .incompatibleProtocol(let version):
            return "Incompatible runtime protocol version: \(version)."
        }
    }
}

/// Two-tier upgradeable runtime resolver for macOS (`argo-host-node`):
/// 1. `<AppSupport>/argo/runtime/active/` (verified against `runtime-manifest.json`)
/// 2. `<AppSupport>/argo/runtime/previous/` (verified fallback)
/// 3. Bundled `Resources/runtime/` (or dev workspace `../runtime`)
public final class RuntimeBundleResolver: Sendable {
    public let runtimeRootURL: URL
    public let bundledRuntimeDirectoryURL: URL?
    public let defaultEntryRelativePath: String
    public let bundledVersion: String
    public let bundledDshVersion: String

    public var activeDirectoryURL: URL { runtimeRootURL.appendingPathComponent("active", isDirectory: true) }
    public var previousDirectoryURL: URL { runtimeRootURL.appendingPathComponent("previous", isDirectory: true) }

    public init(
        runtimeRootURL: URL,
        bundledRuntimeDirectoryURL: URL?,
        defaultEntryRelativePath: String = "dist/launcher.js",
        bundledVersion: String = "0.2.2",
        bundledDshVersion: String = "0.3.0-rc.4"
    ) {
        self.runtimeRootURL = runtimeRootURL
        self.bundledRuntimeDirectoryURL = bundledRuntimeDirectoryURL
        self.defaultEntryRelativePath = defaultEntryRelativePath
        self.bundledVersion = bundledVersion
        self.bundledDshVersion = bundledDshVersion
    }

    public static func sha256Hex(of data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    public func resolve() throws -> RuntimeBundleResolution {
        if let active = loadVerifiedSlot(dir: activeDirectoryURL, source: .active) {
            return active
        }
        if let previous = loadVerifiedSlot(dir: previousDirectoryURL, source: .previous) {
            return previous
        }
        guard let bundledDir = bundledRuntimeDirectoryURL else {
            throw RuntimeBundleError.bundledRuntimeMissing
        }
        let entry = bundledDir.appendingPathComponent(defaultEntryRelativePath)
        guard FileManager.default.fileExists(atPath: entry.path),
              let data = try? Data(contentsOf: entry) else {
            throw RuntimeBundleError.bundledRuntimeMissing
        }
        return RuntimeBundleResolution(
            source: .bundled,
            runtimeDirectoryURL: bundledDir,
            entryURL: entry,
            runtimeVersion: bundledVersion,
            dshVersion: bundledDshVersion,
            sha256: Self.sha256Hex(of: data),
            manifest: nil
        )
    }

    @discardableResult
    public func stageAndActivate(entryData: Data, manifest: RuntimeBundleManifest) throws -> RuntimeBundleResolution {
        guard manifest.minProtocolVersion.hasPrefix("1.") else {
            throw RuntimeBundleError.incompatibleProtocol(manifest.minProtocolVersion)
        }
        let actualHash = Self.sha256Hex(of: entryData)
        guard actualHash.lowercased() == manifest.sha256.lowercased() else {
            throw RuntimeBundleError.checksumMismatch(expected: manifest.sha256, actual: actualHash)
        }

        let fm = FileManager.default
        try fm.createDirectory(at: runtimeRootURL, withIntermediateDirectories: true)
        let staging = runtimeRootURL.appendingPathComponent("staging-\(UUID().uuidString.prefix(8))", isDirectory: true)
        try fm.createDirectory(at: staging, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: staging) }

        let entryURL = staging.appendingPathComponent(manifest.entry)
        try fm.createDirectory(at: entryURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try entryData.write(to: entryURL, options: .atomic)
        let manifestData = try JSONEncoder().encode(manifest)
        try manifestData.write(to: staging.appendingPathComponent("runtime-manifest.json"), options: .atomic)

        if fm.fileExists(atPath: activeDirectoryURL.path) {
            if fm.fileExists(atPath: previousDirectoryURL.path) {
                try fm.removeItem(at: previousDirectoryURL)
            }
            try fm.moveItem(at: activeDirectoryURL, to: previousDirectoryURL)
        }
        try fm.moveItem(at: staging, to: activeDirectoryURL)

        return RuntimeBundleResolution(
            source: .active,
            runtimeDirectoryURL: activeDirectoryURL,
            entryURL: activeDirectoryURL.appendingPathComponent(manifest.entry),
            runtimeVersion: manifest.runtimeVersion,
            dshVersion: manifest.dshVersion,
            sha256: actualHash,
            manifest: manifest
        )
    }

    @discardableResult
    public func rollback() throws -> RuntimeBundleResolution {
        let fm = FileManager.default
        if fm.fileExists(atPath: activeDirectoryURL.path) {
            try fm.removeItem(at: activeDirectoryURL)
        }
        if fm.fileExists(atPath: previousDirectoryURL.path) {
            try fm.moveItem(at: previousDirectoryURL, to: activeDirectoryURL)
        }
        return try resolve()
    }

    private func loadVerifiedSlot(dir: URL, source: RuntimeBundleSource) -> RuntimeBundleResolution? {
        let manifestURL = dir.appendingPathComponent("runtime-manifest.json")
        guard let manifestData = try? Data(contentsOf: manifestURL),
              let manifest = try? JSONDecoder().decode(RuntimeBundleManifest.self, from: manifestData),
              manifest.minProtocolVersion.hasPrefix("1.") else {
            return nil
        }
        let entryURL = dir.appendingPathComponent(manifest.entry)
        guard let data = try? Data(contentsOf: entryURL) else { return nil }
        let actualHash = Self.sha256Hex(of: data)
        guard actualHash.lowercased() == manifest.sha256.lowercased() else { return nil }
        return RuntimeBundleResolution(
            source: source,
            runtimeDirectoryURL: dir,
            entryURL: entryURL,
            runtimeVersion: manifest.runtimeVersion,
            dshVersion: manifest.dshVersion,
            sha256: actualHash,
            manifest: manifest
        )
    }
}

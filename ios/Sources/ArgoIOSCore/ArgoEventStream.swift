import Foundation

/// One `argo.event` from the node's monotonic event log (`ArgoStreamEvent` in `runtime/src/protocol.ts`).
public struct ArgoStreamEvent: Decodable, Equatable, Sendable {
    public let seq: Int
    public let type: String
    public let timestamp: String?
    public let runId: String?
    public let traceId: String?
    public let workerId: String?
    public let argoSessionId: String?
    public let payload: JSONValue?

    public init(
        seq: Int,
        type: String,
        timestamp: String? = nil,
        runId: String? = nil,
        traceId: String? = nil,
        workerId: String? = nil,
        argoSessionId: String? = nil,
        payload: JSONValue? = nil
    ) {
        self.seq = seq
        self.type = type
        self.timestamp = timestamp
        self.runId = runId
        self.traceId = traceId
        self.workerId = workerId
        self.argoSessionId = argoSessionId
        self.payload = payload
    }

    enum CodingKeys: String, CodingKey {
        case seq, type, timestamp, runId, traceId, workerId, argoSessionId, payload
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        guard let seq = try? container.decode(Int.self, forKey: .seq), seq >= 0 else {
            throw DecodingError.dataCorruptedError(forKey: .seq, in: container, debugDescription: "argo.event requires integer seq")
        }
        guard let type = try? container.decode(String.self, forKey: .type), !type.isEmpty else {
            throw DecodingError.dataCorruptedError(forKey: .type, in: container, debugDescription: "argo.event requires type")
        }
        self.seq = seq
        self.type = type
        timestamp = try? container.decode(String.self, forKey: .timestamp)
        runId = try? container.decode(String.self, forKey: .runId)
        traceId = try? container.decode(String.self, forKey: .traceId)
        workerId = try? container.decode(String.self, forKey: .workerId)
        argoSessionId = try? container.decode(String.self, forKey: .argoSessionId)
        payload = try? container.decode(JSONValue.self, forKey: .payload)
    }

    /// `approval_request` payloads are open-ended; `ArgoApprovalRequest` reads the fields it knows.
    /// Stream meta (`workerId` is the ticket id on `argo-host-node`) backfills fields the payload omits.
    public var approvalRequest: ArgoApprovalRequest? {
        guard type == "approval_request", let payload else { return nil }
        var fields = payload.objectValue ?? [:]
        func backfill(_ key: String, _ value: String?) { if fields[key] == nil, let value { fields[key] = .string(value) } }
        backfill("workerId", workerId)
        backfill("ticketId", workerId)
        backfill("argoSessionId", argoSessionId)
        backfill("runId", runId)
        guard let data = try? JSONValue.object(fields).encoded() else { return nil }
        guard let request = try? JSONDecoder().decode(ArgoApprovalRequest.self, from: data), !request.id.isEmpty else { return nil }
        return request
    }
}

public struct SseMessage: Equatable, Sendable {
    public let id: Int?
    public let data: String

    public init(id: Int?, data: String) {
        self.id = id
        self.data = data
    }
}

/// Incremental Server-Sent-Events parser. Pure and synchronous so framing can be unit-tested without a socket.
public struct SseParser: Sendable {
    private var dataLines: [String] = []
    private var pendingId: Int?
    private var sawField = false

    public init() {}

    /// Feed one line without its terminator. Returns a complete message when a blank line ends the frame.
    public mutating func feed(_ line: String) -> SseMessage? {
        if line.isEmpty {
            defer { dataLines = []; pendingId = nil; sawField = false }
            guard sawField, !dataLines.isEmpty else { return nil }
            return SseMessage(id: pendingId, data: dataLines.joined(separator: "\n"))
        }
        if line.hasPrefix(":") { return nil } // comment / keep-alive
        sawField = true
        let name: String
        var value: String
        if let colon = line.firstIndex(of: ":") {
            name = String(line[..<colon])
            value = String(line[line.index(after: colon)...])
            if value.hasPrefix(" ") { value.removeFirst() }
        } else {
            name = line
            value = ""
        }
        switch name {
        case "data": dataLines.append(value)
        case "id": pendingId = Int(value)
        default: break // `event`, `retry` are unused by the Argo Protocol stream
        }
        return nil
    }
}

public enum ArgoEventDecoder {
    /// Decodes an `argo.event` envelope (`{"jsonrpc":"2.0","method":"argo.event","params":{…}}`) or a bare event.
    /// Returns `nil` for anything that is not a well-formed event so one bad frame cannot poison the stream.
    public static func decode(_ message: SseMessage) -> ArgoStreamEvent? {
        guard let data = message.data.data(using: .utf8),
              let tree = try? JSONDecoder().decode(JSONValue.self, from: data) else { return nil }
        let params: JSONValue
        if case .object(let envelope) = tree, envelope["jsonrpc"] != nil || envelope["method"] != nil {
            guard envelope["method"]?.stringValue == "argo.event", let inner = envelope["params"] else { return nil }
            params = inner
        } else {
            params = tree
        }
        guard let encoded = try? params.encoded(), let event = try? JSONDecoder().decode(ArgoStreamEvent.self, from: encoded) else {
            return nil
        }
        // The SSE `id:` mirrors `seq`; a mismatch means the frame is corrupt and must not advance `lastSeq`.
        if let id = message.id, id != event.seq { return nil }
        return event
    }
}

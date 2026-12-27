import Foundation

/// A small Codable JSON tree. Used wherever protocol payloads are open-ended (`argo.event` payloads,
/// plugin descriptors) and `Any` cannot cross actor boundaries or be decoded directly.
public enum JSONValue: Codable, Sendable, Equatable, Hashable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let bool = try? container.decode(Bool.self) {
            self = .bool(bool)
        } else if let number = try? container.decode(Double.self) {
            self = .number(number)
        } else if let string = try? container.decode(String.self) {
            self = .string(string)
        } else if let array = try? container.decode([JSONValue].self) {
            self = .array(array)
        } else if let object = try? container.decode([String: JSONValue].self) {
            self = .object(object)
        } else {
            throw DecodingError.dataCorruptedError(
                in: container,
                debugDescription: "Unsupported JSON value"
            )
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null: try container.encodeNil()
        case .bool(let value): try container.encode(value)
        case .number(let value):
            // Keep whole numbers integral so `{"seq": 7}` does not serialize as `7.0`.
            if value.rounded() == value, value.magnitude < 9_007_199_254_740_992 {
                try container.encode(Int(value))
            } else {
                try container.encode(value)
            }
        case .string(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        }
    }

    public var isNull: Bool { if case .null = self { return true }; return false }

    public var stringValue: String? { if case .string(let value) = self { return value }; return nil }

    public var doubleValue: Double? { if case .number(let value) = self { return value }; return nil }

    public var intValue: Int? { doubleValue.flatMap { $0.rounded() == $0 ? Int($0) : nil } }

    public var boolValue: Bool? { if case .bool(let value) = self { return value }; return nil }

    public var arrayValue: [JSONValue]? { if case .array(let value) = self { return value }; return nil }

    public var objectValue: [String: JSONValue]? { if case .object(let value) = self { return value }; return nil }

    public subscript(key: String) -> JSONValue? { objectValue?[key] }

    /// Serializes with sorted keys so request bodies and snapshots are deterministic in tests.
    public func encoded() throws -> Data {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return try encoder.encode(self)
    }
}

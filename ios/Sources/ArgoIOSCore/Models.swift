import Foundation

public enum AppLanguage: String, Codable, CaseIterable, Sendable {
    case zh
    case en

    public func t(_ zhText: String, _ enText: String) -> String {
        self == .en ? enText : zhText
    }
}

public struct EnterpriseOrg: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let name: String
    public let domain: String
    public let defaultSpaceId: String

    public init(id: String, name: String, domain: String, defaultSpaceId: String) {
        self.id = id
        self.name = name
        self.domain = domain
        self.defaultSpaceId = defaultSpaceId
    }
}

public struct EnterpriseSpace: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let orgId: String
    public let name: String
    public let adminId: String
    public var memberIds: [String]

    public init(id: String, orgId: String, name: String, adminId: String, memberIds: [String]) {
        self.id = id
        self.orgId = orgId
        self.name = name
        self.adminId = adminId
        self.memberIds = memberIds
    }
}

public struct EnterprisePerson: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let name: String
    public let roleZh: String
    public let roleEn: String

    public init(id: String, name: String, roleZh: String, roleEn: String) {
        self.id = id
        self.name = name
        self.roleZh = roleZh
        self.roleEn = roleEn
    }
}

public struct EnterpriseDoc: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let orgId: String
    public let spaceId: String
    public let name: String
    public let kind: String // pdf | sheet | doc | text
    public let version: Int
    public let sizeLabel: String
    public let body: String
    public let ownerId: String
    public var restrictedUserIds: [String]

    public init(
        id: String,
        orgId: String,
        spaceId: String,
        name: String,
        kind: String,
        version: Int,
        sizeLabel: String,
        body: String,
        ownerId: String,
        restrictedUserIds: [String] = []
    ) {
        self.id = id
        self.orgId = orgId
        self.spaceId = spaceId
        self.name = name
        self.kind = kind
        self.version = version
        self.sizeLabel = sizeLabel
        self.body = body
        self.ownerId = ownerId
        self.restrictedUserIds = restrictedUserIds
    }

    public func canRead(userId: String) -> Bool {
        !restrictedUserIds.contains(userId)
    }
}

public struct PlatformSnapshot: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let orgId: String
    public let nameZh: String
    public let nameEn: String
    public let scopeZh: String
    public let scopeEn: String
    public var enabled: Bool
    public let isLocalDemoSnapshot: Bool

    public init(
        id: String,
        orgId: String,
        nameZh: String,
        nameEn: String,
        scopeZh: String,
        scopeEn: String,
        enabled: Bool,
        isLocalDemoSnapshot: Bool = true
    ) {
        self.id = id
        self.orgId = orgId
        self.nameZh = nameZh
        self.nameEn = nameEn
        self.scopeZh = scopeZh
        self.scopeEn = scopeEn
        self.enabled = enabled
        self.isLocalDemoSnapshot = isLocalDemoSnapshot
    }
}

public struct AutomationTask: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let orgId: String
    public let spaceId: String
    public let title: String
    public let cadence: String
    public let nextRunLabel: String
    public let sourceSummary: String
    public var enabled: Bool

    public init(
        id: String,
        orgId: String,
        spaceId: String,
        title: String,
        cadence: String,
        nextRunLabel: String,
        sourceSummary: String,
        enabled: Bool
    ) {
        self.id = id
        self.orgId = orgId
        self.spaceId = spaceId
        self.title = title
        self.cadence = cadence
        self.nextRunLabel = nextRunLabel
        self.sourceSummary = sourceSummary
        self.enabled = enabled
    }
}

public struct GoalDocLink: Identifiable, Codable, Hashable, Sendable {
    public var id: String { path }
    public let name: String
    public let path: String
    public let status: String
    public let version: Int?

    public init(name: String, path: String, status: String = "ACTIVE", version: Int? = nil) {
        self.name = name
        self.path = path
        self.status = status
        self.version = version
    }
}

public struct GoalSubItem: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public var title: String
    public var done: Bool
    public var updatedAt: String

    public init(id: String = UUID().uuidString, title: String, done: Bool = false, updatedAt: String = ISO8601DateFormatter().string(from: Date())) {
        self.id = id
        self.title = title
        self.done = done
        self.updatedAt = updatedAt
    }
}

public struct GoalDiscussion: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let actorId: String
    public let text: String
    public let createdAt: String

    public init(id: String = UUID().uuidString, actorId: String, text: String, createdAt: String = ISO8601DateFormatter().string(from: Date())) {
        self.id = id
        self.actorId = actorId
        self.text = text
        self.createdAt = createdAt
    }
}

public struct EnterpriseGoal: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public var title: String
    public var description: String
    public var category: String
    public var status: String // active | paused | completed
    public var orgId: String
    public var spaceId: String
    public var ownerId: String
    public var linkedDocs: [GoalDocLink]
    public var subGoals: [GoalSubItem]
    public var discussions: [GoalDiscussion]
    public var linkedRunIds: [String]
    public var updatedAt: String

    public init(
        id: String = "goal-\(UUID().uuidString.prefix(6).lowercased())",
        title: String,
        description: String,
        category: String,
        status: String = "active",
        orgId: String,
        spaceId: String,
        ownerId: String,
        linkedDocs: [GoalDocLink] = [],
        subGoals: [GoalSubItem] = [],
        discussions: [GoalDiscussion] = [],
        linkedRunIds: [String] = [],
        updatedAt: String = ISO8601DateFormatter().string(from: Date())
    ) {
        self.id = id
        self.title = title
        self.description = description
        self.category = category
        self.status = status
        self.orgId = orgId
        self.spaceId = spaceId
        self.ownerId = ownerId
        self.linkedDocs = linkedDocs
        self.subGoals = subGoals
        self.discussions = discussions
        self.linkedRunIds = linkedRunIds
        self.updatedAt = updatedAt
    }
}

public struct IdeaSourceRef: Identifiable, Codable, Hashable, Sendable {
    public var id: String { "\(kind):\(sourceId)" }
    public let kind: String // doc | goal | run | artifact
    public let sourceId: String
    public let label: String
    public let version: Int?
    public let timestamp: String?

    enum CodingKeys: String, CodingKey {
        case kind
        case sourceId = "id"
        case label
        case version
        case timestamp
    }

    public init(kind: String, sourceId: String, label: String, version: Int? = nil, timestamp: String? = nil) {
        self.kind = kind
        self.sourceId = sourceId
        self.label = label
        self.version = version
        self.timestamp = timestamp
    }
}

public struct EnterpriseIdea: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let kind: String // always "idea" for enterprise suggestions
    public let category: String
    public let title: String
    public let summary: String
    public let rationale: String
    public let sources: [IdeaSourceRef]
    public var suggestedPrompt: String?
    public var actionPrompt: String?
    public var liked: Bool
    public var feedback: String? // more_like_this | not_interested
    public var adoptionState: String // none | drafted | adopted
    public var adoptedRunId: String?
    public let orgId: String
    public let spaceId: String
    public let actorId: String
    public let createdAt: String

    public var effectivePrompt: String? {
        if let s = suggestedPrompt, !s.isEmpty { return s }
        if let a = actionPrompt, !a.isEmpty { return a }
        return nil
    }

    public init(
        id: String = "idea-\(UUID().uuidString.prefix(8).lowercased())",
        kind: String = "idea",
        category: String,
        title: String,
        summary: String,
        rationale: String,
        sources: [IdeaSourceRef],
        suggestedPrompt: String? = nil,
        actionPrompt: String? = nil,
        liked: Bool = false,
        feedback: String? = nil,
        adoptionState: String = "none",
        adoptedRunId: String? = nil,
        orgId: String,
        spaceId: String,
        actorId: String,
        createdAt: String = ISO8601DateFormatter().string(from: Date())
    ) {
        let prompt = suggestedPrompt ?? actionPrompt
        self.id = id
        self.kind = kind
        self.category = category
        self.title = title
        self.summary = summary
        self.rationale = rationale
        self.sources = sources
        self.suggestedPrompt = prompt
        self.actionPrompt = prompt
        self.liked = liked
        self.feedback = feedback
        self.adoptionState = adoptionState
        self.adoptedRunId = adoptedRunId
        self.orgId = orgId
        self.spaceId = spaceId
        self.actorId = actorId
        self.createdAt = createdAt
    }
}

public struct AgentRunItem: Identifiable, Codable, Hashable, Sendable {
    public var ticketID: String?
    public var runtimeURL: String?
    public var allowedActions: [String] = []
    public var signedOff = false
    public var boatState = "Working"
    public let id: String
    public let chatKind: String // "main" | "side"
    public let orgId: String
    public let spaceId: String
    public let actorId: String
    public var title: String
    public var prompt: String
    public var stage: String // working | awaiting_review | ended | blocked
    public var outcome: String?
    public var responseText: String
    public var stepSummary: [String]
    public var attachedDocNames: [String]
    public var artifactTitle: String?
    public var artifactExt: String?
    public var artifactBody: String?
    public var updatedAt: String

    public init(
        id: String = "TK-\(UUID().uuidString.prefix(6).uppercased())",
        chatKind: String = "main",
        orgId: String,
        spaceId: String,
        actorId: String,
        title: String,
        prompt: String,
        stage: String = "awaiting_review",
        outcome: String? = nil,
        responseText: String = "",
        stepSummary: [String] = [],
        attachedDocNames: [String] = [],
        artifactTitle: String? = nil,
        artifactExt: String? = nil,
        artifactBody: String? = nil,
        updatedAt: String = ISO8601DateFormatter().string(from: Date())
    ) {
        self.id = id
        self.chatKind = chatKind
        self.orgId = orgId
        self.spaceId = spaceId
        self.actorId = actorId
        self.title = title
        self.prompt = prompt
        self.stage = stage
        self.outcome = outcome
        self.responseText = responseText
        self.stepSummary = stepSummary
        self.attachedDocNames = attachedDocNames
        self.artifactTitle = artifactTitle
        self.artifactExt = artifactExt
        self.artifactBody = artifactBody
        self.updatedAt = updatedAt
    }
}

public struct AgentApprovalEntry: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let orgId: String
    public let spaceId: String
    public let actorId: String
    public let ticketId: String?
    public let action: String
    public let target: String
    public let purpose: String
    public let scope: String // allowed_once | always_allowed | denied
    public let technicalDetail: String?
    public let timestamp: String

    public init(
        id: String = "apr-\(UUID().uuidString.prefix(6).lowercased())",
        orgId: String,
        spaceId: String,
        actorId: String,
        ticketId: String? = nil,
        action: String,
        target: String,
        purpose: String,
        scope: String,
        technicalDetail: String? = nil,
        timestamp: String = ISO8601DateFormatter().string(from: Date())
    ) {
        self.id = id
        self.orgId = orgId
        self.spaceId = spaceId
        self.actorId = actorId
        self.ticketId = ticketId
        self.action = action
        self.target = target
        self.purpose = purpose
        self.scope = scope
        self.technicalDetail = technicalDetail
        self.timestamp = timestamp
    }
}

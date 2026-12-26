import Foundation

public enum AppLanguage: String, Codable, CaseIterable, Sendable {
    case zh
    case en

    public var displayName: String {
        switch self {
        case .zh: return "简体中文"
        case .en: return "English"
        }
    }

    public func t(_ zh: String, _ en: String) -> String {
        self == .en ? en : zh
    }
}

public enum AppTheme: String, Codable, CaseIterable, Sendable {
    case light
    case dark

    public func label(_ lang: AppLanguage) -> String {
        switch self {
        case .light: return lang.t("明亮", "Light")
        case .dark: return lang.t("夜间", "Dark")
        }
    }
}

public enum NavDestination: String, CaseIterable, Identifiable, Sendable {
    case today
    case panorama
    case work
    case sessions
    case automations
    case platforms
    case library
    case messages
    case members
    case admin

    public var id: String { rawValue }

    public var symbolName: String {
        switch self {
        case .today: return "bubble.left"
        case .panorama: return "rectangle.split.3x1"
        case .work: return "checkmark.square"
        case .sessions: return "clock"
        case .automations: return "bolt"
        case .platforms: return "square.grid.2x2"
        case .library: return "folder"
        case .messages: return "bubble.left.and.bubble.right"
        case .members: return "person.2"
        case .admin: return "shield"
        }
    }

    public func title(_ lang: AppLanguage) -> String {
        switch self {
        case .today: return lang.t("对话", "Chats")
        case .panorama: return lang.t("执行全景", "Panorama")
        case .work: return lang.t("事项", "Work items")
        case .sessions: return lang.t("会话", "Sessions")
        case .automations: return lang.t("自动化", "Automations")
        case .platforms: return lang.t("平台连接", "Platforms")
        case .library: return lang.t("资料库", "Library")
        case .messages: return lang.t("消息", "Messages")
        case .members: return lang.t("成员", "Members")
        case .admin: return lang.t("管理后台", "Admin")
        }
    }
}

public enum QuickPanelMode: String, CaseIterable, Identifiable, Sendable {
    case ask
    case newWork

    public var id: String { rawValue }

    public func title(_ lang: AppLanguage) -> String {
        switch self {
        case .ask: return lang.t("问一问", "Ask")
        case .newWork: return lang.t("新建事项", "New work item")
        }
    }
}

public struct Person: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let name: String
    public let roleZh: String
    public let roleEn: String
    public let teamZh: String
    public let teamEn: String
    public let isAdmin: Bool

    public init(
        id: String,
        name: String,
        roleZh: String,
        roleEn: String,
        teamZh: String,
        teamEn: String,
        isAdmin: Bool = false
    ) {
        self.id = id
        self.name = name
        self.roleZh = roleZh
        self.roleEn = roleEn
        self.teamZh = teamZh
        self.teamEn = teamEn
        self.isAdmin = isAdmin
    }

    public func role(_ lang: AppLanguage) -> String { lang.t(roleZh, roleEn) }
    public func team(_ lang: AppLanguage) -> String { lang.t(teamZh, teamEn) }
}

public struct WorkspaceSpace: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let orgId: String
    public let orgName: String
    public let name: String
    public let adminId: String
    public var memberIds: [String]

    public init(id: String, orgId: String, orgName: String, name: String, adminId: String, memberIds: [String]) {
        self.id = id
        self.orgId = orgId
        self.orgName = orgName
        self.name = name
        self.adminId = adminId
        self.memberIds = memberIds
    }
}

public enum DocKind: String, Codable, Sendable {
    case pdf
    case sheet
    case doc
    case text

    public var symbolName: String {
        switch self {
        case .pdf: return "doc.richtext"
        case .sheet: return "tablecells"
        case .doc: return "doc.text"
        case .text: return "doc.plaintext"
        }
    }
}

public struct DocVersion: Identifiable, Codable, Hashable, Sendable {
    public var id: Int { version }
    public let version: Int
    public let body: String
    public let sizeLabel: String
    public let updatedAt: Date

    public init(version: Int, body: String, sizeLabel: String, updatedAt: Date) {
        self.version = version
        self.body = body
        self.sizeLabel = sizeLabel
        self.updatedAt = updatedAt
    }
}

public struct LibraryDoc: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let spaceId: String
    public let name: String
    public let kind: DocKind
    public var version: Int
    public var body: String
    public var sizeLabel: String
    public let ownerId: String
    public var restrictedTo: [String]
    public var versions: [DocVersion]
    public var isFavorite: Bool

    public init(
        id: String,
        spaceId: String,
        name: String,
        kind: DocKind,
        version: Int,
        body: String,
        sizeLabel: String,
        ownerId: String,
        restrictedTo: [String] = [],
        versions: [DocVersion] = [],
        isFavorite: Bool = false
    ) {
        self.id = id
        self.spaceId = spaceId
        self.name = name
        self.kind = kind
        self.version = version
        self.body = body
        self.sizeLabel = sizeLabel
        self.ownerId = ownerId
        self.restrictedTo = restrictedTo
        self.versions = versions.isEmpty ? [DocVersion(version: version, body: body, sizeLabel: sizeLabel, updatedAt: Date())] : versions
        self.isFavorite = isFavorite
    }

    public func canRead(userId: String) -> Bool {
        !restrictedTo.contains(userId)
    }
}

public enum TaskStage: String, Codable, Sendable {
    case waitingStart
    case running
    case awaitingClarification
    case failed
    case pendingReview
    case needsRevision
    case approved
    case stopped
    case canceled

    public func label(_ lang: AppLanguage) -> String {
        switch self {
        case .waitingStart: return lang.t("待确认", "Pending start")
        case .running: return lang.t("执行中", "Running")
        case .awaitingClarification: return lang.t("待澄清", "Needs clarification")
        case .failed: return lang.t("执行失败", "Failed")
        case .pendingReview: return lang.t("待验收", "In review")
        case .needsRevision: return lang.t("待修改", "Changes requested")
        case .approved: return lang.t("已验收", "Approved")
        case .stopped: return lang.t("已停止", "Stopped")
        case .canceled: return lang.t("已取消", "Canceled")
        }
    }
}

public enum DeliverableOrigin: String, Codable, Hashable, Sendable {
    case dshExecution
    case workbenchHandoff
    case localDraftTemplate

    public func label(_ lang: AppLanguage) -> String {
        switch self {
        case .dshExecution: return lang.t("真实 DSH 执行", "DSH execution")
        case .workbenchHandoff: return lang.t("工作台交付转入", "Workbench handoff")
        case .localDraftTemplate: return lang.t("本地模板草稿（未执行）", "Local draft template (not executed)")
        }
    }
}

public struct WorkArtifactRef: Identifiable, Codable, Hashable, Sendable {
    public var id: String { path }
    public let path: String
    public let name: String
    public let sizeBytes: Int

    public init(path: String, name: String, sizeBytes: Int = 0) {
        self.path = path
        self.name = name
        self.sizeBytes = sizeBytes
    }
}

public struct WorkSourceRef: Codable, Hashable, Sendable {
    public let ticketId: String?
    public let sessionId: String?
    public let traceId: String?
    public let originalPrompt: String?
    public let artifacts: [WorkArtifactRef]

    public init(
        ticketId: String? = nil,
        sessionId: String? = nil,
        traceId: String? = nil,
        originalPrompt: String? = nil,
        artifacts: [WorkArtifactRef] = []
    ) {
        self.ticketId = ticketId
        self.sessionId = sessionId
        self.traceId = traceId
        self.originalPrompt = originalPrompt
        self.artifacts = artifacts
    }
}

public struct WorkDraftPrefill: Hashable, Sendable {
    public var title: String
    public var goal: String
    public var fileIds: [String]
    public var source: WorkSourceRef?
    public var sourceResponseText: String?

    public init(
        title: String = "",
        goal: String = "",
        fileIds: [String] = [],
        source: WorkSourceRef? = nil,
        sourceResponseText: String? = nil
    ) {
        self.title = title
        self.goal = goal
        self.fileIds = fileIds
        self.source = source
        self.sourceResponseText = sourceResponseText
    }
}

public struct DeliverableVersion: Identifiable, Codable, Hashable, Sendable {
    public var id: Int { version }
    public let version: Int
    public let text: String
    public let createdAt: Date
    public let sessionId: String
    public let traceId: String
    public var reviewNote: String?
    public var reviewExcerpt: String?
    public var approvedAt: Date?
    public var sourceVersions: [String: Int]
    public var origin: DeliverableOrigin
    public var artifactPaths: [String]

    public init(
        version: Int,
        text: String,
        createdAt: Date,
        sessionId: String,
        traceId: String,
        reviewNote: String? = nil,
        reviewExcerpt: String? = nil,
        approvedAt: Date? = nil,
        sourceVersions: [String: Int] = [:],
        origin: DeliverableOrigin = .localDraftTemplate,
        artifactPaths: [String] = []
    ) {
        self.version = version
        self.text = text
        self.createdAt = createdAt
        self.sessionId = sessionId
        self.traceId = traceId
        self.reviewNote = reviewNote
        self.reviewExcerpt = reviewExcerpt
        self.approvedAt = approvedAt
        self.sourceVersions = sourceVersions
        self.origin = origin
        self.artifactPaths = artifactPaths
    }
}

public struct TaskActivity: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let type: String
    public let actorId: String
    public let timestamp: Date
    public let version: Int?
    public let note: String?

    public init(id: String = UUID().uuidString, type: String, actorId: String, timestamp: Date = Date(), version: Int? = nil, note: String? = nil) {
        self.id = id
        self.type = type
        self.actorId = actorId
        self.timestamp = timestamp
        self.version = version
        self.note = note
    }
}

public struct WorkTask: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public var title: String
    public var assigneeId: String
    public var reviewerId: String
    public var fileIds: [String]
    public var sourceDocVersions: [String: Int]
    public var sourceArtifacts: [WorkArtifactRef]
    public var stage: TaskStage
    public var dueLabel: String
    public var prerequisiteTaskId: String?
    public var sessionId: String
    public var outputLanguage: AppLanguage
    public var versions: [DeliverableVersion]
    public var history: [TaskActivity]
    public var needsRecheck: Bool
    public var lastError: String?
    public var clarificationQuestion: String?

    public init(
        id: String,
        title: String,
        assigneeId: String,
        reviewerId: String,
        fileIds: [String],
        sourceDocVersions: [String: Int] = [:],
        sourceArtifacts: [WorkArtifactRef] = [],
        stage: TaskStage,
        dueLabel: String,
        prerequisiteTaskId: String? = nil,
        sessionId: String,
        outputLanguage: AppLanguage = .zh,
        versions: [DeliverableVersion] = [],
        history: [TaskActivity] = [],
        needsRecheck: Bool = false,
        lastError: String? = nil,
        clarificationQuestion: String? = nil
    ) {
        self.id = id
        self.title = title
        self.assigneeId = assigneeId
        self.reviewerId = reviewerId
        self.fileIds = fileIds
        self.sourceDocVersions = sourceDocVersions
        self.sourceArtifacts = sourceArtifacts
        self.stage = stage
        self.dueLabel = dueLabel
        self.prerequisiteTaskId = prerequisiteTaskId
        self.sessionId = sessionId
        self.outputLanguage = outputLanguage
        self.versions = versions
        self.history = history
        self.needsRecheck = needsRecheck
        self.lastError = lastError
        self.clarificationQuestion = clarificationQuestion
    }

    public var latestVersion: DeliverableVersion? { versions.last }
}

public enum WorkStatus: String, Codable, Sendable {
    case active
    case completed
    case archived

    public func label(_ lang: AppLanguage) -> String {
        switch self {
        case .active: return lang.t("进行中", "Active")
        case .completed: return lang.t("已完成", "Completed")
        case .archived: return lang.t("已归档", "Archived")
        }
    }
}

public struct WorkItem: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let spaceId: String
    public var title: String
    public var goal: String
    public var ownerId: String
    public var status: WorkStatus
    public var tasks: [WorkTask]
    public var source: WorkSourceRef?
    public var updatedAt: Date

    public init(
        id: String,
        spaceId: String,
        title: String,
        goal: String,
        ownerId: String,
        status: WorkStatus = .active,
        tasks: [WorkTask],
        source: WorkSourceRef? = nil,
        updatedAt: Date = Date()
    ) {
        self.id = id
        self.spaceId = spaceId
        self.title = title
        self.goal = goal
        self.ownerId = ownerId
        self.status = status
        self.tasks = tasks
        self.source = source
        self.updatedAt = updatedAt
    }

    public var approvedCount: Int {
        tasks.filter { $0.stage == .approved && !$0.needsRecheck }.count
    }

    public var allTasksApproved: Bool {
        !tasks.isEmpty && approvedCount == tasks.count
    }
}

public enum ChatRoomKind: String, Codable, Sendable {
    case assistant
    case direct
    case channel
}

public struct ChatRoom: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let spaceId: String
    public let kind: ChatRoomKind
    public let title: String
    public let subtitle: String
    public let participantIds: [String]

    public init(id: String, spaceId: String, kind: ChatRoomKind, title: String, subtitle: String, participantIds: [String]) {
        self.id = id
        self.spaceId = spaceId
        self.kind = kind
        self.title = title
        self.subtitle = subtitle
        self.participantIds = participantIds
    }
}

public struct ChatMessage: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let roomId: String
    public let senderId: String
    public let text: String
    public let timestamp: Date
    public var workId: String?
    public var taskId: String?
    public var version: Int?
    public var threadReplies: [ThreadReply]

    public init(
        id: String = UUID().uuidString,
        roomId: String,
        senderId: String,
        text: String,
        timestamp: Date = Date(),
        workId: String? = nil,
        taskId: String? = nil,
        version: Int? = nil,
        threadReplies: [ThreadReply] = []
    ) {
        self.id = id
        self.roomId = roomId
        self.senderId = senderId
        self.text = text
        self.timestamp = timestamp
        self.workId = workId
        self.taskId = taskId
        self.version = version
        self.threadReplies = threadReplies
    }
}

public struct ThreadReply: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let senderId: String
    public let text: String
    public let timestamp: Date

    public init(id: String = UUID().uuidString, senderId: String, text: String, timestamp: Date = Date()) {
        self.id = id
        self.senderId = senderId
        self.text = text
        self.timestamp = timestamp
    }
}

public struct SessionTurn: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let question: String
    public let answer: String
    public let fileIds: [String]
    public let timestamp: Date

    public init(id: String = UUID().uuidString, question: String, answer: String, fileIds: [String] = [], timestamp: Date = Date()) {
        self.id = id
        self.question = question
        self.answer = answer
        self.fileIds = fileIds
        self.timestamp = timestamp
    }
}

public struct PersonalSession: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let spaceId: String
    public let ownerId: String
    public var title: String
    public var turns: [SessionTurn]
    public var updatedAt: Date
    public var archived: Bool

    public init(
        id: String = UUID().uuidString,
        spaceId: String,
        ownerId: String,
        title: String,
        turns: [SessionTurn],
        updatedAt: Date = Date(),
        archived: Bool = false
    ) {
        self.id = id
        self.spaceId = spaceId
        self.ownerId = ownerId
        self.title = title
        self.turns = turns
        self.updatedAt = updatedAt
        self.archived = archived
    }
}

public struct DraftTaskInput: Identifiable, Hashable, Sendable {
    public let id: String
    public var title: String
    public var assigneeId: String
    public var reviewerId: String
    public var fileIds: [String]
    public var dueLabel: String
    public var outputLanguage: AppLanguage

    public init(
        id: String = UUID().uuidString,
        title: String,
        assigneeId: String,
        reviewerId: String,
        fileIds: [String] = [],
        dueLabel: String = "周五 18:00",
        outputLanguage: AppLanguage = .zh
    ) {
        self.id = id
        self.title = title
        self.assigneeId = assigneeId
        self.reviewerId = reviewerId
        self.fileIds = fileIds
        self.dueLabel = dueLabel
        self.outputLanguage = outputLanguage
    }
}

public enum WorkflowError: Error, Equatable, Sendable {
    case selfReviewNotAllowed
    case unauthorizedAction
    case staleVersion(expected: Int, actual: Int)
    case prerequisiteNotApproved(taskId: String)
    case missingReason
    case emptyTasks
    case workNotReadyToComplete
    case invalidState(String)
}

// MARK: - Studio Models (Panorama Runs, Automations, Platforms, Admin Audit)

public struct PlatformConnector: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let spaceId: String
    public let name: String
    public let nameEn: String
    public let categoryZh: String
    public let categoryEn: String
    public let scopeLabel: String
    public var connected: Bool
    public var snapshotVersion: Int
    public var sampleText: String

    public init(id: String, spaceId: String, name: String, nameEn: String, categoryZh: String, categoryEn: String, scopeLabel: String, connected: Bool, snapshotVersion: Int = 1, sampleText: String) {
        self.id = id
        self.spaceId = spaceId
        self.name = name
        self.nameEn = nameEn
        self.categoryZh = categoryZh
        self.categoryEn = categoryEn
        self.scopeLabel = scopeLabel
        self.connected = connected
        self.snapshotVersion = snapshotVersion
        self.sampleText = sampleText
    }
}

public enum RunStatus: String, Codable, Sendable {
    case running
    case completed
    case paused
    case archived

    public func label(_ lang: AppLanguage) -> String {
        switch self {
        case .running: return lang.t("执行中", "Running")
        case .completed: return lang.t("已完成", "Completed")
        case .paused: return lang.t("已暂停", "Paused")
        case .archived: return lang.t("已归档", "Archived")
        }
    }
}

public struct AgentRun: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let spaceId: String
    public let ownerId: String
    public var title: String
    public var prompt: String
    public var platformIds: [String]
    public var status: RunStatus
    public var durationLabel: String
    public var summaryLine: String
    public var resultBody: String
    public var createdAt: Date
    public var triggerLabel: String

    public init(id: String, spaceId: String, ownerId: String, title: String, prompt: String, platformIds: [String], status: RunStatus, durationLabel: String, summaryLine: String, resultBody: String, createdAt: Date = Date(), triggerLabel: String = "手动") {
        self.id = id
        self.spaceId = spaceId
        self.ownerId = ownerId
        self.title = title
        self.prompt = prompt
        self.platformIds = platformIds
        self.status = status
        self.durationLabel = durationLabel
        self.summaryLine = summaryLine
        self.resultBody = resultBody
        self.createdAt = createdAt
        self.triggerLabel = triggerLabel
    }
}

public struct AutomationPlan: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let spaceId: String
    public let ownerId: String
    public var title: String
    public var prompt: String
    public var scheduleLabel: String
    public var nextRuns: [String]
    public var platformIds: [String]
    public var enabled: Bool
    public var lastRunLabel: String

    public init(id: String, spaceId: String, ownerId: String, title: String, prompt: String, scheduleLabel: String, nextRuns: [String], platformIds: [String], enabled: Bool, lastRunLabel: String) {
        self.id = id
        self.spaceId = spaceId
        self.ownerId = ownerId
        self.title = title
        self.prompt = prompt
        self.scheduleLabel = scheduleLabel
        self.nextRuns = nextRuns
        self.platformIds = platformIds
        self.enabled = enabled
        self.lastRunLabel = lastRunLabel
    }
}

public struct AdminPolicy: Codable, Hashable, Sendable {
    public var allowChannels: Bool = true
    public var allowControlledWrite: Bool = false
    public var allowExternalRehearsal: Bool = false
    public var pausedAllRuns: Bool = false
    public var dailyRunLimitPerUser: Int = 20

    public init() {}
}

public struct AuditEvent: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let spaceId: String
    public let actorId: String
    public let action: String
    public let target: String
    public let timestamp: Date

    public init(id: String = UUID().uuidString, spaceId: String, actorId: String, action: String, target: String, timestamp: Date = Date()) {
        self.id = id
        self.spaceId = spaceId
        self.actorId = actorId
        self.action = action
        self.target = target
        self.timestamp = timestamp
    }
}

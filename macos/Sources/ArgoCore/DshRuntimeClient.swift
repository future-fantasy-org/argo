import Foundation

public enum DshExecutionMode: String, CaseIterable, Codable, Sendable {
    case live
    case offline

    public func label(_ lang: AppLanguage) -> String {
        switch self {
        case .live: return lang.t("真实 DSH（内置单进程）", "Real DSH (embedded runtime)")
        case .offline: return lang.t("离线模式（未连接运行时）", "Offline (runtime disconnected)")
        }
    }
}

public enum DshConnectionState: Equatable, Sendable {
    case disconnected
    case starting
    case connected(model: String, dshVersion: String, permissionMode: String = "workspace-write")
    case error(String)

    public func label(_ lang: AppLanguage) -> String {
        switch self {
        case .disconnected:
            return lang.t("未连接", "Disconnected")
        case .starting:
            return lang.t("正在启动 DSH…", "Starting DSH…")
        case .connected(let model, let version, let perm):
            let shortModel = model.split(separator: "/").last.map(String.init) ?? model
            let modeTag = perm == "read-only" ? lang.t("只读", "Read-only") : "Super-Agent"
            return "\(shortModel) · \(modeTag) (\(version))"
        case .error(let msg):
            return lang.t("连接异常：\(msg)", "Error: \(msg)")
        }
    }
}

public struct DshSessionBinding: Codable, Hashable, Sendable {
    public let argoSessionId: String
    public let dshSessionId: String
    public let dshFingerprint: String
    public var resumeState: String
    public let workspacePath: String
    public let modelLabel: String
    public var lastTraceId: String?
    public var contextUsed: Int?
    public var contextSize: Int?

    public init(
        argoSessionId: String,
        dshSessionId: String,
        dshFingerprint: String,
        resumeState: String,
        workspacePath: String,
        modelLabel: String,
        lastTraceId: String? = nil,
        contextUsed: Int? = nil,
        contextSize: Int? = nil
    ) {
        self.argoSessionId = argoSessionId
        self.dshSessionId = dshSessionId
        self.dshFingerprint = dshFingerprint
        self.resumeState = resumeState
        self.workspacePath = workspacePath
        self.modelLabel = modelLabel
        self.lastTraceId = lastTraceId
        self.contextUsed = contextUsed
        self.contextSize = contextSize
    }

    public func resumeLabel(_ lang: AppLanguage) -> String {
        switch resumeState {
        case "resumed": return lang.t("已核实沿用原会话", "Verified resumed session")
        case "new": return lang.t("已新建 DSH 会话", "New DSH session")
        case "forked": return lang.t("已新建隔离会话", "New isolated session")
        default: return lang.t("尚未核实", "Unverified")
        }
    }
}

public struct DshDocPayload: Codable, Sendable {
    public let id: String
    public let name: String
    public let version: Int
    public let body: String

    public init(id: String, name: String, version: Int, body: String) {
        self.id = id
        self.name = name
        self.version = version
        self.body = body
    }
}

public struct DshHealthResponse: Codable, Sendable {
    public let ok: Bool
    public let mode: String?
    public let runtimeMode: String?
    public let dshVersion: String?
    public let permissionMode: String?
    public let capabilities: [String]?
    public let defaultModel: String?
}

public struct TodoPlanItem: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public var content: String
    public var status: String

    public init(id: String, content: String, status: String) {
        self.id = id
        self.content = content
        self.status = status
    }
}

public struct WorkspaceArtifact: Identifiable, Codable, Hashable, Sendable {
    public var id: String { path }
    public let path: String
    public let name: String
    public let sizeBytes: Int
    public let ext: String
    public let isOutput: Bool
    public let updatedAt: String

    public init(path: String, name: String, sizeBytes: Int, ext: String, isOutput: Bool, updatedAt: String) {
        self.path = path
        self.name = name
        self.sizeBytes = sizeBytes
        self.ext = ext
        self.isOutput = isOutput
        self.updatedAt = updatedAt
    }
}

public struct ToolStepCard: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let name: String
    public var status: String
    public var category: String?
    public var userLabelZh: String?
    public var userLabelEn: String?
    public var userDetail: String?
    public var technicalDetail: String?
    public var errorMessage: String?
    public var inputPreview: String
    public var outputPreview: String

    public init(
        id: String,
        name: String,
        status: String,
        category: String? = nil,
        userLabelZh: String? = nil,
        userLabelEn: String? = nil,
        userDetail: String? = nil,
        technicalDetail: String? = nil,
        errorMessage: String? = nil,
        inputPreview: String = "",
        outputPreview: String = ""
    ) {
        self.id = id
        self.name = name
        self.status = status
        self.category = category
        self.userLabelZh = userLabelZh
        self.userLabelEn = userLabelEn
        self.userDetail = userDetail
        self.technicalDetail = technicalDetail
        self.errorMessage = errorMessage
        self.inputPreview = inputPreview
        self.outputPreview = outputPreview
    }

    /// Always returns a clean natural-language label (even for legacy records without server-side labels).
    public func displayLabel(_ lang: AppLanguage) -> String {
        if lang == .en, let en = userLabelEn, !en.isEmpty { return en }
        if lang == .zh, let zh = userLabelZh, !zh.isEmpty { return zh }
        let lower = name.lowercased()
        let done = status == "completed"
        let err = status == "denied"
        if lower.contains("todo") || lower.contains("plan") {
            return lang.t(done ? "已更新执行计划" : "正在梳理执行计划", done ? "Updated plan" : "Planning steps")
        }
        if lower.contains("web") || lower.contains("search") || lower.contains("fetch") {
            return lang.t(err ? "联网访问未成功" : (done ? "已完成联网检索" : "正在联网检索资料"), err ? "Web access failed" : (done ? "Completed web search" : "Searching web"))
        }
        if lower.contains("write") || lower.contains("edit") {
            return lang.t(err ? "写入交付文件未成功" : (done ? "已生成交付文件" : "正在撰写交付文件"), err ? "Failed to write file" : (done ? "Saved deliverable" : "Writing deliverable"))
        }
        if lower.contains("read") || lower.contains("glob") || lower.contains("grep") || lower == "ls" {
            return lang.t(err ? "读取资料未成功" : (done ? "已阅读工作区资料" : "正在阅读工作区资料"), err ? "Could not read source" : (done ? "Read workspace source" : "Reading source"))
        }
        if lower.contains("bash") || lower.contains("shell") || lower.contains("pwsh") {
            return lang.t(err ? "本地分析处理遇到问题" : (done ? "已完成数据整理与验证" : "正在整理并验证数据"), err ? "Analysis issue" : (done ? "Completed analysis" : "Analyzing data"))
        }
        return lang.t(err ? "该步骤未成功" : (done ? "已完成当前步骤" : "正在处理当前步骤"), err ? "Step failed" : (done ? "Completed step" : "Working on step"))
    }

    public var resolvedTechnicalDetail: String {
        if let tech = technicalDetail, !tech.isEmpty { return tech }
        var parts: [String] = [name]
        if !inputPreview.isEmpty { parts.append(inputPreview) }
        if !outputPreview.isEmpty { parts.append("--- result ---\n\(outputPreview)") }
        return parts.joined(separator: "\n")
    }
}

public struct SuperAgentMission: Identifiable, Hashable, Sendable {
    public let id: String
    public let spaceId: String
    public let argoSessionId: String
    public var title: String
    public var prompt: String
    public var status: String
    public var dshSessionId: String?
    public var dshFingerprint: String?
    public var workspacePath: String?
    public var modelLabel: String?
    public var activeRunId: String?
    public var planItems: [TodoPlanItem] = []
    public var toolSteps: [ToolStepCard] = []
    public var thinkingText: String = ""
    public var responseText: String = ""
    public var artifacts: [WorkspaceArtifact] = []
    public var selectedArtifactPath: String?
    public var selectedArtifactContent: String?
    public var contextUsed: Int?
    public var contextSize: Int?
    public var updatedAt: Date = Date()

    public init(
        id: String = "SA-\(UUID().uuidString.prefix(6).uppercased())",
        spaceId: String,
        argoSessionId: String? = nil,
        title: String,
        prompt: String,
        status: String = "submitted"
    ) {
        self.id = id
        self.spaceId = spaceId
        self.argoSessionId = argoSessionId ?? id
        self.title = title
        self.prompt = prompt
        self.status = status
    }
}

public struct ArtifactContentResponse: Codable, Sendable {
    public let path: String
    public let content: String
    public let sizeBytes: Int
    public let truncated: Bool
}

public struct SuperAgentPolicy: Codable, Hashable, Sendable {
    public var version: Int
    public var acceptMode: String
    public var maxConcurrency: Int
    public var routerModel: String
    public var workerModel: String

    public init(version: Int = 1, acceptMode: String = "auto", maxConcurrency: Int = 3, routerModel: String = "deepseek-account/deepseek-flash", workerModel: String = "deepseek-account/deepseek-flash") {
        self.version = version
        self.acceptMode = acceptMode
        self.maxConcurrency = maxConcurrency
        self.routerModel = routerModel
        self.workerModel = workerModel
    }
}

public struct TicketMandate: Codable, Hashable, Sendable {
    public let policyVersion: Int
    public let acceptMode: String
    public let scope: String
    public let sourceKind: String
    public let actorId: String
    public let matchedRule: String
    public let grantedAt: String
    public var withdrawnAt: String?
}

public struct EvalDecision: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let triggerId: String
    public let sourceKind: String
    public let actorId: String
    public let summary: String
    public let decision: String
    public let reason: String
    public let policyVersion: Int
    public let ticketId: String?
    public let createdAt: String
}

public struct TicketMessage: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let role: String
    public let actorId: String
    public let text: String
    public let timestamp: String
}

public struct AgentActivityItem: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let title: String
    public let subtitle: String
    public let status: String
    public let timestamp: String
    public let chatId: String?
}

public struct AgentApprovalItem: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let title: String
    public let action: String?
    public let target: String?
    public let purpose: String?
    public let detail: String
    public let technicalDetail: String?
    public let scope: String
    public let kind: String
    public let timestamp: String
}

public struct AgentGoalDocLink: Identifiable, Codable, Hashable, Sendable {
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

public struct AgentGoalSubGoal: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public var title: String
    public var done: Bool
    public var updatedAt: String

    public init(id: String = UUID().uuidString, title: String, done: Bool = false, updatedAt: String = "") {
        self.id = id
        self.title = title
        self.done = done
        self.updatedAt = updatedAt
    }
}

public struct AgentGoalDiscussion: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let actorId: String
    public let text: String
    public let createdAt: String
}

public struct AgentGoalArtifactLink: Identifiable, Codable, Hashable, Sendable {
    public var id: String { "\(ticketId):\(path)" }
    public let ticketId: String
    public let name: String
    public let path: String
}

public struct AgentGoalItem: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public var title: String
    public var description: String
    public var category: String
    public var status: String
    public var linkedDocs: [AgentGoalDocLink]
    public var updatedAt: String
    public var orgId: String?
    public var spaceId: String?
    public var ownerId: String?
    public var isolationScope: String?
    public var subGoals: [AgentGoalSubGoal]?
    public var discussions: [AgentGoalDiscussion]?
    public var linkedRunIds: [String]?
    public var linkedArtifacts: [AgentGoalArtifactLink]?
    public var linkedWorkIds: [String]?
}

public struct AgentScheduledTask: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let title: String
    public let scheduleLabel: String
    public let cadence: String
    public var enabled: Bool
}

public struct AgentInboxMessage: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let from: String
    public let subject: String
    public let preview: String
    public let receivedAt: String
    public var read: Bool
}

public struct AgentDocumentBlob: Codable, Hashable, Sendable {
    public var content: String
    public var updatedAt: String

    public init(content: String = "", updatedAt: String = "") {
        self.content = content
        self.updatedAt = updatedAt
    }
}

public struct AgentFeedSourceRef: Identifiable, Codable, Hashable, Sendable {
    public var id: String { "\(kind):\(sourceId)" }
    public let kind: String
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
}

public struct AgentFeedItem: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let kind: String // "idea" (legacy may contain "feed")
    public let category: String
    public let title: String
    public let summary: String
    public var rationale: String?
    public var sources: [AgentFeedSourceRef]?
    public var suggestedPrompt: String?
    public var actionPrompt: String?
    public var liked: Bool
    public var feedback: String? // "more_like_this" | "not_interested"
    public var adoptionState: String? // "none" | "drafted" | "adopted"
    public var adoptedRunId: String?
    public var orgId: String?
    public var spaceId: String?
    public var actorId: String?
    public let createdAt: String

    public var effectivePrompt: String? {
        if let s = suggestedPrompt, !s.isEmpty { return s }
        if let a = actionPrompt, !a.isEmpty { return a }
        return nil
    }

    public init(
        id: String,
        kind: String,
        category: String,
        title: String,
        summary: String,
        rationale: String? = nil,
        sources: [AgentFeedSourceRef]? = nil,
        suggestedPrompt: String? = nil,
        actionPrompt: String? = nil,
        liked: Bool = false,
        feedback: String? = nil,
        adoptionState: String? = nil,
        adoptedRunId: String? = nil,
        createdAt: String = ""
    ) {
        self.id = id
        self.kind = kind
        self.category = category
        self.title = title
        self.summary = summary
        self.rationale = rationale
        self.sources = sources
        self.suggestedPrompt = suggestedPrompt ?? actionPrompt
        self.actionPrompt = actionPrompt ?? suggestedPrompt
        self.liked = liked
        self.feedback = feedback
        self.adoptionState = adoptionState
        self.adoptedRunId = adoptedRunId
        self.createdAt = createdAt
    }
}

public struct AgentProfileState: Codable, Hashable, Sendable {
    public var name: String
    public var email: String
    public var inboxEnabled: Bool
    public var soulUpdatedAt: String
    public var memoryUpdatedAt: String
    public var activities: [AgentActivityItem]
    public var approvals: [AgentApprovalItem]
    public var scheduledTasks: [AgentScheduledTask]
    public var inboxMessages: [AgentInboxMessage]
    public var goals: [AgentGoalItem]?
    public var feedInstructions: String?
    public var feedItems: [AgentFeedItem]?
    public var soul: AgentDocumentBlob
    public var memory: AgentDocumentBlob
    public var isolationMode: String?

    public init(
        name: String = "Argo",
        email: String = "",
        inboxEnabled: Bool = false,
        soulUpdatedAt: String = "",
        memoryUpdatedAt: String = "",
        activities: [AgentActivityItem] = [],
        approvals: [AgentApprovalItem] = [],
        scheduledTasks: [AgentScheduledTask] = [],
        inboxMessages: [AgentInboxMessage] = [],
        goals: [AgentGoalItem]? = [],
        feedInstructions: String? = "",
        feedItems: [AgentFeedItem]? = [],
        soul: AgentDocumentBlob = AgentDocumentBlob(),
        memory: AgentDocumentBlob = AgentDocumentBlob()
    ) {
        self.name = name
        self.email = email
        self.inboxEnabled = inboxEnabled
        self.soulUpdatedAt = soulUpdatedAt
        self.memoryUpdatedAt = memoryUpdatedAt
        self.activities = activities
        self.approvals = approvals
        self.scheduledTasks = scheduledTasks
        self.inboxMessages = inboxMessages
        self.goals = goals
        self.feedInstructions = feedInstructions
        self.feedItems = feedItems
        self.soul = soul
        self.memory = memory
    }
}

public struct SuperAgentTicket: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public let chatKind: String?
    public let spaceId: String
    public let argoSessionId: String
    public var title: String
    public var prompt: String
    public var stage: String
    public var outcome: String?
    public var mandate: TicketMandate
    public let evalDecisionId: String
    public var dshSessionId: String?
    public var dshFingerprint: String?
    public var workspacePath: String?
    public var modelLabel: String?
    public var activeRunId: String?
    public var lastTraceId: String?
    public var planItems: [TodoPlanItem]
    public var toolSteps: [ToolStepCard]
    public var thinkingText: String
    public var responseText: String
    public var messages: [TicketMessage]
    public var artifacts: [WorkspaceArtifact]
    public var attentionQuestion: String?
    public var errorDetail: String?
    public var contextUsed: Int?
    public var contextSize: Int?
    public let createdAt: String
    public var updatedAt: String

    public var needsAttention: Bool {
        stage == "awaiting_review" || stage == "awaiting_answer" || stage == "blocked"
    }

    public func stageLabel(_ lang: AppLanguage) -> String {
        switch stage {
        case "awaiting_review": return lang.t("待验收", "Awaiting review")
        case "awaiting_answer": return lang.t("待回答", "Awaiting answer")
        case "blocked": return lang.t("受阻 / 失败", "Blocked")
        case "working": return lang.t("执行中", "Working")
        case "queued": return lang.t("排队中", "Queued")
        case "waiting": return lang.t("等待触发", "Waiting")
        case "ended": return outcome == "stopped_by_person" ? lang.t("已中止", "Stopped") : lang.t("已完成", "Completed")
        default: return stage
        }
    }
}

public struct WorkerSlotsInfo: Codable, Sendable {
    public let used: Int
    public let max: Int
    public let humanPrioritySlotFree: Bool
}

public struct SuperAgentOverviewResponse: Codable, Sendable {
    public let policy: SuperAgentPolicy
    public let slots: WorkerSlotsInfo
    public let tickets: [SuperAgentTicket]
    public let recentEvals: [EvalDecision]
    public let defaultModel: String?
    public let runtimeMode: String?
}

public struct CreateTicketResponse: Codable, Sendable {
    public let accepted: Bool
    public let evalDecision: EvalDecision
    public let ticket: SuperAgentTicket?
    public let run: DshRunStartResponse?
}

public struct ReplyTicketResponse: Codable, Sendable {
    public let ticket: SuperAgentTicket
    public let run: DshRunStartResponse
}

public struct DshRunStartResponse: Codable, Sendable {
    public let runId: String
    public let traceId: String
    public let argoSessionId: String
    public let dshSessionId: String
    public let dshFingerprint: String
    public let resumeState: String
    public let workspacePath: String
    public let modelLabel: String
}

public enum DshStreamEvent: Sendable {
    case status(String)
    case textDelta(String)
    case reasoningDelta(String)
    case tool(
        callId: String,
        name: String,
        status: String,
        category: String?,
        userLabelZh: String?,
        userLabelEn: String?,
        mascotActionZh: String?,
        mascotActionEn: String?,
        userDetail: String?,
        technicalDetail: String?,
        errorMessage: String?,
        inputPreview: String,
        outputPreview: String
    )
    case todoUpdate([TodoPlanItem])
    case artifactsUpdate([WorkspaceArtifact])
    case usage(used: Int, size: Int)
    case permissionDenied(tool: String, reason: String)
    case completed(text: String)
    case stopped(text: String)
    case uncertain(reason: String)
    case failed(error: String)
}

public enum DshRuntimeError: LocalizedError, Sendable {
    case notConnected
    case runtimeNotFound(String)
    case httpError(Int, String)
    case startupFailed(String)

    public var errorDescription: String? {
        switch self {
        case .notConnected:
            return "DSH runtime is not connected"
        case .runtimeNotFound(let detail):
            return "DSH runtime not found: \(detail)"
        case .httpError(let code, let body):
            return "DSH runtime HTTP \(code): \(body)"
        case .startupFailed(let msg):
            return "Failed to start DSH runtime: \(msg)"
        }
    }
}

public struct DshEndpoint: Sendable {
    public let baseURL: URL
    public let token: String

    public init(baseURL: URL, token: String) {
        self.baseURL = baseURL
        self.token = token
    }
}

public final class DshRuntimeClient: Sendable {
    public let endpoint: DshEndpoint

    public init(endpoint: DshEndpoint) {
        self.endpoint = endpoint
    }

    private func makeRequest(path: String, method: String = "GET", body: Data? = nil) -> URLRequest {
        let url = endpoint.baseURL.appendingPathComponent(path)
        var req = URLRequest(url: url)
        req.httpMethod = method
        req.timeoutInterval = 30
        if !endpoint.token.isEmpty {
            req.setValue("Bearer \(endpoint.token)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            req.httpBody = body
            req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        }
        return req
    }

    public func health() async throws -> DshHealthResponse {
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/health"))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(DshHealthResponse.self, from: data)
    }

    public func askSession(
        argoSessionId: String?,
        spaceId: String,
        actorId: String,
        question: String,
        docs: [DshDocPayload],
        language: AppLanguage
    ) async throws -> DshRunStartResponse {
        struct Payload: Encodable {
            let argoSessionId: String?
            let spaceId: String
            let actorId: String
            let question: String
            let docs: [DshDocPayload]
            let language: String
        }
        let body = try JSONEncoder().encode(
            Payload(
                argoSessionId: argoSessionId,
                spaceId: spaceId,
                actorId: actorId,
                question: question,
                docs: docs,
                language: language.rawValue
            )
        )
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/sessions/ask", method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(DshRunStartResponse.self, from: data)
    }

    public func executeTask(
        workId: String,
        taskId: String,
        argoSessionId: String,
        spaceId: String,
        actorId: String,
        mode: String,
        taskTitle: String,
        goal: String,
        instruction: String,
        previousDeliverable: String?,
        reviewNote: String?,
        docs: [DshDocPayload],
        outputLanguage: AppLanguage
    ) async throws -> DshRunStartResponse {
        struct Payload: Encodable {
            let argoSessionId: String
            let spaceId: String
            let actorId: String
            let mode: String
            let taskTitle: String
            let goal: String
            let instruction: String
            let previousDeliverable: String?
            let reviewNote: String?
            let docs: [DshDocPayload]
            let outputLanguage: String
        }
        let body = try JSONEncoder().encode(
            Payload(
                argoSessionId: argoSessionId,
                spaceId: spaceId,
                actorId: actorId,
                mode: mode,
                taskTitle: taskTitle,
                goal: goal,
                instruction: instruction,
                previousDeliverable: previousDeliverable,
                reviewNote: reviewNote,
                docs: docs,
                outputLanguage: outputLanguage.rawValue
            )
        )
        let path = "v1/tasks/\(workId)/\(taskId)/execute"
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: path, method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(DshRunStartResponse.self, from: data)
    }

    public func startSuperAgentRun(
        argoSessionId: String?,
        spaceId: String,
        actorId: String,
        title: String?,
        prompt: String,
        docs: [DshDocPayload],
        language: AppLanguage
    ) async throws -> DshRunStartResponse {
        struct Payload: Encodable {
            let argoSessionId: String?
            let spaceId: String
            let actorId: String
            let title: String?
            let prompt: String
            let docs: [DshDocPayload]
            let language: String
        }
        let body = try JSONEncoder().encode(
            Payload(
                argoSessionId: argoSessionId,
                spaceId: spaceId,
                actorId: actorId,
                title: title,
                prompt: prompt,
                docs: docs,
                language: language.rawValue
            )
        )
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/runs/start", method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(DshRunStartResponse.self, from: data)
    }

    public func readArtifact(argoSessionId: String, relPath: String) async throws -> ArtifactContentResponse {
        var comps = URLComponents(url: endpoint.baseURL.appendingPathComponent("v1/sessions/\(argoSessionId)/files/content"), resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "path", value: relPath)]
        var req = URLRequest(url: comps.url!)
        req.httpMethod = "GET"
        req.timeoutInterval = 15
        if !endpoint.token.isEmpty {
            req.setValue("Bearer \(endpoint.token)", forHTTPHeaderField: "Authorization")
        }
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(ArtifactContentResponse.self, from: data)
    }

    public func saveArtifact(argoSessionId: String, relPath: String, content: String) async throws {
        var comps = URLComponents(url: endpoint.baseURL.appendingPathComponent("v1/sessions/\(argoSessionId)/files/content"), resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "path", value: relPath)]
        var req = URLRequest(url: comps.url!)
        req.httpMethod = "PUT"
        req.timeoutInterval = 15
        if !endpoint.token.isEmpty {
            req.setValue("Bearer \(endpoint.token)", forHTTPHeaderField: "Authorization")
        }
        req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(["content": content])
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
    }

    public func cancelRun(runId: String) async {
        _ = try? await URLSession.shared.data(for: makeRequest(path: "v1/runs/\(runId)/cancel", method: "POST"))
    }

    // MARK: - DeepSeek Super-Agent Router + Worker + Ticket API

    public func superagentOverview(spaceId: String) async throws -> SuperAgentOverviewResponse {
        var comps = URLComponents(url: endpoint.baseURL.appendingPathComponent("v1/superagent/overview"), resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "spaceId", value: spaceId)]
        var req = URLRequest(url: comps.url!)
        req.httpMethod = "GET"
        req.timeoutInterval = 15
        if !endpoint.token.isEmpty {
            req.setValue("Bearer \(endpoint.token)", forHTTPHeaderField: "Authorization")
        }
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(SuperAgentOverviewResponse.self, from: data)
    }

    public func updateSuperagentPolicy(acceptMode: String, maxConcurrency: Int) async throws -> SuperAgentPolicy {
        struct Payload: Encodable {
            let acceptMode: String
            let maxConcurrency: Int
        }
        let body = try JSONEncoder().encode(Payload(acceptMode: acceptMode, maxConcurrency: maxConcurrency))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/superagent/policy", method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(SuperAgentPolicy.self, from: data)
    }

    public func createSuperagentTicket(
        spaceId: String,
        actorId: String,
        title: String?,
        prompt: String,
        docs: [DshDocPayload],
        language: AppLanguage
    ) async throws -> CreateTicketResponse {
        struct Payload: Encodable {
            let spaceId: String
            let actorId: String
            let title: String?
            let prompt: String
            let sourceKind: String
            let explicitMention: Bool
            let docs: [DshDocPayload]
            let language: String
        }
        let body = try JSONEncoder().encode(
            Payload(
                spaceId: spaceId,
                actorId: actorId,
                title: title,
                prompt: prompt,
                sourceKind: "workbench",
                explicitMention: true,
                docs: docs,
                language: language.rawValue
            )
        )
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/superagent/tickets", method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(CreateTicketResponse.self, from: data)
    }

    public func replySuperagentTicket(ticketId: String, actorId: String, message: String, docs: [DshDocPayload] = []) async throws -> ReplyTicketResponse {
        struct Payload: Encodable {
            let actorId: String
            let message: String
            let docs: [DshDocPayload]
        }
        let body = try JSONEncoder().encode(Payload(actorId: actorId, message: message, docs: docs))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/superagent/tickets/\(ticketId)/reply", method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(ReplyTicketResponse.self, from: data)
    }

    public func approveSuperagentTicket(ticketId: String) async throws -> SuperAgentTicket {
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/superagent/tickets/\(ticketId)/approve", method: "POST"))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(SuperAgentTicket.self, from: data)
    }

    public func stopSuperagentTicket(ticketId: String) async throws -> SuperAgentTicket {
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/superagent/tickets/\(ticketId)/stop", method: "POST"))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(SuperAgentTicket.self, from: data)
    }

    // MARK: - Agent Profile (Activity / Approvals / Identity: SOUL & MEMORY / Goals / Ideas)

    private func scopeQuery(orgId: String?, spaceId: String?, actorId: String?) -> String {
        var parts: [String] = []
        if let o = orgId, !o.isEmpty { parts.append("orgId=\(o.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? o)") }
        if let s = spaceId, !s.isEmpty { parts.append("spaceId=\(s.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? s)") }
        if let a = actorId, !a.isEmpty { parts.append("actorId=\(a.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? a)") }
        return parts.isEmpty ? "" : "?" + parts.joined(separator: "&")
    }

    public func getAgentProfile(orgId: String? = nil, spaceId: String? = nil, actorId: String? = nil) async throws -> AgentProfileState {
        let qs = scopeQuery(orgId: orgId, spaceId: spaceId, actorId: actorId)
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/profile\(qs)"))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentProfileState.self, from: data)
    }

    public func updateAgentIdentity(name: String? = nil, email: String? = nil, inboxEnabled: Bool? = nil) async throws -> AgentProfileState {
        struct Payload: Encodable {
            let name: String?
            let email: String?
            let inboxEnabled: Bool?
        }
        let body = try JSONEncoder().encode(Payload(name: name, email: email, inboxEnabled: inboxEnabled))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/identity", method: "PUT", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentProfileState.self, from: data)
    }

    public func saveAgentSoul(content: String, orgId: String? = nil, spaceId: String? = nil, actorId: String? = nil) async throws -> AgentDocumentBlob {
        struct Payload: Encodable { let content: String; let orgId: String?; let spaceId: String?; let actorId: String? }
        let body = try JSONEncoder().encode(Payload(content: content, orgId: orgId, spaceId: spaceId, actorId: actorId))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/soul", method: "PUT", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentDocumentBlob.self, from: data)
    }

    public func saveAgentMemory(content: String, orgId: String? = nil, spaceId: String? = nil, actorId: String? = nil) async throws -> AgentDocumentBlob {
        struct Payload: Encodable { let content: String; let orgId: String?; let spaceId: String?; let actorId: String? }
        let body = try JSONEncoder().encode(Payload(content: content, orgId: orgId, spaceId: spaceId, actorId: actorId))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/memory", method: "PUT", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentDocumentBlob.self, from: data)
    }

    public func toggleScheduledTask(id: String, enabled: Bool) async throws -> AgentScheduledTask {
        let body = try JSONEncoder().encode(["enabled": enabled])
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/scheduled-tasks/\(id)/toggle", method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentScheduledTask.self, from: data)
    }

    public func runScheduledTaskNow(id: String, spaceId: String, actorId: String) async throws -> ReplyTicketResponse {
        let body = try JSONEncoder().encode(["spaceId": spaceId, "actorId": actorId])
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/scheduled-tasks/\(id)/run", method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(ReplyTicketResponse.self, from: data)
    }

    public func markInboxMessageRead(id: String) async {
        _ = try? await URLSession.shared.data(for: makeRequest(path: "v1/agent/inbox/\(id)/read", method: "POST"))
    }

    public func saveFeedInstructions(_ instructions: String, orgId: String? = nil, spaceId: String? = nil, actorId: String? = nil) async throws -> String {
        struct Payload: Encodable { let feedInstructions: String; let instructions: String; let orgId: String?; let spaceId: String?; let actorId: String? }
        let body = try JSONEncoder().encode(Payload(feedInstructions: instructions, instructions: instructions, orgId: orgId, spaceId: spaceId, actorId: actorId))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/feed-instructions", method: "PUT", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        struct Resp: Decodable { let feedInstructions: String?; let instructions: String? }
        let decoded = try JSONDecoder().decode(Resp.self, from: data)
        return decoded.feedInstructions ?? decoded.instructions ?? instructions
    }

    public func generateFeedAndIdeas(orgId: String? = nil, spaceId: String, actorId: String, docs: [DshDocPayload], language: AppLanguage) async throws -> [AgentFeedItem] {
        struct Payload: Encodable {
            let orgId: String?
            let spaceId: String
            let actorId: String
            let docs: [DshDocPayload]
            let language: String
        }
        struct Resp: Decodable {
            let items: [AgentFeedItem]
            let allItems: [AgentFeedItem]?
        }
        let body = try JSONEncoder().encode(Payload(orgId: orgId, spaceId: spaceId, actorId: actorId, docs: docs, language: language.rawValue))
        var req = makeRequest(path: "v1/agent/feed/generate", method: "POST", body: body)
        req.timeoutInterval = 90
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        let decoded = try JSONDecoder().decode(Resp.self, from: data)
        return decoded.allItems ?? decoded.items
    }

    public func toggleFeedLike(id: String, orgId: String? = nil, spaceId: String? = nil, actorId: String? = nil) async throws -> AgentFeedItem {
        struct Payload: Encodable { let orgId: String?; let spaceId: String?; let actorId: String? }
        let body = try JSONEncoder().encode(Payload(orgId: orgId, spaceId: spaceId, actorId: actorId))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/feed/\(id)/like", method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentFeedItem.self, from: data)
    }

    public func setFeedFeedback(id: String, feedback: String?, orgId: String? = nil, spaceId: String? = nil, actorId: String? = nil) async throws -> AgentFeedItem {
        struct Payload: Encodable { let feedback: String?; let orgId: String?; let spaceId: String?; let actorId: String? }
        let body = try JSONEncoder().encode(Payload(feedback: feedback, orgId: orgId, spaceId: spaceId, actorId: actorId))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/feed/\(id)/feedback", method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentFeedItem.self, from: data)
    }

    public func setFeedAdoption(id: String, adoptionState: String, adoptedRunId: String? = nil, orgId: String? = nil, spaceId: String? = nil, actorId: String? = nil) async throws -> AgentFeedItem {
        struct Payload: Encodable { let adoptionState: String; let adoptedRunId: String?; let orgId: String?; let spaceId: String?; let actorId: String? }
        let body = try JSONEncoder().encode(Payload(adoptionState: adoptionState, adoptedRunId: adoptedRunId, orgId: orgId, spaceId: spaceId, actorId: actorId))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/feed/\(id)/adopt", method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentFeedItem.self, from: data)
    }

    public func renameSuperagentTicket(ticketId: String, title: String) async throws -> SuperAgentTicket {
        let body = try JSONEncoder().encode(["title": title])
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/superagent/tickets/\(ticketId)", method: "PATCH", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(SuperAgentTicket.self, from: data)
    }

    public func deleteSuperagentTicket(ticketId: String) async throws {
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/superagent/tickets/\(ticketId)", method: "DELETE"))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
    }

    public func createAgentGoal(
        title: String,
        description: String,
        category: String,
        linkedDocs: [AgentGoalDocLink],
        orgId: String? = nil,
        spaceId: String? = nil,
        ownerId: String? = nil,
        linkedRunIds: [String]? = nil
    ) async throws -> AgentGoalItem {
        struct Payload: Encodable {
            let title: String
            let description: String
            let category: String
            let linkedDocs: [AgentGoalDocLink]
            let orgId: String?
            let spaceId: String?
            let ownerId: String?
            let linkedRunIds: [String]?
        }
        let body = try JSONEncoder().encode(
            Payload(title: title, description: description, category: category, linkedDocs: linkedDocs, orgId: orgId, spaceId: spaceId, ownerId: ownerId, linkedRunIds: linkedRunIds)
        )
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/goals", method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentGoalItem.self, from: data)
    }

    public func updateAgentGoalStatus(id: String, status: String, orgId: String? = nil, spaceId: String? = nil) async throws -> AgentGoalItem {
        struct Payload: Encodable { let status: String; let orgId: String?; let spaceId: String? }
        let body = try JSONEncoder().encode(Payload(status: status, orgId: orgId, spaceId: spaceId))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/goals/\(id)", method: "PATCH", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentGoalItem.self, from: data)
    }

    public func updateAgentGoalSubGoals(id: String, subGoals: [AgentGoalSubGoal], orgId: String? = nil, spaceId: String? = nil) async throws -> AgentGoalItem {
        struct Payload: Encodable { let subGoals: [AgentGoalSubGoal]; let orgId: String?; let spaceId: String? }
        let body = try JSONEncoder().encode(Payload(subGoals: subGoals, orgId: orgId, spaceId: spaceId))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/goals/\(id)", method: "PATCH", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentGoalItem.self, from: data)
    }

    public func updateAgentGoalRuns(id: String, linkedRunIds: [String], orgId: String? = nil, spaceId: String? = nil) async throws -> AgentGoalItem {
        struct Payload: Encodable { let linkedRunIds: [String]; let orgId: String?; let spaceId: String? }
        let body = try JSONEncoder().encode(Payload(linkedRunIds: linkedRunIds, orgId: orgId, spaceId: spaceId))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/goals/\(id)", method: "PATCH", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentGoalItem.self, from: data)
    }

    public func addAgentGoalDiscussion(id: String, actorId: String, text: String, orgId: String? = nil, spaceId: String? = nil) async throws -> AgentGoalItem {
        struct Payload: Encodable { let actorId: String; let text: String; let orgId: String?; let spaceId: String? }
        let body = try JSONEncoder().encode(Payload(actorId: actorId, text: text, orgId: orgId, spaceId: spaceId))
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/agent/goals/\(id)/discussions", method: "POST", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            throw DshRuntimeError.httpError(code, String(data: data, encoding: .utf8) ?? "")
        }
        return try JSONDecoder().decode(AgentGoalItem.self, from: data)
    }

    public func streamEvents(runId: String) -> AsyncThrowingStream<DshStreamEvent, Error> {
        let req = makeRequest(path: "v1/runs/\(runId)/events")
        return AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    let (bytes, resp) = try await URLSession.shared.bytes(for: req)
                    guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                        let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
                        continuation.finish(throwing: DshRuntimeError.httpError(code, "SSE connection failed"))
                        return
                    }
                    for try await line in bytes.lines {
                        if Task.isCancelled { break }
                        guard line.hasPrefix("data: ") else { continue }
                        let jsonStr = String(line.dropFirst(6))
                        guard let data = jsonStr.data(using: .utf8),
                              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                              let type = obj["type"] as? String else {
                            continue
                        }
                        let payload = obj["payload"] as? [String: Any] ?? [:]
                        switch type {
                        case "status":
                            if let s = payload["status"] as? String {
                                continuation.yield(.status(s))
                            }
                        case "text_delta":
                            if let t = payload["text"] as? String {
                                continuation.yield(.textDelta(t))
                            }
                        case "reasoning_delta":
                            if let t = payload["text"] as? String {
                                continuation.yield(.reasoningDelta(t))
                            }
                        case "tool":
                            let callId = payload["callId"] as? String ?? UUID().uuidString
                            let name = payload["name"] as? String ?? "tool"
                            let status = payload["status"] as? String ?? "in_progress"
                            let category = payload["category"] as? String
                            let userLabelZh = payload["userLabelZh"] as? String
                            let userLabelEn = payload["userLabelEn"] as? String
                            let mascotActionZh = payload["mascotActionZh"] as? String
                            let mascotActionEn = payload["mascotActionEn"] as? String
                            let userDetail = payload["userDetail"] as? String
                            let technicalDetail = payload["technicalDetail"] as? String
                            let errorMessage = payload["errorMessage"] as? String
                            let inputPreview = payload["inputPreview"] as? String ?? ""
                            let outputPreview = payload["outputPreview"] as? String ?? ""
                            continuation.yield(.tool(
                                callId: callId,
                                name: name,
                                status: status,
                                category: category,
                                userLabelZh: userLabelZh,
                                userLabelEn: userLabelEn,
                                mascotActionZh: mascotActionZh,
                                mascotActionEn: mascotActionEn,
                                userDetail: userDetail,
                                technicalDetail: technicalDetail,
                                errorMessage: errorMessage,
                                inputPreview: inputPreview,
                                outputPreview: outputPreview
                            ))
                        case "todo_update":
                            if let rawItems = payload["items"],
                               let itemData = try? JSONSerialization.data(withJSONObject: rawItems),
                               let items = try? JSONDecoder().decode([TodoPlanItem].self, from: itemData) {
                                continuation.yield(.todoUpdate(items))
                            }
                        case "artifacts_update":
                            if let rawArts = payload["artifacts"],
                               let artData = try? JSONSerialization.data(withJSONObject: rawArts),
                               let arts = try? JSONDecoder().decode([WorkspaceArtifact].self, from: artData) {
                                continuation.yield(.artifactsUpdate(arts))
                            }
                        case "usage":
                            if let used = payload["used"] as? Int, let size = payload["size"] as? Int {
                                continuation.yield(.usage(used: used, size: size))
                            }
                        case "permission_denied":
                            let tool = payload["toolName"] as? String ?? "tool"
                            let reason = payload["reason"] as? String ?? "Denied"
                            continuation.yield(.permissionDenied(tool: tool, reason: reason))
                        case "completed":
                            let text = payload["text"] as? String ?? ""
                            continuation.yield(.completed(text: text))
                        case "stopped":
                            let text = payload["text"] as? String ?? ""
                            continuation.yield(.stopped(text: text))
                        case "uncertain":
                            let reason = payload["reason"] as? String ?? "Uncertain state"
                            continuation.yield(.uncertain(reason: reason))
                        case "failed":
                            let err = payload["error"] as? String ?? "Run failed"
                            continuation.yield(.failed(error: err))
                        default:
                            break
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in
                task.cancel()
            }
        }
    }
}

/// Manages the embedded single-process DSH runtime lifecycle on macOS.
/// Priority:
/// 1. Already-running manual gateway at http://127.0.0.1:4310 (dev convenience)
/// 2. Bundled runtime inside Argo.app/Contents/Resources/runtime (zero-CLI distribution)
/// 3. Repo sibling ../runtime/dist/launcher.js (local development)
@MainActor
public final class DshRuntimeSupervisor {
    private var process: Process?
    public private(set) var client: DshRuntimeClient?

    public init() {}

    public func ensureStarted() async throws -> (DshRuntimeClient, DshHealthResponse) {
        if let existing = client {
            if let health = try? await existing.health(), health.ok {
                return (existing, health)
            }
        }

        // 1. Check if a dev runtime is already listening on default port 4310
        if ProcessInfo.processInfo.environment["ARGO_SKIP_DEV_GATEWAY"] != "1",
           let defaultURL = URL(string: "http://127.0.0.1:4310") {
            let probe = DshRuntimeClient(endpoint: DshEndpoint(baseURL: defaultURL, token: ""))
            if let health = try? await probe.health(), health.ok {
                self.client = probe
                return (probe, health)
            }
        }

        // 2. Locate embedded or sibling runtime + portable/local node binary
        let (nodeExec, launcherPath, runtimeDir) = try resolveRuntimePaths()
        let token = "argo-\(UUID().uuidString.replacingOccurrences(of: "-", with: "").prefix(16))"

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodeExec)
        proc.arguments = [launcherPath]
        proc.currentDirectoryURL = URL(fileURLWithPath: runtimeDir)

        var env = ProcessInfo.processInfo.environment
        env["ARGO_RUNTIME_HOST"] = "127.0.0.1"
        env["ARGO_RUNTIME_PORT"] = "0"
        env["ARGO_RUNTIME_TOKEN"] = token
        proc.environment = env

        let stdoutPipe = Pipe()
        let stderrPipe = Pipe()
        proc.standardOutput = stdoutPipe
        proc.standardError = stderrPipe

        try proc.run()
        self.process = proc

        // Wait for the single JSON handshake line: {"type":"argo-runtime-ready",...}
        let endpoint = try await waitForHandshake(pipe: stdoutPipe, process: proc, fallbackToken: token)
        let newClient = DshRuntimeClient(endpoint: endpoint)
        let health = try await newClient.health()
        self.client = newClient
        return (newClient, health)
    }

    public func stop() {
        if let proc = process {
            let rootPid = proc.processIdentifier
            if rootPid > 0 {
                let descendants = Self.descendantPIDs(of: rootPid)
                for pid in descendants.reversed() {
                    _ = Darwin.kill(pid, SIGTERM)
                }
                if proc.isRunning {
                    proc.terminate()
                }

                // Give the launcher and DSH child processes a brief window to flush state cleanly
                let deadline = Date().addingTimeInterval(1.5)
                while Date() < deadline {
                    let alive = Self.alivePIDs([rootPid] + descendants)
                    if alive.isEmpty { break }
                    Thread.sleep(forTimeInterval: 0.05)
                }

                // Force-kill only any stubborn survivors spawned under this app's runtime subtree
                let survivors = Self.alivePIDs(Self.descendantPIDs(of: rootPid) + descendants + [rootPid])
                for pid in survivors.reversed() {
                    _ = Darwin.kill(pid, SIGKILL)
                }
            } else if proc.isRunning {
                proc.terminate()
            }
        }
        process = nil
        client = nil
    }

    private static func descendantPIDs(of rootPid: pid_t) -> [pid_t] {
        let ps = Process()
        ps.executableURL = URL(fileURLWithPath: "/bin/ps")
        ps.arguments = ["-axo", "pid=,ppid="]
        let pipe = Pipe()
        ps.standardOutput = pipe
        ps.standardError = FileHandle.nullDevice
        guard (try? ps.run()) != nil else { return [] }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        ps.waitUntilExit()
        guard let output = String(data: data, encoding: .utf8) else { return [] }

        var childrenByParent: [pid_t: [pid_t]] = [:]
        for line in output.split(separator: "\n") {
            let parts = line.split(whereSeparator: \.isWhitespace)
            guard parts.count >= 2,
                  let pid = pid_t(parts[0]),
                  let ppid = pid_t(parts[1]) else { continue }
            childrenByParent[ppid, default: []].append(pid)
        }

        var result: [pid_t] = []
        var queue: [pid_t] = [rootPid]
        var visited: Set<pid_t> = [rootPid]
        while !queue.isEmpty {
            let current = queue.removeFirst()
            for child in childrenByParent[current] ?? [] where !visited.contains(child) {
                visited.insert(child)
                result.append(child)
                queue.append(child)
            }
        }
        return result
    }

    private static func alivePIDs(_ pids: [pid_t]) -> [pid_t] {
        var seen = Set<pid_t>()
        var alive: [pid_t] = []
        for pid in pids where pid > 0 && !seen.contains(pid) {
            seen.insert(pid)
            if Darwin.kill(pid, 0) == 0 || errno == EPERM {
                alive.append(pid)
            }
        }
        return alive
    }

    private func waitForHandshake(pipe: Pipe, process: Process, fallbackToken: String) async throws -> DshEndpoint {
        try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                let handle = pipe.fileHandleForReading
                var buffer = Data()
                let deadline = Date().addingTimeInterval(25)

                while Date() < deadline {
                    if !process.isRunning {
                        continuation.resume(throwing: DshRuntimeError.startupFailed("Runtime process exited before ready"))
                        return
                    }
                    let chunk = handle.availableData
                    if chunk.isEmpty {
                        Thread.sleep(forTimeInterval: 0.05)
                        continue
                    }
                    buffer.append(chunk)
                    while let nl = buffer.firstIndex(of: 0x0A) {
                        let lineData = buffer.subdata(in: 0..<nl)
                        buffer.removeSubrange(0...nl)
                        if let obj = try? JSONSerialization.jsonObject(with: lineData) as? [String: Any],
                           obj["type"] as? String == "argo-runtime-ready",
                           let host = obj["host"] as? String,
                           let port = obj["port"] as? Int,
                           let url = URL(string: "http://\(host):\(port)") {
                            let tok = (obj["token"] as? String) ?? fallbackToken
                            continuation.resume(returning: DshEndpoint(baseURL: url, token: tok))
                            return
                        }
                    }
                }
                continuation.resume(throwing: DshRuntimeError.startupFailed("Timed out waiting for DSH runtime handshake"))
            }
        }
    }

    private func resolveRuntimePaths() throws -> (node: String, launcher: String, runtimeDir: String) {
        let fm = FileManager.default
        var candidateDirs: [String] = []

        // 0. Upgradeable runtime active/previous slots via RuntimeBundleResolver
        if let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first {
            let runtimeRoot = appSupport.appendingPathComponent("argo/runtime", isDirectory: true)
            let bundledDir = Bundle.main.resourceURL?.appendingPathComponent("runtime", isDirectory: true)
            let resolver = RuntimeBundleResolver(runtimeRootURL: runtimeRoot, bundledRuntimeDirectoryURL: bundledDir)
            if let resolved = try? resolver.resolve(), resolved.source != .bundled {
                candidateDirs.append(resolved.runtimeDirectoryURL.path)
            }
        }

        // A. Embedded inside Argo.app/Contents/Resources/runtime
        if let resURL = Bundle.main.resourceURL {
            candidateDirs.append(resURL.appendingPathComponent("runtime").path)
        }
        // B. Dev workspace sibling relative to current directory or executable
        let cwd = fm.currentDirectoryPath
        candidateDirs.append((cwd as NSString).appendingPathComponent("runtime"))
        candidateDirs.append(((cwd as NSString).deletingLastPathComponent as NSString).appendingPathComponent("runtime"))

        if let execURL = Bundle.main.executableURL {
            var dir = execURL.deletingLastPathComponent()
            for _ in 0..<8 {
                candidateDirs.append(dir.appendingPathComponent("runtime").path)
                dir = dir.deletingLastPathComponent()
            }
        }

        for dir in candidateDirs {
            let launcher = (dir as NSString).appendingPathComponent("dist/launcher.js")
            guard fm.fileExists(atPath: launcher) else { continue }

            // Prefer bundled portable node inside runtime/bin/node
            let bundledNode = (dir as NSString).appendingPathComponent("bin/node")
            if fm.isExecutableFile(atPath: bundledNode) {
                return (bundledNode, launcher, dir)
            }
            if let systemNode = findLocalNodeBinary() {
                return (systemNode, launcher, dir)
            }
            throw DshRuntimeError.runtimeNotFound("Found runtime at \(dir) but no Node.js binary")
        }

        throw DshRuntimeError.runtimeNotFound("Build runtime/ first (cd runtime && npm run build) or bundle with --with-runtime")
    }

    private func findLocalNodeBinary() -> String? {
        let fm = FileManager.default
        let envPaths = (ProcessInfo.processInfo.environment["PATH"] ?? "")
            .split(separator: ":")
            .map { "\($0)/node" }
        let extraCandidates = [
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            "\(NSHomeDirectory())/language/node/versions/node/v24.14.0/bin/node",
        ]
        for candidate in envPaths + extraCandidates {
            if fm.isExecutableFile(atPath: candidate) {
                return candidate
            }
        }
        return nil
    }
}

// MARK: - Unified Argo Protocol (BYOK apiKey + baseUrl & Super-Agent Worker Pool)

public struct ArgoProviderConfigView: Codable, Sendable {
    public let configured: Bool
    public let baseUrl: String
    public let `protocol`: String
    public let model: String
    public let apiKeySet: Bool
    public let apiKeyMasked: String
    public let availableModels: [String]
    public let source: String
}

public struct ArgoProviderTestResult: Codable, Sendable {
    public let ok: Bool
    public let status: Int?
    public let latencyMs: Int
    public let resolvedProtocol: String
    public let endpoint: String
    public let models: [String]
    public let error: String?
}

public struct ArgoStarboatAggregate: Codable, Sendable {
    public let state: String
    public let activeCount: Int
    public let queuedCount: Int
    public let pendingReviewCount: Int
    public let pendingAnswerCount: Int
    public let pendingApprovalCount: Int
    public let blockedCount: Int
}

public struct ArgoPoolSnapshot: Codable, Sendable {
    public let supervisorId: String
    public let maxWorkers: Int
    public let activeCount: Int
    public let queuedCount: Int
    public let attentionCount: Int
    public let idleCapacity: Int
    public let starboat: ArgoStarboatAggregate
}

extension DshRuntimeClient {
    public func getProviderConfig() async throws -> ArgoProviderConfigView {
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/config"))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw DshRuntimeError.httpError((resp as? HTTPURLResponse)?.statusCode ?? 0, "GET /v1/config failed")
        }
        return try JSONDecoder().decode(ArgoProviderConfigView.self, from: data)
    }

    public func saveProviderConfig(baseUrl: String, apiKey: String? = nil, model: String? = nil, protocolName: String? = nil) async throws -> ArgoProviderConfigView {
        var payload: [String: Any] = ["baseUrl": baseUrl]
        if let apiKey { payload["apiKey"] = apiKey }
        if let model, !model.isEmpty { payload["model"] = model }
        if let protocolName, !protocolName.isEmpty { payload["protocol"] = protocolName }
        let body = try JSONSerialization.data(withJSONObject: payload)
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/config", method: "PUT", body: body))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw DshRuntimeError.httpError((resp as? HTTPURLResponse)?.statusCode ?? 0, String(data: data, encoding: .utf8) ?? "PUT /v1/config failed")
        }
        return try JSONDecoder().decode(ArgoProviderConfigView.self, from: data)
    }

    public func testProviderConfig(baseUrl: String? = nil, apiKey: String? = nil, protocolName: String? = nil) async throws -> ArgoProviderTestResult {
        var payload: [String: Any] = [:]
        if let baseUrl, !baseUrl.isEmpty { payload["baseUrl"] = baseUrl }
        if let apiKey, !apiKey.isEmpty { payload["apiKey"] = apiKey }
        if let protocolName, !protocolName.isEmpty { payload["protocol"] = protocolName }
        let body = try JSONSerialization.data(withJSONObject: payload)
        let (data, _) = try await URLSession.shared.data(for: makeRequest(path: "v1/config/test", method: "POST", body: body))
        return try JSONDecoder().decode(ArgoProviderTestResult.self, from: data)
    }

    public func fetchPoolOverview(spaceId: String? = nil) async throws -> ArgoPoolSnapshot {
        let query = spaceId.map { "?spaceId=\($0.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? $0)" } ?? ""
        let (data, resp) = try await URLSession.shared.data(for: makeRequest(path: "v1/pool/overview\(query)"))
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw DshRuntimeError.httpError((resp as? HTTPURLResponse)?.statusCode ?? 0, "GET /v1/pool/overview failed")
        }
        return try JSONDecoder().decode(ArgoPoolSnapshot.self, from: data)
    }
}

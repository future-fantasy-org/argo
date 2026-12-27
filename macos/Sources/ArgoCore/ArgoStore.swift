import Foundation
import Observation

@MainActor
@Observable
public final class ArgoStore {
    public var language: AppLanguage = .zh
    public var theme: AppTheme = .light
    public var currentUserId: String = "owner"
    public var activeSpaceId: String = "local"
    public var selectedDestination: NavDestination = .today

    public var people: [Person]
    public var spaces: [WorkspaceSpace]
    public var docs: [LibraryDoc]
    public var works: [WorkItem]
    public var rooms: [ChatRoom]
    public var messages: [ChatMessage]
    public var sessions: [PersonalSession]
    public var platforms: [PlatformConnector]
    public var runs: [AgentRun]
    public var automations: [AutomationPlan]
    public var adminPolicy: AdminPolicy = AdminPolicy()
    public var auditEvents: [AuditEvent]

    // Unread counts per userId -> roomId -> count (separate from Inbox pending items)
    public var unreadCounts: [String: [String: Int]] = [:]

    // Quick Panel independent drafts per mode (never cross-contaminate spaces)
    public var quickAskDraft: String = ""
    public var quickNewWorkDraft: String = ""
    public var quickAttachedFileIds: [String] = []

    // UI selection / navigation state
    public var selectedWorkId: String? = nil
    public var selectedTaskId: String? = nil
    public var selectedRoomId: String? = nil
    public var selectedSessionId: String?
    public var selectedDocId: String? = nil

    public var keepInMenuBar: Bool = true
    public var isLocked: Bool = false

    // Real DSH embedded runtime state
    public var executionMode: DshExecutionMode = .live
    public var dshState: DshConnectionState = .disconnected
    public var dshBindings: [String: DshSessionBinding] = [:]
    public var activeRunIds: [String: String] = [:]
    public var liveToolStatus: [String: String] = [:]
    public var liveTaskDrafts: [String: String] = [:]
    public var superagentPolicy: SuperAgentPolicy = SuperAgentPolicy()
    public var superagentTickets: [SuperAgentTicket] = []
    public var ticketAttachedDocIds: [String: [String]] = [:]
    public var recentEvals: [EvalDecision] = []
    public var selectedTicketId: String?
    public var selectedArtifactPath: String?
    public var selectedArtifactContent: String?
    public var workerSlotsUsed: Int = 0
    public var agentProfile: AgentProfileState = AgentProfileState()
    public var liveAgentAction: String? = nil
    public let dshSupervisor = DshRuntimeSupervisor()

    private let persistenceURL: URL?

    public init(persistenceURL: URL? = nil) {
        self.persistenceURL = persistenceURL
        self.people = [
            Person(id: "owner", name: "我", roleZh: "本机用户", roleEn: "Local user", teamZh: "个人", teamEn: "Personal", isAdmin: true)
        ]
        self.spaces = [
            WorkspaceSpace(id: "local", orgId: "local", orgName: "本机", name: "个人空间", adminId: "owner", memberIds: ["owner"])
        ]
        self.currentUserId = "owner"
        self.activeSpaceId = "local"
        self.selectedWorkId = nil
        self.selectedTaskId = nil
        self.selectedRoomId = nil
        self.selectedDocId = nil
        self.docs = []
        self.works = []
        self.rooms = []
        self.messages = []
        self.sessions = []
        self.platforms = []
        self.runs = []
        self.automations = []
        self.auditEvents = []
        self.unreadCounts = [:]
        self.selectedSessionId = nil
    }

    public init(
        persistenceURL: URL? = nil,
        people: [Person],
        spaces: [WorkspaceSpace],
        docs: [LibraryDoc],
        works: [WorkItem],
        rooms: [ChatRoom],
        messages: [ChatMessage],
        sessions: [PersonalSession],
        platforms: [PlatformConnector],
        runs: [AgentRun],
        automations: [AutomationPlan],
        auditEvents: [AuditEvent],
        currentUserId: String,
        activeSpaceId: String,
        selectedWorkId: String? = nil,
        selectedTaskId: String? = nil,
        selectedRoomId: String? = nil,
        selectedDocId: String? = nil,
        unreadCounts: [String: [String: Int]] = [:]
    ) {
        self.persistenceURL = persistenceURL
        self.people = people
        self.spaces = spaces
        self.docs = docs
        self.works = works
        self.rooms = rooms
        self.messages = messages
        self.sessions = sessions
        self.platforms = platforms
        self.runs = runs
        self.automations = automations
        self.auditEvents = auditEvents
        self.currentUserId = currentUserId
        self.activeSpaceId = activeSpaceId
        self.selectedWorkId = selectedWorkId
        self.selectedTaskId = selectedTaskId
        self.selectedRoomId = selectedRoomId
        self.selectedDocId = selectedDocId
        self.unreadCounts = unreadCounts
        self.selectedSessionId = sessions.first?.id
    }

    // MARK: - Helpers

    public var currentUser: Person {
        people.first { $0.id == currentUserId } ?? people[0]
    }

    public var activeSpace: WorkspaceSpace {
        spaces.first { $0.id == activeSpaceId } ?? spaces[0]
    }

    public func person(by id: String) -> Person? {
        people.first { $0.id == id }
    }

    public func personName(_ id: String) -> String {
        if id == "argo" { return language.t("Argo 助手", "Argo Assistant") }
        return person(by: id)?.name ?? id
    }

    public var spaceMembers: [Person] {
        people.filter { activeSpace.memberIds.contains($0.id) }
    }

    public var spaceDocs: [LibraryDoc] {
        docs.filter { $0.spaceId == activeSpaceId }
    }

    public var spaceWorks: [WorkItem] {
        works.filter { $0.spaceId == activeSpaceId }
    }

    public var spaceSessions: [PersonalSession] {
        sessions.filter { $0.spaceId == activeSpaceId && $0.ownerId == currentUserId }
    }

    public var spacePlatforms: [PlatformConnector] {
        platforms.filter { $0.spaceId == activeSpaceId }
    }

    public var spaceRuns: [AgentRun] {
        runs.filter { $0.spaceId == activeSpaceId }
    }

    public var spaceAutomations: [AutomationPlan] {
        automations.filter { $0.spaceId == activeSpaceId }
    }

    public var spaceAuditEvents: [AuditEvent] {
        auditEvents.filter { $0.spaceId == activeSpaceId }
    }

    @discardableResult
    public func runCrossPlatformGoal(title: String? = nil, prompt: String, platformIds: [String]? = nil, trigger: String = "手动") -> AgentRun {
        let connected = spacePlatforms.filter(\.connected)
        let chosenIds: [String]
        if let platformIds, !platformIds.isEmpty {
            chosenIds = platformIds
        } else {
            let lower = prompt.lowercased()
            let matched = connected.filter { lower.contains($0.name.lowercased()) || lower.contains($0.nameEn.lowercased()) }.map(\.id)
            chosenIds = matched.isEmpty ? Array(connected.prefix(3).map(\.id)) : matched
        }
        let chosenPlatforms = chosenIds.compactMap { pid in connected.first(where: { $0.id == pid }) }
        var lines: [String] = []
        for (i, p) in chosenPlatforms.enumerated() {
            let first = p.sampleText.split(separator: "\n").first.map(String.init) ?? p.sampleText
            lines.append("• \(first) [\(i + 1)]（\(p.name) v\(p.snapshotVersion)）")
        }
        let body = lines.isEmpty
            ? language.t("当前空间暂无已连接平台，仅根据你的输入整理草稿：\n\(prompt)", "No connected platforms; drafted from your prompt:\n\(prompt)")
            : language.t("跨平台只读整理结果\n", "Cross-platform read-only summary\n") + lines.joined(separator: "\n")
        let runTitle = (title?.isEmpty == false ? title! : String(prompt.trimmingCharacters(in: .whitespacesAndNewlines).prefix(18)))
        let run = AgentRun(
            id: "run-\(UUID().uuidString.prefix(6))",
            spaceId: activeSpaceId,
            ownerId: currentUserId,
            title: runTitle,
            prompt: prompt,
            platformIds: chosenIds,
            status: .completed,
            durationLabel: "3.2 s",
            summaryLine: lines.first ?? prompt,
            resultBody: body,
            createdAt: Date(),
            triggerLabel: trigger
        )
        runs.insert(run, at: 0)
        auditEvents.insert(AuditEvent(spaceId: activeSpaceId, actorId: currentUserId, action: "执行跨平台调度", target: runTitle), at: 0)
        return run
    }

    public func togglePlatformConnection(id: String) {
        guard let idx = platforms.firstIndex(where: { $0.id == id }) else { return }
        platforms[idx].connected.toggle()
        let name = platforms[idx].name
        let nowConnected = platforms[idx].connected
        if !nowConnected {
            // Disconnecting pauses automations that depend on this platform
            for i in automations.indices where automations[i].platformIds.contains(id) {
                automations[i].enabled = false
            }
        }
        auditEvents.insert(AuditEvent(spaceId: activeSpaceId, actorId: currentUserId, action: nowConnected ? "连接平台" : "断开平台", target: name), at: 0)
    }

    public func toggleAutomation(id: String) {
        guard let idx = automations.firstIndex(where: { $0.id == id }) else { return }
        automations[idx].enabled.toggle()
        auditEvents.insert(AuditEvent(spaceId: activeSpaceId, actorId: currentUserId, action: automations[idx].enabled ? "启用计划" : "暂停计划", target: automations[idx].title), at: 0)
    }

    public var visibleRooms: [ChatRoom] {
        rooms.filter { room in
            guard room.spaceId == activeSpaceId else { return false }
            switch room.kind {
            case .assistant:
                return room.id == "bot:\(currentUserId)"
            case .direct:
                return room.participantIds.contains(currentUserId)
            case .channel:
                return true
            }
        }
    }

    public func switchUser(to userId: String) {
        guard people.contains(where: { $0.id == userId }) else { return }
        currentUserId = userId
        if selectedRoomId?.hasPrefix("bot:") == true {
            selectedRoomId = "bot:\(userId)"
        }
        selectedSessionId = spaceSessions.first?.id
    }

    public func switchSpace(to spaceId: String) {
        guard spaces.contains(where: { $0.id == spaceId }) else { return }
        activeSpaceId = spaceId
        // Never leak quick panel drafts or attachments across spaces
        quickAskDraft = ""
        quickNewWorkDraft = ""
        quickAttachedFileIds = []
        selectedWorkId = spaceWorks.first?.id
        selectedTaskId = spaceWorks.first?.tasks.first?.id
        selectedRoomId = visibleRooms.first?.id
        selectedSessionId = spaceSessions.first?.id
        selectedDocId = spaceDocs.first?.id
    }

    // MARK: - Inbox & Unread (explicitly separated)

    public enum InboxSourceKind: String, Hashable, Sendable {
        case workTask
        case superagentTicket
    }

    public struct InboxItem: Identifiable, Hashable, Sendable {
        public let id: String
        public let sourceKind: InboxSourceKind
        public let workId: String
        public let workTitle: String
        public let taskId: String
        public let taskTitle: String
        public let ticketId: String?
        public let stage: TaskStage
        public let version: Int?
        public let detail: String?
        public let actionLabelZh: String
        public let actionLabelEn: String

        public init(
            id: String,
            sourceKind: InboxSourceKind = .workTask,
            workId: String,
            workTitle: String,
            taskId: String,
            taskTitle: String,
            ticketId: String? = nil,
            stage: TaskStage,
            version: Int?,
            detail: String? = nil,
            actionLabelZh: String,
            actionLabelEn: String
        ) {
            self.id = id
            self.sourceKind = sourceKind
            self.workId = workId
            self.workTitle = workTitle
            self.taskId = taskId
            self.taskTitle = taskTitle
            self.ticketId = ticketId
            self.stage = stage
            self.version = version
            self.detail = detail
            self.actionLabelZh = actionLabelZh
            self.actionLabelEn = actionLabelEn
        }

        public func actionLabel(_ lang: AppLanguage) -> String {
            lang.t(actionLabelZh, actionLabelEn)
        }
    }

    public enum ResolvedSourceStatus: Hashable, Sendable {
        case available(doc: LibraryDoc, pinnedVersion: Int?)
        case unauthorized(docId: String)
        case missing(docId: String)
    }

    public func resolveSourceDocs(fileIds: [String], pinnedVersions: [String: Int] = [:]) -> [ResolvedSourceStatus] {
        fileIds.map { fid in
            guard let doc = docs.first(where: { $0.id == fid && $0.spaceId == activeSpaceId }) else {
                return .missing(docId: fid)
            }
            guard doc.canRead(userId: currentUserId) else {
                return .unauthorized(docId: fid)
            }
            return .available(doc: doc, pinnedVersion: pinnedVersions[fid])
        }
    }

    public func recordTicketDocs(ticketId: String, docIds: [String]) {
        guard !docIds.isEmpty else { return }
        var existing = ticketAttachedDocIds[ticketId] ?? []
        for id in docIds where !existing.contains(id) {
            existing.append(id)
        }
        ticketAttachedDocIds[ticketId] = existing
    }

    public func attachedDocIds(for ticketId: String) -> [String] {
        ticketAttachedDocIds[ticketId] ?? []
    }

    public func makeWorkDraftPrefill(from ticket: SuperAgentTicket) -> WorkDraftPrefill {
        let docIds = attachedDocIds(for: ticket.id)
        let artifacts = ticket.artifacts.map {
            WorkArtifactRef(path: $0.path, name: $0.name, sizeBytes: $0.sizeBytes)
        }
        let originalRequest = ticket.prompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? (ticket.messages.first(where: { $0.role == "user" })?.text ?? ticket.title)
            : ticket.prompt
        let source = WorkSourceRef(
            ticketId: ticket.id,
            sessionId: ticket.argoSessionId,
            traceId: ticket.lastTraceId,
            originalPrompt: originalRequest,
            artifacts: artifacts
        )
        return WorkDraftPrefill(
            title: ticket.title,
            goal: originalRequest,
            fileIds: docIds,
            source: source,
            sourceResponseText: ticket.responseText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : ticket.responseText
        )
    }

    public var pendingInboxItems: [InboxItem] {
        var items: [InboxItem] = []
        var seenIds: Set<String> = []

        // 1. Super-Agent workbench attention tickets (clarification / review / blocked)
        for ticket in attentionTickets {
            let itemId = "ticket:\(ticket.id):\(ticket.stage)"
            guard seenIds.insert(itemId).inserted else { continue }
            let mappedStage: TaskStage
            let zhLabel: String
            let enLabel: String
            let detailText: String?
            switch ticket.stage {
            case "awaiting_answer":
                mappedStage = .awaitingClarification
                zhLabel = "补充澄清"
                enLabel = "Answer"
                detailText = ticket.attentionQuestion ?? ticket.responseText
            case "blocked":
                mappedStage = .failed
                zhLabel = "查看受阻原因"
                enLabel = "Inspect issue"
                detailText = ticket.errorDetail
            default:
                mappedStage = .pendingReview
                zhLabel = "核对并签收"
                enLabel = "Review & approve"
                detailText = ticket.responseText.isEmpty ? nil : String(ticket.responseText.prefix(120))
            }
            items.append(InboxItem(
                id: itemId,
                sourceKind: .superagentTicket,
                workId: ticket.id,
                workTitle: ticket.title,
                taskId: "",
                taskTitle: ticket.stageLabel(language),
                ticketId: ticket.id,
                stage: mappedStage,
                version: nil,
                detail: detailText,
                actionLabelZh: zhLabel,
                actionLabelEn: enLabel
            ))
        }

        // 2. Formal WorkItem tasks awaiting current user's action
        for work in spaceWorks where work.status == .active {
            for task in work.tasks {
                if task.assigneeId == currentUserId && (task.stage == .needsRevision || task.stage == .failed) {
                    let itemId = "\(work.id):\(task.id):revise"
                    guard seenIds.insert(itemId).inserted else { continue }
                    items.append(InboxItem(
                        id: itemId,
                        workId: work.id,
                        workTitle: work.title,
                        taskId: task.id,
                        taskTitle: task.title,
                        stage: task.stage,
                        version: task.latestVersion?.version,
                        detail: task.stage == .failed ? task.lastError : task.latestVersion?.reviewNote,
                        actionLabelZh: task.stage == .failed ? "查看失败并重试" : "确认修改",
                        actionLabelEn: task.stage == .failed ? "Inspect & retry" : "Confirm revision"
                    ))
                } else if task.assigneeId == currentUserId && task.stage == .awaitingClarification {
                    let itemId = "\(work.id):\(task.id):clarify"
                    guard seenIds.insert(itemId).inserted else { continue }
                    items.append(InboxItem(
                        id: itemId,
                        workId: work.id,
                        workTitle: work.title,
                        taskId: task.id,
                        taskTitle: task.title,
                        stage: task.stage,
                        version: task.latestVersion?.version,
                        detail: task.clarificationQuestion,
                        actionLabelZh: "补充澄清",
                        actionLabelEn: "Clarify"
                    ))
                } else if task.assigneeId == currentUserId && task.stage == .waitingStart {
                    let itemId = "\(work.id):\(task.id):start"
                    guard seenIds.insert(itemId).inserted else { continue }
                    items.append(InboxItem(
                        id: itemId,
                        workId: work.id,
                        workTitle: work.title,
                        taskId: task.id,
                        taskTitle: task.title,
                        stage: task.stage,
                        version: nil,
                        actionLabelZh: "确认开始",
                        actionLabelEn: "Accept & start"
                    ))
                } else if task.reviewerId == currentUserId && (task.stage == .pendingReview || (task.stage == .approved && task.needsRecheck)) {
                    let itemId = "\(work.id):\(task.id):review"
                    guard seenIds.insert(itemId).inserted else { continue }
                    items.append(InboxItem(
                        id: itemId,
                        workId: work.id,
                        workTitle: work.title,
                        taskId: task.id,
                        taskTitle: task.title,
                        stage: task.stage,
                        version: task.latestVersion?.version,
                        actionLabelZh: task.needsRecheck ? "复核验收" : "查看并验收",
                        actionLabelEn: task.needsRecheck ? "Re-verify" : "Review"
                    ))
                }
            }
            if work.ownerId == currentUserId && work.allTasksApproved {
                let itemId = "\(work.id):complete"
                guard seenIds.insert(itemId).inserted else { continue }
                items.append(InboxItem(
                    id: itemId,
                    workId: work.id,
                    workTitle: work.title,
                    taskId: "",
                    taskTitle: language.t("全部任务已验收", "All tasks approved"),
                    stage: .approved,
                    version: nil,
                    actionLabelZh: "完成事项",
                    actionLabelEn: "Complete work item"
                ))
            }
        }
        return items
    }

    public var totalUnreadCount: Int {
        let userMap = unreadCounts[currentUserId] ?? [:]
        return visibleRooms.reduce(0) { $0 + (userMap[$1.id] ?? 0) }
    }

    public func unreadCount(for roomId: String) -> Int {
        unreadCounts[currentUserId]?[roomId] ?? 0
    }

    public func markRoomRead(_ roomId: String) {
        // Reading clears unread badge ONLY — never affects pendingInboxItems or approvals
        var map = unreadCounts[currentUserId] ?? [:]
        map[roomId] = 0
        unreadCounts[currentUserId] = map
    }

    // MARK: - Core Workflow Engine

    public func createWorkItem(
        title: String,
        goal: String,
        tasks draftTasks: [DraftTaskInput],
        source: WorkSourceRef? = nil,
        sourceResponseText: String? = nil
    ) throws -> WorkItem {
        let trimmedGoal = goal.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedGoal.isEmpty else { throw WorkflowError.invalidState("Goal is required") }
        guard !draftTasks.isEmpty else { throw WorkflowError.emptyTasks }

        for draft in draftTasks {
            if draft.assigneeId == draft.reviewerId {
                throw WorkflowError.selfReviewNotAllowed
            }
        }

        let workNum = works.count + 8
        let workId = "M-\(String(format: "%02d", workNum))"
        let finalTitle = title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            ? String(trimmedGoal.prefix(24))
            : title.trimmingCharacters(in: .whitespacesAndNewlines)
        let handoffText = sourceResponseText?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let sourceArtifacts = source?.artifacts ?? []

        let builtTasks: [WorkTask] = draftTasks.enumerated().map { index, draft in
            let taskId = "T-\(index + 1)"
            let sessionId = (index == 0 ? source?.sessionId : nil) ?? "S-\(String(format: "%02d", workNum * 2 + index))"
            let isSelfAssigned = draft.assigneeId == currentUserId
            let sourceMap = Dictionary(uniqueKeysWithValues: draft.fileIds.compactMap { fid -> (String, Int)? in
                guard let doc = docs.first(where: { $0.id == fid && $0.spaceId == activeSpaceId && $0.canRead(userId: currentUserId) }) else { return nil }
                return (fid, doc.version)
            })
            let hasWorkbenchHandoff = index == 0 && !handoffText.isEmpty && source != nil
            let initialVersions: [DeliverableVersion] = isSelfAssigned ? [
                DeliverableVersion(
                    version: 1,
                    text: hasWorkbenchHandoff
                        ? handoffText
                        : generateDraftText(title: draft.title, goal: trimmedGoal, fileIds: draft.fileIds, lang: draft.outputLanguage),
                    createdAt: Date(),
                    sessionId: sessionId,
                    traceId: hasWorkbenchHandoff ? (source?.traceId ?? "TR-WB-\(UUID().uuidString.prefix(5))") : "TR-DRAFT-\(UUID().uuidString.prefix(5))",
                    sourceVersions: sourceMap,
                    origin: hasWorkbenchHandoff ? .workbenchHandoff : .localDraftTemplate,
                    artifactPaths: hasWorkbenchHandoff ? sourceArtifacts.map(\.path) : []
                )
            ] : []

            return WorkTask(
                id: taskId,
                title: draft.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? finalTitle : draft.title,
                assigneeId: draft.assigneeId,
                reviewerId: draft.reviewerId,
                fileIds: draft.fileIds,
                sourceDocVersions: sourceMap,
                sourceArtifacts: index == 0 ? sourceArtifacts : [],
                stage: isSelfAssigned ? .pendingReview : .waitingStart,
                dueLabel: draft.dueLabel,
                sessionId: sessionId,
                outputLanguage: draft.outputLanguage,
                versions: initialVersions,
                history: [
                    TaskActivity(type: "assigned", actorId: currentUserId, note: source?.ticketId.map { "\(finalTitle)（来源：\($0)）" } ?? finalTitle),
                    isSelfAssigned ? TaskActivity(type: hasWorkbenchHandoff ? "handoff" : "drafted", actorId: currentUserId, version: 1) : nil
                ].compactMap { $0 }
            )
        }

        let work = WorkItem(
            id: workId,
            spaceId: activeSpaceId,
            title: finalTitle,
            goal: trimmedGoal,
            ownerId: currentUserId,
            status: .active,
            tasks: builtTasks,
            source: source
        )
        works.insert(work, at: 0)

        for task in builtTasks {
            postAssistantCard(
                userId: task.assigneeId,
                text: "\(work.id) · \(task.id) \(task.title)",
                workId: work.id,
                taskId: task.id,
                version: task.latestVersion?.version
            )
            if task.reviewerId != task.assigneeId {
                postAssistantCard(
                    userId: task.reviewerId,
                    text: "\(work.id) · \(task.id) \(task.title)",
                    workId: work.id,
                    taskId: task.id,
                    version: task.latestVersion?.version
                )
            }
        }

        selectedWorkId = work.id
        selectedTaskId = builtTasks.first?.id
        return work
    }

    public func acceptAssignment(workId: String, taskId: String) throws {
        guard let (wi, ti) = indices(workId: workId, taskId: taskId) else {
            throw WorkflowError.invalidState("Task not found")
        }
        let task = works[wi].tasks[ti]
        guard task.assigneeId == currentUserId else { throw WorkflowError.unauthorizedAction }
        guard task.stage == .waitingStart else { throw WorkflowError.invalidState("Task not waiting start") }

        let sourceMap = Dictionary(uniqueKeysWithValues: task.fileIds.compactMap { fid -> (String, Int)? in
            guard let doc = docs.first(where: { $0.id == fid && $0.spaceId == activeSpaceId && $0.canRead(userId: currentUserId) }) else { return nil }
            return (fid, doc.version)
        })
        let v1 = DeliverableVersion(
            version: 1,
            text: generateDraftText(title: task.title, goal: works[wi].goal, fileIds: task.fileIds, lang: task.outputLanguage),
            createdAt: Date(),
            sessionId: task.sessionId,
            traceId: "TR-DRAFT-\(UUID().uuidString.prefix(5))",
            sourceVersions: sourceMap,
            origin: .localDraftTemplate
        )
        works[wi].tasks[ti].versions.append(v1)
        works[wi].tasks[ti].stage = .pendingReview
        works[wi].tasks[ti].history.append(TaskActivity(type: "delivered", actorId: currentUserId, version: 1))
        works[wi].updatedAt = Date()

        postAssistantCard(
            userId: task.reviewerId,
            text: "\(workId) · \(task.id) v1 已回传，等待验收。",
            workId: workId,
            taskId: taskId,
            version: 1
        )
    }

    public func confirmRevision(workId: String, taskId: String, extraInstruction: String = "") throws -> DeliverableVersion {
        guard let (wi, ti) = indices(workId: workId, taskId: taskId) else {
            throw WorkflowError.invalidState("Task not found")
        }
        let task = works[wi].tasks[ti]
        guard task.assigneeId == currentUserId else { throw WorkflowError.unauthorizedAction }
        guard task.stage == .needsRevision || task.stage == .failed else { throw WorkflowError.invalidState("Task does not need revision") }

        let nextVersionNum = (task.latestVersion?.version ?? 0) + 1
        let prevNote = task.latestVersion?.reviewNote ?? ""
        let sourceMap = Dictionary(uniqueKeysWithValues: task.fileIds.compactMap { fid -> (String, Int)? in
            guard let doc = docs.first(where: { $0.id == fid }) else { return nil }
            return (fid, doc.version)
        })

        let attachedCitations = task.fileIds.compactMap { fid -> String? in
            guard let doc = docs.first(where: { $0.id == fid && $0.spaceId == activeSpaceId && $0.canRead(userId: currentUserId) }) else {
                return nil
            }
            return "[\(doc.name) v\(doc.version)]\n\(doc.body)"
        }
        let trimmedExtra = extraInstruction.trimmingCharacters(in: .whitespacesAndNewlines)
        var parts: [String] = []
        if let base = task.latestVersion?.text, !base.isEmpty {
            parts.append(base)
        }
        parts.append("[v\(nextVersionNum) 修订] 已按修改意见（\(prevNote)）更新。")
        if !attachedCitations.isEmpty {
            parts.append("依据已授权资料：\n" + attachedCitations.joined(separator: "\n\n"))
        }
        if !trimmedExtra.isEmpty {
            parts.append("补充说明：\(trimmedExtra)")
        }
        let revisedText = parts.joined(separator: "\n\n")

        let newVer = DeliverableVersion(
            version: nextVersionNum,
            text: revisedText,
            createdAt: Date(),
            sessionId: task.sessionId, // Preserves S-02 session with a fresh traceId
            traceId: "TR-\(UUID().uuidString.prefix(6))",
            sourceVersions: sourceMap
        )

        works[wi].tasks[ti].versions.append(newVer)
        works[wi].tasks[ti].stage = .pendingReview
        works[wi].tasks[ti].needsRecheck = false
        works[wi].tasks[ti].lastError = nil
        works[wi].tasks[ti].history.append(TaskActivity(type: "revised", actorId: currentUserId, version: nextVersionNum, note: extraInstruction.isEmpty ? nil : extraInstruction))
        works[wi].updatedAt = Date()

        // Deliver back ONLY to assignee & reviewer's Argo Assistant DMs
        postAssistantCard(
            userId: task.assigneeId,
            text: "\(workId) · \(task.id) v\(nextVersionNum) 已沿用会话 \(task.sessionId) 生成，等待 \(personName(task.reviewerId)) 验收。",
            workId: workId,
            taskId: taskId,
            version: nextVersionNum
        )
        postAssistantCard(
            userId: task.reviewerId,
            text: "\(workId) · \(task.id) v\(nextVersionNum) 已回传，请对比 v\(nextVersionNum - 1) 并验收。",
            workId: workId,
            taskId: taskId,
            version: nextVersionNum
        )
        return newVer
    }

    public func requestChanges(workId: String, taskId: String, version: Int, excerpt: String, note: String) throws {
        guard let (wi, ti) = indices(workId: workId, taskId: taskId) else {
            throw WorkflowError.invalidState("Task not found")
        }
        let task = works[wi].tasks[ti]
        guard task.reviewerId == currentUserId else { throw WorkflowError.unauthorizedAction }
        guard task.assigneeId != currentUserId else { throw WorkflowError.selfReviewNotAllowed }
        guard let latest = task.latestVersion else { throw WorkflowError.invalidState("No deliverable") }
        guard latest.version == version else { throw WorkflowError.staleVersion(expected: latest.version, actual: version) }

        let trimmedNote = note.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedNote.isEmpty else { throw WorkflowError.missingReason }

        let lastIdx = works[wi].tasks[ti].versions.count - 1
        works[wi].tasks[ti].versions[lastIdx].reviewNote = trimmedNote
        works[wi].tasks[ti].versions[lastIdx].reviewExcerpt = excerpt.isEmpty ? nil : excerpt
        works[wi].tasks[ti].stage = .needsRevision
        works[wi].tasks[ti].history.append(TaskActivity(type: "returned", actorId: currentUserId, version: version, note: trimmedNote))
        works[wi].updatedAt = Date()

        postAssistantCard(
            userId: task.assigneeId,
            text: "\(personName(currentUserId)) 退回了 \(workId) · \(task.id) v\(version)：\(trimmedNote)",
            workId: workId,
            taskId: taskId,
            version: version
        )
    }

    public func approveDeliverable(workId: String, taskId: String, version: Int) throws {
        guard let (wi, ti) = indices(workId: workId, taskId: taskId) else {
            throw WorkflowError.invalidState("Task not found")
        }
        let work = works[wi]
        let task = work.tasks[ti]
        guard task.reviewerId == currentUserId else { throw WorkflowError.unauthorizedAction }
        guard task.assigneeId != currentUserId else { throw WorkflowError.selfReviewNotAllowed }
        guard let latest = task.latestVersion else { throw WorkflowError.invalidState("No deliverable") }
        guard latest.version == version else { throw WorkflowError.staleVersion(expected: latest.version, actual: version) }

        if let prereqId = task.prerequisiteTaskId,
           let prereq = work.tasks.first(where: { $0.id == prereqId }),
           prereq.stage != .approved || prereq.needsRecheck {
            throw WorkflowError.prerequisiteNotApproved(taskId: prereqId)
        }

        let lastIdx = works[wi].tasks[ti].versions.count - 1
        works[wi].tasks[ti].versions[lastIdx].approvedAt = Date()
        works[wi].tasks[ti].stage = .approved
        works[wi].tasks[ti].needsRecheck = false
        works[wi].tasks[ti].history.append(TaskActivity(type: "approved", actorId: currentUserId, version: version))
        works[wi].updatedAt = Date()

        postAssistantCard(
            userId: work.ownerId,
            text: "\(personName(currentUserId)) 已验收通过 \(workId) · \(task.id) v\(version)。",
            workId: workId,
            taskId: taskId,
            version: version
        )
    }

    public func completeWork(workId: String) throws {
        guard let wi = works.firstIndex(where: { $0.id == workId }) else {
            throw WorkflowError.invalidState("Work not found")
        }
        guard works[wi].ownerId == currentUserId else { throw WorkflowError.unauthorizedAction }
        guard works[wi].allTasksApproved else { throw WorkflowError.workNotReadyToComplete }
        works[wi].status = .completed
        works[wi].updatedAt = Date()
    }

    public func archiveWork(workId: String) throws {
        guard let wi = works.firstIndex(where: { $0.id == workId }) else {
            throw WorkflowError.invalidState("Work not found")
        }
        guard works[wi].ownerId == currentUserId else { throw WorkflowError.unauthorizedAction }
        guard works[wi].status == .completed else { throw WorkflowError.invalidState("Must complete before archiving") }
        works[wi].status = .archived
        works[wi].updatedAt = Date()
    }

    public func unarchiveWork(workId: String) throws {
        guard let wi = works.firstIndex(where: { $0.id == workId }) else {
            throw WorkflowError.invalidState("Work not found")
        }
        guard works[wi].ownerId == currentUserId else { throw WorkflowError.unauthorizedAction }
        guard works[wi].status == .archived else { throw WorkflowError.invalidState("Work is not archived") }
        // Unarchiving restores visibility and preserves all task approvals
        works[wi].status = .completed
        works[wi].updatedAt = Date()
    }

    public func reopenTask(workId: String, taskId: String, reason: String) throws {
        let trimmed = reason.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { throw WorkflowError.missingReason }
        guard let (wi, ti) = indices(workId: workId, taskId: taskId) else {
            throw WorkflowError.invalidState("Task not found")
        }
        guard works[wi].ownerId == currentUserId else { throw WorkflowError.unauthorizedAction }

        works[wi].status = .active
        works[wi].tasks[ti].stage = .needsRevision
        works[wi].tasks[ti].history.append(TaskActivity(type: "reopened", actorId: currentUserId, note: trimmed))

        // Reopening a prerequisite marks dependent tasks as needing recheck while keeping their version
        for idx in works[wi].tasks.indices where works[wi].tasks[idx].prerequisiteTaskId == taskId {
            works[wi].tasks[idx].needsRecheck = true
            works[wi].tasks[idx].history.append(TaskActivity(type: "recheck", actorId: currentUserId, note: "前置 \(taskId) 已重开"))
        }
        works[wi].updatedAt = Date()
    }

    // MARK: - Messaging & Personal Q&A

    public func sendMessage(roomId: String, text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let msg = ChatMessage(roomId: roomId, senderId: currentUserId, text: trimmed)
        messages.append(msg)

        // Increment unread for other participants in direct/channel rooms
        if let room = rooms.first(where: { $0.id == roomId }) {
            for pid in room.participantIds where pid != currentUserId {
                var map = unreadCounts[pid] ?? [:]
                map[roomId] = (map[roomId] ?? 0) + 1
                unreadCounts[pid] = map
            }
        }
    }

    public func addThreadReply(messageId: String, text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        guard let idx = messages.firstIndex(where: { $0.id == messageId }) else { return }
        messages[idx].threadReplies.append(ThreadReply(senderId: currentUserId, text: trimmed))
    }

    @discardableResult
    public func askAssistant(question: String, fileIds: [String], sessionId: String? = nil) -> PersonalSession {
        let trimmed = question.trimmingCharacters(in: .whitespacesAndNewlines)
        let allowedDocs = fileIds.compactMap { fid in
            spaceDocs.first { $0.id == fid && $0.canRead(userId: currentUserId) }
        }
        let answer: String
        if allowedDocs.isEmpty {
            answer = language.t(
                "已记录你的问题：「\(trimmed)」。未附带项目资料，因此仅在本地会话中整理。如需基于项目文档核对，请添加资料后重试。",
                "Recorded your question: \"\(trimmed)\". No library sources were attached; add an authorized document to cite exact excerpts."
            )
        } else {
            let citations = allowedDocs.map { doc -> String in
                let snippet = doc.body.split(separator: "\n").first.map(String.init) ?? doc.body
                return "[\(doc.name) v\(doc.version)] \(snippet)"
            }.joined(separator: "\n")
            answer = language.t(
                "根据已授权资料核对结果：\n\(citations)",
                "Verified against authorized sources:\n\(citations)"
            )
        }

        let turn = SessionTurn(question: trimmed, answer: answer, fileIds: allowedDocs.map(\.id))
        if let sid = sessionId, let idx = sessions.firstIndex(where: { $0.id == sid && $0.ownerId == currentUserId }) {
            sessions[idx].turns.append(turn)
            sessions[idx].updatedAt = Date()
            selectedSessionId = sid
            return sessions[idx]
        } else {
            let newSession = PersonalSession(
                spaceId: activeSpaceId,
                ownerId: currentUserId,
                title: String(trimmed.prefix(24)),
                turns: [turn]
            )
            sessions.insert(newSession, at: 0)
            selectedSessionId = newSession.id
            return newSession
        }
    }

    public func importLocalText(name: String, body: String) throws -> LibraryDoc {
        let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedBody = body.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty, !trimmedBody.isEmpty else {
            throw WorkflowError.invalidState("File name and text are required")
        }
        guard trimmedBody.utf8.count <= 65_536 else {
            throw WorkflowError.invalidState("File exceeds 64 KB limit")
        }
        let sizeKB = max(1, (trimmedBody.utf8.count + 1023) / 1024)
        let doc = LibraryDoc(
            id: "doc-\(UUID().uuidString.prefix(6))",
            spaceId: activeSpaceId,
            name: trimmedName,
            kind: .text,
            version: 1,
            body: trimmedBody,
            sizeLabel: "\(sizeKB) KB",
            ownerId: currentUserId
        )
        docs.insert(doc, at: 0)
        selectedDocId = doc.id
        return doc
    }

    // MARK: - Private helpers

    private func indices(workId: String, taskId: String) -> (Int, Int)? {
        guard let wi = works.firstIndex(where: { $0.id == workId }),
              let ti = works[wi].tasks.firstIndex(where: { $0.id == taskId }) else {
            return nil
        }
        return (wi, ti)
    }

    private func postAssistantCard(userId: String, text: String, workId: String, taskId: String, version: Int?) {
        let roomId = "bot:\(userId)"
        let msg = ChatMessage(
            roomId: roomId,
            senderId: "argo",
            text: text,
            workId: workId,
            taskId: taskId,
            version: version
        )
        messages.append(msg)
        var map = unreadCounts[userId] ?? [:]
        map[roomId] = (map[roomId] ?? 0) + 1
        unreadCounts[userId] = map
    }

    private func generateDraftText(title: String, goal: String, fileIds: [String], lang: AppLanguage) -> String {
        let refs = fileIds.compactMap { fid in docs.first(where: { $0.id == fid && $0.spaceId == activeSpaceId && $0.canRead(userId: currentUserId) }) }
            .map { "《\($0.name)》v\($0.version)" }
            .joined(separator: "、")
        if lang == .en {
            return "[\(title)] (Local Draft Template — Not Executed by DSH)\nGoal: \(goal)\nSources: \(refs.isEmpty ? "None" : refs)\n\nThis is a local template draft. Run DSH or hand off a verified workbench deliverable before final approval."
        }
        return "【\(title)】（本地模板草稿 · 尚未经 DSH 执行）\n目标：\(goal)\n依据：\(refs.isEmpty ? "无附加资料" : refs)\n\n提示：以上仅为本地预填草稿，不能冒充真实执行结果；请通过真实 DSH 执行或工作台交付后再提交验收。"
    }

    // MARK: - Real DSH Runtime Integration (Single-Process Cordis Plugin)

    public func connectDshIfNeeded() async {
        guard executionMode == .live else {
            dshState = .disconnected
            return
        }
        if case .starting = dshState { return }
        if case .connected = dshState, dshSupervisor.client != nil {
            return
        }
        dshState = .starting
        do {
            let (_, health) = try await dshSupervisor.ensureStarted()
            let model = health.defaultModel ?? "deepseek-flash"
            let version = health.dshVersion ?? "0.3.0-rc.4"
            let perm = health.permissionMode ?? "workspace-write"
            dshState = .connected(model: model, dshVersion: version, permissionMode: perm)
            await refreshSuperagentOverview()
        } catch {
            dshState = .error(error.localizedDescription)
        }
    }

    public func disconnectDsh() {
        dshSupervisor.stop()
        dshState = .disconnected
        activeRunIds.removeAll()
        liveToolStatus.removeAll()
    }

    public func cancelActiveRun(argoSessionId: String) async {
        guard let runId = activeRunIds[argoSessionId], let client = dshSupervisor.client else { return }
        await client.cancelRun(runId: runId)
    }

    @discardableResult
    public func askAssistantLive(question: String, fileIds: [String], sessionId: String? = nil) async -> PersonalSession {
        guard executionMode == .live else {
            return askAssistant(question: question, fileIds: fileIds, sessionId: sessionId)
        }

        await connectDshIfNeeded()
        guard let client = dshSupervisor.client else {
            return askAssistant(question: question, fileIds: fileIds, sessionId: sessionId)
        }

        let trimmed = question.trimmingCharacters(in: .whitespacesAndNewlines)
        let allowedDocs = fileIds.compactMap { fid in
            spaceDocs.first { $0.id == fid && $0.canRead(userId: currentUserId) }
        }
        let docPayloads = allowedDocs.map {
            DshDocPayload(id: $0.id, name: $0.name, version: $0.version, body: $0.body)
        }

        // Prepare turn immediately so the UI shows live token streaming
        let turn = SessionTurn(
            question: trimmed,
            answer: language.t("正在连接 DSH 执行…", "Connecting to DSH…"),
            fileIds: allowedDocs.map(\.id)
        )
        let targetSessionId: String
        if let sid = sessionId, let idx = sessions.firstIndex(where: { $0.id == sid && $0.ownerId == currentUserId }) {
            sessions[idx].turns.append(turn)
            sessions[idx].updatedAt = Date()
            selectedSessionId = sid
            targetSessionId = sid
        } else {
            let newSession = PersonalSession(
                spaceId: activeSpaceId,
                ownerId: currentUserId,
                title: String(trimmed.prefix(24)),
                turns: [turn]
            )
            sessions.insert(newSession, at: 0)
            selectedSessionId = newSession.id
            targetSessionId = newSession.id
        }

        let updateTurnAnswer: (String) -> Void = { [weak self] newText in
            guard let self,
                  let sIdx = self.sessions.firstIndex(where: { $0.id == targetSessionId }),
                  let tIdx = self.sessions[sIdx].turns.firstIndex(where: { $0.id == turn.id }) else {
                return
            }
            let old = self.sessions[sIdx].turns[tIdx]
            self.sessions[sIdx].turns[tIdx] = SessionTurn(
                id: old.id,
                question: old.question,
                answer: newText,
                fileIds: old.fileIds,
                timestamp: old.timestamp
            )
            self.sessions[sIdx].updatedAt = Date()
        }

        do {
            let start = try await client.askSession(
                argoSessionId: targetSessionId,
                spaceId: activeSpaceId,
                actorId: currentUserId,
                question: trimmed,
                docs: docPayloads,
                language: language
            )
            activeRunIds[targetSessionId] = start.runId
            dshBindings[targetSessionId] = DshSessionBinding(
                argoSessionId: targetSessionId,
                dshSessionId: start.dshSessionId,
                dshFingerprint: start.dshFingerprint,
                resumeState: start.resumeState,
                workspacePath: start.workspacePath,
                modelLabel: start.modelLabel,
                lastTraceId: start.traceId
            )

            var streamed = ""
            for try await event in client.streamEvents(runId: start.runId) {
                switch event {
                case .status(let st):
                    if st == "running" && streamed.isEmpty {
                        updateTurnAnswer(language.t("DSH 正在处理…", "DSH is running…"))
                    }
                case .tool(_, _, let status, _, let labelZh, let labelEn, _, _, _, _, _, _, _):
                    if status == "in_progress" {
                        liveToolStatus[targetSessionId] = language == .en ? (labelEn ?? "Working on step…") : (labelZh ?? "正在处理中…")
                    } else {
                        liveToolStatus.removeValue(forKey: targetSessionId)
                    }
                case .reasoningDelta, .todoUpdate, .artifactsUpdate:
                    break
                case .textDelta(let delta):
                    streamed += delta
                    updateTurnAnswer(streamed)
                case .usage(let used, let size):
                    dshBindings[targetSessionId]?.contextUsed = used
                    dshBindings[targetSessionId]?.contextSize = size
                case .permissionDenied(let tool, let reason):
                    auditEvents.insert(
                        AuditEvent(
                            spaceId: activeSpaceId,
                            actorId: currentUserId,
                            action: "DSH 权限拦截",
                            target: "\(tool) · \(reason)"
                        ),
                        at: 0
                    )
                case .completed(let finalText):
                    if !finalText.isEmpty {
                        updateTurnAnswer(finalText)
                    }
                case .stopped(let partialText):
                    let suffix = language.t("\n\n[已停止生成]", "\n\n[Stopped]")
                    updateTurnAnswer((partialText.isEmpty ? streamed : partialText) + suffix)
                case .uncertain(let reason):
                    updateTurnAnswer(
                        language.t(
                            "结果待核对（\(start.traceId)）：\(reason)",
                            "Result pending verification (\(start.traceId)): \(reason)"
                        )
                    )
                case .failed(let err):
                    updateTurnAnswer(language.t("执行失败：\(err)", "Execution failed: \(err)"))
                }
            }
            activeRunIds.removeValue(forKey: targetSessionId)
            liveToolStatus.removeValue(forKey: targetSessionId)
        } catch {
            activeRunIds.removeValue(forKey: targetSessionId)
            liveToolStatus.removeValue(forKey: targetSessionId)
            updateTurnAnswer(language.t("调用真实 DSH 失败：\(error.localizedDescription)", "DSH call failed: \(error.localizedDescription)"))
        }

        return sessions.first(where: { $0.id == targetSessionId }) ?? sessions[0]
    }

    @discardableResult
    public func confirmRevisionLive(workId: String, taskId: String, extraInstruction: String = "") async throws -> DeliverableVersion {
        guard executionMode == .live else {
            return try confirmRevision(workId: workId, taskId: taskId, extraInstruction: extraInstruction)
        }

        await connectDshIfNeeded()
        guard let client = dshSupervisor.client else {
            return try confirmRevision(workId: workId, taskId: taskId, extraInstruction: extraInstruction)
        }

        guard let (wi, ti) = indices(workId: workId, taskId: taskId) else {
            throw WorkflowError.invalidState("Task not found")
        }
        let work = works[wi]
        let task = work.tasks[ti]
        guard task.assigneeId == currentUserId else { throw WorkflowError.unauthorizedAction }
        guard task.stage == .needsRevision || task.stage == .failed else { throw WorkflowError.invalidState("Task does not need revision") }

        let nextVersionNum = (task.latestVersion?.version ?? 0) + 1
        let prevNote = task.latestVersion?.reviewNote ?? ""
        let prevText = task.latestVersion?.text
        let allowedDocs = task.fileIds.compactMap { fid in
            docs.first(where: { $0.id == fid && $0.canRead(userId: currentUserId) })
        }
        let sourceMap = Dictionary(uniqueKeysWithValues: allowedDocs.map { ($0.id, $0.version) })
        let docPayloads = allowedDocs.map {
            DshDocPayload(id: $0.id, name: $0.name, version: $0.version, body: $0.body)
        }

        let draftKey = "\(workId):\(taskId)"
        works[wi].tasks[ti].stage = .running
        liveTaskDrafts[draftKey] = language.t("正在调用真实 DSH 修订 v\(nextVersionNum)…", "Revising v\(nextVersionNum) via DSH…")

        do {
            let start = try await client.executeTask(
                workId: workId,
                taskId: taskId,
                argoSessionId: task.sessionId,
                spaceId: activeSpaceId,
                actorId: currentUserId,
                mode: "revision",
                taskTitle: task.title,
                goal: work.goal,
                instruction: extraInstruction,
                previousDeliverable: prevText,
                reviewNote: prevNote,
                docs: docPayloads,
                outputLanguage: task.outputLanguage
            )
            activeRunIds[task.sessionId] = start.runId
            dshBindings[task.sessionId] = DshSessionBinding(
                argoSessionId: task.sessionId,
                dshSessionId: start.dshSessionId,
                dshFingerprint: start.dshFingerprint,
                resumeState: start.resumeState,
                workspacePath: start.workspacePath,
                modelLabel: start.modelLabel,
                lastTraceId: start.traceId
            )

            var streamed = ""
            var finalStatus = "completed"
            for try await event in client.streamEvents(runId: start.runId) {
                switch event {
                case .textDelta(let delta):
                    streamed += delta
                    liveTaskDrafts[draftKey] = streamed
                case .tool(_, _, let status, _, let labelZh, let labelEn, _, _, _, _, _, _, _):
                    if status == "in_progress" {
                        liveToolStatus[task.sessionId] = language == .en ? (labelEn ?? "Reviewing sources…") : (labelZh ?? "正在核对资料…")
                    } else {
                        liveToolStatus.removeValue(forKey: task.sessionId)
                    }
                case .reasoningDelta, .todoUpdate, .artifactsUpdate:
                    break
                case .usage(let used, let size):
                    dshBindings[task.sessionId]?.contextUsed = used
                    dshBindings[task.sessionId]?.contextSize = size
                case .completed(let text):
                    if !text.isEmpty { streamed = text }
                    finalStatus = "completed"
                case .stopped:
                    finalStatus = "stopped"
                case .uncertain:
                    finalStatus = "uncertain"
                case .failed(let err):
                    throw WorkflowError.invalidState("DSH revision failed: \(err)")
                case .status, .permissionDenied:
                    break
                }
            }

            activeRunIds.removeValue(forKey: task.sessionId)
            liveToolStatus.removeValue(forKey: task.sessionId)
            liveTaskDrafts.removeValue(forKey: draftKey)

            guard finalStatus == "completed", !streamed.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                works[wi].tasks[ti].stage = .needsRevision
                throw WorkflowError.invalidState(
                    finalStatus == "stopped"
                        ? language.t("已停止本次 DSH 修订，原版本未受影响。", "Revision stopped; previous version untouched.")
                        : language.t("DSH 返回状态待核对（\(start.traceId)），请核对状态后重试。", "Result pending verification (\(start.traceId)).")
                )
            }

            let newVer = DeliverableVersion(
                version: nextVersionNum,
                text: streamed,
                createdAt: Date(),
                sessionId: task.sessionId,
                traceId: start.traceId,
                sourceVersions: sourceMap,
                origin: .dshExecution,
                artifactPaths: task.sourceArtifacts.map(\.path)
            )
            works[wi].tasks[ti].versions.append(newVer)
            works[wi].tasks[ti].stage = .pendingReview
            works[wi].tasks[ti].needsRecheck = false
            works[wi].tasks[ti].lastError = nil
            works[wi].tasks[ti].history.append(
                TaskActivity(
                    type: "revised",
                    actorId: currentUserId,
                    version: nextVersionNum,
                    note: "\(start.dshFingerprint) · \(start.resumeState)" + (extraInstruction.isEmpty ? "" : " · \(extraInstruction)")
                )
            )
            works[wi].updatedAt = Date()

            let resumeHint = start.resumeState == "resumed"
                ? "已核实沿用原会话 \(task.sessionId)（\(start.dshFingerprint)）"
                : "已通过真实 DSH 会话 \(task.sessionId)（\(start.dshFingerprint)）"
            postAssistantCard(
                userId: task.assigneeId,
                text: "\(workId) · \(task.id) v\(nextVersionNum) \(resumeHint)生成，等待 \(personName(task.reviewerId)) 验收。",
                workId: workId,
                taskId: taskId,
                version: nextVersionNum
            )
            postAssistantCard(
                userId: task.reviewerId,
                text: "\(workId) · \(task.id) v\(nextVersionNum) 已由真实 DSH 回传，请对比 v\(nextVersionNum - 1) 并验收。",
                workId: workId,
                taskId: taskId,
                version: nextVersionNum
            )
            return newVer
        } catch {
            activeRunIds.removeValue(forKey: task.sessionId)
            liveToolStatus.removeValue(forKey: task.sessionId)
            liveTaskDrafts.removeValue(forKey: draftKey)
            if works[wi].tasks[ti].stage == .running {
                works[wi].tasks[ti].stage = .failed
                works[wi].tasks[ti].lastError = error.localizedDescription
                works[wi].tasks[ti].history.append(
                    TaskActivity(type: "failed", actorId: currentUserId, note: error.localizedDescription)
                )
            }
            throw error
        }
    }

    // MARK: - DeepSeek Super-Agent (Router + Worker Pool + Ticket + Muse Artifacts)

    public var attentionTickets: [SuperAgentTicket] {
        superagentTickets.filter { $0.spaceId == activeSpaceId && $0.needsAttention }
    }

    public var spaceSuperagentTickets: [SuperAgentTicket] {
        superagentTickets.filter { $0.spaceId == activeSpaceId }
    }

    public var mainChatTicket: SuperAgentTicket? {
        spaceSuperagentTickets.first(where: { $0.chatKind == "main" || $0.id.hasPrefix("MAIN-") })
    }

    public var sideChatTickets: [SuperAgentTicket] {
        spaceSuperagentTickets.filter { $0.chatKind != "main" && !$0.id.hasPrefix("MAIN-") }
    }

    public func refreshSuperagentOverview() async {
        guard executionMode == .live, let client = dshSupervisor.client else { return }
        if let ov = try? await client.superagentOverview(spaceId: activeSpaceId) {
            superagentPolicy = ov.policy
            workerSlotsUsed = ov.slots.used
            superagentTickets = ov.tickets
            recentEvals = ov.recentEvals
            if selectedTicketId == nil {
                selectedTicketId = mainChatTicket?.id ?? ov.tickets.first?.id
            }
        }
        if let prof = try? await client.getAgentProfile(orgId: activeOrgId, spaceId: activeSpaceId, actorId: currentUserId) {
            agentProfile = prof
        }
    }

    public var activeOrgId: String {
        activeSpace.orgId
    }

    public func updateAgentIdentity(name: String? = nil, email: String? = nil, inboxEnabled: Bool? = nil) async {
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.updateAgentIdentity(name: name, email: email, inboxEnabled: inboxEnabled) {
            agentProfile = updated
        }
    }

    public func saveAgentSoul(_ content: String) async throws {
        guard let client = dshSupervisor.client else { throw DshRuntimeError.notConnected }
        let blob = try await client.saveAgentSoul(content: content, orgId: activeOrgId, spaceId: activeSpaceId, actorId: currentUserId)
        agentProfile.soul = blob
        agentProfile.soulUpdatedAt = blob.updatedAt
    }

    public func saveAgentMemory(_ content: String) async throws {
        guard let client = dshSupervisor.client else { throw DshRuntimeError.notConnected }
        let blob = try await client.saveAgentMemory(content: content, orgId: activeOrgId, spaceId: activeSpaceId, actorId: currentUserId)
        agentProfile.memory = blob
        agentProfile.memoryUpdatedAt = blob.updatedAt
    }

    public func toggleScheduledTask(id: String, enabled: Bool) async {
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.toggleScheduledTask(id: id, enabled: enabled),
           let idx = agentProfile.scheduledTasks.firstIndex(where: { $0.id == id }) {
            agentProfile.scheduledTasks[idx] = updated
        }
    }

    public func runScheduledTaskNow(id: String) async {
        await connectDshIfNeeded()
        guard let client = dshSupervisor.client else { return }
        if let res = try? await client.runScheduledTaskNow(id: id, spaceId: activeSpaceId, actorId: currentUserId) {
            upsertLocalTicket(res.ticket)
            selectedTicketId = res.ticket.id
            await streamTicketRun(client: client, ticketId: res.ticket.id, runId: res.run.runId)
            await refreshSuperagentOverview()
        }
    }

    public func markInboxMessageRead(id: String) async {
        guard let client = dshSupervisor.client else { return }
        await client.markInboxMessageRead(id: id)
        if let idx = agentProfile.inboxMessages.firstIndex(where: { $0.id == id }) {
            agentProfile.inboxMessages[idx].read = true
        }
    }

    public func renameSideChat(ticketId: String, title: String) async {
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.renameSuperagentTicket(ticketId: ticketId, title: title) {
            upsertLocalTicket(updated)
        }
    }

    public func deleteSideChat(ticketId: String) async {
        guard let client = dshSupervisor.client else { return }
        if (try? await client.deleteSuperagentTicket(ticketId: ticketId)) != nil {
            superagentTickets.removeAll(where: { $0.id == ticketId })
            if selectedTicketId == ticketId {
                selectedTicketId = mainChatTicket?.id ?? sideChatTickets.first?.id
            }
        }
    }

    public func createAgentGoal(title: String, description: String, category: String, linkedDocs: [AgentGoalDocLink] = [], linkedRunIds: [String]? = nil) async {
        guard let client = dshSupervisor.client else { return }
        if let created = try? await client.createAgentGoal(
            title: title,
            description: description,
            category: category,
            linkedDocs: linkedDocs,
            orgId: activeOrgId,
            spaceId: activeSpaceId,
            ownerId: currentUserId,
            linkedRunIds: linkedRunIds
        ) {
            var list = agentProfile.goals ?? []
            list.insert(created, at: 0)
            agentProfile.goals = list
        }
    }

    public func updateAgentGoalStatus(id: String, status: String) async {
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.updateAgentGoalStatus(id: id, status: status, orgId: activeOrgId, spaceId: activeSpaceId),
           var list = agentProfile.goals,
           let idx = list.firstIndex(where: { $0.id == id }) {
            list[idx] = updated
            agentProfile.goals = list
        }
    }

    public func updateAgentGoalSubGoals(id: String, subGoals: [AgentGoalSubGoal]) async {
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.updateAgentGoalSubGoals(id: id, subGoals: subGoals, orgId: activeOrgId, spaceId: activeSpaceId),
           var list = agentProfile.goals,
           let idx = list.firstIndex(where: { $0.id == id }) {
            list[idx] = updated
            agentProfile.goals = list
        }
    }

    public func updateAgentGoalRuns(id: String, linkedRunIds: [String]) async {
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.updateAgentGoalRuns(id: id, linkedRunIds: linkedRunIds, orgId: activeOrgId, spaceId: activeSpaceId),
           var list = agentProfile.goals,
           let idx = list.firstIndex(where: { $0.id == id }) {
            list[idx] = updated
            agentProfile.goals = list
        }
    }

    public func addAgentGoalDiscussion(id: String, text: String) async {
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.addAgentGoalDiscussion(id: id, actorId: currentUserId, text: text, orgId: activeOrgId, spaceId: activeSpaceId),
           var list = agentProfile.goals,
           let idx = list.firstIndex(where: { $0.id == id }) {
            list[idx] = updated
            agentProfile.goals = list
        }
    }

    public var feedGenerating: Bool = false
    public var feedError: String?

    public func saveFeedInstructions(_ instructions: String) async {
        guard let client = dshSupervisor.client else { return }
        if let saved = try? await client.saveFeedInstructions(instructions, orgId: activeOrgId, spaceId: activeSpaceId, actorId: currentUserId) {
            agentProfile.feedInstructions = saved
        }
    }

    public func generateFeedAndIdeas() async {
        await connectDshIfNeeded()
        guard let client = dshSupervisor.client else {
            feedError = language.t("DSH 运行时未连接，无法生成企业建议。", "DSH runtime is offline.")
            return
        }
        feedGenerating = true
        feedError = nil
        defer { feedGenerating = false }
        let payloads = spaceDocs.filter { $0.canRead(userId: currentUserId) }.map {
            DshDocPayload(id: $0.id, name: $0.name, version: $0.version, body: $0.body)
        }
        do {
            let items = try await client.generateFeedAndIdeas(
                orgId: activeOrgId,
                spaceId: activeSpaceId,
                actorId: currentUserId,
                docs: payloads,
                language: language
            )
            agentProfile.feedItems = items
            if items.filter({ $0.kind == "idea" }).isEmpty {
                feedError = language.t("当前空间暂无足够授权来源或未产出带依据建议，不造假卡片。", "No verified sourced ideas generated from current workspace.")
            }
        } catch {
            feedError = error.localizedDescription
        }
    }

    public func toggleFeedLike(id: String) async {
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.toggleFeedLike(id: id, orgId: activeOrgId, spaceId: activeSpaceId, actorId: currentUserId),
           var list = agentProfile.feedItems,
           let idx = list.firstIndex(where: { $0.id == id }) {
            list[idx] = updated
            agentProfile.feedItems = list
        }
    }

    public func setFeedFeedback(id: String, feedback: String?) async {
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.setFeedFeedback(id: id, feedback: feedback, orgId: activeOrgId, spaceId: activeSpaceId, actorId: currentUserId),
           var list = agentProfile.feedItems,
           let idx = list.firstIndex(where: { $0.id == id }) {
            list[idx] = updated
            agentProfile.feedItems = list
        }
    }

    public func setFeedAdoption(id: String, adoptionState: String, adoptedRunId: String? = nil) async {
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.setFeedAdoption(id: id, adoptionState: adoptionState, adoptedRunId: adoptedRunId, orgId: activeOrgId, spaceId: activeSpaceId, actorId: currentUserId),
           var list = agentProfile.feedItems,
           let idx = list.firstIndex(where: { $0.id == id }) {
            list[idx] = updated
            agentProfile.feedItems = list
        }
    }

    public func setSuperagentAcceptMode(_ mode: String) async {
        await connectDshIfNeeded()
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.updateSuperagentPolicy(acceptMode: mode, maxConcurrency: superagentPolicy.maxConcurrency) {
            superagentPolicy = updated
        }
    }

    public func launchSuperagentTicket(
        prompt: String,
        title: String? = nil,
        docIds: [String] = [],
        platformIds: [String] = []
    ) async {
        let trimmed = prompt.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }

        guard executionMode == .live else {
            _ = runCrossPlatformGoal(title: title, prompt: trimmed, platformIds: platformIds)
            return
        }

        await connectDshIfNeeded()
        guard let client = dshSupervisor.client else {
            _ = runCrossPlatformGoal(title: title, prompt: trimmed, platformIds: platformIds)
            return
        }

        var payloads: [DshDocPayload] = docIds.compactMap { fid in
            guard let doc = spaceDocs.first(where: { $0.id == fid && $0.canRead(userId: currentUserId) }) else { return nil }
            return DshDocPayload(id: doc.id, name: doc.name, version: doc.version, body: doc.body)
        }
        let chosenPlatforms = platformIds.isEmpty ? spacePlatforms.filter(\.connected) : spacePlatforms.filter { platformIds.contains($0.id) && $0.connected }
        for p in chosenPlatforms {
            payloads.append(DshDocPayload(id: "platform-\(p.id)", name: "\(p.name)快照", version: p.snapshotVersion, body: p.sampleText))
        }

        do {
            let res = try await client.createSuperagentTicket(
                spaceId: activeSpaceId,
                actorId: currentUserId,
                title: title,
                prompt: trimmed,
                docs: payloads,
                language: language
            )
            recentEvals.insert(res.evalDecision, at: 0)
            guard let ticket = res.ticket else { return }
            recordTicketDocs(ticketId: ticket.id, docIds: docIds)
            upsertLocalTicket(ticket)
            selectedTicketId = ticket.id
            selectedArtifactPath = nil
            selectedArtifactContent = nil

            if let run = res.run {
                await streamTicketRun(client: client, ticketId: ticket.id, runId: run.runId)
            }
            await refreshSuperagentOverview()
        } catch {
            auditEvents.insert(AuditEvent(spaceId: activeSpaceId, actorId: currentUserId, action: "Super-Agent 启动失败", target: error.localizedDescription), at: 0)
        }
    }

    public func replyToSuperagentTicket(ticketId: String, message: String, docIds: [String] = []) async {
        let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        recordTicketDocs(ticketId: ticketId, docIds: docIds)
        applyTicketAnswerLocally(ticketId: ticketId, answer: trimmed)
        await connectDshIfNeeded()
        guard let client = dshSupervisor.client else { return }
        let payloads: [DshDocPayload] = docIds.compactMap { fid in
            guard let doc = spaceDocs.first(where: { $0.id == fid && $0.canRead(userId: currentUserId) }) else { return nil }
            return DshDocPayload(id: doc.id, name: doc.name, version: doc.version, body: doc.body)
        }
        do {
            let res = try await client.replySuperagentTicket(ticketId: ticketId, actorId: currentUserId, message: trimmed, docs: payloads)
            upsertLocalTicket(res.ticket)
            await streamTicketRun(client: client, ticketId: ticketId, runId: res.run.runId)
            await refreshSuperagentOverview()
        } catch {
            if let idx = superagentTickets.firstIndex(where: { $0.id == ticketId }) {
                superagentTickets[idx].stage = "blocked"
                superagentTickets[idx].errorDetail = error.localizedDescription
            }
            auditEvents.insert(AuditEvent(spaceId: activeSpaceId, actorId: currentUserId, action: "Super-Agent 追问失败", target: error.localizedDescription), at: 0)
        }
    }

    /// Applies a user's clarification/follow-up answer strictly to the targeted ticket without affecting sibling tickets.
    public func applyTicketAnswerLocally(ticketId: String, answer: String) {
        let trimmed = answer.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let idx = superagentTickets.firstIndex(where: { $0.id == ticketId }) else { return }
        superagentTickets[idx].messages.append(
            TicketMessage(
                id: "msg-\(UUID().uuidString.prefix(8))",
                role: "user",
                actorId: currentUserId,
                text: trimmed,
                timestamp: ISO8601DateFormatter().string(from: Date())
            )
        )
        superagentTickets[idx].attentionQuestion = nil
        superagentTickets[idx].errorDetail = nil
        if superagentTickets[idx].stage == "awaiting_answer" || superagentTickets[idx].stage == "blocked" {
            superagentTickets[idx].stage = "working"
        }
        superagentTickets[idx].outcome = nil
    }

    public func approveSuperagentTicket(ticketId: String) async {
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.approveSuperagentTicket(ticketId: ticketId) {
            upsertLocalTicket(updated)
            await refreshSuperagentOverview()
        }
    }

    public func stopSuperagentTicket(ticketId: String) async {
        guard let client = dshSupervisor.client else { return }
        if let updated = try? await client.stopSuperagentTicket(ticketId: ticketId) {
            upsertLocalTicket(updated)
            await refreshSuperagentOverview()
        }
    }

    public var artifactLoading: Bool = false
    public var artifactError: String?

    public func loadTicketArtifact(ticket: SuperAgentTicket, relPath: String) async {
        selectedArtifactPath = relPath
        artifactError = nil
        guard let client = dshSupervisor.client else {
            artifactError = language.t("DSH 运行时未连接，无法读取文件。", "DSH runtime is offline.")
            return
        }
        artifactLoading = true
        defer { artifactLoading = false }
        do {
            let res = try await client.readArtifact(argoSessionId: ticket.argoSessionId, relPath: relPath)
            selectedArtifactContent = res.content
        } catch {
            selectedArtifactContent = nil
            artifactError = error.localizedDescription
        }
    }

    public func saveTicketArtifact(ticket: SuperAgentTicket, relPath: String, content: String) async throws {
        guard let client = dshSupervisor.client else { throw DshRuntimeError.notConnected }
        try await client.saveArtifact(argoSessionId: ticket.argoSessionId, relPath: relPath, content: content)
        selectedArtifactContent = content
        await refreshSuperagentOverview()
    }

    private func upsertLocalTicket(_ ticket: SuperAgentTicket) {
        if let idx = superagentTickets.firstIndex(where: { $0.id == ticket.id }) {
            superagentTickets[idx] = ticket
        } else {
            superagentTickets.insert(ticket, at: 0)
        }
    }

    private func streamTicketRun(client: DshRuntimeClient, ticketId: String, runId: String) async {
        var streamedText = ""
        do {
            for try await event in client.streamEvents(runId: runId) {
                guard let idx = superagentTickets.firstIndex(where: { $0.id == ticketId }) else { continue }
                switch event {
                case .status(let st):
                    if st == "running" {
                        superagentTickets[idx].stage = "working"
                        liveAgentAction = language.t("正在处理中", "is working")
                    }
                case .reasoningDelta(let delta):
                    superagentTickets[idx].thinkingText += delta
                    liveAgentAction = language.t("正在思考方案", "is thinking")
                case .todoUpdate(let items):
                    superagentTickets[idx].planItems = items
                    liveAgentAction = language.t("正在规划步骤", "is planning")
                case .tool(let callId, let name, let status, let category, let userLabelZh, let userLabelEn, let mascotZh, let mascotEn, let userDetail, let technicalDetail, let errorMessage, let inputPreview, let outputPreview):
                    if status == "in_progress" {
                        liveAgentAction = language == .en
                            ? (mascotEn ?? "is working")
                            : (mascotZh ?? "正在处理中")
                    }
                    if let sIdx = superagentTickets[idx].toolSteps.firstIndex(where: { $0.id == callId }) {
                        superagentTickets[idx].toolSteps[sIdx].status = status
                        if let z = userLabelZh { superagentTickets[idx].toolSteps[sIdx].userLabelZh = z }
                        if let e = userLabelEn { superagentTickets[idx].toolSteps[sIdx].userLabelEn = e }
                        if let td = technicalDetail { superagentTickets[idx].toolSteps[sIdx].technicalDetail = td }
                        if let em = errorMessage { superagentTickets[idx].toolSteps[sIdx].errorMessage = em }
                        if !outputPreview.isEmpty {
                            superagentTickets[idx].toolSteps[sIdx].outputPreview = outputPreview
                        }
                    } else {
                        superagentTickets[idx].toolSteps.append(
                            ToolStepCard(
                                id: callId,
                                name: name,
                                status: status,
                                category: category,
                                userLabelZh: userLabelZh,
                                userLabelEn: userLabelEn,
                                userDetail: userDetail,
                                technicalDetail: technicalDetail,
                                errorMessage: errorMessage,
                                inputPreview: inputPreview,
                                outputPreview: outputPreview
                            )
                        )
                    }
                case .textDelta(let delta):
                    streamedText += delta
                    superagentTickets[idx].responseText = streamedText
                case .artifactsUpdate(let arts):
                    superagentTickets[idx].artifacts = arts
                    if selectedTicketId == ticketId,
                       let firstOutput = arts.first(where: { $0.isOutput }) ?? arts.first,
                       selectedArtifactPath == nil || selectedArtifactPath == firstOutput.path {
                        let t = superagentTickets[idx]
                        Task { await self.loadTicketArtifact(ticket: t, relPath: firstOutput.path) }
                    }
                case .usage(let used, let size):
                    superagentTickets[idx].contextUsed = used
                    superagentTickets[idx].contextSize = size
                case .completed(let finalText):
                    if !finalText.isEmpty { superagentTickets[idx].responseText = finalText }
                    superagentTickets[idx].stage = "awaiting_review"
                    superagentTickets[idx].activeRunId = nil
                    liveAgentAction = nil
                case .stopped:
                    superagentTickets[idx].stage = "ended"
                    superagentTickets[idx].outcome = "stopped_by_person"
                    superagentTickets[idx].activeRunId = nil
                    liveAgentAction = nil
                case .uncertain(let reason):
                    superagentTickets[idx].stage = "blocked"
                    superagentTickets[idx].errorDetail = reason
                    superagentTickets[idx].activeRunId = nil
                    liveAgentAction = nil
                case .failed(let err):
                    superagentTickets[idx].stage = "blocked"
                    superagentTickets[idx].errorDetail = err
                    superagentTickets[idx].activeRunId = nil
                    liveAgentAction = nil
                case .permissionDenied:
                    break
                }
            }
        } catch {
            if let idx = superagentTickets.firstIndex(where: { $0.id == ticketId }) {
                superagentTickets[idx].stage = "blocked"
                superagentTickets[idx].errorDetail = error.localizedDescription
                superagentTickets[idx].activeRunId = nil
            }
        }
    }
}

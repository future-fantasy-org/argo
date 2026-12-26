import Foundation
import Observation

@Observable
@MainActor
public final class ArgoMobileStore {
    public var language: AppLanguage = .zh
    public var runtimeEndpoint: String = "http://127.0.0.1:4310"
    public var runtimeConnected: Bool = false
    public var llmBaseUrl: String = "https://api.deepseek.com/anthropic"
    public var llmApiKey: String = ""
    public var llmModel: String = "deepseek-chat"
    public var providerStatus: String = ""
    public var poolSummary: String = ""

    public let organizations: [EnterpriseOrg] = [
        EnterpriseOrg(id: "yuanfan", name: "远帆科技", domain: "yuanfan.example", defaultSpaceId: "qingyu"),
        EnterpriseOrg(id: "yunqi", name: "云栖设计", domain: "yunqi.example", defaultSpaceId: "design")
    ]

    public let spaces: [EnterpriseSpace] = [
        EnterpriseSpace(id: "qingyu", orgId: "yuanfan", name: "青屿项目", adminId: "lin", memberIds: ["lin", "zhou", "chen", "su", "xu"]),
        EnterpriseSpace(id: "studio", orgId: "yuanfan", name: "产品与设计", adminId: "lin", memberIds: ["lin", "zhou", "su"]),
        EnterpriseSpace(id: "design", orgId: "yunqi", name: "设计协作", adminId: "lin", memberIds: ["lin", "su", "zhou"])
    ]

    public let people: [EnterprisePerson] = [
        EnterprisePerson(id: "lin", name: "林澄", roleZh: "项目经理", roleEn: "Project Manager"),
        EnterprisePerson(id: "zhou", name: "周宁", roleZh: "交付负责人", roleEn: "Delivery Lead"),
        EnterprisePerson(id: "chen", name: "陈嘉", roleZh: "产品经理", roleEn: "Product Manager"),
        EnterprisePerson(id: "su", name: "苏晴", roleZh: "产品设计师", roleEn: "Product Designer")
    ]

    public var activeOrgId: String = "yuanfan"
    public var activeSpaceId: String = "qingyu"
    public var currentUserId: String = "lin"

    public var docs: [EnterpriseDoc]
    public var platforms: [PlatformSnapshot]
    public var automations: [AutomationTask]
    public var goals: [EnterpriseGoal] = []
    public var ideas: [EnterpriseIdea] = []
    public var runs: [AgentRunItem] = []
    public var approvals: [AgentApprovalEntry] = []

    // Scoped org/space norms vs private per-user personal memory (NEVER mixed or auto-aggregated)
    public var orgSouls: [String: String] = [:]
    public var personalMemories: [String: String] = [:]
    public var ideaInstructions: [String: String] = [:]

    // Active chat thread: nil means Main chat; non-nil is a specific Side chat ID
    public var activeSideChatId: String? = nil

    // Active reviewable draft gate for adopting an Idea (zero side effects until confirmed)
    public var reviewingIdea: EnterpriseIdea? = nil
    public var reviewingDraftPrompt: String = ""

    public var isolationNotice: String {
        language.t("本地隔离演示（无服务端鉴权）", "Local demo isolation (no server auth)")
    }

    public init(seed: Bool = true) {
        if !seed {
            self.docs = []
            self.platforms = []
            self.automations = []
            return
        }
        self.docs = [
            EnterpriseDoc(
                id: "contract",
                orgId: "yuanfan",
                spaceId: "qingyu",
                name: "青屿项目合同节选.pdf",
                kind: "pdf",
                version: 3,
                sizeLabel: "1.2 MB",
                body: "第四条 交付与验收：原定交付日期为 6 月 12 日；交付时间变更需双方书面确认。",
                ownerId: "lin",
                restrictedUserIds: ["chen"]
            ),
            EnterpriseDoc(
                id: "plan",
                orgId: "yuanfan",
                spaceId: "qingyu",
                name: "项目排期表.xlsx",
                kind: "sheet",
                version: 5,
                sizeLabel: "428 KB",
                body: "联调阶段增加两轮安全核验，拟顺延至 6 月 19 日（待客户书面确认）。",
                ownerId: "lin"
            )
        ]

        self.platforms = [
            PlatformSnapshot(id: "feishu", orgId: "yuanfan", nameZh: "飞书", nameEn: "Feishu", scopeZh: "青屿项目组 · 本地只读快照", scopeEn: "Qingyu · Local read-only snapshot", enabled: true),
            PlatformSnapshot(id: "github", orgId: "yuanfan", nameZh: "GitHub", nameEn: "GitHub", scopeZh: "argo-team/workspace · 本地快照", scopeEn: "argo-team/workspace · Local snapshot", enabled: true),
            PlatformSnapshot(id: "jira", orgId: "yuanfan", nameZh: "Jira", nameEn: "Jira", scopeZh: "ARGO Sprint 24 · 本地快照", scopeEn: "ARGO Sprint 24 · Local snapshot", enabled: true),
            PlatformSnapshot(id: "notion", orgId: "yuanfan", nameZh: "Notion", nameEn: "Notion", scopeZh: "产品空间 · 本地快照", scopeEn: "Product · Local snapshot", enabled: false)
        ]

        self.automations = [
            AutomationTask(id: "auto-1", orgId: "yuanfan", spaceId: "qingyu", title: "青屿跨平台进展周报", cadence: "每周五 15:30", nextRunLabel: "Fri 15:30", sourceSummary: "GitHub · Jira · 飞书（快照）", enabled: true),
            AutomationTask(id: "auto-2", orgId: "yuanfan", spaceId: "qingyu", title: "合同与排期风险巡检", cadence: "每日 09:30", nextRunLabel: "Tomorrow 09:30", sourceSummary: "项目排期表 v5", enabled: true)
        ]
    }

    // MARK: - Scoped Computed Views

    public var activeOrg: EnterpriseOrg {
        organizations.first { $0.id == activeOrgId } ?? organizations[0]
    }

    public var activeSpace: EnterpriseSpace {
        spaces.first { $0.id == activeSpaceId && $0.orgId == activeOrgId }
            ?? spaces.first { $0.orgId == activeOrgId }
            ?? spaces[0]
    }

    public var currentUser: EnterprisePerson {
        people.first { $0.id == currentUserId } ?? people[0]
    }

    public var orgSpaces: [EnterpriseSpace] {
        spaces.filter { $0.orgId == activeOrgId }
    }

    public var authorizedDocs: [EnterpriseDoc] {
        docs.filter { $0.orgId == activeOrgId && $0.spaceId == activeSpaceId && $0.canRead(userId: currentUserId) }
    }

    public var scopedPlatforms: [PlatformSnapshot] {
        platforms.filter { $0.orgId == activeOrgId }
    }

    public var scopedAutomations: [AutomationTask] {
        automations.filter { $0.orgId == activeOrgId && $0.spaceId == activeSpaceId }
    }

    public var scopedGoals: [EnterpriseGoal] {
        goals.filter { $0.orgId == activeOrgId && $0.spaceId == activeSpaceId }
    }

    public var scopedIdeas: [EnterpriseIdea] {
        ideas.filter {
            $0.kind == "idea"
                && $0.orgId == activeOrgId
                && $0.spaceId == activeSpaceId
                && $0.actorId == currentUserId
                && $0.feedback != "not_interested"
        }
    }

    public var scopedRuns: [AgentRunItem] {
        runs.filter { $0.orgId == activeOrgId && $0.spaceId == activeSpaceId }
    }

    public var mainChatRuns: [AgentRunItem] {
        scopedRuns.filter { $0.chatKind == "main" }.reversed()
    }

    public var sideChats: [AgentRunItem] {
        scopedRuns.filter { $0.chatKind == "side" }
    }

    public var activeSideChat: AgentRunItem? {
        guard let id = activeSideChatId else { return nil }
        return sideChats.first { $0.id == id }
    }

    public var scopedApprovals: [AgentApprovalEntry] {
        approvals.filter { $0.orgId == activeOrgId && $0.spaceId == activeSpaceId }
    }

    private var orgSpaceKey: String { "\(activeOrgId)::\(activeSpaceId)" }
    private var orgActorKey: String { "\(activeOrgId)::\(currentUserId)" }
    private var ideaScopeKey: String { "\(activeOrgId)::\(activeSpaceId)::\(currentUserId)" }

    public var currentOrgSoul: String {
        orgSouls[orgSpaceKey] ?? "# ORG / SPACE SOUL\n- 以真实授权来源为依据\n- 采纳前经人工审阅确认"
    }

    public var currentPersonalMemory: String {
        personalMemories[orgActorKey] ?? ""
    }

    public var currentIdeaInstructions: String {
        ideaInstructions[ideaScopeKey] ?? ""
    }

    // MARK: - Context Switching

    public func switchOrganization(_ orgId: String) {
        guard let org = organizations.first(where: { $0.id == orgId }) else { return }
        activeOrgId = org.id
        activeSpaceId = org.defaultSpaceId
        reviewingIdea = nil
        reviewingDraftPrompt = ""
    }

    public func switchSpace(_ spaceId: String) {
        guard spaces.contains(where: { $0.id == spaceId && $0.orgId == activeOrgId }) else { return }
        activeSpaceId = spaceId
        reviewingIdea = nil
        reviewingDraftPrompt = ""
    }

    public func switchUser(_ userId: String) {
        guard people.contains(where: { $0.id == userId }) else { return }
        currentUserId = userId
        reviewingIdea = nil
        reviewingDraftPrompt = ""
    }

    // MARK: - Identity & Memory Separation

    public func saveOrgSoul(_ content: String) {
        orgSouls[orgSpaceKey] = content
    }

    public func savePersonalMemory(_ content: String) {
        personalMemories[orgActorKey] = content
    }

    public func saveIdeaInstructions(_ text: String) {
        ideaInstructions[ideaScopeKey] = text
    }

    // MARK: - Goals Lifecycle (No Work Item dependency)

    @discardableResult
    public func createGoal(
        title: String,
        description: String,
        category: String = "项目交付",
        docIds: [String] = [],
        linkedRunIds: [String] = []
    ) -> EnterpriseGoal? {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        let allowedDocs = authorizedDocs
            .filter { docIds.contains($0.id) }
            .map { GoalDocLink(name: "\($0.name) v\($0.version)", path: $0.id, status: "ACTIVE", version: $0.version) }
        let goal = EnterpriseGoal(
            title: trimmed,
            description: description.trimmingCharacters(in: .whitespacesAndNewlines),
            category: category,
            orgId: activeOrgId,
            spaceId: activeSpaceId,
            ownerId: currentUserId,
            linkedDocs: allowedDocs,
            linkedRunIds: linkedRunIds
        )
        goals.insert(goal, at: 0)
        return goal
    }

    public func visibleLinkedDocs(for goal: EnterpriseGoal) -> (visible: [GoalDocLink], hiddenCount: Int) {
        var visible: [GoalDocLink] = []
        for link in goal.linkedDocs {
            if let doc = docs.first(where: { $0.id == link.path }) {
                if doc.canRead(userId: currentUserId) {
                    visible.append(link)
                }
            } else {
                visible.append(link)
            }
        }
        return (visible, goal.linkedDocs.count - visible.count)
    }

    public func addSubGoal(goalId: String, title: String) {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let idx = goals.firstIndex(where: { $0.id == goalId && $0.orgId == activeOrgId && $0.spaceId == activeSpaceId }) else { return }
        goals[idx].subGoals.append(GoalSubItem(title: trimmed))
    }

    public func toggleSubGoal(goalId: String, subGoalId: String) {
        guard let idx = goals.firstIndex(where: { $0.id == goalId && $0.orgId == activeOrgId && $0.spaceId == activeSpaceId }),
              let sIdx = goals[idx].subGoals.firstIndex(where: { $0.id == subGoalId }) else { return }
        goals[idx].subGoals[sIdx].done.toggle()
    }

    public func addGoalDiscussion(goalId: String, text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let idx = goals.firstIndex(where: { $0.id == goalId && $0.orgId == activeOrgId && $0.spaceId == activeSpaceId }) else { return }
        goals[idx].discussions.append(GoalDiscussion(actorId: currentUserId, text: trimmed))
    }

    public func updateGoalStatus(goalId: String, status: String) {
        guard let idx = goals.firstIndex(where: { $0.id == goalId && $0.orgId == activeOrgId && $0.spaceId == activeSpaceId }) else { return }
        goals[idx].status = status
    }

    // MARK: - Sourced Enterprise Ideas (Zero Feed, Zero Auto-Exec, Zero Personal Memory Leakage)

    @discardableResult
    public func generateSourcedIdeasLocally() -> [EnterpriseIdea] {
        let activeGoals = scopedGoals.filter { $0.status != "completed" }
        let accessibleDocs = authorizedDocs
        let recentRuns = scopedRuns

        // Honest empty state: never fabricate cards when no authorized workspace sources exist
        guard !accessibleDocs.isEmpty || !activeGoals.isEmpty || !recentRuns.isEmpty else {
            return []
        }

        var sources: [IdeaSourceRef] = []
        if let doc = accessibleDocs.first {
            sources.append(IdeaSourceRef(kind: "doc", sourceId: doc.id, label: "\(doc.name) v\(doc.version)", version: doc.version))
        }
        if let goal = activeGoals.first {
            sources.append(IdeaSourceRef(kind: "goal", sourceId: goal.id, label: goal.title, timestamp: goal.updatedAt))
        }
        if let run = recentRuns.first {
            sources.append(IdeaSourceRef(kind: "run", sourceId: run.id, label: run.title, timestamp: run.updatedAt))
        }

        let focusNote = currentIdeaInstructions.trimmingCharacters(in: .whitespacesAndNewlines)
        let title = activeGoals.first.map { "推进目标《\($0.title)》的关键风险核对" }
            ?? "基于已授权资料《\(accessibleDocs.first?.name ?? "工作区资料")》梳理行动清单"
        let rationale = focusNote.isEmpty
            ? "依据当前空间授权资料与活跃目标自动提炼（未汇总个人私有记忆）"
            : "结合你的建议偏好「\(focusNote)」与当前空间授权来源提炼"

        let idea = EnterpriseIdea(
            category: "企业建议",
            title: title,
            summary: "建议基于上述授权来源整理可执行核对清单与待确认项，审阅后再决定是否执行。",
            rationale: rationale,
            sources: sources,
            suggestedPrompt: "请基于已授权资料整理《\(title)》的结构化核对清单并标明来源版本。",
            orgId: activeOrgId,
            spaceId: activeSpaceId,
            actorId: currentUserId
        )
        ideas.insert(idea, at: 0)
        return [idea]
    }

    public func toggleIdeaLike(id: String) {
        guard let idx = ideas.firstIndex(where: { $0.id == id && $0.orgId == activeOrgId && $0.spaceId == activeSpaceId && $0.actorId == currentUserId }) else { return }
        ideas[idx].liked.toggle()
    }

    public func setIdeaFeedback(id: String, feedback: String) {
        guard let idx = ideas.firstIndex(where: { $0.id == id && $0.orgId == activeOrgId && $0.spaceId == activeSpaceId && $0.actorId == currentUserId }) else { return }
        ideas[idx].feedback = feedback
    }

    /// Step 1 of adoption: opens reviewable draft gate with ZERO side effects (does NOT create a run)
    public func openIdeaDraft(id: String) {
        guard let idx = ideas.firstIndex(where: { $0.id == id && $0.orgId == activeOrgId && $0.spaceId == activeSpaceId && $0.actorId == currentUserId }),
              let prompt = ideas[idx].effectivePrompt else { return }
        ideas[idx].adoptionState = "drafted"
        reviewingIdea = ideas[idx]
        reviewingDraftPrompt = prompt
    }

    public func cancelIdeaDraft() {
        reviewingIdea = nil
        reviewingDraftPrompt = ""
    }

    /// Step 2 of adoption: only executes when user explicitly confirms the reviewed draft
    @discardableResult
    public func confirmIdeaDraft() -> AgentRunItem? {
        guard let idea = reviewingIdea else { return nil }
        let prompt = reviewingDraftPrompt.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty else { return nil }
        let run = createAgentRun(prompt: prompt)
        if let idx = ideas.firstIndex(where: { $0.id == idea.id }) {
            ideas[idx].adoptionState = "adopted"
            ideas[idx].adoptedRunId = run.id
        }
        reviewingIdea = nil
        reviewingDraftPrompt = ""
        return run
    }

    // MARK: - Agent Run Execution (Core Execution Unit, No Work Item Forced)

    @discardableResult
    public func createAgentRun(prompt: String, docIds: [String] = [], asSideChat: Bool = false) -> AgentRunItem {
        let trimmed = prompt.trimmingCharacters(in: .whitespacesAndNewlines)
        let title = String(trimmed.prefix(28))
        let pickedDocs = authorizedDocs.filter { docIds.contains($0.id) }
        let docNames = pickedDocs.map { "\($0.name) v\($0.version)" }
        let citedLine = docNames.isEmpty
            ? "未附加额外文档，仅基于当前空间上下文整理。"
            : "已核对授权资料：\(docNames.joined(separator: "、"))。"
        let artifactName = "\(title.isEmpty ? "交付简报" : title).md"
        let artifactBody = """
        # \(title.isEmpty ? "Argo 执行简报" : title)

        - **工作空间**：\(activeOrg.name) / \(activeSpace.name)
        - **发起人**：\(currentUser.name)
        - **来源依据**：\(docNames.isEmpty ? "用户输入" : docNames.joined(separator: "、"))

        ## 核心结论
        已按你的要求完成初步梳理（本地演示输出）。如需连接真实 DSH 运行时获取深度联网检索与多步执行，请在设置中配置本地或企业运行时地址。

        ## 下一步建议
        1. 复核关键条款与截止窗口；
        2. 确认后可将此结论直接关联到空间目标（Goals）。
        """
        let run = AgentRunItem(
            chatKind: asSideChat ? "side" : "main",
            orgId: activeOrgId,
            spaceId: activeSpaceId,
            actorId: currentUserId,
            title: title.isEmpty ? "Agent 运行" : title,
            prompt: trimmed,
            stage: "awaiting_review",
            outcome: "completed",
            responseText: "\(citedLine)\n\n已整理完成初步结论与核对清单，完整文稿已生成在下方交付卡片中，点击即可全屏预览或关联到目标。",
            stepSummary: [
                docNames.isEmpty ? "已解析当前工作空间目标与上下文" : "已阅读授权资料（\(docNames.count) 份）",
                "已生成结构化交付简报 \(artifactName)"
            ],
            attachedDocNames: docNames,
            artifactTitle: artifactName,
            artifactExt: "MD",
            artifactBody: artifactBody
        )
        runs.insert(run, at: 0)
        if asSideChat {
            activeSideChatId = run.id
        }
        approvals.insert(
            AgentApprovalEntry(
                orgId: activeOrgId,
                spaceId: activeSpaceId,
                actorId: currentUserId,
                ticketId: run.id,
                action: "读取授权资料",
                target: "\(activeSpace.name) 已授权文档",
                purpose: "仅在当前空间权限范围内读取资料生成草稿",
                scope: "allowed_once",
                technicalDetail: "spaceId=\(activeSpaceId) actorId=\(currentUserId) docs=\(docNames.count)"
            ),
            at: 0
        )
        return run
    }

    public func approveRun(id: String) {
        guard let idx = runs.firstIndex(where: { $0.id == id && $0.orgId == activeOrgId && $0.spaceId == activeSpaceId }) else { return }
        runs[idx].stage = "ended"
        runs[idx].outcome = "completed"
    }

    public func probeRuntime() async {
        let client = ArgoRuntimeClient(baseURLString: runtimeEndpoint)
        let health = await client.probeHealth()
        runtimeConnected = health?.ok == true
        if runtimeConnected {
            if let cfg = try? await client.getProviderConfig() {
                llmBaseUrl = cfg.baseUrl
                llmModel = cfg.model
                providerStatus = cfg.configured
                    ? language.t("已配置 (\(cfg.apiKeyMasked))", "Configured (\(cfg.apiKeyMasked))")
                    : language.t("待配置 API Key", "API Key needed")
            }
            if let snap = try? await client.fetchPoolOverview(spaceId: activeSpaceId) {
                poolSummary = "\(snap.activeCount)/\(snap.maxWorkers) active · \(snap.queuedCount) queued"
            }
        }
    }

    public func saveAndTestProvider() async {
        let client = ArgoRuntimeClient(baseURLString: runtimeEndpoint)
        do {
            let keyArg = llmApiKey.trimmingCharacters(in: .whitespacesAndNewlines)
            let saved = try await client.saveProviderConfig(
                baseUrl: llmBaseUrl,
                apiKey: keyArg.isEmpty ? nil : keyArg,
                model: llmModel
            )
            llmApiKey = ""
            let check = try await client.testProviderConfig()
            providerStatus = check.ok
                ? language.t("已连通（\(check.resolvedProtocol) · \(check.latencyMs)ms · \(saved.apiKeyMasked)）", "Connected (\(check.resolvedProtocol) · \(check.latencyMs)ms · \(saved.apiKeyMasked))")
                : (check.error ?? language.t("连接失败", "Test failed"))
        } catch {
            providerStatus = error.localizedDescription
        }
    }
}

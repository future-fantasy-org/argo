import Foundation
import Observation

@Observable
@MainActor
public final class ArgoMobileStore {
    public var language: AppLanguage = .zh
    let nodeSecrets = KeychainSecretStore(service: "com.futurefantasy.argo.ios.nodes")
    @ObservationIgnored var nodeStream: Task<Void, Never>?
    public internal(set) var bundles: [ArgoPluginView] = []
    @ObservationIgnored public var onApprovalChange: ((Bool, AppLanguage) -> Void)?
    public internal(set) var pendingRequests: [ArgoApprovalRequest] = [] {
        didSet {
            if oldValue != pendingRequests { onApprovalChange?(!pendingRequests.isEmpty, language) }
        }
    }
    public var runtimeMode: RuntimeExecutionMode = .gateway {
        didSet {
            if runtimeMode != oldValue {
                resetConnection()
            }
        }
    }
    public var embeddedTransport: (any ArgoRuntimeTransport)?
    public var runtimeEndpoint: String = UserDefaults.standard.string(forKey: "argo.lastNode") ?? "" {
        didSet { resetConnection() }
    }
    public var runtimeConnected: Bool = false
    public var runtimeVersionLabel: String = ""
    public var runtimeBundleSource: String = ""
    public var runtimeCapabilities: [String] = []
    public var llmBaseUrl: String = "https://api.deepseek.com/anthropic"
    public var llmApiKey: String = ""
    public var llmModel: String = "deepseek-chat"
    public var providerStatus: String = ""
    public var poolSummary: String = ""

    public var activeTransport: any ArgoRuntimeTransport {
        if runtimeMode == .embedded, let embedded = embeddedTransport {
            return embedded
        }
        return nodeClient
    }

    public let organizations: [EnterpriseOrg]

    public let spaces: [EnterpriseSpace]

    public let people: [EnterprisePerson]

    public var activeOrgId: String = "local"
    public var activeSpaceId: String = "local"
    public var currentUserId: String = "owner"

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
        language.t("本地空间（无服务端鉴权）", "Local workspace (no server auth)")
    }

    public init() {
        self.organizations = [EnterpriseOrg(id: "local", name: "本机", domain: "", defaultSpaceId: "local")]
        self.spaces = [EnterpriseSpace(id: "local", orgId: "local", name: "个人空间", adminId: "owner", memberIds: ["owner"])]
        self.people = [EnterprisePerson(id: "owner", name: "我", roleZh: "本机用户", roleEn: "Local user")]
        self.activeOrgId = "local"
        self.activeSpaceId = "local"
        self.currentUserId = "owner"
        self.docs = []
        self.platforms = []
        self.automations = []
    }

    public init(
        organizations: [EnterpriseOrg],
        spaces: [EnterpriseSpace],
        people: [EnterprisePerson],
        activeOrgId: String,
        activeSpaceId: String,
        currentUserId: String,
        docs: [EnterpriseDoc] = [],
        platforms: [PlatformSnapshot] = [],
        automations: [AutomationTask] = []
    ) {
        self.organizations = organizations
        self.spaces = spaces
        self.people = people
        self.activeOrgId = activeOrgId
        self.activeSpaceId = activeSpaceId
        self.currentUserId = currentUserId
        self.docs = docs
        self.platforms = platforms
        self.automations = automations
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
        let offline = runtimeMode == .gateway && !runtimeConnected
        let run = AgentRunItem(
            chatKind: asSideChat ? "side" : "main", orgId: activeOrgId, spaceId: activeSpaceId,
            actorId: currentUserId, title: title, prompt: trimmed, stage: offline ? "blocked" : "working",
            responseText: offline ? language.t("请先连接远程节点", "Connect to a remote node first") : language.t("正在连接 DSH…", "Connecting to DSH…"), attachedDocNames: docNames
        )
        runs.insert(run, at: 0)
        if asSideChat { activeSideChatId = run.id }
        if activeOrgId == "local" { follow(run, docs: pickedDocs) }
        return run
    }

    public func approveRun(id: String) {
        guard let run = scopedRuns.first(where: { $0.id == id && $0.allowedActions.contains("sign_off") }) else { return }
        follow(run, docs: [], approve: true)
    }

    public func probeRuntime() async {
        if runtimeMode == .gateway {
            if !runtimeEndpoint.isEmpty { await connectNode(token: "") }
        } else { await probe(using: activeTransport) }
    }

    private func probe(using transport: any ArgoRuntimeTransport, precomputedHealth: RuntimeHealth? = nil) async {
        let health: RuntimeHealth?
        if let precomputedHealth {
            health = precomputedHealth
        } else {
            health = await transport.probeHealth()
        }
        poolSummary = ""
        providerStatus = health?.ok == true ? "" : "DSH 连接失败"
        runtimeConnected = health?.ok == true
        if runtimeConnected {
            if let ver = try? await transport.versionInfo() {
                runtimeVersionLabel = "\(ver.runtimeVersion) · DSH \(ver.dshVersion)"
                runtimeBundleSource = ver.bundleSource
                runtimeCapabilities = ver.capabilities
            }
            if let cfg = try? await transport.getProviderConfig() {
                llmBaseUrl = cfg.baseUrl
                llmModel = cfg.model
                providerStatus = cfg.configured
                    ? language.t("已配置 (\(cfg.apiKeyMasked))", "Configured (\(cfg.apiKeyMasked))")
                    : language.t("待配置 API Key", "API Key needed")
            }
            if let snap = try? await transport.fetchPoolOverview(spaceId: activeSpaceId) {
                poolSummary = "\(snap.activeCount)/\(snap.maxWorkers) active · \(snap.queuedCount) queued"
            }
        }
    }

    public func saveAndTestProvider() async {
        let transport = activeTransport
        do {
            let keyArg = llmApiKey.trimmingCharacters(in: .whitespacesAndNewlines)
            let saved = try await transport.saveProviderConfig(
                baseUrl: llmBaseUrl,
                apiKey: keyArg.isEmpty ? nil : keyArg,
                model: llmModel
            )
            llmApiKey = ""
            let check = try await transport.testProviderConfig(baseUrl: nil, apiKey: nil)
            providerStatus = check.ok
                ? language.t("已连通（\(check.resolvedProtocol) · \(check.latencyMs)ms · \(saved.apiKeyMasked)）", "Connected (\(check.resolvedProtocol) · \(check.latencyMs)ms · \(saved.apiKeyMasked))")
                : (check.error ?? language.t("连接失败", "Test failed"))
            if check.ok {
                runtimeConnected = true
            }
        } catch {
            providerStatus = error.localizedDescription
        }
    }
}

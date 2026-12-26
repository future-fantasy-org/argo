package com.futurefantasy.argo.data

import com.futurefantasy.argo.model.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

enum class RuntimeHealth { Unchecked, Checking, Connected, Unavailable }

data class ArgoUiState(
    val runtimeHealth: RuntimeHealth = RuntimeHealth.Unchecked,
    val activeSideChatId: String? = null,
    val newSideChat: Boolean = false,
    val linkRunId: String? = null,
    val language: AppLanguage = AppLanguage.ZH,
    val runtimeEndpoint: String = "http://10.0.2.2:4310",
    val activeOrgId: String = "yuanfan",
    val activeSpaceId: String = "qingyu",
    val currentUserId: String = "lin",
    val docs: List<EnterpriseDoc> = defaultDocs(),
    val platforms: List<PlatformSnapshot> = defaultPlatforms(),
    val automations: List<AutomationTask> = defaultAutomations(),
    val goals: List<EnterpriseGoal> = emptyList(),
    val ideas: List<EnterpriseIdea> = emptyList(),
    val runs: List<AgentRunItem> = emptyList(),
    val approvals: List<AgentApprovalEntry> = emptyList(),
    val orgSouls: Map<String, String> = emptyMap(),
    val personalMemories: Map<String, String> = emptyMap(),
    val ideaInstructions: Map<String, String> = emptyMap(),
    val reviewingIdea: EnterpriseIdea? = null,
    val reviewingDraftPrompt: String = "",
) {
    val runtimeConnected get() = runtimeHealth == RuntimeHealth.Connected
    val isMainChat get() = !newSideChat && activeSideChatId == null
    val sideChats get() = searchSideChats("")

    fun searchSideChats(query: String): List<AgentRunItem> {
        val term = query.trim()
        // Newest thread first, but keep its opening title when a follow-up matches.
        return scopedRuns.filter { it.sideChatId != null }.groupBy { it.sideChatId }.values
            .filter { turns -> term.isEmpty() || turns.any { it.prompt.contains(term, ignoreCase = true) } }
            .map { it.last() }
    }

    val displayedRuns get() = if (newSideChat) emptyList() else
        scopedRuns.filter { it.sideChatId == activeSideChatId }.asReversed()
    val boatState get() = displayedRuns.lastOrNull()?.projection?.boatState ?: StarboatState.Idle
    val chatTitle get() = when {
        newSideChat -> language.t("新 Side chat", "New side chat") + " · " + activeSpace.name
        isMainChat -> "Main chat · " + activeSpace.name
        else -> displayedRuns.firstOrNull()?.title.orEmpty()
    }
    val routeTitle get() = displayedRuns.lastOrNull()?.title ?: chatTitle
    val canCompare get() = authorizedDocs.map { it.id }.containsAll(listOf("contract", "plan"))

    fun canLinkGoal(goal: EnterpriseGoal) = linkRunId != null && linkRunId !in goal.linkedRunIds &&
        scopedRuns.any { it.id == linkRunId && it.canLink } && goal in scopedGoals

    val organizations: List<EnterpriseOrg>
        get() = listOf(
            EnterpriseOrg("yuanfan", "远帆科技", "yuanfan.example", "qingyu"),
            EnterpriseOrg("yunqi", "云栖设计", "yunqi.example", "design"),
        )

    val spaces: List<EnterpriseSpace>
        get() = listOf(
            EnterpriseSpace("qingyu", "yuanfan", "青屿项目", "lin", listOf("lin", "zhou", "chen", "su")),
            EnterpriseSpace("studio", "yuanfan", "产品与设计", "lin", listOf("lin", "zhou", "su")),
            EnterpriseSpace("design", "yunqi", "设计协作", "lin", listOf("lin", "su", "zhou")),
        )

    val people: List<EnterprisePerson>
        get() = listOf(
            EnterprisePerson("lin", "林澄", "项目经理", "Project Manager"),
            EnterprisePerson("zhou", "周宁", "交付负责人", "Delivery Lead"),
            EnterprisePerson("chen", "陈嘉", "产品经理", "Product Manager"),
            EnterprisePerson("su", "苏晴", "产品设计师", "Product Designer"),
        )

    val activeOrg: EnterpriseOrg get() = organizations.firstOrNull { it.id == activeOrgId } ?: organizations.first()
    private val memberSpaces get() = spaces.filter { currentUserId in it.memberIds }
    val selectableOrganizations get() = organizations.filter { org -> memberSpaces.any { it.id == org.defaultSpaceId } }
    val orgSpaces: List<EnterpriseSpace> get() = memberSpaces.filter { it.orgId == activeOrgId }
    val activeSpace: EnterpriseSpace get() = orgSpaces.firstOrNull { it.id == activeSpaceId } ?: orgSpaces.first()
    val spaceMembers get() = people.filter { it.id in activeSpace.memberIds }
    val currentUser: EnterprisePerson get() = people.firstOrNull { it.id == currentUserId } ?: people.first()

    val isolationNotice: String
        get() = language.t("本地隔离演示（无服务端鉴权）", "Local demo isolation (no server auth)")

    val authorizedDocs: List<EnterpriseDoc>
        get() = docs.filter { it.orgId == activeOrgId && it.spaceId == activeSpaceId && it.canRead(currentUserId) }

    val scopedPlatforms: List<PlatformSnapshot>
        get() = platforms.filter { it.orgId == activeOrgId }

    val scopedAutomations: List<AutomationTask>
        get() = automations.filter { it.orgId == activeOrgId && it.spaceId == activeSpaceId }

    val scopedGoals: List<EnterpriseGoal>
        get() = goals.filter { it.orgId == activeOrgId && it.spaceId == activeSpaceId }

    val scopedIdeas: List<EnterpriseIdea>
        get() = ideas.filter {
            it.kind == "idea" &&
                it.orgId == activeOrgId &&
                it.spaceId == activeSpaceId &&
                it.actorId == currentUserId &&
                it.feedback != "not_interested"
        }

    val scopedRuns: List<AgentRunItem>
        get() = runs.filter { it.orgId == activeOrgId && it.spaceId == activeSpaceId && it.actorId == currentUserId }

    val scopedApprovals: List<AgentApprovalEntry>
        get() = approvals.filter { it.orgId == activeOrgId && it.spaceId == activeSpaceId && it.actorId == currentUserId }

    val currentOrgSoul: String
        get() = orgSouls["$activeOrgId::$activeSpaceId"]
            ?: "# ORG / SPACE SOUL\n- 以真实授权来源为依据\n- 采纳前经人工审阅确认"

    val currentPersonalMemory: String
        get() = personalMemories["$activeOrgId::$currentUserId"] ?: ""

    val currentIdeaInstructions: String
        get() = ideaInstructions["$activeOrgId::$activeSpaceId::$currentUserId"] ?: ""

    fun visibleLinkedDocs(goal: EnterpriseGoal): Pair<List<GoalDocLink>, Int> {
        val visible = goal.linkedDocs.filter { link ->
            authorizedDocs.any { it.id == link.path }
        }
        return visible to (goal.linkedDocs.size - visible.size)
    }
}

private fun defaultDocs(): List<EnterpriseDoc> = listOf(
    EnterpriseDoc(
        id = "contract",
        orgId = "yuanfan",
        spaceId = "qingyu",
        name = "青屿项目合同节选.pdf",
        kind = "pdf",
        version = 3,
        sizeLabel = "1.2 MB",
        body = "第四条 交付与验收：原定交付日期为 6 月 12 日；交付时间变更需双方书面确认。",
        ownerId = "lin",
        restrictedUserIds = setOf("chen"),
    ),
    EnterpriseDoc(
        id = "plan",
        orgId = "yuanfan",
        spaceId = "qingyu",
        name = "项目排期表.xlsx",
        kind = "sheet",
        version = 5,
        sizeLabel = "428 KB",
        body = "联调阶段增加两轮安全核验，拟顺延至 6 月 19 日（待客户书面确认）。",
        ownerId = "lin",
    ),
)

private fun defaultPlatforms(): List<PlatformSnapshot> = listOf(
    PlatformSnapshot("feishu", "yuanfan", "飞书", "Feishu", "青屿项目组 · 本地只读快照", "Qingyu · Local read-only snapshot", true),
    PlatformSnapshot("github", "yuanfan", "GitHub", "GitHub", "argo-team/workspace · 本地快照", "argo-team/workspace · Local snapshot", true),
    PlatformSnapshot("jira", "yuanfan", "Jira", "Jira", "ARGO Sprint 24 · 本地快照", "ARGO Sprint 24 · Local snapshot", true),
    PlatformSnapshot("notion", "yuanfan", "Notion", "Notion", "产品空间 · 本地快照", "Product · Local snapshot", false),
)

private fun defaultAutomations(): List<AutomationTask> = listOf(
    AutomationTask("auto-1", "yuanfan", "qingyu", "青屿跨平台进展周报", "每周五 15:30", "Fri 15:30", "GitHub · Jira · 飞书（快照）", true),
    AutomationTask("auto-2", "yuanfan", "qingyu", "合同与排期风险巡检", "每日 09:30", "Tomorrow 09:30", "项目排期表 v5", true),
)

class ArgoEnterpriseStore(seed: Boolean = true) {
    private val _state = MutableStateFlow(
        if (seed) ArgoUiState()
        else ArgoUiState(docs = emptyList(), platforms = emptyList(), automations = emptyList()),
    )
    val state: StateFlow<ArgoUiState> = _state.asStateFlow()

    private fun ArgoUiState.resetSession() = copy(
        reviewingIdea = null, reviewingDraftPrompt = "", activeSideChatId = null, newSideChat = false, linkRunId = null,
    )

    fun switchOrganization(orgId: String) {
        _state.update { s ->
            val org = s.selectableOrganizations.firstOrNull { it.id == orgId } ?: return@update s
            s.copy(activeOrgId = org.id, activeSpaceId = org.defaultSpaceId).resetSession()
        }
    }

    fun switchSpace(spaceId: String) {
        _state.update { s ->
            if (s.orgSpaces.none { it.id == spaceId }) return@update s
            s.copy(activeSpaceId = spaceId).resetSession()
        }
    }

    fun switchUser(userId: String) {
        _state.update { s ->
            if (s.spaceMembers.none { it.id == userId }) return@update s
            s.copy(currentUserId = userId).resetSession()
        }
    }

    fun setRuntimeEndpoint(url: String) {
        _state.update { it.copy(runtimeEndpoint = url, runtimeHealth = RuntimeHealth.Unchecked) }
    }

    internal fun setRuntimeHealth(endpoint: String, health: RuntimeHealth) {
        _state.update { if (it.runtimeEndpoint == endpoint) it.copy(runtimeHealth = health) else it }
    }

    internal fun selectChat(id: String? = null, newSide: Boolean = false) {
        _state.update { s ->
            if (id != null && s.sideChats.none { it.sideChatId == id }) return@update s
            s.copy(activeSideChatId = id, newSideChat = newSide && id == null, linkRunId = null)
        }
    }

    internal fun selectRunForLink(id: String?) {
        _state.update { s -> s.copy(linkRunId = s.displayedRuns.firstOrNull { it.id == id && it.canLink }?.id) }
    }

    internal fun linkGoal(goalId: String) {
        _state.update { s ->
            val runId = s.linkRunId ?: return@update s
            val goal = s.scopedGoals.firstOrNull { it.id == goalId && s.canLinkGoal(it) } ?: return@update s
            s.copy(
                goals = s.goals.map { if (it == goal) it.copy(linkedRunIds = it.linkedRunIds + runId) else it },
                linkRunId = null,
            )
        }
    }

    internal fun toggleGoal(goalId: String) {
        val goal = state.value.scopedGoals.firstOrNull { it.id == goalId } ?: return
        updateGoalStatus(goalId, if (goal.completed) "active" else "completed")
    }

    internal fun send(prompt: String, docIds: Set<String>) {
        if (prompt.isBlank()) return
        createAgentRun(prompt, docIds, !state.value.isMainChat)
    }

    internal fun compareDocuments() {
        val current = state.value
        if (current.canCompare) send(
            "核对当前空间已授权合同与排期表中的交付日期差异，并整理书面确认清单。",
            current.authorizedDocs.map { it.id }.toSet(),
        )
    }

    fun saveOrgSoul(content: String) {
        _state.update { s ->
            val key = "${s.activeOrgId}::${s.activeSpaceId}"
            s.copy(orgSouls = s.orgSouls + (key to content))
        }
    }

    fun savePersonalMemory(content: String) {
        _state.update { s ->
            val key = "${s.activeOrgId}::${s.currentUserId}"
            s.copy(personalMemories = s.personalMemories + (key to content))
        }
    }

    fun saveIdeaInstructions(text: String) {
        _state.update { s ->
            val key = "${s.activeOrgId}::${s.activeSpaceId}::${s.currentUserId}"
            s.copy(ideaInstructions = s.ideaInstructions + (key to text))
        }
    }

    fun createGoal(
        title: String,
        description: String,
        category: String = "项目交付",
        docIds: List<String> = emptyList(),
        linkedRunIds: List<String> = emptyList(),
    ): EnterpriseGoal? {
        val trimmed = title.trim()
        if (trimmed.isEmpty()) return null
        var created: EnterpriseGoal? = null
        _state.update { s ->
            val allowedDocs = s.authorizedDocs
                .filter { it.id in docIds }
                .map { GoalDocLink("${it.name} v${it.version}", it.id, "ACTIVE", it.version) }
            val goal = EnterpriseGoal(
                title = trimmed,
                description = description.trim(),
                category = category,
                orgId = s.activeOrgId,
                spaceId = s.activeSpaceId,
                ownerId = s.currentUserId,
                linkedDocs = allowedDocs,
                linkedRunIds = linkedRunIds,
            )
            created = goal
            s.copy(goals = listOf(goal) + s.goals, linkRunId = null)
        }
        return created
    }

    fun addSubGoal(goalId: String, title: String) {
        val trimmed = title.trim()
        if (trimmed.isEmpty()) return
        _state.update { s ->
            s.copy(goals = s.goals.map { g ->
                if (g.id == goalId && g.orgId == s.activeOrgId && g.spaceId == s.activeSpaceId) {
                    g.copy(subGoals = g.subGoals + GoalSubItem(title = trimmed))
                } else g
            })
        }
    }

    fun toggleSubGoal(goalId: String, subGoalId: String) {
        _state.update { s ->
            s.copy(goals = s.goals.map { g ->
                if (g.id == goalId && g.orgId == s.activeOrgId && g.spaceId == s.activeSpaceId) {
                    g.copy(subGoals = g.subGoals.map { sg -> if (sg.id == subGoalId) sg.copy(done = !sg.done) else sg })
                } else g
            })
        }
    }

    fun addGoalDiscussion(goalId: String, text: String) {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return
        _state.update { s ->
            s.copy(goals = s.goals.map { g ->
                if (g.id == goalId && g.orgId == s.activeOrgId && g.spaceId == s.activeSpaceId) {
                    g.copy(discussions = g.discussions + GoalDiscussion(actorId = s.currentUserId, text = trimmed))
                } else g
            })
        }
    }

    fun updateGoalStatus(goalId: String, status: String) {
        _state.update { s ->
            s.copy(goals = s.goals.map { g ->
                if (g.id == goalId && g.orgId == s.activeOrgId && g.spaceId == s.activeSpaceId) {
                    g.copy(status = status)
                } else g
            })
        }
    }

    fun generateSourcedIdeasLocally(): List<EnterpriseIdea> {
        val s = _state.value
        val activeGoals = s.scopedGoals.filterNot { it.completed }
        val accessibleDocs = s.authorizedDocs
        val recentRuns = s.scopedRuns
        // Honest empty state: never fabricate cards when no authorized sources exist
        if (accessibleDocs.isEmpty() && activeGoals.isEmpty() && recentRuns.isEmpty()) {
            return emptyList()
        }
        val sources = buildList {
            accessibleDocs.firstOrNull()?.let { add(IdeaSourceRef("doc", it.id, "${it.name} v${it.version}", it.version)) }
            activeGoals.firstOrNull()?.let { add(IdeaSourceRef("goal", it.id, it.title, timestamp = it.updatedAt)) }
            recentRuns.firstOrNull()?.let { add(IdeaSourceRef("run", it.id, it.title, timestamp = it.updatedAt)) }
        }
        val title = activeGoals.firstOrNull()?.let { "推进目标《${it.title}》的关键风险核对" }
            ?: "基于已授权资料《${accessibleDocs.firstOrNull()?.name ?: "工作区资料"}》梳理行动清单"
        val focus = s.currentIdeaInstructions.trim()
        val rationale = if (focus.isEmpty()) {
            "依据当前空间授权资料与活跃目标自动提炼（未汇总个人私有记忆）"
        } else {
            "结合你的建议偏好「$focus」与当前空间授权来源提炼"
        }
        val prompt = "请基于已授权资料整理《$title》的结构化核对清单并标明来源版本。"
        val idea = EnterpriseIdea(
            category = "企业建议",
            title = title,
            summary = "建议基于上述授权来源整理可执行核对清单与待确认项，审阅后再决定是否执行。",
            rationale = rationale,
            sources = sources,
            suggestedPrompt = prompt,
            actionPrompt = prompt,
            orgId = s.activeOrgId,
            spaceId = s.activeSpaceId,
            actorId = s.currentUserId,
        )
        _state.update { it.copy(ideas = listOf(idea) + it.ideas) }
        return listOf(idea)
    }

    fun toggleIdeaLike(id: String) {
        _state.update { s ->
            s.copy(ideas = s.ideas.map { idea ->
                if (idea.id == id && idea.orgId == s.activeOrgId && idea.spaceId == s.activeSpaceId && idea.actorId == s.currentUserId) {
                    idea.copy(liked = !idea.liked)
                } else idea
            })
        }
    }

    fun setIdeaFeedback(id: String, feedback: String) {
        _state.update { s ->
            if (s.scopedIdeas.none { it.id == id }) return@update s
            val updated = s.copy(ideas = s.ideas.map { if (it.id == id) it.copy(feedback = feedback) else it })
            if (feedback == "not_interested" && s.reviewingIdea?.id == id) {
                updated.copy(reviewingIdea = null, reviewingDraftPrompt = "")
            } else updated
        }
    }

    /** Opens reviewable draft gate with ZERO side effects (does NOT create a run). */
    fun openIdeaDraft(id: String) {
        _state.update { s ->
            val target = s.scopedIdeas.firstOrNull { it.id == id } ?: return@update s
            val prompt = target.effectivePrompt ?: return@update s
            val updated = s.ideas.map { if (it.id == id) it.copy(adoptionState = "drafted") else it }
            s.copy(ideas = updated, reviewingIdea = target.copy(adoptionState = "drafted"), reviewingDraftPrompt = prompt)
        }
    }

    fun updateReviewingDraftPrompt(prompt: String) {
        _state.update { it.copy(reviewingDraftPrompt = prompt) }
    }

    fun cancelIdeaDraft() {
        _state.update { it.copy(reviewingIdea = null, reviewingDraftPrompt = "") }
    }

    /** Only executes when user explicitly confirms the reviewed draft. */
    fun confirmIdeaDraft(): AgentRunItem? {
        var confirmed: AgentRunItem? = null
        _state.update { s ->
            confirmed = null
            val idea = s.scopedIdeas.firstOrNull { it.id == s.reviewingIdea?.id } ?: return@update s
            val prompt = s.reviewingDraftPrompt.trim().ifEmpty { return@update s }
            val run = ReplayTransport.start(s, prompt, idea.sources.filter { it.kind == "doc" }.map { it.id }, false)
            confirmed = run
            s.record(run).copy(
                ideas = s.ideas.map { if (it.id == idea.id) it.copy(adoptionState = "adopted", adoptedRunId = run.id) else it },
                reviewingIdea = null,
                reviewingDraftPrompt = "",
            )
        }
        return confirmed
    }

    fun createAgentRun(prompt: String, docIds: Collection<String> = emptyList(), asSideChat: Boolean = false): AgentRunItem {
        val trimmed = prompt.trim()
        require(trimmed.isNotEmpty())
        lateinit var created: AgentRunItem
        _state.update { s ->
            created = ReplayTransport.start(s, trimmed, docIds, asSideChat)
            s.record(created)
        }
        return created
    }

    private fun ArgoUiState.record(run: AgentRunItem): ArgoUiState {
        val approval = AgentApprovalEntry(
            orgId = activeOrgId,
            spaceId = activeSpaceId,
            actorId = currentUserId,
            ticketId = run.id,
            action = "读取授权资料",
            target = "${activeSpace.name} 已授权文档",
            purpose = "仅在当前空间权限范围内读取资料生成草稿",
            scope = "allowed_once",
            technicalDetail = "spaceId=$activeSpaceId actorId=$currentUserId docs=${run.attachedDocNames.size}",
        )
        return copy(
            runs = listOf(run) + runs,
            approvals = if (run.attachedDocNames.isEmpty()) approvals else listOf(approval) + approvals,
            activeSideChatId = run.sideChatId,
            newSideChat = false,
            linkRunId = null,
        )
    }

    fun approveRun(id: String) {
        _state.update { s ->
            val target = s.displayedRuns.firstOrNull { it.id == id && it.canSignOff } ?: return@update s
            s.copy(runs = s.runs.map { if (it == target) ReplayTransport.signOff(it, s.language) else it })
        }
    }
}

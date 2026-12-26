package com.futurefantasy.argo.data

import com.futurefantasy.argo.model.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

data class ArgoUiState(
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
    val orgSpaces: List<EnterpriseSpace> get() = spaces.filter { it.orgId == activeOrgId }
    val activeSpace: EnterpriseSpace get() = orgSpaces.firstOrNull { it.id == activeSpaceId } ?: orgSpaces.first()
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
        get() = runs.filter { it.orgId == activeOrgId && it.spaceId == activeSpaceId }

    val scopedApprovals: List<AgentApprovalEntry>
        get() = approvals.filter { it.orgId == activeOrgId && it.spaceId == activeSpaceId }

    val currentOrgSoul: String
        get() = orgSouls["$activeOrgId::$activeSpaceId"]
            ?: "# ORG / SPACE SOUL\n- 以真实授权来源为依据\n- 采纳前经人工审阅确认"

    val currentPersonalMemory: String
        get() = personalMemories["$activeOrgId::$currentUserId"] ?: ""

    val currentIdeaInstructions: String
        get() = ideaInstructions["$activeOrgId::$activeSpaceId::$currentUserId"] ?: ""

    fun visibleLinkedDocs(goal: EnterpriseGoal): Pair<List<GoalDocLink>, Int> {
        val visible = goal.linkedDocs.filter { link ->
            val doc = docs.firstOrNull { it.id == link.path }
            doc == null || doc.canRead(currentUserId)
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

    fun switchOrganization(orgId: String) {
        _state.update { s ->
            val org = s.organizations.firstOrNull { it.id == orgId } ?: return@update s
            s.copy(activeOrgId = org.id, activeSpaceId = org.defaultSpaceId, reviewingIdea = null, reviewingDraftPrompt = "")
        }
    }

    fun switchSpace(spaceId: String) {
        _state.update { s ->
            if (s.orgSpaces.none { it.id == spaceId }) return@update s
            s.copy(activeSpaceId = spaceId, reviewingIdea = null, reviewingDraftPrompt = "")
        }
    }

    fun switchUser(userId: String) {
        _state.update { s ->
            if (s.people.none { it.id == userId }) return@update s
            s.copy(currentUserId = userId, reviewingIdea = null, reviewingDraftPrompt = "")
        }
    }

    fun setRuntimeEndpoint(url: String) {
        _state.update { it.copy(runtimeEndpoint = url.trim()) }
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
            s.copy(goals = listOf(goal) + s.goals)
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
        val activeGoals = s.scopedGoals.filter { it.status != "completed" }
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
            s.copy(ideas = s.ideas.map { idea ->
                if (idea.id == id && idea.orgId == s.activeOrgId && idea.spaceId == s.activeSpaceId && idea.actorId == s.currentUserId) {
                    idea.copy(feedback = feedback)
                } else idea
            })
        }
    }

    /** Opens reviewable draft gate with ZERO side effects (does NOT create a run). */
    fun openIdeaDraft(id: String) {
        _state.update { s ->
            val target = s.ideas.firstOrNull {
                it.id == id && it.orgId == s.activeOrgId && it.spaceId == s.activeSpaceId && it.actorId == s.currentUserId
            } ?: return@update s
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
        val current = _state.value
        val idea = current.reviewingIdea ?: return null
        val prompt = current.reviewingDraftPrompt.trim()
        if (prompt.isEmpty()) return null
        val run = createAgentRun(prompt)
        _state.update { s ->
            s.copy(
                ideas = s.ideas.map { if (it.id == idea.id) it.copy(adoptionState = "adopted", adoptedRunId = run.id) else it },
                reviewingIdea = null,
                reviewingDraftPrompt = "",
            )
        }
        return run
    }

    fun createAgentRun(prompt: String): AgentRunItem {
        val trimmed = prompt.trim()
        val s = _state.value
        val run = AgentRunItem(
            orgId = s.activeOrgId,
            spaceId = s.activeSpaceId,
            actorId = s.currentUserId,
            title = trimmed.take(28).ifEmpty { "Agent 运行" },
            prompt = trimmed,
            responseText = "已基于当前空间授权资料完成初步整理（本地演示输出）。如需连接真实 DSH，请在设置中配置运行时地址。",
            stepSummary = listOf("已核对当前空间授权资料", "已生成结构化建议草稿"),
        )
        val approval = AgentApprovalEntry(
            orgId = s.activeOrgId,
            spaceId = s.activeSpaceId,
            actorId = s.currentUserId,
            ticketId = run.id,
            action = "读取授权资料",
            target = "${s.activeSpace.name} 已授权文档",
            purpose = "仅在当前空间权限范围内读取资料生成草稿",
            scope = "allowed_once",
            technicalDetail = "spaceId=${s.activeSpaceId} actorId=${s.currentUserId}",
        )
        _state.update { it.copy(runs = listOf(run) + it.runs, approvals = listOf(approval) + it.approvals) }
        return run
    }
}

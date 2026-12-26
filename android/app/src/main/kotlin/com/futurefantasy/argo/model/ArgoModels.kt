package com.futurefantasy.argo.model

import java.time.Instant
import java.util.UUID

enum class AppLanguage {
    ZH, EN;

    fun t(zh: String, en: String): String = if (this == EN) en else zh
}

data class EnterpriseOrg(
    val id: String,
    val name: String,
    val domain: String,
    val defaultSpaceId: String,
)

data class EnterpriseSpace(
    val id: String,
    val orgId: String,
    val name: String,
    val adminId: String,
    val memberIds: List<String>,
)

data class EnterprisePerson(
    val id: String,
    val name: String,
    val roleZh: String,
    val roleEn: String,
)

data class EnterpriseDoc(
    val id: String,
    val orgId: String,
    val spaceId: String,
    val name: String,
    val kind: String,
    val version: Int,
    val sizeLabel: String,
    val body: String,
    val ownerId: String,
    val restrictedUserIds: Set<String> = emptySet(),
) {
    fun canRead(userId: String): Boolean = userId !in restrictedUserIds
}

data class PlatformSnapshot(
    val id: String,
    val orgId: String,
    val nameZh: String,
    val nameEn: String,
    val scopeZh: String,
    val scopeEn: String,
    val enabled: Boolean,
    val isLocalDemoSnapshot: Boolean = true,
)

data class AutomationTask(
    val id: String,
    val orgId: String,
    val spaceId: String,
    val title: String,
    val cadence: String,
    val nextRunLabel: String,
    val sourceSummary: String,
    val enabled: Boolean,
)

data class GoalDocLink(
    val name: String,
    val path: String,
    val status: String = "ACTIVE",
    val version: Int? = null,
)

data class GoalSubItem(
    val id: String = "sg-${UUID.randomUUID().toString().take(6)}",
    val title: String,
    val done: Boolean = false,
    val updatedAt: String = Instant.now().toString(),
)

data class GoalDiscussion(
    val id: String = "gd-${UUID.randomUUID().toString().take(6)}",
    val actorId: String,
    val text: String,
    val createdAt: String = Instant.now().toString(),
)

data class EnterpriseGoal(
    val id: String = "goal-${UUID.randomUUID().toString().take(6)}",
    val title: String,
    val description: String,
    val category: String,
    val status: String = "active", // active | paused | completed
    val orgId: String,
    val spaceId: String,
    val ownerId: String,
    val linkedDocs: List<GoalDocLink> = emptyList(),
    val subGoals: List<GoalSubItem> = emptyList(),
    val discussions: List<GoalDiscussion> = emptyList(),
    val linkedRunIds: List<String> = emptyList(),
    val updatedAt: String = Instant.now().toString(),
) {
    val completed: Boolean get() = status == "completed"
    fun statusLabel(lang: AppLanguage) = when (status) {
        "active" -> lang.t("进行中", "Active")
        "paused" -> lang.t("已暂停", "Paused")
        "completed" -> lang.t("已完成", "Completed")
        else -> status
    }
}

data class IdeaSourceRef(
    val kind: String, // doc | goal | run | artifact
    val id: String,
    val label: String,
    val version: Int? = null,
    val timestamp: String? = null,
)

data class EnterpriseIdea(
    val id: String = "idea-${UUID.randomUUID().toString().take(8)}",
    val kind: String = "idea",
    val category: String,
    val title: String,
    val summary: String,
    val rationale: String,
    val sources: List<IdeaSourceRef>,
    val suggestedPrompt: String?,
    val actionPrompt: String? = suggestedPrompt,
    val liked: Boolean = false,
    val feedback: String? = null, // more_like_this | not_interested
    val adoptionState: String = "none", // none | drafted | adopted
    val adoptedRunId: String? = null,
    val orgId: String,
    val spaceId: String,
    val actorId: String,
    val createdAt: String = Instant.now().toString(),
) {
    val effectivePrompt: String?
        get() = suggestedPrompt?.takeIf { it.isNotBlank() } ?: actionPrompt?.takeIf { it.isNotBlank() }
}

enum class StarboatState(private val zh: String, private val en: String) {
    Idle("待机", "Ready"),
    Working("航行处理中", "Sailing"),
    NeedsAttention("停泊 · 需确认", "Docked · Attention"),
    Completed("已靠岸完成", "Completed");

    fun statusText(language: AppLanguage) = language.t(zh, en)
}

/** Supplied by the runtime. An ended run is not necessarily signed off. */
data class TurnProjection(
    val stage: String,
    val outcome: String?,
    val statusBadge: String,
    val boatState: StarboatState,
    val allowedActions: Set<String>,
    val signedOff: Boolean,
)

data class AgentRunItem(
    val id: String = "TK-${UUID.randomUUID().toString().take(6).uppercase()}",
    val ticketId: String? = null,
    val runtimeUrl: String? = null,
    val orgId: String,
    val spaceId: String,
    val actorId: String,
    val title: String,
    val prompt: String,
    val sideChatId: String?,
    val projection: TurnProjection,
    val responseText: String,
    val stepSummary: List<String>,
    val attachedDocNames: List<String>,
    val artifactTitle: String,
    val artifactExt: String,
    val artifactBody: String,
    val updatedAt: String = Instant.now().toString(),
) {
    val stage get() = projection.stage
    val outcome get() = projection.outcome
    val canPreview get() = "open_canvas" in projection.allowedActions
    val canSignOff get() = "sign_off" in projection.allowedActions
    val canLink get() = "link_goal" in projection.allowedActions
}

data class AgentApprovalEntry(
    val id: String = "apr-${UUID.randomUUID().toString().take(6)}",
    val orgId: String,
    val spaceId: String,
    val actorId: String,
    val ticketId: String? = null,
    val action: String,
    val target: String,
    val purpose: String,
    val scope: String, // allowed_once | always_allowed | denied
    val technicalDetail: String? = null,
    val timestamp: String = Instant.now().toString(),
) {
    fun scopeLabel(lang: AppLanguage) = when (scope) {
        "allowed_once" -> lang.t("仅允许一次", "Allowed once")
        "always_allowed" -> lang.t("始终允许", "Always allowed")
        "denied" -> lang.t("已拒绝", "Denied")
        else -> scope
    }
}

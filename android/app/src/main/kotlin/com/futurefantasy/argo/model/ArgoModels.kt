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
)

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

data class AgentRunItem(
    val id: String = "TK-${UUID.randomUUID().toString().take(6).uppercase()}",
    val orgId: String,
    val spaceId: String,
    val actorId: String,
    val title: String,
    val prompt: String,
    val stage: String = "awaiting_review",
    val outcome: String? = "completed",
    val responseText: String = "",
    val stepSummary: List<String> = emptyList(),
    val updatedAt: String = Instant.now().toString(),
)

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
)

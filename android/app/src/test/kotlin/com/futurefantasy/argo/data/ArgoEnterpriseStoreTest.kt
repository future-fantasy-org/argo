package com.futurefantasy.argo.data

import org.junit.Assert.*
import org.junit.Test

class ArgoEnterpriseStoreTest {

    @Test
    fun defaultProductionStateIsCleanLocalWorkspace() {
        val store = ArgoEnterpriseStore()
        val s = store.state.value
        assertEquals("local", s.activeOrgId)
        assertEquals("local", s.activeSpaceId)
        assertEquals("owner", s.currentUserId)
        assertEquals("本机", s.activeOrg.name)
        assertEquals("个人空间", s.activeSpace.name)
        assertEquals("我", s.currentUser.name)
        assertTrue(s.docs.isEmpty())
        assertTrue(s.platforms.isEmpty())
        assertTrue(s.automations.isEmpty())
        assertTrue(s.goals.isEmpty())
        assertTrue(s.ideas.isEmpty())
        assertTrue(s.runs.isEmpty())
        assertTrue(store.generateSourcedIdeasLocally().isEmpty())
    }

    @Test
    fun goalsLifecycleAndRestrictedDocsHiding() {
        val store = ArgoEnterpriseStore(demoSeedState())
        assertTrue(store.state.value.isolationNotice.contains("本地空间"))
        assertTrue(store.state.value.scopedGoals.isEmpty())

        val goal = store.createGoal(
            title = "青屿 6 月里程碑交付",
            description = "直接关联运行与授权资料，不强制建事项",
            docIds = listOf("contract", "plan"),
            linkedRunIds = listOf("TK-AND001"),
        )
        assertNotNull(goal)
        assertEquals(2, goal!!.linkedDocs.size)
        assertEquals(listOf("TK-AND001"), goal.linkedRunIds)

        store.addSubGoal(goal.id, "核对书面延期条款")
        val subId = store.state.value.scopedGoals.first().subGoals.first().id
        store.toggleSubGoal(goal.id, subId)
        assertTrue(store.state.value.scopedGoals.first().subGoals.first().done)

        store.addGoalDiscussion(goal.id, "已确认周四复核")
        assertEquals(1, store.state.value.scopedGoals.first().discussions.size)

        // Chen is restricted on `contract`
        store.switchUser("chen")
        val (visible, hidden) = store.state.value.visibleLinkedDocs(store.state.value.scopedGoals.first())
        assertEquals(1, visible.size)
        assertEquals(1, hidden)
    }

    @Test
    fun orgSpaceActorIsolationAndMemorySeparation() {
        val store = ArgoEnterpriseStore(demoSeedState())
        store.saveOrgSoul("# Yuanfan Qingyu Norm")
        store.savePersonalMemory("# Lin private note")

        store.switchUser("chen")
        assertEquals("", store.state.value.currentPersonalMemory)

        store.switchUser("zhou") // Member of both demo organizations.
        store.switchOrganization("yunqi")
        assertEquals("yunqi", store.state.value.activeOrgId)
        assertTrue(store.state.value.scopedGoals.isEmpty())
        assertTrue(store.generateSourcedIdeasLocally().isEmpty())
    }

    @Test
    fun spaceMembershipConstrainsBothThePickerAndDirectSwitchRequests() {
        val store = ArgoEnterpriseStore(demoSeedState())
        store.switchSpace("studio")
        store.saveOrgSoul("仅限产品与设计")
        assertFalse(store.state.value.spaceMembers.any { it.id == "chen" })
        store.switchUser("chen")
        assertEquals("lin", store.state.value.currentUserId)

        store.switchSpace("qingyu")
        store.switchUser("chen")
        assertEquals(listOf("qingyu"), store.state.value.orgSpaces.map { it.id })
        assertEquals(listOf("yuanfan"), store.state.value.selectableOrganizations.map { it.id })
        store.switchSpace("studio")
        store.switchOrganization("yunqi")
        assertEquals("qingyu", store.state.value.activeSpaceId)
        assertNotEquals("仅限产品与设计", store.state.value.currentOrgSoul)
    }

    @Test
    fun sourcedIdeasReviewableDraftGateHasZeroSideEffectsBeforeConfirmation() {
        val store = ArgoEnterpriseStore(demoSeedState())
        val generated = store.generateSourcedIdeasLocally()
        assertEquals(1, generated.size)
        val idea = generated.first()
        assertEquals("idea", idea.kind)
        assertTrue(idea.sources.isNotEmpty())
        assertEquals(idea.suggestedPrompt, idea.actionPrompt)

        val runsBefore = store.state.value.scopedRuns.size
        store.openIdeaDraft(idea.id)
        assertNotNull(store.state.value.reviewingIdea)
        assertEquals(runsBefore, store.state.value.scopedRuns.size)
        assertEquals("drafted", store.state.value.scopedIdeas.first().adoptionState)

        store.cancelIdeaDraft()
        assertNull(store.state.value.reviewingIdea)
        assertEquals(runsBefore, store.state.value.scopedRuns.size)

        store.openIdeaDraft(idea.id)
        val confirmed = store.confirmIdeaDraft()
        assertNotNull(confirmed)
        assertEquals(runsBefore + 1, store.state.value.scopedRuns.size)
        assertEquals("adopted", store.state.value.scopedIdeas.first().adoptionState)

        store.toggleIdeaLike(idea.id)
        assertTrue(store.state.value.scopedIdeas.first().liked)
        store.setIdeaFeedback(idea.id, "not_interested")
        assertTrue(store.state.value.scopedIdeas.isEmpty())
    }
}

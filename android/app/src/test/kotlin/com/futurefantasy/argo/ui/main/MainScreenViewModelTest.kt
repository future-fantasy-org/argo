package com.futurefantasy.argo.ui.main

import com.futurefantasy.argo.data.ArgoAction
import com.futurefantasy.argo.data.ArgoAction.*
import com.futurefantasy.argo.data.RuntimeHealth
import com.futurefantasy.argo.model.StarboatState
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.Assert.*
import org.junit.Test

class MainScreenViewModelTest {
    private val model = MainScreenViewModel()
    private val state get() = model.uiState.value
    private fun dispatch(vararg actions: ArgoAction) = actions.forEach(model::dispatch)

    @Test
    fun replayBindsAuthorizedVersionsOnceAndSignOffPreservesTheDocument() {
        dispatch(Send("  ", setOf("plan")))
        assertTrue(state.displayedRuns.isEmpty())
        assertEquals(StarboatState.Idle, state.boatState)

        dispatch(Send("  核对 {actor}  ", setOf("plan", "contract")))
        val turn = state.displayedRuns.single()
        assertEquals("核对 {actor}.md", turn.artifactTitle)
        assertEquals(listOf("青屿项目合同节选.pdf v3", "项目排期表.xlsx v5"), turn.attachedDocNames)
        assertTrue(turn.artifactBody.contains(turn.attachedDocNames.joinToString("、")))
        assertTrue(turn.artifactBody.contains(state.currentUser.name))
        assertTrue(turn.responseText.contains("本地演示"))
        assertEquals("已阅读授权资料（2 份）", turn.stepSummary.first())
        assertEquals(turn.id, state.scopedApprovals.single().ticketId)
        assertEquals(StarboatState.NeedsAttention, state.boatState)
        assertTrue(turn.canSignOff && turn.canLink && turn.canPreview)
        assertEquals("待验收", turn.projection.statusBadge)

        dispatch(SignOff(turn.id), SignOff(turn.id))
        val signed = state.displayedRuns.single()
        assertTrue(signed.projection.signedOff)
        assertEquals("已完成", signed.projection.statusBadge)
        assertFalse(signed.canSignOff)
        assertTrue(signed.canLink && signed.canPreview)
        assertEquals(turn.artifactBody, signed.artifactBody)
        assertEquals(StarboatState.Completed, state.boatState)
    }

    @Test
    fun newSideChatsAreDistinctAndFollowUpsStayInTheSelectedThread() {
        dispatch(Send("主对话", emptySet()), NewSideChat)
        assertTrue(state.displayedRuns.isEmpty())
        dispatch(Send("合同", emptySet()))
        val first = requireNotNull(state.activeSideChatId)
        dispatch(NewSideChat, Send("排期", emptySet()))
        val second = requireNotNull(state.activeSideChatId)
        assertNotEquals(first, second)

        dispatch(SelectSideChat(first), Send("补充条款", emptySet()))
        assertEquals(2, state.sideChats.size)
        assertEquals(listOf("合同", "补充条款"), state.displayedRuns.map { it.prompt })
        assertEquals("合同", state.sideChats.first().title)
        assertEquals("合同", state.searchSideChats(" 条款 ").single().title)
        assertTrue(state.scopedApprovals.isEmpty())
        dispatch(SelectSideChat(second))
        assertEquals("排期", state.displayedRuns.single().prompt)
        dispatch(MainChat)
        assertEquals("主对话", state.displayedRuns.single().prompt)
    }

    @Test
    fun switchingIdentityClearsPendingActionsAndRejectsStaleSelections() {
        dispatch(NewSideChat, CompareDocuments, GenerateIdeas)
        val run = state.displayedRuns.single()
        val ideaId = state.scopedIdeas.single().id
        dispatch(BeginLink(run.id), OpenDraft(ideaId), SwitchUser("chen"))
        assertTrue(state.isMainChat && state.sideChats.isEmpty())
        assertTrue(state.scopedRuns.isEmpty() && state.scopedApprovals.isEmpty())
        assertNull(state.linkRunId)
        assertNull(state.reviewingIdea)
        assertFalse(state.canCompare)

        val switched = state
        dispatch(
            SelectSideChat(requireNotNull(run.sideChatId)), SignOff(run.id), BeginLink(run.id),
            CompareDocuments, OpenDraft(ideaId), ConfirmDraft,
        )
        assertEquals(switched, state)
        dispatch(Send("检查交付日期", setOf("contract", "plan", "missing")))
        val permitted = state.displayedRuns.single()
        assertEquals(listOf("项目排期表.xlsx v5"), permitted.attachedDocNames)
        assertFalse(permitted.artifactBody.contains("合同节选"))
        assertFalse(permitted.responseText.contains("合同节选"))
    }

    @Test
    fun linkingUsesTheSelectedTurnForExistingAndNewGoalsOnlyOnce() {
        dispatch(CreateGoal("已有目标", ""), Send("首轮", emptySet()), Send("次轮", emptySet()))
        val (first, second) = state.displayedRuns
        val existing = state.scopedGoals.single()
        dispatch(BeginLink(first.id))
        assertTrue(state.canLinkGoal(existing))
        dispatch(LinkGoal(existing.id))
        assertNull(state.linkRunId)
        dispatch(BeginLink(first.id))
        assertFalse(state.canLinkGoal(state.scopedGoals.single()))
        dispatch(LinkGoal(existing.id), EndLink)
        assertEquals(listOf(first.id), state.scopedGoals.single().linkedRunIds)

        dispatch(BeginLink(second.id), CreateGoal("新目标", ""))
        assertNull(state.linkRunId)
        assertEquals(listOf(second.id), state.scopedGoals.first().linkedRunIds)
        dispatch(BeginLink(second.id), EndLink, CreateGoal("未关联", ""))
        assertTrue(state.scopedGoals.first().linkedRunIds.isEmpty())
    }

    @Test
    fun onlyConfirmedEditedDraftCreatesATurnInMainChatWithTheReferencedSource() {
        dispatch(NewSideChat, GenerateIdeas)
        val idea = state.scopedIdeas.single()
        dispatch(OpenDraft(idea.id), EditDraft("已放弃"), CancelDraft, ConfirmDraft)
        assertTrue(state.scopedRuns.isEmpty())
        dispatch(OpenDraft(idea.id), EditDraft("  "), ConfirmDraft)
        assertNotNull(state.reviewingIdea)
        assertTrue(state.scopedRuns.isEmpty())

        dispatch(EditDraft("  整理授权资料  "), ConfirmDraft, ConfirmDraft)
        assertTrue(state.isMainChat)
        val turn = state.scopedRuns.single()
        assertEquals("整理授权资料", turn.prompt)
        assertEquals(idea.sources.filter { it.kind == "doc" }.map { it.label }, turn.attachedDocNames)
        assertEquals(turn.id, state.scopedIdeas.single().adoptedRunId)
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test
    fun editingEndpointCancelsTheOldProbeAndDiscardsItsLateSuccess() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        try {
            val calls = mutableListOf<String>()
            var cancelled = false
            val probeModel = MainScreenViewModel { endpoint ->
                calls += endpoint
                when (endpoint) {
                    "https://slow.example" -> try {
                        awaitCancellation()
                    } catch (_: CancellationException) {
                        cancelled = true
                        true // Simulate a transport returning a stale success despite cancellation.
                    }
                    else -> endpoint == "https://ready.example"
                }
            }
            val ui = probeModel.uiState
            probeModel.dispatch(EditEndpoint("https://slow.example"))
            probeModel.dispatch(ProbeRuntime)
            probeModel.dispatch(ProbeRuntime)
            runCurrent()
            assertEquals(listOf("https://slow.example"), calls)
            assertEquals(RuntimeHealth.Checking, ui.value.runtimeHealth)

            probeModel.dispatch(EditEndpoint("https://offline.example"))
            runCurrent()
            assertTrue(cancelled)
            assertEquals(RuntimeHealth.Unchecked, ui.value.runtimeHealth)
            probeModel.dispatch(ProbeRuntime)
            runCurrent()
            assertEquals(RuntimeHealth.Unavailable, ui.value.runtimeHealth)
            probeModel.dispatch(EditEndpoint("https://ready.example"))
            probeModel.dispatch(ProbeRuntime)
            runCurrent()
            assertTrue(ui.value.runtimeConnected)
        } finally {
            Dispatchers.resetMain()
        }
    }
}

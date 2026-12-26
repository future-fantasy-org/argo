package com.futurefantasy.argo.ui.main

import com.futurefantasy.argo.data.ArgoAction
import com.futurefantasy.argo.data.ArgoAction.*
import com.futurefantasy.argo.data.ArgoEnterpriseStore
import com.futurefantasy.argo.data.MobileDelivery
import com.futurefantasy.argo.data.MobileDeliveryTransport
import com.futurefantasy.argo.data.ReplayDeliveryTransport
import com.futurefantasy.argo.data.RuntimeHealth
import com.futurefantasy.argo.data.demoSeedState
import com.futurefantasy.argo.model.AgentRunItem
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.EnterpriseDoc
import com.futurefantasy.argo.model.StarboatState
import com.futurefantasy.argo.model.TurnProjection
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.Assert.*
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class MainScreenViewModelTest {
    private fun seededModel(
        transport: MobileDeliveryTransport? = null,
    ): MainScreenViewModel {
        val store = ArgoEnterpriseStore(demoSeedState())
        val resolvedTransport = transport ?: ReplayDeliveryTransport { store.state.value }
        return MainScreenViewModel(store = store, transport = resolvedTransport, pollIntervalMs = 0L)
    }

    @Test
    fun replayFixtureBindsAuthorizedVersionsOnceAndSignOffPreservesTheDocument() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        try {
            val model = seededModel()
            fun state() = model.uiState.value

            model.dispatch(Send("  ", setOf("plan")))
            assertTrue(state().displayedRuns.isEmpty())
            assertEquals(StarboatState.Idle, state().boatState)

            model.dispatch(Send("  核对 {actor}  ", setOf("plan", "contract")))
            advanceUntilIdle()
            val turn = state().displayedRuns.single()
            assertEquals("核对 {actor}.md", turn.artifactTitle)
            assertEquals(listOf("青屿项目合同节选.pdf v3", "项目排期表.xlsx v5"), turn.attachedDocNames)
            assertTrue(turn.artifactBody.contains(turn.attachedDocNames.joinToString("、")))
            assertTrue(turn.artifactBody.contains(state().currentUser.name))
            assertEquals("已阅读授权资料（2 份）", turn.stepSummary.first())
            assertEquals(turn.id, state().scopedApprovals.single().ticketId)
            assertEquals(StarboatState.NeedsAttention, state().boatState)
            assertTrue(turn.canSignOff && turn.canLink && turn.canPreview)
            assertEquals("待验收", turn.projection.statusBadge)

            model.dispatch(SignOff(turn.id))
            model.dispatch(SignOff(turn.id))
            advanceUntilIdle()
            val signed = state().displayedRuns.single()
            assertTrue(signed.projection.signedOff)
            assertEquals("已完成", signed.projection.statusBadge)
            assertFalse(signed.canSignOff)
            assertTrue(signed.canLink && signed.canPreview)
            assertEquals(turn.artifactBody, signed.artifactBody)
            assertEquals(StarboatState.Completed, state().boatState)
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun realDeliveryPollsUntilCompleteAndBlocksOnRuntimeError() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        try {
            var pollCount = 0
            val pollingTransport = object : MobileDeliveryTransport {
                override suspend fun start(endpoint: String, run: AgentRunItem, docs: List<EnterpriseDoc>, language: AppLanguage) = "tk-9a"
                override suspend fun fetch(endpoint: String, ticketId: String, language: AppLanguage): MobileDelivery {
                    pollCount++
                    return if (pollCount == 1) {
                        MobileDelivery(
                            id = ticketId,
                            projection = TurnProjection("working", null, "处理中", StarboatState.Working, emptySet(), false),
                            pending = true,
                            responseText = "正在计算…",
                            stepSummary = emptyList(),
                            artifactTitle = "",
                            artifactExt = "",
                            artifactBody = "",
                        )
                    } else {
                        MobileDelivery(
                            id = ticketId,
                            projection = TurnProjection("awaiting_review", "completed", "待验收", StarboatState.NeedsAttention, setOf("open_canvas", "sign_off", "link_goal"), false),
                            pending = false,
                            responseText = "已完成计算并保存 9a.md",
                            stepSummary = listOf("已写入 output/9a.md"),
                            artifactTitle = "9a.md",
                            artifactExt = "MD",
                            artifactBody = "1159",
                        )
                    }
                }
                override suspend fun approve(endpoint: String, ticketId: String, language: AppLanguage): MobileDelivery =
                    MobileDelivery(
                        id = ticketId,
                        projection = TurnProjection("ended", "completed", "已完成", StarboatState.Completed, setOf("open_canvas", "link_goal"), true),
                        pending = false,
                        responseText = "已完成计算并保存 9a.md",
                        stepSummary = listOf("已写入 output/9a.md"),
                        artifactTitle = "9a.md",
                        artifactExt = "MD",
                        artifactBody = "1159",
                    )
            }
            val model = MainScreenViewModel(transport = pollingTransport, pollIntervalMs = 0L)
            model.dispatch(Send("Compute 913+246 Save only the number to output/9a.md", emptySet()))
            advanceUntilIdle()
            val run = model.uiState.value.displayedRuns.single()
            assertEquals("tk-9a", run.ticketId)
            assertEquals("1159", run.artifactBody)
            assertTrue(run.canPreview && run.canSignOff)
            assertEquals(2, pollCount)

            model.dispatch(SignOff(run.id))
            advanceUntilIdle()
            assertTrue(model.uiState.value.displayedRuns.single().projection.signedOff)

            // Connection error must block, never simulate success.
            val failingTransport = object : MobileDeliveryTransport {
                override suspend fun start(endpoint: String, run: AgentRunItem, docs: List<EnterpriseDoc>, language: AppLanguage): String =
                    throw IOException("Connection refused")
                override suspend fun fetch(endpoint: String, ticketId: String, language: AppLanguage): MobileDelivery =
                    throw IOException("Connection refused")
                override suspend fun approve(endpoint: String, ticketId: String, language: AppLanguage): MobileDelivery =
                    throw IOException("Connection refused")
            }
            val offlineModel = MainScreenViewModel(transport = failingTransport, pollIntervalMs = 0L)
            offlineModel.dispatch(Send("offline test", emptySet()))
            advanceUntilIdle()
            val blocked = offlineModel.uiState.value.displayedRuns.single()
            assertEquals("blocked", blocked.stage)
            assertEquals(StarboatState.NeedsAttention, blocked.projection.boatState)
            assertFalse(blocked.canPreview)
            assertFalse(blocked.canSignOff)
            assertTrue(blocked.responseText.contains("未收到 DSH 执行结果"))
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun newSideChatsAreDistinctAndFollowUpsStayInTheSelectedThread() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        try {
            val model = seededModel()
            fun state() = model.uiState.value
            model.dispatch(Send("主对话", emptySet()))
            model.dispatch(NewSideChat)
            advanceUntilIdle()
            assertTrue(state().displayedRuns.isEmpty())
            model.dispatch(Send("合同", emptySet()))
            advanceUntilIdle()
            val first = requireNotNull(state().activeSideChatId)
            model.dispatch(NewSideChat)
            model.dispatch(Send("排期", emptySet()))
            advanceUntilIdle()
            val second = requireNotNull(state().activeSideChatId)
            assertNotEquals(first, second)

            model.dispatch(SelectSideChat(first))
            model.dispatch(Send("补充条款", emptySet()))
            advanceUntilIdle()
            assertEquals(2, state().sideChats.size)
            assertEquals(listOf("合同", "补充条款"), state().displayedRuns.map { it.prompt })
            assertEquals("合同", state().sideChats.first().title)
            assertEquals("合同", state().searchSideChats(" 条款 ").single().title)
            assertTrue(state().scopedApprovals.isEmpty())
            model.dispatch(SelectSideChat(second))
            assertEquals("排期", state().displayedRuns.single().prompt)
            model.dispatch(MainChat)
            assertEquals("主对话", state().displayedRuns.single().prompt)
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun switchingIdentityClearsPendingActionsAndRejectsStaleSelections() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        try {
            val model = seededModel()
            fun state() = model.uiState.value
            model.dispatch(NewSideChat)
            model.dispatch(Send("核对合同", setOf("contract", "plan")))
            model.dispatch(GenerateIdeas)
            advanceUntilIdle()
            val run = state().displayedRuns.single()
            val ideaId = state().scopedIdeas.single().id
            model.dispatch(BeginLink(run.id))
            model.dispatch(OpenDraft(ideaId))
            model.dispatch(SwitchUser("chen"))
            assertTrue(state().isMainChat && state().sideChats.isEmpty())
            assertTrue(state().scopedRuns.isEmpty() && state().scopedApprovals.isEmpty())
            assertNull(state().linkRunId)
            assertNull(state().reviewingIdea)

            val switched = state()
            listOf(
                SelectSideChat(requireNotNull(run.sideChatId)), SignOff(run.id), BeginLink(run.id),
                OpenDraft(ideaId), ConfirmDraft,
            ).forEach(model::dispatch)
            assertEquals(switched, state())

            model.dispatch(Send("检查交付日期", setOf("contract", "plan", "missing")))
            advanceUntilIdle()
            val permitted = state().displayedRuns.single()
            assertEquals(listOf("项目排期表.xlsx v5"), permitted.attachedDocNames)
            assertFalse(permitted.artifactBody.contains("合同节选"))
            assertFalse(permitted.responseText.contains("合同节选"))
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun linkingUsesTheSelectedTurnForExistingAndNewGoalsOnlyOnce() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        try {
            val model = seededModel()
            fun state() = model.uiState.value
            model.dispatch(CreateGoal("已有目标", ""))
            model.dispatch(Send("首轮", emptySet()))
            model.dispatch(Send("次轮", emptySet()))
            advanceUntilIdle()
            val (first, second) = state().displayedRuns
            val existing = state().scopedGoals.single()
            model.dispatch(BeginLink(first.id))
            assertTrue(state().canLinkGoal(existing))
            model.dispatch(LinkGoal(existing.id))
            assertNull(state().linkRunId)
            model.dispatch(BeginLink(first.id))
            assertFalse(state().canLinkGoal(state().scopedGoals.single()))
            model.dispatch(LinkGoal(existing.id))
            model.dispatch(EndLink)
            assertEquals(listOf(first.id), state().scopedGoals.single().linkedRunIds)

            model.dispatch(BeginLink(second.id))
            model.dispatch(CreateGoal("新目标", ""))
            assertNull(state().linkRunId)
            assertEquals(listOf(second.id), state().scopedGoals.first().linkedRunIds)
            model.dispatch(BeginLink(second.id))
            model.dispatch(EndLink)
            model.dispatch(CreateGoal("未关联", ""))
            assertTrue(state().scopedGoals.first().linkedRunIds.isEmpty())
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun onlyConfirmedEditedDraftCreatesATurnInMainChatWithTheReferencedSource() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        try {
            val model = seededModel()
            fun state() = model.uiState.value
            model.dispatch(NewSideChat)
            model.dispatch(GenerateIdeas)
            val idea = state().scopedIdeas.single()
            model.dispatch(OpenDraft(idea.id))
            model.dispatch(EditDraft("已放弃"))
            model.dispatch(CancelDraft)
            model.dispatch(ConfirmDraft)
            assertTrue(state().scopedRuns.isEmpty())
            model.dispatch(OpenDraft(idea.id))
            model.dispatch(EditDraft("  "))
            model.dispatch(ConfirmDraft)
            assertNotNull(state().reviewingIdea)
            assertTrue(state().scopedRuns.isEmpty())

            model.dispatch(EditDraft("  整理授权资料  "))
            model.dispatch(ConfirmDraft)
            model.dispatch(ConfirmDraft)
            advanceUntilIdle()
            assertTrue(state().isMainChat)
            val turn = state().scopedRuns.single()
            assertEquals("整理授权资料", turn.prompt)
            assertEquals(idea.sources.filter { it.kind == "doc" }.map { it.label }, turn.attachedDocNames)
            assertEquals(turn.id, state().scopedIdeas.single().adoptedRunId)
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun editingEndpointCancelsTheOldProbeAndDiscardsItsLateSuccess() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        try {
            val calls = mutableListOf<String>()
            var cancelled = false
            val probeModel = MainScreenViewModel(
                probe = { endpoint ->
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
                },
            )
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

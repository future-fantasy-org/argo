package com.futurefantasy.argo.ui.main

import com.futurefantasy.argo.data.ArgoAction.*
import com.futurefantasy.argo.data.EmbeddedRuntimeStatus
import com.futurefantasy.argo.data.MobileDelivery
import com.futurefantasy.argo.data.MobileDeliveryTransport
import com.futurefantasy.argo.data.RuntimeMode
import com.futurefantasy.argo.model.AgentRunItem
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.EnterpriseDoc
import com.futurefantasy.argo.model.StarboatState
import com.futurefantasy.argo.model.TurnProjection
import com.futurefantasy.argo.runtime.EMBEDDED_RUNTIME_ENDPOINT
import com.futurefantasy.argo.runtime.EmbeddedHandshake
import com.futurefantasy.argo.runtime.EmbeddedRuntimeApi
import com.futurefantasy.argo.runtime.ProviderConfigView
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.Assert.*
import org.junit.Test

/** Runs execute on the bundled on-device runtime by default; the remote gateway stays opt-in. */
@OptIn(ExperimentalCoroutinesApi::class)
class MainScreenViewModelEmbeddedTest {
    private val awaitingReview = MobileDelivery(
        id = "TK-1",
        projection = TurnProjection(
            "awaiting_review", null, "待验收", StarboatState.NeedsAttention, setOf("open_canvas", "sign_off", "link_goal"), false,
        ),
        pending = false, responseText = "913 + 246 = 1159", stepSummary = listOf("已生成 9a.md"),
        artifactTitle = "9a.md", artifactExt = "MD", artifactBody = "1159",
    )
    private val signedOff = awaitingReview.copy(
        projection = awaitingReview.projection.copy(stage = "ended", outcome = "completed", signedOff = true, statusBadge = "已完成"),
    )

    private inner class FakeEmbeddedRuntime(private val available: Boolean = true) : EmbeddedRuntimeApi {
        var started = 0
        val approved = mutableListOf<String>()

        override suspend fun handshake(): EmbeddedHandshake {
            if (!available) throw IOException("Embedded runtime did not start")
            return EmbeddedHandshake("0.3.0-rc.4", "embedded", listOf("fs.workspace", "worker_pool", "byok.config"))
        }

        override suspend fun configGet() = ProviderConfigView(true, "https://llm.example/v4", "m", true, "sk-t****7890")
        override suspend fun configSet(baseUrl: String, model: String?, apiKey: String?) = throw UnsupportedOperationException()
        override suspend fun configTest() = throw UnsupportedOperationException()

        override suspend fun ticketStart(run: AgentRunItem, docs: List<EnterpriseDoc>, language: AppLanguage): String {
            if (!available) throw IOException("Embedded runtime did not start")
            started += 1
            return "TK-1"
        }

        override suspend fun ticketGet(ticketId: String, language: AppLanguage) = awaitingReview
        override suspend fun ticketApprove(ticketId: String, language: AppLanguage): MobileDelivery {
            approved += ticketId
            return signedOff
        }
    }

    private inner class FakeGatewayTransport : MobileDeliveryTransport {
        var started = 0
        override suspend fun start(endpoint: String, run: AgentRunItem, docs: List<EnterpriseDoc>, language: AppLanguage): String {
            started += 1
            return "TK-GW"
        }
        override suspend fun fetch(endpoint: String, ticketId: String, language: AppLanguage) = awaitingReview
        override suspend fun approve(endpoint: String, ticketId: String, language: AppLanguage) = signedOff
    }

    private fun test(block: suspend kotlinx.coroutines.test.TestScope.() -> Unit) = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        try {
            block()
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun bootsTheOnDeviceRuntimeAndRunsTicketsThereByDefault() = test {
        val gateway = FakeGatewayTransport()
        val embedded = FakeEmbeddedRuntime()
        val model = MainScreenViewModel(transport = gateway, embedded = embedded, pollIntervalMs = 0L)
        advanceUntilIdle()

        assertEquals(RuntimeMode.Embedded, model.uiState.value.runtimeMode)
        assertEquals(EmbeddedRuntimeStatus.Ready, model.uiState.value.embedded.status)
        assertTrue("the header dot reflects the bundled kernel", model.uiState.value.runtimeConnected)
        assertEquals("sk-t****7890", model.uiState.value.embedded.provider.apiKeyMasked)

        model.dispatch(Send("Compute 913+246. Save only the number to output/9a.md", emptySet()))
        advanceUntilIdle()
        val run = model.uiState.value.displayedRuns.single()
        assertEquals("TK-1", run.ticketId)
        assertEquals(EMBEDDED_RUNTIME_ENDPOINT, run.runtimeUrl)
        assertEquals("1159", run.artifactBody)
        assertEquals(1, embedded.started)
        assertEquals("no gateway may be contacted in on-device mode", 0, gateway.started)

        model.dispatch(SignOff(run.id))
        advanceUntilIdle()
        assertTrue(model.uiState.value.displayedRuns.single().projection.signedOff)
        assertEquals(listOf("TK-1"), embedded.approved)
    }

    @Test
    fun remoteGatewayModeKeepsUsingTheGatewayTransport() = test {
        val gateway = FakeGatewayTransport()
        val embedded = FakeEmbeddedRuntime()
        val model = MainScreenViewModel(transport = gateway, embedded = embedded, pollIntervalMs = 0L)
        advanceUntilIdle()

        model.dispatch(SelectRuntimeMode(RuntimeMode.RemoteGateway))
        assertFalse("no probe has run yet", model.uiState.value.runtimeConnected)
        model.dispatch(Send("via gateway", emptySet()))
        advanceUntilIdle()

        assertEquals("http://10.0.2.2:4310", model.uiState.value.displayedRuns.single().runtimeUrl)
        assertEquals(1, gateway.started)
        assertEquals(0, embedded.started)
    }

    @Test
    fun anUnbootableRuntimeBlocksTheRunWithAnOnDeviceMessage() = test {
        val embedded = FakeEmbeddedRuntime(available = false)
        val model = MainScreenViewModel(transport = FakeGatewayTransport(), embedded = embedded, pollIntervalMs = 0L)
        advanceUntilIdle()
        assertEquals(EmbeddedRuntimeStatus.Unavailable, model.uiState.value.embedded.status)

        model.dispatch(Send("offline", emptySet()))
        advanceUntilIdle()
        val run = model.uiState.value.displayedRuns.single()
        assertEquals("blocked", run.stage)
        assertEquals(StarboatState.NeedsAttention, run.projection.boatState)
        assertTrue(run.responseText, run.responseText.contains("端内运行时"))

        // Selecting the mode again retries the boot instead of leaving the runtime dead.
        model.dispatch(SelectRuntimeMode(RuntimeMode.Embedded))
        advanceUntilIdle()
        assertEquals(EmbeddedRuntimeStatus.Unavailable, model.uiState.value.embedded.status)
    }
}

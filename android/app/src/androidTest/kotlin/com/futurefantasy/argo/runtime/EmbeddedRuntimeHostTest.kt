package com.futurefantasy.argo.runtime

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.futurefantasy.argo.data.MobileDelivery
import com.futurefantasy.argo.model.AgentRunItem
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.StarboatState
import com.futurefantasy.argo.model.TurnProjection
import com.google.gson.JsonObject
import java.io.IOException
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Boots the real bundled kernel in the Headless WebView on a device or emulator.
 * Needs no gateway and no network: every path here is on-device.
 */
@RunWith(AndroidJUnit4::class)
class EmbeddedRuntimeHostTest {
    private val context: Context = ApplicationProvider.getApplicationContext()

    @Before
    fun cleanRuntimeState() {
        context.getSharedPreferences("argo.runtime.kv", Context.MODE_PRIVATE).edit().clear().commit()
        context.getSharedPreferences("argo.runtime.secrets", Context.MODE_PRIVATE).edit().clear().commit()
        context.filesDir.resolve("argo").deleteRecursively()
    }

    @Test
    fun bootsTheBundledKernelInsideAHeadlessWebView() = runBlocking {
        val host = EmbeddedRuntimeHost(context)
        val api = EmbeddedRuntimeClient(host)

        val handshake = api.handshake()
        assertEquals("embedded", handshake.hostProfile)
        assertTrue(handshake.capabilities.containsAll(listOf("fs.workspace", "worker_pool", "byok.config")))
        assertTrue(handshake.dshVersion.isNotEmpty())

        // Without BYOK credentials a ticket blocks honestly instead of reaching the network.
        val ticket = api.ticketStart(pendingRun("Compute 913+246"), emptyList(), AppLanguage.ZH)
        assertTrue(ticket.startsWith("TK-"))
        val blocked = awaitDelivery(api, ticket) { !it.pending }
        assertEquals("blocked", blocked.projection.stage)
        assertEquals(StarboatState.NeedsAttention, blocked.projection.boatState)
        assertTrue(blocked.responseText, blocked.responseText.contains("MISSING_CREDENTIAL"))

        // Sign-off is refused unless the ticket is actually awaiting review.
        try {
            api.ticketApprove(ticket, AppLanguage.ZH)
            fail("A blocked ticket must not be signable")
        } catch (e: EmbeddedRpcException) {
            assertEquals(INVALID_PARAMS, e.code)
        }

        // BYOK round trip through the Keystore bridge: only a masked view ever comes back.
        val saved = api.configSet("https://llm.example/v4", "test-model", "sk-test-1234567890")
        assertTrue(saved.configured)
        assertEquals("sk-t****7890", saved.apiKeyMasked)
        assertEquals("sk-t****7890", api.configSet(saved.baseUrl, null, "").apiKeyMasked)
        val blob = context.getSharedPreferences("argo.runtime.secrets", Context.MODE_PRIVATE)
            .getString("argo.llm.api_key", null)
        assertNotNull(blob)
        assertFalse("the key must only be stored as ciphertext", blob!!.contains("sk-test-1234567890"))

        // Workspace files reach the app-private sandbox through the native fs bridge.
        val workers = host.request("pool.list", params { addProperty("spaceId", "local") })
            .getAsJsonArray("workers")
        val argoSessionId = workers.first().asJsonObject["argoSessionId"].asString
        host.request(
            "workspace.write",
            params {
                addProperty("argoSessionId", argoSessionId)
                addProperty("path", "output/note.md")
                addProperty("content", "1159")
            },
        )
        val read = host.request("workspace.read", params {
            addProperty("argoSessionId", argoSessionId)
            addProperty("path", "output/note.md")
        })
        assertEquals("1159", read["content"].asString)
        assertEquals("1159", context.filesDir.resolve("argo/workspaces/local/$argoSessionId/output/note.md").readText())

        // A path outside the sandbox is rejected by the kernel first, and again by the native bridge.
        try {
            host.request(
                "workspace.read",
                params {
                    addProperty("argoSessionId", argoSessionId)
                    addProperty("path", "../../../../../shared_prefs/argo.runtime.secrets.xml")
                },
            )
            fail("path traversal must fail")
        } catch (e: EmbeddedRpcException) {
            assertEquals(INVALID_PARAMS, e.code)
        }
        try {
            SandboxFiles(context.filesDir.resolve("argo"))
                .readText(context.filesDir.resolve("shared_prefs/argo.runtime.secrets.xml").path)
            fail("the native bridge must confine file access to the sandbox")
        } catch (_: IOException) {
            // expected: even kernel bypass cannot read outside filesDir/argo
        }
    }

    private fun pendingRun(prompt: String) = AgentRunItem(
        orgId = "local", spaceId = "local", actorId = "owner", title = prompt, prompt = prompt, sideChatId = null,
        projection = TurnProjection("working", null, "执行中", StarboatState.Working, emptySet(), false),
        responseText = "", stepSummary = emptyList(), attachedDocNames = emptyList(),
        artifactTitle = "", artifactExt = "", artifactBody = "",
    )

    private fun params(block: JsonObject.() -> Unit) = JsonObject().apply(block)

    private suspend fun awaitDelivery(api: EmbeddedRuntimeApi, ticket: String, done: (MobileDelivery) -> Boolean): MobileDelivery {
        repeat(100) {
            val delivery = api.ticketGet(ticket, AppLanguage.ZH)
            if (done(delivery)) return delivery
            delay(100)
        }
        throw AssertionError("Ticket $ticket did not reach a terminal state in time")
    }

    private companion object {
        const val INVALID_PARAMS = -32602
    }
}

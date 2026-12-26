package com.futurefantasy.argo.runtime

import com.futurefantasy.argo.model.AgentRunItem
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.EnterpriseDoc
import com.futurefantasy.argo.model.StarboatState
import com.futurefantasy.argo.model.TurnProjection
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.IOException
import kotlinx.coroutines.test.runTest
import org.junit.Assert.*
import org.junit.Test

/** Maps `Argo Protocol` JSON to the app's models; the WebMessagePort itself is covered on-device. */
class EmbeddedRuntimeClientTest {
    private val calls = mutableListOf<Pair<String, JsonObject>>()

    private fun client(reply: (String) -> JsonObject) = EmbeddedRuntimeClient { method, params, _ ->
        calls += method to params
        reply(method)
    }

    private fun pendingRun() = AgentRunItem(
        orgId = "local", spaceId = "local", actorId = "owner", title = "913+246", prompt = "Compute 913+246",
        sideChatId = null,
        projection = TurnProjection("working", null, "执行中", StarboatState.Working, emptySet(), false),
        responseText = "", stepSummary = emptyList(), attachedDocNames = emptyList(),
        artifactTitle = "", artifactExt = "", artifactBody = "",
    )

    private fun json(text: String) = JsonParser.parseString(text).asJsonObject

    @Test
    fun handshakeReportsTheEmbeddedHost() = runTest {
        val handshake = client {
            json("""{"dshVersion":"0.3.0-rc.4","hostProfile":"embedded","capabilities":["fs.workspace","worker_pool","byok.config"]}""")
        }.handshake()

        assertEquals("embedded", handshake.hostProfile)
        assertEquals("0.3.0-rc.4", handshake.dshVersion)
        assertTrue(handshake.capabilities.containsAll(listOf("worker_pool", "byok.config")))
        assertEquals(listOf("runtime.handshake"), calls.map { it.first })
    }

    @Test
    fun configSetOnlySendsWhatChanged() = runTest {
        val view = client {
            json("""{"configured":true,"baseUrl":"https://llm.example/v4","model":"m","apiKeySet":true,"apiKeyMasked":"sk-t****7890","availableModels":["a"]}""")
        }.configSet("https://llm.example/v4", "  ", "")

        // A blank model and key must not overwrite the stored values.
        assertEquals(listOf("baseUrl"), calls.single().second.keySet().toList())
        assertTrue(view.configured)
        assertEquals("sk-t****7890", view.apiKeyMasked)
        assertEquals(listOf("a"), view.availableModels)
    }

    @Test
    fun configTestReportsProviderFailuresVerbatim() = runTest {
        val failed = client { json("""{"ok":false,"latencyMs":312,"models":[],"error":"HTTP 401"}""") }.configTest()
        assertFalse(failed.ok)
        assertEquals(312L, failed.latencyMs)
        assertEquals("HTTP 401", failed.error)

        val passed = client { json("""{"ok":true,"latencyMs":813,"models":["glm-5.3-flash"]}""") }.configTest()
        assertTrue(passed.ok)
        assertEquals(listOf("glm-5.3-flash"), passed.models)
    }

    @Test
    fun ticketStartUsesTheSharedTicketPayload() = runTest {
        val doc = EnterpriseDoc(
            id = "contract", orgId = "local", spaceId = "local", name = "合同节选.pdf", kind = "pdf", version = 3,
            sizeLabel = "1 KB", body = "第四条", ownerId = "owner",
        )
        val id = client { json("""{"id":"TK-61B76B"}""") }
            .ticketStart(pendingRun(), listOf(doc), AppLanguage.EN)

        assertEquals("TK-61B76B", id)
        val (method, params) = calls.single()
        assertEquals("ticket.start", method)
        assertEquals("Compute 913+246", params["prompt"].asString)
        assertEquals("en", params["language"].asString)
        assertEquals("contract", params["docs"].asJsonArray.single().asJsonObject["id"].asString)
    }

    @Test
    fun malformedTicketIdsAreRejected() = runTest {
        val api = client { json("""{"id":"../not a ticket"}""") }
        try {
            api.ticketStart(pendingRun(), emptyList(), AppLanguage.ZH)
            fail("Expected an invalid ticket id to be rejected")
        } catch (_: IOException) {
            // expected: ids travel in RPC params and must stay opaque
        }
    }

    @Test
    fun ticketGetParsesTheMobileDeliveryProjection() = runTest {
        val delivery = client {
            json(
                """{"id":"TK-1","stage":"awaiting_review","outcome":null,"statusBadge":{"zh":"待验收","en":"Awaiting review"},
                   "boatState":"NeedsAttention","allowedActions":["open_canvas","sign_off","link_goal"],"signedOff":false,
                   "pending":false,"responseText":"saved","stepSummary":["已生成 9a.md"],
                   "artifactTitle":"9a.md","artifactExt":"MD","artifactBody":"1159"}""".replace("\n", ""),
            )
        }.ticketGet("TK-1", AppLanguage.EN)

        assertEquals("1159", delivery.artifactBody)
        assertEquals("awaiting_review", delivery.projection.stage)
        assertEquals("Awaiting review", delivery.projection.statusBadge)
        assertEquals(listOf("open_canvas", "sign_off", "link_goal"), delivery.projection.allowedActions.toList())
        assertEquals(listOf("已生成 9a.md"), delivery.stepSummary)
        assertFalse(delivery.pending)
    }
}

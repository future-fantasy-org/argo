package com.futurefantasy.argo.data

import com.futurefantasy.argo.model.AgentRunItem
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.EnterpriseDoc
import com.futurefantasy.argo.model.StarboatState
import com.futurefantasy.argo.model.TurnProjection
import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal data class MobileDelivery(
    val id: String,
    val projection: TurnProjection,
    val pending: Boolean,
    val responseText: String,
    val stepSummary: List<String>,
    val artifactTitle: String,
    val artifactExt: String,
    val artifactBody: String,
)

internal interface MobileDeliveryTransport {
    suspend fun start(
        endpoint: String,
        run: AgentRunItem,
        docs: List<EnterpriseDoc>,
        language: AppLanguage,
    ): String

    suspend fun fetch(endpoint: String, ticketId: String, language: AppLanguage): MobileDelivery

    suspend fun approve(endpoint: String, ticketId: String, language: AppLanguage): MobileDelivery
}

internal val validTicketId = Regex("^[A-Za-z0-9_-]+$")

/** Ticket creation body shared by the remote gateway and the on-device runtime (same protocol fields). */
internal fun ticketStartPayload(run: AgentRunItem, docs: List<EnterpriseDoc>, language: AppLanguage): JsonObject =
    JsonObject().apply {
        addProperty("spaceId", run.spaceId)
        addProperty("actorId", run.actorId)
        addProperty("prompt", run.prompt)
        addProperty("language", language.name.lowercase())
        add(
            "docs",
            JsonArray().apply {
                docs.forEach { doc ->
                    add(
                        JsonObject().apply {
                            addProperty("id", doc.id)
                            addProperty("name", doc.name)
                            addProperty("version", doc.version)
                            addProperty("body", doc.body)
                        },
                    )
                }
            },
        )
    }

internal object HttpMobileDeliveryTransport : GatewayTransport()

internal open class GatewayTransport(private val token: (String) -> String? = { null }) : ArgoRuntimeTransport {
    override val mode: RuntimeExecutionMode = RuntimeExecutionMode.GATEWAY
    override suspend fun start(
        endpoint: String,
        run: AgentRunItem,
        docs: List<EnterpriseDoc>,
        language: AppLanguage,
    ): String = withContext(Dispatchers.IO) {
        val body = requestJson(endpoint, "/v1/superagent/tickets", ticketStartPayload(run, docs, language).toString())
        val ticketId = body.getAsJsonObject("ticket")?.get("id")?.asString
            ?: throw IOException("Missing ticket.id in response")
        if (!validTicketId.matches(ticketId)) {
            throw IOException("Invalid ticket id: $ticketId")
        }
        ticketId
    }

    override suspend fun fetch(
        endpoint: String,
        ticketId: String,
        language: AppLanguage,
    ): MobileDelivery = withContext(Dispatchers.IO) {
        if (!validTicketId.matches(ticketId)) {
            throw IOException("Invalid ticket id: $ticketId")
        }
        val json = requestJson(endpoint, "/v1/superagent/tickets/$ticketId?view=mobile")
        parseDelivery(json, ticketId, language)
    }

    override suspend fun approve(
        endpoint: String,
        ticketId: String,
        language: AppLanguage,
    ): MobileDelivery = withContext(Dispatchers.IO) {
        if (!validTicketId.matches(ticketId)) {
            throw IOException("Invalid ticket id: $ticketId")
        }
        val receipt = requestJson(endpoint, "/v1/superagent/tickets/$ticketId/approve", "{}")
        val receiptId = receipt.get("id")?.takeUnless { it.isJsonNull }?.asString
            ?: receipt.getAsJsonObject("ticket")?.get("id")?.takeUnless { it.isJsonNull }?.asString
        if (receiptId != ticketId) {
            throw IOException("Approve receipt id mismatch")
        }
        val confirmed = fetch(endpoint, ticketId, language)
        if (!confirmed.projection.signedOff) {
            throw IOException("Runtime did not confirm sign-off for $ticketId")
        }
        confirmed
    }

    internal fun requestJson(endpoint: String, suffix: String, postBody: String? = null, timeoutMs: Int = 30_000): JsonObject {
        val base = runtimeBaseUrl(endpoint) ?: throw IOException("Invalid runtime endpoint: $endpoint")
        val connection = (URL(base + suffix).openConnection() as HttpURLConnection)
        try {
            connection.requestMethod = if (postBody == null) "GET" else "POST"
            connection.connectTimeout = 10_000
            connection.readTimeout = timeoutMs
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            token(base)?.let { connection.setRequestProperty("Authorization", "Bearer $it") }
            connection.setRequestProperty("Accept", "application/json")
            if (postBody != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                connection.outputStream.use { it.write(postBody.toByteArray(Charsets.UTF_8)) }
            }
            val code = connection.responseCode
            if (code != 200) {
                throw IOException("Runtime returned HTTP $code for $suffix")
            }
            val text = connection.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            val parsed = JsonParser.parseString(text)
            if (!parsed.isJsonObject) {
                throw IOException("Expected JSON object from $suffix")
            }
            return parsed.asJsonObject
        } finally {
            connection.disconnect()
        }
    }

    internal fun parseDelivery(json: JsonObject, expectedId: String, language: AppLanguage): MobileDelivery {
        val id = json.get("id")?.takeUnless { it.isJsonNull }?.asString
            ?: throw IOException("Missing id in mobile delivery")
        if (id != expectedId) {
            throw IOException("Mismatched ticket id: expected $expectedId, got $id")
        }
        val stage = json.get("stage")?.takeUnless { it.isJsonNull }?.asString ?: "working"
        val outcome = json.get("outcome")?.takeUnless { it.isJsonNull }?.asString
        val badgeObj = json.get("statusBadge")?.takeIf { it.isJsonObject }?.asJsonObject
        val statusBadge = badgeObj?.get(language.name.lowercase())?.takeUnless { it.isJsonNull }?.asString
            ?: badgeObj?.get("zh")?.takeUnless { it.isJsonNull }?.asString
            ?: stage
        val boatStateName = json.get("boatState")?.takeUnless { it.isJsonNull }?.asString ?: "Working"
        val boatState = StarboatState.entries.firstOrNull { it.name == boatStateName } ?: StarboatState.Working
        val allowedActions = json.get("allowedActions")?.takeIf { it.isJsonArray }?.asJsonArray
            ?.mapNotNull { el -> el.takeUnless { it.isJsonNull }?.asString }
            ?.toSet()
            ?: emptySet()
        val signedOff = json.get("signedOff")?.takeUnless { it.isJsonNull }?.asBoolean ?: false
        val pending = json.get("pending")?.takeUnless { it.isJsonNull }?.asBoolean ?: false
        val responseText = json.get("responseText")?.takeUnless { it.isJsonNull }?.asString ?: ""
        val stepSummary = json.get("stepSummary")?.takeIf { it.isJsonArray }?.asJsonArray
            ?.mapNotNull { el -> el.takeUnless { it.isJsonNull }?.asString }
            ?: emptyList()
        val artifactTitle = json.get("artifactTitle")?.takeUnless { it.isJsonNull }?.asString ?: ""
        val artifactExt = json.get("artifactExt")?.takeUnless { it.isJsonNull }?.asString ?: ""
        val artifactBody = json.get("artifactBody")?.takeUnless { it.isJsonNull }?.asString ?: ""

        return MobileDelivery(
            id = id,
            projection = TurnProjection(
                stage = stage,
                outcome = outcome,
                statusBadge = statusBadge,
                boatState = boatState,
                allowedActions = allowedActions,
                signedOff = signedOff,
            ),
            pending = pending,
            responseText = responseText,
            stepSummary = stepSummary,
            artifactTitle = artifactTitle,
            artifactExt = artifactExt,
            artifactBody = artifactBody,
        )
    }
}

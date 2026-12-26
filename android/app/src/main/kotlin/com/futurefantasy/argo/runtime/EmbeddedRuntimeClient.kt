package com.futurefantasy.argo.runtime

import android.content.Context
import com.futurefantasy.argo.data.HttpMobileDeliveryTransport
import com.futurefantasy.argo.data.MobileDelivery
import com.futurefantasy.argo.data.MobileDeliveryTransport
import com.futurefantasy.argo.data.ticketStartPayload
import com.futurefantasy.argo.data.validTicketId
import com.futurefantasy.argo.model.AgentRunItem
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.EnterpriseDoc
import com.google.gson.JsonObject
import java.io.IOException

/** Marker stored on a run instead of a gateway URL when it executes on the on-device runtime. */
internal const val EMBEDDED_RUNTIME_ENDPOINT = "embedded://on-device"

internal interface EmbeddedRuntimeApi {
    /** Boots the on-device runtime if needed and returns its handshake. */
    suspend fun handshake(): EmbeddedHandshake
    suspend fun configGet(): ProviderConfigView

    /** Pass a blank `apiKey` (or null) to keep the previously stored key. */
    suspend fun configSet(baseUrl: String, model: String?, apiKey: String?): ProviderConfigView
    suspend fun configTest(): ProviderTestView
    suspend fun ticketStart(run: AgentRunItem, docs: List<EnterpriseDoc>, language: AppLanguage): String
    suspend fun ticketGet(ticketId: String, language: AppLanguage): MobileDelivery
    suspend fun ticketApprove(ticketId: String, language: AppLanguage): MobileDelivery
}

internal data class EmbeddedHandshake(
    val dshVersion: String,
    val hostProfile: String,
    val capabilities: List<String>,
)

/** Masked view of the BYOK provider config; the key itself never leaves the runtime's secret store. */
data class ProviderConfigView(
    val configured: Boolean = false,
    val baseUrl: String = "",
    val model: String = "",
    val apiKeySet: Boolean = false,
    val apiKeyMasked: String = "",
    val availableModels: List<String> = emptyList(),
)

data class ProviderTestView(
    val ok: Boolean,
    val latencyMs: Long,
    val models: List<String>,
    val error: String?,
)

/**
 * `Argo Protocol` calls over the Headless WebView's `WebMessagePort`.
 * Takes the raw request function so the mapping can be unit-tested on the JVM.
 */
internal class EmbeddedRuntimeClient(
    private val call: suspend (method: String, params: JsonObject, timeoutMs: Long) -> JsonObject,
) : EmbeddedRuntimeApi {
    constructor(host: EmbeddedRuntimeHost) : this(host::request)

    override suspend fun handshake(): EmbeddedHandshake = call("runtime.handshake", JsonObject(), DEFAULT_TIMEOUT_MS).let {
        EmbeddedHandshake(
            dshVersion = it.string("dshVersion"),
            hostProfile = it.string("hostProfile"),
            capabilities = it.stringList("capabilities"),
        )
    }

    override suspend fun configGet(): ProviderConfigView =
        call("runtime.config.get", JsonObject(), DEFAULT_TIMEOUT_MS).toProviderView()

    override suspend fun configSet(baseUrl: String, model: String?, apiKey: String?): ProviderConfigView =
        call(
            "runtime.config.set",
            JsonObject().apply {
                addProperty("baseUrl", baseUrl)
                model?.takeIf { it.isNotBlank() }?.let { addProperty("model", it) }
                apiKey?.takeIf { it.isNotBlank() }?.let { addProperty("apiKey", it) }
            },
            DEFAULT_TIMEOUT_MS,
        ).toProviderView()

    override suspend fun configTest(): ProviderTestView =
        call("runtime.config.test", JsonObject(), TEST_TIMEOUT_MS).let {
            ProviderTestView(
                ok = it.get("ok")?.asBoolean == true,
                latencyMs = it.get("latencyMs")?.asLong ?: 0L,
                models = it.stringList("models"),
                error = it.string("error").takeIf { error -> error.isNotEmpty() },
            )
        }

    override suspend fun ticketStart(
        run: AgentRunItem,
        docs: List<EnterpriseDoc>,
        language: AppLanguage,
    ): String = call("ticket.start", ticketStartPayload(run, docs, language), DEFAULT_TIMEOUT_MS).let { json ->
        json.string("id").takeIf(validTicketId::matches)
            ?: throw IOException("Invalid ticket id from the embedded runtime")
    }

    override suspend fun ticketGet(ticketId: String, language: AppLanguage): MobileDelivery =
        parseDelivery(call("ticket.get", ticketParams(ticketId, language), DEFAULT_TIMEOUT_MS), ticketId, language)

    override suspend fun ticketApprove(ticketId: String, language: AppLanguage): MobileDelivery =
        parseDelivery(call("ticket.approve", ticketParams(ticketId, language), DEFAULT_TIMEOUT_MS), ticketId, language)

    // Same ticket projection parser as the remote gateway: both speak the mobile delivery contract.
    private fun parseDelivery(json: JsonObject, ticketId: String, language: AppLanguage): MobileDelivery =
        HttpMobileDeliveryTransport.parseDelivery(json, ticketId, language)

    private fun ticketParams(ticketId: String, language: AppLanguage) = JsonObject().apply {
        addProperty("ticketId", ticketId)
        addProperty("language", language.name.lowercase())
    }

    private fun JsonObject.toProviderView() = ProviderConfigView(
        configured = get("configured")?.asBoolean == true,
        baseUrl = string("baseUrl"),
        model = string("model"),
        apiKeySet = get("apiKeySet")?.asBoolean == true,
        apiKeyMasked = string("apiKeyMasked"),
        availableModels = stringList("availableModels"),
    )

    private fun JsonObject.string(name: String): String =
        get(name)?.takeUnless { it.isJsonNull }?.asString.orEmpty()

    private fun JsonObject.stringList(name: String): List<String> =
        get(name)?.takeIf { it.isJsonArray }?.asJsonArray?.mapNotNull { it.asString }.orEmpty()

    private companion object {
        const val DEFAULT_TIMEOUT_MS = 60_000L
        const val TEST_TIMEOUT_MS = 45_000L
    }
}

/** Process-wide on-device runtime: one Headless WebView per app, created lazily on first use. */
internal object AndroidEmbeddedRuntime {
    @Volatile
    private var instance: EmbeddedRuntimeApi? = null

    fun api(context: Context): EmbeddedRuntimeApi = instance ?: synchronized(this) {
        instance ?: EmbeddedRuntimeClient(EmbeddedRuntimeHost(context.applicationContext)).also { instance = it }
    }
}

/** Runs delivery tickets on the embedded runtime; the `endpoint` argument is unused. */
internal class EmbeddedMobileDeliveryTransport(private val api: EmbeddedRuntimeApi) : MobileDeliveryTransport {
    override suspend fun start(
        endpoint: String,
        run: AgentRunItem,
        docs: List<EnterpriseDoc>,
        language: AppLanguage,
    ): String = api.ticketStart(run, docs, language)

    override suspend fun fetch(endpoint: String, ticketId: String, language: AppLanguage): MobileDelivery =
        api.ticketGet(ticketId, language)

    override suspend fun approve(endpoint: String, ticketId: String, language: AppLanguage): MobileDelivery =
        api.ticketApprove(ticketId, language)
}

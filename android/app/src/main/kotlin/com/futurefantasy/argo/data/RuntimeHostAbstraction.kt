package com.futurefantasy.argo.data

import com.futurefantasy.argo.model.AgentRunItem
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.EnterpriseDoc

enum class RuntimeExecutionMode(val wireValue: String) {
    EMBEDDED("embedded"),
    GATEWAY("gateway"),
}

sealed interface RuntimeCallerTag {
    val rawValue: String
    val isKernel: Boolean

    data object Kernel : RuntimeCallerTag {
        override val rawValue: String = "kernel"
        override val isKernel: Boolean = true
    }

    data class Plugin(val pluginId: String) : RuntimeCallerTag {
        override val rawValue: String = "plugin:$pluginId"
        override val isKernel: Boolean = false
    }

    companion object {
        fun fromRaw(raw: String?): RuntimeCallerTag =
            if (raw != null && raw.startsWith("plugin:")) {
                Plugin(raw.removePrefix("plugin:"))
            } else {
                Kernel
            }
    }
}

data class RuntimeVersionInfo(
    val runtimeVersion: String,
    val dshVersion: String,
    val protocolVersion: String = "1.0",
    val hostProfile: String = "embedded",
    val bundleSource: String = "bundled",
    val activeSha256: String? = null,
    val capabilities: List<String> = emptyList(),
)

data class RuntimePluginRecord(
    val id: String,
    val version: String,
    val kind: String,
    val name: String,
    val enabled: Boolean,
)

data class RuntimeMcpServerRecord(
    val id: String,
    val name: String,
    val transport: String,
    val url: String? = null,
    val enabled: Boolean = true,
    val connected: Boolean = false,
    val toolNames: List<String> = emptyList(),
)

/**
 * Unified runtime transport abstraction shared across Android embedded (Headless WebView)
 * and HTTP gateway transports.
 */
internal interface ArgoRuntimeTransport : MobileDeliveryTransport {
    val mode: RuntimeExecutionMode

    suspend fun versionInfo(endpoint: String): RuntimeVersionInfo = RuntimeVersionInfo(
        runtimeVersion = "0.2.2",
        dshVersion = "0.3.0-rc.4",
        hostProfile = if (mode == RuntimeExecutionMode.EMBEDDED) "embedded" else "node",
        bundleSource = if (mode == RuntimeExecutionMode.EMBEDDED) "bundled" else "gateway",
    )

    suspend fun listPlugins(endpoint: String): List<RuntimePluginRecord> = emptyList()

    suspend fun listMcpServers(endpoint: String): List<RuntimeMcpServerRecord> = emptyList()
}

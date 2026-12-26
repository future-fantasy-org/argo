package com.futurefantasy.argo.data

import com.futurefantasy.argo.runtime.ProviderConfigView
import com.futurefantasy.argo.runtime.ProviderTestView

/** Where runs execute: the on-device DSH runtime (default) or a remote DSH gateway. */
enum class RuntimeMode { Embedded, RemoteGateway }

enum class EmbeddedRuntimeStatus { Booting, Ready, Unavailable }

/** State of the Headless-WebView runtime bundled in the APK, plus its BYOK model configuration. */
data class EmbeddedRuntimeState(
    val status: EmbeddedRuntimeStatus = EmbeddedRuntimeStatus.Booting,
    val kernelVersion: String = "",
    val provider: ProviderConfigView = ProviderConfigView(),
    val test: ProviderTestView? = null,
    val saving: Boolean = false,
    val testing: Boolean = false,
    val error: String? = null,
)

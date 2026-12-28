package com.futurefantasy.argo.ui.main

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.futurefantasy.argo.data.ArgoAction
import com.futurefantasy.argo.data.ArgoEnterpriseStore
import com.futurefantasy.argo.data.ArgoUiState
import com.futurefantasy.argo.data.HttpMobileDeliveryTransport
import com.futurefantasy.argo.data.MobileDeliveryTransport
import com.futurefantasy.argo.data.RuntimeHealth
import com.futurefantasy.argo.data.RemoteNode
import com.futurefantasy.argo.data.RuntimeMode
import com.futurefantasy.argo.data.EmbeddedRuntimeStatus
import com.futurefantasy.argo.data.probeRuntimeHealth
import com.futurefantasy.argo.model.AgentRunItem
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.EnterpriseDoc
import com.futurefantasy.argo.runtime.EMBEDDED_RUNTIME_ENDPOINT
import com.futurefantasy.argo.runtime.EmbeddedMobileDeliveryTransport
import com.futurefantasy.argo.runtime.EmbeddedRuntimeApi
import com.futurefantasy.argo.runtime.ProviderTestView
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.isActive

/** Where a run executes: the transport to talk to and the endpoint marker stored on the run. */
private data class DeliveryTarget(val transport: MobileDeliveryTransport, val endpoint: String) {
    val onDevice get() = endpoint == EMBEDDED_RUNTIME_ENDPOINT
}

internal class MainScreenViewModel(
    private val store: ArgoEnterpriseStore = ArgoEnterpriseStore(),
    private val probe: suspend (String) -> Boolean = ::probeRuntimeHealth,
    private val transport: MobileDeliveryTransport = HttpMobileDeliveryTransport,
    // Null only in JVM unit tests, which then start in RemoteGateway mode and drive the injected transport.
    private val embedded: EmbeddedRuntimeApi? = null,
    private val remote: RemoteNode? = null,
    private val pollIntervalMs: Long = 1_000L,
    private val maxPollAttempts: Int = 180,
) : ViewModel() {
    val uiState = store.state
    private var catalogJob: Job? = null
    private var probeJob: Job? = null
    private val embeddedTransport = embedded?.let(::EmbeddedMobileDeliveryTransport)

    init {
        if (remote != null) {
            store.setRuntimeMode(RuntimeMode.RemoteGateway)
            store.setRuntimeEndpoint(remote.lastEndpoint)
            if (remote.lastEndpoint.isNotBlank()) probeRuntime()
        } else if (embedded == null) {
            // No bundled runtime in this process: behave as a thin gateway client (JVM unit tests only).
            store.setRuntimeMode(RuntimeMode.RemoteGateway)
        } else {
            viewModelScope.launch { bootEmbeddedRuntime() }
        }
    }

    fun dispatch(action: ArgoAction) {
        when (action) {
            ArgoAction.MainChat -> store.selectChat()
            ArgoAction.NewSideChat -> store.selectChat(newSide = true)
            is ArgoAction.SelectSideChat -> store.selectChat(action.id)
            is ArgoAction.Send -> {
                if (action.prompt.isBlank()) return
                val (run, docs) = store.createAgentRun(action.prompt, action.docIds, !uiState.value.isMainChat)
                followRun(run, docs)
            }
            is ArgoAction.SignOff -> {
                val target = uiState.value.displayedRuns.firstOrNull { it.id == action.id && it.canSignOff } ?: return
                approveRun(target)
            }
            is ArgoAction.BeginLink -> store.selectRunForLink(action.id)
            ArgoAction.EndLink -> store.selectRunForLink(null)

            is ArgoAction.CreateGoal -> store.createGoal(
                action.title, action.description,
                docIds = uiState.value.authorizedDocs.map { it.id },
                linkedRunIds = listOfNotNull(uiState.value.linkRunId),
            )
            is ArgoAction.LinkGoal -> store.linkGoal(action.goalId)
            is ArgoAction.ToggleGoal -> store.toggleGoal(action.goalId)
            is ArgoAction.AddSubGoal -> store.addSubGoal(action.goalId, action.title)
            is ArgoAction.ToggleSubGoal -> store.toggleSubGoal(action.goalId, action.subGoalId)
            is ArgoAction.SaveOrgSoul -> store.saveOrgSoul(action.content)
            is ArgoAction.SaveMemory -> store.savePersonalMemory(action.content)
            ArgoAction.GenerateIdeas -> store.generateSourcedIdeasLocally()
            is ArgoAction.LikeIdea -> store.toggleIdeaLike(action.id)
            is ArgoAction.DismissIdea -> store.setIdeaFeedback(action.id, "not_interested")
            is ArgoAction.OpenDraft -> store.openIdeaDraft(action.id)
            is ArgoAction.EditDraft -> store.updateReviewingDraftPrompt(action.prompt)
            ArgoAction.CancelDraft -> store.cancelIdeaDraft()
            ArgoAction.ConfirmDraft -> {
                store.confirmIdeaDraft()?.let { (run, docs) -> followRun(run, docs) }
            }

            is ArgoAction.SwitchOrg -> store.switchOrganization(action.id)
            is ArgoAction.SwitchSpace -> store.switchSpace(action.id)
            is ArgoAction.SwitchUser -> store.switchUser(action.id)
            is ArgoAction.EditEndpoint -> {
                catalogJob?.cancel()
                probeJob?.cancel()
                store.setRuntimeEndpoint(action.url)
            }
            is ArgoAction.SelectRuntimeMode -> {
                catalogJob?.cancel()
                probeJob?.cancel()
                store.setRuntimeMode(action.mode)
                if (action.mode == RuntimeMode.RemoteGateway && remote != null) probeRuntime()
                if (action.mode == RuntimeMode.Embedded && uiState.value.embedded.status != EmbeddedRuntimeStatus.Ready) {
                    viewModelScope.launch { bootEmbeddedRuntime() }
                }
            }
            is ArgoAction.SaveProviderConfig -> saveProviderConfig(action)
            ArgoAction.TestProviderConfig -> testProviderConfig()
            is ArgoAction.Catalog -> {
                val state = uiState.value
                val node = remote ?: return
                if (!state.runtimeConnected || state.runtimeMode != RuntimeMode.RemoteGateway || catalogJob?.isActive == true) return
                if (action.change != null && action.change !in state.bundles) return
                catalogJob = viewModelScope.launch {
                    val items = runCatching { node.catalog(state.runtimeEndpoint, action.change) }.getOrNull()
                    ensureActive()
                    store.catalog(state.runtimeEndpoint, items)
                }
            }
            is ArgoAction.ConnectNode -> probeRuntime(action.token)
            is ArgoAction.Decide -> {
                val state = uiState.value
                val node = remote ?: return
                if (action.request !in state.pendingTools) return
                viewModelScope.launch {
                    val url = state.runtimeEndpoint
                    runCatching { node.decide(url, action.request, action.allow) }
                    val tools = runCatching { node.pending(url) }.getOrNull()
                    ensureActive()
                    store.updateNode(url, if (tools == null) RuntimeHealth.Unavailable else RuntimeHealth.Connected, tools.orEmpty())
                }
            }
            ArgoAction.ProbeRuntime -> probeRuntime()
        }
    }

    private fun probeRuntime(token: String = "") {
        val state = uiState.value
        if (state.runtimeMode == RuntimeMode.Embedded) {
            // On-device: a "probe" is a fresh handshake with the bundled kernel.
            if (state.embedded.status != EmbeddedRuntimeStatus.Booting) viewModelScope.launch { bootEmbeddedRuntime() }
            return
        }
        if (remote != null) probeJob?.cancel() else if (probeJob?.isActive == true) return
        val endpoint = state.runtimeEndpoint
        store.setRuntimeHealth(endpoint, RuntimeHealth.Checking)
        probeJob = viewModelScope.launch {
            if (remote != null) {
                try {
                    val seq = remote.connect(endpoint, token)
                    remote.follow(endpoint, seq, state.activeSpaceId) { health, tools ->
                        if (isActive) store.updateNode(endpoint, health, tools)
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    store.updateNode(endpoint, RuntimeHealth.Unavailable, emptyList())
                }
                return@launch
            }
            val health = if (probe(endpoint)) RuntimeHealth.Connected else RuntimeHealth.Unavailable
            ensureActive()
            store.setRuntimeHealth(endpoint, health)
        }
    }

    private fun saveProviderConfig(action: ArgoAction.SaveProviderConfig) {
        val api = embedded ?: return
        viewModelScope.launch {
            store.setProviderBusy(saving = true)
            try {
                store.applyProvider(api.configSet(action.baseUrl.trim(), action.model.trim(), action.apiKey))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                store.setProviderError(e.message ?: e.javaClass.simpleName)
            } finally {
                store.setProviderBusy()
            }
        }
    }

    private fun testProviderConfig() {
        val api = embedded ?: return
        if (uiState.value.embedded.testing) return
        viewModelScope.launch {
            store.setProviderBusy(testing = true)
            try {
                store.applyProviderTest(api.configTest())
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                store.applyProviderTest(
                    ProviderTestView(ok = false, latencyMs = 0, models = emptyList(), error = e.message ?: e.javaClass.simpleName),
                )
            } finally {
                store.setProviderBusy()
            }
        }
    }

    private suspend fun bootEmbeddedRuntime() {
        val api = embedded ?: return
        store.setEmbeddedStatus(EmbeddedRuntimeStatus.Booting)
        try {
            val handshake = api.handshake()
            store.setEmbeddedReady(handshake.dshVersion, api.configGet())
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            store.setEmbeddedStatus(EmbeddedRuntimeStatus.Unavailable)
        }
    }

    private fun deliveryTarget(state: ArgoUiState): DeliveryTarget {
        val onDevice = embeddedTransport
        return if (state.runtimeMode == RuntimeMode.Embedded && onDevice != null) {
            DeliveryTarget(onDevice, EMBEDDED_RUNTIME_ENDPOINT)
        } else {
            DeliveryTarget(remote?.transport ?: transport, state.runtimeEndpoint)
        }
    }

    private fun followRun(run: AgentRunItem, docs: List<EnterpriseDoc>) {
        val state = uiState.value
        val language = state.language
        val target = deliveryTarget(state)
        if (!target.onDevice && remote != null && !state.runtimeConnected) {
            store.markRunBlocked(run.id, language.t("请先连接远程节点", "Connect to a remote node first"))
            return
        }
        viewModelScope.launch {
            try {
                val ticketId = target.transport.start(target.endpoint, run, docs, language)
                for (attempt in 0 until maxPollAttempts) {
                    val delivery = try {
                        target.transport.fetch(target.endpoint, ticketId, language)
                    } catch (error: IOException) {
                        if (target.onDevice || remote == null || attempt + 1 >= maxPollAttempts) throw error
                        if (error !is java.net.SocketException && error !is java.net.SocketTimeoutException &&
                            error !is java.net.UnknownHostException) throw error
                        delay(2000)
                        continue
                    }
                    store.applyDelivery(run.id, target.endpoint, delivery)
                    if (!delivery.pending) return@launch
                    if (pollIntervalMs > 0) delay(pollIntervalMs)
                }
                throw IOException("Timed out waiting for DSH ticket $ticketId")
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                store.markRunBlocked(run.id, blockedMessage(language, target.onDevice))
            }
        }
    }

    private fun approveRun(run: AgentRunItem) {
        val state = uiState.value
        val language = state.language
        val target = deliveryTarget(state)
        val errorMessage = if (target.onDevice) {
            language.t("签收未确认，请检查端内运行时状态。", "Sign-off not confirmed. Check the on-device runtime.")
        } else {
            language.t("签收未确认，请检查运行时连接。", "Sign-off not confirmed. Check runtime connection.")
        }
        val ticketId = run.ticketId
        if (ticketId == null || run.runtimeUrl != target.endpoint) {
            store.appendSignOffError(run.id, errorMessage)
            return
        }
        viewModelScope.launch {
            try {
                val delivery = target.transport.approve(target.endpoint, ticketId, language)
                store.applyDelivery(run.id, target.endpoint, delivery)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                store.appendSignOffError(run.id, errorMessage)
            }
        }
    }

    private fun blockedMessage(language: AppLanguage, onDevice: Boolean): String = if (onDevice) {
        language.t(
            "端内运行时未能完成执行，请在设置中检查模型配置。",
            "The on-device runtime could not finish the run. Check the model setup in Settings.",
        )
    } else {
        language.t(
            "未收到 DSH 执行结果，请检查运行时地址和版本。",
            "Failed to receive DSH result. Check runtime endpoint and version.",
        )
    }
}

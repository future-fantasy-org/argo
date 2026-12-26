package com.futurefantasy.argo.ui.main

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.futurefantasy.argo.data.ArgoAction
import com.futurefantasy.argo.data.ArgoEnterpriseStore
import com.futurefantasy.argo.data.HttpMobileDeliveryTransport
import com.futurefantasy.argo.data.MobileDeliveryTransport
import com.futurefantasy.argo.data.RuntimeHealth
import com.futurefantasy.argo.data.probeRuntimeHealth
import com.futurefantasy.argo.model.AgentRunItem
import com.futurefantasy.argo.model.EnterpriseDoc
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch

internal class MainScreenViewModel(
    private val store: ArgoEnterpriseStore = ArgoEnterpriseStore(),
    private val probe: suspend (String) -> Boolean = ::probeRuntimeHealth,
    private val transport: MobileDeliveryTransport = HttpMobileDeliveryTransport,
    private val pollIntervalMs: Long = 1_000L,
    private val maxPollAttempts: Int = 180,
) : ViewModel() {
    val uiState = store.state
    private var probeJob: Job? = null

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
                probeJob?.cancel()
                store.setRuntimeEndpoint(action.url)
            }
            ArgoAction.ProbeRuntime -> {
                if (probeJob?.isActive == true) return
                val endpoint = uiState.value.runtimeEndpoint
                store.setRuntimeHealth(endpoint, RuntimeHealth.Checking)
                probeJob = viewModelScope.launch {
                    val health = if (probe(endpoint)) RuntimeHealth.Connected else RuntimeHealth.Unavailable
                    ensureActive()
                    store.setRuntimeHealth(endpoint, health)
                }
            }
        }
    }

    private fun followRun(run: AgentRunItem, docs: List<EnterpriseDoc>) {
        val state = uiState.value
        val endpoint = state.runtimeEndpoint
        val language = state.language
        viewModelScope.launch {
            try {
                val ticketId = transport.start(endpoint, run, docs, language)
                for (attempt in 0 until maxPollAttempts) {
                    val delivery = transport.fetch(endpoint, ticketId, language)
                    store.applyDelivery(run.id, endpoint, delivery)
                    if (!delivery.pending) return@launch
                    if (pollIntervalMs > 0) delay(pollIntervalMs)
                }
                throw IOException("Timed out waiting for DSH ticket $ticketId")
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                store.markRunBlocked(
                    run.id,
                    language.t(
                        "未收到 DSH 执行结果，请检查运行时地址和版本。",
                        "Failed to receive DSH result. Check runtime endpoint and version.",
                    ),
                )
            }
        }
    }

    private fun approveRun(run: AgentRunItem) {
        val state = uiState.value
        val endpoint = state.runtimeEndpoint
        val language = state.language
        val errorMessage = language.t("签收未确认，请检查运行时连接。", "Sign-off not confirmed. Check runtime connection.")
        val ticketId = run.ticketId
        if (ticketId == null || run.runtimeUrl != endpoint) {
            store.appendSignOffError(run.id, errorMessage)
            return
        }
        viewModelScope.launch {
            try {
                val delivery = transport.approve(endpoint, ticketId, language)
                store.applyDelivery(run.id, endpoint, delivery)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                store.appendSignOffError(run.id, errorMessage)
            }
        }
    }
}

package com.futurefantasy.argo.ui.main

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.futurefantasy.argo.data.ArgoAction
import com.futurefantasy.argo.data.ArgoEnterpriseStore
import com.futurefantasy.argo.data.RuntimeHealth
import com.futurefantasy.argo.data.probeRuntimeHealth
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch

internal class MainScreenViewModel(
    private val store: ArgoEnterpriseStore = ArgoEnterpriseStore(),
    private val probe: suspend (String) -> Boolean = ::probeRuntimeHealth,
) : ViewModel() {
    val uiState = store.state
    private var probeJob: Job? = null

    fun dispatch(action: ArgoAction) {
        when (action) {
            ArgoAction.MainChat -> store.selectChat()
            ArgoAction.NewSideChat -> store.selectChat(newSide = true)
            is ArgoAction.SelectSideChat -> store.selectChat(action.id)
            is ArgoAction.Send -> store.send(action.prompt, action.docIds)
            ArgoAction.CompareDocuments -> store.compareDocuments()
            is ArgoAction.SignOff -> store.approveRun(action.id)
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
            ArgoAction.ConfirmDraft -> store.confirmIdeaDraft()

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
}

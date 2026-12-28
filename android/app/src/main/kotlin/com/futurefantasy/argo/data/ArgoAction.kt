package com.futurefantasy.argo.data

/** User intents. Navigation, focus and disclosure state stay in Compose. */
internal sealed interface ArgoAction {
    data object MainChat : ArgoAction
    data object NewSideChat : ArgoAction
    data class SelectSideChat(val id: String) : ArgoAction
    data class Send(val prompt: String, val docIds: Set<String>) : ArgoAction
    data class SignOff(val id: String) : ArgoAction
    data class BeginLink(val id: String) : ArgoAction
    data object EndLink : ArgoAction

    data class CreateGoal(val title: String, val description: String) : ArgoAction
    data class LinkGoal(val goalId: String) : ArgoAction
    data class ToggleGoal(val goalId: String) : ArgoAction
    data class AddSubGoal(val goalId: String, val title: String) : ArgoAction
    data class ToggleSubGoal(val goalId: String, val subGoalId: String) : ArgoAction
    data class SaveOrgSoul(val content: String) : ArgoAction
    data class SaveMemory(val content: String) : ArgoAction
    data object GenerateIdeas : ArgoAction
    data class LikeIdea(val id: String) : ArgoAction
    data class DismissIdea(val id: String) : ArgoAction
    data class OpenDraft(val id: String) : ArgoAction
    data class EditDraft(val prompt: String) : ArgoAction
    data object CancelDraft : ArgoAction
    data object ConfirmDraft : ArgoAction

    data class SwitchOrg(val id: String) : ArgoAction
    data class SwitchSpace(val id: String) : ArgoAction
    data class SwitchUser(val id: String) : ArgoAction
    data class EditEndpoint(val url: String) : ArgoAction
    data class Catalog(val change: NodeBundle? = null) : ArgoAction
    class ConnectNode(val token: String) : ArgoAction
    data class Decide(val request: PendingTool, val allow: Boolean) : ArgoAction
    data object ProbeRuntime : ArgoAction
    data class SelectRuntimeMode(val mode: RuntimeMode) : ArgoAction
    /** `apiKey` is blank to keep the stored key; it is written straight to the Keystore-backed secret store. */
    data class SaveProviderConfig(val baseUrl: String, val model: String, val apiKey: String?) : ArgoAction
    data object TestProviderConfig : ArgoAction
}

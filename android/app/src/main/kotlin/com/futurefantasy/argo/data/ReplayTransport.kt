package com.futurefantasy.argo.data

import com.futurefantasy.argo.model.AgentRunItem
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.StarboatState
import com.futurefantasy.argo.model.TurnProjection
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.util.UUID

/**
 * Replays the bundled mobile demo. Only literal display slots are bound here, never
 * raw tool calls or run stages. The runtime tests verify the packaged projections.
 */
internal object ReplayTransport {
    private val events by lazy {
        checkNotNull(javaClass.getResourceAsStream("/argo-mobile-demo.jsonl"))
            .bufferedReader().useLines { lines ->
                lines.mapIndexed { index, line ->
                    JsonParser.parseString(line).asJsonObject.also {
                        check(it["seq"].asInt == index + 1)
                    }
                }.toList()
            }
    }
    private val slot = Regex("""\{(title|org|space|actor|docs|count)\}""")

    private fun JsonObject.projection(language: AppLanguage) = TurnProjection(
        stage = get("stage").asString,
        outcome = get("outcome").takeUnless { it.isJsonNull }?.asString,
        statusBadge = getAsJsonObject("statusBadge")[language.name.lowercase()].asString,
        boatState = StarboatState.valueOf(get("boatState").asString),
        allowedActions = getAsJsonArray("allowedActions").map { it.asString }.toSet(),
        signedOff = get("signedOff").asBoolean,
    )

    fun start(s: ArgoUiState, prompt: String, docIds: Collection<String>, side: Boolean): AgentRunItem {
        val docs = s.authorizedDocs.filter { it.id in docIds }.map { "${it.name} v${it.version}" }
        val event = events.single { it["method"].asString == "run.start" && it["withDocs"].asBoolean == docs.isNotEmpty() }
        val title = prompt.substring(0, prompt.offsetByCodePoints(0, minOf(28, prompt.codePointCount(0, prompt.length))))
        val values = mapOf(
            "title" to title, "org" to s.activeOrg.name, "space" to s.activeSpace.name,
            "actor" to s.currentUser.name, "docs" to docs.joinToString("、"), "count" to docs.size.toString(),
        )
        // One pass so literal user text such as "{actor}" stays untouched.
        fun bind(text: String) = slot.replace(text) { values.getValue(it.groupValues[1]) }

        return AgentRunItem(
            orgId = s.activeOrgId,
            spaceId = s.activeSpaceId,
            actorId = s.currentUserId,
            title = title,
            prompt = prompt,
            sideChatId = if (side) s.activeSideChatId ?: UUID.randomUUID().toString() else null,
            projection = event.projection(s.language),
            responseText = bind(event["responseText"].asString),
            attachedDocNames = docs,
            stepSummary = event.getAsJsonArray("stepSummary").map { bind(it.asString) },
            artifactTitle = bind(event["artifactTitle"].asString),
            artifactExt = event["artifactExt"].asString,
            artifactBody = bind(event["artifactBody"].asString),
        )
    }

    fun signOff(run: AgentRunItem, language: AppLanguage): AgentRunItem {
        if (!run.canSignOff) return run
        return run.copy(projection = events.single { it["method"].asString == "run.sign_off" }.projection(language))
    }
}

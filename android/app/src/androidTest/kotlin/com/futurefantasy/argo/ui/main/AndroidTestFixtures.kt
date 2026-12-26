package com.futurefantasy.argo.ui.main

import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import com.futurefantasy.argo.data.ArgoEnterpriseStore
import com.futurefantasy.argo.data.ArgoUiState
import com.futurefantasy.argo.data.MobileDelivery
import com.futurefantasy.argo.data.MobileDeliveryTransport
import com.futurefantasy.argo.model.*
import com.futurefantasy.argo.ui.theme.ArgoTheme
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.util.UUID

internal fun androidTestSeedState(): ArgoUiState = ArgoUiState(
    activeOrgId = "yuanfan",
    activeSpaceId = "qingyu",
    currentUserId = "lin",
    organizations = listOf(
        EnterpriseOrg("yuanfan", "远帆科技", "yuanfan.example", "qingyu"),
        EnterpriseOrg("yunqi", "云栖设计", "yunqi.example", "design"),
    ),
    spaces = listOf(
        EnterpriseSpace("qingyu", "yuanfan", "青屿项目", "lin", listOf("lin", "zhou", "chen", "su")),
        EnterpriseSpace("studio", "yuanfan", "产品与设计", "lin", listOf("lin", "zhou", "su")),
        EnterpriseSpace("design", "yunqi", "设计协作", "lin", listOf("lin", "su", "zhou")),
    ),
    people = listOf(
        EnterprisePerson("lin", "林澄", "项目经理", "Project Manager"),
        EnterprisePerson("zhou", "周宁", "交付负责人", "Delivery Lead"),
        EnterprisePerson("chen", "陈嘉", "产品经理", "Product Manager"),
        EnterprisePerson("su", "苏晴", "产品设计师", "Product Designer"),
    ),
    docs = listOf(
        EnterpriseDoc(
            id = "contract",
            orgId = "yuanfan",
            spaceId = "qingyu",
            name = "青屿项目合同节选.pdf",
            kind = "pdf",
            version = 3,
            sizeLabel = "1.2 MB",
            body = "第四条 交付与验收：原定交付日期为 6 月 12 日；交付时间变更需双方书面确认。",
            ownerId = "lin",
            restrictedUserIds = setOf("chen"),
        ),
        EnterpriseDoc(
            id = "plan",
            orgId = "yuanfan",
            spaceId = "qingyu",
            name = "项目排期表.xlsx",
            kind = "sheet",
            version = 5,
            sizeLabel = "428 KB",
            body = "联调阶段增加两轮安全核验，拟顺延至 6 月 19 日（待客户书面确认）。",
            ownerId = "lin",
        ),
    ),
)

internal class AndroidTestReplayTransport(
    private val stateProvider: () -> ArgoUiState,
) : MobileDeliveryTransport {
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
    private val tickets = mutableMapOf<String, MobileDelivery>()

    private fun JsonObject.projection(language: AppLanguage) = TurnProjection(
        stage = get("stage").asString,
        outcome = get("outcome").takeUnless { it.isJsonNull }?.asString,
        statusBadge = getAsJsonObject("statusBadge")[language.name.lowercase()].asString,
        boatState = StarboatState.valueOf(get("boatState").asString),
        allowedActions = getAsJsonArray("allowedActions").map { it.asString }.toSet(),
        signedOff = get("signedOff").asBoolean,
    )

    override suspend fun start(
        endpoint: String,
        run: AgentRunItem,
        docs: List<EnterpriseDoc>,
        language: AppLanguage,
    ): String {
        val s = stateProvider()
        val docNames = docs.map { "${it.name} v${it.version}" }
        val event = events.single { it["method"].asString == "run.start" && it["withDocs"].asBoolean == docNames.isNotEmpty() }
        val values = mapOf(
            "title" to run.title,
            "org" to s.activeOrg.name,
            "space" to s.activeSpace.name,
            "actor" to s.currentUser.name,
            "docs" to docNames.joinToString("、"),
            "count" to docNames.size.toString(),
        )
        fun bind(text: String) = slot.replace(text) { values.getValue(it.groupValues[1]) }
        val id = "replay-${UUID.randomUUID().toString().take(8)}"
        tickets[id] = MobileDelivery(
            id = id,
            projection = event.projection(language),
            pending = false,
            responseText = bind(event["responseText"].asString),
            stepSummary = event.getAsJsonArray("stepSummary").map { bind(it.asString) },
            artifactTitle = bind(event["artifactTitle"].asString),
            artifactExt = event["artifactExt"].asString,
            artifactBody = bind(event["artifactBody"].asString),
        )
        return id
    }

    override suspend fun fetch(endpoint: String, ticketId: String, language: AppLanguage): MobileDelivery =
        requireNotNull(tickets[ticketId])

    override suspend fun approve(endpoint: String, ticketId: String, language: AppLanguage): MobileDelivery {
        val current = requireNotNull(tickets[ticketId])
        val updated = current.copy(
            projection = events.single { it["method"].asString == "run.sign_off" }.projection(language),
            pending = false,
        )
        tickets[ticketId] = updated
        return updated
    }
}

internal fun ComposeContentTestRule.setSeededReplayContent() {
    val store = ArgoEnterpriseStore(androidTestSeedState())
    val viewModel = MainScreenViewModel(
        store = store,
        transport = AndroidTestReplayTransport { store.state.value },
        pollIntervalMs = 0L,
    )
    setContent {
        ArgoTheme {
            val state by viewModel.uiState.collectAsState()
            MobileShell(state, viewModel::dispatch)
        }
    }
}

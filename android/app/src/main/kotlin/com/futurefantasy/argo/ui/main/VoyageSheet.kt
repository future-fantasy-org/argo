package com.futurefantasy.argo.ui.main

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.futurefantasy.argo.data.ArgoAction
import com.futurefantasy.argo.data.ArgoUiState
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.StarboatState
import com.futurefantasy.argo.ui.theme.MusePalette

internal enum class VoyageTab(val cabin: Boolean, val zh: String, val en: String) {
    Activity(false, "活动记录", "Activity"),
    Ideas(false, "企业建议", "Ideas"),
    Goals(true, "目标", "Goals"),
    Approvals(true, "审批", "Approvals"),
    Identity(true, "身份与记忆", "Identity"),
}

@Composable
internal fun VoyageSheet(
    state: ArgoUiState,
    initial: VoyageTab,
    onAction: (ArgoAction) -> Unit,
    onDismiss: () -> Unit,
) {
    ArgoSheet(state.language.t("Argo 助手 · 航海图", "Argo · Nautical Chart"), onDismiss) {
        var inCabin by rememberSaveable { mutableStateOf(initial.cabin) }
        var voyage by rememberSaveable { mutableStateOf(if (initial.cabin) VoyageTab.Activity else initial) }
        var cabin by rememberSaveable { mutableStateOf(if (initial.cabin) initial else VoyageTab.Goals) }
        val tab = if (inCabin) cabin else voyage
        val navigation: @Composable () -> Unit = {
            VoyageNavigation(state.language, tab, { inCabin = it }) {
                if (inCabin) cabin = it else voyage = it
            }
        }

        key(state.activeOrgId, state.activeSpaceId, state.currentUserId) {
            // Keep each tab's scroll position and edits while moving between 航程 and 船舱.
            rememberSaveableStateHolder().SaveableStateProvider(tab.name) {
                val scroll = rememberLazyListState()
                if (tab == VoyageTab.Ideas && state.reviewingIdea != null) {
                    LaunchedEffect(state.reviewingIdea.id) { scroll.scrollToItem(1) }
                }
                BoxWithConstraints(Modifier.fillMaxWidth().weight(1f).background(MusePalette.paper)) {
                    // Let the switcher scroll away too if the keyboard leaves very little room.
                    val pinNavigation = maxHeight >= 300.dp
                    LazyColumn(state = scroll, contentPadding = PaddingValues(bottom = 24.dp)) {
                        item { VoyageRoute(state) }
                        if (pinNavigation) stickyHeader { navigation() } else item { navigation() }
                        when (tab) {
                            VoyageTab.Activity -> activityPanel(state)
                            VoyageTab.Ideas -> ideasPanel(state, onAction, onDismiss)
                            VoyageTab.Goals -> goalsPanel(state, onAction, onDismiss)
                            VoyageTab.Approvals -> approvalsPanel(state)
                            VoyageTab.Identity -> item { IdentityPanel(state, onAction) }
                        }
                    }
                }
            }
        }
    }
}

private val amberDock = Color(0xFFF59E0B)

@Composable
private fun VoyageRoute(state: ArgoUiState) {
    val language = state.language
    Column(
        Modifier.fillMaxWidth().background(MusePalette.surface).padding(horizontal = 16.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            StarboatMark(state.boatState, 54.dp)
            Column {
                Text("Argo", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = MusePalette.ink)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    Spacer(Modifier.size(7.dp).background(if (state.runtimeConnected) MusePalette.good else amberDock, CircleShape))
                    VoyageDetail(
                        if (state.runtimeConnected) language.t("本地演示模式 · DSH 上次检测成功", "Local demo · Last DSH check succeeded")
                        else language.t("本地演示模式 · ${state.activeOrg.name}/${state.activeSpace.name}", "Local Demo · ${state.activeSpace.name}"),
                    )
                }
            }
        }
        val shape = RoundedCornerShape(11.dp)
        Column(
            Modifier.fillMaxWidth().background(MusePalette.paper, shape).border(1.dp, MusePalette.line, shape).padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(language.t("当前航线", "Current Route"), Modifier.weight(1f), color = MusePalette.muted, fontSize = 11.sp, lineHeight = 14.sp)
                Text(
                    state.boatState.statusText(language),
                    fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.SemiBold,
                    color = if (state.boatState == StarboatState.NeedsAttention) amberDock else MusePalette.deepSea,
                )
            }
            Text(state.routeTitle, color = MusePalette.ink, fontSize = 13.5.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold)
            Text("${state.isolationNotice} · ${state.currentUser.name}", color = MusePalette.muted, fontSize = 11.sp, lineHeight = 14.sp)
        }
    }
}

@Composable
private fun VoyageNavigation(
    language: AppLanguage,
    tab: VoyageTab,
    selectCabin: (Boolean) -> Unit,
    selectTab: (VoyageTab) -> Unit,
) {
    Column(Modifier.fillMaxWidth().background(MusePalette.surface)) {
        Row(
            Modifier.selectableGroup().padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            SectionButton(language.t("航程", "Voyage"), language.t("活动与企业建议", "Activity & Ideas"), !tab.cabin) {
                selectCabin(false)
            }
            SectionButton(language.t("船舱", "Cabin"), language.t("目标、审批、记忆", "Goals, Approvals, Identity"), tab.cabin) {
                selectCabin(true)
            }
        }
        Row(
            Modifier.selectableGroup().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            VoyageTab.entries.filter { it.cabin == tab.cabin }.forEach { choice ->
                val active = choice == tab
                Box(
                    Modifier.heightIn(min = 48.dp).selectable(active, role = Role.Tab) { selectTab(choice) },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        language.t(choice.zh, choice.en),
                        Modifier.background(if (active) MusePalette.cyan.copy(alpha = 0.24f) else MusePalette.soft, CircleShape)
                            .border(1.dp, if (active) MusePalette.cyan else Color.Transparent, CircleShape)
                            .padding(horizontal = 12.dp, vertical = 5.dp),
                        color = if (active) MusePalette.deepSea else MusePalette.secondary,
                        fontSize = 12.sp, lineHeight = 16.sp,
                        fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium,
                    )
                }
            }
        }
        HorizontalDivider(color = MusePalette.line)
    }
}

@Composable
private fun RowScope.SectionButton(title: String, subtitle: String, active: Boolean, onClick: () -> Unit) {
    Column(
        Modifier.weight(1f).clip(RoundedCornerShape(10.dp))
            .background(if (active) MusePalette.deepSea else MusePalette.soft)
            .selectable(active, role = Role.Tab, onClick = onClick)
            .padding(horizontal = 11.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(title, color = if (active) MusePalette.surface else MusePalette.ink, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, lineHeight = 17.sp)
        Text(
            subtitle, fontSize = 10.5.sp, lineHeight = 14.sp,
            color = if (active) MusePalette.cyan else MusePalette.secondary,
            maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
    }
}

private fun LazyListScope.activityPanel(state: ArgoUiState) {
    val language = state.language
    val tasks = state.scopedAutomations
    val runs = state.scopedRuns
    item { VoyageHeading(language.t("定时计划 (${tasks.size})", "Scheduled tasks (${tasks.size})")) }
    items(tasks, key = { it.id }) { task ->
        VoyageCard {
            VoyageTitle(task.title)
            VoyageDetail("${task.cadence} · ${task.sourceSummary}")
        }
    }
    item { VoyageHeading(language.t("今日活动记录 (${runs.size})", "Today's activity (${runs.size})")) }
    if (runs.isEmpty()) {
        item { VoyageCard { VoyageDetail(language.t("今天尚无执行记录。", "No activity today.")) } }
    }
    items(runs, key = { it.id }) { run ->
        VoyageCard {
            VoyageTitle(run.title, run.projection.statusBadge)
            VoyageDetail(run.stepSummary.joinToString(" · "))
        }
    }
}

private fun LazyListScope.approvalsPanel(state: ArgoUiState) {
    val approvals = state.scopedApprovals
    if (approvals.isEmpty()) {
        item { VoyageCard { VoyageDetail(state.language.t("当前空间尚无审批记录。", "No approvals yet.")) } }
    }
    items(approvals, key = { it.id }) { approval ->
        VoyageCard {
            VoyageTitle("${approval.action} · ${approval.target}")
            VoyageDetail(approval.purpose)
            VoyageDetail("${approval.scopeLabel(state.language)} · ${approval.ticketId ?: "-"}")
        }
    }
}

@Composable
internal fun VoyageHeading(text: String) {
    Text(
        text, Modifier.padding(start = 24.dp, end = 16.dp, top = 18.dp),
        color = MusePalette.secondary, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium,
    )
}

@Composable
internal fun VoyageCard(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 8.dp)
            .background(MusePalette.surface, RoundedCornerShape(14.dp)).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
        content = content,
    )
}

@Composable
internal fun VoyageTitle(text: String, badge: String? = null) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text, Modifier.weight(1f), color = MusePalette.ink, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
        if (badge != null) VoyageDetail(badge)
    }
}

@Composable
internal fun VoyageDetail(text: String) {
    Text(text, fontSize = 12.sp, lineHeight = 17.sp, color = MusePalette.secondary)
}

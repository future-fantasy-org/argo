package com.futurefantasy.argo.ui.main

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.futurefantasy.argo.data.ArgoAction
import com.futurefantasy.argo.data.ArgoUiState
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.EnterpriseDoc
import com.futurefantasy.argo.ui.theme.MusePalette
import java.time.LocalTime

internal fun Modifier.paperCard(shape: Shape, elevation: Dp = 2.dp): Modifier =
    shadow(elevation, shape, ambientColor = Color.Black.copy(alpha = .12f), spotColor = Color.Black.copy(alpha = .12f))
        .background(MusePalette.surface, shape).border(1.dp, MusePalette.line, shape)

@Composable
internal fun WorkbenchScreen(
    state: ArgoUiState,
    onAction: (ArgoAction) -> Unit,
    onOpenDrawer: () -> Unit,
    openVoyage: (VoyageTab) -> Unit,
) {
    val focus = LocalFocusManager.current
    var text by rememberSaveable { mutableStateOf("") }
    var selected by rememberSaveable { mutableStateOf(listOf<String>()) }
    var picking by rememberSaveable { mutableStateOf(false) }
    var previewId by rememberSaveable { mutableStateOf<String?>(null) }
    val runs = state.displayedRuns
    val docs = state.authorizedDocs
    val list = rememberLazyListState()
    var lastShown by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(runs.lastOrNull()?.id) {
        val newest = runs.lastOrNull() ?: return@LaunchedEffect
        if (lastShown != newest.id) {
            list.scrollToItem(runs.lastIndex)
            lastShown = newest.id
        }
    }
    Column(
        Modifier.fillMaxSize().background(MusePalette.paper).safeDrawingPadding(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(
            Modifier.widthIn(max = 680.dp).fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            HeaderButton(Glyph.Menu, state.language.t("打开侧栏", "Open sidebar"), onOpenDrawer)
            Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                StarboatCapsule(state) { openVoyage(VoyageTab.Activity) }
            }
            HeaderButton(Glyph.Compose, state.language.t("新建 Side chat", "New side chat")) {
                focus.clearFocus()
                onAction(ArgoAction.NewSideChat)
            }
        }
        LazyColumn(
            modifier = Modifier.weight(1f).widthIn(max = 680.dp).fillMaxWidth(),
            state = list,
            contentPadding = if (runs.isEmpty()) PaddingValues(0.dp) else PaddingValues(18.dp, 12.dp, 18.dp, 28.dp),
            verticalArrangement = Arrangement.spacedBy(22.dp),
        ) {
            if (runs.isEmpty()) {
                item(key = "welcome") { Welcome(state, { onAction(ArgoAction.CompareDocuments) }, openVoyage) }
            }
            items(runs, key = { it.id }) { run ->
                TurnCard(
                    run, state.language,
                    onPreview = { focus.clearFocus(); previewId = run.id },
                    onSignOff = { onAction(ArgoAction.SignOff(run.id)) },
                    onLink = { onAction(ArgoAction.BeginLink(run.id)); openVoyage(VoyageTab.Goals) },
                )
            }
        }
        Composer(
            state.language, text, { text = it }, docs.filter { it.id in selected },
            onPick = { focus.clearFocus(); picking = true },
            onRemove = { selected -= it },
            onSend = {
                onAction(ArgoAction.Send(text, selected.toSet()))
                text = ""
                selected = emptyList()
                focus.clearFocus()
            },
        )
    }
    if (picking) {
        MaterialPickerSheet(docs, state.language, selected, onToggle = {
            selected = if (it in selected) selected - it else selected + it
        }) { picking = false }
    }
    previewId?.let { id ->
        runs.firstOrNull { it.id == id && it.canPreview }?.let { ArtifactSheet(it) { previewId = null } }
    }
}

@Composable
private fun HeaderButton(icon: Glyph, label: String, onClick: () -> Unit) {
    Box(
        Modifier.size(38.dp).paperCard(CircleShape, 4.dp).semantics { contentDescription = label }
            .clickable(role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { MuseIcon(icon, 18.dp, MusePalette.ink) }
}

@Composable
private fun StarboatCapsule(state: ArgoUiState, onClick: () -> Unit) {
    Row(
        Modifier.paperCard(CircleShape, 5.dp)
            .semantics {
                contentDescription = state.language.t("航海图", "Nautical Chart")
                stateDescription = state.boatState.statusText(state.language)
            }
            .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 12.dp, vertical = 5.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        StarboatMark(state.boatState, 28.dp)
        Column(Modifier.weight(1f, fill = false)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("Argo", color = MusePalette.ink, fontSize = 14.sp, lineHeight = 17.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.size(6.dp).background(if (state.runtimeConnected) MusePalette.good else MusePalette.cyan, CircleShape))
            }
            Text(state.chatTitle, color = MusePalette.muted, fontSize = 10.5.sp, lineHeight = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        MuseIcon(Glyph.Down, 11.dp, MusePalette.muted)
    }
}

@Composable
private fun Welcome(state: ArgoUiState, onCompare: () -> Unit, openVoyage: (VoyageTab) -> Unit) {
    val lang = state.language
    val greeting = when (LocalTime.now().hour) {
        in 0..5 -> lang.t("夜深了", "Good evening")
        in 6..11 -> lang.t("早上好", "Good morning")
        in 12..17 -> lang.t("下午好", "Good afternoon")
        else -> lang.t("晚上好", "Good evening")
    }
    Column(
        Modifier.fillMaxWidth().padding(top = 86.dp, bottom = 40.dp),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(22.dp),
    ) {
        StarboatMark(state.boatState, 74.dp)
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("$greeting，${state.currentUser.name}", fontWeight = FontWeight.SemiBold, fontSize = 24.sp, color = MusePalette.ink)
            Text(
                lang.t("直接说出目标，Argo 会基于授权资料推进并产出可审阅文稿", "Share a goal — Argo works from authorized sources and delivers reviewable outputs"),
                Modifier.padding(horizontal = 34.dp), textAlign = TextAlign.Center, fontSize = 14.sp, lineHeight = 18.sp, color = MusePalette.secondary,
            )
        }
        Text(
            "${state.activeOrg.name} · ${state.activeSpace.name} · ${state.isolationNotice}",
            Modifier.padding(horizontal = 16.dp).background(MusePalette.soft, CircleShape).padding(horizontal = 12.dp, vertical = 5.dp),
            fontSize = 11.sp, lineHeight = 14.sp, textAlign = TextAlign.Center, color = MusePalette.muted,
        )
        Column(
            Modifier.padding(start = 20.dp, end = 20.dp, top = 8.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (state.canCompare) {
                Starter(Glyph.Compare, lang.t("核对青屿合同与排期表差异", "Compare contract & schedule"),
                    lang.t("引用当前空间已授权文档", "Uses authorized workspace docs"), onCompare)
            }
            Starter(Glyph.Target, lang.t("查看与管理空间目标（Goals）", "Open workspace Goals"),
                lang.t("直接关联运行与授权资料，无需先建事项", "Link runs & docs directly")) { openVoyage(VoyageTab.Goals) }
            Starter(Glyph.Sparkles, lang.t("查看有来源的企业建议（Ideas）", "Review sourced Ideas"),
                lang.t("采纳前先审阅草稿，零自动执行", "Review draft before running")) { openVoyage(VoyageTab.Ideas) }
        }
    }
}

@Composable
private fun Starter(icon: Glyph, title: String, subtitle: String, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().paperCard(RoundedCornerShape(16.dp)).clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.size(34.dp).background(MusePalette.soft, RoundedCornerShape(10.dp)), contentAlignment = Alignment.Center) {
            MuseIcon(icon, 19.dp, MusePalette.deepSea)
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, fontSize = 14.sp, lineHeight = 17.sp, fontWeight = FontWeight.Medium, color = MusePalette.ink)
            Text(subtitle, fontSize = 11.5.sp, lineHeight = 15.sp, color = MusePalette.muted)
        }
        MuseIcon(Glyph.ArrowUpRight, 13.dp, MusePalette.muted)
    }
}

@Composable
private fun Composer(
    lang: AppLanguage,
    text: String,
    onChange: (String) -> Unit,
    attached: List<EnterpriseDoc>,
    onPick: () -> Unit,
    onRemove: (String) -> Unit,
    onSend: () -> Unit,
) {
    val enabled = text.isNotBlank()
    Column(
        Modifier.widthIn(max = 680.dp).fillMaxWidth().padding(top = 4.dp, bottom = 10.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (attached.isNotEmpty()) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp), contentPadding = PaddingValues(horizontal = 16.dp)) {
                items(attached, key = { it.id }) { doc ->
                    Row(
                        Modifier.paperCard(CircleShape).semantics { contentDescription = lang.t("移除", "Remove ") + doc.name }
                            .clickable(role = Role.Button) { onRemove(doc.id) }.padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp),
                    ) {
                        MuseIcon(Glyph.Document, 12.dp, MusePalette.secondary)
                        Text("${doc.name} v${doc.version}", color = MusePalette.ink, fontSize = 12.sp, lineHeight = 16.sp)
                        MuseIcon(Glyph.Close, 14.dp, MusePalette.muted)
                    }
                }
            }
        }
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 14.dp).paperCard(RoundedCornerShape(26.dp), 8.dp)
                .padding(horizontal = 10.dp, vertical = 7.dp),
            verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                Modifier.size(34.dp).clip(CircleShape).background(MusePalette.soft)
                    .semantics { contentDescription = lang.t("附加授权资料", "Attach authorized docs") }
                    .clickable(role = Role.Button, onClick = onPick),
                contentAlignment = Alignment.Center,
            ) { MuseIcon(Glyph.Plus, 19.dp, MusePalette.secondary) }
            BasicTextField(
                value = text, onValueChange = onChange, maxLines = 4,
                modifier = Modifier.weight(1f).semantics { contentDescription = "Message Argo…" }.padding(vertical = 7.dp),
                textStyle = TextStyle(color = MusePalette.ink, fontSize = 15.sp, lineHeight = 20.sp),
                cursorBrush = SolidColor(MusePalette.deepSea),
                decorationBox = { field ->
                    Box {
                        if (text.isEmpty()) Text("Message Argo…", fontSize = 15.sp, lineHeight = 20.sp, color = MusePalette.muted)
                        field()
                    }
                },
            )
            Box(
                Modifier.size(34.dp).clip(CircleShape).background(if (enabled) MusePalette.deepSea else MusePalette.soft)
                    .semantics { contentDescription = lang.t("发送", "Send") }
                    .clickable(enabled = enabled, role = Role.Button, onClick = onSend),
                contentAlignment = Alignment.Center,
            ) { MuseIcon(Glyph.ArrowUp, 19.dp, if (enabled) Color.White else MusePalette.muted.copy(alpha = .55f)) }
        }
    }
}

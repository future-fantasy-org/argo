package com.futurefantasy.argo.ui.main

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.futurefantasy.argo.data.ArgoAction
import com.futurefantasy.argo.data.ArgoUiState
import com.futurefantasy.argo.ui.theme.MusePalette

@Composable
internal fun ChatListSheet(state: ArgoUiState, onSelect: (ArgoAction) -> Unit, onOpenTool: (WorkspaceTool) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    val lang = state.language
    val searchHint = lang.t("搜索对话…", "Search chats…")
    val chats = state.searchSideChats(query)

    Row(
        Modifier.fillMaxWidth().padding(16.dp).background(MusePalette.soft, CircleShape).padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        MuseIcon(Glyph.Search, 16.dp, MusePalette.muted)
        BasicTextField(
            query, { query = it }, singleLine = true,
            modifier = Modifier.weight(1f).semantics { contentDescription = searchHint },
            textStyle = TextStyle(color = MusePalette.ink, fontSize = 14.sp, lineHeight = 19.sp),
            cursorBrush = SolidColor(MusePalette.deepSea),
            decorationBox = { input ->
                Box {
                    if (query.isEmpty()) Text(searchHint, fontSize = 14.sp, lineHeight = 19.sp, color = MusePalette.muted)
                    input()
                }
            },
        )
    }
    Column(Modifier.fillMaxSize()) {
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth().padding(horizontal = 10.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            item {
                DrawerRow("Main chat", Glyph.Chat, active = state.isMainChat) { onSelect(ArgoAction.MainChat) }
                Row(Modifier.fillMaxWidth().padding(start = 12.dp, top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Side chats", Modifier.weight(1f), color = MusePalette.muted, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    Box(
                        Modifier.size(40.dp).clip(CircleShape)
                            .semantics { contentDescription = lang.t("新建 Side chat", "New side chat") }
                            .clickable(role = Role.Button) { onSelect(ArgoAction.NewSideChat) },
                        contentAlignment = Alignment.Center,
                    ) { MuseIcon(Glyph.Plus, 15.dp, MusePalette.secondary) }
                }
            }
            if (chats.isEmpty()) item {
                Text(
                    if (query.isBlank()) lang.t("暂无专题对话，点 + 新建", "No side chats yet")
                    else lang.t("未找到匹配的对话", "No matching chats"),
                    Modifier.padding(horizontal = 12.dp), color = MusePalette.muted, fontSize = 12.sp,
                )
            }
            items(chats, key = { it.id }) { chat ->
                val id = checkNotNull(chat.sideChatId)
                DrawerRow(chat.title, active = state.activeSideChatId == id) { onSelect(ArgoAction.SelectSideChat(id)) }
            }
            item {
                HorizontalDivider(Modifier.padding(vertical = 16.dp), color = MusePalette.line)
                Text(lang.t("工作空间", "Workspace"), Modifier.padding(horizontal = 12.dp), color = MusePalette.muted,
                    fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
            items(WorkspaceTool.entries) { tool ->
                DrawerRow(lang.t(tool.zh, tool.en), tool.icon, trailing = true) { onOpenTool(tool) }
            }
        }
        HorizontalDivider(color = MusePalette.line)
        Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.size(30.dp).background(MusePalette.deepSea, CircleShape), contentAlignment = Alignment.Center) {
                Text(state.currentUser.name.take(1), color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            }
            Column {
                Text(state.currentUser.name, fontSize = 13.sp, lineHeight = 18.sp, color = MusePalette.ink, fontWeight = FontWeight.SemiBold)
                Text("${state.activeOrg.name} · ${state.activeSpace.name}", fontSize = 11.sp, lineHeight = 15.sp, color = MusePalette.muted)
            }
        }
    }
}

@Composable
private fun DrawerRow(title: String, icon: Glyph? = null, active: Boolean = false, trailing: Boolean = false, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(11.dp)).background(if (active) MusePalette.soft else Color.Transparent)
            .semantics { if (!trailing) selected = active }
            .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 12.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (icon != null) MuseIcon(icon, 18.dp, if (active) MusePalette.deepSea else MusePalette.secondary)
        Text(title, Modifier.weight(1f), color = MusePalette.ink, fontSize = 14.sp, lineHeight = 19.sp,
            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
            maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (trailing) MuseIcon(Glyph.Right, 12.dp, MusePalette.muted)
    }
}

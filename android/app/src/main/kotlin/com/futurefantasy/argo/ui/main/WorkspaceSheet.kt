package com.futurefantasy.argo.ui.main

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.futurefantasy.argo.data.ArgoAction
import com.futurefantasy.argo.data.ArgoUiState
import com.futurefantasy.argo.data.RuntimeHealth
import com.futurefantasy.argo.data.RuntimeMode
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.ui.theme.MusePalette

internal enum class WorkspaceTool(val zh: String, val en: String, val icon: Glyph) {
    Library("资料库", "Library", Glyph.Folder),
    Automations("自动化", "Automations", Glyph.Bolt),
    Platforms("平台连接", "Platforms", Glyph.Grid),
    Settings("设置与空间切换", "Settings & Space", Glyph.Settings),
}

@Composable
internal fun WorkspaceSheet(
    tool: WorkspaceTool,
    state: ArgoUiState,
    onAction: (ArgoAction) -> Unit,
    onDismiss: () -> Unit,
) {
    val language = state.language
    ArgoSheet(language.t(tool.zh, tool.en), onDismiss) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(top = 8.dp, bottom = 24.dp)) {
            when (tool) {
                WorkspaceTool.Library -> {
                    val docs = state.authorizedDocs
                    if (docs.isEmpty()) {
                        item { VoyageCard { VoyageDetail(language.t("当前空间暂无已授权资料。", "No authorized documents in this space.")) } }
                    }
                    items(docs, key = { it.id }) { doc ->
                        VoyageCard {
                            VoyageTitle(doc.name, "v${doc.version}")
                            Text(
                                doc.body, color = MusePalette.secondary, fontSize = 12.sp, lineHeight = 17.sp,
                                maxLines = 2, overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                }
                WorkspaceTool.Automations -> {
                    val tasks = state.scopedAutomations
                    if (tasks.isEmpty()) {
                        item { VoyageCard { VoyageDetail(language.t("当前空间暂无定时计划。", "No scheduled tasks in this space.")) } }
                    }
                    items(tasks, key = { it.id }) { task ->
                        VoyageCard {
                            VoyageTitle(task.title)
                            VoyageDetail("${task.cadence} · ${task.sourceSummary}")
                        }
                    }
                }
                WorkspaceTool.Platforms -> {
                    val platforms = state.scopedPlatforms
                    item { VoyageHeading(language.t("平台连接", "Platforms")) }
                    if (platforms.isEmpty()) {
                        item { VoyageCard { VoyageDetail(language.t("当前空间暂无已连接平台。", "No connected platforms in this space.")) } }
                    }
                    items(platforms, key = { it.id }) { platform ->
                        VoyageCard {
                            VoyageTitle(
                                language.t(platform.nameZh, platform.nameEn),
                                if (platform.enabled) language.t("快照就绪", "Snapshot") else language.t("未启用", "Off"),
                            )
                            VoyageDetail(language.t(platform.scopeZh, platform.scopeEn))
                        }
                    }
                }
                WorkspaceTool.Settings -> {
                    item {
                        VoyageHeading(language.t("本地隔离上下文", "Local Isolation Context"))
                        VoyageCard {
                            VoyageDetail(state.isolationNotice)
                            ContextPicker(language.t("组织", "Org"), state.activeOrg, state.selectableOrganizations, { it.name }) {
                                onAction(ArgoAction.SwitchOrg(it.id))
                            }
                            HorizontalDivider(color = MusePalette.line)
                            ContextPicker(language.t("空间", "Space"), state.activeSpace, state.orgSpaces, { it.name }) {
                                onAction(ArgoAction.SwitchSpace(it.id))
                            }
                            HorizontalDivider(color = MusePalette.line)
                            ContextPicker(language.t("当前身份", "User"), state.currentUser, state.spaceMembers, { it.name }) {
                                onAction(ArgoAction.SwitchUser(it.id))
                            }
                        }
                    }
                    item {
                        VoyageHeading(language.t("DSH 运行时连接", "DSH Runtime"))
                        RuntimeSettings(state, onAction)
                    }
                }
            }
        }
    }
}

@Composable
private fun <T> ContextPicker(label: String, current: T, choices: List<T>, name: (T) -> String, onSelect: (T) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    Box {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button) {
                focus.clearFocus()
                expanded = true
            },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(label, Modifier.weight(1f), color = MusePalette.ink, fontSize = 15.sp)
            Text(name(current), Modifier.weight(1.5f), color = MusePalette.secondary, textAlign = TextAlign.End, fontSize = 15.sp)
            MuseIcon(Glyph.Down, 13.dp, MusePalette.muted)
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }, containerColor = MusePalette.surface) {
            choices.forEach { choice ->
                DropdownMenuItem(
                    text = { Text(name(choice)) },
                    modifier = Modifier.semantics { selected = choice == current },
                    trailingIcon = { if (choice == current) MuseIcon(Glyph.Check, 16.dp, MusePalette.deepSea) },
                    onClick = {
                        expanded = false
                        if (choice != current) onSelect(choice)
                    },
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun RuntimeSettings(state: ArgoUiState, onAction: (ArgoAction) -> Unit) {
    val language = state.language
    VoyageCard {
        VoyageDetail(
            language.t(
                "连接远程节点执行任务、审批与签收。离线轻演示仅提供基础对话。",
                "Connect to a remote node for tasks, approvals and sign-off. Offline demo supports basic chat only.",
            ),
        )
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RuntimeModeChip(
                language.t("离线轻演示", "Offline demo"),
                state.runtimeMode == RuntimeMode.Embedded,
            ) { onAction(ArgoAction.SelectRuntimeMode(RuntimeMode.Embedded)) }
            RuntimeModeChip(
                language.t("远程 DSH 网关", "Remote gateway"),
                state.runtimeMode == RuntimeMode.RemoteGateway,
            ) { onAction(ArgoAction.SelectRuntimeMode(RuntimeMode.RemoteGateway)) }
        }
        when (state.runtimeMode) {
            RuntimeMode.Embedded -> EmbeddedRuntimeSettings(state, onAction)
            RuntimeMode.RemoteGateway -> RemoteGatewaySettings(state, onAction)
        }
    }
}

@Composable
private fun RuntimeModeChip(label: String, selected: Boolean, onClick: () -> Unit) {
    FilterChip(selected = selected, onClick = onClick, label = { Text(label) }, shape = RoundedCornerShape(10.dp))
}

@Composable
private fun RemoteGatewaySettings(state: ArgoUiState, onAction: (ArgoAction) -> Unit) {
    val language = state.language
    val focus = LocalFocusManager.current
    val address = language.t("运行时地址", "Runtime URL")
    VoyageDetail(
        language.t(
            "连接本机或企业 DSH 运行时执行对话与签收；外部地址请使用 HTTPS。",
            "Connect to a local or enterprise DSH runtime for execution and sign-off. Use HTTPS for remote hosts.",
        ),
    )
    OutlinedTextField(
        state.runtimeEndpoint,
        onValueChange = { onAction(ArgoAction.EditEndpoint(it)) },
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = address },
        label = { Text(address) },
        placeholder = { Text("http://10.0.2.2:4310") },
        singleLine = true,
        shape = RoundedCornerShape(10.dp),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Done),
    )
    var token by remember(state.runtimeEndpoint) { mutableStateOf("") }
    OutlinedTextField(
        token, onValueChange = { token = it }, modifier = Modifier.fillMaxWidth(),
        label = { Text("Bearer token") }, singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(),
    )
    Button(
        onClick = {
            focus.clearFocus()
            onAction(ArgoAction.ConnectNode(token.trim()))
            token = ""
        },
        enabled = state.runtimeEndpoint.isNotBlank() && state.runtimeHealth != RuntimeHealth.Checking,
        shape = RoundedCornerShape(10.dp),
    ) { Text(language.t("连接并安全保存", "Connect and save securely")) }
    RuntimeNoticeBanner(state.runtimeHealth, language)
    ApprovalAlertSetting(language)
    if (state.runtimeConnected) {
        var choice by remember(state.runtimeEndpoint) { mutableStateOf<com.futurefantasy.argo.data.NodeBundle?>(null) }
        TextButton(onClick = { onAction(ArgoAction.Catalog()) }) {
            Text(language.t("刷新 DSH 插件目录", "Refresh DSH plugins"))
        }
        if (state.catalogFailed) VoyageDetail(language.t("插件操作未确认，请检查节点支持情况。", "Check node plugin support."))
        state.bundles.forEach { bundle ->
            TextButton(onClick = { choice = bundle }) { Text(bundle.name) }
        }
        choice?.let { bundle ->
            AlertDialog(
                onDismissRequest = { choice = null },
                title = { Text(bundle.name) },
                text = { Text(language.t("插件拥有节点进程的权限。", "Plugins run with host privileges.")) },
                dismissButton = { TextButton(onClick = { choice = null }) { Text(language.t("取消", "Cancel")) } },
                confirmButton = {
                    TextButton(onClick = { choice = null; onAction(ArgoAction.Catalog(bundle)) }) {
                        Text(if (bundle.installed) language.t("卸载", "Remove") else language.t("安装", "Install"))
                    }
                },
            )
        }
    }
}

@Composable
private fun RuntimeNoticeBanner(health: RuntimeHealth, language: AppLanguage) {
    val (message, color) = when (health) {
        RuntimeHealth.Unchecked -> return
        RuntimeHealth.Checking -> language.t("正在检测…", "Checking…") to MusePalette.secondary
        RuntimeHealth.Connected -> language.t("上次连接检测成功", "Last check succeeded") to MusePalette.good
        RuntimeHealth.Unavailable -> language.t(
            "无法连接，请检查地址和服务状态。",
            "Connection failed. Check the address and service status.",
        ) to MaterialTheme.colorScheme.error
    }
    Text(
        message, Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        color = color, fontSize = 13.sp, lineHeight = 18.sp,
    )
}

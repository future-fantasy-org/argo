package com.futurefantasy.argo.ui.main

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.futurefantasy.argo.data.ArgoEnterpriseStore
import com.futurefantasy.argo.data.ArgoUiState

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainScreen(
    modifier: Modifier = Modifier,
    store: ArgoEnterpriseStore = remember { ArgoEnterpriseStore(seed = false) },
) {
    val state by store.state.collectAsState()
    var selectedTab by remember { mutableIntStateOf(0) }
    var showChart by remember { mutableStateOf(false) }

    val tabs = listOf("工作台", "资料库", "自动化", "平台连接", "设置")

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(tabs[selectedTab], style = MaterialTheme.typography.titleMedium)
                        Text(
                            "${state.isolationNotice} · ${state.activeOrg.name} / ${state.activeSpace.name}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                },
                actions = {
                    if (selectedTab == 0) {
                        TextButton(onClick = { showChart = true }) {
                            Text("航海图")
                        }
                    }
                },
            )
        },
        bottomBar = {
            NavigationBar {
                tabs.forEachIndexed { idx, label ->
                    NavigationBarItem(
                        selected = selectedTab == idx,
                        onClick = { selectedTab = idx },
                        icon = { Text(label.take(1)) },
                        label = { Text(label, maxLines = 1) },
                    )
                }
            }
        },
    ) { innerPadding ->
        Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
            when (selectedTab) {
                0 -> WorkbenchPane(state = state, onSend = { store.createAgentRun(it) })
                1 -> LibraryPane(state = state)
                2 -> AutomationsPane(state = state)
                3 -> PlatformsPane(state = state)
                else -> SettingsPane(state = state, store = store)
            }
        }
    }

    if (showChart) {
        ModalBottomSheet(onDismissRequest = { showChart = false }) {
            NauticalChartSheet(state = state, store = store, onDismiss = { showChart = false })
        }
    }
}

@Composable
private fun WorkbenchPane(state: ArgoUiState, onSend: (String) -> Unit) {
    var prompt by remember { mutableStateOf("") }
    Column(modifier = Modifier.fillMaxSize().padding(12.dp)) {
        if (state.scopedRuns.isEmpty()) {
            Box(modifier = Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                Text(
                    "Argo 企业助手已就绪。直接输入目标发起运行（无需先建事项）；点右上角“航海图”管理目标与企业建议。",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        } else {
            LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(state.scopedRuns, key = { it.id }) { run ->
                    ElevatedCard(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(run.title, style = MaterialTheme.typography.titleSmall)
                            Text(run.responseText, style = MaterialTheme.typography.bodySmall)
                            Text("${run.id} · ${run.stage}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            OutlinedTextField(
                value = prompt,
                onValueChange = { prompt = it },
                modifier = Modifier.weight(1f),
                placeholder = { Text("输入工作目标…") },
                singleLine = true,
            )
            Button(
                onClick = {
                    if (prompt.isNotBlank()) {
                        onSend(prompt)
                        prompt = ""
                    }
                },
                enabled = prompt.isNotBlank(),
            ) {
                Text("发送")
            }
        }
    }
}

@Composable
private fun NauticalChartSheet(state: ArgoUiState, store: ArgoEnterpriseStore, onDismiss: () -> Unit) {
    var chartTab by remember { mutableIntStateOf(0) }
    var newGoalTitle by remember { mutableStateOf("") }
    var newGoalDesc by remember { mutableStateOf("") }
    val chartTabs = listOf("目标", "企业建议", "审批", "身份记忆")

    Column(modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
        Text("航海图 · ${state.activeOrg.name} / ${state.activeSpace.name}", style = MaterialTheme.typography.titleMedium)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            chartTabs.forEachIndexed { idx, label ->
                FilterChip(selected = chartTab == idx, onClick = { chartTab = idx }, label = { Text(label) })
            }
        }
        Spacer(Modifier.height(10.dp))

        when (chartTab) {
            0 -> {
                OutlinedTextField(value = newGoalTitle, onValueChange = { newGoalTitle = it }, label = { Text("新目标标题（无需事项）") }, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(6.dp))
                OutlinedTextField(value = newGoalDesc, onValueChange = { newGoalDesc = it }, label = { Text("目标说明") }, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(6.dp))
                Button(
                    onClick = {
                        store.createGoal(newGoalTitle, newGoalDesc, docIds = state.authorizedDocs.map { it.id })
                        newGoalTitle = ""
                        newGoalDesc = ""
                    },
                    enabled = newGoalTitle.isNotBlank(),
                ) { Text("创建目标") }
                Spacer(Modifier.height(10.dp))
                if (state.scopedGoals.isEmpty()) {
                    Text("当前空间尚无目标。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    LazyColumn(modifier = Modifier.heightIn(max = 320.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(state.scopedGoals, key = { it.id }) { goal ->
                            val (_, hidden) = state.visibleLinkedDocs(goal)
                            OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text("${goal.title} (${goal.status})", style = MaterialTheme.typography.titleSmall)
                                    if (goal.description.isNotEmpty()) Text(goal.description, style = MaterialTheme.typography.bodySmall)
                                    if (hidden > 0) Text("已隐藏 $hidden 份无权资料", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.error)
                                    TextButton(onClick = { store.updateGoalStatus(goal.id, if (goal.status == "completed") "active" else "completed") }) {
                                        Text(if (goal.status == "completed") "重新激活" else "标记完成")
                                    }
                                }
                            }
                        }
                    }
                }
            }
            1 -> {
                Button(onClick = { store.generateSourcedIdeasLocally() }) { Text("基于授权来源生成企业建议") }
                Spacer(Modifier.height(8.dp))
                state.reviewingIdea?.let { reviewing ->
                    ElevatedCard(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("审阅采纳草稿（确认前零执行）：${reviewing.title}", style = MaterialTheme.typography.labelLarge)
                            OutlinedTextField(
                                value = state.reviewingDraftPrompt,
                                onValueChange = { store.updateReviewingDraftPrompt(it) },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(onClick = { store.cancelIdeaDraft() }) { Text("取消") }
                                Button(onClick = { store.confirmIdeaDraft(); onDismiss() }) { Text("确认并执行") }
                            }
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                }
                if (state.scopedIdeas.isEmpty()) {
                    Text("暂无有来源的企业建议，无依据不造卡片。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    LazyColumn(modifier = Modifier.heightIn(max = 300.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(state.scopedIdeas, key = { it.id }) { idea ->
                            OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(idea.title, style = MaterialTheme.typography.titleSmall)
                                    Text(idea.summary, style = MaterialTheme.typography.bodySmall)
                                    Text("理由：${idea.rationale}", style = MaterialTheme.typography.labelSmall)
                                    Text(idea.sources.joinToString(" · ") { "[${it.kind}] ${it.label}" }, style = MaterialTheme.typography.labelSmall)
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        TextButton(onClick = { store.toggleIdeaLike(idea.id) }) { Text(if (idea.liked) "♥ 已赞" else "♡ 赞") }
                                        Button(onClick = { store.openIdeaDraft(idea.id) }) { Text("采纳为草稿") }
                                        TextButton(onClick = { store.setIdeaFeedback(idea.id, "not_interested") }) { Text("不感兴趣") }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            2 -> {
                if (state.scopedApprovals.isEmpty()) {
                    Text("当前空间尚无审批记录。", color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
                    LazyColumn(modifier = Modifier.heightIn(max = 320.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(state.scopedApprovals, key = { it.id }) { ap ->
                            OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(10.dp)) {
                                    Text("${ap.action} · ${ap.target}", style = MaterialTheme.typography.titleSmall)
                                    Text("${ap.purpose} (${ap.scope})", style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                    }
                }
            }
            else -> {
                Text("组织/空间规范（按空间隔离）", style = MaterialTheme.typography.labelLarge)
                Text(state.currentOrgSoul, style = MaterialTheme.typography.bodySmall)
                Spacer(Modifier.height(10.dp))
                Text("个人私有记忆（仅本人可见，不汇总进建议）", style = MaterialTheme.typography.labelLarge)
                Text(state.currentPersonalMemory.ifEmpty { "（空）" }, style = MaterialTheme.typography.bodySmall)
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
private fun LibraryPane(state: ArgoUiState) {
    LazyColumn(modifier = Modifier.fillMaxSize().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        items(state.authorizedDocs, key = { it.id }) { doc ->
            ElevatedCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("${doc.name} · v${doc.version}", style = MaterialTheme.typography.titleSmall)
                    Text(doc.body, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

@Composable
private fun AutomationsPane(state: ArgoUiState) {
    LazyColumn(modifier = Modifier.fillMaxSize().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        items(state.scopedAutomations, key = { it.id }) { task ->
            ElevatedCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(task.title, style = MaterialTheme.typography.titleSmall)
                    Text("${task.cadence} · ${task.sourceSummary}", style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

@Composable
private fun PlatformsPane(state: ArgoUiState) {
    LazyColumn(modifier = Modifier.fillMaxSize().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            Text(
                "本地只读演示快照（未连接真实外部服务）",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        items(state.scopedPlatforms, key = { it.id }) { p ->
            ElevatedCard(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column {
                        Text(p.nameZh, style = MaterialTheme.typography.titleSmall)
                        Text(p.scopeZh, style = MaterialTheme.typography.bodySmall)
                    }
                    Text(if (p.enabled) "快照就绪" else "未启用", style = MaterialTheme.typography.labelSmall)
                }
            }
        }
    }
}

@Composable
private fun SettingsPane(state: ArgoUiState, store: ArgoEnterpriseStore) {
    Column(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(state.isolationNotice, style = MaterialTheme.typography.labelLarge)
        Text("组织切换", style = MaterialTheme.typography.titleSmall)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            state.organizations.forEach { org ->
                FilterChip(selected = state.activeOrgId == org.id, onClick = { store.switchOrganization(org.id) }, label = { Text(org.name) })
            }
        }
        Text("演示身份切换", style = MaterialTheme.typography.titleSmall)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            state.people.forEach { p ->
                FilterChip(selected = state.currentUserId == p.id, onClick = { store.switchUser(p.id) }, label = { Text(p.name) })
            }
        }
        OutlinedTextField(
            value = state.runtimeEndpoint,
            onValueChange = { store.setRuntimeEndpoint(it) },
            label = { Text("DSH 运行时地址") },
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

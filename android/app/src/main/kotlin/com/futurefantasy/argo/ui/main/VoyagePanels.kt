package com.futurefantasy.argo.ui.main

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.futurefantasy.argo.data.ArgoAction
import com.futurefantasy.argo.data.ArgoUiState
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.EnterpriseGoal
import com.futurefantasy.argo.ui.theme.MusePalette

internal fun LazyListScope.goalsPanel(state: ArgoUiState, onAction: (ArgoAction) -> Unit, onDismiss: () -> Unit) {
    val language = state.language
    val goals = state.scopedGoals
    item {
        var title by rememberSaveable { mutableStateOf("") }
        var description by rememberSaveable { mutableStateOf("") }
        val focus = LocalFocusManager.current
        VoyageHeading(language.t("新建目标（无需事项）", "New Goal"))
        VoyageCard {
            if (state.linkRunId != null) {
                VoyageDetail(language.t("新建目标或选择下方目标，关联本次对话。", "Create or choose a goal to link this turn."))
            }
            VoyageInput(title, { title = it }, language.t("目标标题…", "Goal title…"))
            VoyageInput(description, { description = it }, language.t("说明与衡量口径…", "Description…"))
            VoyageButton(language.t("创建目标", "Create Goal"), enabled = title.isNotBlank(), primary = true) {
                onAction(ArgoAction.CreateGoal(title, description))
                focus.clearFocus()
                title = ""
                description = ""
                if (state.linkRunId != null) onDismiss()
            }
        }
        VoyageHeading(language.t("当前空间目标", "Workspace Goals"))
    }
    if (goals.isEmpty()) {
        item { VoyageCard { VoyageDetail(language.t("当前空间尚无目标。", "No goals yet.")) } }
    }
    items(goals, key = { it.id }) { goal ->
        GoalCard(goal, state, onAction, onDismiss)
    }
}

@Composable
private fun GoalCard(
    goal: EnterpriseGoal,
    state: ArgoUiState,
    onAction: (ArgoAction) -> Unit,
    onDismiss: () -> Unit,
) {
    val language = state.language
    val hidden = state.visibleLinkedDocs(goal).second
    var subGoal by rememberSaveable { mutableStateOf("") }
    val focus = LocalFocusManager.current
    VoyageCard {
        VoyageTitle(goal.title, goal.statusLabel(language))
        if (goal.description.isNotEmpty()) VoyageDetail(goal.description)
        if (state.linkRunId != null && state.linkRunId in goal.linkedRunIds) {
            Text(language.t("已关联此对话", "Linked to this turn"), color = MusePalette.good, fontSize = 12.sp)
        }
        if (hidden > 0) {
            Text(
                language.t("已隐藏 ${hidden} 份无权资料", "$hidden restricted doc(s) hidden"),
                fontSize = 12.sp, lineHeight = 17.sp, color = Color(0xFFA25906),
            )
        }
        goal.subGoals.forEach { sub ->
            Row(
                Modifier.fillMaxWidth().heightIn(min = 44.dp).toggleable(sub.done, role = Role.Checkbox) {
                    onAction(ArgoAction.ToggleSubGoal(goal.id, sub.id))
                },
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Checkbox(sub.done, onCheckedChange = null, colors = CheckboxDefaults.colors(checkedColor = MusePalette.deepSea))
                Text(sub.title, fontSize = 14.sp, color = MusePalette.ink)
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            val hint = language.t("添加子目标…", "Add sub-goal…")
            VoyageInput(subGoal, { subGoal = it }, hint, Modifier.weight(1f))
            IconButton(
                enabled = subGoal.isNotBlank(),
                modifier = Modifier.semantics { contentDescription = language.t("添加子目标", "Add sub-goal") },
                onClick = {
                    onAction(ArgoAction.AddSubGoal(goal.id, subGoal))
                    focus.clearFocus()
                    subGoal = ""
                },
            ) {
                MuseIcon(Glyph.Plus, 16.dp, if (subGoal.isBlank()) MusePalette.muted else MusePalette.deepSea)
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            VoyageButton(if (goal.completed) language.t("重新激活", "Reopen") else language.t("标记完成", "Complete")) {
                onAction(ArgoAction.ToggleGoal(goal.id))
            }
            if (state.canLinkGoal(goal)) {
                VoyageButton(language.t("关联此目标", "Link to this goal"), primary = true) {
                    onAction(ArgoAction.LinkGoal(goal.id))
                    onDismiss()
                }
            }
        }
    }
}

internal fun LazyListScope.ideasPanel(state: ArgoUiState, onAction: (ArgoAction) -> Unit, onDismiss: () -> Unit) {
    val language = state.language
    val ideas = state.scopedIdeas
    item {
        Box(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
            VoyageButton(language.t("基于授权来源生成企业建议", "Generate Sourced Ideas")) {
                onAction(ArgoAction.GenerateIdeas)
            }
        }
        state.reviewingIdea?.let { ProposalDraftCard(it.title, state, onAction, onDismiss) }
        VoyageHeading(language.t("有来源企业建议（无 Feed）", "Sourced Ideas"))
    }
    if (ideas.isEmpty()) {
        item { VoyageCard { VoyageDetail(language.t("暂无有来源的企业建议，无依据不造卡片。", "No sourced ideas yet.")) } }
    }
    items(ideas, key = { it.id }) { idea ->
        VoyageCard {
            VoyageTitle(idea.title)
            VoyageDetail(idea.summary)
            VoyageDetail(language.t("理由：${idea.rationale}", "Rationale: ${idea.rationale}"))
            VoyageDetail(idea.sources.joinToString(" · ") { "[${it.kind}] ${it.label}" })
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Box(
                    Modifier.size(48.dp).toggleable(idea.liked, role = Role.Checkbox) { onAction(ArgoAction.LikeIdea(idea.id)) }
                        .semantics { contentDescription = language.t("喜欢", "Like") },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(if (idea.liked) "♥" else "♡", fontSize = 20.sp, color = MusePalette.deepSea)
                }
                VoyageButton(language.t("采纳为草稿", "Adopt Draft"), primary = true) {
                    onAction(ArgoAction.OpenDraft(idea.id))
                }
                VoyageButton(language.t("不感兴趣", "Dismiss")) { onAction(ArgoAction.DismissIdea(idea.id)) }
            }
        }
    }
}

@Composable
private fun ProposalDraftCard(title: String, state: ArgoUiState, onAction: (ArgoAction) -> Unit, onDismiss: () -> Unit) {
    val language = state.language
    VoyageHeading(language.t("审阅采纳草稿（确认前零执行）", "Review Draft (No Auto-Exec)"))
    VoyageCard {
        VoyageTitle(title)
        VoyageInput(
            state.reviewingDraftPrompt,
            { onAction(ArgoAction.EditDraft(it)) },
            language.t("编辑草稿", "Edit draft"),
            lines = 3,
        )
        EditorActions(
            language,
            confirmLabel = language.t("确认并执行", "Confirm & Run"),
            enabled = state.reviewingDraftPrompt.isNotBlank(),
            onCancel = { onAction(ArgoAction.CancelDraft) },
        ) {
            onAction(ArgoAction.ConfirmDraft)
            onDismiss()
        }
    }
}

@Composable
internal fun IdentityPanel(state: ArgoUiState, onAction: (ArgoAction) -> Unit) {
    val language = state.language
    var soul by rememberSaveable { mutableStateOf<String?>(null) }
    var memory by rememberSaveable { mutableStateOf<String?>(null) }
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            IdentityCard(
                language.t("组织/空间规范", "ORG SOUL"), state.activeSpace.name, language,
                listOf(MusePalette.deepSea, Color(0xFF1C3B59)),
            ) { if (soul == null) soul = state.currentOrgSoul }
            IdentityCard(
                language.t("个人私有记忆", "MEMORY"),
                language.t("${state.currentUser.name} · 私有", "${state.currentUser.name} · Private"), language,
                listOf(Color(0xFF0D2942), Color(0xFF174F63)),
            ) { if (memory == null) memory = state.currentPersonalMemory }
        }
        VoyageDetail(
            language.t(
                "点击卡片可直接编辑保存。个人记忆仅本人可见，不会自动汇总到企业建议中。",
                "Tap a card to edit. Personal memory is private and never auto-aggregated into Ideas.",
            ),
        )
        soul?.let { draft ->
            IdentityEditor(language, language.t("编辑组织/空间规范", "Edit workspace guidelines"), draft, { soul = it }) {
                onAction(ArgoAction.SaveOrgSoul(draft))
            }
        }
        memory?.let { draft ->
            IdentityEditor(language, language.t("编辑个人私有记忆", "Edit private memory"), draft, { memory = it }) {
                onAction(ArgoAction.SaveMemory(draft))
            }
        }
    }
}

@Composable
private fun RowScope.IdentityCard(
    title: String,
    subtitle: String,
    language: AppLanguage,
    colors: List<Color>,
    onClick: () -> Unit,
) {
    Column(
        Modifier.weight(1f).fillMaxHeight().heightIn(min = 132.dp).clip(RoundedCornerShape(14.dp))
            .background(Brush.linearGradient(colors)).clickable(role = Role.Button, onClick = onClick).padding(12.dp),
    ) {
        Text(title, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = Color.White)
        Text(subtitle, fontSize = 11.sp, color = MusePalette.cyan)
        Spacer(Modifier.weight(1f))
        Text(language.t("点击编辑", "Tap to edit"), fontSize = 11.sp, color = Color.White.copy(alpha = 0.8f))
    }
}

@Composable
private fun IdentityEditor(
    language: AppLanguage,
    title: String,
    value: String,
    onDraft: (String?) -> Unit,
    save: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        VoyageTitle(title)
        VoyageInput(value, onDraft, title, lines = 4)
        EditorActions(language, language.t("保存", "Save"), onCancel = { onDraft(null) }) {
            save()
            onDraft(null)
        }
    }
}

@Composable
private fun EditorActions(
    language: AppLanguage,
    confirmLabel: String,
    enabled: Boolean = true,
    onCancel: () -> Unit,
    onConfirm: () -> Unit,
) {
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        VoyageButton(language.t("取消", "Cancel"), onClick = onCancel)
        VoyageButton(confirmLabel, enabled = enabled, primary = true, onClick = onConfirm)
    }
}

@Composable
private fun VoyageButton(label: String, enabled: Boolean = true, primary: Boolean = false, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        enabled = enabled,
        colors = ButtonDefaults.buttonColors(
            containerColor = if (primary) MusePalette.deepSea else MusePalette.soft,
            contentColor = if (primary) MusePalette.surface else MusePalette.deepSea,
        ),
        shape = RoundedCornerShape(10.dp),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
    ) {
        Text(label, fontSize = 13.sp, lineHeight = 18.sp)
    }
}

@Composable
private fun VoyageInput(
    value: String,
    onValueChange: (String) -> Unit,
    hint: String,
    modifier: Modifier = Modifier,
    lines: Int = 1,
) {
    val shape = RoundedCornerShape(9.dp)
    BasicTextField(
        value, onValueChange,
        modifier = modifier.fillMaxWidth().background(MusePalette.surface, shape).border(1.dp, MusePalette.line, shape)
            .semantics { contentDescription = hint },
        textStyle = TextStyle(fontSize = 15.sp, lineHeight = 21.sp, color = MusePalette.ink),
        cursorBrush = SolidColor(MusePalette.deepSea),
        singleLine = lines == 1,
        minLines = lines,
        maxLines = if (lines == 1) 1 else 8,
        decorationBox = { editor ->
            Box(Modifier.heightIn(min = 46.dp).padding(10.dp), contentAlignment = Alignment.CenterStart) {
                if (value.isEmpty()) Text(hint, fontSize = 15.sp, lineHeight = 21.sp, color = MusePalette.muted)
                editor()
            }
        },
    )
}

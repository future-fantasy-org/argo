package com.futurefantasy.argo.ui.main

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.futurefantasy.argo.model.AgentRunItem
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.model.EnterpriseDoc
import com.futurefantasy.argo.ui.theme.MusePalette

@Composable
internal fun TurnCard(
    run: AgentRunItem,
    lang: AppLanguage,
    onPreview: () -> Unit,
    onSignOff: () -> Unit,
    onLink: () -> Unit,
) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.align(Alignment.End).padding(start = 52.dp), horizontalAlignment = Alignment.End) {
            Text(
                run.prompt,
                Modifier.background(MusePalette.soft, RoundedCornerShape(20.dp)).padding(horizontal = 15.dp, vertical = 10.dp),
                color = MusePalette.ink, fontSize = 15.sp, lineHeight = 21.sp,
            )
            if (run.attachedDocNames.isNotEmpty()) {
                Text(
                    run.attachedDocNames.joinToString(" · "), Modifier.padding(top = 5.dp),
                    color = MusePalette.muted, fontSize = 11.sp, lineHeight = 15.sp,
                )
            }
        }
        if (run.stepSummary.isNotEmpty()) StepSummaryRow(run.stepSummary, lang)
        SelectionContainer {
            val formattedResponse = remember(run.responseText) { formattedBrief(run.responseText) }
            Text(formattedResponse, fontSize = 15.sp, lineHeight = 22.sp, color = MusePalette.ink)
        }
        if (run.canPreview) ArtifactChip(run, lang, onPreview)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp),
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            if (run.canSignOff) {
                Row(
                    Modifier.paperCard(CircleShape, 0.dp).clickable(role = Role.Button, onClick = onSignOff)
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically,
                ) {
                    MuseIcon(Glyph.Check, 14.dp, MusePalette.deepSea)
                    Text(lang.t("签收完成", "Approve"), color = MusePalette.deepSea, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium)
                }
            } else if (run.projection.signedOff) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    MuseIcon(Glyph.Approved, 15.dp, MusePalette.good)
                    Text(lang.t("已签收", "Approved"), color = MusePalette.good, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                }
            }
            if (run.canLink) {
                Row(
                    Modifier.clip(CircleShape).background(MusePalette.soft).clickable(role = Role.Button, onClick = onLink)
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically,
                ) {
                    MuseIcon(Glyph.Target, 14.dp, MusePalette.secondary)
                    Text(lang.t("关联到目标", "Link to Goal"), color = MusePalette.secondary, fontSize = 12.sp, lineHeight = 16.sp)
                }
            }
        }
    }
}

@Composable
private fun StepSummaryRow(steps: List<String>, lang: AppLanguage) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
            Modifier.clip(CircleShape).background(MusePalette.soft)
                .semantics { stateDescription = if (expanded) lang.t("已展开", "Expanded") else lang.t("已收起", "Collapsed") }
                .clickable(role = Role.Button) { expanded = !expanded }.padding(horizontal = 11.dp, vertical = 7.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            MuseIcon(Glyph.CheckedCircle, 14.dp, MusePalette.good)
            Text(lang.t("已完成 ${steps.size} 项处理", "Completed ${steps.size} steps"), color = MusePalette.secondary,
                fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium)
            MuseIcon(if (expanded) Glyph.Up else Glyph.Down, 11.dp, MusePalette.muted)
        }
        AnimatedVisibility(expanded) {
            Column(Modifier.paperCard(RoundedCornerShape(12.dp), 0.dp).padding(10.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                steps.forEach { step ->
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        MuseIcon(Glyph.Check, 13.dp, MusePalette.good)
                        Text(step, fontSize = 12.sp, lineHeight = 17.sp, color = MusePalette.secondary)
                    }
                }
            }
        }
    }
}

@Composable
private fun ArtifactChip(run: AgentRunItem, lang: AppLanguage, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().paperCard(RoundedCornerShape(14.dp))
            .clickable(role = Role.Button, onClick = onClick).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            run.artifactExt,
            Modifier.background(MusePalette.soft, RoundedCornerShape(7.dp)).padding(horizontal = 7.dp, vertical = 5.dp),
            fontSize = 11.sp, lineHeight = 15.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = MusePalette.deepSea,
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(run.artifactTitle, color = MusePalette.ink, fontSize = 14.sp, lineHeight = 19.sp,
                fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(lang.t("点击预览完整交付文稿", "Tap to preview deliverable"), color = MusePalette.muted, fontSize = 11.sp, lineHeight = 15.sp)
        }
        MuseIcon(Glyph.Right, 13.dp, MusePalette.muted)
    }
}

@Composable
internal fun ArtifactSheet(run: AgentRunItem, onDismiss: () -> Unit) {
    ArgoSheet(run.artifactTitle, onDismiss) {
        val document = remember(run.artifactBody) { formattedBrief(run.artifactBody) }
        SelectionContainer(Modifier.verticalScroll(rememberScrollState()).padding(20.dp)) {
            Text(document, Modifier.testTag("artifact.preview.body"), color = MusePalette.ink, fontSize = 15.sp, lineHeight = 24.sp)
        }
    }
}

// Format Markdown headings, bold (**text**), and inline code (`code`) cleanly without exposing raw syntax.
private fun formattedBrief(body: String) = buildAnnotatedString {
    val emphasis = SpanStyle(color = MusePalette.deepSea, fontWeight = FontWeight.SemiBold)
    val bold = SpanStyle(fontWeight = FontWeight.SemiBold, color = MusePalette.ink)
    val code = SpanStyle(fontFamily = FontFamily.Monospace, background = MusePalette.soft, color = MusePalette.deepSea)
    val inlineToken = Regex("""\*\*(.+?)\*\*|`([^`]+)`""")

    fun appendInline(text: String) {
        var cursor = 0
        for (match in inlineToken.findAll(text)) {
            if (match.range.first > cursor) {
                append(text.substring(cursor, match.range.first))
            }
            val boldText = match.groups[1]?.value
            val codeText = match.groups[2]?.value
            when {
                boldText != null -> withStyle(bold) { append(boldText) }
                codeText != null -> withStyle(code) { append(codeText) }
            }
            cursor = match.range.last + 1
        }
        if (cursor < text.length) append(text.substring(cursor))
    }

    body.replace("\r\n", "\n").lineSequence().forEachIndexed { index, rawLine ->
        if (index > 0) append('\n')
        val line = rawLine.trimEnd()
        when {
            line.startsWith("### ") -> withStyle(emphasis.copy(fontSize = 15.5.sp)) { appendInline(line.drop(4)) }
            line.startsWith("## ") -> withStyle(emphasis.copy(fontSize = 17.sp)) { appendInline(line.drop(3)) }
            line.startsWith("# ") -> withStyle(emphasis.copy(fontSize = 20.sp)) { appendInline(line.drop(2)) }
            else -> appendInline(line)
        }
    }
}

@Composable
internal fun MaterialPickerSheet(
    docs: List<EnterpriseDoc>,
    lang: AppLanguage,
    selected: List<String>,
    onToggle: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    ArgoSheet(lang.t("附加已授权资料", "Attach Authorized Docs"), onDismiss, allowPartial = true) {
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (docs.isEmpty()) item { VoyageDetail(lang.t("当前空间暂无已授权资料。", "No authorized documents in this workspace.")) }
            items(docs, key = { it.id }) { doc ->
                val picked = doc.id in selected
                Row(
                    Modifier.fillMaxWidth().paperCard(RoundedCornerShape(12.dp), 0.dp)
                        .toggleable(picked, role = Role.Checkbox) { onToggle(doc.id) }.padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text("${doc.name} · v${doc.version}", color = MusePalette.ink, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                        Text(doc.body, color = MusePalette.secondary, fontSize = 12.sp, lineHeight = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    MuseIcon(if (picked) Glyph.CheckedCircle else Glyph.Circle, 20.dp,
                        if (picked) MusePalette.deepSea else MusePalette.muted)
                }
            }
        }
    }
}

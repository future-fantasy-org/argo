package com.futurefantasy.argo.ui.main

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.futurefantasy.argo.data.ArgoAction
import com.futurefantasy.argo.data.ArgoUiState
import com.futurefantasy.argo.data.EmbeddedRuntimeState
import com.futurefantasy.argo.data.EmbeddedRuntimeStatus
import com.futurefantasy.argo.data.RuntimeMode
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.runtime.ProviderTestView
import com.futurefantasy.argo.ui.theme.MusePalette

private const val BASE_URL_FIELD = "Base URL"

/**
 * BYOK setup for the on-device DSH runtime: kernel status plus the model's Base URL, model and
 * API Key. The key is shown masked and saved only to the Keystore-backed secret store.
 */
@Composable
internal fun EmbeddedRuntimeSettings(state: ArgoUiState, onAction: (ArgoAction) -> Unit) {
    val language = state.language
    val embedded = state.embedded
    val provider = embedded.provider
    val focus = LocalFocusManager.current
    // `remember`, never `rememberSaveable`: a typed key must not reach saved instance state.
    var baseUrl by remember(provider.baseUrl) { mutableStateOf(provider.baseUrl) }
    var model by remember(provider.model) { mutableStateOf(provider.model) }
    var apiKey by remember(provider.apiKeyMasked) { mutableStateOf("") }
    val modelLabel = language.t("模型", "Model")
    val keyLabel = if (provider.apiKeySet) {
        language.t(
            "API Key（已保存 ${provider.apiKeyMasked}，留空保持不变）",
            "API Key (saved ${provider.apiKeyMasked}; leave blank to keep)",
        )
    } else "API Key"

    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        EmbeddedStatusRow(embedded, language) { onAction(ArgoAction.SelectRuntimeMode(RuntimeMode.Embedded)) }
        VoyageDetail(
            language.t(
                "任务由本机内置的 DSH 运行时执行，只需填写模型的 Base URL 与 API Key；密钥经系统 Keystore 加密保存。",
                "Runs execute in the DSH runtime built into this app. Enter the model Base URL and API Key; the key is stored encrypted with the system Keystore.",
            ),
        )
        OutlinedTextField(
            value = baseUrl,
            onValueChange = { baseUrl = it },
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = BASE_URL_FIELD },
            label = { Text(BASE_URL_FIELD) },
            placeholder = { Text("https://api.deepseek.com/anthropic") },
            singleLine = true,
            shape = RoundedCornerShape(10.dp),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next),
        )
        OutlinedTextField(
            value = model,
            onValueChange = { model = it },
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = modelLabel },
            label = { Text(modelLabel) },
            placeholder = { Text("deepseek-chat") },
            singleLine = true,
            shape = RoundedCornerShape(10.dp),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next),
        )
        OutlinedTextField(
            value = apiKey,
            onValueChange = { apiKey = it },
            modifier = Modifier.fillMaxWidth().semantics { contentDescription = keyLabel },
            label = { Text(keyLabel) },
            singleLine = true,
            shape = RoundedCornerShape(10.dp),
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
        )
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
                onClick = {
                    focus.clearFocus()
                    onAction(ArgoAction.SaveProviderConfig(baseUrl, model, apiKey))
                },
                enabled = baseUrl.isNotBlank() && embedded.status != EmbeddedRuntimeStatus.Booting && !embedded.saving,
                shape = RoundedCornerShape(10.dp),
            ) { Text(if (embedded.saving) language.t("正在保存…", "Saving…") else language.t("保存", "Save")) }
            OutlinedButton(
                onClick = {
                    focus.clearFocus()
                    onAction(ArgoAction.TestProviderConfig)
                },
                enabled = provider.configured && !embedded.testing && !embedded.saving,
                shape = RoundedCornerShape(10.dp),
            ) {
                Text(
                    if (embedded.testing) language.t("正在测试…", "Testing…")
                    else language.t("测试连接", "Test connection"),
                )
            }
        }
        embedded.error?.let { Notice(it, MaterialTheme.colorScheme.error) }
        embedded.test?.let {
            Notice(
                providerTestMessage(it, language),
                if (it.ok) MusePalette.good else MaterialTheme.colorScheme.error,
            )
        }
    }
}

@Composable
private fun EmbeddedStatusRow(embedded: EmbeddedRuntimeState, language: AppLanguage, onRetry: () -> Unit) {
    val (message, color) = when (embedded.status) {
        EmbeddedRuntimeStatus.Booting ->
            language.t("正在启动端内运行时…", "Starting the on-device runtime…") to MusePalette.secondary
        EmbeddedRuntimeStatus.Ready ->
            language.t(
                "端内运行时就绪 · 内核 ${embedded.kernelVersion}",
                "On-device runtime ready · kernel ${embedded.kernelVersion}",
            ) to MusePalette.good
        EmbeddedRuntimeStatus.Unavailable ->
            language.t("端内运行时不可用", "On-device runtime unavailable") to MaterialTheme.colorScheme.error
    }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Spacer(Modifier.size(7.dp).background(color, CircleShape))
        Text(
            message,
            Modifier.padding(start = 7.dp).weight(1f).semantics { liveRegion = LiveRegionMode.Polite },
            color = color, fontSize = 13.sp, lineHeight = 18.sp,
        )
        if (embedded.status == EmbeddedRuntimeStatus.Unavailable) {
            TextButton(onClick = onRetry) { Text(language.t("重试", "Retry")) }
        }
    }
}

@Composable
private fun Notice(message: String, color: Color) {
    Text(
        message, Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        color = color, fontSize = 13.sp, lineHeight = 18.sp,
    )
}

private fun providerTestMessage(test: ProviderTestView, language: AppLanguage): String {
    if (!test.ok) {
        val reason = test.error ?: language.t("未知错误", "unknown error")
        return language.t("连接失败：$reason", "Connection failed: $reason")
    }
    val models = test.models.takeIf { it.isNotEmpty() }?.let { " · " + it.take(4).joinToString(" / ") }.orEmpty()
    return language.t("连接成功 · ${test.latencyMs}ms", "Connected · ${test.latencyMs}ms") + models
}

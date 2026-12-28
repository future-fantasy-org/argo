package com.futurefantasy.argo.ui.main

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.futurefantasy.argo.MainActivity
import com.futurefantasy.argo.model.AppLanguage
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map

private const val CHANNEL = "pending_approval"
private const val NOTICE = 410
private const val ENABLED = "approval_alerts"

private fun Context.canNotify() = Build.VERSION.SDK_INT < 33 ||
    checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

@Composable
internal fun ApprovalAlertSetting(language: AppLanguage) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("remote_node", 0) }
    var enabled by remember { mutableStateOf(prefs.getBoolean(ENABLED, false) && context.canNotify()) }
    var denied by remember { mutableStateOf(false) }
    fun save(value: Boolean) {
        enabled = value
        prefs.edit().putBoolean(ENABLED, value).apply()
        if (!value) context.getSystemService(NotificationManager::class.java).cancel(NOTICE)
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        denied = !it
        save(it)
    }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(language.t("连接期间提醒我审批", "Approval alerts while connected"), Modifier.weight(1f))
        Switch(checked = enabled, onCheckedChange = {
            denied = false
            if (it && Build.VERSION.SDK_INT >= 33 && !context.canNotify()) {
                permission.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else save(it)
        })
    }
    if (denied) Text(language.t("请在系统设置中允许通知。", "Allow notifications in system settings."))
}

/** Pending actions are reviewed inside the authenticated app, never from lock-screen actions. */
@Composable
internal fun ObserveApprovalAlerts(model: MainScreenViewModel) {
    val context = LocalContext.current.applicationContext
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(model, lifecycle) {
        val manager = context.getSystemService(NotificationManager::class.java)
        val prefs = context.getSharedPreferences("remote_node", 0)
        model.uiState.map { it.pendingTools }.distinctUntilChanged().collect { pending ->
            if (pending.isEmpty()) {
                manager.cancel(NOTICE)
                return@collect
            }
            if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) ||
                !prefs.getBoolean(ENABLED, false) || !context.canNotify()) return@collect
            val lang = model.uiState.value.language
            manager.createNotificationChannel(NotificationChannel(
                CHANNEL, lang.t("操作审批", "Approvals"), NotificationManager.IMPORTANCE_DEFAULT,
            ))
            val open = PendingIntent.getActivity(context, 0,
                Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val notice = Notification.Builder(context, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(lang.t("Argo 有待审批的操作", "Argo needs your approval"))
                .setContentText(lang.t("打开应用，核对节点和操作后再决定。", "Open Argo to review the node and action."))
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(open).setAutoCancel(true).setTimeoutAfter(120_000).build()
            try { manager.notify(NOTICE, notice) } catch (_: SecurityException) {
                // Permission may be revoked while the app is in the background.
            }
        }
    }
}

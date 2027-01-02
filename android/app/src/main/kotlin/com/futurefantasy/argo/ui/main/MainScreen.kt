package com.futurefantasy.argo.ui.main

import android.app.Application
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.futurefantasy.argo.data.RemoteNode
import com.futurefantasy.argo.runtime.KeystoreSecretStore
import com.futurefantasy.argo.data.ArgoAction
import com.futurefantasy.argo.data.ArgoUiState
import com.futurefantasy.argo.model.AppLanguage
import com.futurefantasy.argo.runtime.AndroidEmbeddedRuntime
import com.futurefantasy.argo.ui.theme.MusePalette
import kotlinx.coroutines.launch

private val LocalLanguage = staticCompositionLocalOf { AppLanguage.ZH }

@Composable
fun MainScreen(modifier: Modifier = Modifier) {
    // The bundled on-device runtime is process-wide; only this factory wires it into the view model.
    val application = LocalContext.current.applicationContext as Application
    val viewModel: MainScreenViewModel = viewModel(
        factory = viewModelFactory {
            initializer {
                val prefs = application.getSharedPreferences("remote_node", 0)
                val vault = KeystoreSecretStore(application, "argo.node.credentials")
                val node = RemoteNode(
                    read = { vault.get("node.$it") },
                    save = { url, token -> vault.set("node.$url", token) },
                    remember = { prefs.edit().putString("endpoint", it).apply() },
                    lastEndpoint = prefs.getString("endpoint", null).orEmpty(),
                )
                MainScreenViewModel(embedded = AndroidEmbeddedRuntime.api(application), remote = node)
            }
        },
    )
    ObserveApprovalAlerts(viewModel)
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    CompositionLocalProvider(LocalLanguage provides state.language) {
        MobileShell(state, viewModel::dispatch, modifier)
    }
}

@Composable
internal fun MobileShell(state: ArgoUiState, onAction: (ArgoAction) -> Unit, modifier: Modifier = Modifier) {
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val focus = LocalFocusManager.current
    var tool by rememberSaveable {
        mutableStateOf<WorkspaceTool?>(if (state.runtimeEndpoint.isBlank()) WorkspaceTool.Settings else null)
    }
    state.pendingTools.firstOrNull()?.let { request ->
        AlertDialog(
            onDismissRequest = {},
            title = { Text(request.action) },
            text = { Text(listOf(state.runtimeEndpoint, request.session, request.purpose).joinToString("\n")) },
            confirmButton = {
                TextButton(onClick = { onAction(ArgoAction.Decide(request, true)) }) {
                    Text(state.language.t("允许一次", "Allow once"))
                }
            },
            dismissButton = {
                TextButton(onClick = { onAction(ArgoAction.Decide(request, false)) }) {
                    Text(state.language.t("拒绝", "Deny"))
                }
            },
        )
    }
    var voyage by rememberSaveable { mutableStateOf<VoyageTab?>(null) }
    fun closeDrawer() { scope.launch { drawer.close() } }
    fun openDrawer() {
        focus.clearFocus()
        scope.launch { drawer.open() }
    }
    fun openVoyage(tab: VoyageTab) {
        focus.clearFocus()
        voyage = tab
    }

    ModalNavigationDrawer(
        modifier = modifier,
        drawerState = drawer,
        gesturesEnabled = drawer.isOpen,
        scrimColor = Color.Black.copy(alpha = .24f),
        drawerContent = {
            ModalDrawerSheet(
                drawerState = drawer,
                modifier = Modifier.width(288.dp),
                drawerShape = androidx.compose.ui.graphics.RectangleShape,
                drawerContainerColor = MusePalette.surface,
            ) {
                // When closed, also drop the search field's focus and transient query.
                if (drawer.isOpen || drawer.targetValue == DrawerValue.Open || drawer.isAnimationRunning) {
                    ChatListSheet(state, onSelect = {
                        onAction(it)
                        closeDrawer()
                    }, onOpenTool = {
                        closeDrawer()
                        tool = it
                    })
                }
            }
        },
    ) {
        // Keep scroll positions, composer drafts and disclosures per chat, never across identities.
        key(state.activeOrgId, state.activeSpaceId, state.currentUserId) {
            val chatKey = state.activeSideChatId ?: if (state.newSideChat) "new" else "main"
            rememberSaveableStateHolder().SaveableStateProvider(chatKey) {
                WorkbenchScreen(state, onAction, ::openDrawer, ::openVoyage)
            }
        }
    }
    BackHandler(enabled = !state.isMainChat && drawer.isClosed && tool == null && voyage == null) {
        onAction(ArgoAction.MainChat)
    }
    voyage?.let {
        VoyageSheet(state, it, onAction) {
            voyage = null
            onAction(ArgoAction.EndLink)
        }
    }
    tool?.let { WorkspaceSheet(it, state, onAction) { tool = null } }
}

// Prevent unconsumed scroll/fling or BringIntoView deltas from escaping into ModalBottomSheet.
private val AbsorbSheetResidualScroll = object : NestedScrollConnection {
    override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset =
        Offset(0f, available.y)

    override suspend fun onPostFling(consumed: Velocity, available: Velocity): Velocity =
        Velocity(0f, available.y)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ArgoSheet(
    title: String,
    onDismiss: () -> Unit,
    allowPartial: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = !allowPartial)
    val scope = rememberCoroutineScope()
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheet,
        sheetGesturesEnabled = false,
        containerColor = MusePalette.paper,
        scrimColor = Color.Black.copy(alpha = .24f),
        dragHandle = null,
    ) {
        Column(Modifier.fillMaxHeight(.96f).imePadding().nestedScroll(AbsorbSheetResidualScroll)) {
            Surface(color = MusePalette.surface) {
                Box(Modifier.fillMaxWidth().heightIn(min = 56.dp), contentAlignment = Alignment.Center) {
                    Text(
                        title, Modifier.padding(horizontal = 72.dp), color = MusePalette.ink,
                        fontSize = 16.sp, fontWeight = FontWeight.SemiBold,
                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                    TextButton(
                        modifier = Modifier.align(Alignment.CenterEnd).padding(end = 6.dp).testTag("sheet.done"),
                        onClick = { scope.launch { sheet.hide(); if (!sheet.isVisible) onDismiss() } },
                    ) { Text(LocalLanguage.current.t("完成", "Done")) }
                }
            }
            content()
        }
    }
}

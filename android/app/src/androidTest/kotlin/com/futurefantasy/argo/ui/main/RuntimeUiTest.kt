package com.futurefantasy.argo.ui.main

import android.graphics.Bitmap
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.platform.app.InstrumentationRegistry
import com.futurefantasy.argo.MainActivity
import java.io.File
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class RuntimeUiTest {
    @get:Rule val ui = createAndroidComposeRule<MainActivity>()

    private fun screenshotDir(): File {
        val custom = InstrumentationRegistry.getArguments()
            .getString("additionalTestOutputDir")
            ?.takeIf { it.isNotBlank() }
        if (custom != null) {
            val dir = File(custom)
            if ((dir.exists() || dir.mkdirs()) && dir.canWrite()) return dir
        }
        val internalDir = File(ui.activity.filesDir, "acceptance")
        internalDir.mkdirs()
        return internalDir
    }

    private fun capture(name: String) {
        ui.waitForIdle()
        val shot = InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot()
        File(screenshotDir(), "$name.png").outputStream().use {
            check(shot.compress(Bitmap.CompressFormat.PNG, 100, it))
        }
        shot.recycle()
    }

    @Test
    fun chatFirstHomeAndRuntimeDelivery() {
        val endpoint = InstrumentationRegistry.getArguments()
            .getString("runtimeEndpoint")
            ?.takeIf { it.isNotBlank() }
            ?: "http://10.0.2.2:14310"

        // The first launch opens remote setup, later launches can use saved credentials.
        ui.waitUntil(15_000) {
            ui.onAllNodesWithTag("sheet.done").fetchSemanticsNodes().isNotEmpty() ||
                ui.onAllNodesWithContentDescription("打开侧栏").fetchSemanticsNodes().isNotEmpty()
        }
        if (ui.onAllNodesWithTag("sheet.done").fetchSemanticsNodes().isNotEmpty()) {
            ui.onNodeWithText("远程 DSH 网关").performScrollTo().assertIsSelected()
            ui.onNodeWithTag("sheet.done").performClick()
        }
        // 1. Clean home aligned with iOS: only Goals & Ideas starters, no fabricated demo entries.
        ui.onNodeWithContentDescription("打开侧栏").assertIsDisplayed()
        ui.onNodeWithContentDescription("航海图").assertIsDisplayed()
        ui.onNodeWithContentDescription("新建 Side chat").assertIsDisplayed()
        ui.onNodeWithText("查看与管理空间目标（Goals）").assertIsDisplayed()
        ui.onNodeWithText("查看有来源的企业建议（Ideas）").assertIsDisplayed()
        ui.onNodeWithText("核对青屿合同与排期表差异").assertDoesNotExist()
        ui.onNodeWithText("工作台").assertDoesNotExist()
        ui.onNodeWithContentDescription("发送").assertIsNotEnabled()
        capture("home")

        // 2. The offline demo is an explicit fallback.
        ui.onNodeWithContentDescription("打开侧栏").performClick()
        ui.onNodeWithText("设置与空间切换").performClick()
        ui.onNodeWithText("离线轻演示").performScrollTo().performClick()
        ui.waitUntil(30_000) {
            ui.onAllNodesWithText("轻演示就绪", substring = true).fetchSemanticsNodes().isNotEmpty()
        }
        ui.onNodeWithText("轻演示就绪", substring = true).performScrollTo().assertIsDisplayed()
        capture("ondevice")

        // 3. Opt into the remote gateway (default 10.0.2.2:14310) and verify its health probe.
        ui.onNodeWithText("远程 DSH 网关").performScrollTo().performClick()
        ui.onNodeWithContentDescription("运行时地址").performScrollTo().performTextReplacement(endpoint)
        val args = InstrumentationRegistry.getArguments()
        val testToken = args.getString("temporaryNodeToken") ?: java.util.UUID.randomUUID().toString()
        ui.onNodeWithText("Bearer token").performScrollTo().performTextReplacement(testToken)
        ui.onNodeWithText("连接并安全保存").performScrollTo().performClick()
        ui.waitUntil(15_000) {
            ui.onAllNodesWithText("上次连接检测成功").fetchSemanticsNodes().isNotEmpty()
        }
        ui.onNodeWithText("上次连接检测成功").performScrollTo().assertIsDisplayed()
        capture("health")
        ui.onNodeWithTag("sheet.done").performClick()

        // 3. Send real task, poll until deliverable is ready, preview body in modal, and sign off.
        ui.onNodeWithContentDescription("Message Argo…")
            .performTextInput(args.getString("taskPrompt") ?: "Compute 913+246 Save only the number to output/9a.md")
        ui.onNodeWithContentDescription("发送").performClick()

        if (args.getString("requireApproval") == "true") {
            ui.waitUntil(30_000) { ui.onAllNodesWithText("允许一次").fetchSemanticsNodes().isNotEmpty() }
            capture("approval")
            ui.onNodeWithText("允许一次").performClick()
        }
        val preview = "点击预览完整交付文稿"
        ui.waitUntil(90_000) {
            ui.onAllNodesWithText(preview).fetchSemanticsNodes().isNotEmpty()
        }
        capture("delivery")

        ui.onNodeWithText(preview).performClick()
        val bodyNode = ui.onNodeWithTag("artifact.preview.body").assertIsDisplayed()
        val body = bodyNode.fetchSemanticsNode().config[SemanticsProperties.Text].joinToString()
        assertTrue("Expected deliverable modal body to contain 1159, got: $body", body.contains("1159"))
        assertFalse("Deliverable must not be a local demo replay", body.contains("本地演示"))
        capture("preview")

        ui.onNodeWithTag("sheet.done").performClick()
        ui.onNodeWithText("签收完成").performClick()
        ui.waitUntil(15_000) {
            ui.onAllNodesWithText("已签收").fetchSemanticsNodes().isNotEmpty()
        }
        ui.onNodeWithText("已签收").assertIsDisplayed()
        capture("approved")
    }
}

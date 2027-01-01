package com.futurefantasy.argo.ui.main

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import kotlin.math.abs
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test

class VoyageTest {
    @get:Rule val ui = createComposeRule()

    @Before
    fun setup() {
        ui.setSeededReplayContent()
    }

    private fun openTab(name: String) {
        ui.onNodeWithContentDescription("航海图").performClick()
        if (name != "企业建议") ui.onNodeWithText("船舱").performClick()
        ui.onNodeWithText(name).performClick()
    }

    // The workbench and sheet can both have a LazyColumn in the semantics tree.
    private fun inPanel(matcher: SemanticsMatcher): SemanticsNodeInteraction {
        val panel = SemanticsMatcher.keyIsDefined(SemanticsActions.ScrollToIndex) and
            hasAnyDescendant(hasText("船舱"))
        ui.onNode(panel).performScrollToNode(matcher)
        return ui.onNode(matcher and hasAnyAncestor(panel))
    }

    @Test
    fun createGoalCheckSubGoalAndReopen() {
        openTab("目标")
        inPanel(hasText("创建目标")).assertIsNotEnabled()
        inPanel(hasContentDescription("目标标题…")).performTextInput("首版验收")
        inPanel(hasText("创建目标")).performClick()
        inPanel(hasText("首版验收")).assertIsDisplayed()
        inPanel(hasContentDescription("添加子目标…")).performTextInput("核对排期")
        inPanel(hasContentDescription("添加子目标")).performClick()
        inPanel(hasText("核对排期")).assertIsOff().performClick().assertIsOn()
        inPanel(hasText("标记完成")).performClick()
        inPanel(hasText("重新激活")).performClick()
        inPanel(hasText("核对排期")).assertIsOn()
    }

    @Test
    fun cancelIdeaKeepsWorkbenchEmptyThenConfirmRunsEditedDraft() {
        openTab("企业建议")
        inPanel(hasText("基于授权来源生成企业建议")).performClick()
        inPanel(hasText("采纳为草稿")).performClick()
        inPanel(hasContentDescription("编辑草稿")).performTextReplacement("暂不执行")
        inPanel(hasText("取消")).performClick()
        ui.onNodeWithText("完成").performClick()
        ui.onNodeWithText("查看与管理空间目标（Goals）").assertIsDisplayed()
        ui.onNodeWithText("签收完成").assertDoesNotExist()

        openTab("企业建议")
        inPanel(hasText("采纳为草稿")).performClick()
        inPanel(hasContentDescription("编辑草稿")).performTextReplacement("   ")
        inPanel(hasText("确认并执行")).assertIsNotEnabled()
        inPanel(hasContentDescription("编辑草稿")).performTextReplacement("请核对延期说明")
        inPanel(hasText("确认并执行")).performClick()
        ui.onNodeWithText("请核对延期说明").assertIsDisplayed()
        ui.onNodeWithText("签收完成").assertIsDisplayed()
    }

    @Test
    fun memoryEditsCanBeSavedOrCancelledWithoutChangingWorkspaceRules() {
        openTab("身份与记忆")
        inPanel(hasText("个人私有记忆")).performClick()
        val editor = hasContentDescription("编辑个人私有记忆")
        inPanel(editor).performTextReplacement("上午十点提醒我")
        inPanel(hasText("保存")).performClick()
        inPanel(hasText("个人私有记忆")).performClick()
        inPanel(editor).assertTextContains("上午十点提醒我").performTextReplacement("撤销这条修改")
        inPanel(hasText("取消")).performClick()
        ui.onNodeWithText("完成").performClick()

        openTab("身份与记忆")
        inPanel(hasText("个人私有记忆")).performClick()
        inPanel(editor).assertTextContains("上午十点提醒我")
        inPanel(hasText("组织/空间规范")).performClick()
        inPanel(hasContentDescription("编辑组织/空间规范")).assertTextContains("ORG / SPACE SOUL", substring = true)
    }

    @Test
    fun draggingWhileGoalInputsAreFocusedDoesNotShakeSheet() {
        openTab("目标")
        inPanel(hasContentDescription("目标标题…")).performTextInput("好")
        inPanel(hasContentDescription("说明与衡量口径…")).performTextInput("好")
        val baselineTop = ui.onNodeWithText("Argo 助手 · 航海图").fetchSemanticsNode().boundsInRoot.top
        inPanel(hasContentDescription("说明与衡量口径…")).performTouchInput {
            down(center)
            moveBy(Offset(0f, -24f))
            moveBy(Offset(0f, 18f))
            moveBy(Offset(0f, -12f))
            up()
        }
        ui.mainClock.autoAdvance = false
        try {
            repeat(25) { frame ->
                ui.mainClock.advanceTimeByFrame()
                val top = ui.onNodeWithText("Argo 助手 · 航海图").fetchSemanticsNode().boundsInRoot.top
                assertTrue(
                    "Sheet header moved on frame $frame: baseline=$baselineTop actual=$top",
                    abs(top - baselineTop) < 0.5f,
                )
            }
        } finally {
            ui.mainClock.autoAdvance = true
        }
        inPanel(hasContentDescription("目标标题…")).assertTextContains("好")
        inPanel(hasContentDescription("说明与衡量口径…")).assertTextContains("好")
        inPanel(hasText("创建目标")).assertIsEnabled()
    }
}

package com.futurefantasy.argo.ui.main

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import com.futurefantasy.argo.MainActivity
import org.junit.Rule
import org.junit.Test

class MainScreenTest {
    @get:Rule val ui = createAndroidComposeRule<MainActivity>()

    private fun tap(label: String) = ui.onNodeWithContentDescription(label).performClick()
    private fun send(text: String) {
        ui.onNodeWithContentDescription("Message Argo…").performTextInput(text)
        tap("发送")
    }

    @Test
    fun pickRemoveSendReadThenSignOff() {
        ui.onNodeWithContentDescription("发送").assertIsNotEnabled()
        tap("附加授权资料")
        ui.onNodeWithText("项目排期表.xlsx · v5").performClick().assertIsOn()
        ui.onNodeWithText("青屿项目合同节选.pdf · v3").performClick()
        ui.onNodeWithText("完成").performClick()
        tap("移除青屿项目合同节选.pdf")
        send("复核日期")
        ui.onNodeWithText("已完成 2 项处理").performClick()
        ui.onNodeWithText("已阅读授权资料（1 份）").assertIsDisplayed()
        ui.onNodeWithText("复核日期.md").performClick()
        ui.onNodeWithText("核心结论", substring = true).assertTextContains("项目排期表.xlsx v5", substring = true)
        ui.onNodeWithText("完成").performClick()
        ui.onNodeWithText("签收完成").performClick()
        ui.onNodeWithText("已签收").assertIsDisplayed()
        ui.onNodeWithText("签收完成").assertDoesNotExist()
        tap("航海图")
        ui.onNodeWithText("已靠岸完成").assertIsDisplayed()
        ui.onNodeWithText("船舱").performClick()
        ui.onNodeWithText("审批").performClick()
        ui.onNodeWithText("读取授权资料", substring = true).assertIsDisplayed()
    }

    @Test
    fun creatingAGoalFromTheDeliverableLinksThisTurn() {
        ui.onNodeWithText("核对青屿合同与排期表差异").performClick()
        ui.onNodeWithText("关联到目标").performClick()
        ui.onNodeWithContentDescription("目标标题…").performTextInput("交付窗口")
        ui.onNodeWithText("创建目标").performScrollTo().performClick()
        ui.onNodeWithText("关联到目标").performClick()
        ui.onNodeWithText("已关联此对话").performScrollTo().assertIsDisplayed()
        ui.onNodeWithText("关联此目标").assertDoesNotExist()
    }

    @Test
    fun sideChatSearchAndBackToUnsentMainDraft() {
        ui.onNodeWithContentDescription("Message Argo…").performTextInput("主对话草稿")
        tap("新建 Side chat")
        send("验收资料")
        tap("打开侧栏")
        ui.onNodeWithContentDescription("搜索对话…").performTextInput("无匹配项")
        ui.onNodeWithText("未找到匹配的对话").assertIsDisplayed()
        ui.onNodeWithContentDescription("搜索对话…").performTextReplacement("资料")
        ui.onNodeWithText("未找到匹配的对话").assertDoesNotExist()
        ui.onNodeWithText("Main chat").performClick()
        ui.onNodeWithContentDescription("Message Argo…").assertTextContains("主对话草稿")
        ui.onNodeWithText("验收资料.md").assertDoesNotExist()
        tap("打开侧栏")
        ui.onNodeWithText("验收资料").performClick()
        ui.onNodeWithText("验收资料.md").assertIsDisplayed()
    }

    @Test
    fun settingsSwitchContextAndKeepRestrictedMaterialOutOfThePicker() {
        ui.onNodeWithContentDescription("Message Argo…").performTextInput("林澄的草稿")
        tap("打开侧栏")
        ui.onNodeWithText("设置与空间切换").performClick()
        ui.onNodeWithText("空间").performClick()
        ui.onNodeWithText("产品与设计").performClick()
        ui.onNodeWithText("空间").performClick()
        ui.onNodeWithText("青屿项目").performClick()
        ui.onNodeWithText("演示身份").performClick()
        ui.onNodeWithText("陈嘉").performClick()
        ui.onNodeWithText("完成").performClick()
        ui.onNodeWithText("林澄的草稿").assertDoesNotExist()
        ui.onNodeWithText("核对青屿合同与排期表差异").assertDoesNotExist()
        tap("附加授权资料")
        ui.onNodeWithText("青屿项目合同节选.pdf · v3").assertDoesNotExist()
        ui.onNodeWithText("项目排期表.xlsx · v5").assertIsDisplayed()
    }
}

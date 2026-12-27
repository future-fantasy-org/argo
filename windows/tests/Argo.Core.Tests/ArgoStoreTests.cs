using Argo.Core;
using Xunit;

namespace Argo.Core.Tests;

public sealed class ArgoStoreTests
{
    [Fact]
    public void M07_EndToEnd_Revision_Approval_Complete_Archive_Unarchive()
    {
        var store = TestSeedData.CreateSeededStore();
        Assert.Equal("lin", store.CurrentUserId);
        Assert.Contains(store.PendingInboxItems, i => i.WorkId == "M-07" && i.TaskId == "T-2");

        // Reading clears unread badge ONLY, not pending inbox
        store.MarkRoomRead("bot:lin");
        Assert.Equal(0, store.UnreadCount("bot:lin"));
        Assert.Contains(store.PendingInboxItems, i => i.WorkId == "M-07" && i.TaskId == "T-2");

        // Lin confirms revision -> v2 preserving S-02
        var v2 = store.ConfirmRevision("M-07", "T-2", "注明每周同步进展");
        Assert.Equal(2, v2.Version);
        Assert.Equal("S-02", v2.SessionId);
        Assert.Contains("6 月 12 日", v2.Text);
        Assert.Contains("书面确认", v2.Text);

        // Assignee cannot self-approve
        var ex = Assert.Throws<WorkflowException>(() => store.ApproveDeliverable("M-07", "T-2", 2));
        Assert.Equal(WorkflowErrorCode.UnauthorizedAction, ex.Code);

        // Zhou: stale v1 rejected, v2 approved
        store.SwitchUser("zhou");
        var stale = Assert.Throws<WorkflowException>(() => store.ApproveDeliverable("M-07", "T-2", 1));
        Assert.Equal(WorkflowErrorCode.StaleVersion, stale.Code);

        store.ApproveDeliverable("M-07", "T-2", 2);
        Assert.DoesNotContain(store.PendingInboxItems, i => i.WorkId == "M-07" && i.TaskId == "T-2");

        // Lin completes, archives, unarchives (preserving approvals)
        store.SwitchUser("lin");
        store.CompleteWork("M-07");
        Assert.Equal(WorkStatus.Completed, store.Works.First(w => w.Id == "M-07").Status);

        store.ArchiveWork("M-07");
        Assert.Equal(WorkStatus.Archived, store.Works.First(w => w.Id == "M-07").Status);

        store.UnarchiveWork("M-07");
        var restored = store.Works.First(w => w.Id == "M-07");
        Assert.Equal(WorkStatus.Completed, restored.Status);
        Assert.True(restored.AllTasksApproved);
    }

    [Fact]
    public void Reopening_Prerequisite_T1_Marks_T2_NeedsRecheck_And_Blocks_Approval()
    {
        var store = TestSeedData.CreateSeededStore();
        store.ConfirmRevision("M-07", "T-2");
        store.SwitchUser("zhou");
        store.ApproveDeliverable("M-07", "T-2", 2);

        store.SwitchUser("lin");
        store.ReopenTask("M-07", "T-1", "补充第 4.4 条违约金说明");

        var work = store.Works.First(w => w.Id == "M-07");
        var t1 = work.Tasks.First(t => t.Id == "T-1");
        var t2 = work.Tasks.First(t => t.Id == "T-2");
        Assert.Equal(TaskStage.NeedsRevision, t1.Stage);
        Assert.True(t2.NeedsRecheck);
        Assert.Equal(2, t2.LatestVersion?.Version);

        store.SwitchUser("zhou");
        var blocked = Assert.Throws<WorkflowException>(() => store.ApproveDeliverable("M-07", "T-2", 2));
        Assert.Equal(WorkflowErrorCode.PrerequisiteNotApproved, blocked.Code);
    }

    [Fact]
    public void CreateWorkItem_Blocks_SelfReview_And_Isolates_Spaces()
    {
        var store = TestSeedData.CreateSeededStore();
        var ex = Assert.Throws<WorkflowException>(() =>
            store.CreateWorkItem("自审测试", "测试禁止自审", [new DraftTaskInput("T1", "lin", "lin")]));
        Assert.Equal(WorkflowErrorCode.SelfReviewNotAllowed, ex.Code);

        var created = store.CreateWorkItem("季度评审准备", "整理数据并校对摘要", [
            new DraftTaskInput("数据汇总", "lin", "zhou", ["doc-schedule"]),
            new DraftTaskInput("设计校对", "su", "lin")
        ]);
        Assert.Equal(2, created.Tasks.Count);
        Assert.Equal(TaskStage.PendingReview, created.Tasks[0].Stage);
        Assert.Equal(TaskStage.WaitingStart, created.Tasks[1].Stage);

        store.QuickAskDraft = "青屿草稿";
        store.SwitchSpace("yunqi-empty");
        Assert.Equal("", store.QuickAskDraft);
        Assert.Empty(store.SpaceWorks);
    }

    [Fact]
    public void PersonalQA_Cites_Authorized_Docs_Without_Creating_WorkItems()
    {
        var store = TestSeedData.CreateSeededStore();
        var before = store.Works.Count;
        var session = store.AskAssistant("原交付日是哪天？", ["doc-schedule"]);
        Assert.Equal(before, store.Works.Count);
        Assert.Contains("排期表.xlsx v5", session.Turns[^1].Answer);
    }

    [Fact]
    public void HumanizedSteps_HideRawToolNames_HandleInterrupted_AndPreserveTechnicalDetail()
    {
        var legacyBash = new ToolStepCard
        {
            Id = "s1",
            Name = "bash",
            Status = "completed",
            InputPreview = "{\"command\":\"ls -la\"}"
        };
        var zh = legacyBash.DisplayLabel(AppLanguage.Zh);
        Assert.DoesNotContain("bash", zh.ToLowerInvariant());
        Assert.Contains("ls -la", legacyBash.ResolvedTechnicalDetail);

        var interrupted = new ToolStepCard
        {
            Id = "s2",
            Name = "read",
            Status = "interrupted",
            InputPreview = "{\"file_path\":\"MANIFEST.md\"}"
        };
        Assert.Contains("中断", interrupted.DisplayLabel(AppLanguage.Zh));
    }

    [Fact]
    public void AgentProfileState_AndFeedItem_DeserializeCleanly_WithHonestEmptyDefaults()
    {
        var json = """
        {
          "name": "Argo",
          "email": "",
          "inboxEnabled": false,
          "feedInstructions": "Focus on delivery milestones.",
          "feedItems": [
            {
              "id": "feed-1",
              "kind": "idea",
              "category": "项目推进",
              "title": "核对周五定稿窗口",
              "summary": "建议周四前完成内部复核。",
              "suggestedPrompt": "整理周五客户定稿检查清单",
              "liked": false,
              "createdAt": "2026-12-26T00:00:00Z"
            }
          ],
          "soul": { "content": "# SOUL", "updatedAt": "2026-12-26T00:00:00Z" },
          "memory": { "content": "# MEMORY", "updatedAt": "2026-12-26T00:00:00Z" },
          "activities": [],
          "approvals": [],
          "goals": []
        }
        """;
        var profile = System.Text.Json.JsonSerializer.Deserialize<AgentProfileState>(json);
        Assert.NotNull(profile);
        Assert.Equal("", profile!.Email);
        Assert.False(profile.InboxEnabled);
        Assert.Equal("Focus on delivery milestones.", profile.FeedInstructions);
        Assert.Single(profile.FeedItems!);
        Assert.Equal("整理周五客户定稿检查清单", profile.FeedItems![0].EffectivePrompt);
    }

    [Fact]
    public void DefaultStore_StartsCleanWithoutFabricatedDemoData()
    {
        var store = new ArgoStore();
        Assert.Equal("owner", store.CurrentUserId);
        Assert.Equal("local", store.ActiveSpaceId);
        Assert.Single(store.People);
        Assert.Single(store.Spaces);
        Assert.Empty(store.Works);
        Assert.Empty(store.Docs);
        Assert.Empty(store.Messages);
        Assert.Empty(store.Runs);
        Assert.Empty(store.Automations);
    }

    [Fact]
    public void WorkbenchDraftStore_IsolatesDraftsAndAttachmentsPerSession()
    {
        var drafts = new WorkbenchDraftStore();
        drafts.SetDraft("MAIN-1", false, "主会话草稿");
        drafts.ToggleAttachment("MAIN-1", false, "doc-schedule");

        drafts.SetDraft("SIDE-2", false, "侧聊草稿 B");
        drafts.SetDraft(null, true, "新建侧聊草稿");

        Assert.Equal("主会话草稿", drafts.GetDraft("MAIN-1", false));
        Assert.Equal(new[] { "doc-schedule" }, drafts.GetAttachments("MAIN-1", false));
        Assert.Equal("侧聊草稿 B", drafts.GetDraft("SIDE-2", false));
        Assert.Empty(drafts.GetAttachments("SIDE-2", false));
        Assert.Equal("新建侧聊草稿", drafts.GetDraft("MAIN-1", true));

        drafts.ClearDraft("MAIN-1", false);
        Assert.Equal("", drafts.GetDraft("MAIN-1", false));
        Assert.Empty(drafts.GetAttachments("MAIN-1", false));
        Assert.Equal("侧聊草稿 B", drafts.GetDraft("SIDE-2", false));

        // Main chat with null ticketId must NOT collide with New Side chat (__new_side__)
        drafts.SetDraft(null, false, "无ID主会话草稿");
        Assert.Equal("无ID主会话草稿", drafts.GetDraft(null, false));
        Assert.Equal("新建侧聊草稿", drafts.GetDraft(null, true));
    }

    [Fact]
    public void SuperAgentTicket_EmptyStateAndDeliverableFiltering_NeverSurfaceManifest()
    {
        var emptyMain = new SuperAgentTicket
        {
            Id = "MAIN-local",
            ChatKind = "main",
            Prompt = "",
            ResponseText = "",
            Artifacts =
            [
                new WorkspaceArtifact("MANIFEST.md", "MANIFEST.md", 120, "md", true, "2026-12-26T00:00:00Z"),
                new WorkspaceArtifact("docs/ref.md", "ref.md", 200, "md", false, "2026-12-26T00:00:00Z")
            ]
        };

        Assert.True(emptyMain.IsMainChat);
        Assert.False(emptyMain.HasConversationContent);
        Assert.Empty(emptyMain.OutputArtifacts);
        Assert.Null(WorkbenchLayoutHelper.PreferredDeliverable(emptyMain));

        var withOutput = new SuperAgentTicket
        {
            Id = "T-10",
            ChatKind = "side",
            Prompt = "生成周报",
            Artifacts =
            [
                new WorkspaceArtifact("MANIFEST.md", "MANIFEST.md", 120, "md", true, "2026-12-26T00:00:00Z"),
                new WorkspaceArtifact("output/report.md", "report.md", 450, "md", true, "2026-12-26T00:00:00Z")
            ]
        };

        Assert.False(withOutput.IsMainChat);
        Assert.True(withOutput.HasConversationContent);
        Assert.Single(withOutput.OutputArtifacts);
        Assert.Equal("output/report.md", WorkbenchLayoutHelper.PreferredDeliverable(withOutput)?.Path);
    }

    [Fact]
    public void WorkbenchLayoutHelper_ContractsChatListOnTightDesktopWidthsWhenRightPaneOpen()
    {
        // 1280px window - 220px sidebar = 1060px content width
        var compactNoDrawer = WorkbenchLayoutHelper.ComputePaneMetrics(1060, userShowChatList: true, showRightPane: false, isInspector: false);
        Assert.True(compactNoDrawer.EffectiveShowChatList);

        var compactWithCanvas = WorkbenchLayoutHelper.ComputePaneMetrics(1060, userShowChatList: true, showRightPane: true, isInspector: false);
        Assert.False(compactWithCanvas.EffectiveShowChatList);

        // 1440px window - 232px sidebar = 1208px content width with inspector
        var wideWithInspector = WorkbenchLayoutHelper.ComputePaneMetrics(1208, userShowChatList: true, showRightPane: true, isInspector: true);
        Assert.True(wideWithInspector.EffectiveShowChatList);
        Assert.Equal(224, wideWithInspector.ChatListWidth);
    }
}

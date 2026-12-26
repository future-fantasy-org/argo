using Argo.Core;
using Xunit;

namespace Argo.Core.Tests;

public sealed class ArgoStoreTests
{
    [Fact]
    public void M07_EndToEnd_Revision_Approval_Complete_Archive_Unarchive()
    {
        var store = new ArgoStore(seed: true);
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
        var store = new ArgoStore(seed: true);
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
        var store = new ArgoStore(seed: true);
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
        var store = new ArgoStore(seed: true);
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
}

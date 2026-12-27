using Argo.Core;

namespace Argo.Core.Tests;

/// <summary>
/// Test-only multi-user workspace fixture for Argo.Core.Tests.
/// Kept strictly outside production assemblies (Argo.Core / Argo.Windows).
/// </summary>
internal static class TestSeedData
{
    public static ArgoStore CreateSeededStore()
    {
        var now = DateTimeOffset.Now;
        var people = new List<Person>
        {
            new("lin", "林澄", "项目经理", "Project manager", "项目组", "Projects", IsAdmin: true),
            new("zhou", "周宁", "交付负责人", "Delivery lead", "项目组", "Projects"),
            new("chen", "陈嘉", "产品经理", "Product manager", "产品部", "Product"),
            new("su", "苏晴", "产品设计师", "Product designer", "设计部", "Design"),
            new("xu", "许安", "技术负责人", "Engineering lead", "研发部", "Engineering")
        };

        var spaces = new List<WorkspaceSpace>
        {
            new()
            {
                Id = "qingyu",
                OrgId = "yuanfan",
                OrgName = "测试企业A",
                Name = "项目空间A",
                AdminId = "lin",
                MemberIds = ["lin", "zhou", "chen", "su", "xu"]
            },
            new()
            {
                Id = "yunqi-empty",
                OrgId = "yunqi",
                OrgName = "测试企业B",
                Name = "空白测试空间",
                AdminId = "lin",
                MemberIds = ["lin", "su"]
            }
        };

        var docs = new List<LibraryDoc>
        {
            new()
            {
                Id = "doc-schedule",
                SpaceId = "qingyu",
                Name = "排期表.xlsx",
                Kind = DocKind.Sheet,
                Version = 5,
                Body = "原定交付日期：2026 年 6 月 12 日。\n拟议调整日期：2026 年 6 月 19 日（需双方书面确认）。\n联调阶段新增两轮安全与兼容性核验，预计耗时 5 个工作日。",
                SizeLabel = "28 KB",
                OwnerId = "lin"
            },
            new()
            {
                Id = "doc-contract",
                SpaceId = "qingyu",
                Name = "项目主合同.pdf",
                Kind = DocKind.Pdf,
                Version = 2,
                Body = "第 4.2 条：任何里程碑或交付日期变更，须由甲乙双方书面确认后方可生效。\n第 4.3 条：因新增合规或安全核验导致的顺延不构成违约，但需提前 5 个工作日书面告知。",
                SizeLabel = "412 KB",
                OwnerId = "zhou"
            },
            new()
            {
                Id = "doc-notes",
                SpaceId = "qingyu",
                Name = "项目沟通纪要.md",
                Kind = DocKind.Doc,
                Version = 1,
                Body = "6 月 2 日周会纪要：\n1. 负责核对合同并起草客户延期说明。\n2. 分别验收合同核对稿（T-1）和客户说明稿（T-2）。\n3. 内部验收通过后，不会自动发送给客户。",
                SizeLabel = "6 KB",
                OwnerId = "chen"
            }
        };

        var t1 = new WorkTask
        {
            Id = "T-1",
            Title = "合同条款核对",
            AssigneeId = "lin",
            ReviewerId = "zhou",
            FileIds = ["doc-contract", "doc-schedule"],
            Stage = TaskStage.Approved,
            DueLabel = "今天 16:00",
            SessionId = "S-01",
            OutputLanguage = AppLanguage.Zh,
            Versions =
            [
                new DeliverableVersion
                {
                    Version = 1,
                    Text = "【合同条款核对 v1】\n1. 依据第 4.2 条，延期需双方书面确认后生效。\n2. 依据排期表 v5，原定交付日为 6 月 12 日，拟议日期为 6 月 19 日。",
                    CreatedAt = now.AddHours(-2),
                    SessionId = "S-01",
                    TraceId = "TR-1001A",
                    ApprovedAt = now.AddHours(-1),
                    SourceVersions = new() { ["doc-contract"] = 2, ["doc-schedule"] = 5 }
                }
            ],
            History =
            [
                new("a1", "assigned", "lin", now.AddHours(-3)),
                new("a2", "delivered", "lin", now.AddHours(-2), 1),
                new("a3", "approved", "zhou", now.AddHours(-1), 1)
            ]
        };

        var t2 = new WorkTask
        {
            Id = "T-2",
            Title = "客户延期说明",
            AssigneeId = "lin",
            ReviewerId = "zhou",
            FileIds = ["doc-schedule", "doc-contract"],
            Stage = TaskStage.NeedsRevision,
            DueLabel = "今天 18:00",
            PrerequisiteTaskId = "T-1",
            SessionId = "S-02",
            OutputLanguage = AppLanguage.Zh,
            Versions =
            [
                new DeliverableVersion
                {
                    Version = 1,
                    Text = "【延期说明 v1】拟将交付日期调整为 2026 年 6 月 19 日。",
                    CreatedAt = now.AddMinutes(-90),
                    SessionId = "S-02",
                    TraceId = "TR-2001B",
                    ReviewNote = "请补上原交付日（6 月 12 日），并写明需双方书面确认后生效。",
                    ReviewExcerpt = "将调整为 2026 年 6 月 19 日",
                    SourceVersions = new() { ["doc-schedule"] = 5, ["doc-contract"] = 2 }
                }
            ],
            History =
            [
                new("b1", "assigned", "lin", now.AddHours(-3)),
                new("b2", "delivered", "lin", now.AddMinutes(-90), 1),
                new("b3", "returned", "zhou", now.AddMinutes(-30), 1, "补上原交付日与书面确认条件")
            ]
        };

        var works = new List<WorkItem>
        {
            new()
            {
                Id = "M-07",
                SpaceId = "qingyu",
                Title = "项目延期说明",
                Goal = "核对合同延期条款并起草客户说明，分别验收。",
                OwnerId = "lin",
                Status = WorkStatus.Active,
                Tasks = [t1, t2],
                UpdatedAt = now.AddMinutes(-30)
            }
        };

        var rooms = new List<ChatRoom>
        {
            new("bot:lin", "qingyu", ChatRoomKind.Assistant, "Argo 助手", "分配、回传与待办", ["lin", "argo"]),
            new("bot:zhou", "qingyu", ChatRoomKind.Assistant, "Argo 助手", "分配、回传与待办", ["zhou", "argo"]),
            new("dm:lin:zhou", "qingyu", ChatRoomKind.Direct, "私信", "私信", ["lin", "zhou"]),
            new("ch:island", "qingyu", ChatRoomKind.Channel, "# 项目组", "项目进展", ["lin", "zhou", "chen", "su", "xu"])
        };

        var unread = new Dictionary<string, Dictionary<string, int>>
        {
            ["lin"] = new() { ["bot:lin"] = 1, ["ch:island"] = 1 },
            ["zhou"] = new() { ["bot:zhou"] = 0, ["dm:lin:zhou"] = 1 }
        };

        var store = new ArgoStore(
            currentUserId: "lin",
            activeSpaceId: "qingyu",
            people: people,
            spaces: spaces,
            docs: docs,
            works: works,
            rooms: rooms,
            unreadCounts: unread);
        store.SelectedWorkId = "M-07";
        store.SelectedTaskId = "T-2";
        store.SelectedRoomId = "bot:lin";
        return store;
    }
}

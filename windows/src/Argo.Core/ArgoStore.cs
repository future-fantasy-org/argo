using System.Text;

namespace Argo.Core;

public static class SeedData
{
    public static List<Person> CreatePeople() =>
    [
        new("lin", "林澄", "项目经理", "Project manager", "项目组", "Projects", IsAdmin: true),
        new("zhou", "周宁", "交付负责人", "Delivery lead", "项目组", "Projects"),
        new("chen", "陈嘉", "产品经理", "Product manager", "产品部", "Product"),
        new("su", "苏晴", "产品设计师", "Product designer", "设计部", "Design"),
        new("xu", "许安", "技术负责人", "Engineering lead", "研发部", "Engineering")
    ];

    public static List<WorkspaceSpace> CreateSpaces() =>
    [
        new()
        {
            Id = "qingyu",
            OrgId = "yuanfan",
            OrgName = "远帆科技",
            Name = "青屿项目",
            AdminId = "lin",
            MemberIds = ["lin", "zhou", "chen", "su", "xu"]
        },
        new()
        {
            Id = "yunqi-empty",
            OrgId = "yunqi",
            OrgName = "云栖设计",
            Name = "品牌焕新空间",
            AdminId = "lin",
            MemberIds = ["lin", "su"]
        }
    ];

    public static List<LibraryDoc> CreateDocs() =>
    [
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
            Name = "青屿项目主合同.pdf",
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
            Body = "6 月 2 日周会纪要：\n1. 林澄负责核对合同并起草客户延期说明。\n2. 周宁负责分别验收合同核对稿（T-1）和客户说明稿（T-2）。\n3. 内部验收通过后，不会自动发送给客户。",
            SizeLabel = "6 KB",
            OwnerId = "chen"
        }
    ];

    public static List<WorkItem> CreateWorks()
    {
        var now = DateTimeOffset.Now;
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
                    Text = "【合同条款核对 v1】\n1. 依据《青屿项目主合同》第 4.2 条，延期需双方书面确认后生效。\n2. 依据第 4.3 条，安全与兼容性核验顺延不构成违约，但须提前 5 个工作日书面通知。\n3. 依据《排期表》v5，原定交付日为 6 月 12 日，拟议日期为 6 月 19 日。",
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
                    Text = "【青屿项目延期说明（客户沟通稿 v1）】\n尊敬的客户：\n因联调阶段新增安全与兼容性测试，青屿项目交付日期将调整为 2026 年 6 月 19 日，感谢您的理解与支持。",
                    CreatedAt = now.AddMinutes(-90),
                    SessionId = "S-02",
                    TraceId = "TR-2001B",
                    ReviewNote = "不要把拟议日期写成单方面承诺。请补上原交付日（6 月 12 日），并写明“需双方书面确认后生效”。",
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

        return
        [
            new WorkItem
            {
                Id = "M-07",
                SpaceId = "qingyu",
                Title = "青屿项目延期说明",
                Goal = "核对青屿项目主合同延期条款，并起草一份给客户的延期说明，由周宁分别验收。",
                OwnerId = "lin",
                Status = WorkStatus.Active,
                Tasks = [t1, t2],
                UpdatedAt = now.AddMinutes(-30)
            }
        ];
    }

    public static List<ChatRoom> CreateRooms() =>
    [
        new("bot:lin", "qingyu", ChatRoomKind.Assistant, "Argo 助手", "分配、回传与待办", ["lin", "argo"]),
        new("bot:zhou", "qingyu", ChatRoomKind.Assistant, "Argo 助手", "分配、回传与待办", ["zhou", "argo"]),
        new("bot:chen", "qingyu", ChatRoomKind.Assistant, "Argo 助手", "分配、回传与待办", ["chen", "argo"]),
        new("bot:su", "qingyu", ChatRoomKind.Assistant, "Argo 助手", "分配、回传与待办", ["su", "argo"]),
        new("bot:xu", "qingyu", ChatRoomKind.Assistant, "Argo 助手", "分配、回传与待办", ["xu", "argo"]),
        new("dm:lin:zhou", "qingyu", ChatRoomKind.Direct, "林澄 / 周宁", "私信", ["lin", "zhou"]),
        new("ch:island", "qingyu", ChatRoomKind.Channel, "# 青屿项目组", "项目进展、交付计划和客户反馈", ["lin", "zhou", "chen", "su", "xu"]),
        new("bot:lin:yunqi", "yunqi-empty", ChatRoomKind.Assistant, "Argo 助手", "云栖设计", ["lin", "argo"])
    ];

    public static List<ChatMessage> CreateMessages()
    {
        var now = DateTimeOffset.Now;
        return
        [
            new() { Id = "m1", RoomId = "bot:lin", SenderId = "argo", Text = "M-07 · T-1 合同条款核对 v1 已由周宁验收通过。", Timestamp = now.AddHours(-1), WorkId = "M-07", TaskId = "T-1", Version = 1 },
            new() { Id = "m2", RoomId = "bot:lin", SenderId = "argo", Text = "周宁 退回了 M-07 · T-2 客户延期说明 v1：不要把拟议日期写成单方面承诺。请补上原交付日（6 月 12 日），并写明“需双方书面确认后生效”。", Timestamp = now.AddMinutes(-30), WorkId = "M-07", TaskId = "T-2", Version = 1 },
            new() { Id = "m3", RoomId = "bot:zhou", SenderId = "argo", Text = "已退回 M-07 · T-2 v1，等待林澄确认修改并生成 v2。", Timestamp = now.AddMinutes(-30), WorkId = "M-07", TaskId = "T-2", Version = 1 },
            new() { Id = "m4", RoomId = "dm:lin:zhou", SenderId = "zhou", Text = "T-1 我已签收通过；T-2 补上原交付日和书面确认条件后发 v2 给我即可。", Timestamp = now.AddMinutes(-25) },
            new() { Id = "m5", RoomId = "ch:island", SenderId = "chen", Text = "本周五例会前定稿客户延期说明，请在 Argo 验收页正式签收，聊天里说通过不算签收。", Timestamp = now.AddMinutes(-65) }
        ];
    }

    public static List<PersonalSession> CreateSessions() =>
    [
        new()
        {
            Id = "ps-1",
            SpaceId = "qingyu",
            OwnerId = "lin",
            Title = "原交付日是哪天？",
            Turns =
            [
                new("t1", "原交付日是哪天？", "根据已授权资料核对结果：\n[排期表.xlsx v5] 原定交付日期：2026 年 6 月 12 日。", ["doc-schedule"], DateTimeOffset.Now.AddHours(-2))
            ]
        }
    ];

    public static List<PlatformConnector> CreatePlatforms() =>
    [
        new() { Id = "github", SpaceId = "qingyu", Name = "GitHub", NameEn = "GitHub", CategoryZh = "研发协作", CategoryEn = "Engineering", ScopeLabel = "argo-team / workspace · 只读", Connected = true, SampleText = "#248 已合并 · 修复多语言切换后搜索结果丢失。\n#251 已合并 · 缩短资料预览加载时间。\n#257 待评审 · 离线恢复后重新核对执行记录。" },
        new() { Id = "jira", SpaceId = "qingyu", Name = "Jira", NameEn = "Jira", CategoryZh = "迭代追踪", CategoryEn = "Issues", ScopeLabel = "ARGO 迭代看板 · 只读", Connected = true, SampleText = "ARGO-83 资料检索已完成，ARGO-91 批注定位测试中。\nARGO-96 等待测试环境，许安将在周四前更新进度。" },
        new() { Id = "feishu", SpaceId = "qingyu", Name = "飞书", NameEn = "Feishu", CategoryZh = "群纪要与文档", CategoryEn = "Messaging & Docs", ScopeLabel = "青屿项目群纪要 · 只读", Connected = true, SampleText = "联调阶段增加两轮测试。林澄负责整理调整方案，周宁复核交付文案。\n周五项目例会需要讨论客户确认进度。" },
        new() { Id = "notion", SpaceId = "qingyu", Name = "Notion", NameEn = "Notion", CategoryZh = "知识库", CategoryEn = "Docs", ScopeLabel = "产品规划与里程碑 · 只读", Connected = true, SampleText = "Q2 里程碑：6 月 12 日原定交付，若新增两轮安全核验可顺延至 6 月 19 日。" },
        new() { Id = "gcal", SpaceId = "qingyu", Name = "谷歌日历", NameEn = "Google Calendar", CategoryZh = "日程安排", CategoryEn = "Calendar", ScopeLabel = "项目评审日程 · 只读", Connected = true, SampleText = "周四 10:00–10:30 产品评审，参会人林澄、陈嘉、苏晴。\n周五 15:00–16:00 客户沟通前内部定稿会。" },
        new() { Id = "gmail", SpaceId = "qingyu", Name = "Gmail", NameEn = "Gmail", CategoryZh = "邮件往来", CategoryEn = "Email", ScopeLabel = "客户往来邮件 · 只读", Connected = true, SampleText = "客户希望补充原交付日期和变更原因，并在本周五前收到正式书面说明。" },
        new() { Id = "slack", SpaceId = "qingyu", Name = "Slack", NameEn = "Slack", CategoryZh = "团队频道", CategoryEn = "Channels", ScopeLabel = "未连接", Connected = false, SampleText = "连接后可只读读取指定频道摘要。" },
        new() { Id = "figma", SpaceId = "qingyu", Name = "Figma", NameEn = "Figma", CategoryZh = "设计评审", CategoryEn = "Design", ScopeLabel = "未连接", Connected = false, SampleText = "连接后可只读读取设计稿评论与版本。" }
    ];

    public static List<AgentRun> CreateRuns()
    {
        var now = DateTimeOffset.Now;
        return
        [
            new()
            {
                Id = "demo-0", SpaceId = "qingyu", OwnerId = "lin",
                Title = "产品研发周报",
                Prompt = "汇总本周 GitHub 和 Jira 的研发进展，结合飞书纪要，整理一份含风险和后续行动的周报。",
                PlatformIds = ["github", "jira", "feishu"],
                Status = RunStatus.Completed, DurationLabel = "5.8 s",
                SummaryLine = "#248 已合并 · 修复多语言切换后搜索结果丢失。",
                ResultBody = "进展摘要\n• #248 已合并 · 修复多语言切换后搜索结果丢失。 [1]\n• #251 已合并 · 缩短资料预览加载时间。 [1]\n• 联调阶段增加两轮测试，林澄负责整理调整方案，周宁复核交付文案。 [3]\n\n风险与待确认项\n• #257 待评审 · 离线恢复后重新核对执行记录。 [1]\n• ARGO-96 等待测试环境，许安将在周四前更新进度。 [2]\n\n下一步\n请各负责人核对未决事项，补充处理时间后更新项目进度。",
                CreatedAt = now.AddMinutes(-20), TriggerLabel = "手动"
            },
            new()
            {
                Id = "demo-1", SpaceId = "qingyu", OwnerId = "lin",
                Title = "项目例会准备",
                Prompt = "结合谷歌日历、飞书和 Notion，整理本周四产品评审例会议程。",
                PlatformIds = ["gcal", "feishu", "notion"],
                Status = RunStatus.Completed, DurationLabel = "7.2 s",
                SummaryLine = "周四 10:00–10:30 产品评审，参会人林澄、陈嘉、苏晴。",
                ResultBody = "会议信息\n• 周四 10:00–10:30 产品评审（林澄、陈嘉、苏晴） [1]\n\n核心议题\n• 核对 Q2 里程碑与两轮安全核验窗口 [3]\n• 确认客户延期说明内部定稿节奏 [2]",
                CreatedAt = now.AddMinutes(-80), TriggerLabel = "手动"
            },
            new()
            {
                Id = "demo-2", SpaceId = "qingyu", OwnerId = "lin",
                Title = "迭代风险与待办清单",
                Prompt = "检查 Notion 里程碑和 Jira 阻塞项，列出本周需要跟进的风险。",
                PlatformIds = ["notion", "jira"],
                Status = RunStatus.Completed, DurationLabel = "4.6 s",
                SummaryLine = "ARGO-96 等待测试环境，许安将在周四前更新进度。",
                ResultBody = "阻塞与风险\n• ARGO-96 等待测试环境（许安周四前更新） [2]\n• 新增安全核验需提前 5 个工作日书面通知客户 [1]",
                CreatedAt = now.AddMinutes(-160), TriggerLabel = "定时"
            },
            new()
            {
                Id = "demo-3", SpaceId = "qingyu", OwnerId = "lin",
                Title = "客户邮件回复草稿",
                Prompt = "根据 Gmail 客户来信与排期表，起草一封礼貌清晰的回复草稿。",
                PlatformIds = ["gmail", "feishu"],
                Status = RunStatus.Completed, DurationLabel = "3.9 s",
                SummaryLine = "客户希望补充原交付日期和变更原因，并在本周五前收到正式书面说明。",
                ResultBody = "草稿建议\n• 明确原交付日期为 2026 年 6 月 12 日\n• 说明两轮安全与兼容性核验原因\n• 注明拟调整至 6 月 19 日并待双方书面确认生效 [1][2]",
                CreatedAt = now.AddMinutes(-240), TriggerLabel = "手动"
            }
        ];
    }

    public static List<AutomationPlan> CreateAutomations() =>
    [
        new()
        {
            Id = "s-weekly", SpaceId = "qingyu", OwnerId = "lin",
            Title = "每周产品研发周报",
            Prompt = "汇总本周 GitHub 和 Jira 的研发进展，结合飞书纪要，生成产品研发周报草稿。",
            ScheduleLabel = "每周五 15:30",
            NextRuns = ["本周五 15:30", "下周五 15:30", "两周后周五 15:30"],
            PlatformIds = ["github", "jira", "feishu"],
            Enabled = true, LastRunLabel = "上周五 15:30 · 已完成"
        },
        new()
        {
            Id = "s-risk", SpaceId = "qingyu", OwnerId = "lin",
            Title = "每日迭代阻塞巡检",
            Prompt = "巡检 Jira 阻塞项与 Notion 里程碑，整理当日需协调的风险清单。",
            ScheduleLabel = "工作日 09:30",
            NextRuns = ["明日 09:30", "后日 09:30", "下周一 09:30"],
            PlatformIds = ["jira", "notion"],
            Enabled = false, LastRunLabel = "已暂停"
        }
    ];

    public static List<AuditEvent> CreateAuditEvents() =>
    [
        new("ae-1", "qingyu", "lin", "创建事项分工", "M-07 青屿项目延期说明", DateTimeOffset.Now.AddHours(-3)),
        new("ae-2", "qingyu", "zhou", "验收通过", "M-07 · T-1 v1", DateTimeOffset.Now.AddHours(-1)),
        new("ae-3", "qingyu", "zhou", "要求修改", "M-07 · T-2 v1", DateTimeOffset.Now.AddMinutes(-30))
    ];
}

public sealed class ArgoStore
{
    public event Action? StateChanged;

    public AppLanguage Language { get; set; } = AppLanguage.Zh;
    public AppTheme Theme { get; set; } = AppTheme.Light;
    public string CurrentUserId { get; private set; } = "lin";
    public string ActiveSpaceId { get; private set; } = "qingyu";
    public NavDestination SelectedDestination { get; set; } = NavDestination.Today;
    public bool IsLocked { get; set; }

    public string QuickAskDraft { get; set; } = "";
    public string QuickNewWorkDraft { get; set; } = "";
    public List<string> QuickAttachedFileIds { get; } = [];

    public string? SelectedWorkId { get; set; }
    public string? SelectedTaskId { get; set; }
    public string? SelectedRoomId { get; set; }
    public string? SelectedSessionId { get; set; }
    public string? SelectedDocId { get; set; }

    public List<Person> People { get; }
    public List<WorkspaceSpace> Spaces { get; }
    public List<LibraryDoc> Docs { get; }
    public List<WorkItem> Works { get; }
    public List<ChatRoom> Rooms { get; }
    public List<ChatMessage> Messages { get; }
    public List<PersonalSession> Sessions { get; }
    public List<PlatformConnector> Platforms { get; }
    public List<AgentRun> Runs { get; }
    public List<AutomationPlan> Automations { get; }
    public List<AuditEvent> AuditEvents { get; }
    public AdminPolicy AdminPolicy { get; } = new();

    private readonly Dictionary<string, Dictionary<string, int>> _unreadCounts;

    public ArgoStore(bool seed = false)
    {
        People = seed ? SeedData.CreatePeople() : [new("owner", "我", "本机用户", "Local user", "个人", "Personal", IsAdmin: true)];
        Spaces = seed ? SeedData.CreateSpaces() : [new()
        {
            Id = "local", OrgId = "local", OrgName = "本机", Name = "个人空间",
            AdminId = "owner", MemberIds = ["owner"]
        }];
        if (seed)
        {
            SelectedWorkId = "M-07";
            SelectedTaskId = "T-2";
            SelectedRoomId = "bot:lin";
            SelectedSessionId = "ps-1";
            SelectedDocId = "doc-schedule";
            Docs = SeedData.CreateDocs();
            Works = SeedData.CreateWorks();
            Rooms = SeedData.CreateRooms();
            Messages = SeedData.CreateMessages();
            Sessions = SeedData.CreateSessions();
            Platforms = SeedData.CreatePlatforms();
            Runs = SeedData.CreateRuns();
            Automations = SeedData.CreateAutomations();
            AuditEvents = SeedData.CreateAuditEvents();
            _unreadCounts = new()
            {
                ["lin"] = new() { ["bot:lin"] = 1, ["ch:island"] = 1 },
                ["zhou"] = new() { ["bot:zhou"] = 0, ["dm:lin:zhou"] = 1 }
            };
        }
        else
        {
            CurrentUserId = "owner";
            ActiveSpaceId = "local";
            Docs = [];
            Works = [];
            Rooms = [];
            Messages = [];
            Sessions = [];
            Platforms = [];
            Runs = [];
            Automations = [];
            AuditEvents = [];
            _unreadCounts = new();
        }
    }

    public Person CurrentUser => People.First(p => p.Id == CurrentUserId);
    public WorkspaceSpace ActiveSpace => Spaces.First(s => s.Id == ActiveSpaceId);
    public IReadOnlyList<Person> SpaceMembers => People.Where(p => ActiveSpace.MemberIds.Contains(p.Id)).ToList();
    public IReadOnlyList<LibraryDoc> SpaceDocs => Docs.Where(d => d.SpaceId == ActiveSpaceId).ToList();
    public IReadOnlyList<WorkItem> SpaceWorks => Works.Where(w => w.SpaceId == ActiveSpaceId).ToList();
    public IReadOnlyList<PersonalSession> SpaceSessions => Sessions.Where(s => s.SpaceId == ActiveSpaceId && s.OwnerId == CurrentUserId).ToList();
    public IReadOnlyList<PlatformConnector> SpacePlatforms => Platforms.Where(p => p.SpaceId == ActiveSpaceId).ToList();
    public IReadOnlyList<AgentRun> SpaceRuns => Runs.Where(r => r.SpaceId == ActiveSpaceId).ToList();
    public IReadOnlyList<AutomationPlan> SpaceAutomations => Automations.Where(a => a.SpaceId == ActiveSpaceId).ToList();
    public IReadOnlyList<AuditEvent> SpaceAuditEvents => AuditEvents.Where(e => e.SpaceId == ActiveSpaceId).ToList();

    public IReadOnlyList<ChatRoom> VisibleRooms => Rooms.Where(r =>
        r.SpaceId == ActiveSpaceId &&
        (r.Kind == ChatRoomKind.Channel ||
         (r.Kind == ChatRoomKind.Assistant && r.Id == $"bot:{CurrentUserId}") ||
         (r.Kind == ChatRoomKind.Direct && r.ParticipantIds.Contains(CurrentUserId)))).ToList();

    public string PersonName(string id) => id == "argo"
        ? Language.T("Argo 助手", "Argo Assistant")
        : People.FirstOrDefault(p => p.Id == id)?.Name ?? id;

    public void SwitchUser(string userId)
    {
        if (People.All(p => p.Id != userId)) return;
        CurrentUserId = userId;
        if (SelectedRoomId?.StartsWith("bot:") == true)
            SelectedRoomId = $"bot:{userId}";
        SelectedSessionId = SpaceSessions.FirstOrDefault()?.Id;
        Notify();
    }

    public void SwitchSpace(string spaceId)
    {
        if (Spaces.All(s => s.Id != spaceId)) return;
        ActiveSpaceId = spaceId;
        QuickAskDraft = "";
        QuickNewWorkDraft = "";
        QuickAttachedFileIds.Clear();
        SelectedWorkId = SpaceWorks.FirstOrDefault()?.Id;
        SelectedTaskId = SpaceWorks.FirstOrDefault()?.Tasks.FirstOrDefault()?.Id;
        SelectedRoomId = VisibleRooms.FirstOrDefault()?.Id;
        SelectedSessionId = SpaceSessions.FirstOrDefault()?.Id;
        SelectedDocId = SpaceDocs.FirstOrDefault()?.Id;
        Notify();
    }

    public int UnreadCount(string roomId) =>
        _unreadCounts.TryGetValue(CurrentUserId, out var map) && map.TryGetValue(roomId, out var c) ? c : 0;

    public int TotalUnreadCount => VisibleRooms.Sum(r => UnreadCount(r.Id));

    public void MarkRoomRead(string roomId)
    {
        if (!_unreadCounts.TryGetValue(CurrentUserId, out var map))
            _unreadCounts[CurrentUserId] = map = new();
        map[roomId] = 0;
        Notify();
    }

    public IReadOnlyList<InboxItem> PendingInboxItems
    {
        get
        {
            var items = new List<InboxItem>();
            foreach (var work in SpaceWorks.Where(w => w.Status == WorkStatus.Active))
            {
                foreach (var task in work.Tasks)
                {
                    if (task.AssigneeId == CurrentUserId && task.Stage == TaskStage.NeedsRevision)
                    {
                        items.Add(new($"{work.Id}:{task.Id}:revise", work.Id, work.Title, task.Id, task.Title, task.Stage, task.LatestVersion?.Version, "确认修改", "Confirm revision"));
                    }
                    else if (task.AssigneeId == CurrentUserId && task.Stage == TaskStage.WaitingStart)
                    {
                        items.Add(new($"{work.Id}:{task.Id}:start", work.Id, work.Title, task.Id, task.Title, task.Stage, null, "确认开始", "Accept & start"));
                    }
                    else if (task.ReviewerId == CurrentUserId && (task.Stage == TaskStage.PendingReview || (task.Stage == TaskStage.Approved && task.NeedsRecheck)))
                    {
                        items.Add(new($"{work.Id}:{task.Id}:review", work.Id, work.Title, task.Id, task.Title, task.Stage, task.LatestVersion?.Version,
                            task.NeedsRecheck ? "复核验收" : "查看并验收",
                            task.NeedsRecheck ? "Re-verify" : "Review"));
                    }
                }
                if (work.OwnerId == CurrentUserId && work.AllTasksApproved)
                {
                    items.Add(new($"{work.Id}:complete", work.Id, work.Title, "", Language.T("全部任务已验收", "All tasks approved"), TaskStage.Approved, null, "完成事项", "Complete work item"));
                }
            }
            return items;
        }
    }

    public WorkItem CreateWorkItem(string title, string goal, IReadOnlyList<DraftTaskInput> draftTasks)
    {
        var trimmedGoal = goal.Trim();
        if (string.IsNullOrEmpty(trimmedGoal))
            throw new WorkflowException(WorkflowErrorCode.InvalidState, "Goal is required.");
        if (draftTasks.Count == 0)
            throw new WorkflowException(WorkflowErrorCode.EmptyTasks, "At least one task is required.");
        if (draftTasks.Any(t => t.AssigneeId == t.ReviewerId))
            throw new WorkflowException(WorkflowErrorCode.SelfReviewNotAllowed, "Assignee and reviewer cannot be the same person.");

        var workNum = Works.Count + 8;
        var workId = $"M-{workNum:00}";
        var finalTitle = string.IsNullOrWhiteSpace(title)
            ? (trimmedGoal.Length > 24 ? trimmedGoal[..24] : trimmedGoal)
            : title.Trim();

        var tasks = new List<WorkTask>();
        for (var i = 0; i < draftTasks.Count; i++)
        {
            var d = draftTasks[i];
            var taskId = $"T-{i + 1}";
            var sessionId = $"S-{workNum * 2 + i:00}";
            var selfAssigned = d.AssigneeId == CurrentUserId;
            var files = d.FileIds ?? [];
            var versions = new List<DeliverableVersion>();
            var history = new List<TaskActivity> { new(Guid.NewGuid().ToString("N"), "assigned", CurrentUserId, DateTimeOffset.Now, null, finalTitle) };
            if (selfAssigned)
            {
                versions.Add(new DeliverableVersion
                {
                    Version = 1,
                    Text = $"【{d.Title}】\n目标：{trimmedGoal}\n\n以上为 Argo 生成的初稿，请验收人核对。",
                    SessionId = sessionId,
                    TraceId = $"TR-{Guid.NewGuid().ToString("N")[..6].ToUpperInvariant()}"
                });
                history.Add(new(Guid.NewGuid().ToString("N"), "delivered", CurrentUserId, DateTimeOffset.Now, 1));
            }
            tasks.Add(new WorkTask
            {
                Id = taskId,
                Title = string.IsNullOrWhiteSpace(d.Title) ? finalTitle : d.Title.Trim(),
                AssigneeId = d.AssigneeId,
                ReviewerId = d.ReviewerId,
                FileIds = [.. files],
                Stage = selfAssigned ? TaskStage.PendingReview : TaskStage.WaitingStart,
                DueLabel = d.DueLabel,
                SessionId = sessionId,
                OutputLanguage = d.OutputLanguage,
                Versions = versions,
                History = history
            });
        }

        var work = new WorkItem
        {
            Id = workId,
            SpaceId = ActiveSpaceId,
            Title = finalTitle,
            Goal = trimmedGoal,
            OwnerId = CurrentUserId,
            Tasks = tasks
        };
        Works.Insert(0, work);
        SelectedWorkId = work.Id;
        SelectedTaskId = tasks[0].Id;
        Notify();
        return work;
    }

    public DeliverableVersion ConfirmRevision(string workId, string taskId, string extraInstruction = "")
    {
        var (work, task) = FindTask(workId, taskId);
        if (task.AssigneeId != CurrentUserId)
            throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only the assignee can revise.");
        if (task.Stage != TaskStage.NeedsRevision)
            throw new WorkflowException(WorkflowErrorCode.InvalidState, "Task is not awaiting revision.");

        var nextV = (task.LatestVersion?.Version ?? 0) + 1;
        var extra = string.IsNullOrWhiteSpace(extraInstruction) ? "" : $"\n补充说明：{extraInstruction.Trim()}";
        var text = workId == "M-07" && taskId == "T-2"
            ? $"【青屿项目延期说明（客户沟通稿 v{nextV}）】\n尊敬的客户：\n根据《青屿项目主合同》第 4.2 条及《排期表》v5，原定交付日期为 2026 年 6 月 12 日。\n因联调阶段新增两轮安全与兼容性核验，现拟将交付日期调整为 2026 年 6 月 19 日。\n本调整方案需待双方书面确认后正式生效，期间项目组将每周同步关键里程碑进展。{extra}"
            : $"{task.LatestVersion?.Text}\n\n[v{nextV} 修订] 已按验收人修改意见更新。{extra}";

        var ver = new DeliverableVersion
        {
            Version = nextV,
            Text = text,
            SessionId = task.SessionId,
            TraceId = $"TR-{Guid.NewGuid().ToString("N")[..6].ToUpperInvariant()}"
        };
        task.Versions.Add(ver);
        task.Stage = TaskStage.PendingReview;
        task.NeedsRecheck = false;
        task.History.Add(new(Guid.NewGuid().ToString("N"), "revised", CurrentUserId, DateTimeOffset.Now, nextV, string.IsNullOrWhiteSpace(extraInstruction) ? null : extraInstruction.Trim()));
        work.UpdatedAt = DateTimeOffset.Now;

        PostAssistantCard(task.ReviewerId, $"{workId} · {task.Id} v{nextV} 已回传，请对比 v{nextV - 1} 并验收。", workId, taskId, nextV);
        Notify();
        return ver;
    }

    public void RequestChanges(string workId, string taskId, int version, string excerpt, string note)
    {
        var (work, task) = FindTask(workId, taskId);
        if (task.ReviewerId != CurrentUserId)
            throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only reviewer can request changes.");
        if (task.AssigneeId == CurrentUserId)
            throw new WorkflowException(WorkflowErrorCode.SelfReviewNotAllowed, "Self-review is blocked.");
        var latest = task.LatestVersion ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "No deliverable.");
        if (latest.Version != version)
            throw new WorkflowException(WorkflowErrorCode.StaleVersion, $"Stale version {version}; latest is {latest.Version}.");
        if (string.IsNullOrWhiteSpace(note))
            throw new WorkflowException(WorkflowErrorCode.MissingReason, "Feedback note is required.");

        latest.ReviewNote = note.Trim();
        latest.ReviewExcerpt = string.IsNullOrWhiteSpace(excerpt) ? null : excerpt.Trim();
        task.Stage = TaskStage.NeedsRevision;
        task.History.Add(new(Guid.NewGuid().ToString("N"), "returned", CurrentUserId, DateTimeOffset.Now, version, note.Trim()));
        work.UpdatedAt = DateTimeOffset.Now;

        PostAssistantCard(task.AssigneeId, $"{PersonName(CurrentUserId)} 退回了 {workId} · {task.Id} v{version}：{note.Trim()}", workId, taskId, version);
        Notify();
    }

    public void ApproveDeliverable(string workId, string taskId, int version)
    {
        var (work, task) = FindTask(workId, taskId);
        if (task.ReviewerId != CurrentUserId)
            throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only reviewer can approve.");
        if (task.AssigneeId == CurrentUserId)
            throw new WorkflowException(WorkflowErrorCode.SelfReviewNotAllowed, "Self-review is blocked.");
        var latest = task.LatestVersion ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "No deliverable.");
        if (latest.Version != version)
            throw new WorkflowException(WorkflowErrorCode.StaleVersion, $"Stale version {version}; latest is {latest.Version}.");

        if (task.PrerequisiteTaskId is not null)
        {
            var prereq = work.Tasks.FirstOrDefault(t => t.Id == task.PrerequisiteTaskId);
            if (prereq is not null && (prereq.Stage != TaskStage.Approved || prereq.NeedsRecheck))
                throw new WorkflowException(WorkflowErrorCode.PrerequisiteNotApproved, $"Prerequisite {prereq.Id} is not approved.");
        }

        latest.ApprovedAt = DateTimeOffset.Now;
        task.Stage = TaskStage.Approved;
        task.NeedsRecheck = false;
        task.History.Add(new(Guid.NewGuid().ToString("N"), "approved", CurrentUserId, DateTimeOffset.Now, version));
        work.UpdatedAt = DateTimeOffset.Now;

        PostAssistantCard(work.OwnerId, $"{PersonName(CurrentUserId)} 已验收通过 {workId} · {task.Id} v{version}。", workId, taskId, version);
        Notify();
    }

    public void CompleteWork(string workId)
    {
        var work = Works.FirstOrDefault(w => w.Id == workId) ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "Work not found.");
        if (work.OwnerId != CurrentUserId) throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only owner can complete.");
        if (!work.AllTasksApproved) throw new WorkflowException(WorkflowErrorCode.WorkNotReadyToComplete, "Not all tasks approved.");
        work.Status = WorkStatus.Completed;
        work.UpdatedAt = DateTimeOffset.Now;
        Notify();
    }

    public void ArchiveWork(string workId)
    {
        var work = Works.FirstOrDefault(w => w.Id == workId) ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "Work not found.");
        if (work.OwnerId != CurrentUserId) throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only owner can archive.");
        if (work.Status != WorkStatus.Completed) throw new WorkflowException(WorkflowErrorCode.InvalidState, "Must complete before archiving.");
        work.Status = WorkStatus.Archived;
        work.UpdatedAt = DateTimeOffset.Now;
        Notify();
    }

    public void UnarchiveWork(string workId)
    {
        var work = Works.FirstOrDefault(w => w.Id == workId) ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "Work not found.");
        if (work.OwnerId != CurrentUserId) throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only owner can unarchive.");
        if (work.Status != WorkStatus.Archived) throw new WorkflowException(WorkflowErrorCode.InvalidState, "Work is not archived.");
        work.Status = WorkStatus.Completed;
        work.UpdatedAt = DateTimeOffset.Now;
        Notify();
    }

    public void ReopenTask(string workId, string taskId, string reason)
    {
        if (string.IsNullOrWhiteSpace(reason))
            throw new WorkflowException(WorkflowErrorCode.MissingReason, "Reason is required.");
        var (work, task) = FindTask(workId, taskId);
        if (work.OwnerId != CurrentUserId) throw new WorkflowException(WorkflowErrorCode.UnauthorizedAction, "Only owner can reopen.");

        work.Status = WorkStatus.Active;
        task.Stage = TaskStage.NeedsRevision;
        task.History.Add(new(Guid.NewGuid().ToString("N"), "reopened", CurrentUserId, DateTimeOffset.Now, null, reason.Trim()));

        foreach (var dep in work.Tasks.Where(t => t.PrerequisiteTaskId == taskId))
        {
            dep.NeedsRecheck = true;
            dep.History.Add(new(Guid.NewGuid().ToString("N"), "recheck", CurrentUserId, DateTimeOffset.Now, null, $"前置 {taskId} 已重开"));
        }
        work.UpdatedAt = DateTimeOffset.Now;
        Notify();
    }

    public void SendMessage(string roomId, string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return;
        Messages.Add(new ChatMessage { RoomId = roomId, SenderId = CurrentUserId, Text = text.Trim() });
        Notify();
    }

    public PersonalSession AskAssistant(string question, IReadOnlyList<string> fileIds, string? sessionId = null)
    {
        var trimmed = question.Trim();
        var allowed = fileIds.Select(fid => SpaceDocs.FirstOrDefault(d => d.Id == fid && d.CanRead(CurrentUserId)))
            .Where(d => d is not null)
            .Cast<LibraryDoc>()
            .ToList();

        var answer = allowed.Count == 0
            ? Language.T($"已记录你的问题：「{trimmed}」。未附带项目资料，仅保留在个人会话中。", $"Recorded: \"{trimmed}\". Attach an authorized document to cite exact excerpts.")
            : Language.T("根据已授权资料核对结果：\n", "Verified against authorized sources:\n") +
              string.Join("\n", allowed.Select(d => $"[{d.Name} v{d.Version}] {d.Body.Split('\n')[0]}"));

        var turn = new SessionTurn(Guid.NewGuid().ToString("N"), trimmed, answer, allowed.Select(d => d.Id).ToList(), DateTimeOffset.Now);
        var existing = sessionId is null ? null : Sessions.FirstOrDefault(s => s.Id == sessionId && s.OwnerId == CurrentUserId);
        if (existing is not null)
        {
            existing.Turns.Add(turn);
            existing.UpdatedAt = DateTimeOffset.Now;
            SelectedSessionId = existing.Id;
            Notify();
            return existing;
        }

        var created = new PersonalSession
        {
            SpaceId = ActiveSpaceId,
            OwnerId = CurrentUserId,
            Title = trimmed.Length > 24 ? trimmed[..24] : trimmed,
            Turns = [turn]
        };
        Sessions.Insert(0, created);
        SelectedSessionId = created.Id;
        Notify();
        return created;
    }

    public LibraryDoc ImportLocalText(string name, string body)
    {
        if (string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(body))
            throw new WorkflowException(WorkflowErrorCode.InvalidState, "File name and body are required.");
        if (Encoding.UTF8.GetByteCount(body) > 65_536)
            throw new WorkflowException(WorkflowErrorCode.InvalidState, "File exceeds 64 KB limit.");

        var kb = Math.Max(1, (Encoding.UTF8.GetByteCount(body) + 1023) / 1024);
        var doc = new LibraryDoc
        {
            Id = $"doc-{Guid.NewGuid().ToString("N")[..6]}",
            SpaceId = ActiveSpaceId,
            Name = name.Trim(),
            Kind = DocKind.Text,
            Version = 1,
            Body = body,
            SizeLabel = $"{kb} KB",
            OwnerId = CurrentUserId
        };
        Docs.Insert(0, doc);
        SelectedDocId = doc.Id;
        Notify();
        return doc;
    }

    private (WorkItem, WorkTask) FindTask(string workId, string taskId)
    {
        var work = Works.FirstOrDefault(w => w.Id == workId)
            ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "Work item not found.");
        var task = work.Tasks.FirstOrDefault(t => t.Id == taskId)
            ?? throw new WorkflowException(WorkflowErrorCode.InvalidState, "Task not found.");
        return (work, task);
    }

    private void PostAssistantCard(string userId, string text, string workId, string taskId, int? version)
    {
        var roomId = $"bot:{userId}";
        Messages.Add(new ChatMessage { RoomId = roomId, SenderId = "argo", Text = text, WorkId = workId, TaskId = taskId, Version = version });
        if (!_unreadCounts.TryGetValue(userId, out var map))
            _unreadCounts[userId] = map = new();
        map[roomId] = map.GetValueOrDefault(roomId) + 1;
    }

    public AgentRun RunCrossPlatformGoal(string prompt, string? title = null, IReadOnlyList<string>? platformIds = null, string? trigger = null)
    {
        var trimmed = prompt.Trim();
        var connectedIds = (platformIds is { Count: > 0 }
                ? platformIds.ToList()
                : SpacePlatforms.Where(p => p.Connected).Take(3).Select(p => p.Id).ToList());
        if (connectedIds.Count == 0) connectedIds = ["github", "jira", "feishu"];

        var summary = SpacePlatforms.FirstOrDefault(p => connectedIds.Contains(p.Id))?.SampleText.Split('\n')[0]
            ?? Language.T("已完成跨平台只读资料汇总。", "Cross-platform read-only summary generated.");

        var bodyLines = connectedIds
            .Select((pid, idx) =>
            {
                var p = SpacePlatforms.FirstOrDefault(x => x.Id == pid);
                return p is null ? $"• {pid} 快照已核对 [{idx + 1}]" : $"• [{p.Name}] {p.SampleText.Split('\n')[0]} [{idx + 1}]";
            });

        var run = new AgentRun
        {
            Id = $"run-{Guid.NewGuid().ToString("N")[..6]}",
            SpaceId = ActiveSpaceId,
            OwnerId = CurrentUserId,
            Title = string.IsNullOrWhiteSpace(title) ? (trimmed.Length > 18 ? trimmed[..18] : trimmed) : title,
            Prompt = trimmed,
            PlatformIds = connectedIds,
            Status = RunStatus.Completed,
            DurationLabel = "4.2 s",
            SummaryLine = summary,
            ResultBody = Language.T("跨平台汇总结果\n", "Cross-platform summary\n") + string.Join("\n", bodyLines),
            CreatedAt = DateTimeOffset.Now,
            TriggerLabel = trigger ?? Language.T("手动", "Manual")
        };
        Runs.Insert(0, run);
        AuditEvents.Insert(0, new(Guid.NewGuid().ToString("N"), ActiveSpaceId, CurrentUserId, Language.T("发起平台调度", "Started run"), run.Title, DateTimeOffset.Now));
        Notify();
        return run;
    }

    public void ToggleAutomation(string id)
    {
        var plan = Automations.FirstOrDefault(a => a.Id == id);
        if (plan is null) return;
        plan.Enabled = !plan.Enabled;
        AuditEvents.Insert(0, new(Guid.NewGuid().ToString("N"), ActiveSpaceId, CurrentUserId,
            plan.Enabled ? Language.T("启用定时计划", "Enabled automation") : Language.T("暂停定时计划", "Paused automation"),
            plan.Title, DateTimeOffset.Now));
        Notify();
    }

    public void TogglePlatformConnection(string id)
    {
        var conn = Platforms.FirstOrDefault(p => p.Id == id);
        if (conn is null) return;
        conn.Connected = !conn.Connected;
        if (!conn.Connected)
        {
            foreach (var plan in Automations.Where(a => a.SpaceId == conn.SpaceId && a.PlatformIds.Contains(conn.Id)))
                plan.Enabled = false;
        }
        AuditEvents.Insert(0, new(Guid.NewGuid().ToString("N"), ActiveSpaceId, CurrentUserId,
            conn.Connected ? Language.T("连接只读快照", "Connected platform") : Language.T("断开平台连接", "Disconnected platform"),
            conn.Name, DateTimeOffset.Now));
        Notify();
    }

    private void Notify() => StateChanged?.Invoke();
}

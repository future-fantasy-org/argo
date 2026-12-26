import Foundation

public enum SeedData {
    public static let people: [Person] = [
        Person(id: "lin", name: "林澄", roleZh: "项目经理", roleEn: "Project manager", teamZh: "项目组", teamEn: "Projects", isAdmin: true),
        Person(id: "zhou", name: "周宁", roleZh: "交付负责人", roleEn: "Delivery lead", teamZh: "项目组", teamEn: "Projects"),
        Person(id: "chen", name: "陈嘉", roleZh: "产品经理", roleEn: "Product manager", teamZh: "产品部", teamEn: "Product"),
        Person(id: "su", name: "苏晴", roleZh: "产品设计师", roleEn: "Product designer", teamZh: "设计部", teamEn: "Design"),
        Person(id: "xu", name: "许安", roleZh: "技术负责人", roleEn: "Engineering lead", teamZh: "研发部", teamEn: "Engineering")
    ]

    public static let spaces: [WorkspaceSpace] = [
        WorkspaceSpace(
            id: "qingyu",
            orgId: "yuanfan",
            orgName: "远帆科技",
            name: "青屿项目",
            adminId: "lin",
            memberIds: ["lin", "zhou", "chen", "su", "xu"]
        ),
        WorkspaceSpace(
            id: "yunqi-empty",
            orgId: "yunqi",
            orgName: "云栖设计",
            name: "品牌焕新空间",
            adminId: "lin",
            memberIds: ["lin", "su"]
        )
    ]

    public static let docs: [LibraryDoc] = [
        LibraryDoc(
            id: "doc-schedule",
            spaceId: "qingyu",
            name: "排期表.xlsx",
            kind: .sheet,
            version: 5,
            body: "原定交付日期：2026 年 6 月 12 日。\n拟议调整日期：2026 年 6 月 19 日（需双方书面确认）。\n联调阶段新增两轮安全与兼容性核验，预计耗时 5 个工作日。",
            sizeLabel: "28 KB",
            ownerId: "lin",
            isFavorite: true
        ),
        LibraryDoc(
            id: "doc-contract",
            spaceId: "qingyu",
            name: "青屿项目主合同.pdf",
            kind: .pdf,
            version: 2,
            body: "第 4.2 条：任何里程碑或交付日期变更，须由甲乙双方书面确认后方可生效。\n第 4.3 条：因新增合规或安全核验导致的顺延不构成违约，但需提前 5 个工作日书面告知。",
            sizeLabel: "412 KB",
            ownerId: "zhou",
            isFavorite: true
        ),
        LibraryDoc(
            id: "doc-notes",
            spaceId: "qingyu",
            name: "项目沟通纪要.md",
            kind: .doc,
            version: 1,
            body: "6 月 2 日周会纪要：\n1. 林澄负责核对合同并起草客户延期说明。\n2. 周宁负责分别验收合同核对稿（T-1）和客户说明稿（T-2）。\n3. 内部验收通过后，不会自动发送给客户。",
            sizeLabel: "6 KB",
            ownerId: "chen"
        )
    ]

    public static let works: [WorkItem] = {
        let now = Date()
        let t1 = WorkTask(
            id: "T-1",
            title: "合同条款核对",
            assigneeId: "lin",
            reviewerId: "zhou",
            fileIds: ["doc-contract", "doc-schedule"],
            stage: .approved,
            dueLabel: "今天 16:00",
            prerequisiteTaskId: nil,
            sessionId: "S-01",
            outputLanguage: .zh,
            versions: [
                DeliverableVersion(
                    version: 1,
                    text: "【合同条款核对 v1】\n1. 依据《青屿项目主合同》第 4.2 条，延期需双方书面确认后生效。\n2. 依据第 4.3 条，安全与兼容性核验顺延不构成违约，但须提前 5 个工作日书面通知。\n3. 依据《排期表》v5，原定交付日为 6 月 12 日，拟议日期为 6 月 19 日。",
                    createdAt: now.addingTimeInterval(-7200),
                    sessionId: "S-01",
                    traceId: "TR-1001A",
                    approvedAt: now.addingTimeInterval(-3600),
                    sourceVersions: ["doc-contract": 2, "doc-schedule": 5],
                    origin: .dshExecution
                )
            ],
            history: [
                TaskActivity(type: "assigned", actorId: "lin", timestamp: now.addingTimeInterval(-10800)),
                TaskActivity(type: "delivered", actorId: "lin", timestamp: now.addingTimeInterval(-7200), version: 1),
                TaskActivity(type: "approved", actorId: "zhou", timestamp: now.addingTimeInterval(-3600), version: 1)
            ]
        )

        let t2 = WorkTask(
            id: "T-2",
            title: "客户延期说明",
            assigneeId: "lin",
            reviewerId: "zhou",
            fileIds: ["doc-schedule", "doc-contract"],
            stage: .needsRevision,
            dueLabel: "今天 18:00",
            prerequisiteTaskId: "T-1",
            sessionId: "S-02",
            outputLanguage: .zh,
            versions: [
                DeliverableVersion(
                    version: 1,
                    text: "【青屿项目延期说明（客户沟通稿 v1）】\n尊敬的客户：\n因联调阶段新增安全与兼容性测试，青屿项目交付日期将调整为 2026 年 6 月 19 日，感谢您的理解与支持。",
                    createdAt: now.addingTimeInterval(-5400),
                    sessionId: "S-02",
                    traceId: "TR-2001B",
                    reviewNote: "不要把拟议日期写成单方面承诺。请补上原交付日（6 月 12 日），并写明“需双方书面确认后生效”。",
                    reviewExcerpt: "将调整为 2026 年 6 月 19 日",
                    sourceVersions: ["doc-schedule": 5, "doc-contract": 2],
                    origin: .dshExecution
                )
            ],
            history: [
                TaskActivity(type: "assigned", actorId: "lin", timestamp: now.addingTimeInterval(-10800)),
                TaskActivity(type: "delivered", actorId: "lin", timestamp: now.addingTimeInterval(-5400), version: 1),
                TaskActivity(type: "returned", actorId: "zhou", timestamp: now.addingTimeInterval(-1800), version: 1, note: "补上原交付日与书面确认条件")
            ]
        )

        return [
            WorkItem(
                id: "M-07",
                spaceId: "qingyu",
                title: "青屿项目延期说明",
                goal: "核对青屿项目主合同延期条款，并起草一份给客户的延期说明，由周宁分别验收。",
                ownerId: "lin",
                status: .active,
                tasks: [t1, t2],
                updatedAt: now.addingTimeInterval(-1800)
            )
        ]
    }()

    public static let rooms: [ChatRoom] = [
        ChatRoom(id: "bot:lin", spaceId: "qingyu", kind: .assistant, title: "Argo 助手", subtitle: "分配、回传与待办", participantIds: ["lin", "argo"]),
        ChatRoom(id: "bot:zhou", spaceId: "qingyu", kind: .assistant, title: "Argo 助手", subtitle: "分配、回传与待办", participantIds: ["zhou", "argo"]),
        ChatRoom(id: "bot:chen", spaceId: "qingyu", kind: .assistant, title: "Argo 助手", subtitle: "分配、回传与待办", participantIds: ["chen", "argo"]),
        ChatRoom(id: "bot:su", spaceId: "qingyu", kind: .assistant, title: "Argo 助手", subtitle: "分配、回传与待办", participantIds: ["su", "argo"]),
        ChatRoom(id: "bot:xu", spaceId: "qingyu", kind: .assistant, title: "Argo 助手", subtitle: "分配、回传与待办", participantIds: ["xu", "argo"]),
        ChatRoom(id: "dm:lin:zhou", spaceId: "qingyu", kind: .direct, title: "林澄 / 周宁", subtitle: "私信", participantIds: ["lin", "zhou"]),
        ChatRoom(id: "ch:island", spaceId: "qingyu", kind: .channel, title: "# 青屿项目组", subtitle: "项目进展、交付计划和客户反馈", participantIds: ["lin", "zhou", "chen", "su", "xu"]),
        ChatRoom(id: "ch:product", spaceId: "qingyu", kind: .channel, title: "# 产品与设计", subtitle: "需求与设计评审", participantIds: ["lin", "chen", "su"]),
        ChatRoom(id: "bot:lin:yunqi", spaceId: "yunqi-empty", kind: .assistant, title: "Argo 助手", subtitle: "云栖设计", participantIds: ["lin", "argo"])
    ]

    public static let messages: [ChatMessage] = {
        let now = Date()
        return [
            ChatMessage(
                id: "msg-1",
                roomId: "bot:lin",
                senderId: "argo",
                text: "M-07 · T-1 合同条款核对 v1 已由周宁验收通过。",
                timestamp: now.addingTimeInterval(-3600),
                workId: "M-07",
                taskId: "T-1",
                version: 1
            ),
            ChatMessage(
                id: "msg-2",
                roomId: "bot:lin",
                senderId: "argo",
                text: "周宁 退回了 M-07 · T-2 客户延期说明 v1：不要把拟议日期写成单方面承诺。请补上原交付日（6 月 12 日），并写明“需双方书面确认后生效”。",
                timestamp: now.addingTimeInterval(-1800),
                workId: "M-07",
                taskId: "T-2",
                version: 1
            ),
            ChatMessage(
                id: "msg-3",
                roomId: "bot:zhou",
                senderId: "argo",
                text: "已退回 M-07 · T-2 v1，等待林澄确认修改并生成 v2。",
                timestamp: now.addingTimeInterval(-1800),
                workId: "M-07",
                taskId: "T-2",
                version: 1
            ),
            ChatMessage(
                id: "msg-4",
                roomId: "dm:lin:zhou",
                senderId: "zhou",
                text: "T-1 合同条款我已签收通过；T-2 我在验收页标了“将调整”那句，补上原交付日和书面确认条件后发 v2 给我即可。",
                timestamp: now.addingTimeInterval(-1500)
            ),
            ChatMessage(
                id: "msg-5",
                roomId: "ch:island",
                senderId: "chen",
                text: "本周五例会前需要把客户延期说明内部定稿，大家注意在 Argo 验收页正式签收，聊天里说通过不算签收。",
                timestamp: now.addingTimeInterval(-4000)
            )
        ]
    }()

    public static let sessions: [PersonalSession] = [
        PersonalSession(
            id: "ps-1",
            spaceId: "qingyu",
            ownerId: "lin",
            title: "原交付日是哪天？",
            turns: [
                SessionTurn(
                    question: "原交付日是哪天？",
                    answer: "根据已授权资料核对结果：\n[排期表.xlsx v5] 原定交付日期：2026 年 6 月 12 日。",
                    fileIds: ["doc-schedule"],
                    timestamp: Date().addingTimeInterval(-9000)
                )
            ],
            updatedAt: Date().addingTimeInterval(-9000)
        )
    ]

    public static let platforms: [PlatformConnector] = [
        PlatformConnector(id: "github", spaceId: "qingyu", name: "GitHub", nameEn: "GitHub", categoryZh: "研发协作", categoryEn: "Engineering", scopeLabel: "argo-team / workspace · 只读", connected: true, sampleText: "#248 已合并 · 修复多语言切换后搜索结果丢失。\n#251 已合并 · 缩短资料预览加载时间。\n#257 待评审 · 离线恢复后重新核对执行记录。"),
        PlatformConnector(id: "jira", spaceId: "qingyu", name: "Jira", nameEn: "Jira", categoryZh: "迭代追踪", categoryEn: "Issues", scopeLabel: "ARGO 迭代看板 · 只读", connected: true, sampleText: "ARGO-83 资料检索已完成，ARGO-91 批注定位测试中。\nARGO-96 等待测试环境，许安将在周四前更新进度。"),
        PlatformConnector(id: "feishu", spaceId: "qingyu", name: "飞书", nameEn: "Feishu", categoryZh: "群纪要与文档", categoryEn: "Messaging & Docs", scopeLabel: "青屿项目群纪要 · 只读", connected: true, sampleText: "联调阶段增加两轮测试。林澄负责整理调整方案，周宁复核交付文案。\n周五项目例会需要讨论客户确认进度。"),
        PlatformConnector(id: "notion", spaceId: "qingyu", name: "Notion", nameEn: "Notion", categoryZh: "知识库", categoryEn: "Docs", scopeLabel: "产品规划与里程碑 · 只读", connected: true, sampleText: "Q2 里程碑：6 月 12 日原定交付，若新增两轮安全核验可顺延至 6 月 19 日。"),
        PlatformConnector(id: "gcal", spaceId: "qingyu", name: "谷歌日历", nameEn: "Google Calendar", categoryZh: "日程安排", categoryEn: "Calendar", scopeLabel: "项目评审日程 · 只读", connected: true, sampleText: "周四 10:00–10:30 产品评审，参会人林澄、陈嘉、苏晴。\n周五 15:00–16:00 客户沟通前内部定稿会。"),
        PlatformConnector(id: "gmail", spaceId: "qingyu", name: "Gmail", nameEn: "Gmail", categoryZh: "邮件往来", categoryEn: "Email", scopeLabel: "客户往来邮件 · 只读", connected: true, sampleText: "客户希望补充原交付日期和变更原因，并在本周五前收到正式书面说明。"),
        PlatformConnector(id: "slack", spaceId: "qingyu", name: "Slack", nameEn: "Slack", categoryZh: "团队频道", categoryEn: "Channels", scopeLabel: "未连接", connected: false, sampleText: "连接后可只读读取指定频道摘要。"),
        PlatformConnector(id: "figma", spaceId: "qingyu", name: "Figma", nameEn: "Figma", categoryZh: "设计评审", categoryEn: "Design", scopeLabel: "未连接", connected: false, sampleText: "连接后可只读读取设计稿评论与版本。")
    ]

    public static let runs: [AgentRun] = {
        let now = Date()
        return [
            AgentRun(
                id: "demo-0",
                spaceId: "qingyu",
                ownerId: "lin",
                title: "产品研发周报",
                prompt: "汇总本周 GitHub 和 Jira 的研发进展，结合飞书纪要，整理一份含风险和后续行动的周报。",
                platformIds: ["github", "jira", "feishu"],
                status: .completed,
                durationLabel: "5.8 s",
                summaryLine: "#248 已合并 · 修复多语言切换后搜索结果丢失。",
                resultBody: "进展摘要\n• #248 已合并 · 修复多语言切换后搜索结果丢失。 [1]\n• #251 已合并 · 缩短资料预览加载时间。 [1]\n• 联调阶段增加两轮测试，林澄负责整理调整方案，周宁复核交付文案。 [3]\n\n风险与待确认项\n• #257 待评审 · 离线恢复后重新核对执行记录。 [1]\n• ARGO-96 等待测试环境，许安将在周四前更新进度。 [2]\n\n下一步\n请各负责人核对未决事项，补充处理时间后更新项目进度。",
                createdAt: now.addingTimeInterval(-1200),
                triggerLabel: "手动"
            ),
            AgentRun(
                id: "demo-1",
                spaceId: "qingyu",
                ownerId: "lin",
                title: "项目例会准备",
                prompt: "结合谷歌日历、飞书和 Notion，整理本周四产品评审例会议程。",
                platformIds: ["gcal", "feishu", "notion"],
                status: .completed,
                durationLabel: "7.2 s",
                summaryLine: "周四 10:00–10:30 产品评审，参会人林澄、陈嘉、苏晴。",
                resultBody: "会议信息\n• 周四 10:00–10:30 产品评审（林澄、陈嘉、苏晴） [1]\n\n核心议题\n• 核对 Q2 里程碑与两轮安全核验窗口 [3]\n• 确认客户延期说明内部定稿节奏 [2]",
                createdAt: now.addingTimeInterval(-4800),
                triggerLabel: "手动"
            ),
            AgentRun(
                id: "demo-2",
                spaceId: "qingyu",
                ownerId: "lin",
                title: "迭代风险与待办清单",
                prompt: "检查 Notion 里程碑和 Jira 阻塞项，列出本周需要跟进的风险。",
                platformIds: ["notion", "jira"],
                status: .completed,
                durationLabel: "4.6 s",
                summaryLine: "ARGO-96 等待测试环境，许安将在周四前更新进度。",
                resultBody: "阻塞与风险\n• ARGO-96 等待测试环境（许安周四前更新） [2]\n• 新增安全核验需提前 5 个工作日书面通知客户 [1]",
                createdAt: now.addingTimeInterval(-9600),
                triggerLabel: "定时"
            ),
            AgentRun(
                id: "demo-3",
                spaceId: "qingyu",
                ownerId: "lin",
                title: "客户邮件回复草稿",
                prompt: "根据 Gmail 客户来信与排期表，起草一封礼貌清晰的回复草稿。",
                platformIds: ["gmail", "feishu"],
                status: .completed,
                durationLabel: "3.9 s",
                summaryLine: "客户希望补充原交付日期和变更原因，并在本周五前收到正式书面说明。",
                resultBody: "草稿建议\n• 明确原交付日期为 2026 年 6 月 12 日\n• 说明两轮安全与兼容性核验原因\n• 注明拟调整至 6 月 19 日并待双方书面确认生效 [1][2]",
                createdAt: now.addingTimeInterval(-14400),
                triggerLabel: "手动"
            )
        ]
    }()

    public static let automations: [AutomationPlan] = [
        AutomationPlan(
            id: "s-weekly",
            spaceId: "qingyu",
            ownerId: "lin",
            title: "每周产品研发周报",
            prompt: "汇总本周 GitHub 和 Jira 的研发进展，结合飞书纪要，生成产品研发周报草稿。",
            scheduleLabel: "每周五 15:30",
            nextRuns: ["本周五 15:30", "下周五 15:30", "两周后周五 15:30"],
            platformIds: ["github", "jira", "feishu"],
            enabled: true,
            lastRunLabel: "上周五 15:30 · 已完成"
        ),
        AutomationPlan(
            id: "s-risk",
            spaceId: "qingyu",
            ownerId: "lin",
            title: "每日迭代阻塞巡检",
            prompt: "巡检 Jira 阻塞项与 Notion 里程碑，整理当日需协调的风险清单。",
            scheduleLabel: "工作日 09:30",
            nextRuns: ["明日 09:30", "后日 09:30", "下周一 09:30"],
            platformIds: ["jira", "notion"],
            enabled: false,
            lastRunLabel: "已暂停"
        )
    ]

    public static let auditEvents: [AuditEvent] = [
        AuditEvent(spaceId: "qingyu", actorId: "lin", action: "创建事项分工", target: "M-07 青屿项目延期说明", timestamp: Date().addingTimeInterval(-10800)),
        AuditEvent(spaceId: "qingyu", actorId: "zhou", action: "验收通过", target: "M-07 · T-1 v1", timestamp: Date().addingTimeInterval(-3600)),
        AuditEvent(spaceId: "qingyu", actorId: "zhou", action: "要求修改", target: "M-07 · T-2 v1", timestamp: Date().addingTimeInterval(-1800))
    ]
}

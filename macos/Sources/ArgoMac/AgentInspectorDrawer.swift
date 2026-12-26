import AppKit
import SwiftUI
import ArgoCore

/// Argo "航海图" (Nautical Chart) Inspector Drawer:
/// Top: Real Argo "星舟" status + current voyage / task card.
/// Primary navigation (clear text sections, not Muse icon tabs):
/// 1. 航程 · 进度与结果 -> 活动记录 (Activity) | 动态与建议 (Feed & Ideas)
/// 2. 船舱 · 目标、记忆、审批 -> 目标 (Goals) | 审批 (Approvals) | 身份与记忆 (Identity) | 信箱 (Inbox)
struct AgentInspectorDrawer: View {
    @Bindable var store: ArgoStore
    let activeTicket: SuperAgentTicket?
    let boatState: ArgoStarboatState
    let onOpenSoul: () -> Void
    let onOpenMemory: () -> Void
    let onOpenActivity: (AgentActivityItem) -> Void
    let onOpenGoalDoc: (AgentGoalDocLink) -> Void
    let onStartSideChatFromEmail: (AgentInboxMessage) -> Void
    let onDiscussFeedItem: (AgentFeedItem) -> Void
    let onRunFeedItem: (AgentFeedItem) -> Void
    let onClose: () -> Void

    // Primary section: 0 = 航程 · 进度与结果, 1 = 船舱 · 目标、记忆、审批
    @State private var primarySection: Int = 0
    // Sub-tab inside 航程: 0 = Activity, 1 = Feed & Ideas
    @State private var voyageSubTab: Int = 0
    // Sub-tab inside 船舱: 0 = Goals, 1 = Approvals, 2 = Identity, 3 = Inbox
    @State private var cabinSubTab: Int = 0

    @State private var showScheduled: Bool = true
    @State private var showToday: Bool = true
    @State private var editingName: Bool = false
    @State private var draftName: String = ""
    @State private var expandedApprovalIds: Set<String> = []
    @State private var selectedGoalCategory: String = "全部"
    @State private var selectedGoalId: String?
    @State private var showNewGoalForm: Bool = false
    @State private var newGoalTitle: String = ""
    @State private var newGoalDesc: String = ""
    @State private var newGoalCategory: String = "项目交付"
    @State private var newGoalDocIds: Set<String> = []
    @State private var draftFeedInstructions: String = ""
    @State private var feedInstructionsLoaded: Bool = false
    @State private var newSubGoalText: String = ""
    @State private var newDiscussionText: String = ""
    @State private var reviewingIdea: AgentFeedItem? = nil
    @State private var reviewingIdeaPrompt: String = ""

    private var lang: AppLanguage { store.language }

    private var isConnected: Bool {
        if case .connected = store.dshState { return true }
        return false
    }

    private var currentVoyageStatusLabel: String {
        guard let tk = activeTicket else {
            return lang.t("待命 · 等待新航线", "Standing by")
        }
        if tk.stage == "working" {
            return store.liveAgentAction ?? lang.t("航行处理中", "Sailing")
        }
        if tk.outcome == "stopped_by_person" {
            return lang.t("已中断（未完成产出）", "Interrupted")
        }
        if tk.stage == "blocked" {
            return lang.t("停泊受阻 · 需处理", "Blocked · Needs attention")
        }
        if tk.needsAttention {
            return lang.t("停泊 · 待你确认", "Docked · Awaiting confirmation")
        }
        if tk.stage == "ended" && tk.outcome == "completed" {
            return lang.t("已靠岸完成", "Completed")
        }
        return lang.t("待机", "Ready")
    }

    var body: some View {
        VStack(spacing: 0) {
            // Top Bar: Nautical Chart Title + Close
            HStack(spacing: 8) {
                Image(systemName: "safari")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(ArgoStarboatPalette.deepSea)
                Text(lang.t("航海图", "Nautical Chart"))
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundStyle(ArgoPalette.ink)
                Spacer()
                Button(action: onClose) {
                    Image(systemName: "xmark")
                        .font(.system(size: 12.5, weight: .medium))
                        .foregroundStyle(ArgoPalette.secondary)
                        .frame(width: 26, height: 26)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text(lang.t("关闭航海图", "Close Nautical Chart")))
            }
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 8)

            // Argo "星舟" Status Header + Current Voyage Summary Card
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 12) {
                    ArgoStarboatMark(state: boatState, size: 52)

                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 6) {
                            Text(store.agentProfile.name)
                                .font(.system(size: 17, weight: .bold))
                                .foregroundStyle(ArgoPalette.ink)
                            Button {
                                primarySection = 1
                                cabinSubTab = 2
                                draftName = store.agentProfile.name
                                editingName = true
                            } label: {
                                Image(systemName: "pencil")
                                    .font(.system(size: 10.5, weight: .medium))
                                    .foregroundStyle(ArgoPalette.muted)
                                    .frame(width: 20, height: 20)
                                    .background(ArgoPalette.soft)
                                    .clipShape(Circle())
                            }
                            .buttonStyle(.plain)
                            .help(lang.t("修改助手名称", "Edit assistant name"))
                        }

                        HStack(spacing: 5) {
                            Circle()
                                .fill(isConnected ? ArgoPalette.good : ArgoPalette.warn)
                                .frame(width: 7, height: 7)
                            Text(isConnected ? store.dshState.label(lang) : lang.t("DSH 未连接", "DSH Offline"))
                                .font(.system(size: 11.5, weight: .medium))
                                .foregroundStyle(ArgoPalette.secondary)
                                .lineLimit(1)
                        }
                    }
                    Spacer()
                }

                // Current Route / Task Card (real state only)
                VStack(alignment: .leading, spacing: 5) {
                    HStack(spacing: 6) {
                        Text(lang.t("当前航线", "Current Route"))
                            .font(.system(size: 10.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.muted)
                        Spacer()
                        Text(currentVoyageStatusLabel)
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(
                                boatState == .needsAttention
                                    ? ArgoStarboatPalette.amberDock
                                    : (boatState == .working ? ArgoPalette.accent : ArgoPalette.secondary)
                            )
                            .lineLimit(1)
                    }

                    Text(activeTicket?.title ?? lang.t("Main chat", "Main chat"))
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(ArgoPalette.ink)
                        .lineLimit(1)

                    if let tk = activeTicket, !tk.toolSteps.isEmpty {
                        let done = tk.toolSteps.filter { $0.status == "completed" }.count
                        let outputs = tk.artifacts.filter(\.isOutput).count
                        Text(lang.t(
                            "步骤 \(done)/\(tk.toolSteps.count) 已确认 · 产物 \(outputs) 份",
                            "\(done)/\(tk.toolSteps.count) steps confirmed · \(outputs) outputs"
                        ))
                        .font(.system(size: 11))
                        .foregroundStyle(ArgoPalette.muted)
                    }

                    Text(lang.t(
                        "本地隔离演示（无服务端鉴权）· \(store.activeSpace.name) · \(store.currentUser.name)",
                        "Local demo isolation (no server auth) · \(store.activeSpace.name) · \(store.currentUser.name)"
                    ))
                    .font(.system(size: 10))
                    .foregroundStyle(ArgoPalette.muted)
                }
                .padding(10)
                .background(ArgoPalette.paper)
                .overlay(
                    RoundedRectangle(cornerRadius: 11)
                        .stroke(
                            boatState == .needsAttention
                                ? ArgoStarboatPalette.amberDock.opacity(0.45)
                                : ArgoPalette.line,
                            lineWidth: 1
                        )
                )
                .clipShape(RoundedRectangle(cornerRadius: 11))
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 12)

            // Primary Two-Section Text Switcher: 航程 · 进度与建议 | 船舱 · 目标、记忆、审批
            HStack(spacing: 8) {
                primarySectionBtn(
                    0,
                    title: lang.t("航程", "Voyage"),
                    subtitle: lang.t("进度与建议", "Progress & Ideas")
                )
                primarySectionBtn(
                    1,
                    title: lang.t("船舱", "Cabin"),
                    subtitle: lang.t("目标、记忆、审批", "Goals, Memory, Approvals")
                )
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 10)

            // Secondary Clear Text Sub-Entries (Feed & Inbox removed per enterprise alignment)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    if primarySection == 0 {
                        subTabPill(title: lang.t("活动记录", "Activity"), active: voyageSubTab == 0) { voyageSubTab = 0 }
                        subTabPill(title: lang.t("企业建议", "Ideas"), active: voyageSubTab == 1) { voyageSubTab = 1 }
                    } else {
                        subTabPill(title: lang.t("目标", "Goals"), active: cabinSubTab == 0) { cabinSubTab = 0 }
                        subTabPill(title: lang.t("审批", "Approvals"), active: cabinSubTab == 1) { cabinSubTab = 1 }
                        subTabPill(title: lang.t("身份与记忆", "Identity"), active: cabinSubTab == 2) { cabinSubTab = 2 }
                    }
                }
                .padding(.horizontal, 16)
            }
            .padding(.bottom, 10)

            Divider().overlay(ArgoPalette.line)

            // Section Body
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if primarySection == 0 {
                        if voyageSubTab == 0 {
                            activityTab
                        } else {
                            feedIdeasTab
                        }
                    } else {
                        switch cabinSubTab {
                        case 0: goalsTab
                        case 1: approvalsTab
                        default: identityTab
                        }
                    }
                }
                .padding(.horizontal, 18)
                .padding(.bottom, 24)
            }
        }
        .background(ArgoPalette.paper)
    }

    // MARK: - Tab 0: Activity

    private var activityTab: some View {
        VStack(alignment: .leading, spacing: 18) {
            // Scheduled Tasks Section
            VStack(alignment: .leading, spacing: 10) {
                Button {
                    withAnimation { showScheduled.toggle() }
                } label: {
                    HStack {
                        Text(lang.t("\(store.agentProfile.scheduledTasks.count) scheduled tasks", "\(store.agentProfile.scheduledTasks.count) scheduled tasks"))
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(ArgoPalette.ink)
                        Spacer()
                        Image(systemName: showScheduled ? "chevron.down" : "chevron.right")
                            .font(.system(size: 11.5))
                            .foregroundStyle(ArgoPalette.muted)
                    }
                }
                .buttonStyle(.plain)

                if showScheduled {
                    ForEach(store.agentProfile.scheduledTasks) { task in
                        HStack(spacing: 10) {
                            ZStack {
                                RoundedRectangle(cornerRadius: 8)
                                    .fill(ArgoPalette.soft)
                                    .frame(width: 34, height: 34)
                                Image(systemName: "calendar.badge.clock")
                                    .font(.system(size: 15))
                                    .foregroundStyle(task.enabled ? ArgoPalette.warn : ArgoPalette.muted)
                            }
                            VStack(alignment: .leading, spacing: 2) {
                                Text(task.title)
                                    .font(.system(size: 13, weight: .medium))
                                    .foregroundStyle(task.enabled ? ArgoPalette.ink : ArgoPalette.muted)
                                    .lineLimit(1)
                                Text("\(task.scheduleLabel) · \(task.cadence)")
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(ArgoPalette.secondary)
                            }
                            Spacer()
                            Button {
                                Task { await store.runScheduledTaskNow(id: task.id) }
                                onClose()
                            } label: {
                                Image(systemName: "play.fill")
                                    .font(.system(size: 10))
                                    .foregroundStyle(ArgoPalette.accent)
                                    .frame(width: 24, height: 24)
                                    .background(ArgoPalette.accentBg)
                                    .clipShape(Circle())
                            }
                            .buttonStyle(.plain)
                            .help(lang.t("立即运行一次", "Run now"))

                            Toggle("", isOn: Binding(
                                get: { task.enabled },
                                set: { val in Task { await store.toggleScheduledTask(id: task.id, enabled: val) } }
                            ))
                            .labelsHidden()
                            .toggleStyle(.switch)
                            .controlSize(.mini)
                        }
                    }

                    Button {
                        store.selectedDestination = .automations
                    } label: {
                        Text(lang.t("See all scheduled tasks", "See all scheduled tasks"))
                            .font(.system(size: 12.5, weight: .medium))
                            .foregroundStyle(ArgoPalette.secondary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 6)
                    }
                    .buttonStyle(.plain)
                }
            }

            Divider().overlay(ArgoPalette.line)

            // Today Activities
            VStack(alignment: .leading, spacing: 12) {
                Button {
                    withAnimation { showToday.toggle() }
                } label: {
                    HStack {
                        Text(lang.t("Today", "Today"))
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(ArgoPalette.ink)
                        Spacer()
                        Image(systemName: showToday ? "chevron.down" : "chevron.right")
                            .font(.system(size: 11.5))
                            .foregroundStyle(ArgoPalette.muted)
                    }
                }
                .buttonStyle(.plain)

                if showToday {
                    let items = store.agentProfile.activities
                    if items.isEmpty {
                        Text(lang.t("今天还没有执行活动，在左侧发消息即可实时记录。", "No activity recorded yet today."))
                            .font(.system(size: 12.5))
                            .foregroundStyle(ArgoPalette.muted)
                    } else {
                        ForEach(items) { act in
                            Button {
                                onOpenActivity(act)
                            } label: {
                                HStack(alignment: .top, spacing: 11) {
                                    RoundedRectangle(cornerRadius: 8)
                                        .fill(ArgoPalette.soft)
                                        .frame(width: 32, height: 32)
                                        .overlay(
                                            Image(systemName: act.status == "completed" ? "checkmark.circle" : (act.status == "interrupted" ? "pause.circle" : (act.status == "working" ? "arrow.triangle.2.circlepath" : "exclamationmark.circle")))
                                                .font(.system(size: 14))
                                                .foregroundStyle(act.status == "completed" ? ArgoPalette.ink : (act.status == "failed" ? Color.red : ArgoPalette.warn))
                                        )
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(act.title)
                                            .font(.system(size: 13.5, weight: .medium))
                                            .foregroundStyle(ArgoPalette.ink)
                                            .lineLimit(2)
                                        Text(act.subtitle)
                                            .font(.system(size: 12))
                                            .foregroundStyle(act.status == "interrupted" ? ArgoPalette.warn : (act.status == "failed" ? Color.red : ArgoPalette.secondary))
                                            .lineLimit(2)
                                        Text(shortTime(act.timestamp))
                                            .font(.system(size: 11))
                                            .foregroundStyle(ArgoPalette.muted)
                                    }
                                    Spacer()
                                    Image(systemName: "chevron.right")
                                        .font(.system(size: 10.5))
                                        .foregroundStyle(ArgoPalette.muted)
                                        .padding(.top, 4)
                                }
                                .padding(.vertical, 4)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }
        }
    }

    // MARK: - Tab 1: Goals (Category Filter + Create + Detail with ACTIVE Linked Docs)

    private var goalsTab: some View {
        let allGoals = store.agentProfile.goals ?? []
        let categories = ["全部"] + Array(Set(allGoals.map(\.category))).sorted()
        let filtered = selectedGoalCategory == "全部" ? allGoals : allGoals.filter { $0.category == selectedGoalCategory }

        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(lang.t("Goals 目标跟踪", "Goals"))
                    .font(.system(size: 14.5, weight: .semibold))
                    .foregroundStyle(ArgoPalette.ink)
                Spacer()
                Button {
                    showNewGoalForm.toggle()
                } label: {
                    Label(lang.t("新建", "New"), systemImage: "plus")
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(ArgoPalette.accent)
                }
                .buttonStyle(.plain)
            }

            if showNewGoalForm {
                VStack(alignment: .leading, spacing: 8) {
                    TextField(lang.t("目标标题", "Goal title"), text: $newGoalTitle)
                        .textFieldStyle(.plain)
                        .font(.system(size: 13))
                        .padding(8)
                        .background(ArgoPalette.paper)
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ArgoPalette.border, lineWidth: 1))
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                    TextField(lang.t("分类（如：项目交付 / 团队协作 / 个人研究）", "Category"), text: $newGoalCategory)
                        .textFieldStyle(.plain)
                        .font(.system(size: 12.5))
                        .padding(8)
                        .background(ArgoPalette.paper)
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ArgoPalette.border, lineWidth: 1))
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                    TextField(lang.t("目标说明", "Description"), text: $newGoalDesc)
                        .textFieldStyle(.plain)
                        .font(.system(size: 12.5))
                        .padding(8)
                        .background(ArgoPalette.paper)
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ArgoPalette.border, lineWidth: 1))
                        .clipShape(RoundedRectangle(cornerRadius: 8))

                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 5) {
                            ForEach(store.spaceDocs.filter { $0.canRead(userId: store.currentUserId) }) { doc in
                                let picked = newGoalDocIds.contains(doc.id)
                                Button {
                                    if picked { newGoalDocIds.remove(doc.id) } else { newGoalDocIds.insert(doc.id) }
                                } label: {
                                    Text((picked ? "✓ " : "+ ") + doc.name)
                                        .font(.system(size: 11))
                                        .foregroundStyle(picked ? ArgoPalette.accent : ArgoPalette.secondary)
                                        .padding(.horizontal, 8)
                                        .padding(.vertical, 4)
                                        .background(picked ? ArgoPalette.accentBg : ArgoPalette.soft)
                                        .clipShape(Capsule())
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }

                    HStack {
                        Button(lang.t("取消", "Cancel")) { showNewGoalForm = false; newGoalDocIds.removeAll() }
                            .buttonStyle(ArgoSecondaryButtonStyle())
                        Button(lang.t("创建目标", "Create")) {
                            let t = newGoalTitle.trimmingCharacters(in: .whitespacesAndNewlines)
                            guard !t.isEmpty else { return }
                            let d = newGoalDesc
                            let c = newGoalCategory
                            let links = store.spaceDocs
                                .filter { newGoalDocIds.contains($0.id) }
                                .map { AgentGoalDocLink(name: "《\($0.name)》v\($0.version)", path: $0.id, status: "ACTIVE") }
                            newGoalTitle = ""; newGoalDesc = ""; newGoalDocIds.removeAll(); showNewGoalForm = false
                            Task { await store.createAgentGoal(title: t, description: d, category: c, linkedDocs: links) }
                        }
                        .buttonStyle(ArgoPrimaryButtonStyle(fullWidth: true))
                    }
                }
                .padding(12)
                .background(ArgoPalette.surface)
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: 12))
            }

            // Category Pills
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(categories, id: \.self) { cat in
                        let active = selectedGoalCategory == cat
                        Button { selectedGoalCategory = cat } label: {
                            Text(cat)
                                .font(.system(size: 11.5, weight: active ? .semibold : .regular))
                                .foregroundStyle(active ? ArgoPalette.accent : ArgoPalette.secondary)
                                .padding(.horizontal, 9)
                                .padding(.vertical, 4)
                                .background(active ? ArgoPalette.accentBg : ArgoPalette.soft)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            // Goal List + Expanded Detail (Title, Description, ACTIVE Linked Docs)
            ForEach(filtered) { goal in
                let isExpanded = selectedGoalId == goal.id
                VStack(alignment: .leading, spacing: 8) {
                    Button {
                        withAnimation(.easeInOut(duration: 0.14)) {
                            selectedGoalId = isExpanded ? nil : goal.id
                        }
                    } label: {
                        HStack(alignment: .top, spacing: 8) {
                            Image(systemName: goal.status == "completed" ? "checkmark.circle.fill" : "target")
                                .font(.system(size: 13))
                                .foregroundStyle(goal.status == "completed" ? ArgoPalette.good : ArgoPalette.accent)
                                .padding(.top, 2)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(goal.title)
                                    .font(.system(size: 13.5, weight: .semibold))
                                    .foregroundStyle(ArgoPalette.ink)
                                    .multilineTextAlignment(.leading)
                                HStack(spacing: 6) {
                                    Text(goal.category)
                                        .font(.system(size: 10.5, weight: .medium))
                                        .foregroundStyle(ArgoPalette.secondary)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 2)
                                        .background(ArgoPalette.soft)
                                        .clipShape(Capsule())
                                    Text(lang.t("\(goal.linkedDocs.count) 份关联文档", "\(goal.linkedDocs.count) linked docs"))
                                        .font(.system(size: 11))
                                        .foregroundStyle(ArgoPalette.muted)
                                }
                            }
                            Spacer()
                            Image(systemName: isExpanded ? "chevron.down" : "chevron.right")
                                .font(.system(size: 10.5))
                                .foregroundStyle(ArgoPalette.muted)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)

                    if isExpanded {
                        if !goal.description.isEmpty {
                            Text(goal.description)
                                .font(.system(size: 12.5))
                                .foregroundStyle(ArgoPalette.secondary)
                                .lineSpacing(3)
                        }
                        if !goal.linkedDocs.isEmpty {
                            VStack(alignment: .leading, spacing: 6) {
                                Text(lang.t("关联文档", "Linked documents"))
                                    .font(.system(size: 11, weight: .semibold))
                                    .foregroundStyle(ArgoPalette.muted)
                                ForEach(goal.linkedDocs) { doc in
                                    Button {
                                        onOpenGoalDoc(doc)
                                    } label: {
                                        HStack(spacing: 8) {
                                            Image(systemName: "doc.text")
                                                .font(.system(size: 11.5))
                                                .foregroundStyle(ArgoPalette.accent)
                                            Text(doc.name)
                                                .font(.system(size: 12, weight: .medium))
                                                .foregroundStyle(ArgoPalette.ink)
                                                .lineLimit(1)
                                            Spacer()
                                            Text(doc.status)
                                                .font(.system(size: 9.5, weight: .bold))
                                                .foregroundStyle(doc.status == "ACTIVE" ? ArgoPalette.good : ArgoPalette.muted)
                                                .padding(.horizontal, 6)
                                                .padding(.vertical, 2)
                                                .background(doc.status == "ACTIVE" ? ArgoPalette.goodBg : ArgoPalette.soft)
                                                .clipShape(Capsule())
                                        }
                                        .padding(.horizontal, 9)
                                        .padding(.vertical, 6)
                                        .background(ArgoPalette.paper)
                                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ArgoPalette.line, lineWidth: 1))
                                        .clipShape(RoundedRectangle(cornerRadius: 8))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                        // Sub-goals
                        let subGoals = goal.subGoals ?? []
                        VStack(alignment: .leading, spacing: 5) {
                            Text(lang.t("子目标 (\(subGoals.filter(\.done).count)/\(subGoals.count))", "Sub-goals (\(subGoals.filter(\.done).count)/\(subGoals.count))"))
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(ArgoPalette.muted)
                            ForEach(subGoals) { sg in
                                Button {
                                    let updated = subGoals.map { x in
                                        x.id == sg.id ? AgentGoalSubGoal(id: x.id, title: x.title, done: !x.done, updatedAt: x.updatedAt) : x
                                    }
                                    Task { await store.updateAgentGoalSubGoals(id: goal.id, subGoals: updated) }
                                } label: {
                                    HStack(spacing: 6) {
                                        Image(systemName: sg.done ? "checkmark.square.fill" : "square")
                                            .font(.system(size: 11.5))
                                            .foregroundStyle(sg.done ? ArgoPalette.good : ArgoPalette.muted)
                                        Text(sg.title)
                                            .font(.system(size: 11.5))
                                            .strikethrough(sg.done)
                                            .foregroundStyle(sg.done ? ArgoPalette.muted : ArgoPalette.ink)
                                    }
                                }
                                .buttonStyle(.plain)
                            }
                            HStack(spacing: 6) {
                                TextField(lang.t("添加子目标…", "Add sub-goal…"), text: $newSubGoalText)
                                    .textFieldStyle(.roundedBorder)
                                    .font(.system(size: 11.5))
                                Button("+") {
                                    let t = newSubGoalText.trimmingCharacters(in: .whitespacesAndNewlines)
                                    guard !t.isEmpty else { return }
                                    newSubGoalText = ""
                                    let next = subGoals + [AgentGoalSubGoal(title: t, done: false)]
                                    Task { await store.updateAgentGoalSubGoals(id: goal.id, subGoals: next) }
                                }
                                .buttonStyle(.plain)
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(ArgoPalette.accent)
                            }
                        }

                        // Linked Runs (no Work Item required)
                        let runIds = goal.linkedRunIds ?? []
                        HStack(spacing: 6) {
                            Text(lang.t("关联运行 (\(runIds.count))", "Linked runs (\(runIds.count))"))
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(ArgoPalette.muted)
                            Spacer()
                            if let tk = activeTicket, !runIds.contains(tk.id) {
                                Button(lang.t("+ 关联当前运行", "+ Link current run")) {
                                    Task { await store.updateAgentGoalRuns(id: goal.id, linkedRunIds: runIds + [tk.id]) }
                                }
                                .buttonStyle(.plain)
                                .font(.system(size: 11, weight: .medium))
                                .foregroundStyle(ArgoPalette.accent)
                            }
                        }

                        // Goal Discussions
                        let discussions = goal.discussions ?? []
                        VStack(alignment: .leading, spacing: 5) {
                            Text(lang.t("讨论 (\(discussions.count))", "Discussion (\(discussions.count))"))
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(ArgoPalette.muted)
                            ForEach(discussions) { d in
                                Text("\(d.actorId): \(d.text)")
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(ArgoPalette.secondary)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 4)
                                    .background(ArgoPalette.paper)
                                    .clipShape(RoundedRectangle(cornerRadius: 6))
                            }
                            HStack(spacing: 6) {
                                TextField(lang.t("补充讨论…", "Add comment…"), text: $newDiscussionText)
                                    .textFieldStyle(.roundedBorder)
                                    .font(.system(size: 11.5))
                                Button(lang.t("发送", "Post")) {
                                    let t = newDiscussionText.trimmingCharacters(in: .whitespacesAndNewlines)
                                    guard !t.isEmpty else { return }
                                    newDiscussionText = ""
                                    Task { await store.addAgentGoalDiscussion(id: goal.id, text: t) }
                                }
                                .buttonStyle(.plain)
                                .font(.system(size: 11.5, weight: .medium))
                                .foregroundStyle(ArgoPalette.accent)
                            }
                        }

                        HStack {
                            Spacer()
                            if goal.status == "active" {
                                Button(lang.t("暂停", "Pause")) {
                                    Task { await store.updateAgentGoalStatus(id: goal.id, status: "paused") }
                                }
                                .buttonStyle(.plain)
                                .font(.system(size: 11.5, weight: .medium))
                                .foregroundStyle(ArgoPalette.secondary)
                            }
                            Button(goal.status == "completed" ? lang.t("重新激活", "Reopen") : lang.t("标记完成", "Mark done")) {
                                Task { await store.updateAgentGoalStatus(id: goal.id, status: goal.status == "completed" ? "active" : "completed") }
                            }
                            .buttonStyle(.plain)
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundStyle(ArgoPalette.accent)
                        }
                    }
                }
                .padding(12)
                .background(ArgoPalette.surface)
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: 12))
            }
        }
    }

    // MARK: - Tab 2: Approvals History (Action · Target · Purpose · Scope · Time -> Technical Details)

    private var approvalsTab: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(lang.t("Approvals history", "Approvals history"))
                .font(.system(size: 14.5, weight: .semibold))
                .foregroundStyle(ArgoPalette.ink)

            ForEach(store.agentProfile.approvals) { item in
                let isDenied = item.scope == "denied"
                let techOpen = expandedApprovalIds.contains(item.id)
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .top, spacing: 11) {
                        RoundedRectangle(cornerRadius: 8)
                            .fill(isDenied ? Color.red.opacity(0.12) : ArgoPalette.soft)
                            .frame(width: 32, height: 32)
                            .overlay(
                                Image(systemName: isDenied ? "hand.raised.fill" : approvalIcon(item.kind))
                                    .font(.system(size: 14))
                                    .foregroundStyle(isDenied ? Color.red : ArgoPalette.secondary)
                            )
                        VStack(alignment: .leading, spacing: 4) {
                            Text(
                                (item.action != nil && item.target != nil)
                                    ? "\(item.action!) · \(item.target!)"
                                    : item.title
                            )
                            .font(.system(size: 13.5, weight: .semibold))
                            .foregroundStyle(isDenied ? Color.red : ArgoPalette.ink)
                            Text(item.purpose ?? item.detail)
                                .font(.system(size: 12))
                                .foregroundStyle(ArgoPalette.secondary)
                                .lineLimit(3)
                            HStack {
                                Text("\(scopeLabel(item.scope)) · \(shortTime(item.timestamp))")
                                    .font(.system(size: 11))
                                    .foregroundStyle(isDenied ? Color.red.opacity(0.85) : ArgoPalette.muted)
                                Spacer()
                                if let tech = item.technicalDetail, !tech.isEmpty {
                                    Button {
                                        if techOpen { expandedApprovalIds.remove(item.id) }
                                        else { expandedApprovalIds.insert(item.id) }
                                    } label: {
                                        Text(techOpen ? lang.t("收起技术详情", "Hide details") : lang.t("技术详情", "Technical details"))
                                            .font(.system(size: 10.5))
                                            .foregroundStyle(ArgoPalette.muted)
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                        Spacer()
                    }
                    if techOpen, let tech = item.technicalDetail {
                        Text(tech)
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundStyle(ArgoPalette.secondary)
                            .padding(8)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(ArgoPalette.paper)
                            .clipShape(RoundedRectangle(cornerRadius: 6))
                    }
                }
                .padding(12)
                .background(ArgoPalette.surface)
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(isDenied ? Color.red.opacity(0.35) : ArgoPalette.line, lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: 12))
            }
        }
    }

    // MARK: - Tab 2: Identity (Name + Red SOUL & Blue MEMORY Gradient Cards)

    private var identityTab: some View {
        VStack(alignment: .leading, spacing: 16) {
            // Editable Name Card
            VStack(alignment: .leading, spacing: 10) {
                if editingName {
                    TextField(lang.t("助手名称", "Assistant name"), text: $draftName)
                        .textFieldStyle(.plain)
                        .font(.system(size: 14, weight: .medium))
                        .padding(9)
                        .background(ArgoPalette.paper)
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(ArgoPalette.border, lineWidth: 1))
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                    HStack {
                        Button(lang.t("取消", "Cancel")) { editingName = false }
                            .buttonStyle(ArgoSecondaryButtonStyle())
                        Button(lang.t("保存", "Save")) {
                            let newName = draftName.trimmingCharacters(in: .whitespacesAndNewlines)
                            if !newName.isEmpty {
                                Task { await store.updateAgentIdentity(name: newName) }
                            }
                            editingName = false
                        }
                        .buttonStyle(ArgoPrimaryButtonStyle(fullWidth: true))
                    }
                } else {
                    Text(store.agentProfile.name)
                        .font(.system(size: 14.5, weight: .medium))
                        .foregroundStyle(ArgoPalette.ink)
                    Button {
                        draftName = store.agentProfile.name
                        editingName = true
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: "pencil")
                                .font(.system(size: 12))
                            Text(lang.t("Edit", "Edit"))
                                .font(.system(size: 13, weight: .medium))
                        }
                        .foregroundStyle(ArgoPalette.ink)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                        .background(ArgoPalette.soft)
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(14)
            .background(ArgoPalette.surface)
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(ArgoPalette.line, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 16))

            // Argo Nautical Identity Cards: SOUL (Deep Sea & Warm Gold) & MEMORY (Deep Sea & Cyan)
            HStack(spacing: 12) {
                identityGradientCard(
                    title: lang.t("组织/空间规范", "ORG SOUL"),
                    subtitle: lang.t("空间隔离 · \(store.activeSpace.name)", "SPACE · \(store.activeSpace.name)"),
                    dateLabel: shortDate(store.agentProfile.soulUpdatedAt),
                    colors: [ArgoStarboatPalette.deepSea, Color(hex: 0x1B3B5A), Color(hex: 0x3D4C5E)],
                    accentColor: ArgoStarboatPalette.warmGold,
                    action: onOpenSoul
                )
                identityGradientCard(
                    title: lang.t("个人私有记忆", "PRIVATE MEMORY"),
                    subtitle: lang.t("仅本人可见 · \(store.currentUser.name)", "PRIVATE · \(store.currentUser.name)"),
                    dateLabel: shortDate(store.agentProfile.memoryUpdatedAt),
                    colors: [Color(hex: 0x0E2A42), Color(hex: 0x164E63), Color(hex: 0x0C4A6E)],
                    accentColor: ArgoStarboatPalette.cyan,
                    action: onOpenMemory
                )
            }

            Text(lang.t(
                "组织/空间规范与个人私有记忆分开存储。个人记忆仅本人可见，不会自动汇总到企业建议中。",
                "Org/space norms and personal memory are stored separately. Personal memory is private and never auto-aggregated into Ideas."
            ))
            .font(.system(size: 11.5))
            .foregroundStyle(ArgoPalette.muted)
            .lineSpacing(3)
        }
    }

    // MARK: - Tab 4: Enterprise Ideas (Sourced, reviewable draft gate, zero Feed)

    private var feedIdeasTab: some View {
        let items = (store.agentProfile.feedItems ?? []).filter { $0.kind == "idea" && $0.feedback != "not_interested" }
        return VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(lang.t("建议生成指令", "Ideas instructions"))
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(ArgoPalette.ink)
                    Spacer()
                    Button(lang.t("保存偏好", "Save")) {
                        Task { await store.saveFeedInstructions(draftFeedInstructions) }
                    }
                    .buttonStyle(.plain)
                    .font(.system(size: 11.5, weight: .medium))
                    .foregroundStyle(ArgoPalette.accent)
                }

                TextField(
                    lang.t("设定企业建议的关注重点（例如：只关注本周交付风险与阻塞项）…", "Guide future enterprise Ideas…"),
                    text: $draftFeedInstructions,
                    axis: .vertical
                )
                .lineLimit(2...4)
                .textFieldStyle(.roundedBorder)
                .font(.system(size: 12))

                Button {
                    Task {
                        await store.saveFeedInstructions(draftFeedInstructions)
                        await store.generateFeedAndIdeas()
                    }
                } label: {
                    HStack(spacing: 6) {
                        if store.feedGenerating {
                            ProgressView().controlSize(.small)
                        } else {
                            Image(systemName: "sparkles").font(.system(size: 11.5))
                        }
                        Text(store.feedGenerating
                             ? lang.t("正在基于授权来源生成…", "Generating from sources…")
                             : lang.t("基于授权来源生成企业建议", "Generate sourced Ideas"))
                            .font(.system(size: 12, weight: .medium))
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 7)
                    .background(ArgoPalette.accent)
                    .foregroundStyle(.white)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                }
                .buttonStyle(.plain)
                .disabled(store.feedGenerating)

                if let err = store.feedError {
                    Text(err)
                        .font(.system(size: 11.5))
                        .foregroundStyle(ArgoPalette.bad)
                }
            }
            .padding(12)
            .background(ArgoPalette.surface)
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .onAppear {
                if !feedInstructionsLoaded {
                    draftFeedInstructions = store.agentProfile.feedInstructions ?? ""
                    feedInstructionsLoaded = true
                }
            }

            // Reviewable draft gate before executing any Idea (zero side effects until confirmed)
            if let idea = reviewingIdea {
                VStack(alignment: .leading, spacing: 8) {
                    Text(lang.t("审阅采纳草稿（确认前不会发起执行）", "Review adoption draft (no execution until confirmed)"))
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(ArgoPalette.accent)
                    Text(idea.title)
                        .font(.system(size: 11.5))
                        .foregroundStyle(ArgoPalette.muted)
                    TextField("", text: $reviewingIdeaPrompt, axis: .vertical)
                        .lineLimit(2...5)
                        .textFieldStyle(.roundedBorder)
                        .font(.system(size: 12))
                    HStack(spacing: 8) {
                        Button(lang.t("取消", "Cancel")) {
                            reviewingIdea = nil
                        }
                        .buttonStyle(.plain)
                        .font(.system(size: 11.5))
                        .foregroundStyle(ArgoPalette.secondary)
                        Spacer()
                        Button(lang.t("确认并开始执行", "Confirm & run")) {
                            let finalPrompt = reviewingIdeaPrompt.trimmingCharacters(in: .whitespacesAndNewlines)
                            guard !finalPrompt.isEmpty else { return }
                            var adopted = idea
                            adopted.actionPrompt = finalPrompt
                            adopted.suggestedPrompt = finalPrompt
                            reviewingIdea = nil
                            Task { await store.setFeedAdoption(id: idea.id, adoptionState: "adopted") }
                            onRunFeedItem(adopted)
                        }
                        .buttonStyle(.plain)
                        .font(.system(size: 11.5, weight: .semibold))
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(ArgoPalette.accent)
                        .foregroundStyle(.white)
                        .clipShape(Capsule())
                    }
                }
                .padding(12)
                .background(ArgoPalette.surface)
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.accent, lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: 12))
            }

            if items.isEmpty {
                Text(lang.t(
                    "暂无有来源的企业建议。点击上方按钮后将仅依据当前用户有权访问的空间目标、运行与授权文档生成；无依据不造卡片。",
                    "No sourced Ideas yet. Click above to generate strictly from accessible goals, runs, and authorized docs."
                ))
                .font(.system(size: 12))
                .foregroundStyle(ArgoPalette.muted)
                .lineSpacing(3)
            } else {
                ForEach(items) { item in
                    feedItemCard(item)
                }
            }
        }
    }

    private func feedItemCard(_ item: AgentFeedItem) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                Text("IDEA")
                    .font(.system(size: 9.5, weight: .bold))
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(ArgoPalette.accent.opacity(0.14))
                    .foregroundStyle(ArgoPalette.accent)
                    .clipShape(Capsule())
                Text(item.category)
                    .font(.system(size: 11))
                    .foregroundStyle(ArgoPalette.muted)
                Spacer()
                Button {
                    Task { await store.toggleFeedLike(id: item.id) }
                } label: {
                    Image(systemName: item.liked ? "heart.fill" : "heart")
                        .font(.system(size: 12))
                        .foregroundStyle(item.liked ? ArgoPalette.bad : ArgoPalette.muted)
                }
                .buttonStyle(.plain)
            }

            Text(item.title)
                .font(.system(size: 13.5, weight: .semibold))
                .foregroundStyle(ArgoPalette.ink)
            Text(item.summary)
                .font(.system(size: 12))
                .foregroundStyle(ArgoPalette.secondary)
                .lineSpacing(3)

            if let rationale = item.rationale, !rationale.isEmpty {
                Text(lang.t("理由：\(rationale)", "Rationale: \(rationale)"))
                    .font(.system(size: 11.5))
                    .foregroundStyle(ArgoPalette.ink)
                    .padding(6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(ArgoPalette.paper)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
            }

            if let sources = item.sources, !sources.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 4) {
                        ForEach(sources) { src in
                            Text("[\(src.kind)] \(src.label)")
                                .font(.system(size: 10.5))
                                .foregroundStyle(ArgoPalette.muted)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(ArgoPalette.soft)
                                .clipShape(Capsule())
                        }
                    }
                }
            }

            HStack(spacing: 8) {
                Button(lang.t("讨论", "Discuss")) {
                    onDiscussFeedItem(item)
                }
                .buttonStyle(.plain)
                .font(.system(size: 11.5, weight: .medium))
                .padding(.horizontal, 9)
                .padding(.vertical, 4)
                .background(ArgoPalette.soft)
                .foregroundStyle(ArgoPalette.ink)
                .clipShape(Capsule())

                if let prompt = item.effectivePrompt, !prompt.isEmpty {
                    Button(lang.t("采纳为草稿", "Adopt as draft")) {
                        reviewingIdea = item
                        reviewingIdeaPrompt = prompt
                        Task { await store.setFeedAdoption(id: item.id, adoptionState: "drafted") }
                    }
                    .buttonStyle(.plain)
                    .font(.system(size: 11.5, weight: .semibold))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .background(ArgoPalette.accent)
                    .foregroundStyle(.white)
                    .clipShape(Capsule())
                }

                Spacer()

                Menu {
                    Button(lang.t("更多类似", "More like this")) {
                        Task { await store.setFeedFeedback(id: item.id, feedback: "more_like_this") }
                    }
                    Button(lang.t("不感兴趣", "Not interested")) {
                        Task { await store.setFeedFeedback(id: item.id, feedback: "not_interested") }
                    }
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.system(size: 12))
                        .foregroundStyle(ArgoPalette.muted)
                        .frame(width: 22, height: 22)
                }
                .menuStyle(.borderlessButton)
            }
        }
        .padding(12)
        .background(ArgoPalette.surface)
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }

    // MARK: - Tab 5: Inbox (Honest state: no external mailbox configured yet)

    private var inboxTab: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Image(systemName: "envelope.badge.shield.half.filled")
                        .font(.system(size: 16))
                        .foregroundStyle(ArgoPalette.muted)
                    Text(lang.t("Inbox 邮箱状态", "Assistant Inbox"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(ArgoPalette.ink)
                }

                Text(lang.t(
                    "当前未配置助手外部邮箱，外部邮件收发能力尚未接入与验证。如需后续接入企业邮箱，需另行配置受控邮件网关与发信审批策略。",
                    "No external assistant mailbox is configured yet. External email send/receive is not enabled or verified."
                ))
                .font(.system(size: 12.5))
                .foregroundStyle(ArgoPalette.secondary)
                .lineSpacing(4)

                HStack(spacing: 6) {
                    Text(lang.t("接管策略", "Policy"))
                        .font(.system(size: 11.5))
                        .foregroundStyle(ArgoPalette.muted)
                    Spacer()
                    ForEach(["auto", "observe", "off"], id: \.self) { mode in
                        let active = store.superagentPolicy.acceptMode == mode
                        Button {
                            Task { await store.setSuperagentAcceptMode(mode) }
                        } label: {
                            Text(mode.uppercased())
                                .font(.system(size: 10, weight: active ? .bold : .medium))
                                .foregroundStyle(active ? .white : ArgoPalette.secondary)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(active ? ArgoPalette.accent : ArgoPalette.soft)
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(14)
            .background(ArgoPalette.surface)
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(ArgoPalette.line, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 14))
        }
    }

    // MARK: - Helper Views

    private func primarySectionBtn(_ idx: Int, title: String, subtitle: String) -> some View {
        let active = primarySection == idx
        return Button {
            withAnimation(.easeInOut(duration: 0.14)) {
                primarySection = idx
            }
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(active ? .white : ArgoPalette.ink)
                Text(subtitle)
                    .font(.system(size: 10.5))
                    .foregroundStyle(active ? ArgoStarboatPalette.cyan : ArgoPalette.muted)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 11)
            .padding(.vertical, 8)
            .background(active ? ArgoStarboatPalette.deepSea : ArgoPalette.soft)
            .overlay(
                RoundedRectangle(cornerRadius: 11)
                    .stroke(active ? ArgoStarboatPalette.cyan.opacity(0.45) : ArgoPalette.line, lineWidth: 1)
            )
            .clipShape(RoundedRectangle(cornerRadius: 11))
        }
        .buttonStyle(.plain)
    }

    private func subTabPill(title: String, active: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 12, weight: active ? .semibold : .medium))
                .foregroundStyle(active ? ArgoStarboatPalette.deepSea : ArgoPalette.secondary)
                .padding(.horizontal, 11)
                .padding(.vertical, 5)
                .background(active ? ArgoStarboatPalette.cyan.opacity(0.24) : ArgoPalette.soft)
                .overlay(
                    Capsule()
                        .stroke(active ? ArgoStarboatPalette.cyan.opacity(0.65) : Color.clear, lineWidth: 1)
                )
                .clipShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    private func identityGradientCard(
        title: String,
        subtitle: String,
        dateLabel: String,
        colors: [Color],
        accentColor: Color = ArgoStarboatPalette.warmGold,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            VStack(alignment: .leading) {
                Text(title)
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(.white)
                Text(subtitle)
                    .font(.system(size: 9.5, weight: .medium))
                    .foregroundStyle(accentColor.opacity(0.92))
                    .tracking(0.4)
                Spacer()
                HStack {
                    Text(dateLabel)
                        .font(.system(size: 12, weight: .medium, design: .monospaced))
                        .foregroundStyle(.white.opacity(0.88))
                    Spacer()
                    Image(systemName: "sparkle")
                        .font(.system(size: 13))
                        .foregroundStyle(accentColor)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity)
            .frame(height: 142)
            .background(
                LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 16)
                    .stroke(accentColor.opacity(0.32), lineWidth: 1)
            )
            .clipShape(RoundedRectangle(cornerRadius: 16))
            .shadow(color: ArgoStarboatPalette.deepSea.opacity(0.2), radius: 8, y: 4)
        }
        .buttonStyle(.plain)
    }

    private func approvalIcon(_ kind: String) -> String {
        switch kind {
        case "web": return "globe"
        case "shell": return "terminal"
        case "subagent": return "sparkles"
        default: return "doc.text"
        }
    }

    private func scopeLabel(_ scope: String) -> String {
        switch scope {
        case "always_allowed": return lang.t("Always allowed", "Always allowed")
        case "denied": return lang.t("Denied", "Denied")
        default: return lang.t("Allowed once", "Allowed once")
        }
    }

    private func shortTime(_ iso: String) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = f.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) ?? Date()
        let out = DateFormatter()
        out.dateFormat = "h:mm a"
        return out.string(from: date)
    }

    private func shortDate(_ iso: String) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = f.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) ?? Date()
        let out = DateFormatter()
        out.dateFormat = "MM.dd.yy"
        return out.string(from: date)
    }
}

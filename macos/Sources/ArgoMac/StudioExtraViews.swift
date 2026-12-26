import SwiftUI
import ArgoCore

// MARK: - Platform Visual Helper

enum PlatformIconStyle {
    static func color(for id: String) -> Color {
        switch id {
        case "github": return Color(hex: 0x24292F)
        case "jira": return Color(hex: 0x2684FF)
        case "feishu": return Color(hex: 0x00B6F0)
        case "notion": return Color(hex: 0x1C2436)
        case "gcal": return Color(hex: 0x4285F4)
        case "gmail": return Color(hex: 0xEA4335)
        case "slack": return Color(hex: 0x611F69)
        case "figma": return Color(hex: 0xA259FF)
        default: return ArgoPalette.accent
        }
    }

    static func symbol(for id: String) -> String {
        switch id {
        case "github": return "chevron.left.forwardslash.chevron.right"
        case "jira": return "square.stack.3d.up"
        case "feishu": return "paperplane.fill"
        case "notion": return "doc.text"
        case "gcal": return "calendar"
        case "gmail": return "envelope.fill"
        case "slack": return "number"
        case "figma": return "paintbrush.pointed.fill"
        default: return "app.connected.to.app.below.fill"
        }
    }
}

// MARK: - 1. Panorama View (执行全景 — matches Argo-执行全景.png)

struct PanoramaView: View {
    @Bindable var store: ArgoStore
    let onNewTask: () -> Void
    let onTurnIntoWork: (WorkDraftPrefill) -> Void

    @State private var filterStatus: RunStatus? = nil
    @State private var query: String = ""
    @State private var sideBySide: Bool = true
    @State private var comparedIds: [String] = []
    @State private var inspectedRun: AgentRun?

    private var lang: AppLanguage { store.language }

    private var filteredRuns: [AgentRun] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return store.spaceRuns.filter { run in
            let matchesStatus = filterStatus == nil || run.status == filterStatus
            let matchesQuery = q.isEmpty || run.title.lowercased().contains(q) || run.summaryLine.lowercased().contains(q)
            return matchesStatus && matchesQuery
        }
    }

    private var activeComparedRuns: [AgentRun] {
        let valid = comparedIds.compactMap { id in filteredRuns.first(where: { $0.id == id }) }
        if !valid.isEmpty { return valid }
        return Array(filteredRuns.prefix(3))
    }

    private var myAssignedTasks: [(WorkItem, WorkTask)] {
        store.spaceWorks.flatMap { work in
            work.tasks.filter { $0.assigneeId == store.currentUserId }.map { (work, $0) }
        }
    }

    var body: some View {
        if store.executionMode == .live {
            SuperAgentWorkbenchView(store: store, onConvertToWork: onTurnIntoWork)
        } else {
            offlinePanoramaBody
        }
    }

    private var offlinePanoramaBody: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                // Header
                HStack {
                    Text(lang.t("执行全景", "Execution Panorama"))
                        .font(.system(size: 22, weight: .bold))
                        .foregroundStyle(ArgoPalette.ink)
                    Spacer()
                    Button(action: onNewTask) {
                        HStack(spacing: 5) {
                            Image(systemName: "plus")
                            Text(lang.t("新建任务", "New task"))
                        }
                    }
                    .buttonStyle(ArgoPrimaryButtonStyle())
                }

                // Filter & Search bar
                HStack(spacing: 8) {
                    statusChip(nil, lang.t("全部", "All"))
                    statusChip(.running, lang.t("执行中 0", "Running 0"))
                    statusChip(.completed, lang.t("已完成", "Completed"))
                    statusChip(.archived, lang.t("归档", "Archived"))
                    Spacer()
                    HStack(spacing: 6) {
                        Image(systemName: "magnifyingglass")
                            .font(.system(size: 12))
                            .foregroundStyle(ArgoPalette.muted)
                        TextField(lang.t("搜索任务、平台或结果", "Search runs, apps, or results"), text: $query)
                            .textFieldStyle(.plain)
                            .font(.system(size: 13))
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .frame(width: 230)
                    .background(ArgoPalette.soft)
                    .overlay(RoundedRectangle(cornerRadius: 9).stroke(ArgoPalette.line, lineWidth: 1))
                    .clipShape(RoundedRectangle(cornerRadius: 9))
                }

                // Section header + view toggle
                HStack {
                    Text(lang.t("平台调度  \(filteredRuns.count)", "Platform runs  \(filteredRuns.count)"))
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(ArgoPalette.ink)
                    Spacer()
                    Button(lang.t("最近三项", "Latest 3")) {
                        comparedIds = Array(filteredRuns.prefix(3).map(\.id))
                    }
                    .buttonStyle(.plain)
                    .font(.system(size: 12.5, weight: .medium))
                    .foregroundStyle(ArgoPalette.accent)

                    HStack(spacing: 2) {
                        Button { sideBySide = false } label: {
                            Image(systemName: "list.bullet")
                                .font(.system(size: 13))
                                .foregroundStyle(!sideBySide ? ArgoPalette.accent : ArgoPalette.muted)
                                .frame(width: 28, height: 26)
                                .background(!sideBySide ? ArgoPalette.accentBg : Color.clear)
                                .clipShape(RoundedRectangle(cornerRadius: 6))
                        }
                        .buttonStyle(.plain)
                        Button { sideBySide = true } label: {
                            Image(systemName: "rectangle.split.3x1")
                                .font(.system(size: 13))
                                .foregroundStyle(sideBySide ? ArgoPalette.accent : ArgoPalette.muted)
                                .frame(width: 28, height: 26)
                                .background(sideBySide ? ArgoPalette.accentBg : Color.clear)
                                .clipShape(RoundedRectangle(cornerRadius: 6))
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(2)
                    .background(ArgoPalette.soft)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                }

                // Selectable chips (max 3)
                if sideBySide && !filteredRuns.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(lang.t("\(activeComparedRuns.count) / 3 · 再选一项会替换最先选中的任务。", "\(activeComparedRuns.count) / 3 · Selecting a fourth replaces the earliest one."))
                            .font(.system(size: 12))
                            .foregroundStyle(ArgoPalette.muted)

                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 8) {
                                ForEach(filteredRuns) { run in
                                    let chosen = activeComparedRuns.contains(where: { $0.id == run.id })
                                    Button {
                                        toggleCompare(run.id)
                                    } label: {
                                        HStack(spacing: 5) {
                                            if chosen {
                                                Image(systemName: "checkmark").font(.system(size: 10.5, weight: .bold))
                                            }
                                            Text(run.title).font(.system(size: 12.5, weight: chosen ? .semibold : .regular))
                                        }
                                        .foregroundStyle(chosen ? ArgoPalette.accent : ArgoPalette.secondary)
                                        .padding(.horizontal, 11)
                                        .padding(.vertical, 6)
                                        .background(chosen ? ArgoPalette.accentBg : ArgoPalette.paper)
                                        .overlay(Capsule().stroke(chosen ? ArgoPalette.accent.opacity(0.35) : ArgoPalette.line, lineWidth: 1))
                                        .clipShape(Capsule())
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    }

                    // 3-Column Side-by-Side Comparison Grid (matching Argo-执行全景.png)
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 270), spacing: 14)], spacing: 14) {
                        ForEach(activeComparedRuns) { run in
                            panoramaCard(run)
                        }
                    }
                } else if !filteredRuns.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(filteredRuns) { run in
                            Button { inspectedRun = run } label: {
                                HStack(spacing: 12) {
                                    ArgoStatusBadge(text: run.status.label(lang), color: ArgoPalette.good, systemImage: "checkmark.circle.fill")
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(run.title).font(.system(size: 14, weight: .semibold)).foregroundStyle(ArgoPalette.ink)
                                        Text(run.summaryLine).font(.system(size: 12.5)).foregroundStyle(ArgoPalette.muted).lineLimit(1)
                                    }
                                    Spacer()
                                    Text(run.durationLabel).font(.system(size: 12, design: .monospaced)).foregroundStyle(ArgoPalette.muted)
                                    Image(systemName: "chevron.right").font(.system(size: 11)).foregroundStyle(ArgoPalette.muted)
                                }
                                .padding(.vertical, 12)
                                .padding(.horizontal, 10)
                                .argoHover(cornerRadius: 10)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            Rectangle().fill(ArgoPalette.line).frame(height: 1)
                        }
                    }
                } else {
                    Text(lang.t("当前空间暂无调度记录。", "No platform runs in this space yet."))
                        .font(.system(size: 13.5))
                        .foregroundStyle(ArgoPalette.muted)
                        .padding(.vertical, 24)
                }

                // My assigned team tasks underneath
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text(lang.t("我经办的任务", "My assigned tasks"))
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(ArgoPalette.ink)
                        Spacer()
                        Button(lang.t("全部事项 >", "All work >")) {
                            store.selectedDestination = .work
                        }
                        .buttonStyle(.plain)
                        .font(.system(size: 12.5, weight: .medium))
                        .foregroundStyle(ArgoPalette.accent)
                    }

                    ForEach(myAssignedTasks, id: \.1.id) { work, task in
                        Button {
                            store.selectedWorkId = work.id
                            store.selectedTaskId = task.id
                            store.selectedDestination = .work
                        } label: {
                            HStack(spacing: 12) {
                                ZStack {
                                    RoundedRectangle(cornerRadius: 9).fill(ArgoPalette.accentBg).frame(width: 34, height: 34)
                                    Image(systemName: "doc.text").font(.system(size: 14)).foregroundStyle(ArgoPalette.accent)
                                }
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(task.id) · \(task.title)（\(work.title)）")
                                        .font(.system(size: 13.5, weight: .semibold))
                                        .foregroundStyle(ArgoPalette.ink)
                                    Text("\(task.sessionId) · \(lang.t("验收人", "Reviewer")) \(store.personName(task.reviewerId))")
                                        .font(.system(size: 12))
                                        .foregroundStyle(ArgoPalette.muted)
                                }
                                Spacer()
                                ArgoStatusBadge(
                                    text: task.stage.label(lang),
                                    color: task.stage == .approved ? ArgoPalette.good : ArgoPalette.warn,
                                    systemImage: task.stage == .approved ? "checkmark.circle.fill" : "circle.dotted"
                                )
                                if let v = task.latestVersion {
                                    ArgoTagPill(text: "v\(v.version)")
                                }
                                Image(systemName: "chevron.right").font(.system(size: 11)).foregroundStyle(ArgoPalette.muted)
                            }
                            .padding(12)
                            .background(ArgoPalette.paper)
                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.top, 6)
            }
            .padding(28)
        }
        .background(ArgoPalette.paper)
        .sheet(item: $inspectedRun) { run in
            runDetailSheet(run)
        }
    }

    private func panoramaCard(_ run: AgentRun) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                ArgoStatusBadge(text: run.status.label(lang), color: ArgoPalette.good, systemImage: "checkmark.circle.fill")
                Spacer()
                Text(run.durationLabel)
                    .font(.system(size: 11.5, design: .monospaced))
                    .foregroundStyle(ArgoPalette.muted)
                Button { inspectedRun = run } label: {
                    Image(systemName: "arrow.up.right")
                        .font(.system(size: 11.5))
                        .foregroundStyle(ArgoPalette.muted)
                }
                .buttonStyle(.plain)
            }

            VStack(alignment: .leading, spacing: 3) {
                Text(run.title)
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(ArgoPalette.ink)
                Text("\(run.createdAt.formatted(date: .omitted, time: .shortened)) · \(run.triggerLabel)")
                    .font(.system(size: 11.5))
                    .foregroundStyle(ArgoPalette.muted)
            }

            // Step 1: Parallel sources
            VStack(alignment: .leading, spacing: 7) {
                HStack {
                    stepBadge("1")
                    Text(lang.t("并行收集资料", "Collect sources"))
                        .font(.system(size: 12.5, weight: .semibold))
                        .foregroundStyle(ArgoPalette.ink)
                    Spacer()
                    Text("\(run.platformIds.count)/\(run.platformIds.count)")
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundStyle(ArgoPalette.muted)
                }

                ForEach(run.platformIds, id: \.self) { pid in
                    let conn = store.platforms.first(where: { $0.id == pid })
                    HStack(spacing: 8) {
                        Image(systemName: PlatformIconStyle.symbol(for: pid))
                            .font(.system(size: 12))
                            .foregroundStyle(PlatformIconStyle.color(for: pid))
                            .frame(width: 22, height: 22)
                            .background(PlatformIconStyle.color(for: pid).opacity(0.1))
                            .clipShape(RoundedRectangle(cornerRadius: 6))
                        VStack(alignment: .leading, spacing: 1) {
                            Text(conn?.name ?? pid)
                                .font(.system(size: 12.5, weight: .semibold))
                                .foregroundStyle(ArgoPalette.ink)
                            Text(conn?.scopeLabel ?? lang.t("只读快照", "Read-only snapshot"))
                                .font(.system(size: 10.5))
                                .foregroundStyle(ArgoPalette.muted)
                                .lineLimit(1)
                        }
                        Spacer()
                        Image(systemName: "checkmark.circle")
                            .font(.system(size: 12.5))
                            .foregroundStyle(ArgoPalette.good)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 8)
                    .background(ArgoPalette.paper)
                    .overlay(RoundedRectangle(cornerRadius: 9).stroke(ArgoPalette.line, lineWidth: 1))
                    .clipShape(RoundedRectangle(cornerRadius: 9))
                }
            }

            HStack {
                stepBadge("2")
                Text(lang.t("整理与核对", "Synthesize & cite")).font(.system(size: 12.5)).foregroundStyle(ArgoPalette.secondary)
                Spacer()
                Image(systemName: "checkmark").font(.system(size: 11, weight: .semibold)).foregroundStyle(ArgoPalette.good)
            }
            HStack {
                stepBadge("3")
                Text(lang.t("生成结果", "Draft output")).font(.system(size: 12.5)).foregroundStyle(ArgoPalette.secondary)
                Spacer()
                Image(systemName: "checkmark").font(.system(size: 11, weight: .semibold)).foregroundStyle(ArgoPalette.good)
            }

            Button {
                inspectedRun = run
            } label: {
                HStack(spacing: 4) {
                    Text(lang.t("查看结果", "View result"))
                    Image(systemName: "arrow.right")
                }
                .font(.system(size: 12.5, weight: .semibold))
                .foregroundStyle(ArgoPalette.accent)
            }
            .buttonStyle(.plain)
            .padding(.top, 2)
        }
        .padding(16)
        .background(ArgoPalette.surface)
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(ArgoPalette.line, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: 14))
    }

    private func stepBadge(_ num: String) -> some View {
        Text(num)
            .font(.system(size: 10.5, weight: .bold))
            .foregroundStyle(ArgoPalette.good)
            .frame(width: 18, height: 18)
            .background(ArgoPalette.goodBg)
            .clipShape(Circle())
    }

    private func statusChip(_ status: RunStatus?, _ title: String) -> some View {
        let active = filterStatus == status
        return Button { filterStatus = status } label: {
            Text(title)
                .font(.system(size: 12.5, weight: active ? .semibold : .medium))
                .foregroundStyle(active ? ArgoPalette.accent : ArgoPalette.secondary)
                .padding(.horizontal, 11)
                .padding(.vertical, 6)
                .argoHover(cornerRadius: 8, active: active)
        }
        .buttonStyle(.plain)
    }

    private func toggleCompare(_ id: String) {
        var list = activeComparedRuns.map(\.id)
        if let idx = list.firstIndex(of: id) {
            list.remove(at: idx)
        } else {
            if list.count >= 3 { list.removeFirst() }
            list.append(id)
        }
        comparedIds = list
    }

    private func runDetailSheet(_ run: AgentRun) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                VStack(alignment: .leading, spacing: 3) {
                    Text(run.title).font(.system(size: 18, weight: .bold)).foregroundStyle(ArgoPalette.ink)
                    Text("\(run.durationLabel) · \(run.triggerLabel)").font(.system(size: 12)).foregroundStyle(ArgoPalette.muted)
                }
                Spacer()
                Button(lang.t("关闭", "Close")) { inspectedRun = nil }
                    .buttonStyle(ArgoSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
            }

            Text(run.prompt)
                .font(.system(size: 13))
                .foregroundStyle(ArgoPalette.secondary)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(ArgoPalette.soft)
                .clipShape(RoundedRectangle(cornerRadius: 10))

            ScrollView {
                Text(run.resultBody)
                    .font(.system(size: 13.5))
                    .foregroundStyle(ArgoPalette.ink)
                    .lineSpacing(5)
                    .textSelection(.enabled)
                    .padding(16)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(ArgoPalette.paper)
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
                    .clipShape(RoundedRectangle(cornerRadius: 12))
            }

            HStack {
                Spacer()
                Button(lang.t("转为事项交给同事验收", "Turn into work item")) {
                    let prefill = WorkDraftPrefill(
                        title: run.title,
                        goal: run.prompt,
                        sourceResponseText: run.resultBody
                    )
                    inspectedRun = nil
                    onTurnIntoWork(prefill)
                }
                .buttonStyle(ArgoPrimaryButtonStyle())
            }
        }
        .padding(22)
        .background(ArgoPalette.paper)
        .frame(width: 620, height: 480)
    }
}

// MARK: - 2. Automations View (自动化)

struct AutomationsView: View {
    @Bindable var store: ArgoStore
    @State private var selectedPlanId: String?

    private var lang: AppLanguage { store.language }

    private var currentPlan: AutomationPlan? {
        store.spaceAutomations.first(where: { $0.id == selectedPlanId }) ?? store.spaceAutomations.first
    }

    var body: some View {
        HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Text(lang.t("自动化 (\(store.spaceAutomations.count))", "Automations (\(store.spaceAutomations.count))"))
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(ArgoPalette.ink)
                    Spacer()
                }
                .padding(16)

                Rectangle().fill(ArgoPalette.line).frame(height: 1)

                ScrollView {
                    VStack(spacing: 6) {
                        ForEach(store.spaceAutomations) { plan in
                            let selected = plan.id == currentPlan?.id
                            Button { selectedPlanId = plan.id } label: {
                                VStack(alignment: .leading, spacing: 6) {
                                    HStack {
                                        Text(plan.title)
                                            .font(.system(size: 13.5, weight: .semibold))
                                            .foregroundStyle(selected ? ArgoPalette.accent : ArgoPalette.ink)
                                        Spacer()
                                        ArgoStatusBadge(
                                            text: plan.enabled ? lang.t("运行中", "Active") : lang.t("已暂停", "Paused"),
                                            color: plan.enabled ? ArgoPalette.good : ArgoPalette.muted,
                                            systemImage: plan.enabled ? "bolt.fill" : "pause.circle"
                                        )
                                    }
                                    Text(plan.scheduleLabel)
                                        .font(.system(size: 12))
                                        .foregroundStyle(ArgoPalette.muted)
                                }
                                .padding(12)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .argoHover(cornerRadius: 11, active: selected)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(10)
                }
            }
            .frame(width: 280)
            .background(ArgoPalette.surface)

            Rectangle().fill(ArgoPalette.line).frame(width: 1)

            if let plan = currentPlan {
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(spacing: 8) {
                                    Text(plan.title)
                                        .font(.system(size: 22, weight: .bold))
                                        .foregroundStyle(ArgoPalette.ink)
                                    ArgoStatusBadge(
                                        text: lang.t("本地演示计划（非后台常驻调度）", "Local preview schedule"),
                                        color: ArgoPalette.warn,
                                        systemImage: "info.circle"
                                    )
                                }
                                Text("\(plan.scheduleLabel) · \(TimeZone.current.identifier)")
                                    .font(.system(size: 13))
                                    .foregroundStyle(ArgoPalette.muted)
                            }
                            Spacer()
                            Button(plan.enabled ? lang.t("暂停计划", "Pause") : lang.t("启用计划", "Enable")) {
                                store.toggleAutomation(id: plan.id)
                            }
                            .buttonStyle(ArgoSecondaryButtonStyle())

                            Button(lang.t("立即运行", "Run now")) {
                                if case .connected = store.dshState, store.executionMode == .live {
                                    store.selectedDestination = .today
                                    Task {
                                        await store.launchSuperagentTicket(
                                            prompt: plan.prompt,
                                            title: plan.title,
                                            platformIds: plan.platformIds
                                        )
                                    }
                                } else {
                                    _ = store.runCrossPlatformGoal(
                                        title: plan.title,
                                        prompt: plan.prompt,
                                        platformIds: plan.platformIds,
                                        trigger: lang.t("本地预览手动触发", "Local preview run")
                                    )
                                }
                            }
                            .buttonStyle(ArgoPrimaryButtonStyle())
                        }

                        VStack(alignment: .leading, spacing: 8) {
                            Text(lang.t("执行目标", "Prompt")).font(.system(size: 13, weight: .semibold)).foregroundStyle(ArgoPalette.secondary)
                            Text(plan.prompt)
                                .font(.system(size: 14))
                                .foregroundStyle(ArgoPalette.ink)
                                .padding(14)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(ArgoPalette.surface)
                                .overlay(RoundedRectangle(cornerRadius: 11).stroke(ArgoPalette.line, lineWidth: 1))
                                .clipShape(RoundedRectangle(cornerRadius: 11))
                        }

                        VStack(alignment: .leading, spacing: 8) {
                            Text(lang.t("未来三次运行预览（本机时区，只读不自动写回）", "Next 3 scheduled runs (local timezone, read-only)"))
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(ArgoPalette.secondary)
                            HStack(spacing: 8) {
                                ForEach(plan.nextRuns, id: \.self) { t in
                                    ArgoTagPill(text: t)
                                }
                            }
                        }

                        VStack(alignment: .leading, spacing: 8) {
                            Text(lang.t("读取来源范围", "Read-only platform sources")).font(.system(size: 13, weight: .semibold)).foregroundStyle(ArgoPalette.secondary)
                            HStack(spacing: 8) {
                                ForEach(plan.platformIds, id: \.self) { pid in
                                    let p = store.platforms.first(where: { $0.id == pid })
                                    HStack(spacing: 6) {
                                        Image(systemName: PlatformIconStyle.symbol(for: pid))
                                            .foregroundStyle(PlatformIconStyle.color(for: pid))
                                        Text(p?.name ?? pid).font(.system(size: 13, weight: .medium))
                                    }
                                    .padding(.horizontal, 11)
                                    .padding(.vertical, 6)
                                    .background(ArgoPalette.paper)
                                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(ArgoPalette.line, lineWidth: 1))
                                    .clipShape(RoundedRectangle(cornerRadius: 8))
                                }
                            }
                        }

                        // Per-plan run history (local preview runs + DSH tickets with matching title)
                        let planRuns = store.spaceRuns.filter { $0.title == plan.title }
                        VStack(alignment: .leading, spacing: 8) {
                            Text(lang.t("最近运行记录 (\(planRuns.count))", "Run history (\(planRuns.count))"))
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(ArgoPalette.secondary)
                            if planRuns.isEmpty {
                                Text(lang.t("暂无运行记录（上次记录：\(plan.lastRunLabel)）。点击「立即运行」可触发一次运行。", "No run records yet (last: \(plan.lastRunLabel))."))
                                    .font(.system(size: 12.5))
                                    .foregroundStyle(ArgoPalette.muted)
                            } else {
                                ForEach(planRuns.prefix(5)) { run in
                                    VStack(alignment: .leading, spacing: 4) {
                                        HStack {
                                            ArgoStatusBadge(text: run.status.label(lang), color: ArgoPalette.good, systemImage: "checkmark.circle")
                                            ArgoTagPill(text: run.triggerLabel)
                                            Spacer()
                                            Text(run.createdAt, style: .time)
                                                .font(.system(size: 11.5, design: .monospaced))
                                                .foregroundStyle(ArgoPalette.muted)
                                        }
                                        Text(run.summaryLine)
                                            .font(.system(size: 12.5))
                                            .foregroundStyle(ArgoPalette.secondary)
                                            .lineLimit(2)
                                    }
                                    .padding(10)
                                    .background(ArgoPalette.surface)
                                    .overlay(RoundedRectangle(cornerRadius: 9).stroke(ArgoPalette.line, lineWidth: 1))
                                    .clipShape(RoundedRectangle(cornerRadius: 9))
                                }
                            }
                        }
                    }
                    .padding(28)
                }
                .background(ArgoPalette.paper)
            } else {
                VStack(spacing: 10) {
                    Image(systemName: "bolt").font(.system(size: 30)).foregroundStyle(ArgoPalette.muted)
                    Text(lang.t("当前空间暂无定时计划", "No automations in this space")).foregroundStyle(ArgoPalette.secondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(ArgoPalette.paper)
            }
        }
    }
}

// MARK: - 3. Platforms View (平台连接)

struct PlatformsView: View {
    @Bindable var store: ArgoStore
    @State private var filter: Int = 0 // 0=all, 1=connected, 2=disconnected

    private var lang: AppLanguage { store.language }

    private var items: [PlatformConnector] {
        store.spacePlatforms.filter {
            switch filter {
            case 1: return $0.connected
            case 2: return !$0.connected
            default: return true
            }
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(lang.t("平台连接", "Platform connections"))
                            .font(.system(size: 22, weight: .bold))
                            .foregroundStyle(ArgoPalette.ink)
                        Text(lang.t("默认仅授权本地只读演示快照；断开平台会自动暂停关联定时计划。", "Read-only local snapshots by default; disconnecting pauses dependent automations."))
                            .font(.system(size: 13))
                            .foregroundStyle(ArgoPalette.muted)
                    }
                    Spacer()
                }

                HStack(spacing: 6) {
                    filterBtn(0, lang.t("全部 (\(store.spacePlatforms.count))", "All"))
                    filterBtn(1, lang.t("已连接 (\(store.spacePlatforms.filter(\.connected).count))", "Connected"))
                    filterBtn(2, lang.t("未连接", "Not connected"))
                }

                LazyVGrid(columns: [GridItem(.adaptive(minimum: 320), spacing: 16)], spacing: 16) {
                    ForEach(items) { conn in
                        VStack(alignment: .leading, spacing: 12) {
                            HStack(spacing: 12) {
                                ZStack {
                                    RoundedRectangle(cornerRadius: 11)
                                        .fill(PlatformIconStyle.color(for: conn.id).opacity(0.12))
                                        .frame(width: 42, height: 42)
                                    Image(systemName: PlatformIconStyle.symbol(for: conn.id))
                                        .font(.system(size: 18))
                                        .foregroundStyle(PlatformIconStyle.color(for: conn.id))
                                }
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(lang.t(conn.name, conn.nameEn))
                                        .font(.system(size: 15, weight: .semibold))
                                        .foregroundStyle(ArgoPalette.ink)
                                    Text("\(lang.t(conn.categoryZh, conn.categoryEn)) · \(conn.scopeLabel)")
                                        .font(.system(size: 12))
                                        .foregroundStyle(ArgoPalette.muted)
                                }
                                Spacer()
                                ArgoStatusBadge(
                                    text: conn.connected ? lang.t("已连接", "Connected") : lang.t("未连接", "Disconnected"),
                                    color: conn.connected ? ArgoPalette.good : ArgoPalette.muted,
                                    systemImage: conn.connected ? "checkmark.circle.fill" : "circle"
                                )
                            }

                            Text(conn.sampleText)
                                .font(.system(size: 12.5))
                                .foregroundStyle(ArgoPalette.secondary)
                                .lineLimit(2)
                                .padding(10)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(ArgoPalette.soft)
                                .clipShape(RoundedRectangle(cornerRadius: 8))

                            HStack {
                                ArgoTagPill(text: "v\(conn.snapshotVersion)")
                                Spacer()
                                Button(conn.connected ? lang.t("断开连接", "Disconnect") : lang.t("连接只读快照", "Connect")) {
                                    store.togglePlatformConnection(id: conn.id)
                                }
                                .buttonStyle(ArgoSecondaryButtonStyle())
                            }
                        }
                        .padding(16)
                        .background(ArgoPalette.paper)
                        .overlay(RoundedRectangle(cornerRadius: 14).stroke(ArgoPalette.line, lineWidth: 1))
                        .clipShape(RoundedRectangle(cornerRadius: 14))
                        .shadow(color: ArgoPalette.cardShadow, radius: 8, y: 2)
                    }
                }
            }
            .padding(28)
        }
        .background(ArgoPalette.surface)
    }

    private func filterBtn(_ idx: Int, _ title: String) -> some View {
        let active = filter == idx
        return Button { filter = idx } label: {
            Text(title)
                .font(.system(size: 12.5, weight: active ? .semibold : .medium))
                .foregroundStyle(active ? ArgoPalette.accent : ArgoPalette.secondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .argoHover(cornerRadius: 8, active: active)
        }
        .buttonStyle(.plain)
    }
}

// MARK: - 4. Admin View (管理后台)

struct AdminView: View {
    @Bindable var store: ArgoStore
    @State private var tab: Int = 0

    private var lang: AppLanguage { store.language }

    var body: some View {
        if !store.currentUser.isAdmin {
            VStack(spacing: 12) {
                Image(systemName: "shield.slash")
                    .font(.system(size: 36))
                    .foregroundStyle(ArgoPalette.muted)
                Text(lang.t("仅企业管理员可访问管理后台", "Enterprise admin access required"))
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(ArgoPalette.ink)
                Text(lang.t("当前身份「\(store.currentUser.name)」为普通成员。可在左下角切换至管理员身份（如林澄）查看。", "Switch to an admin persona (e.g. Lin) to inspect governance controls."))
                    .font(.system(size: 13))
                    .foregroundStyle(ArgoPalette.muted)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(ArgoPalette.paper)
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    HStack {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(lang.t("管理后台 · \(store.activeSpace.orgName)", "Admin Console · \(store.activeSpace.orgName)"))
                                .font(.system(size: 22, weight: .bold))
                                .foregroundStyle(ArgoPalette.ink)
                            Text(lang.t("管理员仅查看元数据与策略，不开放成员私人问答正文。", "Admins inspect metadata and policies only; private Q&A content stays isolated."))
                                .font(.system(size: 13))
                                .foregroundStyle(ArgoPalette.muted)
                        }
                        Spacer()
                    }

                    HStack(spacing: 6) {
                        adminTab(0, lang.t("概览", "Overview"))
                        adminTab(1, lang.t("助手策略", "Assistant policy"))
                        adminTab(2, lang.t("审计日志 (\(store.spaceAuditEvents.count))", "Audit log"))
                    }

                    if tab == 0 {
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 180), spacing: 14)], spacing: 14) {
                            metricCard(lang.t("空间成员", "Members"), "\(store.spaceMembers.count)")
                            metricCard(lang.t("已连接平台", "Connected apps"), "\(store.spacePlatforms.filter(\.connected).count) / \(store.spacePlatforms.count)")
                            metricCard(lang.t("平台调度次数", "Platform runs"), "\(store.spaceRuns.count)")
                            metricCard(lang.t("活跃事项", "Active works"), "\(store.spaceWorks.filter { $0.status == .active }.count)")
                        }
                    } else if tab == 1 {
                        VStack(alignment: .leading, spacing: 14) {
                            Toggle(lang.t("允许企业频道协作", "Allow enterprise channels"), isOn: $store.adminPolicy.allowChannels)
                            Toggle(lang.t("允许受控单次写回（需二次审批）", "Allow controlled one-time writes (requires approval)"), isOn: $store.adminPolicy.allowControlledWrite)
                            Toggle(lang.t("允许外部交付预演", "Allow external delivery rehearsal"), isOn: $store.adminPolicy.allowExternalRehearsal)
                            Toggle(lang.t("紧急暂停全空间自动执行", "Pause all automated runs"), isOn: $store.adminPolicy.pausedAllRuns)
                        }
                        .padding(18)
                        .background(ArgoPalette.paper)
                        .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                    } else {
                        VStack(spacing: 0) {
                            ForEach(store.spaceAuditEvents) { evt in
                                HStack {
                                    Text(evt.timestamp, style: .time)
                                        .font(.system(size: 12, design: .monospaced))
                                        .foregroundStyle(ArgoPalette.muted)
                                    Text(store.personName(evt.actorId))
                                        .font(.system(size: 13, weight: .semibold))
                                        .foregroundStyle(ArgoPalette.ink)
                                    Text(evt.action)
                                        .font(.system(size: 13))
                                        .foregroundStyle(ArgoPalette.secondary)
                                    Spacer()
                                    ArgoTagPill(text: evt.target)
                                }
                                .padding(.vertical, 10)
                                .padding(.horizontal, 12)
                                Rectangle().fill(ArgoPalette.line).frame(height: 1)
                            }
                        }
                        .background(ArgoPalette.paper)
                        .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                }
                .padding(28)
            }
            .background(ArgoPalette.surface)
        }
    }

    private func adminTab(_ idx: Int, _ title: String) -> some View {
        let active = tab == idx
        return Button { tab = idx } label: {
            Text(title)
                .font(.system(size: 13, weight: active ? .semibold : .medium))
                .foregroundStyle(active ? ArgoPalette.accent : ArgoPalette.secondary)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .argoHover(cornerRadius: 8, active: active)
        }
        .buttonStyle(.plain)
    }

    private func metricCard(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(.system(size: 12.5)).foregroundStyle(ArgoPalette.muted)
            Text(value).font(.system(size: 26, weight: .bold)).foregroundStyle(ArgoPalette.ink)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(ArgoPalette.paper)
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }
}

import SwiftUI
import ArgoCore

// MARK: - 1. Workbench Home View (工作台 — styled to match Argo-Web.png)

struct TodayView: View {
    @Bindable var store: ArgoStore
    @State private var promptInput: String = ""
    @State private var composerMode: Int = 0 // 0 = 自动调度/问一问, 1 = 分配任务
    @State private var activeListTab: Int = 0 // 0 = 最近任务, 1 = 待我处理
    @State private var showDocPicker = false
    @State private var selectedDocIds: [String] = []
    let onNewWork: (String) -> Void

    private var lang: AppLanguage { store.language }

    private struct TemplateChip: Identifiable {
        let id: String
        let titleZh: String
        let titleEn: String
        let icon: String
        let color: Color
        let promptZh: String
        let promptEn: String
    }

    private let templates: [TemplateChip] = [
        TemplateChip(id: "weekly", titleZh: "生成周报", titleEn: "Weekly report", icon: "chart.bar.xaxis", color: Color(hex: 0x4168F6),
                     promptZh: "汇总本周当前项目进展与合同风险，整理一份包含风险和后续行动的周报。",
                     promptEn: "Summarize this week's project project progress, risks, and next steps."),
        TemplateChip(id: "meeting", titleZh: "准备会议", titleEn: "Prep meeting", icon: "calendar", color: Color(hex: 0x7C5CFF),
                     promptZh: "根据当前工作区进度与纪要，准备本周项目评审例会的议程与待确认项。",
                     promptEn: "Prepare Friday's review meeting agenda and open items from the schedule and notes."),
        TemplateChip(id: "email", titleZh: "起草邮件", titleEn: "Draft email", icon: "envelope", color: Color(hex: 0x16A47C),
                     promptZh: "基于当前项目延期说明，起草一封给客户的正式沟通邮件草稿。",
                     promptEn: "Draft a formal customer update email based on the project schedule notice."),
        TemplateChip(id: "track", titleZh: "跟进项目", titleEn: "Follow up", icon: "list.bullet.indent", color: Color(hex: 0xE38827),
                     promptZh: "梳理当前当前项目所有待确认与待验收事项，列出负责人与截止时间。",
                     promptEn: "List all pending approvals and follow-up items for the project project.")
    ]

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 26) {
                // Hero Greeting + Sailboat Wave Illustration
                ZStack(alignment: .bottomTrailing) {
                    ArgoHeroIllustration()
                        .frame(width: 390, height: 112)
                        .offset(x: 12, y: 12)

                    VStack(alignment: .leading, spacing: 6) {
                        Text(lang.t("早上好，\(store.currentUser.name)", "Good morning, \(store.currentUser.name)"))
                            .font(.system(size: 30, weight: .bold))
                            .foregroundStyle(ArgoPalette.ink)
                        Text(lang.t("今天想让 Argo 帮你完成什么？", "What would you like Argo to help with today?"))
                            .font(.system(size: 14.5))
                            .foregroundStyle(ArgoPalette.sub)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 12)
                }
                .frame(height: 102)

                // Elevated Floating Goal Composer Card
                VStack(alignment: .leading, spacing: 10) {
                    ZStack(alignment: .topLeading) {
                        TextEditor(text: $promptInput)
                            .font(.system(size: 14.5))
                            .foregroundStyle(ArgoPalette.ink)
                            .scrollContentBackground(.hidden)
                            .frame(minHeight: 72, maxHeight: 116)
                            .padding(.top, 2)

                        if promptInput.isEmpty {
                            Text(lang.t("把任务交给 Argo，输入目标或添加项目资料…", "Hand a goal to Argo, or attach project docs…"))
                                .font(.system(size: 14.5))
                                .foregroundStyle(ArgoPalette.muted)
                                .padding(.top, 4)
                                .padding(.leading, 5)
                                .allowsHitTesting(false)
                        }
                    }

                    // Attached doc pills
                    if !selectedDocIds.isEmpty {
                        HStack(spacing: 6) {
                            ForEach(selectedDocIds, id: \.self) { fid in
                                if let doc = store.spaceDocs.first(where: { $0.id == fid }) {
                                    HStack(spacing: 4) {
                                        Image(systemName: doc.kind.symbolName).font(.system(size: 11))
                                        Text("\(doc.name) v\(doc.version)").font(.system(size: 11.5))
                                        Button {
                                            selectedDocIds.removeAll { $0 == fid }
                                        } label: {
                                            Image(systemName: "xmark").font(.system(size: 9.5, weight: .bold))
                                        }
                                        .buttonStyle(.plain)
                                    }
                                    .foregroundStyle(ArgoPalette.accent)
                                    .padding(.horizontal, 9)
                                    .padding(.vertical, 4)
                                    .background(ArgoPalette.accentBg)
                                    .clipShape(Capsule())
                                }
                            }
                        }
                    }

                    // Bottom bar inside composer card
                    HStack(spacing: 10) {
                        Button {
                            showDocPicker.toggle()
                        } label: {
                            Image(systemName: "plus")
                                .font(.system(size: 13, weight: .medium))
                                .foregroundStyle(ArgoPalette.secondary)
                                .frame(width: 30, height: 30)
                                .background(ArgoPalette.paper)
                                .overlay(RoundedRectangle(cornerRadius: 8).stroke(ArgoPalette.border, lineWidth: 1))
                                .clipShape(RoundedRectangle(cornerRadius: 8))
                        }
                        .buttonStyle(.plain)
                        .popover(isPresented: $showDocPicker) {
                            VStack(alignment: .leading, spacing: 8) {
                                Text(lang.t("添加已授权资料", "Attach authorized docs"))
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(ArgoPalette.secondary)
                                ForEach(store.spaceDocs.filter { $0.canRead(userId: store.currentUserId) }) { doc in
                                    let on = selectedDocIds.contains(doc.id)
                                    Button {
                                        if on { selectedDocIds.removeAll { $0 == doc.id } }
                                        else { selectedDocIds.append(doc.id) }
                                    } label: {
                                        HStack {
                                            Image(systemName: on ? "checkmark.circle.fill" : "circle")
                                                .foregroundStyle(on ? ArgoPalette.accent : ArgoPalette.muted)
                                            Text("\(doc.name) v\(doc.version)")
                                                .font(.system(size: 12.5))
                                                .foregroundStyle(ArgoPalette.ink)
                                            Spacer()
                                        }
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                            .padding(12)
                            .frame(width: 240)
                        }

                        // Mode dropdown pill
                        Menu {
                            Button { composerMode = 0 } label: {
                                Label(lang.t("自动调度（跨平台只读整理）", "Auto dispatch (cross-platform)"), systemImage: "square.grid.2x2")
                            }
                            Button { composerMode = 1 } label: {
                                Label(lang.t("问一问（留在个人会话）", "Ask (stays private)"), systemImage: "bubble.left.and.text.bubble.right")
                            }
                            Button { composerMode = 2 } label: {
                                Label(lang.t("分配任务（转为事项）", "Assign work item"), systemImage: "checklist")
                            }
                        } label: {
                            HStack(spacing: 5) {
                                Image(systemName: composerMode == 0 ? "square.grid.2x2" : (composerMode == 1 ? "bubble.left.and.text.bubble.right" : "checklist"))
                                    .font(.system(size: 12))
                                    .foregroundStyle(ArgoPalette.accent)
                                Text(composerMode == 0
                                     ? lang.t("自动调度", "Auto dispatch")
                                     : (composerMode == 1 ? lang.t("问一问", "Ask Argo") : lang.t("分配任务", "Assign work")))
                                    .font(.system(size: 12.5, weight: .medium))
                                    .foregroundStyle(ArgoPalette.ink)
                                Image(systemName: "chevron.down")
                                    .font(.system(size: 9.5))
                                    .foregroundStyle(ArgoPalette.muted)
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(ArgoPalette.soft)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                        }
                        .menuStyle(.borderlessButton)
                        .menuIndicator(.hidden)

                        Spacer()

                        // Circular Royal Blue Send Button
                        Button {
                            submitComposer()
                        } label: {
                            Image(systemName: "arrow.up")
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 34, height: 34)
                                .background(
                                    promptInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                                        ? ArgoPalette.accent.opacity(0.42)
                                        : ArgoPalette.accent
                                )
                                .clipShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .disabled(promptInput.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 14)
                .background(ArgoPalette.paper)
                .overlay(RoundedRectangle(cornerRadius: 18).stroke(ArgoPalette.border, lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: 18))
                .shadow(color: ArgoPalette.cardShadow, radius: 18, y: 6)

                // Quick Template Pills Row
                HStack(spacing: 10) {
                    ForEach(templates) { tpl in
                        Button {
                            promptInput = lang.t(tpl.promptZh, tpl.promptEn)
                        } label: {
                            HStack(spacing: 6) {
                                Image(systemName: tpl.icon)
                                    .font(.system(size: 12.5, weight: .medium))
                                    .foregroundStyle(tpl.color)
                                Text(lang.t(tpl.titleZh, tpl.titleEn))
                                    .font(.system(size: 13, weight: .medium))
                                    .foregroundStyle(ArgoPalette.secondary)
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(ArgoPalette.paper)
                            .overlay(Capsule().stroke(ArgoPalette.line, lineWidth: 1))
                            .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                    Spacer()
                }

                // Recent Tasks / Pending Tabs + Clean Divider List
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 22) {
                        tabButton(index: 0, title: lang.t("最近任务", "Recent tasks"), count: nil)
                        tabButton(index: 1, title: lang.t("待我处理", "Waiting for me"), count: store.pendingInboxItems.count)
                        Spacer()
                        Button {
                            store.selectedDestination = .panorama
                        } label: {
                            HStack(spacing: 4) {
                                Text(lang.t("执行全景", "Panorama"))
                                    .font(.system(size: 12.5))
                                Image(systemName: "arrow.up.right")
                                    .font(.system(size: 11))
                            }
                            .foregroundStyle(ArgoPalette.secondary)
                        }
                        .buttonStyle(.plain)
                    }

                    Rectangle()
                        .fill(ArgoPalette.line)
                        .frame(height: 1)

                    if activeListTab == 1 {
                        if store.pendingInboxItems.isEmpty {
                            emptyRow(lang.t("当前没有等待你处理的待办。", "All caught up — no pending items."))
                        } else {
                            ForEach(store.pendingInboxItems) { item in
                                workbenchRow(
                                    icon: "doc.text.fill",
                                    iconColor: ArgoPalette.accent,
                                    title: item.workTitle,
                                    subtitle: item.taskId.isEmpty ? item.taskTitle : "\(item.taskId) · \(item.taskTitle)",
                                    tag: item.workId,
                                    statusText: item.actionLabel(lang),
                                    statusColor: ArgoPalette.warn,
                                    statusIcon: "circle.dotted",
                                    time: item.version.map { "v\($0)" } ?? ""
                                ) {
                                    if item.sourceKind == .superagentTicket, let tid = item.ticketId {
                                        store.selectedTicketId = tid
                                        store.selectedDestination = .today
                                    } else {
                                        store.selectedWorkId = item.workId
                                        if !item.taskId.isEmpty { store.selectedTaskId = item.taskId }
                                        store.selectedDestination = .work
                                    }
                                }
                            }
                        }
                    } else {
                        // Show pending works first, then active works, then personal sessions
                        ForEach(store.spaceWorks) { work in
                            let pendingTask = work.tasks.first { $0.stage != .approved }
                            workbenchRow(
                                icon: "doc.text.fill",
                                iconColor: ArgoPalette.accent,
                                title: work.title,
                                subtitle: pendingTask.map { "\($0.id) \($0.title) · \($0.stage.label(lang))" } ?? work.goal,
                                tag: work.id,
                                statusText: work.allTasksApproved
                                    ? lang.t("已完成", "Approved")
                                    : (pendingTask?.stage == .needsRevision ? lang.t("确认修改", "Needs revision") : lang.t("待验收", "In review")),
                                statusColor: work.allTasksApproved ? ArgoPalette.good : ArgoPalette.warn,
                                statusIcon: work.allTasksApproved ? "checkmark.circle.fill" : "circle.dotted",
                                time: "\(work.approvedCount)/\(work.tasks.count)"
                            ) {
                                store.selectedWorkId = work.id
                                store.selectedTaskId = pendingTask?.id ?? work.tasks.first?.id
                                store.selectedDestination = .work
                            }
                        }

                        ForEach(store.spaceRuns) { run in
                            workbenchRow(
                                icon: run.platformIds.contains("gcal") ? "calendar" : (run.platformIds.contains("gmail") ? "envelope" : "chart.bar.xaxis"),
                                iconColor: run.platformIds.contains("gcal") ? ArgoPalette.purple : (run.platformIds.contains("gmail") ? ArgoPalette.good : ArgoPalette.good),
                                title: run.title,
                                subtitle: run.summaryLine,
                                tag: run.triggerLabel,
                                statusText: run.status.label(lang),
                                statusColor: ArgoPalette.good,
                                statusIcon: "checkmark.circle.fill",
                                time: run.createdAt.formatted(date: .omitted, time: .shortened)
                            ) {
                                store.selectedDestination = .panorama
                            }
                        }
                    }
                }
            }
            .padding(.horizontal, 44)
            .padding(.vertical, 24)
            .frame(maxWidth: 900)
            .frame(maxWidth: .infinity)
        }
        .background(ArgoPalette.paper)
    }

    private func tabButton(index: Int, title: String, count: Int?) -> some View {
        let active = activeListTab == index
        return Button {
            activeListTab = index
        } label: {
            VStack(spacing: 8) {
                HStack(spacing: 6) {
                    Text(title)
                        .font(.system(size: 14, weight: active ? .semibold : .medium))
                        .foregroundStyle(active ? ArgoPalette.ink : ArgoPalette.secondary)
                    if let count, count > 0 {
                        Text("\(count)")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(ArgoPalette.accent)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 1.5)
                            .background(ArgoPalette.accentBg)
                            .clipShape(Capsule())
                    }
                }
                Rectangle()
                    .fill(active ? ArgoPalette.accent : Color.clear)
                    .frame(height: 2)
            }
        }
        .buttonStyle(.plain)
    }

    private func workbenchRow(
        icon: String,
        iconColor: Color,
        title: String,
        subtitle: String,
        tag: String,
        statusText: String,
        statusColor: Color,
        statusIcon: String,
        time: String,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            VStack(spacing: 0) {
                HStack(spacing: 14) {
                    ZStack {
                        RoundedRectangle(cornerRadius: 10)
                            .fill(iconColor.opacity(0.11))
                            .frame(width: 38, height: 38)
                        Image(systemName: icon)
                            .font(.system(size: 15))
                            .foregroundStyle(iconColor)
                    }

                    VStack(alignment: .leading, spacing: 3) {
                        Text(title)
                            .font(.system(size: 14.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.ink)
                        Text(subtitle)
                            .font(.system(size: 12.5))
                            .foregroundStyle(ArgoPalette.muted)
                            .lineLimit(1)
                    }

                    Spacer()

                    ArgoTagPill(text: tag)

                    ArgoStatusBadge(text: statusText, color: statusColor, systemImage: statusIcon)

                    Text(time)
                        .font(.system(size: 12, design: .monospaced))
                        .foregroundStyle(ArgoPalette.muted)
                        .frame(minWidth: 34, alignment: .trailing)

                    Image(systemName: "chevron.right")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(ArgoPalette.muted)
                }
                .padding(.vertical, 14)
                .contentShape(Rectangle())

                Rectangle()
                    .fill(ArgoPalette.line)
                    .frame(height: 1)
            }
        }
        .buttonStyle(.plain)
    }

    private func emptyRow(_ text: String) -> some View {
        Text(text)
            .font(.system(size: 13.5))
            .foregroundStyle(ArgoPalette.muted)
            .padding(.vertical, 28)
            .frame(maxWidth: .infinity, alignment: .center)
    }

    private func submitComposer() {
        let text = promptInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        if composerMode == 0 {
            let docs = selectedDocIds
            promptInput = ""
            selectedDocIds = []
            store.selectedDestination = .panorama
            if store.executionMode == .live {
                Task {
                    await store.launchSuperagentTicket(prompt: text, docIds: docs)
                }
            } else {
                _ = store.runCrossPlatformGoal(prompt: text)
            }
        } else if composerMode == 1 {
            let docs = selectedDocIds
            promptInput = ""
            selectedDocIds = []
            store.selectedDestination = .sessions
            Task {
                _ = await store.askAssistantLive(question: text, fileIds: docs)
            }
        } else {
            promptInput = ""
            onNewWork(text)
        }
    }
}

// MARK: - 2. Messages View (消息 — elevated bubbles, hover actions & floating composer)

struct MessagesView: View {
    @Bindable var store: ArgoStore
    @State private var draftText: String = ""
    @State private var roomSearch: String = ""
    @State private var roomFilter: Int = 0 // 0=全部, 1=私信, 2=频道
    @State private var showInboxInspector: Bool = true
    @State private var activeThreadMessageId: String?
    @State private var threadReplyDraft: String = ""
    @FocusState private var composerFocused: Bool

    private var lang: AppLanguage { store.language }

    private var filteredRooms: [ChatRoom] {
        let q = roomSearch.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return store.visibleRooms.filter { room in
            let matchesTab: Bool = switch roomFilter {
            case 1: room.kind == .assistant || room.kind == .direct
            case 2: room.kind == .channel
            default: true
            }
            let title = roomTitle(room).lowercased()
            return matchesTab && (q.isEmpty || title.contains(q) || room.subtitle.lowercased().contains(q))
        }
    }

    private var currentRoom: ChatRoom? {
        store.visibleRooms.first(where: { $0.id == store.selectedRoomId }) ?? filteredRooms.first ?? store.visibleRooms.first
    }

    private var roomMessages: [ChatMessage] {
        guard let room = currentRoom else { return [] }
        return store.messages.filter { $0.roomId == room.id }
    }

    var body: some View {
        HStack(spacing: 0) {
            // Left: Conversation List
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Text(lang.t("消息", "Messages"))
                        .font(.system(size: 18, weight: .bold))
                        .foregroundStyle(ArgoPalette.ink)
                    Spacer()
                }
                .padding(.horizontal, 16)
                .padding(.top, 16)
                .padding(.bottom, 12)

                // Search bar
                HStack(spacing: 7) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 12))
                        .foregroundStyle(ArgoPalette.muted)
                    TextField(lang.t("搜索对话…", "Search chats…"), text: $roomSearch)
                        .textFieldStyle(.plain)
                        .font(.system(size: 13))
                    if !roomSearch.isEmpty {
                        Button { roomSearch = "" } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.system(size: 12))
                                .foregroundStyle(ArgoPalette.muted)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 7)
                .background(ArgoPalette.hover)
                .clipShape(RoundedRectangle(cornerRadius: 9))
                .padding(.horizontal, 14)

                // Filter tabs
                HStack(spacing: 4) {
                    roomFilterBtn(0, lang.t("全部", "All"))
                    roomFilterBtn(1, lang.t("私信", "Direct"))
                    roomFilterBtn(2, lang.t("频道", "Channels"))
                }
                .padding(.horizontal, 14)
                .padding(.top, 12)
                .padding(.bottom, 10)

                ScrollView {
                    VStack(spacing: 3) {
                        ForEach(filteredRooms) { room in
                            let selected = room.id == currentRoom?.id
                            let lastMsg = store.messages.last(where: { $0.roomId == room.id })
                            Button {
                                store.selectedRoomId = room.id
                                store.markRoomRead(room.id)
                            } label: {
                                HStack(spacing: 11) {
                                    roomAvatar(room, size: 40)

                                    VStack(alignment: .leading, spacing: 4) {
                                        HStack(spacing: 6) {
                                            Text(roomTitle(room))
                                                .font(.system(size: 14, weight: .semibold))
                                                .foregroundStyle(selected ? ArgoPalette.accent : ArgoPalette.ink)
                                                .lineLimit(1)
                                            Spacer()
                                            if let ts = lastMsg?.timestamp {
                                                Text(ts, style: .time)
                                                    .font(.system(size: 11))
                                                    .foregroundStyle(ArgoPalette.muted)
                                            }
                                        }
                                        HStack(spacing: 6) {
                                            Text(lastMsg?.text ?? room.subtitle)
                                                .font(.system(size: 12.5))
                                                .foregroundStyle(selected ? ArgoPalette.secondary : ArgoPalette.muted)
                                                .lineLimit(1)
                                            Spacer()
                                            let unread = store.unreadCount(for: room.id)
                                            if unread > 0 {
                                                Text("\(unread)")
                                                    .font(.system(size: 10.5, weight: .bold))
                                                    .foregroundStyle(.white)
                                                    .padding(.horizontal, 6)
                                                    .padding(.vertical, 1.5)
                                                    .background(ArgoPalette.accent)
                                                    .clipShape(Capsule())
                                            }
                                        }
                                    }
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 10)
                                .argoHover(cornerRadius: 11, active: selected)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 10)
                    .padding(.bottom, 14)
                }
            }
            .frame(width: 274)
            .background(ArgoPalette.surface)

            Rectangle().fill(ArgoPalette.line).frame(width: 1)

            // Center: Airy Chat Canvas + Elevated Composer
            if let room = currentRoom {
                VStack(spacing: 0) {
                    // Room Header
                    HStack(spacing: 11) {
                        roomAvatar(room, size: 34)
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(roomTitle(room))
                                    .font(.system(size: 15.5, weight: .semibold))
                                    .foregroundStyle(ArgoPalette.ink)
                                if room.kind == .assistant {
                                    Text("AI")
                                        .font(.system(size: 10.5, weight: .bold))
                                        .foregroundStyle(ArgoPalette.accent)
                                        .padding(.horizontal, 5)
                                        .padding(.vertical, 1.5)
                                        .background(ArgoPalette.accentBg)
                                        .clipShape(RoundedRectangle(cornerRadius: 5))
                                }
                            }
                            HStack(spacing: 5) {
                                Circle().fill(Color(hex: 0x20BA81)).frame(width: 6, height: 6)
                                Text(room.subtitle)
                                    .font(.system(size: 12))
                                    .foregroundStyle(ArgoPalette.muted)
                            }
                        }
                        Spacer()
                        if room.kind == .assistant {
                            Button {
                                withAnimation(.easeInOut(duration: 0.16)) { showInboxInspector.toggle() }
                            } label: {
                                HStack(spacing: 6) {
                                    Image(systemName: "tray.full")
                                        .font(.system(size: 12.5))
                                    Text(lang.t("收件箱", "Inbox"))
                                        .font(.system(size: 13, weight: .medium))
                                    if !store.pendingInboxItems.isEmpty {
                                        Text("\(store.pendingInboxItems.count)")
                                            .font(.system(size: 10.5, weight: .bold))
                                            .foregroundStyle(.white)
                                            .padding(.horizontal, 5.5)
                                            .padding(.vertical, 1.5)
                                            .background(ArgoPalette.accent)
                                            .clipShape(Capsule())
                                    }
                                }
                                .foregroundStyle(showInboxInspector ? ArgoPalette.accent : ArgoPalette.secondary)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .argoHover(cornerRadius: 8, active: showInboxInspector)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 24)
                    .frame(height: 64)
                    .background(ArgoPalette.paper)

                    Rectangle().fill(ArgoPalette.line).frame(height: 1)

                    // Message Feed (pure white canvas, centered maxWidth: 820)
                    ScrollView {
                        VStack(spacing: 0) {
                            // Date separator
                            HStack(spacing: 12) {
                                Rectangle().fill(ArgoPalette.line).frame(width: 46, height: 1)
                                Text(lang.t("今天", "Today"))
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(ArgoPalette.muted)
                                Rectangle().fill(ArgoPalette.line).frame(width: 46, height: 1)
                            }
                            .padding(.top, 18)
                            .padding(.bottom, 22)

                            LazyVStack(spacing: 22) {
                                ForEach(roomMessages) { msg in
                                    ChatMessageRow(
                                        store: store,
                                        msg: msg,
                                        isMine: msg.senderId == store.currentUserId,
                                        isAssistant: msg.senderId == "argo",
                                        onOpenThread: { activeThreadMessageId = msg.id },
                                        onOpenWork: { wid, tid in
                                            store.selectedWorkId = wid
                                            store.selectedTaskId = tid
                                            store.selectedDestination = .work
                                        }
                                    )
                                }
                            }
                        }
                        .padding(.horizontal, 28)
                        .padding(.bottom, 16)
                        .frame(maxWidth: 840)
                        .frame(maxWidth: .infinity)
                    }
                    .background(ArgoPalette.paper)

                    // Elevated Floating Composer Card (matching chat.css .composer)
                    VStack(spacing: 0) {
                        VStack(alignment: .leading, spacing: 8) {
                            ZStack(alignment: .topLeading) {
                                TextEditor(text: $draftText)
                                    .font(.system(size: 14))
                                    .foregroundStyle(ArgoPalette.ink)
                                    .focused($composerFocused)
                                    .scrollContentBackground(.hidden)
                                    .frame(minHeight: 44, maxHeight: 108)

                                if draftText.isEmpty {
                                    Text(room.kind == .assistant
                                         ? lang.t("告诉 Argo 你的需求，或输入任务要求…", "Tell Argo what you need, or describe a task…")
                                         : lang.t("发消息给 \(roomTitle(room))…（聊天讨论不会自动签收任务）", "Message \(roomTitle(room))… (chat never approves tasks)"))
                                        .font(.system(size: 14))
                                        .foregroundStyle(ArgoPalette.muted)
                                        .padding(.top, 2)
                                        .padding(.leading, 5)
                                        .allowsHitTesting(false)
                                }
                            }

                            HStack(spacing: 6) {
                                Button {
                                    draftText += draftText.isEmpty ? "@" : " @"
                                    composerFocused = true
                                } label: {
                                    Image(systemName: "at")
                                        .font(.system(size: 13.5))
                                        .foregroundStyle(ArgoPalette.secondary)
                                        .frame(width: 28, height: 28)
                                        .argoHover(cornerRadius: 7)
                                }
                                .buttonStyle(.plain)
                                .help(lang.t("提及同事", "Mention"))

                                Button {
                                    store.selectedDestination = .library
                                } label: {
                                    Image(systemName: "paperclip")
                                        .font(.system(size: 13.5))
                                        .foregroundStyle(ArgoPalette.secondary)
                                        .frame(width: 28, height: 28)
                                        .argoHover(cornerRadius: 7)
                                }
                                .buttonStyle(.plain)
                                .help(lang.t("查看项目资料", "Project docs"))

                                Spacer()

                                Text("⌘↵")
                                    .font(.system(size: 11, weight: .medium))
                                    .foregroundStyle(ArgoPalette.muted)
                                    .padding(.trailing, 4)

                                Button {
                                    send(in: room.id)
                                } label: {
                                    Image(systemName: "arrow.up")
                                        .font(.system(size: 14, weight: .bold))
                                        .foregroundStyle(.white)
                                        .frame(width: 33, height: 33)
                                        .background(
                                            draftText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                                                ? ArgoPalette.accent.opacity(0.4)
                                                : ArgoPalette.accent
                                        )
                                        .clipShape(RoundedRectangle(cornerRadius: 10))
                                }
                                .buttonStyle(.plain)
                                .keyboardShortcut(.return, modifiers: .command)
                                .disabled(draftText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                            }
                        }
                        .padding(.horizontal, 14)
                        .padding(.top, 12)
                        .padding(.bottom, 10)
                        .background(ArgoPalette.paper)
                        .overlay(
                            RoundedRectangle(cornerRadius: 15)
                                .stroke(composerFocused ? ArgoPalette.accentFocus : ArgoPalette.border, lineWidth: composerFocused ? 1.5 : 1)
                        )
                        .clipShape(RoundedRectangle(cornerRadius: 15))
                        .shadow(
                            color: composerFocused ? ArgoPalette.accent.opacity(0.12) : ArgoPalette.cardShadow,
                            radius: composerFocused ? 12 : 10,
                            y: 3
                        )
                    }
                    .padding(.horizontal, 28)
                    .padding(.top, 8)
                    .padding(.bottom, 18)
                    .frame(maxWidth: 840)
                    .frame(maxWidth: .infinity)
                    .background(ArgoPalette.paper)
                }
                .frame(maxWidth: .infinity)
                .onAppear {
                    store.markRoomRead(room.id)
                }
            }

            // Right Inspector: Thread or Assistant Inbox
            if let threadMsgId = activeThreadMessageId,
               let rootMsg = store.messages.first(where: { $0.id == threadMsgId }) {
                Rectangle().fill(ArgoPalette.line).frame(width: 1)
                VStack(alignment: .leading, spacing: 12) {
                    HStack {
                        Text(lang.t("话题", "Thread"))
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(ArgoPalette.ink)
                        Spacer()
                        Button { activeThreadMessageId = nil } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(ArgoPalette.muted)
                                .frame(width: 26, height: 26)
                                .argoHover(cornerRadius: 7)
                        }
                        .buttonStyle(.plain)
                    }
                    Text(rootMsg.text)
                        .font(.system(size: 13))
                        .foregroundStyle(ArgoPalette.secondary)
                        .lineSpacing(3)
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(ArgoPalette.soft)
                        .clipShape(RoundedRectangle(cornerRadius: 10))

                    ScrollView {
                        VStack(alignment: .leading, spacing: 10) {
                            ForEach(rootMsg.threadReplies) { r in
                                HStack(alignment: .top, spacing: 8) {
                                    ArgoAvatar(id: r.senderId, name: store.personName(r.senderId), size: 26)
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(store.personName(r.senderId))
                                            .font(.system(size: 12, weight: .semibold))
                                            .foregroundStyle(ArgoPalette.ink)
                                        Text(r.text)
                                            .font(.system(size: 13))
                                            .foregroundStyle(ArgoPalette.secondary)
                                    }
                                }
                                .padding(10)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(ArgoPalette.surface)
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                            }
                        }
                    }

                    HStack(spacing: 8) {
                        TextField(lang.t("回复话题…", "Reply in thread…"), text: $threadReplyDraft)
                            .textFieldStyle(.plain)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 8)
                            .background(ArgoPalette.soft)
                            .overlay(RoundedRectangle(cornerRadius: 9).stroke(ArgoPalette.line, lineWidth: 1))
                            .clipShape(RoundedRectangle(cornerRadius: 9))
                            .onSubmit { sendThreadReply(rootMsg.id) }
                        Button {
                            sendThreadReply(rootMsg.id)
                        } label: {
                            Image(systemName: "arrow.up")
                                .font(.system(size: 12, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 30, height: 30)
                                .background(ArgoPalette.accent)
                                .clipShape(RoundedRectangle(cornerRadius: 8))
                        }
                        .buttonStyle(.plain)
                        .disabled(threadReplyDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
                .padding(16)
                .frame(width: 310)
                .background(ArgoPalette.paper)
            } else if showInboxInspector && currentRoom?.kind == .assistant {
                Rectangle().fill(ArgoPalette.line).frame(width: 1)
                VStack(alignment: .leading, spacing: 10) {
                    Text(lang.t("助手收件箱", "Assistant Inbox"))
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(ArgoPalette.ink)
                    Text(lang.t("已读只清未读，完成或验收后待处理才归零。", "Reading clears unread only; formal decisions clear pending items."))
                        .font(.system(size: 11.5))
                        .foregroundStyle(ArgoPalette.muted)
                    Rectangle().fill(ArgoPalette.line).frame(height: 1)

                    if store.pendingInboxItems.isEmpty {
                        VStack(spacing: 8) {
                            Image(systemName: "checkmark.circle")
                                .font(.system(size: 26))
                                .foregroundStyle(ArgoPalette.good)
                            Text(lang.t("暂无待处理", "All caught up"))
                                .font(.system(size: 13.5, weight: .medium))
                                .foregroundStyle(ArgoPalette.secondary)
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else {
                        ScrollView {
                            VStack(spacing: 10) {
                                ForEach(store.pendingInboxItems) { item in
                                    VStack(alignment: .leading, spacing: 8) {
                                        HStack {
                                            ArgoTagPill(text: item.workId)
                                            Spacer()
                                            if let v = item.version {
                                                Text("v\(v)").font(.caption.monospaced()).foregroundStyle(ArgoPalette.muted)
                                            }
                                        }
                                        Text(item.workTitle)
                                            .font(.system(size: 13.5, weight: .semibold))
                                            .foregroundStyle(ArgoPalette.ink)
                                        Text(item.taskId.isEmpty ? item.taskTitle : "\(item.taskId) · \(item.taskTitle)")
                                            .font(.system(size: 12))
                                            .foregroundStyle(ArgoPalette.secondary)
                                        if let detail = item.detail, !detail.isEmpty {
                                            Text(detail)
                                                .font(.system(size: 11.5))
                                                .foregroundStyle(ArgoPalette.muted)
                                                .lineLimit(2)
                                        }
                                        Button(item.actionLabel(lang)) {
                                            if item.sourceKind == .superagentTicket, let tid = item.ticketId {
                                                store.selectedTicketId = tid
                                                store.selectedDestination = .today
                                            } else {
                                                store.selectedWorkId = item.workId
                                                if !item.taskId.isEmpty { store.selectedTaskId = item.taskId }
                                                store.selectedDestination = .work
                                            }
                                        }
                                        .buttonStyle(ArgoPrimaryButtonStyle(fullWidth: true))
                                    }
                                    .padding(12)
                                    .background(ArgoPalette.surface)
                                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.line, lineWidth: 1))
                                    .clipShape(RoundedRectangle(cornerRadius: 12))
                                }
                            }
                        }
                    }
                }
                .padding(16)
                .frame(width: 296)
                .background(ArgoPalette.paper)
            }
        }
    }

    private func roomFilterBtn(_ idx: Int, _ title: String) -> some View {
        let active = roomFilter == idx
        return Button { roomFilter = idx } label: {
            Text(title)
                .font(.system(size: 12.5, weight: active ? .semibold : .medium))
                .foregroundStyle(active ? ArgoPalette.accent : ArgoPalette.secondary)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 6)
                .argoHover(cornerRadius: 7, active: active)
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func roomAvatar(_ room: ChatRoom, size: CGFloat) -> some View {
        switch room.kind {
        case .assistant:
            ArgoAvatar(id: "argo", name: "Argo", size: size, online: true)
        case .direct:
            let peerId = room.participantIds.first(where: { $0 != store.currentUserId }) ?? "zhou"
            ArgoAvatar(id: peerId, name: store.personName(peerId), size: size, online: true)
        case .channel:
            ZStack {
                Circle()
                    .fill(Color(hex: 0x16A47C).opacity(0.14))
                    .frame(width: size, height: size)
                Image(systemName: "number")
                    .font(.system(size: size * 0.44, weight: .bold))
                    .foregroundStyle(Color(hex: 0x16A47C))
            }
        }
    }

    private func roomTitle(_ room: ChatRoom) -> String {
        if room.kind == .assistant { return lang.t("Argo 助手", "Argo Assistant") }
        if room.kind == .direct, let peerId = room.participantIds.first(where: { $0 != store.currentUserId }) {
            return store.personName(peerId)
        }
        return room.title
    }

    private func send(in roomId: String) {
        store.sendMessage(roomId: roomId, text: draftText)
        draftText = ""
    }

    private func sendThreadReply(_ messageId: String) {
        store.addThreadReply(messageId: messageId, text: threadReplyDraft)
        threadReplyDraft = ""
    }
}

/// Individual chat message row with asymmetric bubbles, Voyage task card, and hover-reveal quick actions.
private struct ChatMessageRow: View {
    let store: ArgoStore
    let msg: ChatMessage
    let isMine: Bool
    let isAssistant: Bool
    let onOpenThread: () -> Void
    let onOpenWork: (String, String) -> Void

    @State private var isHovered = false
    private var lang: AppLanguage { store.language }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            if isMine { Spacer(minLength: 80) }

            if !isMine {
                ArgoAvatar(id: msg.senderId, name: store.personName(msg.senderId), size: 36)
            }

            VStack(alignment: isMine ? .trailing : .leading, spacing: 6) {
                // Byline + Hover quick actions
                HStack(spacing: 8) {
                    if !isMine {
                        Text(store.personName(msg.senderId))
                            .font(.system(size: 13.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.ink)
                    }
                    Text(msg.timestamp, style: .time)
                        .font(.system(size: 11.5))
                        .foregroundStyle(ArgoPalette.muted)
                    if isHovered {
                        HStack(spacing: 2) {
                            Button(action: onOpenThread) {
                                Image(systemName: "bubble.right")
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(ArgoPalette.secondary)
                                    .frame(width: 24, height: 22)
                                    .argoHover(cornerRadius: 5)
                            }
                            .buttonStyle(.plain)
                            .help(lang.t("在话题中回复", "Reply in thread"))

                            Button {
                                NSPasteboard.general.clearContents()
                                NSPasteboard.general.setString(msg.text, forType: .string)
                            } label: {
                                Image(systemName: "doc.on.doc")
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(ArgoPalette.secondary)
                                    .frame(width: 24, height: 22)
                                    .argoHover(cornerRadius: 5)
                            }
                            .buttonStyle(.plain)
                            .help(lang.t("复制", "Copy"))
                        }
                        .padding(.horizontal, 4)
                        .padding(.vertical, 2)
                        .background(ArgoPalette.paper)
                        .overlay(RoundedRectangle(cornerRadius: 7).stroke(ArgoPalette.line, lineWidth: 1))
                        .clipShape(RoundedRectangle(cornerRadius: 7))
                        .shadow(color: ArgoPalette.cardShadow, radius: 6, y: 2)
                        .transition(.opacity)
                    }
                }

                // Bubble or Editorial Assistant Text
                if isAssistant {
                    Text(msg.text)
                        .font(.system(size: 14))
                        .foregroundStyle(ArgoPalette.ink)
                        .lineSpacing(5)
                        .textSelection(.enabled)
                        .frame(maxWidth: 540, alignment: .leading)
                } else {
                    Text(msg.text)
                        .font(.system(size: 14))
                        .foregroundStyle(ArgoPalette.ink)
                        .lineSpacing(5)
                        .textSelection(.enabled)
                        .padding(.horizontal, 15)
                        .padding(.vertical, 11)
                        .background(isMine ? ArgoPalette.bubbleMine : ArgoPalette.bubbleOther)
                        .clipShape(ArgoBubbleShape(isMine: isMine))
                        .frame(maxWidth: 520, alignment: isMine ? .trailing : .leading)
                }

                // Rich Voyage Work Card (matching chat.css .work-card)
                if let workId = msg.workId, let taskId = msg.taskId {
                    VStack(alignment: .leading, spacing: 0) {
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(spacing: 6) {
                                    ArgoLogoMark(size: 13)
                                    Text("\(workId) · \(taskId)" + (msg.version.map { " · v\($0)" } ?? ""))
                                        .font(.system(size: 11.5, weight: .semibold, design: .monospaced))
                                        .foregroundStyle(ArgoPalette.accent)
                                }
                                Text(store.works.first(where: { $0.id == workId })?.title ?? workId)
                                    .font(.system(size: 15, weight: .semibold))
                                    .foregroundStyle(ArgoPalette.ink)
                            }
                            Spacer()
                            Image(systemName: "arrow.up.right.circle.fill")
                                .font(.system(size: 20))
                                .foregroundStyle(ArgoPalette.accent.opacity(0.8))
                        }
                        .padding(.horizontal, 15)
                        .padding(.vertical, 13)
                        .background(ArgoPalette.accentBg.opacity(0.65))

                        HStack {
                            Text(lang.t("点击进入事项详情核对与处理", "Open work item to review or act"))
                                .font(.system(size: 12))
                                .foregroundStyle(ArgoPalette.muted)
                            Spacer()
                            Button(lang.t("前往处理", "Open task")) {
                                onOpenWork(workId, taskId)
                            }
                            .buttonStyle(ArgoPrimaryButtonStyle())
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(ArgoPalette.paper)
                    }
                    .frame(maxWidth: 460)
                    .overlay(RoundedRectangle(cornerRadius: 13).stroke(ArgoPalette.border, lineWidth: 1))
                    .clipShape(RoundedRectangle(cornerRadius: 13))
                    .shadow(color: ArgoPalette.cardShadow, radius: 8, y: 2)
                }

                if !msg.threadReplies.isEmpty {
                    Button(action: onOpenThread) {
                        HStack(spacing: 5) {
                            Image(systemName: "arrow.turn.down.right")
                            Text("\(msg.threadReplies.count) \(lang.t("条话题回复", "thread replies"))")
                        }
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(ArgoPalette.accent)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(ArgoPalette.accentBg.opacity(0.7))
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }

            if isMine {
                ArgoAvatar(id: msg.senderId, name: store.personName(msg.senderId), size: 36)
            } else {
                Spacer(minLength: 40)
            }
        }
        .onHover { hovering in
            withAnimation(.easeOut(duration: 0.12)) { isHovered = hovering }
        }
    }
}

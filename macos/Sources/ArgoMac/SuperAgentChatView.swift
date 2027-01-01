import AppKit
import SwiftUI
import ArgoCore

private enum RightDrawerMode: Equatable {
    case hidden
    case inspector
    case activityDetail(activityId: String)
    case artifact(path: String)
    case soul
    case memory
}

/// Primary #1 Super-Agent Chat Entry (Muse-faithful layout):
/// - Left (~220pt): Search pill + `Main chat` + `Side chats (+)`
/// - Center (spacious): Floating animated Argo mascot pill (`is working` / click -> Inspector),
///   clean conversational feed with inline rendered Markdown + Muse Document Cards + dashed action pills,
///   and floating bottom `+ Message` pill composer.
/// - Right (contextual): Smoothly switches between 4-tab `AgentInspectorDrawer` (Activity / Approvals /
///   Identity: SOUL & MEMORY / Inbox) and full Muse Document/Artifact/SOUL/MEMORY Canvas with `Save`.
struct SuperAgentChatView: View {
    private static let chatListWidth: CGFloat = 224
    private static let dividerWidth: CGFloat = 1
    private static let centerMinWidth: CGFloat = 420
    private static let centerMinWidthWithDrawer: CGFloat = 320
    private static let inspectorMinWidth: CGFloat = 340
    private static let inspectorIdealWidth: CGFloat = 360
    private static let inspectorMaxWidth: CGFloat = 390
    private static let previewMinWidth: CGFloat = 460
    private static let previewIdealWidth: CGFloat = 660

    @Bindable var store: ArgoStore
    var onConvertToWork: (WorkDraftPrefill) -> Void

    @State private var searchQuery: String = ""
    @State private var composerText: String = ""
    @State private var attachedDocIds: [String] = []
    @State private var showChatList: Bool = true
    @State private var rightDrawer: RightDrawerMode = .hidden
    @State private var canvasFullscreen: Bool = false
    @State private var showToolSteps: Bool = false
    @State private var expandedTechStepIds: Set<String> = []
    @State private var selectedActivityStepId: String = "__end__"
    @State private var showActivityTechDetail: Bool = false
    @State private var canvasEditMode: Bool = false
    @State private var editingText: String = ""
    @State private var saveToast: String?
    @State private var creatingNewSideChat: Bool = false

    private var lang: AppLanguage { store.language }

    private var activeTicket: SuperAgentTicket? {
        if creatingNewSideChat { return nil }
        if let id = store.selectedTicketId,
           let found = store.spaceSuperagentTickets.first(where: { $0.id == id }) {
            return found
        }
        return store.mainChatTicket ?? store.spaceSuperagentTickets.first
    }

    private var filteredSideChats: [SuperAgentTicket] {
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let base = store.sideChatTickets
        if q.isEmpty { return base }
        return base.filter { $0.title.lowercased().contains(q) || $0.prompt.lowercased().contains(q) }
    }

    var body: some View {
        GeometryReader { proxy in
            workbenchContent(availableWidth: proxy.size.width)
        }
        .background(ArgoPalette.paper)
        .task {
            await store.connectDshIfNeeded()
            await store.refreshSuperagentOverview()
            if store.selectedTicketId == nil {
                store.selectedTicketId = store.mainChatTicket?.id ?? store.spaceSuperagentTickets.first?.id
            }
        }
    }

    private func workbenchContent(availableWidth: CGFloat) -> some View {
        let hasRightDrawer = rightDrawer != .hidden
        let isInspector = rightDrawer == .inspector
        let rightDrawerMinWidth = isInspector ? Self.inspectorMinWidth : Self.previewMinWidth
        let rightDrawerIdealWidth = isInspector ? Self.inspectorIdealWidth : Self.previewIdealWidth
        let rightDrawerMaxWidth: CGFloat = (isInspector && !canvasFullscreen) ? Self.inspectorMaxWidth : .infinity
        let minWidthWithChatList = Self.chatListWidth
            + Self.dividerWidth
            + Self.centerMinWidthWithDrawer
            + Self.dividerWidth
            + rightDrawerMinWidth
        let canShowChatList = !hasRightDrawer || availableWidth >= minWidthWithChatList
        let showsChatList = !canvasFullscreen && showChatList && canShowChatList

        return HStack(spacing: 0) {
            // 1. Left Chat Column: Search + Main chat + Side chats (+)
            if showsChatList {
                chatListSidebar
                    .frame(width: Self.chatListWidth)
                Divider().overlay(ArgoPalette.line)
            }

            // 2. Center Primary Chat Canvas with Floating Animated Mascot Pill
            if !canvasFullscreen {
                centerChatCanvas(canShowChatList: canShowChatList)
                    .frame(
                        minWidth: hasRightDrawer ? Self.centerMinWidthWithDrawer : Self.centerMinWidth,
                        maxWidth: .infinity,
                        maxHeight: .infinity
                    )
            }

            // 3. Right Contextual Drawer: Argo Nautical Chart OR Markdown/HTML/CSV/SOUL/MEMORY Preview
            if hasRightDrawer {
                if !canvasFullscreen {
                    Divider().overlay(ArgoPalette.line)
                }
                rightContextualPane
                    .frame(
                        minWidth: rightDrawerMinWidth,
                        idealWidth: rightDrawerIdealWidth,
                        maxWidth: rightDrawerMaxWidth,
                        maxHeight: .infinity
                    )
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }

    // =========================================================================
    // MARK: - 1. Left Column: Search + Main chat + Side chats (+)
    // =========================================================================

    private var chatListSidebar: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Search Pill + More
            HStack(spacing: 8) {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 12))
                        .foregroundStyle(ArgoPalette.muted)
                    TextField(lang.t("Search", "Search"), text: $searchQuery)
                        .textFieldStyle(.plain)
                        .font(.system(size: 13))
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 7)
                .background(ArgoPalette.soft)
                .clipShape(Capsule())

                Menu {
                    Button(lang.t("新建 Side chat", "New side chat")) {
                        startNewSideChat()
                    }
                    Divider()
                    Section(lang.t("Router 接管策略", "Policy")) {
                        ForEach(["auto", "observe", "off"], id: \.self) { m in
                            Button {
                                Task { await store.setSuperagentAcceptMode(m) }
                            } label: {
                                Text(m.uppercased() + (store.superagentPolicy.acceptMode == m ? " ✓" : ""))
                            }
                        }
                    }
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.system(size: 13))
                        .foregroundStyle(ArgoPalette.muted)
                        .frame(width: 24, height: 24)
                }
                .menuStyle(.borderlessButton)
                .frame(width: 24)
            }
            .padding(.horizontal, 12)
            .padding(.top, 12)
            .padding(.bottom, 14)

            // Main chat pinned row
            let main = store.mainChatTicket
            let isMainSelected = !creatingNewSideChat && (activeTicket?.id == main?.id && main != nil)
            Button {
                creatingNewSideChat = false
                if let main {
                    store.selectedTicketId = main.id
                }
            } label: {
                HStack(spacing: 8) {
                    Text(lang.t("Main chat", "Main chat"))
                        .font(.system(size: 13.5, weight: isMainSelected ? .semibold : .medium))
                        .foregroundStyle(ArgoPalette.ink)
                    Spacer()
                    if main?.stage == "working" {
                        Circle().fill(ArgoPalette.accent).frame(width: 6, height: 6)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(isMainSelected ? ArgoPalette.soft : Color.clear)
                .clipShape(RoundedRectangle(cornerRadius: 10))
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 8)

            // Side chats header with + button
            HStack {
                Text(lang.t("Side chats", "Side chats"))
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(ArgoPalette.muted)
                Spacer()
                Button {
                    startNewSideChat()
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 12.5, weight: .medium))
                        .foregroundStyle(ArgoPalette.secondary)
                        .frame(width: 22, height: 22)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("chat.newSide")
                .help(lang.t("新建并行 Side chat", "New Side chat"))
            }
            .padding(.horizontal, 16)
            .padding(.top, 18)
            .padding(.bottom, 6)

            // Side chats list
            ScrollView {
                LazyVStack(spacing: 2) {
                    if creatingNewSideChat {
                        HStack(spacing: 8) {
                            Text(lang.t("新会话…", "New side chat…"))
                                .font(.system(size: 13, weight: .medium))
                                .foregroundStyle(ArgoPalette.accent)
                            Spacer()
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(ArgoPalette.accentBg)
                        .clipShape(RoundedRectangle(cornerRadius: 9))
                    }

                    ForEach(filteredSideChats) { tk in
                        let sel = !creatingNewSideChat && activeTicket?.id == tk.id
                        Button {
                            creatingNewSideChat = false
                            store.selectedTicketId = tk.id
                            showToolSteps = false
                        } label: {
                            HStack(spacing: 8) {
                                Text(tk.title)
                                    .font(.system(size: 13, weight: sel ? .semibold : .regular))
                                    .foregroundStyle(sel ? ArgoPalette.ink : ArgoPalette.ink.opacity(0.86))
                                    .lineLimit(1)
                                Spacer()
                                if tk.stage == "working" {
                                    Circle().fill(ArgoPalette.accent).frame(width: 6, height: 6)
                                } else if tk.needsAttention {
                                    Circle().fill(ArgoPalette.warn).frame(width: 6, height: 6)
                                }
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8.5)
                            .background(sel ? ArgoPalette.soft : Color.clear)
                            .clipShape(RoundedRectangle(cornerRadius: 9))
                        }
                        .buttonStyle(.plain)
                        .contextMenu {
                            Button(lang.t("删除此 Side chat", "Delete Side chat"), role: .destructive) {
                                Task { await store.deleteSideChat(ticketId: tk.id) }
                            }
                        }
                    }
                }
                .padding(.horizontal, 8)
                .padding(.bottom, 16)
            }
        }
        .background(ArgoPalette.paper)
    }

    // =========================================================================
    // MARK: - 2. Center Chat Canvas + Floating Mascot Pill + Bottom Pill Composer
    // =========================================================================

    private func centerChatCanvas(canShowChatList: Bool) -> some View {
        ZStack(alignment: .top) {
            VStack(spacing: 0) {
                // Message Stream
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        // Top breathing room for floating mascot pill
                        Color.clear.frame(height: 82)

                        if let ticket = activeTicket, (!ticket.prompt.isEmpty || !ticket.messages.isEmpty || !ticket.responseText.isEmpty) {
                            // User goal / conversation turns
                            if !ticket.messages.isEmpty {
                                ForEach(ticket.messages) { msg in
                                    if msg.role == "user" {
                                        userBubble(msg.text)
                                    } else {
                                        assistantMessageBlock(text: msg.text, ticket: ticket, attachArtifacts: msg.id == ticket.messages.last(where: { $0.role != "user" })?.id)
                                    }
                                }
                            } else {
                                if !ticket.prompt.isEmpty {
                                    userBubble(ticket.prompt)
                                }
                            }

                            // Quiet collapsible execution steps pill
                            if !ticket.toolSteps.isEmpty || ticket.stage == "working" {
                                quietStepsPill(ticket)
                            }

                            // Live streaming response (if not yet committed into ticket.messages)
                            if !ticket.responseText.isEmpty && ticket.messages.last?.text != ticket.responseText {
                                assistantMessageBlock(text: ticket.responseText, ticket: ticket, attachArtifacts: true)
                            }

                            if let err = ticket.errorDetail, !err.isEmpty {
                                Text(err)
                                    .font(.system(size: 12.5))
                                    .foregroundStyle(.red)
                                    .padding(12)
                                    .background(Color.red.opacity(0.08))
                                    .clipShape(RoundedRectangle(cornerRadius: 12))
                            }

                            // Muse-style Stacked Dashed Action Pills
                            VStack(alignment: .leading, spacing: 8) {
                                if ticket.stage == "working" {
                                    dashedActionPill(lang.t("停止当前执行", "Stop execution")) {
                                        Task { await store.stopSuperagentTicket(ticketId: ticket.id) }
                                    }
                                } else if ticket.stage == "awaiting_review" {
                                    dashedActionPill(lang.t("签收完成本次交付", "Approve & complete")) {
                                        Task { await store.approveSuperagentTicket(ticketId: ticket.id) }
                                    }
                                    .accessibilityIdentifier("ticket.approve")
                                }
                                if !ticket.responseText.isEmpty {
                                    dashedActionPill(lang.t("转为正式协作事项", "Convert to formal work item")) {
                                        onConvertToWork(store.makeWorkDraftPrefill(from: ticket))
                                    }
                                }
                            }
                            .padding(.top, 4)

                            // Subtle timestamp divider
                            Text(formattedNow(ticket.updatedAt))
                                .font(.system(size: 11))
                                .foregroundStyle(ArgoPalette.muted)
                                .frame(maxWidth: .infinity)
                                .padding(.top, 6)
                        } else {
                            emptyChatPrompt
                        }

                        Color.clear.frame(height: 16)
                    }
                    .frame(maxWidth: 660, alignment: .leading)
                    .padding(.horizontal, 28)
                    .frame(maxWidth: .infinity)
                }

                // Attached library document chips above composer
                if !attachedDocIds.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(attachedDocIds, id: \.self) { fid in
                                if let doc = store.spaceDocs.first(where: { $0.id == fid }) {
                                    HStack(spacing: 5) {
                                        Image(systemName: "paperclip")
                                            .font(.system(size: 10))
                                        Text("\(doc.name) v\(doc.version)")
                                            .font(.system(size: 11.5, weight: .medium))
                                        Button {
                                            attachedDocIds.removeAll(where: { $0 == fid })
                                        } label: {
                                            Image(systemName: "xmark")
                                                .font(.system(size: 9, weight: .bold))
                                        }
                                        .buttonStyle(.plain)
                                    }
                                    .foregroundStyle(ArgoPalette.accent)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 4)
                                    .background(ArgoPalette.accentBg)
                                    .clipShape(Capsule())
                                }
                            }
                        }
                    }
                    .frame(maxWidth: 680)
                    .padding(.horizontal, 26)
                }

                // Bottom Floating `+ Message` Capsule Composer
                HStack(spacing: 10) {
                    Menu {
                        Button(lang.t("新建 Side chat", "New Side chat")) {
                            startNewSideChat()
                        }
                        Divider()
                        Section(lang.t("附加当前空间资料", "Attach authorized docs")) {
                            ForEach(store.spaceDocs.filter { $0.canRead(userId: store.currentUserId) }) { doc in
                                let attached = attachedDocIds.contains(doc.id)
                                Button {
                                    if attached {
                                        attachedDocIds.removeAll(where: { $0 == doc.id })
                                    } else {
                                        attachedDocIds.append(doc.id)
                                    }
                                } label: {
                                    Text((attached ? "✓ " : "") + "\(doc.name) (v\(doc.version))")
                                }
                            }
                        }
                    } label: {
                        Image(systemName: "plus")
                            .font(.system(size: 15, weight: .medium))
                            .foregroundStyle(ArgoPalette.secondary)
                            .frame(width: 28, height: 28)
                    }
                    .menuStyle(.borderlessButton)
                    .frame(width: 28)
                    .help(lang.t("附加资料或新建 Side chat", "Attach files or start Side chat"))

                    TextField(lang.t("Message", "Message"), text: $composerText)
                        .textFieldStyle(.plain)
                        .font(.system(size: 14))
                        .accessibilityIdentifier("chat.input")
                        .onSubmit { sendComposer() }

                    if activeTicket?.stage == "working", let tk = activeTicket {
                        Button {
                            Task { await store.stopSuperagentTicket(ticketId: tk.id) }
                        } label: {
                            Image(systemName: "stop.fill")
                                .font(.system(size: 11))
                                .foregroundStyle(.white)
                                .frame(width: 28, height: 28)
                                .background(Color.red)
                                .clipShape(Circle())
                        }
                        .buttonStyle(.plain)
                    } else {
                        Button {
                            sendComposer()
                        } label: {
                            Image(systemName: "arrow.up")
                                .font(.system(size: 12.5, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 28, height: 28)
                                .background(composerText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? ArgoPalette.muted.opacity(0.35) : ArgoPalette.accent)
                                .clipShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("chat.send")
                        .disabled(composerText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 9)
                .background(ArgoPalette.surface)
                .overlay(Capsule().stroke(ArgoPalette.border, lineWidth: 1))
                .clipShape(Capsule())
                .frame(maxWidth: 680)
                .padding(.horizontal, 24)
                .padding(.bottom, 16)
                .padding(.top, 6)
            }

            // Top Floating Overlay Bar: Left sidebar toggle + Center Animated Argo Mascot Pill
            HStack(alignment: .top) {
                if canShowChatList {
                    Button {
                        withAnimation(.easeInOut(duration: 0.16)) { showChatList.toggle() }
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: "line.3.horizontal")
                                .font(.system(size: 12))
                            if !showChatList {
                                Text("Chats")
                                    .font(.system(size: 12, weight: .medium))
                            }
                        }
                        .foregroundStyle(ArgoPalette.secondary)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(.ultraThinMaterial)
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .padding(.top, 12)
                    .padding(.leading, 14)
                } else {
                    Color.clear.frame(width: 44, height: 1)
                        .padding(.leading, 14)
                }

                Spacer()

                // Floating Argo "星舟" Companion Trigger (real event-driven state; click -> Nautical Chart)
                FloatingArgoMascotPill(
                    name: store.agentProfile.name,
                    state: currentStarboatState,
                    statusDetail: currentStarboatDetail,
                    lang: lang
                ) {
                    withAnimation(.easeInOut(duration: 0.18)) {
                        rightDrawer = (rightDrawer == .inspector) ? .hidden : .inspector
                    }
                }
                .padding(.top, 8)

                Spacer()

                // Quick Right-Side Preview Trigger for Output Markdown / HTML / CSV Artifacts
                if let tk = activeTicket {
                    let outputs = tk.artifacts.filter(\.isOutput)
                    if !outputs.isEmpty {
                        Button {
                            let preferred = outputs.first(where: { $0.ext == "html" || $0.ext == "htm" })
                                ?? outputs.first(where: { $0.ext == "md" })
                                ?? outputs[0]
                            openArtifactPreview(ticket: tk, relPath: preferred.path)
                        } label: {
                            HStack(spacing: 5) {
                                Image(systemName: "sidebar.right")
                                    .font(.system(size: 11.5))
                                Text(lang.t("右侧预览 (\(outputs.count))", "Preview (\(outputs.count))"))
                                    .font(.system(size: 11.5, weight: .medium))
                            }
                            .foregroundStyle(ArgoStarboatPalette.deepSea)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(ArgoStarboatPalette.cyan.opacity(0.24))
                            .overlay(Capsule().stroke(ArgoStarboatPalette.cyan.opacity(0.65), lineWidth: 1))
                            .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                        .padding(.top, 12)
                        .padding(.trailing, 14)
                    } else {
                        Color.clear.frame(width: 44, height: 1)
                            .padding(.trailing, 14)
                    }
                } else {
                    Color.clear.frame(width: 44, height: 1)
                        .padding(.trailing, 14)
                }
            }
        }
    }

    private var currentStarboatState: ArgoStarboatState {
        if activeTicket?.stage == "working" || store.liveAgentAction != nil {
            return .working
        }
        if activeTicket?.needsAttention == true
            || activeTicket?.outcome == "stopped_by_person"
            || activeTicket?.stage == "blocked"
        {
            return .needsAttention
        }
        if activeTicket?.stage == "ended" && activeTicket?.outcome == "completed" {
            return .completed
        }
        return .idle
    }

    private var currentStarboatDetail: String? {
        if let live = store.liveAgentAction, !live.isEmpty { return live }
        if activeTicket?.stage == "working" { return lang.t("航行处理中", "Sailing") }
        if activeTicket?.outcome == "stopped_by_person" { return lang.t("停泊 · 已中断", "Docked · Interrupted") }
        if activeTicket?.stage == "blocked" { return lang.t("停泊 · 需处理", "Docked · Blocked") }
        if activeTicket?.needsAttention == true { return lang.t("停泊 · 待确认", "Docked · Review") }
        return nil
    }

    // =========================================================================
    // MARK: - 3. Right Contextual Pane: Argo "航海图" OR Document Canvas
    // =========================================================================

    @ViewBuilder
    private var rightContextualPane: some View {
        switch rightDrawer {
        case .hidden:
            EmptyView()
        case .inspector:
            AgentInspectorDrawer(
                store: store,
                activeTicket: activeTicket,
                boatState: currentStarboatState,
                onOpenSoul: {
                    editingText = store.agentProfile.soul.content
                    canvasEditMode = false
                    withAnimation(.easeInOut(duration: 0.16)) { rightDrawer = .soul }
                },
                onOpenMemory: {
                    editingText = store.agentProfile.memory.content
                    canvasEditMode = false
                    withAnimation(.easeInOut(duration: 0.16)) { rightDrawer = .memory }
                },
                onOpenActivity: { act in
                    selectedActivityStepId = "__end__"
                    showActivityTechDetail = false
                    withAnimation(.easeInOut(duration: 0.16)) {
                        rightDrawer = .activityDetail(activityId: act.id)
                    }
                },
                onOpenGoalDoc: { doc in
                    if doc.path == "SOUL.md" {
                        editingText = store.agentProfile.soul.content
                        canvasEditMode = false
                        withAnimation(.easeInOut(duration: 0.16)) { rightDrawer = .soul }
                    } else if doc.path == "MEMORY.md" {
                        editingText = store.agentProfile.memory.content
                        canvasEditMode = false
                        withAnimation(.easeInOut(duration: 0.16)) { rightDrawer = .memory }
                    } else if let libDoc = store.spaceDocs.first(where: { $0.id == doc.path }) {
                        store.selectedDocId = libDoc.id
                        store.selectedDestination = .library
                    }
                },
                onStartSideChatFromEmail: { mail in
                    creatingNewSideChat = true
                    composerText = lang.t("处理助手收件箱邮件《\(mail.subject)》（发件人：\(mail.from)）：\(mail.preview)", "Handle inbox email \"\(mail.subject)\" from \(mail.from): \(mail.preview)")
                    withAnimation { rightDrawer = .hidden }
                    sendComposer()
                },
                onDiscussFeedItem: { item in
                    composerText = lang.t("关于「\(item.title)」：\(item.summary)\n我想进一步讨论：", "About \"\(item.title)\": \(item.summary)\nLet's discuss: ")
                    creatingNewSideChat = false
                },
                onRunFeedItem: { item in
                    let prompt = (item.actionPrompt?.isEmpty == false) ? item.actionPrompt! : "\(item.title)：\(item.summary)"
                    creatingNewSideChat = true
                    composerText = prompt
                    withAnimation { rightDrawer = .hidden }
                    sendComposer()
                },
                onClose: {
                    withAnimation(.easeInOut(duration: 0.16)) { rightDrawer = .hidden }
                }
            )
        case .activityDetail(let activityId):
            activityDetailCanvas(activityId: activityId)
        case .soul:
            museDocumentCanvas(
                title: "SOUL.md",
                ext: "md",
                content: store.agentProfile.soul.content,
                editable: true,
                onSave: { newText in
                    try await store.saveAgentSoul(newText)
                }
            )
        case .memory:
            museDocumentCanvas(
                title: "MEMORY.md",
                ext: "md",
                content: store.agentProfile.memory.content,
                editable: true,
                onSave: { newText in
                    try await store.saveAgentMemory(newText)
                }
            )
        case .artifact(let relPath):
            let name = (relPath as NSString).lastPathComponent
            let ext = (name as NSString).pathExtension.lowercased()
            let fileURL: URL? = activeTicket?.workspacePath.map {
                URL(fileURLWithPath: $0).appendingPathComponent(relPath)
            }
            museDocumentCanvas(
                title: name,
                ext: ext,
                content: store.selectedArtifactContent ?? "",
                editable: !relPath.hasPrefix("docs/"),
                isLoading: store.artifactLoading,
                loadError: store.artifactError,
                artifactSwitcher: activeTicket?.artifacts.filter(\.isOutput) ?? [],
                activeArtifactPath: relPath,
                externalFileURL: fileURL,
                onSelectArtifact: { newPath in
                    if let tk = activeTicket {
                        openArtifactPreview(ticket: tk, relPath: newPath)
                    }
                },
                onSave: { newText in
                    if let tk = activeTicket {
                        try await store.saveTicketArtifact(ticket: tk, relPath: relPath, content: newText)
                    }
                }
            )
        }
    }

    private func activityDetailCanvas(activityId: String) -> some View {
        let activity = store.agentProfile.activities.first(where: { $0.id == activityId })
        let ticket = activity?.chatId.flatMap { cid in store.spaceSuperagentTickets.first(where: { $0.id == cid }) }
        let steps = ticket?.toolSteps ?? []
        let isInterrupted = activity?.status == "interrupted" || ticket?.outcome == "stopped_by_person"
        let isFailed = activity?.status == "failed" || ticket?.stage == "blocked"
        let endLabel = isInterrupted
            ? lang.t("已中断 (Interrupted)", "Interrupted")
            : (isFailed ? lang.t("未完成 (Failed)", "Failed") : lang.t("已完成 (Completed)", "Completed"))

        return VStack(spacing: 0) {
            // Top bar
            HStack(spacing: 10) {
                Button {
                    withAnimation(.easeInOut(duration: 0.16)) {
                        canvasFullscreen = false
                        rightDrawer = .inspector
                    }
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "chevron.left").font(.system(size: 11.5, weight: .semibold))
                        Text("Activity").font(.system(size: 12.5, weight: .medium))
                    }
                    .foregroundStyle(ArgoPalette.secondary)
                }
                .buttonStyle(.plain)

                Text(activity?.title ?? lang.t("执行详情", "Activity Detail"))
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundStyle(ArgoPalette.ink)
                    .lineLimit(1)

                Spacer()

                Button {
                    withAnimation(.easeInOut(duration: 0.16)) { canvasFullscreen.toggle() }
                } label: {
                    Image(systemName: canvasFullscreen ? "sidebar.left" : "arrow.up.left.and.arrow.down.right")
                        .font(.system(size: 12.5))
                        .foregroundStyle(ArgoPalette.secondary)
                }
                .buttonStyle(.plain)

                Button {
                    withAnimation(.easeInOut(duration: 0.16)) {
                        canvasFullscreen = false
                        rightDrawer = .hidden
                    }
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12.5))
                        .foregroundStyle(ArgoPalette.secondary)
                        .frame(width: 24, height: 24)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 16)
            .frame(height: 50)
            .background(ArgoPalette.paper)

            Divider().overlay(ArgoPalette.line)

            // Muse Split Activity Detail: Left Timeline (Started -> steps -> Completed/Interrupted) | Right Explanation
            HStack(spacing: 0) {
                // Left Vertical Timeline
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        timelineNode(
                            id: "__start__",
                            title: lang.t("已开始 (Started)", "Started"),
                            dotColor: ArgoPalette.accent,
                            isLast: false
                        )
                        ForEach(steps) { step in
                            timelineNode(
                                id: step.id,
                                title: step.displayLabel(lang),
                                dotColor: step.status == "completed" ? ArgoPalette.good : (step.status == "denied" ? .red : ArgoPalette.warn),
                                isLast: false
                            )
                        }
                        timelineNode(
                            id: "__end__",
                            title: endLabel,
                            dotColor: isInterrupted ? ArgoPalette.warn : (isFailed ? .red : ArgoPalette.good),
                            isLast: true
                        )
                    }
                    .padding(16)
                }
                .frame(width: 230)
                .background(ArgoPalette.surface)

                Divider().overlay(ArgoPalette.line)

                // Right Selected Step Explanation / Completion Summary
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        if selectedActivityStepId == "__start__" {
                            Text(lang.t("任务已开始", "Started"))
                                .font(.system(size: 16, weight: .bold))
                                .foregroundStyle(ArgoPalette.ink)
                            Text(ticket?.prompt ?? activity?.title ?? "")
                                .font(.system(size: 13.5))
                                .foregroundStyle(ArgoPalette.secondary)
                                .lineSpacing(4)
                        } else if selectedActivityStepId == "__end__" {
                            HStack(spacing: 8) {
                                Image(systemName: isInterrupted ? "pause.circle.fill" : (isFailed ? "xmark.circle.fill" : "checkmark.circle.fill"))
                                    .foregroundStyle(isInterrupted ? ArgoPalette.warn : (isFailed ? .red : ArgoPalette.good))
                                Text(endLabel)
                                    .font(.system(size: 16, weight: .bold))
                                    .foregroundStyle(ArgoPalette.ink)
                            }
                            if isInterrupted {
                                Text(lang.t("本次执行已被人工中断，未完成后续步骤，已有产物保留在工作区。", "This run was interrupted by the user. No further steps were executed."))
                                    .font(.system(size: 13))
                                    .foregroundStyle(ArgoPalette.warn)
                                    .padding(10)
                                    .background(ArgoPalette.warnBg)
                                    .clipShape(RoundedRectangle(cornerRadius: 8))
                            } else if let err = ticket?.errorDetail, !err.isEmpty {
                                Text(err)
                                    .font(.system(size: 13))
                                    .foregroundStyle(.red)
                                    .padding(10)
                                    .background(Color.red.opacity(0.08))
                                    .clipShape(RoundedRectangle(cornerRadius: 8))
                            }
                            if let summary = ticket?.responseText, !summary.isEmpty {
                                RichMarkdownView(text: summary, compact: false)
                            } else {
                                Text(activity?.subtitle ?? lang.t("已完成本次处理。", "Completed."))
                                    .font(.system(size: 13.5))
                                    .foregroundStyle(ArgoPalette.secondary)
                            }
                        } else if let step = steps.first(where: { $0.id == selectedActivityStepId }) {
                            Text(step.displayLabel(lang))
                                .font(.system(size: 16, weight: .bold))
                                .foregroundStyle(step.status == "denied" ? .red : ArgoPalette.ink)

                            Text(
                                step.status == "completed"
                                    ? lang.t("该步骤已顺利完成，结果已纳入当前任务上下文。", "This step completed successfully and fed into the active context.")
                                    : (step.status == "denied"
                                        ? lang.t("该步骤未能执行成功或被策略拦截，详见下方说明。", "This step failed or was blocked by policy.")
                                        : lang.t("正在执行此步骤…", "Currently executing this step…"))
                            )
                            .font(.system(size: 13.5))
                            .foregroundStyle(ArgoPalette.secondary)
                            .lineSpacing(4)

                            if let errMsg = step.errorMessage, !errMsg.isEmpty {
                                Text(errMsg)
                                    .font(.system(size: 12.5))
                                    .foregroundStyle(.red)
                                    .padding(10)
                                    .background(Color.red.opacity(0.08))
                                    .clipShape(RoundedRectangle(cornerRadius: 8))
                            }

                            DisclosureGroup(isExpanded: $showActivityTechDetail) {
                                Text(step.resolvedTechnicalDetail)
                                    .font(.system(size: 11, design: .monospaced))
                                    .foregroundStyle(ArgoPalette.secondary)
                                    .textSelection(.enabled)
                                    .padding(10)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(ArgoPalette.soft)
                                    .clipShape(RoundedRectangle(cornerRadius: 8))
                                    .padding(.top, 6)
                            } label: {
                                Text(lang.t("查看技术详情（原始参数与输出）", "Technical details"))
                                    .font(.system(size: 12, weight: .medium))
                                    .foregroundStyle(ArgoPalette.muted)
                            }
                        }
                    }
                    .padding(24)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .background(ArgoPalette.paper)
            }
        }
    }

    private func timelineNode(id: String, title: String, dotColor: Color, isLast: Bool) -> some View {
        let selected = selectedActivityStepId == id
        return Button {
            selectedActivityStepId = id
            showActivityTechDetail = false
        } label: {
            HStack(alignment: .top, spacing: 10) {
                VStack(spacing: 0) {
                    Circle()
                        .fill(dotColor)
                        .frame(width: 9, height: 9)
                        .padding(.top, 5)
                    if !isLast {
                        Rectangle()
                            .fill(ArgoPalette.line)
                            .frame(width: 1.5, height: 26)
                    }
                }
                Text(title)
                    .font(.system(size: 12.5, weight: selected ? .semibold : .regular))
                    .foregroundStyle(selected ? ArgoPalette.ink : ArgoPalette.secondary)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                    .padding(.vertical, 2)
                Spacer()
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(selected ? ArgoPalette.accentBg : Color.clear)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func openArtifactPreview(ticket: SuperAgentTicket, relPath: String) {
        canvasEditMode = false
        withAnimation(.easeInOut(duration: 0.16)) {
            showChatList = false
            rightDrawer = .artifact(path: relPath)
        }
        Task {
            await store.loadTicketArtifact(ticket: ticket, relPath: relPath)
            editingText = store.selectedArtifactContent ?? ""
        }
    }

    private func museDocumentCanvas(
        title: String,
        ext: String,
        content: String,
        editable: Bool,
        isLoading: Bool = false,
        loadError: String? = nil,
        artifactSwitcher: [WorkspaceArtifact] = [],
        activeArtifactPath: String? = nil,
        externalFileURL: URL? = nil,
        onSelectArtifact: ((String) -> Void)? = nil,
        onSave: @escaping (String) async throws -> Void
    ) -> some View {
        let isHtml = ext == "html" || ext == "htm"
        let isCsv = ext == "csv"

        return VStack(spacing: 0) {
            // Document Toolbar
            HStack(spacing: 10) {
                Button {
                    withAnimation(.easeInOut(duration: 0.16)) { canvasFullscreen.toggle() }
                } label: {
                    Image(systemName: canvasFullscreen ? "sidebar.left" : "arrow.up.left.and.arrow.down.right")
                        .font(.system(size: 13))
                        .foregroundStyle(ArgoPalette.secondary)
                        .frame(width: 26, height: 26)
                }
                .buttonStyle(.plain)
                .help(lang.t("全屏 / 分栏切换", "Toggle fullscreen"))

                Text(title)
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundStyle(ArgoPalette.ink)
                    .lineLimit(1)

                Spacer()

                if editable {
                    HStack(spacing: 2) {
                        Button {
                            canvasEditMode = false
                        } label: {
                            Text(lang.t("预览", "Preview"))
                                .font(.system(size: 11.5, weight: !canvasEditMode ? .semibold : .regular))
                                .foregroundStyle(!canvasEditMode ? ArgoPalette.ink : ArgoPalette.muted)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 4)
                                .background(!canvasEditMode ? ArgoPalette.paper : Color.clear)
                                .clipShape(RoundedRectangle(cornerRadius: 6))
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("canvas.tab.preview")

                        Button {
                            editingText = content
                            canvasEditMode = true
                        } label: {
                            Text(isHtml ? lang.t("源码", "Source") : lang.t("编辑", "Edit"))
                                .font(.system(size: 11.5, weight: canvasEditMode ? .semibold : .regular))
                                .foregroundStyle(canvasEditMode ? ArgoPalette.ink : ArgoPalette.muted)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 4)
                                .background(canvasEditMode ? ArgoPalette.paper : Color.clear)
                                .clipShape(RoundedRectangle(cornerRadius: 6))
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("canvas.tab.edit")
                    }
                    .padding(3)
                    .background(ArgoPalette.soft)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                }

                if let fileURL = externalFileURL {
                    Button {
                        NSWorkspace.shared.open(fileURL)
                    } label: {
                        Image(systemName: "arrow.up.right.square")
                            .font(.system(size: 12.5))
                            .foregroundStyle(ArgoPalette.secondary)
                            .frame(width: 26, height: 26)
                    }
                    .buttonStyle(.plain)
                    .help(lang.t("用系统默认应用/浏览器打开", "Open externally"))
                }

                if let toast = saveToast {
                    Text(toast)
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(ArgoPalette.good)
                }

                if canvasEditMode && editable {
                    Button {
                        Task {
                            do {
                                try await onSave(editingText)
                                saveToast = lang.t("已保存", "Saved")
                                canvasEditMode = false
                                try? await Task.sleep(for: .seconds(1.5))
                                saveToast = nil
                            } catch {
                                saveToast = error.localizedDescription
                            }
                        }
                    } label: {
                        Text("Save")
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.paper)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 5)
                            .background(ArgoPalette.ink)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }

                Button {
                    withAnimation(.easeInOut(duration: 0.16)) {
                        canvasFullscreen = false
                        rightDrawer = (rightDrawer == .soul || rightDrawer == .memory) ? .inspector : .hidden
                    }
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12.5))
                        .foregroundStyle(ArgoPalette.secondary)
                        .frame(width: 26, height: 26)
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("canvas.close")
            }
            .padding(.horizontal, 16)
            .frame(height: 50)
            .background(ArgoPalette.paper)

            // Artifact Switcher Bar when multiple output files exist
            if artifactSwitcher.count > 1, let onSelect = onSelectArtifact {
                Divider().overlay(ArgoPalette.line)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(artifactSwitcher) { art in
                            let selected = art.path == activeArtifactPath
                            Button {
                                onSelect(art.path)
                            } label: {
                                HStack(spacing: 5) {
                                    Text(art.ext.uppercased())
                                        .font(.system(size: 9, weight: .bold))
                                        .foregroundStyle(selected ? ArgoStarboatPalette.deepSea : ArgoPalette.muted)
                                    Text(art.name)
                                        .font(.system(size: 11.5, weight: selected ? .semibold : .regular))
                                        .foregroundStyle(selected ? ArgoStarboatPalette.deepSea : ArgoPalette.secondary)
                                        .lineLimit(1)
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 4)
                                .background(selected ? ArgoStarboatPalette.cyan.opacity(0.24) : ArgoPalette.soft)
                                .overlay(Capsule().stroke(selected ? ArgoStarboatPalette.cyan.opacity(0.65) : Color.clear, lineWidth: 1))
                                .clipShape(Capsule())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 7)
                }
                .background(ArgoPalette.surface)
            }

            Divider().overlay(ArgoPalette.line)

            if isLoading {
                VStack(spacing: 10) {
                    ProgressView()
                    Text(lang.t("正在加载文件预览…", "Loading preview…"))
                        .font(.system(size: 12.5))
                        .foregroundStyle(ArgoPalette.muted)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(ArgoPalette.paper)
            } else if let err = loadError, !err.isEmpty {
                VStack(spacing: 10) {
                    Image(systemName: "exclamationmark.triangle")
                        .font(.system(size: 24))
                        .foregroundStyle(ArgoPalette.warn)
                    Text(lang.t("文件预览加载失败", "Failed to load preview"))
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(ArgoPalette.ink)
                    Text(err)
                        .font(.system(size: 12))
                        .foregroundStyle(ArgoPalette.secondary)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: 360)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(ArgoPalette.paper)
            } else if canvasEditMode {
                TextEditor(text: $editingText)
                    .font(.system(size: 13.5, design: .monospaced))
                    .scrollContentBackground(.hidden)
                    .padding(.horizontal, 28)
                    .padding(.vertical, 20)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(ArgoPalette.paper)
            } else if isHtml {
                HtmlArtifactWebView(html: content, baseURL: externalFileURL?.deletingLastPathComponent())
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if isCsv {
                ScrollView {
                    CsvTableView(csvText: content)
                        .padding(.horizontal, 28)
                        .padding(.vertical, 24)
                }
                .background(ArgoPalette.paper)
            } else {
                ScrollView {
                    RichMarkdownView(text: content, compact: false)
                        .frame(maxWidth: 760, alignment: .leading)
                        .padding(.horizontal, 32)
                        .padding(.vertical, 26)
                        .frame(maxWidth: .infinity)
                }
                .accessibilityIdentifier("canvas.body")
                .background(ArgoPalette.paper)
            }
        }
    }

    // =========================================================================
    // MARK: - Subviews & Helpers
    // =========================================================================

    private func userBubble(_ text: String) -> some View {
        HStack {
            Spacer(minLength: 48)
            Text(text)
                .font(.system(size: 14))
                .foregroundStyle(ArgoPalette.ink)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(ArgoPalette.soft)
                .clipShape(RoundedRectangle(cornerRadius: 16))
                .textSelection(.enabled)
        }
    }

    private func assistantMessageBlock(text: String, ticket: SuperAgentTicket, attachArtifacts: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            RichMarkdownView(text: text, compact: true)
                .padding(16)

            if attachArtifacts {
                let outputs = ticket.artifacts.filter(\.isOutput)
                if !outputs.isEmpty {
                    Divider().overlay(ArgoPalette.line)
                    VStack(spacing: 0) {
                        ForEach(outputs) { art in
                            Button {
                                openArtifactPreview(ticket: ticket, relPath: art.path)
                            } label: {
                                HStack(spacing: 12) {
                                    Text(art.ext.isEmpty ? "DOC" : String(art.ext.uppercased().prefix(4)))
                                        .font(.system(size: 9.5, weight: .bold, design: .rounded))
                                        .foregroundStyle(art.ext == "html" ? ArgoPalette.accent : ArgoPalette.ink)
                                        .frame(width: 32, height: 34)
                                        .background(ArgoPalette.paper)
                                        .overlay(RoundedRectangle(cornerRadius: 7).stroke(ArgoPalette.border, lineWidth: 1))
                                        .clipShape(RoundedRectangle(cornerRadius: 7))

                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(art.name)
                                            .font(.system(size: 13.5, weight: .semibold))
                                            .foregroundStyle(ArgoPalette.ink)
                                            .lineLimit(1)
                                        Text(art.ext.isEmpty ? "FILE" : art.ext.uppercased())
                                            .font(.system(size: 11))
                                            .foregroundStyle(ArgoPalette.muted)
                                    }
                                    Spacer()
                                }
                                .padding(.horizontal, 14)
                                .padding(.vertical, 11)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)

                            if art.id != outputs.last?.id {
                                Divider().overlay(ArgoPalette.line).padding(.leading, 58)
                            }
                        }
                    }
                }
            }
        }
        .background(ArgoPalette.surface)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(ArgoPalette.line, lineWidth: 1))
        .clipShape(RoundedRectangle(cornerRadius: 16))
    }

    private func quietStepsPill(_ ticket: SuperAgentTicket) -> some View {
        let failedSteps = ticket.toolSteps.filter { $0.status == "denied" }
        let interruptedSteps = ticket.toolSteps.filter { $0.status == "interrupted" }
        let completedCount = ticket.toolSteps.filter { $0.status == "completed" }.count
        let outputCount = ticket.artifacts.filter(\.isOutput).count
        let isInterrupted = ticket.outcome == "stopped_by_person"
        let isBlocked = ticket.stage == "blocked"
        let currentStepLabel = ticket.toolSteps.last(where: { $0.status == "in_progress" })?.displayLabel(lang)
            ?? store.liveAgentAction
            ?? lang.t("正在处理中", "Working")

        let summaryText: String = {
            if ticket.stage == "working" { return currentStepLabel }
            if isInterrupted {
                return lang.t(
                    "已中断 · 已完成 \(completedCount)/\(ticket.toolSteps.count) 项，产出 \(outputCount) 个文件",
                    "Interrupted · \(completedCount)/\(ticket.toolSteps.count) steps done · \(outputCount) outputs"
                )
            }
            if isBlocked || !failedSteps.isEmpty {
                return lang.t(
                    "执行未完成 · \(completedCount)/\(ticket.toolSteps.count) 项完成（\(failedSteps.count) 项受阻）",
                    "Incomplete · \(completedCount)/\(ticket.toolSteps.count) done (\(failedSteps.count) issues)"
                )
            }
            if !interruptedSteps.isEmpty {
                return lang.t(
                    "已结束 · \(completedCount)/\(ticket.toolSteps.count) 项确认完成（\(interruptedSteps.count) 项未确认）",
                    "Ended · \(completedCount)/\(ticket.toolSteps.count) confirmed (\(interruptedSteps.count) unconfirmed)"
                )
            }
            return lang.t(
                "已完成 \(completedCount) 项处理 · 产出 \(outputCount) 个文件",
                "Completed \(completedCount) steps · \(outputCount) outputs"
            )
        }()

        return VStack(alignment: .leading, spacing: 6) {
            Button {
                withAnimation(.easeInOut(duration: 0.14)) { showToolSteps.toggle() }
            } label: {
                HStack(spacing: 7) {
                    if ticket.stage == "working" {
                        ProgressView().controlSize(.mini)
                    } else if isInterrupted {
                        Image(systemName: "stop.circle.fill")
                            .font(.system(size: 11.5))
                            .foregroundStyle(ArgoPalette.warn)
                    } else if isBlocked || !failedSteps.isEmpty || !interruptedSteps.isEmpty {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.system(size: 11.5))
                            .foregroundStyle(ArgoPalette.warn)
                    } else {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.system(size: 11.5))
                            .foregroundStyle(ArgoPalette.good)
                    }
                    Text(summaryText)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(ArgoPalette.secondary)
                    .lineLimit(1)
                    Spacer()
                    Image(systemName: showToolSteps ? "chevron.up" : "chevron.down")
                        .font(.system(size: 10))
                        .foregroundStyle(ArgoPalette.muted)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(ArgoPalette.soft)
                .clipShape(RoundedRectangle(cornerRadius: 10))
            }
            .buttonStyle(.plain)

            // Always surface denied/failed steps honestly without hiding them
            if !showToolSteps && !failedSteps.isEmpty {
                ForEach(failedSteps.prefix(2)) { s in
                    HStack(alignment: .top, spacing: 6) {
                        Image(systemName: "exclamationmark.circle.fill")
                            .font(.system(size: 11))
                            .foregroundStyle(.red)
                        Text(s.displayLabel(lang) + (s.errorMessage.map { "：\($0)" } ?? ""))
                            .font(.system(size: 11.5))
                            .foregroundStyle(.red)
                            .lineLimit(2)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(Color.red.opacity(0.07))
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                }
            }

            if showToolSteps {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(ticket.toolSteps) { s in
                        let techOpen = expandedTechStepIds.contains(s.id)
                        let stepIcon = s.status == "completed"
                            ? "checkmark.circle.fill"
                            : (s.status == "denied"
                                ? "xmark.circle.fill"
                                : (s.status == "interrupted" ? "stop.circle.fill" : "clock.fill"))
                        let stepColor: Color = s.status == "completed"
                            ? ArgoPalette.good
                            : (s.status == "denied"
                                ? Color.red
                                : (s.status == "interrupted" ? ArgoPalette.warn : ArgoPalette.accent))
                        VStack(alignment: .leading, spacing: 4) {
                            HStack(spacing: 8) {
                                Image(systemName: stepIcon)
                                    .font(.system(size: 11))
                                    .foregroundStyle(stepColor)
                                Text(s.displayLabel(lang))
                                    .font(.system(size: 12.5, weight: .medium))
                                    .foregroundStyle(s.status == "denied" ? Color.red : ArgoPalette.ink)
                                Spacer()
                                Button {
                                    if techOpen { expandedTechStepIds.remove(s.id) }
                                    else { expandedTechStepIds.insert(s.id) }
                                } label: {
                                    Text(techOpen ? lang.t("收起详情", "Hide details") : lang.t("技术详情", "Details"))
                                        .font(.system(size: 10.5))
                                        .foregroundStyle(ArgoPalette.muted)
                                }
                                .buttonStyle(.plain)
                            }
                            if let errMsg = s.errorMessage, !errMsg.isEmpty {
                                Text(errMsg)
                                    .font(.system(size: 11))
                                    .foregroundStyle(.red)
                                    .padding(.leading, 19)
                            }
                            if techOpen {
                                Text(s.resolvedTechnicalDetail)
                                    .font(.system(size: 10.5, design: .monospaced))
                                    .foregroundStyle(ArgoPalette.secondary)
                                    .padding(8)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(ArgoPalette.paper)
                                    .clipShape(RoundedRectangle(cornerRadius: 6))
                                    .padding(.leading, 19)
                            }
                        }
                    }
                }
                .padding(12)
                .background(ArgoPalette.surface)
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(ArgoPalette.line, lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: 10))
            }
        }
    }

    private func dashedActionPill(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 13.5, weight: .medium))
                .foregroundStyle(ArgoPalette.ink)
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(ArgoPalette.surface)
                .overlay(
                    RoundedRectangle(cornerRadius: 12)
                        .stroke(ArgoPalette.border, style: StrokeStyle(lineWidth: 1, dash: [4, 3]))
                )
                .clipShape(RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain)
    }

    private var emptyChatPrompt: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(
                creatingNewSideChat
                    ? lang.t("新建一个并行的 Side chat", "Start a parallel Side chat")
                    : lang.t("这里是你的 Main chat", "Welcome to Main chat")
            )
            .font(.system(size: 17, weight: .semibold))
            .foregroundStyle(ArgoPalette.ink)
            .accessibilityIdentifier("chat.emptyState.title")

            Text(lang.t(
                "直接发消息即可驱动真实 DSH Super-Agent；点击顶部星舟可随时查看活动轨迹、企业建议、审批记录或编辑 SOUL / MEMORY。",
                "Send a message to run real DSH Super-Agent. Click the top Starboat button to open Activity, Ideas, Approvals, and SOUL / MEMORY."
            ))
            .font(.system(size: 13))
            .foregroundStyle(ArgoPalette.muted)
            .lineSpacing(4)

            VStack(alignment: .leading, spacing: 8) {
                dashedActionPill(lang.t("整理项目本周进展并生成交互 HTML 看板", "Summarize project progress & build HTML dashboard")) {
                    composerText = lang.t("整理当前项目本周进展，在 output/ 中生成 Markdown 风险周报和交互 HTML 看板。", "Summarize project progress and build a Markdown report and interactive HTML dashboard in output/.")
                    sendComposer()
                }
                .accessibilityIdentifier("chat.suggestion.1")
                dashedActionPill(lang.t("梳理工作区待办与风险并生成进度说明", "Review workspace tasks & draft status note")) {
                    composerText = lang.t("梳理当前工作区中的待办与风险项，并在 output/ 中生成结构化进度说明。", "Review open tasks and risks in this workspace and write a structured status note in output/.")
                    sendComposer()
                }
                .accessibilityIdentifier("chat.suggestion.2")
            }
            .padding(.top, 8)
        }
        .padding(.top, 24)
    }

    private func startNewSideChat() {
        creatingNewSideChat = true
        showToolSteps = false
    }

    private func sendComposer() {
        let text = composerText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        let docs = attachedDocIds
        composerText = ""
        attachedDocIds = []

        if !creatingNewSideChat, let tk = activeTicket {
            Task { await store.replyToSuperagentTicket(ticketId: tk.id, message: text, docIds: docs) }
        } else {
            creatingNewSideChat = false
            Task { await store.launchSuperagentTicket(prompt: text, docIds: docs) }
        }
    }

    private func formattedNow(_ iso: String) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = f.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) ?? Date()
        let out = DateFormatter()
        out.dateFormat = "h:mm a"
        return out.string(from: date)
    }
}

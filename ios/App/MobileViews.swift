import SwiftUI
import ArgoIOSCore

// MARK: - Calm Muse-Inspired Palette

private enum MusePalette {
    static let paper = Color(red: 0.98, green: 0.98, blue: 0.968)
    static let surface = Color.white
    static let soft = Color(red: 0.945, green: 0.945, blue: 0.928)
    static let line = Color(red: 0.90, green: 0.90, blue: 0.88)
    static let ink = Color(red: 0.09, green: 0.11, blue: 0.14)
    static let secondary = Color(red: 0.36, green: 0.39, blue: 0.44)
    static let muted = Color(red: 0.54, green: 0.56, blue: 0.60)
    static let deepSea = Color(red: 0.063, green: 0.149, blue: 0.239) // #10263D
    static let cyan = Color(red: 0.486, green: 0.851, blue: 0.929)    // #7CD9ED
    static let good = Color(red: 0.12, green: 0.56, blue: 0.36)
}

private enum EnterpriseToolSheet: String, Identifiable {
    case library
    case automations
    case platforms
    case settings
    var id: String { rawValue }
}

// MARK: - Root Muse-Style Chat-First Shell (Zero Bottom Tab Bar)

public struct ArgoMobileRootView: View {
    @Bindable var store: ArgoMobileStore
    @State private var showSidebar = false
    @State private var showNauticalChart = false
    @State private var chartInitialPrimary = 0 // 0=航程, 1=船舱
    @State private var chartInitialSub = 0     // 航程: 0=活动 1=企业建议; 船舱: 0=目标 1=审批 2=身份记忆
    @State private var activeToolSheet: EnterpriseToolSheet?
    @State private var previewArtifactRun: AgentRunItem?
    @State private var showDocPicker = false
    @State private var attachedDocIds: Set<String> = []
    @State private var composerText = ""
    @FocusState private var composing: Bool
    @State private var expandedStepRunIds: Set<String> = []
    @State private var newSideChatMode = false

    public init(store: ArgoMobileStore) {
        self.store = store
    }

    private var displayedRuns: [AgentRunItem] {
        if newSideChatMode { return [] }
        if let side = store.activeSideChat { return [side] }
        return store.mainChatRuns
    }

    private var greetingText: String {
        let hour = Calendar.current.component(.hour, from: Date())
        let prefix: String
        if hour < 6 { prefix = store.language.t("夜深了", "Good evening") }
        else if hour < 12 { prefix = store.language.t("早上好", "Good morning") }
        else if hour < 18 { prefix = store.language.t("下午好", "Good afternoon") }
        else { prefix = store.language.t("晚上好", "Good evening") }
        let name = store.currentUser.name.trimmingCharacters(in: .whitespacesAndNewlines)
        if name.isEmpty || name == "我" { return prefix }
        return "\(prefix)，\(name)"
    }

    public var body: some View {
        ZStack(alignment: .leading) {
            // 1. Primary Calm Main Chat Canvas
            VStack(spacing: 0) {
                topFloatingHeader
                chatStreamBody
                bottomFloatingComposer
            }
            .background(MusePalette.paper.ignoresSafeArea())

            // 2. Slide-Over Left Sidebar Drawer (Main chat / Side chats / Workspace Tools)
            if showSidebar {
                Color.black.opacity(0.24)
                    .ignoresSafeArea()
                    .onTapGesture {
                        withAnimation(.spring(response: 0.28, dampingFraction: 0.88)) {
                            showSidebar = false
                        }
                    }

                MuseSidebarDrawer(
                    store: store,
                    isMainSelected: !newSideChatMode && store.activeSideChatId == nil,
                    onSelectMain: {
                        newSideChatMode = false
                        store.activeSideChatId = nil
                        withAnimation(.spring(response: 0.28, dampingFraction: 0.88)) { showSidebar = false }
                    },
                    onSelectSide: { id in
                        newSideChatMode = false
                        store.activeSideChatId = id
                        withAnimation(.spring(response: 0.28, dampingFraction: 0.88)) { showSidebar = false }
                    },
                    onNewSideChat: {
                        newSideChatMode = true
                        store.activeSideChatId = nil
                        withAnimation(.spring(response: 0.28, dampingFraction: 0.88)) { showSidebar = false }
                    },
                    onOpenTool: { tool in
                        withAnimation(.spring(response: 0.28, dampingFraction: 0.88)) { showSidebar = false }
                        activeToolSheet = tool
                    }
                )
                .frame(width: 288)
                .transition(.move(edge: .leading))
            }
        }
        .sheet(isPresented: $showNauticalChart) {
            NauticalChartSheet(
                store: store,
                activeRun: displayedRuns.last,
                boatState: currentBoatState,
                initialPrimary: chartInitialPrimary,
                initialSub: chartInitialSub
            )
        }
        .onAppear {
            if store.runtimeMode == .gateway && store.runtimeEndpoint.isEmpty { activeToolSheet = .settings }
        }
        .alert(store.pendingRequests.first?.action ?? "", isPresented: Binding(
            get: { !store.pendingRequests.isEmpty && activeToolSheet == nil }, set: { _ in }
        ), presenting: store.pendingRequests.first) { request in
            Button(store.language.t("拒绝", "Deny"), role: .cancel) { Task { await store.decide(request, .deny) } }
            Button(store.language.t("允许一次", "Allow once")) { Task { await store.decide(request, .allow) } }
        } message: { request in
            Text([store.runtimeEndpoint, request.argoSessionId, request.purpose].compactMap { $0 }.joined(separator: "\n"))
        }
        .sheet(item: $activeToolSheet) { tool in
            switch tool {
            case .library: LibrarySheetView(store: store)
            case .automations: AutomationsSheetView(store: store)
            case .platforms: PlatformsSheetView(store: store)
            case .settings: SettingsSheetView(store: store)
            }
        }
        .sheet(item: $previewArtifactRun) { run in
            ArtifactPreviewSheet(run: run, language: store.language)
        }
        .sheet(isPresented: $showDocPicker) {
            AttachDocsSheet(store: store, selectedDocIds: $attachedDocIds)
        }
    }

    private var currentBoatState: ArgoStarboatState {
        guard let last = displayedRuns.last else { return .idle }
        if last.boatState == "Working" { return .working }
        if last.boatState == "NeedsAttention" { return .needsAttention }
        if last.boatState == "Completed" { return .completed }
        return .idle
    }

    // MARK: - Top Minimal Muse Header (≡ | Floating Argo Pill | New Chat)

    private var topFloatingHeader: some View {
        HStack(spacing: 10) {
            Button {
                withAnimation(.spring(response: 0.28, dampingFraction: 0.88)) {
                    showSidebar.toggle()
                }
            } label: {
                Image(systemName: "line.3.horizontal")
                    .font(.system(size: 16, weight: .medium))
                    .foregroundStyle(MusePalette.ink)
                    .frame(width: 38, height: 38)
                    .background(MusePalette.surface)
                    .overlay(Circle().stroke(MusePalette.line, lineWidth: 1))
                    .clipShape(Circle())
                    .shadow(color: .black.opacity(0.04), radius: 6, y: 2)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(store.language.t("打开侧栏", "Open sidebar"))

            Spacer(minLength: 4)

            // Centered Floating Argo Starboat Pill (Tap -> Full Agent Panel)
            Button {
                chartInitialPrimary = 0
                chartInitialSub = 0
                showNauticalChart = true
            } label: {
                HStack(spacing: 8) {
                    ArgoStarboatMark(state: currentBoatState, size: 28)
                    VStack(alignment: .leading, spacing: 1) {
                        HStack(spacing: 5) {
                            Text("Argo")
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(MusePalette.ink)
                            Circle()
                                .fill(store.runtimeConnected ? MusePalette.good : ArgoStarboatPalette.cyan)
                                .frame(width: 6, height: 6)
                        }
                        Text(
                            newSideChatMode
                                ? store.language.t("新 Side chat · \(store.activeSpace.name)", "New side chat · \(store.activeSpace.name)")
                                : (store.activeSideChat?.title ?? store.language.t("Main chat · \(store.activeSpace.name)", "Main chat · \(store.activeSpace.name)"))
                        )
                        .font(.system(size: 10.5))
                        .foregroundStyle(MusePalette.muted)
                        .lineLimit(1)
                    }
                    Image(systemName: "chevron.down")
                        .font(.system(size: 9.5, weight: .semibold))
                        .foregroundStyle(MusePalette.muted)
                        .padding(.leading, 2)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 5)
                .background(MusePalette.surface)
                .overlay(Capsule().stroke(MusePalette.line, lineWidth: 1))
                .clipShape(Capsule())
                .shadow(color: .black.opacity(0.05), radius: 8, y: 3)
            }
            .buttonStyle(.plain)

            Spacer(minLength: 4)

            Button {
                newSideChatMode = true
                store.activeSideChatId = nil
            } label: {
                Image(systemName: "square.and.pencil")
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(MusePalette.ink)
                    .frame(width: 38, height: 38)
                    .background(MusePalette.surface)
                    .overlay(Circle().stroke(MusePalette.line, lineWidth: 1))
                    .clipShape(Circle())
                    .shadow(color: .black.opacity(0.04), radius: 6, y: 2)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(store.language.t("新建 Side chat", "New side chat"))
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 10)
    }

    // MARK: - Calm Conversational Body (Editorial Welcome OR Message Stream)

    private var chatStreamBody: some View {
        ScrollView {
            if displayedRuns.isEmpty {
                emptyMuseWelcome
            } else {
                LazyVStack(alignment: .leading, spacing: 22) {
                    ForEach(displayedRuns) { run in
                        turnBlock(run)
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 12)
                .padding(.bottom, 28)
            }
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private var emptyMuseWelcome: some View {
        VStack(spacing: 22) {
            Spacer(minLength: 64)

            ArgoStarboatMark(state: currentBoatState, size: 74)

            VStack(spacing: 8) {
                Text(greetingText)
                    .font(.system(size: 24, weight: .semibold, design: .rounded))
                    .foregroundStyle(MusePalette.ink)
                Text(store.language.t(
                    "直接说出目标，Argo 会基于授权资料推进并产出可审阅文稿",
                    "Share a goal — Argo works from authorized sources and delivers reviewable outputs"
                ))
                .font(.system(size: 14))
                .foregroundStyle(MusePalette.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 28)
            }

            // Honest local isolation pill (subtle, calm)
            Text("\(store.activeOrg.name) · \(store.activeSpace.name) · \(store.isolationNotice)")
                .font(.system(size: 11))
                .foregroundStyle(MusePalette.muted)
                .padding(.horizontal, 12)
                .padding(.vertical, 5)
                .background(MusePalette.soft)
                .clipShape(Capsule())

            // Clean Muse-style Starter Pills
            VStack(spacing: 10) {
                starterPill(
                    icon: "target",
                    title: store.language.t("查看与管理空间目标（Goals）", "Open workspace Goals"),
                    subtitle: store.language.t("直接关联运行与授权资料，无需先建事项", "Link runs & docs directly")
                ) {
                    chartInitialPrimary = 1
                    chartInitialSub = 0
                    showNauticalChart = true
                }

                starterPill(
                    icon: "sparkles",
                    title: store.language.t("查看有来源的企业建议（Ideas）", "Review sourced Ideas"),
                    subtitle: store.language.t("采纳前先审阅草稿，零自动执行", "Review draft before running")
                ) {
                    chartInitialPrimary = 0
                    chartInitialSub = 1
                    showNauticalChart = true
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 8)

            Spacer(minLength: 40)
        }
        .frame(maxWidth: .infinity)
    }

    private func starterPill(icon: String, title: String, subtitle: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: icon)
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(MusePalette.deepSea)
                    .frame(width: 34, height: 34)
                    .background(MusePalette.soft)
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(MusePalette.ink)
                    Text(subtitle)
                        .font(.system(size: 11.5))
                        .foregroundStyle(MusePalette.muted)
                }
                Spacer()
                Image(systemName: "arrow.up.right")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(MusePalette.muted)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .background(MusePalette.surface)
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(MusePalette.line, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 16))
            .shadow(color: .black.opacity(0.03), radius: 6, y: 2)
        }
        .buttonStyle(.plain)
    }

    // MARK: - Muse Conversation Turn (User Bubble + Step Pill + Deliverable Card + Action Pills)

    private func turnBlock(_ run: AgentRunItem) -> some View {
        let stepsExpanded = expandedStepRunIds.contains(run.id)
        return VStack(alignment: .leading, spacing: 12) {
            // 1. User Message Bubble (right aligned, soft editorial fill)
            HStack {
                Spacer(minLength: 52)
                VStack(alignment: .trailing, spacing: 5) {
                    Text(run.prompt)
                        .font(.system(size: 15))
                        .foregroundStyle(MusePalette.ink)
                        .padding(.horizontal, 15)
                        .padding(.vertical, 10)
                        .background(MusePalette.soft)
                        .clipShape(RoundedRectangle(cornerRadius: 20))
                    if !run.attachedDocNames.isEmpty {
                        Text(run.attachedDocNames.joined(separator: " · "))
                            .font(.system(size: 10.5))
                            .foregroundStyle(MusePalette.muted)
                    }
                }
            }

            // 2. Quiet Collapsible Step Summary Pill
            if !run.stepSummary.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Button {
                        withAnimation(.easeInOut(duration: 0.16)) {
                            if stepsExpanded { expandedStepRunIds.remove(run.id) }
                            else { expandedStepRunIds.insert(run.id) }
                        }
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: "checkmark.circle.fill")
                                .font(.system(size: 11.5))
                                .foregroundStyle(MusePalette.good)
                            Text(store.language.t(
                                "已完成 \(run.stepSummary.count) 项处理",
                                "Completed \(run.stepSummary.count) steps"
                            ))
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(MusePalette.secondary)
                            Image(systemName: stepsExpanded ? "chevron.up" : "chevron.down")
                                .font(.system(size: 10, weight: .semibold))
                                .foregroundStyle(MusePalette.muted)
                        }
                        .padding(.horizontal, 11)
                        .padding(.vertical, 6)
                        .background(MusePalette.soft)
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)

                    if stepsExpanded {
                        VStack(alignment: .leading, spacing: 5) {
                            ForEach(run.stepSummary, id: \.self) { step in
                                HStack(spacing: 6) {
                                    Text("✓")
                                        .font(.system(size: 11, weight: .bold))
                                        .foregroundStyle(MusePalette.good)
                                    Text(step)
                                        .font(.system(size: 12))
                                        .foregroundStyle(MusePalette.secondary)
                                }
                            }
                        }
                        .padding(10)
                        .background(MusePalette.surface)
                        .overlay(RoundedRectangle(cornerRadius: 12).stroke(MusePalette.line, lineWidth: 1))
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                }
            }

            // 3. Clean Editorial Assistant Response + Muse Document Deliverable Card
            VStack(alignment: .leading, spacing: 12) {
                renderedMarkdownText(run.responseText)
                    .font(.system(size: 15))
                    .foregroundStyle(MusePalette.ink)
                    .lineSpacing(4)

                if let artTitle = run.artifactTitle {
                    Button {
                        previewArtifactRun = run
                    } label: {
                        HStack(spacing: 12) {
                            Text(run.artifactExt ?? "MD")
                                .font(.system(size: 10.5, weight: .bold, design: .monospaced))
                                .foregroundStyle(MusePalette.deepSea)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 5)
                                .background(MusePalette.soft)
                                .clipShape(RoundedRectangle(cornerRadius: 7))
                            VStack(alignment: .leading, spacing: 2) {
                                Text(artTitle)
                                    .font(.system(size: 13.5, weight: .semibold))
                                    .foregroundStyle(MusePalette.ink)
                                    .lineLimit(1)
                                Text(store.language.t("点击预览完整交付文稿", "Tap to preview deliverable"))
                                    .font(.system(size: 11))
                                    .foregroundStyle(MusePalette.muted)
                            }
                            Spacer()
                            Image(systemName: "chevron.right")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(MusePalette.muted)
                        }
                        .padding(12)
                        .background(MusePalette.surface)
                        .overlay(RoundedRectangle(cornerRadius: 14).stroke(MusePalette.line, lineWidth: 1))
                        .clipShape(RoundedRectangle(cornerRadius: 14))
                        .shadow(color: .black.opacity(0.03), radius: 6, y: 2)
                    }
                    .buttonStyle(.plain)
                }

                // 4. Stacked Subtle Action Pills
                HStack(spacing: 8) {
                    if run.allowedActions.contains("sign_off") {
                        Button {
                            store.approveRun(id: run.id)
                        } label: {
                            Label(store.language.t("签收完成", "Approve"), systemImage: "checkmark")
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(MusePalette.deepSea)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 7)
                                .background(MusePalette.surface)
                                .overlay(Capsule().stroke(MusePalette.line, lineWidth: 1))
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("chat.signOff")
                    } else if run.signedOff {
                        Label(store.language.t("已签收", "Approved"), systemImage: "checkmark.seal.fill")
                            .font(.system(size: 11.5, weight: .medium))
                            .foregroundStyle(MusePalette.good)
                    }

                    if run.allowedActions.contains("link_goal") {
                    Button {
                        chartInitialPrimary = 1
                        chartInitialSub = 0
                        showNauticalChart = true
                    } label: {
                        Label(store.language.t("关联到目标", "Link to Goal"), systemImage: "target")
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(MusePalette.secondary)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 7)
                            .background(MusePalette.soft)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    // MARK: - Bottom Floating Pill Composer (+ | Message Argo… | ↑)

    private var bottomFloatingComposer: some View {
        VStack(spacing: 6) {
            if !attachedDocIds.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(store.authorizedDocs.filter { attachedDocIds.contains($0.id) }) { doc in
                            HStack(spacing: 4) {
                                Image(systemName: "doc.text")
                                    .font(.system(size: 10.5))
                                Text("\(doc.name) v\(doc.version)")
                                    .font(.system(size: 11.5))
                                    .lineLimit(1)
                                Button {
                                    attachedDocIds.remove(doc.id)
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .font(.system(size: 12))
                                        .foregroundStyle(MusePalette.muted)
                                }
                                .buttonStyle(.plain)
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(MusePalette.surface)
                            .overlay(Capsule().stroke(MusePalette.line, lineWidth: 1))
                            .clipShape(Capsule())
                        }
                    }
                    .padding(.horizontal, 16)
                }
            }

            HStack(alignment: .bottom, spacing: 10) {
                Button {
                    showDocPicker = true
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 16, weight: .medium))
                        .foregroundStyle(MusePalette.secondary)
                        .frame(width: 34, height: 34)
                        .background(MusePalette.soft)
                        .clipShape(Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.language.t("附加授权资料", "Attach authorized docs"))

                TextField(
                    store.language.t("Message Argo…", "Message Argo…"),
                    text: $composerText,
                    axis: .vertical
                )
                .focused($composing)
                .accessibilityIdentifier("chat.input")
                .lineLimit(1...4)
                .font(.system(size: 15))
                .foregroundStyle(MusePalette.ink)
                .padding(.vertical, 7)

                let canSend = !composerText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                Button {
                    let text = composerText.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !text.isEmpty else { return }
                    store.createAgentRun(
                        prompt: text,
                        docIds: Array(attachedDocIds),
                        asSideChat: newSideChatMode || store.activeSideChatId != nil
                    )
                    composing = false
                    composerText = ""
                    attachedDocIds.removeAll()
                    newSideChatMode = false
                } label: {
                    Image(systemName: "arrow.up")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(canSend ? .white : MusePalette.muted)
                        .frame(width: 34, height: 34)
                        .background(canSend ? MusePalette.deepSea : MusePalette.soft)
                        .clipShape(Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(store.language.t("发送", "Send"))
                .accessibilityIdentifier("chat.send")
                .disabled(!canSend)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 7)
            .background(MusePalette.surface)
            .overlay(RoundedRectangle(cornerRadius: 26).stroke(MusePalette.line, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 26))
            .shadow(color: .black.opacity(0.07), radius: 14, y: 4)
            .padding(.horizontal, 14)
            .padding(.bottom, 10)
        }
        .padding(.top, 4)
    }
}

// MARK: - Argo Starboat Glyph

private struct ArgoStarboatGlyph: View {
    let size: CGFloat
    var body: some View {
        ZStack {
            Circle()
                .fill(
                    LinearGradient(
                        colors: [MusePalette.deepSea, Color(red: 0.11, green: 0.25, blue: 0.39)],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
            Image(systemName: "safari.fill")
                .font(.system(size: size * 0.48, weight: .semibold))
                .foregroundStyle(MusePalette.cyan)
        }
        .frame(width: size, height: size)
    }
}

// MARK: - Left Slide-Over Sidebar Drawer (Main chat / Side chats / Workspace Tools)

private struct MuseSidebarDrawer: View {
    @Bindable var store: ArgoMobileStore
    let isMainSelected: Bool
    let onSelectMain: () -> Void
    let onSelectSide: (String) -> Void
    let onNewSideChat: () -> Void
    let onOpenTool: (EnterpriseToolSheet) -> Void
    @State private var searchQuery = ""

    private var filteredSides: [AgentRunItem] {
        let q = searchQuery.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if q.isEmpty { return store.sideChats }
        return store.sideChats.filter { $0.title.lowercased().contains(q) || $0.prompt.lowercased().contains(q) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Search Pill
            HStack(spacing: 8) {
                Image(systemName: "magnifyingglass")
                    .font(.system(size: 13))
                    .foregroundStyle(MusePalette.muted)
                TextField(store.language.t("搜索对话…", "Search chats…"), text: $searchQuery)
                    .font(.system(size: 14))
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .background(MusePalette.soft)
            .clipShape(Capsule())
            .padding(.horizontal, 16)
            .padding(.top, 14)
            .padding(.bottom, 16)

            ScrollView {
                VStack(alignment: .leading, spacing: 6) {
                    // Main Chat Pinned Row
                    Button(action: onSelectMain) {
                        HStack(spacing: 10) {
                            Image(systemName: "bubble.left.and.bubble.right.fill")
                                .font(.system(size: 14))
                                .foregroundStyle(isMainSelected ? MusePalette.deepSea : MusePalette.secondary)
                            Text("Main chat")
                                .font(.system(size: 14.5, weight: isMainSelected ? .semibold : .medium))
                                .foregroundStyle(MusePalette.ink)
                            Spacer()
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .background(isMainSelected ? MusePalette.soft : .clear)
                        .clipShape(RoundedRectangle(cornerRadius: 11))
                    }
                    .buttonStyle(.plain)

                    // Side Chats Section
                    HStack {
                        Text("Side chats")
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundStyle(MusePalette.muted)
                        Spacer()
                        Button(action: onNewSideChat) {
                            Image(systemName: "plus")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(MusePalette.secondary)
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.horizontal, 12)
                    .padding(.top, 14)
                    .padding(.bottom, 4)

                    if filteredSides.isEmpty {
                        Text(store.language.t("暂无专题对话，点 + 新建", "No side chats yet"))
                            .font(.system(size: 12))
                            .foregroundStyle(MusePalette.muted)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 4)
                    } else {
                        ForEach(filteredSides) { side in
                            let active = store.activeSideChatId == side.id
                            Button { onSelectSide(side.id) } label: {
                                HStack {
                                    Text(side.title)
                                        .font(.system(size: 13.5, weight: active ? .semibold : .regular))
                                        .foregroundStyle(MusePalette.ink)
                                        .lineLimit(1)
                                    Spacer()
                                }
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .background(active ? MusePalette.soft : .clear)
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    Divider().padding(.vertical, 14)

                    // Clean Enterprise Workspace Tools (tucked away from Main Chat)
                    Text(store.language.t("工作空间", "Workspace"))
                        .font(.system(size: 11.5, weight: .semibold))
                        .foregroundStyle(MusePalette.muted)
                        .padding(.horizontal, 12)
                        .padding(.bottom, 4)

                    drawerToolRow(icon: "folder", title: store.language.t("资料库", "Library")) { onOpenTool(.library) }
                    drawerToolRow(icon: "bolt", title: store.language.t("自动化", "Automations")) { onOpenTool(.automations) }
                    drawerToolRow(icon: "square.grid.2x2", title: store.language.t("平台连接", "Platforms")) { onOpenTool(.platforms) }
                    drawerToolRow(icon: "gearshape", title: store.language.t("设置与空间切换", "Settings & Space")) { onOpenTool(.settings) }
                }
                .padding(.horizontal, 10)
            }

            Divider()
            HStack(spacing: 10) {
                Circle()
                    .fill(MusePalette.deepSea)
                    .frame(width: 30, height: 30)
                    .overlay(Text(String(store.currentUser.name.prefix(1))).font(.system(size: 12, weight: .semibold)).foregroundStyle(.white))
                VStack(alignment: .leading, spacing: 1) {
                    Text(store.currentUser.name)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(MusePalette.ink)
                    Text("\(store.activeOrg.name) · \(store.activeSpace.name)")
                        .font(.system(size: 11))
                        .foregroundStyle(MusePalette.muted)
                }
                Spacer()
            }
            .padding(14)
        }
        .background(MusePalette.surface.ignoresSafeArea())
        .shadow(color: .black.opacity(0.12), radius: 20, x: 4)
    }

    private func drawerToolRow(icon: String, title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Image(systemName: icon)
                    .font(.system(size: 14))
                    .foregroundStyle(MusePalette.secondary)
                    .frame(width: 20)
                Text(title)
                    .font(.system(size: 14))
                    .foregroundStyle(MusePalette.ink)
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.system(size: 11))
                    .foregroundStyle(MusePalette.muted)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Artifact Reader Sheet & Authorized Docs Attachment Sheet

private func renderedMarkdownText(_ raw: String) -> Text {
    if let attributed = try? AttributedString(
        markdown: raw,
        options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
    ) {
        return Text(attributed)
    }
    return Text(raw)
}

private struct ArtifactPreviewSheet: View {
    let run: AgentRunItem
    let language: AppLanguage
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    renderedMarkdownText(run.artifactBody ?? run.responseText)
                        .font(.system(size: 15))
                        .foregroundStyle(MusePalette.ink)
                        .lineSpacing(5)
                        .textSelection(.enabled)
                        .accessibilityIdentifier("artifact.preview.body")
                }
                .padding(20)
            }
            .background(MusePalette.paper)
            .navigationTitle(run.artifactTitle ?? run.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(language.t("完成", "Done")) { dismiss() }
                        .accessibilityIdentifier("sheet.done")
                }
            }
        }
    }
}

private struct AttachDocsSheet: View {
    @Bindable var store: ArgoMobileStore
    @Binding var selectedDocIds: Set<String>
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List(store.authorizedDocs) { doc in
                let picked = selectedDocIds.contains(doc.id)
                Button {
                    if picked { selectedDocIds.remove(doc.id) } else { selectedDocIds.insert(doc.id) }
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            Text("\(doc.name) · v\(doc.version)")
                                .font(.system(size: 14, weight: .medium))
                                .foregroundStyle(MusePalette.ink)
                            Text(doc.body)
                                .font(.caption)
                                .foregroundStyle(MusePalette.muted)
                                .lineLimit(1)
                        }
                        Spacer()
                        Image(systemName: picked ? "checkmark.circle.fill" : "circle")
                            .foregroundStyle(picked ? MusePalette.deepSea : MusePalette.muted)
                    }
                }
            }
            .navigationTitle(store.language.t("附加已授权资料", "Attach Authorized Docs"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(store.language.t("完成", "Done")) { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}

// MARK: - Full Agent Panel / Nautical Chart Sheet (1:1 Parity with macOS AgentInspectorDrawer)

private struct NauticalChartSheet: View {
    @Bindable var store: ArgoMobileStore
    let activeRun: AgentRunItem?
    let boatState: ArgoStarboatState
    let initialPrimary: Int
    let initialSub: Int
    @Environment(\.dismiss) private var dismiss

    @State private var primarySection = 0 // 0 = 航程 (活动记录 + 企业建议), 1 = 船舱 (目标 + 审批 + 身份与记忆)
    @State private var voyageSub = 0      // 0 = 活动记录, 1 = 企业建议
    @State private var cabinSub = 0       // 0 = 目标, 1 = 审批, 2 = 身份与记忆
    @State private var newGoalTitle = ""
    @State private var newGoalDesc = ""
    @State private var newSubGoal = ""
    @State private var editingSoul = false
    @State private var editingMemory = false
    @State private var soulDraft = ""
    @State private var memoryDraft = ""

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                // 1. Agent Identity Hero Card (Starboat Mascot + Name + Status + Current Route)
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 12) {
                        ArgoStarboatMark(state: boatState, size: 54)
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Argo")
                                .font(.system(size: 18, weight: .bold))
                                .foregroundStyle(MusePalette.ink)
                            HStack(spacing: 5) {
                                Circle()
                                    .fill(store.runtimeConnected ? MusePalette.good : ArgoStarboatPalette.amberDock)
                                    .frame(width: 7, height: 7)
                                Text(store.runtimeConnected
                                     ? store.runtimeMode.label(store.language)
                                     : store.language.t("DSH 未连接 · \(store.activeOrg.name)/\(store.activeSpace.name)", "DSH offline · \(store.activeSpace.name)"))
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(MusePalette.secondary)
                            }
                        }
                        Spacer()
                    }

                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(store.language.t("当前航线", "Current Route"))
                                .font(.system(size: 10.5, weight: .semibold))
                                .foregroundStyle(MusePalette.muted)
                            Spacer()
                            Text(boatState.statusText(store.language))
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(boatState == .needsAttention ? ArgoStarboatPalette.amberDock : MusePalette.deepSea)
                        }
                        Text(activeRun?.title ?? "Main chat")
                            .font(.system(size: 13.5, weight: .semibold))
                            .foregroundStyle(MusePalette.ink)
                        Text("\(store.isolationNotice) · \(store.currentUser.name)")
                            .font(.system(size: 10.5))
                            .foregroundStyle(MusePalette.muted)
                    }
                    .padding(10)
                    .background(MusePalette.paper)
                    .overlay(RoundedRectangle(cornerRadius: 11).stroke(MusePalette.line, lineWidth: 1))
                    .clipShape(RoundedRectangle(cornerRadius: 11))

                    // 2. Primary Dual Section Switcher: 航程 · 进度与建议 | 船舱 · 目标、记忆、审批
                    HStack(spacing: 8) {
                        sectionCardBtn(0, title: store.language.t("航程", "Voyage"), subtitle: store.language.t("活动与企业建议", "Activity & Ideas"))
                        sectionCardBtn(1, title: store.language.t("船舱", "Cabin"), subtitle: store.language.t("目标、审批、记忆", "Goals, Approvals, Identity"))
                    }

                    // 3. Secondary Sub-Tabs
                    HStack(spacing: 6) {
                        if primarySection == 0 {
                            subPill(store.language.t("活动记录", "Activity"), active: voyageSub == 0) { voyageSub = 0 }
                            subPill(store.language.t("企业建议", "Ideas"), active: voyageSub == 1) { voyageSub = 1 }
                        } else {
                            subPill(store.language.t("目标", "Goals"), active: cabinSub == 0) { cabinSub = 0 }
                            subPill(store.language.t("审批", "Approvals"), active: cabinSub == 1) { cabinSub = 1 }
                            subPill(store.language.t("身份与记忆", "Identity"), active: cabinSub == 2) { cabinSub = 2 }
                        }
                        Spacer()
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .background(MusePalette.surface)

                Divider()

                if primarySection == 0 {
                    if voyageSub == 0 { activityList } else { ideasList }
                } else {
                    if cabinSub == 0 { goalsList }
                    else if cabinSub == 1 { approvalsList }
                    else { identityView }
                }
            }
            .navigationTitle(store.language.t("Argo 助手 · 航海图", "Argo · Nautical Chart"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(store.language.t("完成", "Done")) { dismiss() }
                }
            }
            .onAppear {
                primarySection = initialPrimary
                if initialPrimary == 0 { voyageSub = initialSub } else { cabinSub = initialSub }
            }
        }
    }

    private func sectionCardBtn(_ idx: Int, title: String, subtitle: String) -> some View {
        let active = primarySection == idx
        return Button { primarySection = idx } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(title)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(active ? .white : MusePalette.ink)
                Text(subtitle)
                    .font(.system(size: 10.5))
                    .foregroundStyle(active ? ArgoStarboatPalette.cyan : MusePalette.muted)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 11)
            .padding(.vertical, 8)
            .background(active ? ArgoStarboatPalette.deepSea : MusePalette.soft)
            .clipShape(RoundedRectangle(cornerRadius: 10))
        }
        .buttonStyle(.plain)
    }

    private func subPill(_ title: String, active: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 12, weight: active ? .semibold : .medium))
                .foregroundStyle(active ? ArgoStarboatPalette.deepSea : MusePalette.muted)
                .padding(.horizontal, 12)
                .padding(.vertical, 5)
                .background(active ? ArgoStarboatPalette.cyan.opacity(0.24) : MusePalette.soft)
                .overlay(Capsule().stroke(active ? ArgoStarboatPalette.cyan : .clear, lineWidth: 1))
                .clipShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    private var activityList: some View {
        List {
            Section(store.language.t("定时计划 (\(store.scopedAutomations.count))", "Scheduled tasks")) {
                ForEach(store.scopedAutomations) { task in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(task.title).font(.subheadline.weight(.semibold))
                        Text("\(task.cadence) · \(task.sourceSummary)").font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            Section(store.language.t("今日活动记录 (\(store.scopedRuns.count))", "Today's activity")) {
                if store.scopedRuns.isEmpty {
                    Text(store.language.t("今天尚无执行记录。", "No activity today.")).foregroundStyle(.secondary)
                } else {
                    ForEach(store.scopedRuns) { run in
                        VStack(alignment: .leading, spacing: 3) {
                            HStack {
                                Text(run.title).font(.subheadline.weight(.semibold))
                                Spacer()
                                Text(run.stage).font(.caption2).foregroundStyle(.secondary)
                            }
                            Text(run.stepSummary.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
    }

    private var goalsList: some View {
        List {
            Section(store.language.t("新建目标（无需事项）", "New Goal")) {
                TextField(store.language.t("目标标题…", "Goal title…"), text: $newGoalTitle)
                TextField(store.language.t("说明与衡量口径…", "Description…"), text: $newGoalDesc)
                Button(store.language.t("创建目标", "Create Goal")) {
                    store.createGoal(title: newGoalTitle, description: newGoalDesc, docIds: store.authorizedDocs.map(\.id))
                    newGoalTitle = ""
                    newGoalDesc = ""
                }
                .disabled(newGoalTitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }

            Section(store.language.t("当前空间目标", "Workspace Goals")) {
                if store.scopedGoals.isEmpty {
                    Text(store.language.t("当前空间尚无目标。", "No goals yet.")).foregroundStyle(.secondary)
                } else {
                    ForEach(store.scopedGoals) { g in
                        let vis = store.visibleLinkedDocs(for: g)
                        VStack(alignment: .leading, spacing: 8) {
                            HStack {
                                Text(g.title).font(.headline)
                                Spacer()
                                Text(g.status).font(.caption).foregroundStyle(.secondary)
                            }
                            if !g.description.isEmpty { Text(g.description).font(.subheadline).foregroundStyle(.secondary) }
                            if vis.hiddenCount > 0 {
                                Text(store.language.t("已隐藏 \(vis.hiddenCount) 份无权资料", "\(vis.hiddenCount) restricted doc(s) hidden"))
                                    .font(.caption).foregroundStyle(.orange)
                            }
                            ForEach(g.subGoals) { sg in
                                Button { store.toggleSubGoal(goalId: g.id, subGoalId: sg.id) } label: {
                                    Label(sg.title, systemImage: sg.done ? "checkmark.square.fill" : "square").font(.caption)
                                }
                            }
                            HStack {
                                TextField(store.language.t("添加子目标…", "Add sub-goal…"), text: $newSubGoal).textFieldStyle(.roundedBorder)
                                Button("+") { store.addSubGoal(goalId: g.id, title: newSubGoal); newSubGoal = "" }
                            }
                            Button(g.status == "completed" ? store.language.t("重新激活", "Reopen") : store.language.t("标记完成", "Complete")) {
                                store.updateGoalStatus(goalId: g.id, status: g.status == "completed" ? "active" : "completed")
                            }
                            .buttonStyle(.bordered)
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
        }
    }

    private var ideasList: some View {
        List {
            Section {
                Button(store.language.t("基于授权来源生成企业建议", "Generate Sourced Ideas")) {
                    store.generateSourcedIdeasLocally()
                }
            }
            if let reviewing = store.reviewingIdea {
                Section(store.language.t("审阅采纳草稿（确认前零执行）", "Review Draft (No Auto-Exec)")) {
                    Text(reviewing.title).font(.subheadline.bold())
                    TextEditor(text: $store.reviewingDraftPrompt).frame(minHeight: 70)
                    HStack {
                        Button(store.language.t("取消", "Cancel"), role: .cancel) { store.cancelIdeaDraft() }
                        Spacer()
                        Button(store.language.t("确认并执行", "Confirm & Run")) {
                            store.confirmIdeaDraft()
                            dismiss()
                        }
                        .buttonStyle(.borderedProminent)
                    }
                }
            }
            Section(store.language.t("有来源企业建议（无 Feed）", "Sourced Ideas")) {
                if store.scopedIdeas.isEmpty {
                    Text(store.language.t("暂无有来源的企业建议，无依据不造卡片。", "No sourced ideas yet.")).foregroundStyle(.secondary)
                } else {
                    ForEach(store.scopedIdeas) { idea in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(idea.title).font(.headline)
                            Text(idea.summary).font(.subheadline).foregroundStyle(.secondary)
                            Text(store.language.t("理由：\(idea.rationale)", "Rationale: \(idea.rationale)")).font(.caption)
                            Text(idea.sources.map { "[\($0.kind)] \($0.label)" }.joined(separator: " · ")).font(.caption2).foregroundStyle(.secondary)
                            HStack {
                                Button(idea.liked ? "♥" : "♡") { store.toggleIdeaLike(id: idea.id) }
                                Button(store.language.t("采纳为草稿", "Adopt Draft")) { store.openIdeaDraft(id: idea.id) }.buttonStyle(.borderedProminent)
                                Button(store.language.t("不感兴趣", "Dismiss")) { store.setIdeaFeedback(id: idea.id, feedback: "not_interested") }.buttonStyle(.bordered)
                            }
                            .font(.caption)
                        }
                        .padding(.vertical, 4)
                    }
                }
            }
        }
    }

    private var approvalsList: some View {
        List {
            if store.scopedApprovals.isEmpty {
                Text(store.language.t("当前空间尚无审批记录。", "No approvals yet.")).foregroundStyle(.secondary)
            } else {
                ForEach(store.scopedApprovals) { ap in
                    VStack(alignment: .leading, spacing: 4) {
                        Text("\(ap.action) · \(ap.target)").font(.headline)
                        Text(ap.purpose).font(.caption).foregroundStyle(.secondary)
                        Text("\(ap.scope) · \(ap.ticketId ?? "-")").font(.caption2).foregroundStyle(.secondary)
                    }
                }
            }
        }
    }

    private var identityView: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 12) {
                    identityCard(
                        title: store.language.t("组织/空间规范", "ORG SOUL"),
                        subtitle: store.activeSpace.name,
                        colors: [ArgoStarboatPalette.deepSea, Color(red: 0.11, green: 0.23, blue: 0.35)]
                    ) {
                        soulDraft = store.currentOrgSoul
                        editingSoul = true
                    }
                    identityCard(
                        title: store.language.t("个人私有记忆", "MEMORY"),
                        subtitle: store.language.t("\(store.currentUser.name) · 私有", "\(store.currentUser.name) · Private"),
                        colors: [Color(red: 0.05, green: 0.16, blue: 0.26), Color(red: 0.09, green: 0.31, blue: 0.39)]
                    ) {
                        memoryDraft = store.currentPersonalMemory
                        editingMemory = true
                    }
                }
                Text(store.language.t(
                    "点击卡片可直接编辑保存。个人记忆仅本人可见，不会自动汇总到企业建议中。",
                    "Tap a card to edit. Personal memory is private and never auto-aggregated into Ideas."
                ))
                .font(.caption)
                .foregroundStyle(.secondary)

                if editingSoul {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("编辑组织/空间规范").font(.caption.bold())
                        TextEditor(text: $soulDraft).frame(minHeight: 100).overlay(RoundedRectangle(cornerRadius: 8).stroke(MusePalette.line))
                        HStack {
                            Button("取消") { editingSoul = false }
                            Spacer()
                            Button("保存") { store.saveOrgSoul(soulDraft); editingSoul = false }.buttonStyle(.borderedProminent)
                        }
                    }
                }
                if editingMemory {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("编辑个人私有记忆").font(.caption.bold())
                        TextEditor(text: $memoryDraft).frame(minHeight: 100).overlay(RoundedRectangle(cornerRadius: 8).stroke(MusePalette.line))
                        HStack {
                            Button("取消") { editingMemory = false }
                            Spacer()
                            Button("保存") { store.savePersonalMemory(memoryDraft); editingMemory = false }.buttonStyle(.borderedProminent)
                        }
                    }
                }
            }
            .padding(16)
        }
    }

    private func identityCard(title: String, subtitle: String, colors: [Color], action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 6) {
                Text(title).font(.system(size: 14, weight: .bold)).foregroundStyle(.white)
                Text(subtitle).font(.system(size: 11)).foregroundStyle(ArgoStarboatPalette.cyan)
                Spacer()
                Text(store.language.t("点击编辑", "Tap to edit")).font(.system(size: 10.5)).foregroundStyle(.white.opacity(0.75))
            }
            .frame(maxWidth: .infinity, minHeight: 108, alignment: .leading)
            .padding(12)
            .background(LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing))
            .clipShape(RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Workspace Sheets (Library / Automations / Platforms / Settings)

private struct LibrarySheetView: View {
    @Bindable var store: ArgoMobileStore
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            List(store.authorizedDocs) { doc in
                VStack(alignment: .leading, spacing: 4) {
                    HStack { Text(doc.name).font(.headline); Spacer(); Text("v\(doc.version)").font(.caption).foregroundStyle(.secondary) }
                    Text(doc.body).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                }
            }
            .navigationTitle(store.language.t("资料库", "Library"))
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button(store.language.t("完成", "Done")) { dismiss() } } }
        }
    }
}

private struct AutomationsSheetView: View {
    @Bindable var store: ArgoMobileStore
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            List(store.scopedAutomations) { task in
                VStack(alignment: .leading, spacing: 4) {
                    Text(task.title).font(.headline)
                    Text("\(task.cadence) · \(task.sourceSummary)").font(.caption).foregroundStyle(.secondary)
                }
            }
            .navigationTitle(store.language.t("自动化", "Automations"))
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button(store.language.t("完成", "Done")) { dismiss() } } }
        }
    }
}

private struct PlatformsSheetView: View {
    @Bindable var store: ArgoMobileStore
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            List {
                Section(store.language.t("平台连接", "Platforms")) {
                    ForEach(store.scopedPlatforms) { p in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(store.language.t(p.nameZh, p.nameEn)).font(.headline)
                                Text(store.language.t(p.scopeZh, p.scopeEn)).font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Text(p.enabled ? store.language.t("快照就绪", "Snapshot") : store.language.t("未启用", "Off"))
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .navigationTitle(store.language.t("平台连接", "Platforms"))
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button(store.language.t("完成", "Done")) { dismiss() } } }
        }
    }
}

private struct SettingsSheetView: View {
    @State private var bearer = ""
    @State private var pluginChoice: ArgoPluginView?
    @Bindable var store: ArgoMobileStore
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            Form {
                Section(store.language.t("本地隔离上下文", "Local Isolation Context")) {
                    Text(store.isolationNotice).font(.caption).foregroundStyle(.secondary)
                    Picker(store.language.t("组织", "Org"), selection: Binding(get: { store.activeOrgId }, set: { store.switchOrganization($0) })) {
                        ForEach(store.organizations) { org in Text(org.name).tag(org.id) }
                    }
                    Picker(store.language.t("空间", "Space"), selection: Binding(get: { store.activeSpaceId }, set: { store.switchSpace($0) })) {
                        ForEach(store.orgSpaces) { sp in Text(sp.name).tag(sp.id) }
                    }
                    Picker(store.language.t("身份", "User"), selection: Binding(get: { store.currentUserId }, set: { store.switchUser($0) })) {
                        ForEach(store.people) { p in Text(p.name).tag(p.id) }
                    }
                }
                Section(store.language.t("DSH 运行时", "DSH Runtime")) {
                    Picker(store.language.t("运行模式", "Runtime Mode"), selection: $store.runtimeMode) {
                        ForEach(RuntimeExecutionMode.allCases, id: \.self) { m in
                            Text(m.label(store.language)).tag(m)
                        }
                    }
                    .onChange(of: store.runtimeMode) { _, _ in
                        Task { await store.probeRuntime() }
                    }
                    if !store.runtimeVersionLabel.isEmpty {
                        LabeledContent(store.language.t("引擎版本", "Engine"), value: "\(store.runtimeVersionLabel) (\(store.runtimeBundleSource))")
                    }
                    if store.runtimeMode == .gateway {
                        TextField("https://argo.example.org", text: $store.runtimeEndpoint)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                            .accessibilityIdentifier("runtime.address")
                            .onChange(of: store.runtimeEndpoint) { _, _ in bearer = "" }
                        SecureField("Bearer token", text: $bearer).accessibilityIdentifier("runtime.token")
                        Button(store.language.t("连接并保存到钥匙串", "Connect and save to Keychain")) {
                            let token = bearer.trimmingCharacters(in: .whitespacesAndNewlines)
                            bearer = ""
                            Task { await store.connectNode(token: token) }
                        }
                        Button(store.language.t("忘记节点", "Forget node"), role: .destructive) { store.forgetNode() }
                        Text(store.providerStatus).font(.caption)
                        ApprovalAlertSetting(language: store.language)
                    }
                    if !store.poolSummary.isEmpty {
                        LabeledContent(store.language.t("Worker 节点池", "Worker Pool"), value: store.poolSummary)
                    }
                    if !store.runtimeCapabilities.isEmpty {
                        Text(store.runtimeCapabilities.joined(separator: " · "))
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                }
                if store.runtimeConnected && store.runtimeCapabilities.contains("dsh_plugins") && store.runtimeMode == .gateway {
                    Section(store.language.t("DSH 插件", "DSH Plugins")) {
                        Button(store.language.t("刷新目录", "Refresh catalog")) { Task { await store.updateCatalog() } }
                        ForEach(store.bundles) { item in
                            Button(item.name) { pluginChoice = item }
                        }
                    }
                    .confirmationDialog(pluginChoice?.name ?? "", isPresented: Binding(
                        get: { pluginChoice != nil }, set: { if !$0 { pluginChoice = nil } }
                    ), titleVisibility: .visible, presenting: pluginChoice) { item in
                        Button(item.removable == true ? store.language.t("卸载", "Remove") : store.language.t("安装", "Install")) {
                            Task { await store.updateCatalog(item) }
                        }
                    } message: { _ in
                        Text(store.language.t("插件拥有节点进程的权限。", "Plugins run with host privileges."))
                    }
                }
                if store.runtimeMode == .embedded {
                Section(store.language.t("模型接入（仅需 Base URL + API Key）", "Model BYOK (Base URL + API Key)")) {
                    TextField("Base URL", text: $store.llmBaseUrl)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("API Key", text: $store.llmApiKey)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    TextField(store.language.t("默认模型（可选）", "Default Model (optional)"), text: $store.llmModel)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Button(store.language.t("保存并测试连接", "Save & Test")) {
                        Task { await store.saveAndTestProvider() }
                    }
                    if !store.providerStatus.isEmpty {
                        Text(store.providerStatus).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            }
            .navigationTitle(store.language.t("设置与空间切换", "Settings"))
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(store.language.t("完成", "Done")) { dismiss() }
                        .accessibilityIdentifier("sheet.done")
                }
            }
        }
    }
}

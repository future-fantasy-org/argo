import SwiftUI
import ArgoCore

struct MainShellView: View {
    @Bindable var store: ArgoStore
    @Binding var showSearchSheet: Bool
    @Binding var showNewWorkSheet: Bool
    @Binding var pendingDraftPrefill: WorkDraftPrefill
    let onToggleQuickPanel: () -> Void

    @State private var sidebarCollapsed = false
    @State private var showSettingsSheet = false
    @State private var showPersonaPopover = false

    private var lang: AppLanguage { store.language }

    var body: some View {
        ZStack {
            HStack(spacing: 0) {
                if !sidebarCollapsed {
                    studioSidebar
                        .frame(width: 232)
                    Rectangle()
                        .fill(ArgoPalette.line)
                        .frame(width: 1)
                }

                VStack(spacing: 0) {
                    topBar
                    Rectangle()
                        .fill(ArgoPalette.line)
                        .frame(height: 1)
                    detailView
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(ArgoPalette.paper)
                }
            }
            .background(ArgoPalette.paper)
            .sheet(isPresented: $showSearchSheet) {
                WorkspaceSearchSheet(store: store)
            }
            .sheet(isPresented: $showNewWorkSheet) {
                NewWorkDraftSheet(store: store, prefill: pendingDraftPrefill)
            }
            .sheet(isPresented: $showSettingsSheet) {
                VStack(spacing: 0) {
                    HStack {
                        Text(lang.t("个人设置", "Settings"))
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(ArgoPalette.ink)
                        Spacer()
                        Button(lang.t("完成", "Done")) { showSettingsSheet = false }
                            .buttonStyle(ArgoPrimaryButtonStyle())
                    }
                    .padding(16)
                    Divider()
                    NativeSettingsView(store: store)
                }
                .background(ArgoPalette.paper)
            }

            if store.isLocked {
                LockOverlayView(store: store)
            }
        }
    }

    // MARK: - Studio Sidebar (matching Argo-Web.png)

    private var studioSidebar: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Top traffic-light clearance + Brand row
            HStack(spacing: 9) {
                ArgoLogoMark(size: 24)
                Text("Argo")
                    .font(.system(size: 19, weight: .bold))
                    .foregroundStyle(ArgoPalette.ink)
                Spacer()
                Button {
                    withAnimation(.easeInOut(duration: 0.18)) { sidebarCollapsed = true }
                } label: {
                    Image(systemName: "sidebar.left")
                        .font(.system(size: 13))
                        .foregroundStyle(ArgoPalette.muted)
                        .frame(width: 26, height: 26)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .padding(.top, 36)
            .padding(.horizontal, 16)
            .padding(.bottom, 16)

            // Prominent Royal Blue CTA Button
            Button {
                onToggleQuickPanel()
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "plus")
                        .font(.system(size: 13, weight: .semibold))
                    Text(lang.t("新建任务", "New task"))
                        .font(.system(size: 13.5, weight: .medium))
                    Spacer()
                    Text("⌥⇧A")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.white.opacity(0.72))
                }
                .foregroundStyle(.white)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(
                    LinearGradient(
                        colors: [Color(hex: 0x456DF8), Color(hex: 0x355CEB)],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
                .clipShape(RoundedRectangle(cornerRadius: 11))
                .shadow(color: ArgoPalette.accent.opacity(0.28), radius: 8, y: 3)
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 14)
            .padding(.bottom, 16)

            // Primary Navigation Groups (exact 1-to-1 parity with Argo-Web.png)
            ScrollView(.vertical, showsIndicators: false) {
                VStack(alignment: .leading, spacing: 3) {
                    sidebarNavButton(.today, title: lang.t("工作台", "Workbench"), icon: "house")
                    sidebarNavButton(.work, title: lang.t("事项", "Work items"), icon: "checkmark.square")
                    sidebarNavButton(.sessions, title: lang.t("会话", "Sessions"), icon: "clock")
                    sidebarNavButton(.automations, title: lang.t("自动化", "Automations"), icon: "bolt")

                    Rectangle()
                        .fill(ArgoPalette.line)
                        .frame(height: 1)
                        .padding(.vertical, 10)
                        .padding(.horizontal, 8)

                    sidebarNavButton(.platforms, title: lang.t("平台连接", "Platforms"), icon: "square.grid.2x2")
                    sidebarNavButton(.library, title: lang.t("资料库", "Library"), icon: "folder")
                    sidebarNavButton(
                        .messages,
                        title: lang.t("消息", "Messages"),
                        icon: "bubble.left.and.bubble.right",
                        badge: store.totalUnreadCount
                    )
                    sidebarNavButton(.members, title: lang.t("成员", "Members"), icon: "person.2")

                    // Recent tasks quick section (matching Argo-Web.png)
                    if !store.spaceRuns.isEmpty {
                        Rectangle()
                            .fill(ArgoPalette.line)
                            .frame(height: 1)
                            .padding(.vertical, 10)
                            .padding(.horizontal, 8)

                        HStack {
                            Text(lang.t("最近任务", "Recent tasks"))
                                .font(.system(size: 11.5, weight: .medium))
                                .foregroundStyle(ArgoPalette.muted)
                            Spacer()
                            Button {
                                store.selectedDestination = .today
                            } label: {
                                Image(systemName: "arrow.up.right")
                                    .font(.system(size: 10.5))
                                    .foregroundStyle(ArgoPalette.muted)
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 10)
                        .padding(.bottom, 4)

                        ForEach(store.spaceRuns.prefix(4)) { run in
                            Button {
                                store.selectedDestination = .today
                            } label: {
                                HStack(spacing: 8) {
                                    Circle()
                                        .fill(ArgoPalette.muted.opacity(0.6))
                                        .frame(width: 4.5, height: 4.5)
                                    Text(run.title)
                                        .font(.system(size: 12.5))
                                        .foregroundStyle(ArgoPalette.secondary)
                                        .lineLimit(1)
                                    Spacer()
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5.5)
                                .argoHover(cornerRadius: 7)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(.horizontal, 10)
            }

            Spacer(minLength: 0)

            // Bottom utility icon strip (Settings, Theme, Language, Admin Shield, Lock)
            HStack(spacing: 0) {
                utilityIconButton(icon: "slider.horizontal.3", help: lang.t("个人设置", "Settings")) {
                    showSettingsSheet = true
                }
                utilityIconButton(
                    icon: store.theme == .dark ? "sun.max" : "moon",
                    help: store.theme == .dark ? lang.t("切换为明亮模式", "Switch to Light") : lang.t("切换为夜间模式", "Switch to Dark")
                ) {
                    store.theme = store.theme == .dark ? .light : .dark
                    NSApp.appearance = NSAppearance(named: store.theme == .dark ? .darkAqua : .aqua)
                }
                utilityIconButton(icon: "character.book.closed", help: lang.t("切换中英文", "Switch language")) {
                    store.language = store.language == .zh ? .en : .zh
                }
                utilityIconButton(
                    icon: store.selectedDestination == .admin ? "checkmark.shield.fill" : "checkmark.shield",
                    help: lang.t("管理后台", "Admin Console")
                ) {
                    store.selectedDestination = .admin
                }
                utilityIconButton(icon: "lock", help: lang.t("锁定工作台", "Lock workspace")) {
                    store.isLocked = true
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)

            Rectangle()
                .fill(ArgoPalette.line)
                .frame(height: 1)

            // Bottom User Persona Switcher (custom button + rich popover — avoids macOS Menu image blowout)
            Button {
                showPersonaPopover.toggle()
            } label: {
                HStack(spacing: 10) {
                    ArgoAvatar(id: store.currentUser.id, name: store.currentUser.name, size: 34, online: true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(store.currentUser.name)
                            .font(.system(size: 13.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.ink)
                        Text(store.currentUser.role(lang))
                            .font(.system(size: 11.5))
                            .foregroundStyle(ArgoPalette.muted)
                    }
                    Spacer()
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.system(size: 10.5))
                        .foregroundStyle(ArgoPalette.muted)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .argoHover(cornerRadius: 10)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
            .popover(isPresented: $showPersonaPopover, arrowEdge: .trailing) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(lang.t("切换本地演示身份", "Switch demo persona"))
                        .font(.system(size: 11.5, weight: .semibold))
                        .foregroundStyle(ArgoPalette.muted)
                        .padding(.horizontal, 8)
                        .padding(.top, 4)
                        .padding(.bottom, 2)

                    ForEach(store.spaceMembers) { member in
                        let current = member.id == store.currentUserId
                        Button {
                            store.switchUser(to: member.id)
                            showPersonaPopover = false
                        } label: {
                            HStack(spacing: 10) {
                                ArgoAvatar(id: member.id, name: member.name, size: 28)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(member.name)
                                        .font(.system(size: 13, weight: .medium))
                                        .foregroundStyle(ArgoPalette.ink)
                                    Text(member.role(lang))
                                        .font(.system(size: 11))
                                        .foregroundStyle(ArgoPalette.muted)
                                }
                                Spacer()
                                if current {
                                    Image(systemName: "checkmark")
                                        .font(.system(size: 11.5, weight: .semibold))
                                        .foregroundStyle(ArgoPalette.accent)
                                }
                            }
                            .padding(.horizontal, 8)
                            .padding(.vertical, 6)
                            .argoHover(cornerRadius: 8, active: current)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(8)
                .frame(width: 230)
                .background(ArgoPalette.paper)
            }
        }
        .background(ArgoPalette.soft)
    }

    private func sidebarNavButton(_ dest: NavDestination, title: String, icon: String, badge: Int = 0) -> some View {
        let active = store.selectedDestination == dest
        return Button {
            store.selectedDestination = dest
        } label: {
            HStack(spacing: 10) {
                Image(systemName: active ? "\(icon).fill" : icon)
                    .font(.system(size: 14, weight: active ? .semibold : .regular))
                    .foregroundStyle(active ? ArgoPalette.accent : ArgoPalette.secondary)
                    .frame(width: 20)
                Text(title)
                    .font(.system(size: 13.5, weight: active ? .semibold : .regular))
                    .foregroundStyle(active ? ArgoPalette.accent : ArgoPalette.ink)
                Spacer()
                if badge > 0 {
                    Text("\(badge)")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(active ? ArgoPalette.accent : ArgoPalette.secondary)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 2)
                        .background(active ? ArgoPalette.accent.opacity(0.16) : ArgoPalette.line)
                        .clipShape(Capsule())
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 8.5)
            .argoHover(cornerRadius: 9, active: active)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func utilityIconButton(icon: String, help: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 13.5))
                .foregroundStyle(ArgoPalette.secondary)
                .frame(maxWidth: .infinity, minHeight: 28)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(help)
    }

    // MARK: - Top Bar (matching Argo-Web.png)

    private var topBar: some View {
        HStack(spacing: 12) {
            if sidebarCollapsed {
                Button {
                    withAnimation(.easeInOut(duration: 0.18)) { sidebarCollapsed = false }
                } label: {
                    Image(systemName: "sidebar.left")
                        .font(.system(size: 14))
                        .foregroundStyle(ArgoPalette.secondary)
                }
                .buttonStyle(.plain)
                .padding(.leading, 56) // Clear traffic lights when sidebar is hidden
            }

            // Org / Space breadcrumb dropdown
            Menu {
                ForEach(store.spaces) { space in
                    Button {
                        store.switchSpace(to: space.id)
                    } label: {
                        HStack {
                            Text("\(space.orgName) / \(space.name)")
                            if space.id == store.activeSpaceId {
                                Image(systemName: "checkmark")
                            }
                        }
                    }
                }
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "building.2")
                        .font(.system(size: 12.5))
                        .foregroundStyle(ArgoPalette.muted)
                    Text(store.activeSpace.orgName)
                        .font(.system(size: 13.5, weight: .medium))
                        .foregroundStyle(ArgoPalette.secondary)
                    Text("/")
                        .foregroundStyle(ArgoPalette.muted)
                    Text(store.activeSpace.name)
                        .font(.system(size: 13.5, weight: .semibold))
                        .foregroundStyle(ArgoPalette.ink)
                    Image(systemName: "chevron.down")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(ArgoPalette.muted)
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 5)
                .contentShape(Rectangle())
            }
            .menuStyle(.borderlessButton)
            .menuIndicator(.hidden)

            Spacer()

            // Live DSH / Offline status dot
            HStack(spacing: 6) {
                let isLiveConnected: Bool = {
                    if case .connected = store.dshState { return true }
                    return false
                }()
                Circle()
                    .fill(isLiveConnected ? ArgoPalette.good : (store.executionMode == .live ? ArgoPalette.warn : ArgoPalette.muted))
                    .frame(width: 6.5, height: 6.5)
                Text(
                    isLiveConnected
                        ? lang.t("DSH 在线", "DSH Live")
                        : (store.executionMode == .live ? lang.t("DSH 连接中", "Connecting DSH") : lang.t("本地演示", "Local preview"))
                )
                .font(.system(size: 12))
                .foregroundStyle(ArgoPalette.muted)
            }

            // Rounded Search pill
            Button {
                showSearchSheet = true
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 12))
                        .foregroundStyle(ArgoPalette.muted)
                    Text(lang.t("搜索", "Search"))
                        .font(.system(size: 12.5))
                        .foregroundStyle(ArgoPalette.muted)
                    Spacer(minLength: 14)
                    Text("⌘K")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(ArgoPalette.muted)
                }
                .padding(.horizontal, 11)
                .padding(.vertical, 6)
                .frame(width: 136)
                .background(ArgoPalette.soft)
                .overlay(RoundedRectangle(cornerRadius: 9).stroke(ArgoPalette.line, lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: 9))
            }
            .buttonStyle(.plain)

            // Assistant Inbox icon with notification dot
            Button {
                store.selectedRoomId = "bot:\(store.currentUserId)"
                store.selectedDestination = .messages
            } label: {
                ZStack(alignment: .topTrailing) {
                    Image(systemName: "tray")
                        .font(.system(size: 15))
                        .foregroundStyle(ArgoPalette.secondary)
                        .frame(width: 30, height: 30)
                    if !store.pendingInboxItems.isEmpty {
                        Circle()
                            .fill(ArgoPalette.accent)
                            .frame(width: 7, height: 7)
                            .offset(x: -3, y: 4)
                    }
                }
            }
            .buttonStyle(.plain)
            .help(lang.t("助手收件箱 (\(store.pendingInboxItems.count) 条待处理)", "Assistant Inbox"))
        }
        .padding(.horizontal, 20)
        .frame(height: 54)
        .background(ArgoPalette.paper)
    }

    @ViewBuilder
    private var detailView: some View {
        switch store.selectedDestination {
        case .today:
            SuperAgentChatView(
                store: store,
                onConvertToWork: { prefill in
                    pendingDraftPrefill = prefill
                    showNewWorkSheet = true
                }
            )
        case .panorama:
            PanoramaView(
                store: store,
                onNewTask: onToggleQuickPanel,
                onTurnIntoWork: { prefill in
                    pendingDraftPrefill = prefill
                    showNewWorkSheet = true
                }
            )
        case .messages:
            MessagesView(store: store)
        case .work:
            WorkItemsView(store: store, onNewWork: {
                pendingDraftPrefill = WorkDraftPrefill(fileIds: store.quickAttachedFileIds)
                showNewWorkSheet = true
            })
        case .sessions:
            SessionsView(store: store)
        case .automations:
            AutomationsView(store: store)
        case .platforms:
            PlatformsView(store: store)
        case .library:
            LibraryView(store: store)
        case .members:
            MembersView(store: store)
        case .admin:
            AdminView(store: store)
        }
    }
}

struct LockOverlayView: View {
    @Bindable var store: ArgoStore
    var body: some View {
        ZStack {
            ArgoPalette.surface.opacity(0.96).ignoresSafeArea()
            VStack(spacing: 16) {
                ArgoLogoMark(size: 42)
                Text(store.language.t("工作台已锁定", "Workspace locked"))
                    .font(.system(size: 20, weight: .bold))
                    .foregroundStyle(ArgoPalette.ink)
                Text(store.language.t(
                    "已遮蔽当前空间内容。点击解锁并核对身份（\(store.currentUser.name)）。",
                    "Workspace content is hidden. Unlock to verify identity (\(store.currentUser.name))."
                ))
                .font(.system(size: 13.5))
                .foregroundStyle(ArgoPalette.secondary)
                Button(store.language.t("解锁工作台", "Unlock workspace")) {
                    store.isLocked = false
                }
                .buttonStyle(ArgoPrimaryButtonStyle())
            }
            .padding(36)
            .background(ArgoPalette.paper)
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(ArgoPalette.line, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 18))
            .shadow(color: ArgoPalette.cardShadow, radius: 24, y: 10)
        }
    }
}

struct NativeSettingsView: View {
    @Bindable var store: ArgoStore
    @State private var llmBaseUrl: String = "https://api.deepseek.com/anthropic"
    @State private var llmApiKey: String = ""
    @State private var llmModel: String = "deepseek-chat"
    @State private var byokStatus: String = ""
    @State private var poolSummary: String = ""
    private var lang: AppLanguage { store.language }

    var body: some View {
        Form {
            Section(lang.t("外观与语言", "Appearance & Language")) {
                Picker(lang.t("界面风格", "Theme"), selection: $store.theme) {
                    ForEach(AppTheme.allCases, id: \.self) { item in
                        Text(item.label(lang)).tag(item)
                    }
                }
                .onChange(of: store.theme) { _, newValue in
                    NSApp.appearance = NSAppearance(named: newValue == .dark ? .darkAqua : .aqua)
                }

                Picker(lang.t("界面语言", "Interface language"), selection: $store.language) {
                    ForEach(AppLanguage.allCases, id: \.self) { item in
                        Text(item.displayName).tag(item)
                    }
                }
                Text(lang.t(
                    "切换界面语言不会改写人名、消息正文、批注或已确认的交付语言。",
                    "Switching interface language preserves names, messages, review notes, and deliverable content."
                ))
                .font(.caption)
                .foregroundStyle(.secondary)
            }

            Section(lang.t("常驻与快捷键", "Menu Bar & Shortcuts")) {
                Toggle(lang.t("启用菜单栏常驻入口", "Keep Argo in menu bar"), isOn: $store.keepInMenuBar)
                LabeledContent(lang.t("唤起快速面板", "Quick Panel"), value: "⌥ ⇧ A")
                LabeledContent(lang.t("搜索当前空间", "Search space"), value: "⌘ K")
                LabeledContent(lang.t("新建事项草稿", "New work item"), value: "⌘ N")
            }

            Section(lang.t("DSH 执行底座（单进程内置运行时）", "DSH Execution Runtime")) {
                Picker(lang.t("执行模式", "Execution mode"), selection: $store.executionMode) {
                    ForEach(DshExecutionMode.allCases, id: \.self) { mode in
                        Text(mode.label(lang)).tag(mode)
                    }
                }
                .onChange(of: store.executionMode) { _, newMode in
                    if newMode == .live {
                        Task { await store.connectDshIfNeeded() }
                    } else {
                        store.disconnectDsh()
                    }
                }

                LabeledContent(lang.t("运行状态", "Runtime status"), value: store.dshState.label(lang))
                LabeledContent(lang.t("当前企业与空间", "Active space"), value: "\(store.activeSpace.orgName) / \(store.activeSpace.name)")

                if store.executionMode == .live {
                    TextField("Base URL", text: $llmBaseUrl)
                    SecureField("API Key", text: $llmApiKey)
                    TextField(lang.t("默认模型", "Default model"), text: $llmModel)
                    HStack {
                        Button(lang.t("保存并测试连接", "Save & Test")) {
                            Task {
                                guard let client = store.dshSupervisor.client else {
                                    byokStatus = lang.t("请先连接 DSH 运行时", "Connect DSH first")
                                    return
                                }
                                do {
                                    let trimmedKey = llmApiKey.trimmingCharacters(in: .whitespacesAndNewlines)
                                    let saved = try await client.saveProviderConfig(
                                        baseUrl: llmBaseUrl,
                                        apiKey: trimmedKey.isEmpty ? nil : trimmedKey,
                                        model: llmModel
                                    )
                                    llmApiKey = ""
                                    let check = try await client.testProviderConfig()
                                    byokStatus = check.ok
                                        ? lang.t("已连通（\(check.resolvedProtocol) · \(check.latencyMs)ms · \(saved.apiKeyMasked)）", "Connected (\(check.resolvedProtocol) · \(check.latencyMs)ms · \(saved.apiKeyMasked))")
                                        : (check.error ?? lang.t("连接失败", "Failed"))
                                    if let snap = try? await client.fetchPoolOverview(spaceId: store.activeSpaceId) {
                                        poolSummary = "\(snap.activeCount)/\(snap.maxWorkers) active · \(snap.queuedCount) queued"
                                    }
                                } catch {
                                    byokStatus = error.localizedDescription
                                }
                            }
                        }
                        Button(lang.t("重新连接 DSH", "Reconnect DSH")) {
                            store.disconnectDsh()
                            Task { await store.connectDshIfNeeded() }
                        }
                        Spacer()
                        Text(poolSummary.isEmpty ? lang.t("单宿主 · 1 Supervisor + N Worker 池", "Single host · Supervisor + Worker Pool") : poolSummary)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    if !byokStatus.isEmpty {
                        Text(byokStatus)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
            }
        }
        .formStyle(.grouped)
        .frame(width: 560, height: 500)
        .task {
            if let client = store.dshSupervisor.client {
                if let cfg = try? await client.getProviderConfig() {
                    llmBaseUrl = cfg.baseUrl
                    llmModel = cfg.model
                    byokStatus = cfg.configured ? lang.t("已配置 (\(cfg.apiKeyMasked))", "Configured (\(cfg.apiKeyMasked))") : lang.t("待配置 API Key", "API Key needed")
                }
                if let snap = try? await client.fetchPoolOverview(spaceId: store.activeSpaceId) {
                    poolSummary = "\(snap.activeCount)/\(snap.maxWorkers) active · \(snap.queuedCount) queued"
                }
            }
        }
    }
}

struct WorkspaceSearchSheet: View {
    @Bindable var store: ArgoStore
    @Environment(\.dismiss) private var dismiss
    @State private var query: String = ""

    private var lang: AppLanguage { store.language }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(ArgoPalette.muted)
                TextField(lang.t("搜索事项、任务、资料、消息或个人会话…", "Search work items, tasks, docs, messages, or sessions…"), text: $query)
                    .textFieldStyle(.plain)
                    .font(.system(size: 15))
                Button(lang.t("关闭", "Close")) { dismiss() }
                    .buttonStyle(ArgoSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
            }
            .padding(16)

            Divider()

            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

                    // 1. Super-Agent Chats (Main / Side chats)
                    let matchedChats = store.spaceSuperagentTickets.filter { tk in
                        q.isEmpty || tk.title.lowercased().contains(q) || tk.prompt.lowercased().contains(q) || tk.responseText.lowercased().contains(q)
                    }
                    if !matchedChats.isEmpty {
                        Text(lang.t("Super-Agent 聊天（Main / Side chats）", "Super-Agent Chats"))
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(ArgoPalette.muted)
                        ForEach(matchedChats.prefix(6)) { tk in
                            Button {
                                store.selectedTicketId = tk.id
                                store.selectedDestination = .today
                                dismiss()
                            } label: {
                                HStack {
                                    Image(systemName: "bubble.left")
                                        .foregroundStyle(ArgoPalette.accent)
                                    Text(tk.title)
                                        .font(.system(size: 13.5, weight: .medium))
                                        .foregroundStyle(ArgoPalette.ink)
                                    Spacer()
                                    ArgoTagPill(text: tk.stageLabel(lang))
                                }
                                .padding(10)
                                .background(ArgoPalette.surface)
                                .clipShape(RoundedRectangle(cornerRadius: 9))
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    // 2. Executable Commands
                    let allCommands: [(String, String, () -> Void)] = [
                        (lang.t("切换深色 / 浅色外观", "Toggle Dark / Light Theme"), "circle.lefthalf.filled", {
                            store.theme = store.theme == .dark ? .light : .dark
                            NSApp.appearance = NSAppearance(named: store.theme == .dark ? .darkAqua : .aqua)
                        }),
                        (lang.t("打开 Super-Agent 主对话", "Open Super-Agent Chats"), "bubble.left", {
                            store.selectedDestination = .today
                        }),
                        (lang.t("打开资料库（含 System files）", "Open Library & System files"), "folder", {
                            store.selectedDestination = .library
                        }),
                    ]
                    let matchedCommands = allCommands.filter { q.isEmpty || $0.0.lowercased().contains(q) }
                    if !matchedCommands.isEmpty {
                        Text(lang.t("功能命令", "Commands"))
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(ArgoPalette.muted)
                        ForEach(Array(matchedCommands.enumerated()), id: \.offset) { _, cmd in
                            Button {
                                cmd.2()
                                dismiss()
                            } label: {
                                HStack {
                                    Image(systemName: cmd.1)
                                        .foregroundStyle(ArgoPalette.secondary)
                                    Text(cmd.0)
                                        .font(.system(size: 13.5, weight: .medium))
                                        .foregroundStyle(ArgoPalette.ink)
                                    Spacer()
                                }
                                .padding(10)
                                .background(ArgoPalette.surface)
                                .clipShape(RoundedRectangle(cornerRadius: 9))
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    // 3. Goals
                    let matchedGoals = (store.agentProfile.goals ?? []).filter { g in
                        q.isEmpty || g.title.lowercased().contains(q) || g.description.lowercased().contains(q) || g.category.lowercased().contains(q)
                    }
                    if !matchedGoals.isEmpty {
                        Text(lang.t("Goals 目标", "Goals"))
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(ArgoPalette.muted)
                        ForEach(matchedGoals) { g in
                            Button {
                                store.selectedDestination = .today
                                dismiss()
                            } label: {
                                HStack {
                                    Image(systemName: "target")
                                        .foregroundStyle(ArgoPalette.accent)
                                    Text(g.title)
                                        .font(.system(size: 13.5, weight: .medium))
                                        .foregroundStyle(ArgoPalette.ink)
                                    Spacer()
                                    ArgoTagPill(text: g.category)
                                }
                                .padding(10)
                                .background(ArgoPalette.surface)
                                .clipShape(RoundedRectangle(cornerRadius: 9))
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    let matchedWorks = store.spaceWorks.filter { w in
                        q.isEmpty || w.id.lowercased().contains(q) || w.title.lowercased().contains(q) ||
                        w.tasks.contains { $0.title.lowercased().contains(q) || $0.versions.contains { $0.text.lowercased().contains(q) } }
                    }
                    if !matchedWorks.isEmpty {
                        Text(lang.t("事项与交付", "Work items & deliverables"))
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(ArgoPalette.muted)
                        ForEach(matchedWorks) { work in
                            Button {
                                store.selectedWorkId = work.id
                                store.selectedTaskId = work.tasks.first?.id
                                store.selectedDestination = .work
                                dismiss()
                            } label: {
                                HStack {
                                    Image(systemName: "checkmark.square")
                                        .foregroundStyle(ArgoPalette.accent)
                                    Text("\(work.id) · \(work.title)")
                                        .font(.system(size: 13.5, weight: .medium))
                                        .foregroundStyle(ArgoPalette.ink)
                                    Spacer()
                                    ArgoTagPill(text: "\(work.approvedCount)/\(work.tasks.count)")
                                }
                                .padding(10)
                                .background(ArgoPalette.surface)
                                .clipShape(RoundedRectangle(cornerRadius: 9))
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    let matchedDocs = store.spaceDocs.filter { doc in
                        doc.canRead(userId: store.currentUserId) &&
                        (q.isEmpty || doc.name.lowercased().contains(q) || doc.body.lowercased().contains(q))
                    }
                    if !matchedDocs.isEmpty {
                        Text(lang.t("资料库", "Library"))
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(ArgoPalette.muted)
                        ForEach(matchedDocs) { doc in
                            Button {
                                store.selectedDocId = doc.id
                                store.selectedDestination = .library
                                dismiss()
                            } label: {
                                HStack {
                                    Image(systemName: doc.kind.symbolName)
                                        .foregroundStyle(ArgoPalette.accent)
                                    Text("\(doc.name) v\(doc.version)")
                                        .font(.system(size: 13.5))
                                        .foregroundStyle(ArgoPalette.ink)
                                    Spacer()
                                    Text(doc.sizeLabel).font(.caption).foregroundStyle(ArgoPalette.muted)
                                }
                                .padding(10)
                                .background(ArgoPalette.surface)
                                .clipShape(RoundedRectangle(cornerRadius: 9))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                .padding(16)
            }
        }
        .background(ArgoPalette.paper)
        .frame(width: 580, height: 420)
    }
}

struct NewWorkDraftSheet: View {
    @Bindable var store: ArgoStore
    @Environment(\.dismiss) private var dismiss

    private let prefill: WorkDraftPrefill
    @State private var title: String
    @State private var goal: String
    @State private var tasks: [DraftTaskInput] = []
    @State private var isPreviewing: Bool = false
    @State private var errorMessage: String?

    init(store: ArgoStore, prefill: WorkDraftPrefill = WorkDraftPrefill()) {
        self.store = store
        self.prefill = prefill
        _title = State(initialValue: prefill.title)
        _goal = State(initialValue: prefill.goal)
        let defaultReviewer = store.spaceMembers.first(where: { $0.id != store.currentUserId })?.id ?? store.currentUserId
        let initialFiles = prefill.fileIds.isEmpty ? store.quickAttachedFileIds : prefill.fileIds
        _tasks = State(initialValue: [
            DraftTaskInput(
                title: prefill.title.isEmpty ? store.language.t("起草交付稿", "Draft deliverable") : prefill.title,
                assigneeId: store.currentUserId,
                reviewerId: defaultReviewer,
                fileIds: initialFiles
            )
        ])
    }

    private var lang: AppLanguage { store.language }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(isPreviewing ? lang.t("分配预览与确认", "Preview & confirm assignments") : lang.t("新建事项草稿", "New work item draft"))
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(ArgoPalette.ink)
                Spacer()
                ArgoTagPill(text: "\(store.activeSpace.orgName) · \(store.activeSpace.name)")
            }

            if let errorMessage {
                Label(errorMessage, systemImage: "exclamationmark.triangle.fill")
                    .foregroundStyle(ArgoPalette.bad)
                    .font(.system(size: 13))
            }

            if !isPreviewing {
                Form {
                    if let source = prefill.source {
                        Section(lang.t("来源追溯（只读引用，不自动共享整段对话）", "Source provenance (reference only)")) {
                            if let tid = source.ticketId {
                                LabeledContent(lang.t("来源对话", "Source chat"), value: tid)
                            }
                            if !source.artifacts.isEmpty {
                                LabeledContent(
                                    lang.t("关联产物引用", "Referenced artifacts"),
                                    value: source.artifacts.map(\.name).joined(separator: "、")
                                )
                            }
                        }
                    }

                    TextField(lang.t("事项标题（可选）", "Title (optional)"), text: $title)
                    TextField(lang.t("工作要求", "Goal & requirements"), text: $goal, axis: .vertical)
                        .lineLimit(3...5)

                    Section {
                        ForEach($tasks) { $task in
                            VStack(alignment: .leading, spacing: 8) {
                                HStack {
                                    TextField(lang.t("任务名称", "Task name"), text: $task.title)
                                    if tasks.count > 1 {
                                        Button(role: .destructive) {
                                            tasks.removeAll { $0.id == task.id }
                                        } label: {
                                            Image(systemName: "trash")
                                        }
                                        .buttonStyle(.borderless)
                                    }
                                }
                                HStack {
                                    Picker(lang.t("经办人", "Assignee"), selection: $task.assigneeId) {
                                        ForEach(store.spaceMembers) { m in
                                            Text(m.name).tag(m.id)
                                        }
                                    }
                                    Picker(lang.t("验收人", "Reviewer"), selection: $task.reviewerId) {
                                        ForEach(store.spaceMembers) { m in
                                            Text(m.name).tag(m.id)
                                        }
                                    }
                                    Picker(lang.t("输出语言", "Output"), selection: $task.outputLanguage) {
                                        ForEach(AppLanguage.allCases, id: \.self) { l in
                                            Text(l.displayName).tag(l)
                                        }
                                    }
                                }
                                // Attached authorized docs picker per task
                                let readableDocs = store.spaceDocs.filter { $0.canRead(userId: store.currentUserId) }
                                if !readableDocs.isEmpty {
                                    HStack(spacing: 6) {
                                        Text(lang.t("引用资料：", "Sources:"))
                                            .font(.caption)
                                            .foregroundStyle(ArgoPalette.muted)
                                        ForEach(readableDocs) { doc in
                                            let selected = task.fileIds.contains(doc.id)
                                            Button {
                                                if selected {
                                                    task.fileIds.removeAll { $0 == doc.id }
                                                } else {
                                                    task.fileIds.append(doc.id)
                                                }
                                            } label: {
                                                Text((selected ? "✓ " : "+ ") + "\(doc.name) v\(doc.version)")
                                                    .font(.system(size: 11))
                                                    .foregroundStyle(selected ? ArgoPalette.accent : ArgoPalette.secondary)
                                                    .padding(.horizontal, 7)
                                                    .padding(.vertical, 3)
                                                    .background(selected ? ArgoPalette.accentBg : ArgoPalette.soft)
                                                    .clipShape(Capsule())
                                            }
                                            .buttonStyle(.plain)
                                        }
                                    }
                                }
                                if task.assigneeId == task.reviewerId {
                                    Text(lang.t("经办人与验收人不能为同一人", "Assignee and reviewer cannot be the same person"))
                                        .font(.caption)
                                        .foregroundStyle(ArgoPalette.bad)
                                }
                            }
                            .padding(.vertical, 4)
                        }

                        Button {
                            let defaultReviewer = store.spaceMembers.first(where: { $0.id != store.currentUserId })?.id ?? store.currentUserId
                            tasks.append(DraftTaskInput(
                                title: lang.t("任务 \(tasks.count + 1)", "Task \(tasks.count + 1)"),
                                assigneeId: store.currentUserId,
                                reviewerId: defaultReviewer
                            ))
                        } label: {
                            Label(lang.t("拆分 / 添加任务", "Add task"), systemImage: "plus")
                        }
                    } header: {
                        Text(lang.t("任务清单（每份独立交付与验收）", "Tasks (independent deliverables & approvals)"))
                    }
                }
                .formStyle(.grouped)
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    Text(lang.t("确认前不会发起执行。提交后每个任务将进入对应同事的 Argo 助手私信：", "Nothing runs until you confirm. Each task will be sent to the relevant Argo Assistant DMs:"))
                        .font(.system(size: 13))
                        .foregroundStyle(ArgoPalette.secondary)
                    List(tasks) { t in
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(t.title).fontWeight(.semibold)
                                Text("\(lang.t("经办", "Assignee")): \(store.personName(t.assigneeId)) · \(lang.t("验收", "Reviewer")): \(store.personName(t.reviewerId)) · \(t.outputLanguage.displayName)")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            ArgoTagPill(text: t.assigneeId == store.currentUserId
                                        ? lang.t("本人确认后直接起草", "Starts immediately")
                                        : lang.t("等待对方确认开始", "Awaits assignee consent"))
                        }
                    }
                    .listStyle(.inset)
                }
            }

            HStack {
                Button(lang.t("取消", "Cancel")) { dismiss() }
                    .buttonStyle(ArgoSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
                Spacer()
                if isPreviewing {
                    Button(lang.t("返回修改", "Back to edit")) {
                        isPreviewing = false
                    }
                    .buttonStyle(ArgoSecondaryButtonStyle())

                    Button(lang.t("确认分配", "Confirm assignment")) {
                        do {
                            _ = try store.createWorkItem(
                                title: title,
                                goal: goal,
                                tasks: tasks,
                                source: prefill.source,
                                sourceResponseText: prefill.sourceResponseText
                            )
                            store.selectedDestination = .work
                            dismiss()
                        } catch WorkflowError.selfReviewNotAllowed {
                            errorMessage = lang.t("禁止自审：经办人与验收人不能相同。", "Self-review is blocked: assignee and reviewer must differ.")
                        } catch {
                            errorMessage = lang.t("请检查工作要求和任务清单。", "Please check goal and tasks.")
                        }
                    }
                    .buttonStyle(ArgoPrimaryButtonStyle())
                } else {
                    Button(lang.t("预览分配", "Preview assignments")) {
                        errorMessage = nil
                        if goal.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            errorMessage = lang.t("请先填写工作要求。", "Please enter a goal.")
                            return
                        }
                        if tasks.contains(where: { $0.assigneeId == $0.reviewerId }) {
                            errorMessage = lang.t("经办人与验收人不能为同一人。", "Assignee and reviewer cannot be the same person.")
                            return
                        }
                        isPreviewing = true
                    }
                    .buttonStyle(ArgoPrimaryButtonStyle())
                }
            }
        }
        .padding(22)
        .background(ArgoPalette.paper)
        .frame(width: 640, height: 500)
    }
}

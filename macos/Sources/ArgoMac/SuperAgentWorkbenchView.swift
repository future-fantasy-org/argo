import AppKit
import SwiftUI
import ArgoCore

/// Muse-grade 2-Pane Split Super-Agent Workbench:
/// - Left (~38%): Minimal `≡ Chats` + Agent avatar header, calm conversational stream with
///   inline rendered Markdown, Muse-style Document Artifact cards (click to inspect on right),
///   quiet collapsible tool-step summary, and floating `+ Message` pill composer.
/// - Right (~62%, expandable to 100%): Dedicated Muse-style Document & Artifact Canvas with
///   single 48pt toolbar (`filename.md` | `B I H1 H2 H3` / `Preview|Source` | `··· Save ×`),
///   true Markdown + hairline table rendering, live WKWebView for `.html`, CSV tables, and Save.
struct SuperAgentWorkbenchView: View {
    @Bindable var store: ArgoStore
    var onConvertToWork: (WorkDraftPrefill) -> Void

    @State private var showChatsPopover: Bool = false
    @State private var showCanvas: Bool = true
    @State private var canvasFullscreen: Bool = false
    @State private var stageFilter: String = "all"
    @State private var composerText: String = ""
    @State private var showToolSteps: Bool = false
    @State private var showThinking: Bool = false
    @State private var canvasMode: Int = 0 // 0 = Rendered Preview, 1 = Edit/Source, 2 = Mandate/Info
    @State private var editingText: String = ""
    @State private var isDirty: Bool = false
    @State private var saveToast: String?

    private var lang: AppLanguage { store.language }

    private var filteredTickets: [SuperAgentTicket] {
        let base = store.spaceSuperagentTickets
        switch stageFilter {
        case "attention": return base.filter(\.needsAttention)
        case "working": return base.filter { $0.stage == "working" || $0.stage == "queued" }
        case "ended": return base.filter { $0.stage == "ended" }
        default: return base
        }
    }

    private var selectedTicket: SuperAgentTicket? {
        if let id = store.selectedTicketId, let found = store.spaceSuperagentTickets.first(where: { $0.id == id }) {
            return found
        }
        return store.spaceSuperagentTickets.first
    }

    private func preferredArtifact(for ticket: SuperAgentTicket) -> WorkspaceArtifact? {
        let outputs = ticket.artifacts.filter(\.isOutput)
        if let md = outputs.first(where: { $0.ext == "md" }) { return md }
        if let html = outputs.first(where: { $0.ext == "html" || $0.ext == "htm" }) { return html }
        if let firstOut = outputs.first { return firstOut }
        return ticket.artifacts.first(where: { $0.name != "MANIFEST.md" }) ?? ticket.artifacts.first
    }

    var body: some View {
        HStack(spacing: 0) {
            if !canvasFullscreen {
                leftConversationPane
                    .frame(
                        minWidth: 340,
                        idealWidth: showCanvas ? 400 : 760,
                        maxWidth: showCanvas ? 440 : .infinity
                    )
            }

            if showCanvas, let ticket = selectedTicket {
                if !canvasFullscreen {
                    Divider().overlay(ArgoPalette.line)
                }
                rightDocumentCanvas(ticket)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(ArgoPalette.paper)
        .task {
            await store.refreshSuperagentOverview()
            if let tk = selectedTicket, store.selectedArtifactPath == nil, let art = preferredArtifact(for: tk) {
                await openArtifact(ticket: tk, art: art)
            }
        }
        .onChange(of: selectedTicket?.id) { _, _ in
            guard let tk = selectedTicket else { return }
            showToolSteps = false
            canvasMode = 0
            isDirty = false
            if let art = preferredArtifact(for: tk) {
                Task { await openArtifact(ticket: tk, art: art) }
            } else {
                store.selectedArtifactPath = nil
                store.selectedArtifactContent = nil
            }
        }
    }

    // =========================================================================
    // MARK: - Left Pane: Muse-style Calm Conversational Stream
    // =========================================================================

    private var leftConversationPane: some View {
        VStack(spacing: 0) {
            // Minimal 48pt Header: [≡ Chats]  [Avatar + Argo]  [Policy/New Menu]
            HStack(spacing: 10) {
                Button {
                    showChatsPopover.toggle()
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "line.3.horizontal")
                            .font(.system(size: 12, weight: .medium))
                        Text(lang.t("Chats", "Chats"))
                            .font(.system(size: 12.5, weight: .medium))
                        let attn = store.attentionTickets.count
                        if attn > 0 {
                            Text("\(attn)")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 5)
                                .padding(.vertical, 1)
                                .background(ArgoPalette.warn)
                                .clipShape(Capsule())
                        }
                    }
                    .foregroundStyle(ArgoPalette.ink)
                    .padding(.horizontal, 11)
                    .padding(.vertical, 6)
                    .background(ArgoPalette.soft)
                    .clipShape(Capsule())
                }
                .buttonStyle(.plain)
                .popover(isPresented: $showChatsPopover, arrowEdge: .bottom) {
                    chatsDrawerPopover
                }

                Spacer()

                // Center Agent Identity (Muse style)
                HStack(spacing: 7) {
                    ZStack {
                        Circle()
                            .fill(ArgoPalette.accentBg)
                            .frame(width: 26, height: 26)
                        Image(systemName: "sparkles")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(ArgoPalette.accent)
                    }
                    VStack(alignment: .leading, spacing: 0) {
                        Text("Argo")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(ArgoPalette.ink)
                        Text(lang.t("槽位 \(store.workerSlotsUsed)/\(store.superagentPolicy.maxConcurrency) · \(store.superagentPolicy.acceptMode.uppercased())", "Slots \(store.workerSlotsUsed)/\(store.superagentPolicy.maxConcurrency) · \(store.superagentPolicy.acceptMode.uppercased())"))
                            .font(.system(size: 10))
                            .foregroundStyle(ArgoPalette.muted)
                    }
                }

                Spacer()

                // Quiet right menu: Policy + New Mission
                Menu {
                    Button(lang.t("新建任务会话", "New Super-Agent Mission")) {
                        store.selectedTicketId = nil
                        store.selectedArtifactPath = nil
                        store.selectedArtifactContent = nil
                    }
                    Divider()
                    Section(lang.t("Router 接管策略", "Router Accept Policy")) {
                        ForEach(["auto", "observe", "off"], id: \.self) { m in
                            Button {
                                Task { await store.setSuperagentAcceptMode(m) }
                            } label: {
                                HStack {
                                    Text(m.uppercased())
                                    if store.superagentPolicy.acceptMode == m {
                                        Image(systemName: "checkmark")
                                    }
                                }
                            }
                        }
                    }
                    if !showCanvas && selectedTicket != nil {
                        Divider()
                        Button(lang.t("展开右侧产物画布", "Show Artifact Canvas")) {
                            showCanvas = true
                        }
                    }
                } label: {
                    Image(systemName: "slider.horizontal.3")
                        .font(.system(size: 13.5))
                        .foregroundStyle(ArgoPalette.secondary)
                        .frame(width: 30, height: 30)
                        .background(ArgoPalette.soft)
                        .clipShape(Circle())
                }
                .menuStyle(.borderlessButton)
                .frame(width: 30)
            }
            .padding(.horizontal, 14)
            .frame(height: 50)
            .background(ArgoPalette.paper)

            Divider().overlay(ArgoPalette.line)

            // Message & Deliverable Stream
            if let ticket = selectedTicket {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        // User Goal Bubble
                        HStack {
                            Spacer(minLength: 36)
                            Text(ticket.prompt)
                                .font(.system(size: 13.5))
                                .foregroundStyle(ArgoPalette.ink)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 10)
                                .background(ArgoPalette.soft)
                                .clipShape(RoundedRectangle(cornerRadius: 16))
                                .textSelection(.enabled)
                        }

                        // Quiet Collapsible Execution Pill (replaces 41 loud raw boxes!)
                        if !ticket.toolSteps.isEmpty || !ticket.planItems.isEmpty || ticket.stage == "working" {
                            executionTracePill(ticket)
                        }

                        // Muse-style Inline Rich Summary + Deliverable Document Card
                        if !ticket.responseText.isEmpty {
                            VStack(alignment: .leading, spacing: 0) {
                                RichMarkdownView(text: ticket.responseText, compact: true)
                                    .padding(16)

                                // Attached Output Files Footer (Muse style: white badge + filename)
                                let outputs = ticket.artifacts.filter(\.isOutput)
                                if !outputs.isEmpty {
                                    Divider().overlay(ArgoPalette.line)
                                    VStack(spacing: 0) {
                                        ForEach(outputs) { art in
                                            let isOpened = showCanvas && store.selectedArtifactPath == art.path
                                            Button {
                                                showCanvas = true
                                                canvasMode = 0
                                                Task { await openArtifact(ticket: ticket, art: art) }
                                            } label: {
                                                HStack(spacing: 11) {
                                                    artifactExtBadge(art.ext)
                                                    VStack(alignment: .leading, spacing: 1) {
                                                        Text(art.name)
                                                            .font(.system(size: 13, weight: .semibold))
                                                            .foregroundStyle(ArgoPalette.ink)
                                                            .lineLimit(1)
                                                        Text("\(art.ext.isEmpty ? "FILE" : art.ext.uppercased()) · \(formatBytes(art.sizeBytes))")
                                                            .font(.system(size: 11))
                                                            .foregroundStyle(ArgoPalette.muted)
                                                    }
                                                    Spacer()
                                                    Image(systemName: isOpened ? "eye.fill" : "chevron.right")
                                                        .font(.system(size: 11))
                                                        .foregroundStyle(isOpened ? ArgoPalette.accent : ArgoPalette.muted)
                                                }
                                                .padding(.horizontal, 14)
                                                .padding(.vertical, 10)
                                                .background(isOpened ? ArgoPalette.accentBg.opacity(0.6) : Color.clear)
                                                .contentShape(Rectangle())
                                            }
                                            .buttonStyle(.plain)
                                            if art.id != outputs.last?.id {
                                                Divider().overlay(ArgoPalette.line).padding(.leading, 56)
                                            }
                                        }
                                    }
                                }
                            }
                            .background(ArgoPalette.surface)
                            .overlay(RoundedRectangle(cornerRadius: 16).stroke(ArgoPalette.line, lineWidth: 1))
                            .clipShape(RoundedRectangle(cornerRadius: 16))
                        }

                        if let err = ticket.errorDetail, !err.isEmpty {
                            Text(err)
                                .font(.system(size: 12.5))
                                .foregroundStyle(.red)
                                .padding(12)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(Color.red.opacity(0.08))
                                .clipShape(RoundedRectangle(cornerRadius: 12))
                        }

                        // Muse-style Stacked Quick Action Pills (Approve / Stop / Convert to Work Item)
                        VStack(alignment: .leading, spacing: 7) {
                            if ticket.stage == "working" {
                                museActionPill(lang.t("停止当前 Worker 执行", "Stop Worker"), icon: "stop.circle", tint: .red) {
                                    Task { await store.stopSuperagentTicket(ticketId: ticket.id) }
                                }
                            } else if ticket.stage == "awaiting_review" {
                                museActionPill(lang.t("签收完成本次交付", "Approve & Complete"), icon: "checkmark.circle", tint: ArgoPalette.good) {
                                    Task { await store.approveSuperagentTicket(ticketId: ticket.id) }
                                }
                            }
                            if !ticket.responseText.isEmpty {
                                museActionPill(lang.t("转为正式协作事项", "Turn into Work Item"), icon: "arrow.up.right.square", tint: ArgoPalette.ink) {
                                    onConvertToWork(store.makeWorkDraftPrefill(from: ticket))
                                }
                            }
                        }
                        .padding(.top, 2)
                    }
                    .padding(16)
                }
            } else {
                emptyHero
            }

            // Bottom Floating Pill Composer (Exact Muse `+ Message` style)
            HStack(spacing: 10) {
                Button {
                    store.selectedTicketId = nil
                    store.selectedArtifactPath = nil
                    store.selectedArtifactContent = nil
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(ArgoPalette.secondary)
                        .frame(width: 28, height: 28)
                }
                .buttonStyle(.plain)
                .help(lang.t("新建任务", "New mission"))

                TextField(
                    selectedTicket == nil
                        ? lang.t("下达目标给 Super-Agent…", "Message Argo Super-Agent…")
                        : lang.t("继续追问或补充要求…", "Message…"),
                    text: $composerText
                )
                .textFieldStyle(.plain)
                .font(.system(size: 13.5))
                .onSubmit { submitComposer() }

                Button {
                    submitComposer()
                } label: {
                    Image(systemName: "arrow.up")
                        .font(.system(size: 12.5, weight: .bold))
                        .foregroundStyle(.white)
                        .frame(width: 28, height: 28)
                        .background(composerText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? ArgoPalette.muted.opacity(0.4) : ArgoPalette.accent)
                        .clipShape(Circle())
                }
                .buttonStyle(.plain)
                .disabled(composerText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(ArgoPalette.surface)
            .overlay(Capsule().stroke(ArgoPalette.border, lineWidth: 1))
            .clipShape(Capsule())
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .background(ArgoPalette.paper)
        }
    }

    // =========================================================================
    // MARK: - Right Pane: Muse-grade Document & Artifact Canvas
    // =========================================================================

    private func rightDocumentCanvas(_ ticket: SuperAgentTicket) -> some View {
        let activeArt = ticket.artifacts.first(where: { $0.path == store.selectedArtifactPath })
            ?? preferredArtifact(for: ticket)
        let ext = activeArt?.ext.lowercased() ?? "md"
        let isHtml = ext == "html" || ext == "htm"
        let isCsv = ext == "csv"
        let isEditable = !(activeArt?.path.hasPrefix("docs/") ?? true)

        return VStack(spacing: 0) {
            // Muse 48pt Single-Row Document Toolbar
            HStack(spacing: 12) {
                // Fullscreen / Split toggle icon (exact Muse top-left icon)
                Button {
                    withAnimation(.easeInOut(duration: 0.16)) {
                        canvasFullscreen.toggle()
                    }
                } label: {
                    Image(systemName: canvasFullscreen ? "sidebar.left" : "arrow.up.left.and.arrow.down.right")
                        .font(.system(size: 13))
                        .foregroundStyle(ArgoPalette.secondary)
                        .frame(width: 28, height: 28)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help(canvasFullscreen ? lang.t("恢复分栏", "Show chat") : lang.t("全屏阅读", "Expand document"))

                // Artifact Selector Dropdown (filename.md)
                Menu {
                    let outputs = ticket.artifacts.filter(\.isOutput)
                    let refs = ticket.artifacts.filter { !$0.isOutput }
                    if !outputs.isEmpty {
                        Section(lang.t("生成产物 (output/)", "Outputs")) {
                            ForEach(outputs) { art in
                                Button {
                                    canvasMode = 0
                                    Task { await openArtifact(ticket: ticket, art: art) }
                                } label: {
                                    Text(art.name)
                                }
                            }
                        }
                    }
                    if !refs.isEmpty {
                        Section(lang.t("参考资料", "Reference Docs")) {
                            ForEach(refs) { art in
                                Button {
                                    canvasMode = 0
                                    Task { await openArtifact(ticket: ticket, art: art) }
                                } label: {
                                    Text(art.name)
                                }
                            }
                        }
                    }
                } label: {
                    HStack(spacing: 5) {
                        Text(activeArt?.name ?? lang.t("工作区产物", "Workspace"))
                            .font(.system(size: 13.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.ink)
                            .lineLimit(1)
                        Image(systemName: "chevron.down")
                            .font(.system(size: 9.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.muted)
                    }
                }
                .menuStyle(.borderlessButton)
                .fixedSize()

                Spacer()

                // Center Muse-style View/Format Strip
                HStack(spacing: 2) {
                    toolbarModeBtn(0, lang.t("预览", "Preview"))
                    if isEditable {
                        toolbarModeBtn(1, isHtml ? lang.t("源码", "Source") : lang.t("编辑", "Edit"))
                    }
                    toolbarModeBtn(2, lang.t("授权", "Mandate"))
                }
                .padding(3)
                .background(ArgoPalette.soft)
                .clipShape(RoundedRectangle(cornerRadius: 8))

                Spacer()

                // Right Actions: ··· | Save pill | ×
                if let toast = saveToast {
                    Text(toast)
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(ArgoPalette.good)
                }

                Menu {
                    if let content = store.selectedArtifactContent {
                        Button(lang.t("复制全文", "Copy content")) {
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString(content, forType: .string)
                        }
                    }
                    if let ws = ticket.workspacePath {
                        Button(lang.t("在 Finder 中打开工作区", "Reveal in Finder")) {
                            NSWorkspace.shared.open(URL(fileURLWithPath: ws))
                        }
                    }
                    Divider()
                    Text(store.dshState.label(lang))
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.system(size: 13.5))
                        .foregroundStyle(ArgoPalette.secondary)
                        .frame(width: 28, height: 28)
                }
                .menuStyle(.borderlessButton)
                .frame(width: 28)

                if canvasMode == 1 && isEditable, let art = activeArt {
                    Button {
                        Task {
                            do {
                                try await store.saveTicketArtifact(ticket: ticket, relPath: art.path, content: editingText)
                                isDirty = false
                                saveToast = lang.t("已保存", "Saved")
                                try? await Task.sleep(for: .seconds(1.8))
                                saveToast = nil
                            } catch {
                                saveToast = error.localizedDescription
                            }
                        }
                    } label: {
                        Text(lang.t("Save", "Save"))
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.paper)
                            .padding(.horizontal, 13)
                            .padding(.vertical, 5)
                            .background(ArgoPalette.ink)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }

                Button {
                    withAnimation(.easeInOut(duration: 0.16)) {
                        if canvasFullscreen {
                            canvasFullscreen = false
                        } else {
                            showCanvas = false
                        }
                    }
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(ArgoPalette.secondary)
                        .frame(width: 26, height: 26)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 18)
            .frame(height: 50)
            .background(ArgoPalette.paper)

            Divider().overlay(ArgoPalette.line)

            // Main Canvas Body
            if canvasMode == 2 {
                mandateInspector(ticket)
            } else if canvasMode == 1 {
                // Clean distraction-free Markdown/Source Editor
                VStack(spacing: 0) {
                    TextEditor(text: $editingText)
                        .font(.system(size: 13.5, design: .monospaced))
                        .scrollContentBackground(.hidden)
                        .padding(.horizontal, 36)
                        .padding(.vertical, 24)
                        .frame(maxWidth: 820)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .onChange(of: editingText) { _, _ in isDirty = true }
                }
                .background(ArgoPalette.paper)
            } else if let content = store.selectedArtifactContent {
                if isHtml {
                    HtmlArtifactWebView(html: content)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if isCsv {
                    ScrollView {
                        CsvTableView(csvText: content)
                            .padding(.horizontal, 36)
                            .padding(.vertical, 28)
                    }
                    .background(ArgoPalette.paper)
                } else {
                    ScrollView {
                        RichMarkdownView(text: content, compact: false)
                            .frame(maxWidth: 740, alignment: .leading)
                            .padding(.horizontal, 44)
                            .padding(.vertical, 32)
                            .frame(maxWidth: .infinity)
                    }
                    .background(ArgoPalette.paper)
                }
            } else {
                VStack(spacing: 10) {
                    Image(systemName: "doc.richtext")
                        .font(.system(size: 30))
                        .foregroundStyle(ArgoPalette.muted.opacity(0.6))
                    Text(lang.t("Worker 生成的报告、表格或交互页面将在此实时呈现", "Generated reports, tables, and HTML apps render live here"))
                        .font(.system(size: 13))
                        .foregroundStyle(ArgoPalette.muted)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(ArgoPalette.paper)
            }
        }
    }

    // =========================================================================
    // MARK: - Subviews & Helpers
    // =========================================================================

    private func executionTracePill(_ ticket: SuperAgentTicket) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Button {
                withAnimation(.easeInOut(duration: 0.15)) {
                    showToolSteps.toggle()
                }
            } label: {
                HStack(spacing: 8) {
                    if ticket.stage == "working" {
                        ProgressView().controlSize(.mini)
                    } else {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.system(size: 12))
                            .foregroundStyle(ArgoPalette.good)
                    }
                    Text(
                        ticket.stage == "working"
                            ? lang.t("Worker 执行中 · 已调用 \(ticket.toolSteps.count) 步工具", "Working · \(ticket.toolSteps.count) tool steps")
                            : lang.t("已完成 \(ticket.toolSteps.count) 步执行 · 产出 \(ticket.artifacts.filter(\.isOutput).count) 个文件", "Completed \(ticket.toolSteps.count) steps · \(ticket.artifacts.filter(\.isOutput).count) outputs")
                    )
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(ArgoPalette.secondary)
                    Spacer()
                    Image(systemName: showToolSteps ? "chevron.up" : "chevron.down")
                        .font(.system(size: 10.5))
                        .foregroundStyle(ArgoPalette.muted)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(ArgoPalette.soft)
                .clipShape(RoundedRectangle(cornerRadius: 10))
            }
            .buttonStyle(.plain)

            if showToolSteps {
                VStack(alignment: .leading, spacing: 6) {
                    if !ticket.planItems.isEmpty {
                        ForEach(ticket.planItems) { item in
                            HStack(spacing: 6) {
                                Image(systemName: item.status == "completed" || item.status == "done" ? "checkmark.circle.fill" : "circle")
                                    .font(.system(size: 11))
                                    .foregroundStyle(item.status == "completed" || item.status == "done" ? ArgoPalette.good : ArgoPalette.muted)
                                Text(item.content)
                                    .font(.system(size: 12))
                                    .foregroundStyle(ArgoPalette.ink)
                            }
                        }
                        Divider().overlay(ArgoPalette.line).padding(.vertical, 2)
                    }
                    ForEach(ticket.toolSteps) { step in
                        HStack(spacing: 8) {
                            Circle()
                                .fill(step.status == "completed" ? ArgoPalette.good : (step.status == "denied" ? Color.red : ArgoPalette.warn))
                                .frame(width: 6, height: 6)
                            Text(step.displayLabel(lang))
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(step.status == "denied" ? Color.red : ArgoPalette.ink)
                            Spacer()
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

    private var chatsDrawerPopover: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text(lang.t("Super-Agent 会话", "Super-Agent Chats"))
                    .font(.system(size: 13, weight: .semibold))
                Spacer()
                Button(lang.t("+ 新建", "+ New")) {
                    store.selectedTicketId = nil
                    store.selectedArtifactPath = nil
                    store.selectedArtifactContent = nil
                    showChatsPopover = false
                }
                .buttonStyle(.plain)
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(ArgoPalette.accent)
            }
            .padding(12)

            HStack(spacing: 4) {
                drawerFilterPill("all", lang.t("全部", "All"))
                drawerFilterPill("attention", lang.t("待处理", "Attention"))
                drawerFilterPill("working", lang.t("执行中", "Working"))
                drawerFilterPill("ended", lang.t("已结束", "Ended"))
            }
            .padding(.horizontal, 12)
            .padding(.bottom, 10)

            Divider().overlay(ArgoPalette.line)

            ScrollView {
                VStack(spacing: 4) {
                    ForEach(filteredTickets) { tk in
                        let sel = tk.id == selectedTicket?.id
                        Button {
                            store.selectedTicketId = tk.id
                            showChatsPopover = false
                        } label: {
                            HStack(spacing: 8) {
                                Circle()
                                    .fill(tk.needsAttention ? ArgoPalette.warn : (tk.stage == "working" ? ArgoPalette.accent : ArgoPalette.good))
                                    .frame(width: 7, height: 7)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(tk.title)
                                        .font(.system(size: 12.5, weight: sel ? .semibold : .regular))
                                        .foregroundStyle(ArgoPalette.ink)
                                        .lineLimit(1)
                                    Text("\(tk.id) · \(tk.stageLabel(lang)) · \(tk.artifacts.filter(\.isOutput).count) 文件")
                                        .font(.system(size: 10.5))
                                        .foregroundStyle(ArgoPalette.muted)
                                }
                                Spacer()
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 8)
                            .background(sel ? ArgoPalette.accentBg : Color.clear)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(8)
            }
        }
        .frame(width: 300, height: 380)
    }

    private func mandateInspector(_ ticket: SuperAgentTicket) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(lang.t("Super-Agent 授权与追踪信息", "Super-Agent Mandate & Trace"))
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(ArgoPalette.ink)
                MuseTableView(
                    headers: [lang.t("字段", "Field"), lang.t("值", "Value")],
                    rows: [
                        [lang.t("Ticket 编号", "Ticket ID"), ticket.id],
                        [lang.t("当前阶段", "Stage"), ticket.stageLabel(lang)],
                        [lang.t("Worker 会话", "Worker Session"), ticket.argoSessionId],
                        [lang.t("DSH 指纹", "DSH Fingerprint"), ticket.dshFingerprint ?? "unverified"],
                        [lang.t("模型", "Model"), ticket.modelLabel ?? "-"],
                        [lang.t("策略版本", "Policy"), "v\(ticket.mandate.policyVersion) (\(ticket.mandate.acceptMode))"],
                        [lang.t("授权范围", "Mandate Scope"), ticket.mandate.scope],
                        [lang.t("工作区目录", "Workspace"), ticket.workspacePath ?? "-"]
                    ]
                )
            }
            .frame(maxWidth: 700, alignment: .leading)
            .padding(36)
            .frame(maxWidth: .infinity)
        }
        .background(ArgoPalette.paper)
    }

    private var emptyHero: some View {
        VStack(spacing: 14) {
            Spacer()
            ZStack {
                Circle()
                    .fill(ArgoPalette.accentBg)
                    .frame(width: 56, height: 56)
                Image(systemName: "sparkles")
                    .font(.system(size: 24))
                    .foregroundStyle(ArgoPalette.accent)
            }
            Text(lang.t("交给 Argo Super-Agent", "Delegate to Argo Super-Agent"))
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(ArgoPalette.ink)
            Text(lang.t("自主规划步骤、调用工具并在右侧实时产出可预览、可编辑的报告与页面。", "Plans autonomously, runs tools, and delivers live previewable artifacts on the right."))
                .font(.system(size: 13))
                .foregroundStyle(ArgoPalette.muted)
                .multilineTextAlignment(.center)
                .frame(maxWidth: 300)

            VStack(spacing: 8) {
                museActionPill(lang.t("整理当前项目本周进展并生成交互 HTML 看板", "Build project HTML progress dashboard"), icon: "sparkles", tint: ArgoPalette.ink) {
                    composerText = lang.t("整理当前项目本周进展，在 output/ 中生成带表格的 Markdown 风险周报和交互 HTML 看板。", "Summarize project progress and generate a Markdown report and interactive HTML dashboard in output/.")
                    submitComposer()
                }
                museActionPill(lang.t("核对排期与合同冲突并起草客户说明", "Audit schedule vs contract and draft client note"), icon: "doc.text", tint: ArgoPalette.ink) {
                    composerText = lang.t("梳理当前工作区中的待办与风险项，并在 output/ 中生成结构化进度说明。", "Review open tasks and risks in this workspace and write a structured status note in output/.")
                    submitComposer()
                }
            }
            .padding(.top, 8)
            Spacer()
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func artifactExtBadge(_ ext: String) -> some View {
        let label = ext.isEmpty ? "DOC" : ext.uppercased().prefix(4)
        let tint: Color = ext == "html" ? ArgoPalette.accent : (ext == "csv" ? ArgoPalette.good : ArgoPalette.ink)
        return Text(String(label))
            .font(.system(size: 9.5, weight: .bold, design: .rounded))
            .foregroundStyle(tint)
            .frame(width: 32, height: 34)
            .background(ArgoPalette.paper)
            .overlay(RoundedRectangle(cornerRadius: 7).stroke(ArgoPalette.border, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 7))
    }

    private func museActionPill(_ title: String, icon: String, tint: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 7) {
                Image(systemName: icon)
                    .font(.system(size: 12))
                    .foregroundStyle(tint)
                Text(title)
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(ArgoPalette.ink)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 9)
            .background(ArgoPalette.surface)
            .overlay(RoundedRectangle(cornerRadius: 11).stroke(ArgoPalette.border, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: 11))
        }
        .buttonStyle(.plain)
    }

    private func toolbarModeBtn(_ mode: Int, _ title: String) -> some View {
        let active = canvasMode == mode
        return Button {
            if mode == 1 {
                editingText = store.selectedArtifactContent ?? ""
                isDirty = false
            }
            canvasMode = mode
        } label: {
            Text(title)
                .font(.system(size: 11.5, weight: active ? .semibold : .regular))
                .foregroundStyle(active ? ArgoPalette.ink : ArgoPalette.muted)
                .padding(.horizontal, 10)
                .padding(.vertical, 4)
                .background(active ? ArgoPalette.paper : Color.clear)
                .clipShape(RoundedRectangle(cornerRadius: 6))
        }
        .buttonStyle(.plain)
    }

    private func drawerFilterPill(_ id: String, _ title: String) -> some View {
        let active = stageFilter == id
        return Button { stageFilter = id } label: {
            Text(title)
                .font(.system(size: 11, weight: active ? .semibold : .regular))
                .foregroundStyle(active ? ArgoPalette.accent : ArgoPalette.secondary)
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(active ? ArgoPalette.accentBg : Color.clear)
                .clipShape(Capsule())
        }
        .buttonStyle(.plain)
    }

    private func formatBytes(_ bytes: Int) -> String {
        if bytes < 1024 { return "\(bytes) B" }
        return String(format: "%.1f KB", Double(bytes) / 1024.0)
    }

    private func openArtifact(ticket: SuperAgentTicket, art: WorkspaceArtifact) async {
        await store.loadTicketArtifact(ticket: ticket, relPath: art.path)
        editingText = store.selectedArtifactContent ?? ""
        isDirty = false
    }

    private func submitComposer() {
        let q = composerText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        composerText = ""
        if let tk = selectedTicket {
            Task { await store.replyToSuperagentTicket(ticketId: tk.id, message: q) }
        } else {
            showCanvas = true
            Task { await store.launchSuperagentTicket(prompt: q) }
        }
    }
}

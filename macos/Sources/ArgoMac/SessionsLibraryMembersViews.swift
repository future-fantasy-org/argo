import AppKit
import SwiftUI
import UniformTypeIdentifiers
import ArgoCore

// MARK: - 4. Sessions View (会话)

struct SessionsView: View {
    @Bindable var store: ArgoStore
    @State private var tab: Int = 0
    @State private var followUp: String = ""
    @State private var attachedDocIds: [String] = []
    @FocusState private var inputFocused: Bool

    private var lang: AppLanguage { store.language }

    private var currentSession: PersonalSession? {
        store.spaceSessions.first(where: { $0.id == store.selectedSessionId }) ?? store.spaceSessions.first
    }

    private var myExecutionTasks: [(WorkItem, WorkTask)] {
        store.spaceWorks.flatMap { work in
            work.tasks.filter { $0.assigneeId == store.currentUserId }.map { (work, $0) }
        }
    }

    var body: some View {
        HStack(spacing: 0) {
            VStack(spacing: 0) {
                HStack(spacing: 6) {
                    segBtn(0, lang.t("个人问答", "Personal Q&A"))
                    segBtn(1, lang.t("任务执行", "Task runs"))
                }
                .padding(12)

                Rectangle().fill(ArgoPalette.line).frame(height: 1)

                ScrollView {
                    VStack(spacing: 4) {
                        if tab == 0 {
                            ForEach(store.spaceSessions) { session in
                                let selected = session.id == currentSession?.id
                                Button {
                                    store.selectedSessionId = session.id
                                } label: {
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(session.title)
                                            .font(.system(size: 13.5, weight: selected ? .semibold : .medium))
                                            .foregroundStyle(selected ? ArgoPalette.accent : ArgoPalette.ink)
                                            .lineLimit(1)
                                        Text("\(session.turns.count) \(lang.t("轮问答", "turns"))")
                                            .font(.system(size: 11.5))
                                            .foregroundStyle(ArgoPalette.muted)
                                    }
                                    .padding(11)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .argoHover(cornerRadius: 10, active: selected)
                                }
                                .buttonStyle(.plain)
                            }
                        } else {
                            ForEach(myExecutionTasks, id: \.1.id) { work, task in
                                Button {
                                    store.selectedWorkId = work.id
                                    store.selectedTaskId = task.id
                                    store.selectedDestination = .work
                                } label: {
                                    VStack(alignment: .leading, spacing: 5) {
                                        HStack {
                                            ArgoTagPill(text: task.sessionId)
                                            Spacer()
                                            Text(task.stage.label(lang)).font(.system(size: 11.5)).foregroundStyle(ArgoPalette.secondary)
                                        }
                                        Text("\(work.id) · \(task.id) \(task.title)")
                                            .font(.system(size: 13, weight: .semibold))
                                            .foregroundStyle(ArgoPalette.ink)
                                        if let latest = task.latestVersion {
                                            Text("v\(latest.version) · \(latest.traceId)")
                                                .font(.system(size: 11, design: .monospaced))
                                                .foregroundStyle(ArgoPalette.muted)
                                        }
                                    }
                                    .padding(11)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .argoHover(cornerRadius: 10)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    .padding(10)
                }
            }
            .frame(width: 268)
            .background(ArgoPalette.surface)

            Rectangle().fill(ArgoPalette.line).frame(width: 1)

            // Right: Airy White Q&A Stream + Floating Composer
            VStack(spacing: 0) {
                if let session = currentSession {
                    ScrollView {
                        LazyVStack(spacing: 22) {
                            ForEach(session.turns) { turn in
                                VStack(spacing: 14) {
                                    // User question bubble (right-aligned)
                                    HStack(alignment: .top, spacing: 10) {
                                        Spacer(minLength: 90)
                                        Text(turn.question)
                                            .font(.system(size: 14))
                                            .foregroundStyle(ArgoPalette.ink)
                                            .lineSpacing(4)
                                            .padding(.horizontal, 15)
                                            .padding(.vertical, 11)
                                            .background(ArgoPalette.bubbleMine)
                                            .clipShape(ArgoBubbleShape(isMine: true))
                                        ArgoAvatar(id: store.currentUser.id, name: store.currentUser.name, size: 34)
                                    }

                                    // Argo answer (left-aligned editorial)
                                    HStack(alignment: .top, spacing: 12) {
                                        ArgoAvatar(id: "argo", name: "Argo", size: 34)
                                        VStack(alignment: .leading, spacing: 6) {
                                            HStack(spacing: 6) {
                                                Text("Argo")
                                                    .font(.system(size: 13.5, weight: .semibold))
                                                    .foregroundStyle(ArgoPalette.ink)
                                                Text("AI")
                                                    .font(.system(size: 10, weight: .bold))
                                                    .foregroundStyle(ArgoPalette.accent)
                                                    .padding(.horizontal, 5)
                                                    .padding(.vertical, 1)
                                                    .background(ArgoPalette.accentBg)
                                                    .clipShape(RoundedRectangle(cornerRadius: 4))
                                            }
                                            Text(turn.answer)
                                                .font(.system(size: 14))
                                                .foregroundStyle(ArgoPalette.ink)
                                                .lineSpacing(5)
                                                .textSelection(.enabled)
                                        }
                                        Spacer(minLength: 40)
                                    }
                                }
                            }
                        }
                        .padding(.horizontal, 28)
                        .padding(.vertical, 24)
                        .frame(maxWidth: 840)
                        .frame(maxWidth: .infinity)
                    }
                    .background(ArgoPalette.paper)
                } else {
                    VStack(spacing: 10) {
                        ArgoLogoMark(size: 36)
                        Text(lang.t("开始新的个人问答", "Start a personal session"))
                            .font(.system(size: 15.5, weight: .semibold))
                            .foregroundStyle(ArgoPalette.ink)
                        Text(lang.t("个人问答仅保存在本人当前空间，不会自动建任务。", "Personal Q&A stays private and never creates tasks."))
                            .font(.system(size: 13))
                            .foregroundStyle(ArgoPalette.muted)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(ArgoPalette.paper)
                }

                // Elevated Floating Composer Card
                VStack(alignment: .leading, spacing: 8) {
                    ZStack(alignment: .topLeading) {
                        TextEditor(text: $followUp)
                            .font(.system(size: 14))
                            .foregroundStyle(ArgoPalette.ink)
                            .focused($inputFocused)
                            .scrollContentBackground(.hidden)
                            .frame(minHeight: 44, maxHeight: 100)

                        if followUp.isEmpty {
                            Text(lang.t("继续向 Argo 提问…", "Ask Argo a follow-up…"))
                                .font(.system(size: 14))
                                .foregroundStyle(ArgoPalette.muted)
                                .padding(.top, 2)
                                .padding(.leading, 5)
                                .allowsHitTesting(false)
                        }
                    }

                    HStack(spacing: 6) {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(spacing: 6) {
                                ForEach(store.spaceDocs.filter { $0.canRead(userId: store.currentUserId) }) { doc in
                                    let selected = attachedDocIds.contains(doc.id)
                                    Button {
                                        if selected { attachedDocIds.removeAll { $0 == doc.id } }
                                        else { attachedDocIds.append(doc.id) }
                                    } label: {
                                        HStack(spacing: 4) {
                                            Image(systemName: selected ? "checkmark.circle.fill" : "paperclip")
                                            Text("\(doc.name) v\(doc.version)")
                                        }
                                        .font(.system(size: 11.5, weight: selected ? .semibold : .regular))
                                        .foregroundStyle(selected ? ArgoPalette.accent : ArgoPalette.secondary)
                                        .padding(.horizontal, 9)
                                        .padding(.vertical, 5)
                                        .background(selected ? ArgoPalette.accentBg : ArgoPalette.soft)
                                        .clipShape(Capsule())
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }

                        if let sid = currentSession?.id, store.activeRunIds[sid] != nil {
                            Button {
                                Task { await store.cancelActiveRun(argoSessionId: sid) }
                            } label: {
                                Image(systemName: "stop.fill")
                                    .font(.system(size: 12, weight: .bold))
                                    .foregroundStyle(.white)
                                    .frame(width: 33, height: 33)
                                    .background(Color.red)
                                    .clipShape(RoundedRectangle(cornerRadius: 10))
                            }
                            .buttonStyle(.plain)
                        } else {
                            Button {
                                sendQuestion()
                            } label: {
                                Image(systemName: "arrow.up")
                                    .font(.system(size: 14, weight: .bold))
                                    .foregroundStyle(.white)
                                    .frame(width: 33, height: 33)
                                    .background(
                                        followUp.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                                            ? ArgoPalette.accent.opacity(0.4)
                                            : ArgoPalette.accent
                                    )
                                    .clipShape(RoundedRectangle(cornerRadius: 10))
                            }
                            .buttonStyle(.plain)
                            .keyboardShortcut(.return, modifiers: .command)
                            .disabled(followUp.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        }
                    }

                    if let sid = currentSession?.id,
                       (store.dshBindings[sid] != nil || store.liveToolStatus[sid] != nil) {
                        HStack(spacing: 10) {
                            if let binding = store.dshBindings[sid] {
                                Text("\(binding.dshFingerprint) · \(binding.resumeLabel(lang)) · \(binding.modelLabel)")
                                    .font(.system(size: 11))
                                    .foregroundStyle(ArgoPalette.muted)
                                if let used = binding.contextUsed, let size = binding.contextSize, size > 0 {
                                    Text(lang.t("上下文 \(used)/\(size)", "Context \(used)/\(size)"))
                                        .font(.system(size: 11))
                                        .foregroundStyle(ArgoPalette.muted)
                                }
                            }
                            if let tool = store.liveToolStatus[sid] {
                                Text(tool)
                                    .font(.system(size: 11, weight: .medium))
                                    .foregroundStyle(ArgoPalette.accent)
                            }
                            Spacer()
                        }
                        .padding(.top, 4)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.top, 12)
                .padding(.bottom, 10)
                .background(ArgoPalette.paper)
                .overlay(
                    RoundedRectangle(cornerRadius: 15)
                        .stroke(inputFocused ? ArgoPalette.accentFocus : ArgoPalette.border, lineWidth: inputFocused ? 1.5 : 1)
                )
                .clipShape(RoundedRectangle(cornerRadius: 15))
                .shadow(
                    color: inputFocused ? ArgoPalette.accent.opacity(0.12) : ArgoPalette.cardShadow,
                    radius: inputFocused ? 12 : 10,
                    y: 3
                )
                .padding(.horizontal, 28)
                .padding(.top, 8)
                .padding(.bottom, 18)
                .frame(maxWidth: 840)
                .frame(maxWidth: .infinity)
                .background(ArgoPalette.paper)
            }
        }
    }

    private func segBtn(_ idx: Int, _ title: String) -> some View {
        let active = tab == idx
        return Button { tab = idx } label: {
            Text(title)
                .font(.system(size: 12.5, weight: active ? .semibold : .medium))
                .foregroundStyle(active ? ArgoPalette.accent : ArgoPalette.secondary)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 7)
                .background(active ? ArgoPalette.accentBg : ArgoPalette.paper)
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(active ? ArgoPalette.accent.opacity(0.3) : ArgoPalette.line, lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: 8))
        }
        .buttonStyle(.plain)
    }

    private func sendQuestion() {
        let q = followUp.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        let docs = attachedDocIds
        let sid = currentSession?.id
        followUp = ""
        Task {
            _ = await store.askAssistantLive(question: q, fileIds: docs, sessionId: sid)
        }
    }
}

// MARK: - 5. Library View (资料库)

struct LibraryView: View {
    @Bindable var store: ArgoStore
    @State private var importError: String?
    @State private var libraryCategory: String = "Documents"
    @State private var selectedSystemFile: String? = nil

    private let categories = ["Spaces", "Documents", "Images", "Videos", "Podcasts", "System files"]

    private var lang: AppLanguage { store.language }

    private var currentDoc: LibraryDoc? {
        store.spaceDocs.first(where: { $0.id == store.selectedDocId }) ?? store.spaceDocs.first
    }

    var body: some View {
        HStack(spacing: 0) {
            VStack(spacing: 0) {
                HStack {
                    Text(lang.t("资料库 (\(store.spaceDocs.count))", "Library (\(store.spaceDocs.count))"))
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(ArgoPalette.ink)
                    Spacer()
                    Button {
                        importViaOpenPanel()
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "square.and.arrow.down")
                            Text(lang.t("导入", "Import"))
                        }
                    }
                    .buttonStyle(ArgoSecondaryButtonStyle())
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 12)

                Rectangle().fill(ArgoPalette.line).frame(height: 1)

                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(categories, id: \.self) { cat in
                            let active = libraryCategory == cat
                            Button { libraryCategory = cat } label: {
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
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                }

                Rectangle().fill(ArgoPalette.line).frame(height: 1)

                ScrollView {
                    VStack(spacing: 6) {
                        if libraryCategory == "Spaces" {
                            ForEach(store.spaces) { sp in
                                Button {
                                    store.switchSpace(to: sp.id)
                                } label: {
                                    HStack(spacing: 10) {
                                        Image(systemName: "square.grid.2x2")
                                            .foregroundStyle(sp.id == store.activeSpaceId ? ArgoPalette.accent : ArgoPalette.muted)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(sp.name)
                                                .font(.system(size: 13, weight: .semibold))
                                                .foregroundStyle(ArgoPalette.ink)
                                            Text(sp.orgName)
                                                .font(.system(size: 11))
                                                .foregroundStyle(ArgoPalette.muted)
                                        }
                                        Spacer()
                                    }
                                    .padding(10)
                                    .background(sp.id == store.activeSpaceId ? ArgoPalette.accentBg : ArgoPalette.paper)
                                    .clipShape(RoundedRectangle(cornerRadius: 8))
                                }
                                .buttonStyle(.plain)
                            }
                        } else if libraryCategory == "System files" {
                            ForEach(["SOUL.md", "MEMORY.md"], id: \.self) { sysName in
                                let sel = selectedSystemFile == sysName
                                Button {
                                    selectedSystemFile = sysName
                                } label: {
                                    HStack(spacing: 10) {
                                        Image(systemName: sysName == "SOUL.md" ? "heart.text.square" : "brain.head.profile")
                                            .foregroundStyle(sel ? ArgoPalette.accent : ArgoPalette.secondary)
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(sysName)
                                                .font(.system(size: 13, weight: .semibold))
                                                .foregroundStyle(ArgoPalette.ink)
                                            Text(sysName == "SOUL.md" ? lang.t("助手原则与边界配置", "Assistant principles & soul") : lang.t("持久化记忆上下文", "Persistent memory context"))
                                                .font(.system(size: 11))
                                                .foregroundStyle(ArgoPalette.muted)
                                        }
                                        Spacer()
                                    }
                                    .padding(10)
                                    .background(sel ? ArgoPalette.accentBg : ArgoPalette.paper)
                                    .clipShape(RoundedRectangle(cornerRadius: 8))
                                }
                                .buttonStyle(.plain)
                            }
                        } else if libraryCategory == "Images" || libraryCategory == "Videos" || libraryCategory == "Podcasts" {
                            Text(lang.t("当前空间暂无已收录的 \(libraryCategory) 资料。", "No \(libraryCategory.lowercased()) items in this space yet."))
                                .font(.system(size: 12.5))
                                .foregroundStyle(ArgoPalette.muted)
                                .padding(.top, 28)
                        } else {
                        ForEach(store.spaceDocs) { doc in
                            let selected = doc.id == currentDoc?.id
                            Button {
                                store.selectedDocId = doc.id
                            } label: {
                                HStack(spacing: 10) {
                                    ZStack {
                                        RoundedRectangle(cornerRadius: 8)
                                            .fill(ArgoPalette.accentBg)
                                            .frame(width: 34, height: 34)
                                        Image(systemName: doc.kind.symbolName)
                                            .font(.system(size: 14))
                                            .foregroundStyle(ArgoPalette.accent)
                                    }
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(doc.name)
                                            .font(.system(size: 13.5, weight: selected ? .semibold : .medium))
                                            .foregroundStyle(selected ? ArgoPalette.accent : ArgoPalette.ink)
                                            .lineLimit(1)
                                        Text("v\(doc.version) · \(doc.sizeLabel) · \(store.personName(doc.ownerId))")
                                            .font(.system(size: 11.5))
                                            .foregroundStyle(ArgoPalette.muted)
                                    }
                                    Spacer()
                                }
                                .padding(10)
                                .background(selected ? ArgoPalette.accentBg : ArgoPalette.paper)
                                .overlay(RoundedRectangle(cornerRadius: 10).stroke(selected ? ArgoPalette.accent.opacity(0.35) : ArgoPalette.line, lineWidth: 1))
                                .clipShape(RoundedRectangle(cornerRadius: 10))
                            }
                            .buttonStyle(.plain)
                        }
                        }
                    }
                    .padding(10)
                }
            }
            .frame(width: 286)
            .background(ArgoPalette.surface)

            Rectangle().fill(ArgoPalette.line).frame(width: 1)

            if libraryCategory == "System files", let sysFile = selectedSystemFile ?? "SOUL.md" as String? {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        HStack {
                            Text(sysFile)
                                .font(.system(size: 20, weight: .bold))
                                .foregroundStyle(ArgoPalette.ink)
                            ArgoTagPill(text: "SYSTEM")
                            Spacer()
                        }
                        RichMarkdownView(
                            text: sysFile == "SOUL.md" ? store.agentProfile.soul.content : store.agentProfile.memory.content,
                            compact: false
                        )
                    }
                    .padding(24)
                }
                .background(ArgoPalette.paper)
            } else if let doc = currentDoc {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack(spacing: 8) {
                                    Text(doc.name)
                                        .font(.system(size: 20, weight: .bold))
                                        .foregroundStyle(ArgoPalette.ink)
                                    ArgoTagPill(text: "v\(doc.version)")
                                }
                                Text("\(lang.t("负责人", "Owner")): \(store.personName(doc.ownerId)) · \(doc.sizeLabel)")
                                    .font(.system(size: 12.5))
                                    .foregroundStyle(ArgoPalette.muted)
                            }
                            Spacer()
                        }

                        if let importError {
                            Text(importError)
                                .font(.system(size: 13))
                                .foregroundStyle(ArgoPalette.bad)
                        }

                        if doc.canRead(userId: store.currentUserId) {
                            Text(doc.body)
                                .font(.system(size: 14))
                                .foregroundStyle(ArgoPalette.ink)
                                .lineSpacing(6)
                                .textSelection(.enabled)
                                .padding(20)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(ArgoPalette.paper)
                                .overlay(RoundedRectangle(cornerRadius: 14).stroke(ArgoPalette.line, lineWidth: 1))
                                .clipShape(RoundedRectangle(cornerRadius: 14))
                                .shadow(color: ArgoPalette.cardShadow, radius: 12, y: 4)
                        } else {
                            VStack(spacing: 8) {
                                Image(systemName: "lock.fill").font(.title).foregroundStyle(ArgoPalette.muted)
                                Text(lang.t("无权查看正文", "Access restricted")).font(.headline)
                            }
                            .frame(maxWidth: .infinity, minHeight: 200)
                        }
                    }
                    .padding(28)
                }
                .background(ArgoPalette.surface)
            } else {
                VStack(spacing: 10) {
                    Image(systemName: "folder").font(.system(size: 32)).foregroundStyle(ArgoPalette.muted)
                    Text(lang.t("资料库为空", "Library is empty")).font(.headline)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(ArgoPalette.surface)
            }
        }
    }

    private func importViaOpenPanel() {
        importError = nil
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        panel.allowedContentTypes = [.plainText, .json, .commaSeparatedText, .utf8PlainText]
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            Task { @MainActor in
                do {
                    let body = try String(contentsOf: url, encoding: .utf8)
                    _ = try store.importLocalText(name: url.lastPathComponent, body: body)
                } catch {
                    importError = lang.t("导入失败：请确认文件为 64 KB 以内的 UTF-8 文本。", "Import failed: ensure the file is UTF-8 text under 64 KB.")
                }
            }
        }
    }
}

// MARK: - 6. Members View (成员)

struct MembersView: View {
    @Bindable var store: ArgoStore
    private var lang: AppLanguage { store.language }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("\(store.activeSpace.name) · \(store.spaceMembers.count)\(lang.t(" 人", " members"))")
                            .font(.system(size: 22, weight: .bold))
                            .foregroundStyle(ArgoPalette.ink)
                        Text(store.activeSpace.orgName)
                            .font(.system(size: 13.5))
                            .foregroundStyle(ArgoPalette.muted)
                    }
                    Spacer()
                }

                LazyVGrid(columns: [GridItem(.adaptive(minimum: 270), spacing: 16)], spacing: 16) {
                    ForEach(store.spaceMembers) { member in
                        VStack(alignment: .leading, spacing: 14) {
                            HStack(spacing: 12) {
                                ArgoAvatar(id: member.id, name: member.name, size: 44)
                                VStack(alignment: .leading, spacing: 3) {
                                    HStack(spacing: 6) {
                                        Text(member.name)
                                            .font(.system(size: 15, weight: .semibold))
                                            .foregroundStyle(ArgoPalette.ink)
                                        if member.id == store.currentUserId {
                                            ArgoStatusBadge(text: lang.t("我", "You"), color: ArgoPalette.accent, systemImage: "person.fill")
                                        }
                                    }
                                    Text("\(member.role(lang)) · \(member.team(lang))")
                                        .font(.system(size: 12.5))
                                        .foregroundStyle(ArgoPalette.muted)
                                }
                                Spacer()
                            }

                            HStack {
                                if member.id == store.activeSpace.adminId {
                                    ArgoTagPill(text: lang.t("空间管理员", "Space admin"))
                                }
                                Spacer()
                                if member.id != store.currentUserId {
                                    Button(lang.t("切换身份演示", "Switch persona")) {
                                        store.switchUser(to: member.id)
                                    }
                                    .buttonStyle(ArgoSecondaryButtonStyle())
                                }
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
}

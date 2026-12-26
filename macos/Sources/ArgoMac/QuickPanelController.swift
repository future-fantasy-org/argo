import AppKit
import SwiftUI
import ArgoCore

@MainActor
final class QuickPanelController {
    private var panel: NSPanel?
    private let store: ArgoStore
    private let onOpenMainWindow: (NavDestination, String?) -> Void

    init(store: ArgoStore, onOpenMainWindow: @escaping (NavDestination, String?) -> Void) {
        self.store = store
        self.onOpenMainWindow = onOpenMainWindow
    }

    func toggle() {
        if let panel, panel.isVisible {
            panel.orderOut(nil)
            return
        }
        show()
    }

    func show() {
        if panel == nil {
            let panel = NSPanel(
                contentRect: NSRect(x: 0, y: 0, width: 540, height: 350),
                styleMask: [.titled, .closable, .fullSizeContentView, .utilityWindow],
                backing: .buffered,
                defer: false
            )
            panel.titleVisibility = .hidden
            panel.titlebarAppearsTransparent = true
            panel.isFloatingPanel = true
            panel.level = .floating
            panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
            panel.isMovableByWindowBackground = true
            panel.hidesOnDeactivate = false
            panel.standardWindowButton(.miniaturizeButton)?.isHidden = true
            panel.standardWindowButton(.zoomButton)?.isHidden = true

            let rootView = QuickPanelView(
                store: store,
                onDismiss: { [weak panel] in panel?.orderOut(nil) },
                onOpenWorkspace: { [weak self, weak panel] destination, draftGoal in
                    panel?.orderOut(nil)
                    self?.onOpenMainWindow(destination, draftGoal)
                }
            )
            panel.contentView = NSHostingView(rootView: rootView)
            self.panel = panel
        }

        if let panel {
            positionUpperCenter(panel)
            panel.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        }
    }

    private func positionUpperCenter(_ panel: NSPanel) {
        let screen = NSScreen.main ?? NSScreen.screens.first
        guard let visibleFrame = screen?.visibleFrame else {
            panel.center()
            return
        }
        let x = visibleFrame.midX - panel.frame.width / 2
        let y = visibleFrame.maxY - panel.frame.height - (visibleFrame.height * 0.18)
        panel.setFrameOrigin(NSPoint(x: x, y: max(visibleFrame.minY + 40, y)))
    }
}

struct QuickPanelView: View {
    @Bindable var store: ArgoStore
    @State private var mode: QuickPanelMode = .ask
    @State private var showFilePicker = false
    @State private var lastAnswer: String?
    @FocusState private var inputFocused: Bool

    let onDismiss: () -> Void
    let onOpenWorkspace: (NavDestination, String?) -> Void

    private var lang: AppLanguage { store.language }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                ArgoLogoMark(size: 18)
                Text("\(store.activeSpace.orgName) / \(store.activeSpace.name)")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(ArgoPalette.ink)
                Spacer()
                Button {
                    onOpenWorkspace(.today, nil)
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "macwindow")
                        Text(lang.t("在工作台打开", "Open workspace"))
                    }
                    .font(.system(size: 12))
                }
                .buttonStyle(ArgoSecondaryButtonStyle())
            }

            HStack(spacing: 6) {
                ForEach(QuickPanelMode.allCases) { item in
                    let active = mode == item
                    Button { mode = item } label: {
                        Text(item.title(lang))
                            .font(.system(size: 12.5, weight: active ? .semibold : .medium))
                            .foregroundStyle(active ? ArgoPalette.accent : ArgoPalette.secondary)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 6)
                            .background(active ? ArgoPalette.accentBg : ArgoPalette.soft)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                    .buttonStyle(.plain)
                }
            }

            ZStack(alignment: .topLeading) {
                TextEditor(text: currentBinding)
                    .font(.system(size: 13.5))
                    .foregroundStyle(ArgoPalette.ink)
                    .focused($inputFocused)
                    .scrollContentBackground(.hidden)
                    .padding(10)
                    .frame(minHeight: 88, maxHeight: 120)
                    .background(ArgoPalette.paper)
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(ArgoPalette.border, lineWidth: 1))
                    .clipShape(RoundedRectangle(cornerRadius: 12))

                if currentBinding.wrappedValue.isEmpty {
                    Text(mode == .ask
                         ? lang.t("问一个问题，仅保存在个人会话…", "Ask a question (stays private in Sessions)…")
                         : lang.t("想达成什么结果，交给谁验收？", "What outcome do you want, and who will review it?"))
                        .font(.system(size: 13.5))
                        .foregroundStyle(ArgoPalette.muted)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .allowsHitTesting(false)
                }
            }

            if !store.quickAttachedFileIds.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(store.quickAttachedFileIds, id: \.self) { fid in
                            if let doc = store.spaceDocs.first(where: { $0.id == fid }) {
                                HStack(spacing: 4) {
                                    Image(systemName: doc.kind.symbolName).font(.caption2)
                                    Text("\(doc.name) v\(doc.version)").font(.caption)
                                    Button {
                                        store.quickAttachedFileIds.removeAll { $0 == fid }
                                    } label: {
                                        Image(systemName: "xmark").font(.system(size: 9, weight: .bold))
                                    }
                                    .buttonStyle(.plain)
                                }
                                .foregroundStyle(ArgoPalette.accent)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 4)
                                .background(ArgoPalette.accentBg)
                                .clipShape(Capsule())
                            }
                        }
                    }
                }
            }

            if mode == .ask, let lastAnswer {
                VStack(alignment: .leading, spacing: 6) {
                    Text(lastAnswer)
                        .font(.system(size: 12.5))
                        .foregroundStyle(ArgoPalette.ink)
                        .textSelection(.enabled)
                        .lineLimit(4)
                    HStack {
                        Button(lang.t("在会话中查看", "Open in Sessions")) {
                            onOpenWorkspace(.sessions, nil)
                        }
                        .font(.caption)
                        .buttonStyle(.link)
                        Spacer()
                        Button(lang.t("转为事项", "Turn into work item")) {
                            store.quickNewWorkDraft = lastAnswer
                            mode = .newWork
                        }
                        .buttonStyle(ArgoSecondaryButtonStyle())
                    }
                }
                .padding(10)
                .background(ArgoPalette.soft)
                .clipShape(RoundedRectangle(cornerRadius: 10))
            }

            Spacer(minLength: 0)

            HStack(spacing: 8) {
                Button {
                    showFilePicker.toggle()
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "paperclip")
                        Text(lang.t("资料", "Doc"))
                    }
                }
                .buttonStyle(ArgoSecondaryButtonStyle())
                .popover(isPresented: $showFilePicker) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(lang.t("选择当前空间资料", "Select authorized docs"))
                            .font(.caption.bold())
                        ForEach(store.spaceDocs.filter { $0.canRead(userId: store.currentUserId) }) { doc in
                            let attached = store.quickAttachedFileIds.contains(doc.id)
                            Button {
                                if attached { store.quickAttachedFileIds.removeAll { $0 == doc.id } }
                                else { store.quickAttachedFileIds.append(doc.id) }
                            } label: {
                                HStack {
                                    Image(systemName: attached ? "checkmark.circle.fill" : "circle")
                                        .foregroundStyle(attached ? ArgoPalette.accent : ArgoPalette.muted)
                                    Text("\(doc.name) v\(doc.version)")
                                    Spacer()
                                }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(10)
                    .frame(width: 240)
                }

                Text(lang.t("不自动抓取屏幕或剪贴板", "Never auto-captures screen"))
                    .font(.system(size: 11))
                    .foregroundStyle(ArgoPalette.muted)

                Spacer()

                Button(lang.t("关闭", "Close")) { onDismiss() }
                    .buttonStyle(ArgoSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)

                Button(mode == .ask ? lang.t("发送", "Send") : lang.t("查看草稿", "Preview draft")) {
                    submit()
                }
                .buttonStyle(ArgoPrimaryButtonStyle())
                .keyboardShortcut(.return, modifiers: .command)
                .disabled(currentBinding.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(16)
        .background(ArgoPalette.paper)
        .frame(width: 540)
        .onAppear {
            inputFocused = true
        }
    }

    private var currentBinding: Binding<String> {
        switch mode {
        case .ask: return $store.quickAskDraft
        case .newWork: return $store.quickNewWorkDraft
        }
    }

    private func submit() {
        let text = currentBinding.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        if mode == .ask {
            let docs = store.quickAttachedFileIds
            store.quickAskDraft = ""
            lastAnswer = lang.t("正在调用真实 DSH…", "Asking DSH…")
            Task {
                let session = await store.askAssistantLive(question: text, fileIds: docs)
                lastAnswer = session.turns.last?.answer
            }
        } else {
            onOpenWorkspace(.work, text)
        }
    }
}

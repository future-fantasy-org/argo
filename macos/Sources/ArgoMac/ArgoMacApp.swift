import AppKit
import SwiftUI
import ArgoCore

final class ArgoAppDelegate: NSObject, NSApplicationDelegate {
    @MainActor static var onWillTerminate: (() -> Void)?

    func applicationWillTerminate(_ notification: Notification) {
        MainActor.assumeIsolated {
            Self.onWillTerminate?()
        }
    }
}

@main
struct ArgoMacApp: App {
    @NSApplicationDelegateAdaptor(ArgoAppDelegate.self) private var appDelegate
    @State private var store = ArgoStore()
    @State private var showSearchSheet = false
    @State private var showNewWorkSheet = false
    @State private var pendingDraftPrefill = WorkDraftPrefill()
    @State private var quickPanel: QuickPanelController?

    init() {
        NSApplication.shared.setActivationPolicy(.regular)
        if let iconURL = Bundle.main.url(forResource: "AppIcon", withExtension: "icns")
            ?? Bundle.module.url(forResource: "AppIcon", withExtension: "icns"),
           let icon = NSImage(contentsOf: iconURL) {
            NSApplication.shared.applicationIconImage = icon
        }
    }

    var body: some Scene {
        WindowGroup(id: "workspace") {
            MainShellView(
                store: store,
                showSearchSheet: $showSearchSheet,
                showNewWorkSheet: $showNewWorkSheet,
                pendingDraftPrefill: $pendingDraftPrefill,
                onToggleQuickPanel: { ensureQuickPanel().toggle() }
            )
            .preferredColorScheme(store.theme == .dark ? .dark : .light)
            .onAppear {
                ArgoAppDelegate.onWillTerminate = { [store] in
                    store.disconnectDsh()
                }
                NSApp.appearance = NSAppearance(named: store.theme == .dark ? .darkAqua : .aqua)
                _ = ensureQuickPanel()
                NSApp.activate(ignoringOtherApps: true)
                Task { await store.connectDshIfNeeded() }
            }
        }
        .windowStyle(.hiddenTitleBar)
        .defaultSize(width: 1280, height: 820)
        .commands {
            CommandGroup(after: .newItem) {
                Button(store.language.t("唤起快速面板", "Toggle Quick Panel")) {
                    ensureQuickPanel().toggle()
                }
                .keyboardShortcut("a", modifiers: [.option, .shift])

                Button(store.language.t("搜索当前空间…", "Search Workspace…")) {
                    showSearchSheet = true
                }
                .keyboardShortcut("k", modifiers: .command)

                Button(store.language.t("新建事项草稿…", "New Work Item Draft…")) {
                    pendingDraftPrefill = WorkDraftPrefill(fileIds: store.quickAttachedFileIds)
                    showNewWorkSheet = true
                }
                .keyboardShortcut("n", modifiers: .command)
            }
        }

        Settings {
            NativeSettingsView(store: store)
        }

        MenuBarExtra {
            Button(store.language.t("唤起 Argo 快速面板", "Open Argo Quick Panel")) {
                ensureQuickPanel().show()
            }
            .keyboardShortcut("a", modifiers: [.option, .shift])

            Button(store.language.t("打开工作台", "Open Workspace")) {
                NSApp.activate(ignoringOtherApps: true)
            }

            Button(store.language.t("打开消息 (\(store.totalUnreadCount))", "Open Messages (\(store.totalUnreadCount))")) {
                store.selectedDestination = .messages
                NSApp.activate(ignoringOtherApps: true)
            }

            Divider()

            Text(store.language.t(
                "当前身份：\(store.currentUser.name) · 待处理 \(store.pendingInboxItems.count)",
                "Signed in: \(store.currentUser.name) · Pending \(store.pendingInboxItems.count)"
            ))

            Divider()

            Button(store.language.t("退出 Argo", "Quit Argo")) {
                store.disconnectDsh()
                NSApp.terminate(nil)
            }
            .keyboardShortcut("q", modifiers: .command)
        } label: {
            Label("Argo", systemImage: store.pendingInboxItems.isEmpty ? "sailboat" : "sailboat.fill")
        }
    }

    @MainActor
    private func ensureQuickPanel() -> QuickPanelController {
        if let quickPanel { return quickPanel }
        let controller = QuickPanelController(store: store) { destination, draftGoal in
            store.selectedDestination = destination
            if let draftGoal, !draftGoal.isEmpty {
                pendingDraftPrefill = WorkDraftPrefill(goal: draftGoal, fileIds: store.quickAttachedFileIds)
                showNewWorkSheet = true
            }
            NSApp.activate(ignoringOtherApps: true)
        }
        quickPanel = controller
        return controller
    }
}

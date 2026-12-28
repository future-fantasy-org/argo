import SwiftUI
import ArgoIOSCore

@main
struct ArgoIOSApp: App {
    @State private var store: ArgoMobileStore = {
        let s = ArgoMobileStore()
        s.embeddedTransport = EmbeddedRuntimeHost.shared
        s.onApprovalChange = ApprovalAlerts.update
        return s
    }()

    var body: some Scene {
        WindowGroup {
            ArgoMobileRootView(store: store)
                .task {
                    await store.probeRuntime()
                }
        }
    }
}

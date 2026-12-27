import SwiftUI
import ArgoIOSCore

@main
struct ArgoIOSApp: App {
    @State private var store: ArgoMobileStore = {
        let s = ArgoMobileStore(seed: false)
        s.embeddedTransport = EmbeddedRuntimeHost.shared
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

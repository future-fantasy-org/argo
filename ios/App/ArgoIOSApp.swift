import SwiftUI
import ArgoIOSCore

@main
struct ArgoIOSApp: App {
    @State private var store = ArgoMobileStore()

    var body: some Scene {
        WindowGroup {
            ArgoMobileRootView(store: store)
        }
    }
}

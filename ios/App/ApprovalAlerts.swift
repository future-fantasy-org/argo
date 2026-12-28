import ArgoIOSCore
import SwiftUI
import UserNotifications

/// Notify while the connection is alive. Never expose tool arguments or credentials on the lock screen.
@MainActor
enum ApprovalAlerts {
    static let preference = "argo.approvalAlerts"
    static let identifier = "argo.approval.pending"

    static func clear() {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [identifier])
        center.removeDeliveredNotifications(withIdentifiers: [identifier])
    }

    static func update(pending: Bool, language: AppLanguage) {
        guard pending, UserDefaults.standard.bool(forKey: preference) else {
            clear()
            return
        }
        guard UIApplication.shared.applicationState == .background else { return }
        let content = UNMutableNotificationContent()
        content.title = language.t("Argo 有待审批的操作", "Argo needs your approval")
        content.body = language.t("打开应用，核对节点和操作后再决定。", "Open Argo to review the node and action.")
        content.sound = .default
        UNUserNotificationCenter.current().add(
            UNNotificationRequest(identifier: identifier, content: content, trigger: nil),
            withCompletionHandler: nil
        )
    }
}

struct ApprovalAlertSetting: View {
    let language: AppLanguage
    @AppStorage(ApprovalAlerts.preference) private var enabled = false
    @State private var denied = false

    var body: some View {
        Toggle(language.t("连接期间提醒我审批", "Approval alerts while connected"),
               isOn: Binding(get: { enabled }, set: { requested in
            if !requested {
                enabled = false
                ApprovalAlerts.clear()
                return
            }
            Task {
                let allowed = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
                enabled = allowed == true
                denied = !enabled
            }
        }))
        if denied {
            Text(language.t("请在系统设置中允许 Argo 通知。", "Allow Argo notifications in Settings."))
                .font(.caption)
        }
    }
}

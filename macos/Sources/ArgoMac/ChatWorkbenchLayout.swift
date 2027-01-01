import CoreGraphics

enum RightDrawerMode: Equatable {
    case hidden
    case inspector
    case activityDetail(activityId: String)
    case artifact(path: String)
    case soul
    case memory
}

struct ChatWorkbenchLayout {
    static let chatListWidth: CGFloat = 224
    private static let dividerWidth: CGFloat = 1

    let availableWidth: CGFloat
    let drawer: RightDrawerMode

    var centerMinWidth: CGFloat {
        drawer == .hidden ? 420 : 320
    }

    var rightDrawerMinWidth: CGFloat {
        drawer == .inspector ? 340 : 460
    }

    var rightDrawerIdealWidth: CGFloat {
        drawer == .inspector ? 360 : 660
    }

    var rightDrawerMaxWidth: CGFloat {
        drawer == .inspector ? 390 : .infinity
    }

    var canShowChatList: Bool {
        drawer == .hidden
            || availableWidth >= Self.chatListWidth
                + Self.dividerWidth
                + centerMinWidth
                + Self.dividerWidth
                + rightDrawerMinWidth
    }
}

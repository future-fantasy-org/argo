import AppKit
import XCTest

/// Narrow viewports (#34): macOS-clamped 1024×768 visible frame (674 pt tall) and full 1024×768.
private let narrowWindowSize = CGSize(width: 1024, height: 674)
private let narrowTallWindowSize = CGSize(width: 1024, height: 768)
/// Design width clearly wider than the narrow viewport, used to gate the widen-back check.
private let wideWindowWidth: CGFloat = 1280

@MainActor
final class DesktopUI: XCTestCase {
    /// App launched by the current test and any window size to restore in `tearDown`: SwiftUI persists
    /// the last window frame across launches, so restore even when a failed assertion ends the test early.
    private var activeRun: (app: XCUIApplication, restoreSize: CGSize?)?

    override func tearDown() {
        if let run = activeRun, run.app.state != .notRunning {
            if let size = run.restoreSize { resizeWindow(of: run.app, to: size) }
            run.app.terminate()
        }
        activeRun = nil
        super.tearDown()
    }

    private func attachScreenshot(_ name: String, app: XCUIApplication) {
        let shot = XCTAttachment(screenshot: app.windows.firstMatch.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func clearInput(_ input: XCUIElement) {
        if let existing = input.value as? String, !existing.isEmpty, existing != "Message" {
            input.typeKey("a", modifierFlags: .command)
            input.typeKey(XCUIKeyboardKey.delete.rawValue, modifierFlags: [])
        }
    }

    /// Pastes `prompt` while saving and conditionally restoring the user's NSPasteboard contents.
    /// Used only as fallback when an active CJK IME intercepts direct `typeText`.
    private func pastePreservingClipboard(_ prompt: String, into input: XCUIElement, app: XCUIApplication) {
        app.activate()
        input.click()
        clearInput(input)

        let board = NSPasteboard.general
        let previous: [NSPasteboardItem] = board.pasteboardItems?.map { item in
            let copy = NSPasteboardItem()
            for type in item.types {
                if let data = item.data(forType: type) { copy.setData(data, forType: type) }
            }
            return copy
        } ?? []

        board.clearContents()
        board.setString(prompt, forType: .string)
        input.typeKey("v", modifierFlags: .command)
        Thread.sleep(forTimeInterval: 0.15)

        if board.string(forType: .string) == prompt {
            board.clearContents()
            if !previous.isEmpty {
                board.writeObjects(previous)
            }
        }
    }

    /// Brings Argo to the foreground, ensures focus on `input`, and tries direct `typeText` first
    /// (zero clipboard touch on English/ASCII IME). If an active CJK IME mangles `typeText`,
    /// falls back to clipboard-preserving paste without altering system input method settings.
    private func typePromptReliably(_ prompt: String, into input: XCUIElement, app: XCUIApplication) {
        for attempt in 1...3 {
            app.activate()
            _ = app.windows.firstMatch.waitForExistence(timeout: 5)
            input.click()
            clearInput(input)

            if attempt == 1 {
                input.typeText(prompt)
            } else {
                pastePreservingClipboard(prompt, into: input, app: app)
            }

            if (input.value as? String) == prompt {
                return
            }
            Thread.sleep(forTimeInterval: 0.25)
        }
        XCTAssertEqual(input.value as? String, prompt, "Composer failed to receive exact prompt after foreground + IME-safe fallback")
    }

    /// Launches the bundled Argo.app against a fresh runtime data directory.
    private func launchBundledArgo() -> (app: XCUIApplication, data: URL) {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let appURL = ProcessInfo.processInfo.environment["ARGO_APP_PATH"]
            .map { URL(fileURLWithPath: $0) }
            ?? root.appendingPathComponent(".verify-artifacts/ui/Argo.app")
        let app = XCUIApplication(url: appURL)
        let data = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        app.launchEnvironment["ARGO_RUNTIME_DATA_DIR"] = data.path
        app.launchEnvironment["ARGO_SKIP_DEV_GATEWAY"] = "1"
        // The app passes its environment to the bundled runtime. With ARGO_LIVE_UI=1 the live
        // delivery runs against the loopback model double (acceptance/test-anthropic-model.mjs);
        // without those variables the test stops at the composer.
        let env = ProcessInfo.processInfo.environment
        if let baseUrl = env["ARGO_LLM_BASE_URL"], let apiKey = env["ARGO_LLM_API_KEY"] {
            app.launchEnvironment["ARGO_LLM_BASE_URL"] = baseUrl
            app.launchEnvironment["ARGO_LLM_API_KEY"] = apiKey
            app.launchEnvironment["ARGO_LLM_PROTOCOL"] = "anthropic"
            let model = env["ARGO_LLM_MODEL"] ?? "deepseek-chat"
            app.launchEnvironment["ARGO_LLM_MODEL"] = model
            // Pin explicit test route ahead of any local deepseek-account in discoverModels.
            app.launchEnvironment["ARGO_DSH_PROVIDER"] = "argo-byok"
            app.launchEnvironment["ARGO_DSH_MODEL"] = model
        }
        app.launch()
        activeRun = (app, nil)
        app.activate()
        XCTAssertTrue(app.staticTexts["DSH 在线"].waitForExistence(timeout: 55))
        XCTAssertTrue(app.buttons["Main chat"].exists)
        return (app, data)
    }

    /// Resizes the main window the way a person does: click-and-drag its bottom-right corner (3 pt inside) by
    /// the displacement to `size`.
    private func resizeWindow(of app: XCUIApplication, to size: CGSize, verify: Bool = false) {
        app.activate()
        let window = app.windows.firstMatch
        let frame = window.frame
        if abs(size.width - frame.width) > 1 || abs(size.height - frame.height) > 1 {
            let corner = window.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 1)).withOffset(CGVector(dx: -3, dy: -3))
            corner.click(forDuration: 0.2, thenDragTo: corner.withOffset(CGVector(dx: size.width - frame.width, dy: size.height - frame.height)))
        }
        if verify { assertWindowSize(size, of: app) }
    }

    private func assertWindowSize(_ expected: CGSize, of app: XCUIApplication) {
        let frame = app.windows.firstMatch.frame
        XCTAssertEqual(frame.width, expected.width, accuracy: 2, "Unexpected window width")
        XCTAssertEqual(frame.height, expected.height, accuracy: 2, "Unexpected window height")
    }

    private func assertMainChatRestored(in app: XCUIApplication, expectedDraft: String? = nil) {
        let mainChat = app.buttons["Main chat"]
        XCTAssertTrue(mainChat.waitForExistence(timeout: 5) && mainChat.isHittable, "Main chat button should be visible and clickable")
        guard let expectedDraft else { return }
        let input = app.textFields["chat.input"]
        XCTAssertTrue(input.waitForExistence(timeout: 5), "Composer input should remain visible")
        XCTAssertEqual(input.value as? String, expectedDraft, "Main chat draft should be preserved")
    }

    /// Starboat → Nautical Chart → Cabin (船舱), checking controls stay inside the window, clickable, and non-overlapping.
    private func openCabinInChart(_ app: XCUIApplication, narrowSize: CGSize? = nil, screenshot: String? = nil) {
        let starboatBtn = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Argo' AND label CONTAINS '·'")).firstMatch
        XCTAssertTrue(starboatBtn.waitForExistence(timeout: 10), "Expected floating Argo Starboat trigger")
        starboatBtn.click()
        XCTAssertTrue(app.staticTexts["航海图"].waitForExistence(timeout: 10), "Expected Nautical Chart drawer to open")
        if narrowSize != nil {
            XCTAssertTrue(app.buttons["Main chat"].waitForNonExistence(timeout: 5), "Chat list should collapse in narrow window")
        }
        let cabinBtn = app.buttons.matching(NSPredicate(format: "label CONTAINS '船舱'")).firstMatch
        let closeChart = app.buttons["关闭航海图"]
        XCTAssertTrue(cabinBtn.waitForExistence(timeout: 5) && cabinBtn.isHittable, "船舱 must be visible and clickable")
        XCTAssertTrue(closeChart.waitForExistence(timeout: 5) && closeChart.isHittable, "关闭航海图 must be visible and clickable")
        cabinBtn.click()
        let identityTab = app.buttons["身份与记忆"]
        XCTAssertTrue(identityTab.waitForExistence(timeout: 5) && identityTab.isHittable, "Expected Cabin sub-tab 身份与记忆")
        if let narrowSize { assertWindowSize(narrowSize, of: app) }
        let bounds = app.windows.firstMatch.frame.insetBy(dx: -1, dy: -1)
        let cabinFrame = cabinBtn.frame
        let closeFrame = closeChart.frame
        XCTAssertTrue(cabinBtn.isHittable && closeChart.isHittable, "船舱 and 关闭航海图 must remain clickable")
        XCTAssertTrue(bounds.contains(cabinFrame), "船舱 must sit inside the window: \(cabinFrame)")
        XCTAssertTrue(bounds.contains(closeFrame), "关闭航海图 must sit inside the window: \(closeFrame)")
        XCTAssertFalse(cabinFrame.intersects(closeFrame), "船舱 and 关闭航海图 must not overlap: \(cabinFrame) vs \(closeFrame)")
        if let screenshot { attachScreenshot(screenshot, app: app) }
    }

    private func closeNauticalChart(_ app: XCUIApplication, expectedDraft: String? = nil) {
        let closeChart = app.buttons["关闭航海图"]
        XCTAssertTrue(closeChart.waitForExistence(timeout: 5) && closeChart.isHittable, "关闭航海图 must be clickable")
        closeChart.click()
        XCTAssertTrue(app.staticTexts["航海图"].waitForNonExistence(timeout: 5), "Nautical Chart drawer should close cleanly")
        XCTAssertTrue(app.staticTexts["chat.emptyState.title"].waitForExistence(timeout: 5), "Main chat should return after closing")
        assertMainChatRestored(in: app, expectedDraft: expectedDraft)
    }

    func testBundledDSH() throws {
        continueAfterFailure = false
        let (app, data) = launchBundledArgo()

        // 1. Verify the center Main chat empty state by identifier. Never scan `descendants(matching: .any)`
        //    with CONTAINS predicates here: building that snapshot times out on CI runners.
        XCTAssertTrue(
            app.staticTexts["chat.emptyState.title"].waitForExistence(timeout: 10),
            "Expected the center Main chat empty-state title (chat.emptyState.title)"
        )
        XCTAssertTrue(app.buttons["chat.suggestion.1"].exists, "Expected the empty-state suggestion pills")
        attachScreenshot("01-main-empty", app: app)

        // 2. Open Nautical Chart (Starboat) -> switch to Cabin (船舱) -> close cleanly
        openCabinInChart(app, screenshot: "02-inspector-cabin")
        closeNauticalChart(app)

        // 3. New Side chat + foreground-safe & IME-safe prompt entry
        app.buttons["chat.newSide"].click()
        let input = app.textFields["chat.input"]
        XCTAssertTrue(input.waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["chat.send"].isEnabled)

        // Same acceptance prompt as the Windows UIA run: the loopback model double only answers it.
        let prompt = "Compute 913 + 246 and save only the number to output/check9win.md"
        typePromptReliably(prompt, into: input, app: app)
        XCTAssertTrue(app.buttons["chat.send"].isEnabled)
        attachScreenshot("03-composer", app: app)
        XCTAssertTrue(FileManager.default.fileExists(atPath: data.appendingPathComponent("argo-plugin.patch.yml").path))

        guard ProcessInfo.processInfo.environment["ARGO_LIVE_UI"] == "1" else { return }

        app.activate()
        app.buttons["chat.send"].click()
        let approval = app.buttons["ticket.approve"]
        XCTAssertTrue(approval.waitForExistence(timeout: 100), "Expected ticket.approve button once deliverable is awaiting review")

        let files = FileManager.default.enumerator(at: data, includingPropertiesForKeys: nil)!
        let output = try XCTUnwrap(files.compactMap { $0 as? URL }.first { $0.lastPathComponent == "check9win.md" })
        XCTAssertEqual(try String(contentsOf: output, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines), "1159")

        // 4. Before sign-off, manually open the deliverable preview, verify exact canvas AX controls & standalone 1159 body, then close and verify closed
        let fileCard = app.buttons.matching(NSPredicate(format: "label CONTAINS 'check9win.md'")).firstMatch
        XCTAssertTrue(fileCard.waitForExistence(timeout: 15), "Expected check9win.md deliverable card")
        fileCard.click()

        let previewTab = app.buttons["canvas.tab.preview"]
        let editTab = app.buttons["canvas.tab.edit"]
        let closePreview = app.buttons["canvas.close"]
        let canvasBody = app.scrollViews["canvas.body"]
        XCTAssertTrue(
            previewTab.waitForExistence(timeout: 15) && editTab.exists && closePreview.exists,
            "Expected document preview canvas toolbar (canvas.tab.preview / canvas.tab.edit / canvas.close) after clicking check9win.md"
        )
        XCTAssertTrue(canvasBody.waitForExistence(timeout: 10), "Expected canvas.body scroll view inside file preview")
        let standaloneAnswer = canvasBody.staticTexts.matching(
            NSPredicate(format: "value == '1159' OR label == '1159'")
        ).firstMatch
        XCTAssertTrue(
            standaloneAnswer.waitForExistence(timeout: 10),
            "Expected standalone staticText '1159' inside canvas.body (must not match chat bubble paragraph)"
        )
        attachScreenshot("04-file-preview", app: app)

        closePreview.click()
        XCTAssertTrue(
            editTab.waitForNonExistence(timeout: 8),
            "canvas.tab.edit must disappear after closing preview"
        )
        XCTAssertFalse(previewTab.exists, "canvas.tab.preview must disappear after closing preview")
        XCTAssertFalse(canvasBody.exists, "canvas.body must disappear after closing preview")
        XCTAssertTrue(approval.exists && approval.isHittable, "ticket.approve must be visible and clickable after closing preview")
        attachScreenshot("05-after-preview-close", app: app)

        // 5. Sign off delivery and verify Side ticket transitions to ended/completed
        approval.click()
        XCTAssertTrue(approval.waitForNonExistence(timeout: 10), "ticket.approve should disappear after sign-off")
        assertSignedOffSideTicket(in: data, prompt: prompt)
        attachScreenshot("06-approved", app: app)
    }

    /// UI04 in a real narrow window (#34): at 1024×674 (and 1024×768 when the host screen fits),
    /// Starboat → Nautical Chart → Cabin must keep controls inside the window, clickable, and non-overlapping,
    /// preserve the unsent Main chat draft, and restore the chat list on close or widening.
    func testNarrowWindowNauticalChart() {
        continueAfterFailure = false
        let (app, _) = launchBundledArgo()
        let originalSize = app.windows.firstMatch.frame.size
        activeRun?.restoreSize = originalSize

        let input = app.textFields["chat.input"]
        XCTAssertTrue(input.waitForExistence(timeout: 10), "Expected Main chat composer input")
        let draft = "340674"
        typePromptReliably(draft, into: input, app: app)

        // Unconditionally cover 1024×674: shrink with the chart closed, matching a 1024×768 display's visible frame.
        resizeWindow(of: app, to: narrowWindowSize, verify: true)
        attachScreenshot("narrow-01-workbench", app: app)
        openCabinInChart(app, narrowSize: narrowWindowSize, screenshot: "narrow-02-inspector-cabin")
        closeNauticalChart(app, expectedDraft: draft)
        attachScreenshot("narrow-03-chart-closed", app: app)

        // When the initial window is large enough, also cover 1024×768 and widening while the drawer stays open.
        let canTestTall = originalSize.height >= narrowTallWindowSize.height
        let canTestWiden = originalSize.width >= wideWindowWidth
        guard canTestTall || canTestWiden else { return }

        let targetSize = canTestTall ? narrowTallWindowSize : narrowWindowSize
        if canTestTall { resizeWindow(of: app, to: targetSize, verify: true) }
        openCabinInChart(app, narrowSize: targetSize, screenshot: canTestTall ? "narrow-04-1024x768-cabin" : nil)
        if canTestWiden {
            resizeWindow(of: app, to: CGSize(width: originalSize.width, height: targetSize.height), verify: true)
            XCTAssertTrue(app.staticTexts["航海图"].exists, "Nautical Chart should stay open when widening the window")
            let identityTab = app.buttons["身份与记忆"]
            XCTAssertTrue(identityTab.waitForExistence(timeout: 5) && identityTab.isHittable, "Expected 身份与记忆 after widening")
            assertMainChatRestored(in: app, expectedDraft: draft)
            attachScreenshot("narrow-05-widened-chart-open", app: app)
        }
        closeNauticalChart(app, expectedDraft: draft)
    }
}

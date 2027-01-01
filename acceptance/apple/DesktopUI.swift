import AppKit
import SQLite3
import XCTest

/// The 1280×820 window as macOS squeezes it into the visible frame of a 1024×768 display (#34).
private let narrowWindowSize = CGSize(width: 1024, height: 674)

@MainActor
final class DesktopUI: XCTestCase {
    /// App launched by the narrow-window run and its original window size. `tearDown` puts the window back even
    /// when a failed assertion ends that test early: SwiftUI restores the persisted frame on the next launch.
    private var narrowRun: (app: XCUIApplication, restoreSize: CGSize?)?

    override func tearDown() {
        if let run = narrowRun, run.app.state != .notRunning {
            if let size = run.restoreSize { resizeWindow(of: run.app, to: size) }
            run.app.terminate()
        }
        narrowRun = nil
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

    private func assertSignedOffSideTicket(in dataDir: URL, prompt: String, file: StaticString = #filePath, line: UInt = #line) {
        var db: OpaquePointer?
        defer { if let db { _ = sqlite3_close(db) } }
        let openCode = sqlite3_open_v2(dataDir.appendingPathComponent("argo.sqlite").path, &db, SQLITE_OPEN_READONLY, nil)
        guard openCode == SQLITE_OK, let openDB = db else {
            XCTFail("Failed to open argo.sqlite read-only (SQLite code \(openCode))", file: file, line: line)
            return
        }
        _ = sqlite3_busy_timeout(openDB, 1000)
        let sql = "SELECT json_extract(document, '$.prompt') FROM tickets WHERE stage='ended' AND json_extract(document, '$.chatKind')='side' AND json_extract(document, '$.outcome')='completed'"
        var stmt: OpaquePointer?
        defer { if let stmt { _ = sqlite3_finalize(stmt) } }
        let prepareCode = sqlite3_prepare_v2(openDB, sql, -1, &stmt, nil)
        guard prepareCode == SQLITE_OK, let prepared = stmt else {
            XCTFail("Failed to prepare signed-off ticket query (SQLite code \(prepareCode))", file: file, line: line)
            return
        }
        var stepCode = sqlite3_step(prepared)
        while stepCode == SQLITE_ROW {
            if let text = sqlite3_column_text(prepared, 0), String(cString: text) == prompt { return }
            stepCode = sqlite3_step(prepared)
        }
        let reason = stepCode == SQLITE_DONE
            ? "Expected signed-off Side ticket in argo.sqlite with stage=ended and outcome=completed"
            : "Failed stepping signed-off ticket query (SQLite code \(stepCode))"
        XCTFail(reason, file: file, line: line)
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
            app.launchEnvironment["ARGO_LLM_MODEL"] = env["ARGO_LLM_MODEL"] ?? "deepseek-chat"
        }
        app.launch()
        return (app, data)
    }

    /// Brings Argo to the foreground and waits for the DSH-backed workbench.
    private func waitForWorkbench(_ app: XCUIApplication) {
        app.activate()
        XCTAssertTrue(app.staticTexts["DSH 在线"].waitForExistence(timeout: 55))
        XCTAssertTrue(app.buttons["Main chat"].exists)
    }

    /// Resizes the main window the way a person does: click-and-drag its bottom-right corner (3 pt inside) by
    /// the displacement to `size`.
    private func resizeWindow(of app: XCUIApplication, to size: CGSize) {
        app.activate()
        let window = app.windows.firstMatch
        let frame = window.frame
        let corner = window.coordinate(withNormalizedOffset: CGVector(dx: 1, dy: 1)).withOffset(CGVector(dx: -3, dy: -3))
        corner.click(forDuration: 0.2, thenDragTo: corner.withOffset(CGVector(dx: size.width - frame.width, dy: size.height - frame.height)))
    }

    /// Starboat → Nautical Chart → Cabin (船舱) → close, identical in both runs. Returns window / 船舱 / close
    /// frames and hit tests measured while the drawer is open.
    @discardableResult
    private func openCabinAndCloseChart(_ app: XCUIApplication, screenshot: String) -> (window: CGRect, cabin: CGRect, close: CGRect, hittable: Bool) {
        let starboatBtn = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Argo' AND label CONTAINS '·'")).firstMatch
        XCTAssertTrue(starboatBtn.waitForExistence(timeout: 10), "Expected floating Argo Starboat trigger")
        starboatBtn.click()
        let chartTitle = app.staticTexts["航海图"]
        XCTAssertTrue(chartTitle.waitForExistence(timeout: 10), "Expected Nautical Chart drawer to open")
        let cabinBtn = app.buttons.matching(NSPredicate(format: "label CONTAINS '船舱'")).firstMatch
        XCTAssertTrue(cabinBtn.waitForExistence(timeout: 5), "Expected Cabin section button inside Nautical Chart")
        cabinBtn.click()
        let closeChart = app.buttons["关闭航海图"]
        XCTAssertTrue(closeChart.waitForExistence(timeout: 5), "Expected close Nautical Chart button")
        let layout = (window: app.windows.firstMatch.frame, cabin: cabinBtn.frame, close: closeChart.frame, hittable: cabinBtn.isHittable && closeChart.isHittable)
        attachScreenshot(screenshot, app: app)
        closeChart.click()
        XCTAssertTrue(chartTitle.waitForNonExistence(timeout: 5), "Nautical Chart drawer should close cleanly")
        XCTAssertTrue(app.staticTexts["chat.emptyState.title"].waitForExistence(timeout: 5), "Main chat should be back once the Nautical Chart is closed")
        return layout
    }

    func testBundledDSH() throws {
        continueAfterFailure = false
        let (app, data) = launchBundledArgo()
        defer { app.terminate() }
        waitForWorkbench(app)

        // 1. Verify the center Main chat empty state by identifier. Never scan `descendants(matching: .any)`
        //    with CONTAINS predicates here: building that snapshot times out on CI runners.
        XCTAssertTrue(
            app.staticTexts["chat.emptyState.title"].waitForExistence(timeout: 10),
            "Expected the center Main chat empty-state title (chat.emptyState.title)"
        )
        XCTAssertTrue(app.buttons["chat.suggestion.1"].exists, "Expected the empty-state suggestion pills")
        attachScreenshot("01-main-empty", app: app)

        // 2. Open Nautical Chart (Starboat) -> switch to Cabin (船舱) -> close cleanly
        openCabinAndCloseChart(app, screenshot: "02-inspector-cabin")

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

    /// UI04 in a real narrow window (#34): at 1024×674, Starboat → Nautical Chart → Cabin used to clip the drawer
    /// so its close button sat outside the window.
    func testNarrowWindowNauticalChart() {
        continueAfterFailure = false
        let (app, _) = launchBundledArgo()
        narrowRun = (app, nil)
        waitForWorkbench(app)

        // Shrink with the chart closed, which is how a 1024×768 display leaves the window.
        let window = app.windows.firstMatch
        narrowRun?.restoreSize = window.frame.size
        resizeWindow(of: app, to: narrowWindowSize)
        XCTAssertEqual(window.frame.width, narrowWindowSize.width, accuracy: 2)
        XCTAssertEqual(window.frame.height, narrowWindowSize.height, accuracy: 2)
        attachScreenshot("narrow-01-workbench", app: app)

        let layout = openCabinAndCloseChart(app, screenshot: "narrow-02-inspector-cabin")
        // The open drawer must not have grown the window, and both controls have to sit inside it.
        XCTAssertEqual(layout.window.width, narrowWindowSize.width, accuracy: 2)
        XCTAssertEqual(layout.window.height, narrowWindowSize.height, accuracy: 2)
        let bounds = layout.window.insetBy(dx: -1, dy: -1)
        XCTAssertTrue(bounds.contains(layout.cabin), "船舱 must sit inside the narrow window: \(layout.cabin)")
        XCTAssertTrue(bounds.contains(layout.close), "关闭航海图 must sit inside the narrow window: \(layout.close)")
        XCTAssertTrue(layout.hittable, "船舱 and 关闭航海图 must be clickable inside the narrow window")
        attachScreenshot("narrow-03-chart-closed", app: app)
    }
}

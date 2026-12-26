import AppKit
import XCTest

@MainActor
final class DesktopUI: XCTestCase {
    func testBundledDSH() throws {
        continueAfterFailure = false
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
        let appURL = ProcessInfo.processInfo.environment["ARGO_APP_PATH"]
            .map { URL(fileURLWithPath: $0) }
            ?? root.appendingPathComponent(".verify-artifacts/ui/Argo.app")
        let app = XCUIApplication(url: appURL)
        let data = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        app.launchEnvironment["ARGO_RUNTIME_DATA_DIR"] = data.path
        app.launchEnvironment["ARGO_SKIP_DEV_GATEWAY"] = "1"
        app.launch()
        defer { app.terminate() }
        XCTAssertTrue(app.staticTexts["DSH 在线"].waitForExistence(timeout: 55))
        XCTAssertTrue(app.buttons["Main chat"].exists)
        app.buttons["chat.newSide"].click()
        let input = app.textFields["chat.input"]
        XCTAssertFalse(app.buttons["chat.send"].isEnabled)
        input.click()
        let prompt = "Compute 639 + 278. Write just the answer to output/check9b.md"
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
        if board.string(forType: .string) == prompt {
            board.clearContents()
            board.writeObjects(previous)
        }
        XCTAssertEqual(input.value as? String, prompt)
        XCTAssertTrue(app.buttons["chat.send"].isEnabled)
        let shot = XCTAttachment(screenshot: app.windows.firstMatch.screenshot())
        shot.lifetime = .keepAlways
        add(shot)
        XCTAssertTrue(FileManager.default.fileExists(atPath: data.appendingPathComponent("argo-plugin.patch.yml").path))
        guard ProcessInfo.processInfo.environment["ARGO_LIVE_UI"] == "1" else { return }
        app.buttons["chat.send"].click()
        let approval = app.buttons.matching(NSPredicate(format: "label CONTAINS '签收'")).firstMatch
        XCTAssertTrue(approval.waitForExistence(timeout: 100))
        let files = FileManager.default.enumerator(at: data, includingPropertiesForKeys: nil)!
        let output = try XCTUnwrap(files.compactMap { $0 as? URL }.first { $0.lastPathComponent == "check9b.md" })
        XCTAssertEqual(try String(contentsOf: output, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines), "917")
        let result = XCTAttachment(screenshot: app.windows.firstMatch.screenshot())
        result.lifetime = .keepAlways
        add(result)
        approval.click()
        XCTAssertTrue(approval.waitForNonExistence(timeout: 10))
    }
}

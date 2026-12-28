import XCTest

@MainActor
final class MobileUI: XCTestCase {
    let app = XCUIApplication()

    func capture(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    func button(_ text: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    func closeSheet() {
        let done = app.buttons["sheet.done"]
        XCTAssertTrue(done.waitForExistence(timeout: 8), "Expected sheet.done button")
        XCTAssertTrue(done.isHittable, "Expected sheet.done button to be hittable")
        done.tap()
        XCTAssertTrue(done.waitForNonExistence(timeout: 8), "Expected sheet to dismiss after tapping sheet.done")
    }

    func testDelivery() throws {
        continueAfterFailure = false
        app.launch()
        if app.buttons["sheet.done"].waitForExistence(timeout: 4) { closeSheet() }
        XCTAssertTrue(button("空间目标").waitForExistence(timeout: 12))
        XCTAssertFalse(button("核对青屿合同").exists)
        XCTAssertTrue(button("企业建议").isHittable)
        XCTAssertTrue(button("新建 Side chat").isHittable)
        XCTAssertFalse(app.buttons["chat.send"].isEnabled)
        XCTAssertFalse(app.tabBars.firstMatch.exists)
        capture("home")

        button("打开侧栏").tap()
        let settings = button("设置与空间切换")
        XCTAssertTrue(settings.waitForExistence(timeout: 8), "Expected 设置与空间切换 button in sidebar")
        settings.tap()
        let address = app.textFields["runtime.address"]
        XCTAssertTrue(address.waitForExistence(timeout: 8))
        address.tap()
        let port = ProcessInfo.processInfo.environment["ARGO_RUNTIME_PORT"] ?? "14310"
        address.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 64) + "http://127.0.0.1:" + port)
        let token = app.secureTextFields["runtime.token"]
        if !token.isHittable { app.swipeUp() }
        token.tap()
        token.typeText(UUID().uuidString)
        let connect = button("连接并保存")
        if !connect.isHittable { app.swipeUp() }
        connect.tap()
        XCTAssertTrue(app.staticTexts["已连接远程节点"].waitForExistence(timeout: 15))
        capture("health")
        closeSheet()

        let input = app.descendants(matching: .any)["chat.input"]
        XCTAssertTrue(input.waitForExistence(timeout: 8))
        input.tap()
        input.typeText("Compute 913+246. Save only the number to output/9i.md")
        app.buttons["chat.send"].tap()

        let preview = button("预览完整")
        XCTAssertTrue(preview.waitForExistence(timeout: 100))
        if !preview.isHittable { app.swipeUp() }
        XCTAssertTrue(preview.isHittable)
        capture("delivery")
        preview.tap()

        let body = app.staticTexts["artifact.preview.body"]
        XCTAssertTrue(body.waitForExistence(timeout: 10), "Expected artifact.preview.body in preview sheet")
        let hasResult = NSPredicate(format: "label CONTAINS '1159'")
        let expectBody = XCTNSPredicateExpectation(predicate: hasResult, object: body)
        XCTAssertEqual(XCTWaiter.wait(for: [expectBody], timeout: 10), .completed, "Expected preview body label to contain 1159, got: \(body.label)")
        let text = body.label.isEmpty ? ((body.value as? String) ?? "") : body.label
        XCTAssertTrue(text.contains("1159"), "Expected preview body to contain 1159, got: \(text)")
        XCTAssertFalse(text.contains("本地演示"))
        capture("preview")
        closeSheet()

        let sign = app.buttons["chat.signOff"]
        XCTAssertTrue(sign.waitForExistence(timeout: 8), "Expected chat.signOff button after closing preview")
        if !sign.isHittable { app.swipeUp() }
        XCTAssertTrue(sign.isHittable, "Expected chat.signOff button to be hittable")
        sign.tap()
        XCTAssertTrue(app.staticTexts["已签收"].waitForExistence(timeout: 15), "Expected runtime sign-off confirmation")
        XCTAssertFalse(sign.exists)
        capture("approved")
    }
}

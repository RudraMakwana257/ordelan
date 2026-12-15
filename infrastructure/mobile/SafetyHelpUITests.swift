import XCTest

final class SafetyHelpUITests: XCTestCase {
    override func setUp() {
        super.setUp()
        continueAfterFailure = false
    }

    func testBundledSafetyHelpOpensAndBackReturnsToTrigger() {
        let app = XCUIApplication()
        app.launch()

        let trigger = app.buttons["Urgent safety help"]
        XCTAssertTrue(trigger.waitForExistence(timeout: 15))
        XCTAssertTrue(trigger.isHittable)
        trigger.tap()

        XCTAssertTrue(app.staticTexts["Urgent safety help"].waitForExistence(timeout: 10))
        let language = app.staticTexts["Guidance language"]
        XCTAssertTrue(language.waitForExistence(timeout: 10))
        let back = app.buttons["Back"]
        for _ in 0..<4 {
            if back.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(back.isHittable)
        back.tap()
        XCTAssertTrue(trigger.waitForExistence(timeout: 10))
        XCTAssertFalse(language.exists)
    }
}

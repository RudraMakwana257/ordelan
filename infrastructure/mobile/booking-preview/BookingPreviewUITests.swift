import XCTest

final class BookingPreviewUITests: XCTestCase {
    private let app = XCUIApplication()
    private let receipt = "Test request received"
    private let notConfirmed = "Your visit is not confirmed."
    private let retry = "Retry same request"
    private let uuid = "[A-Fa-f0-9]{8}(-[A-Fa-f0-9]{4}){3}-[A-Fa-f0-9]{12}"

    override func setUp() {
        continueAfterFailure = false
        app.launch()
    }

    private func tapVisible(_ label: String, file: StaticString = #filePath, line: UInt = #line) {
        let target = app.buttons[label]
        for _ in 0..<8 {
            if target.exists && target.isHittable {
                target.tap()
                return
            }
            app.scrollViews.firstMatch.swipeUp()
        }
        XCTFail("Missing reachable button: \(label)", file: file, line: line)
    }

    func testRequestCommitsButAppShowsUncertainty() {
        XCTAssertTrue(app.staticTexts["Cabinet hinge repair"].waitForExistence(timeout: 30))
        tapVisible("View service")
        tapVisible("Get a test quote")
        XCTAssertTrue(app.staticTexts["Review your test quote"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.staticTexts["Visit time"].exists)
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "₹")).firstMatch.exists)
        tapVisible("Send test request")
        XCTAssertTrue(app.buttons[retry].waitForExistence(timeout: 15))
        XCTAssertFalse(app.staticTexts[receipt].exists)
        app.terminate()
    }

    func testRelaunchRecoversThePendingRequestAndReopensSameID() {
        XCTAssertTrue(app.staticTexts["Cabinet hinge repair"].waitForExistence(timeout: 30))
        tapVisible("View service")
        XCTAssertTrue(app.buttons[retry].waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["Get a test quote"].exists)
        tapVisible(retry)
        XCTAssertTrue(app.staticTexts[receipt].waitForExistence(timeout: 15))
        XCTAssertTrue(app.staticTexts[notConfirmed].exists)
        let id = app.staticTexts.matching(NSPredicate(format: "label MATCHES %@", uuid)).firstMatch
        XCTAssertTrue(id.exists)
        let initialBookingID = id.label
        tapVisible("Check request status")
        XCTAssertTrue(app.staticTexts[initialBookingID].waitForExistence(timeout: 15))
        XCTAssertTrue(app.staticTexts[receipt].exists)
        XCTAssertTrue(app.staticTexts[notConfirmed].exists)
    }
}

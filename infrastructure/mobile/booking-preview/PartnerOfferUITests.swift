import XCTest

final class PartnerOfferUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    func testAcceptsOneSyntheticOffer() {
        let app = XCUIApplication()
        app.launch()
        let state = app.staticTexts["partner-test-offer-state"]
        XCTAssertTrue(state.waitForExistence(timeout: 45))
        let openTitle = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == true AND label == %@", "One test offer"),
            object: state
        )
        XCTAssertEqual(XCTWaiter.wait(for: [openTitle], timeout: 25), .completed,
                       "The signed Partner must see the one open test offer")
        XCTAssertTrue(app.staticTexts["Cabinet hinge repair"].exists)
        let button = app.buttons["partner-test-accept"]
        for _ in 0..<4 {
            if button.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(button.isHittable)
        XCTAssertEqual(button.label, "Accept test offer")
        button.tap()
        let confirmed = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == true AND label == %@", "Test offer accepted"),
            object: state
        )
        XCTAssertEqual(XCTWaiter.wait(for: [confirmed], timeout: 25), .completed,
                       "The installed screen must show a verified acceptance receipt")
        XCTAssertFalse(button.exists)

        app.terminate()
        app.launch()
        let unavailable = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == true AND label == %@", "Test session unavailable"),
            object: state
        )
        XCTAssertEqual(XCTWaiter.wait(for: [unavailable], timeout: 45), .completed,
                       "A relaunched Partner app must not reopen the consumed test session")
        XCTAssertFalse(button.exists)
    }
}

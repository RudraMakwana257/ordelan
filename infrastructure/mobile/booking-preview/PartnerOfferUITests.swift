import XCTest

final class PartnerOfferUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    private func waitForTitle(_ title: String, on state: XCUIElement, timeout: TimeInterval) -> Bool {
        let expectation = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == true AND label == %@", title),
            object: state
        )
        return XCTWaiter.wait(for: [expectation], timeout: timeout) == .completed
    }

    func testAcceptsOneSyntheticOffer() {
        let app = XCUIApplication()
        app.launch()
        let state = app.staticTexts["partner-test-offer-state"]
        XCTAssertTrue(state.waitForExistence(timeout: 45))
        let openTitle = "One test offer"
        XCTAssertTrue(waitForTitle(openTitle, on: state, timeout: 25),
                      "The signed Partner must see the one open test offer")
        XCTAssertTrue(app.staticTexts["Cabinet hinge repair"].exists)
        let timingLabel = app.staticTexts["partner-test-offer-timing-label"]
        let timingValue = app.staticTexts["partner-test-offer-timing-value"]
        XCTAssertEqual(timingLabel.label, "Accept by")
        XCTAssertTrue(timingValue.exists)
        let cutoff = timingValue.label
        XCTAssertTrue(cutoff.hasSuffix(" IST"))
        let bookingReference = app.descendants(matching: .any)
            .matching(identifier: "partner-test-accepted-booking-id").firstMatch
        XCTAssertFalse(bookingReference.exists, "An open offer must not display a booking receipt")
        let button = app.buttons["partner-test-accept"]
        for _ in 0..<4 {
            if button.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(button.isHittable)
        let acceptLabel = "Accept test offer"
        XCTAssertEqual(button.label, acceptLabel)
        button.tap()
        let acceptedTitle = "Test offer accepted"
        let acceptedAfterTap = waitForTitle(acceptedTitle, on: state, timeout: 5)
        if !acceptedAfterTap,
           state.exists, state.label == openTitle,
           timingLabel.exists, timingLabel.label == "Accept by",
           timingValue.exists, timingValue.label == cutoff,
           button.exists, button.isHittable, button.label == acceptLabel {
            // A settling scroll can consume the tap while the offer remains open.
            XCTContext.runActivity(named: "Repeat the tap on the unchanged open offer") { _ in
                button.tap()
            }
        }
        if !acceptedAfterTap && !waitForTitle(acceptedTitle, on: state, timeout: 25) {
            let observed = state.exists ? state.label : "missing"
            XCTFail("The installed screen must show a verified acceptance receipt; state=\(observed)")
        }
        XCTAssertEqual(timingLabel.label, "Accepted at")
        XCTAssertTrue(timingValue.label.hasSuffix(" IST"))
        XCTAssertNotEqual(timingValue.label, cutoff)
        XCTAssertFalse(button.exists)
        XCTAssertTrue(bookingReference.waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Booking ID"].exists)
        let referenceText = [bookingReference.label, bookingReference.value as? String ?? ""]
        XCTAssertTrue(referenceText.contains { UUID(uuidString: $0) != nil },
                      "The accepted offer must display a booking UUID")

        app.terminate()
        app.launch()
        XCTAssertTrue(waitForTitle("Test session unavailable", on: state, timeout: 45),
                      "A relaunched Partner app must not reopen the consumed test session")
        XCTAssertFalse(button.exists)
        XCTAssertFalse(bookingReference.exists)
    }
}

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

    private func expectedBookingID() throws -> UUID {
        try XCTUnwrap(
            ProcessInfo.processInfo.environment["ORDELAN_EXPECTED_BOOKING_ID"].flatMap(UUID.init(uuidString:)),
            "The disposable runner must supply the committed synthetic booking UUID"
        )
    }

    func testAcceptsOneSyntheticOffer() throws {
        let expectedBookingId = try expectedBookingID()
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
        XCTAssertTrue(referenceText.compactMap(UUID.init(uuidString:)).contains(expectedBookingId),
                      "The acceptance receipt must display the committed synthetic booking UUID")

        app.terminate()
        app.launch()
        XCTAssertTrue(waitForTitle("Test session unavailable", on: state, timeout: 45),
                      "A relaunched Partner app must not reopen the consumed test session")
        XCTAssertFalse(button.exists)
        XCTAssertFalse(bookingReference.exists)
        XCTAssertTrue(app.buttons["safety-help-trigger"].exists,
                      "Bundled guidance must not require a signed test session")
    }
    func testAdvancesAssignedTestVisit() throws {
        let expectedBookingId = try expectedBookingID()
        let app = XCUIApplication()
        app.launch()
        let status = app.staticTexts["partner-test-execution-status"]
        XCTAssertTrue(waitForTitle("Test visit confirmed", on: status, timeout: 45))
        let safety = app.buttons["safety-help-trigger"]
        XCTAssertTrue(safety.waitForExistence(timeout: 5))
        XCTAssertTrue(safety.isHittable)
        safety.tap()
        XCTAssertTrue(app.staticTexts["safety-help-panel-heading"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Guidance language"].exists)
        XCTAssertFalse(app.buttons["safety-help-dialer"].exists,
                       "The disposable preview must not offer a real dialer action")
        let back = app.buttons["safety-help-back"]
        for _ in 0..<4 {
            if back.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(back.isHittable)
        back.tap()
        for _ in 0..<4 {
            if safety.isHittable { break }
            app.swipeDown()
        }
        XCTAssertTrue(safety.isHittable)
        XCTAssertTrue(waitForTitle("Test visit confirmed", on: status, timeout: 10),
                      "Closing safety guidance must not change a test job")
        let reference = app.staticTexts["partner-test-execution-booking-id"]
        XCTAssertTrue(reference.waitForExistence(timeout: 15))
        let id = reference.label
        XCTAssertEqual(UUID(uuidString: id), expectedBookingId,
                       "The execution card must display the committed synthetic booking UUID")
        let service = app.staticTexts["partner-test-execution-service"]
        let startTime = app.staticTexts["partner-test-execution-start-time"]
        let endTime = app.staticTexts["partner-test-execution-end-time"]
        XCTAssertTrue(service.waitForExistence(timeout: 5))
        XCTAssertEqual(service.label, "Cabinet hinge repair")
        XCTAssertTrue(startTime.exists)
        XCTAssertTrue(endTime.exists)
        let originalStart = startTime.label
        let originalEnd = endTime.label
        XCTAssertTrue(originalStart.hasSuffix(" IST"))
        XCTAssertTrue(originalEnd.hasSuffix(" IST"))
        XCTAssertNotEqual(originalStart, originalEnd)
        let steps = [
            ("en-route", "Mark en route (test)", "Partner on the way (test)"),
            ("arrive", "Mark arrived (test)", "Partner arrived (test)"),
            ("start", "Start test work", "Work in progress (test)"),
            ("submit-completion", "Request test completion", "Waiting for customer confirmation (test)")
        ]
        for (action, label, expected) in steps {
            let button = app.buttons["partner-test-execution-\(action)"]
            XCTAssertTrue(button.waitForExistence(timeout: 15))
            for _ in 0..<4 {
                if button.isHittable { break }
                app.swipeUp()
            }
            XCTAssertTrue(button.isHittable)
            XCTAssertEqual(button.label, label)
            button.tap()
            XCTAssertTrue(waitForTitle(expected, on: status, timeout: 25))
            XCTAssertEqual(reference.label, id)
            XCTAssertEqual(service.label, "Cabinet hinge repair")
            XCTAssertEqual(startTime.label, originalStart)
            XCTAssertEqual(endTime.label, originalEnd)
        }
        XCTAssertFalse(app.buttons["partner-test-execution-confirm-completion"].exists)
        app.terminate()
    }

}

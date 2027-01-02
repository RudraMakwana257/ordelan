import XCTest

final class BookingPreviewUITests: XCTestCase {
    private let app = XCUIApplication()
    private let receipt = "Test request received"
    private let notConfirmed = "Your visit is not confirmed."
    private var bookingReference: XCUIElement {
        app.staticTexts["isolated-booking-id"]
    }

    override func setUp() {
        continueAfterFailure = false
        app.launch()
    }

    private func bookingAction(_ action: String) -> XCUIElement {
        app.buttons.matching(identifier: "isolated-booking-action-\(action)").firstMatch
    }

    private func displayedBookingID() -> String {
        XCTAssertTrue(bookingReference.exists, "The booking card must display its ID")
        let id = bookingReference.label
        XCTAssertNotNil(UUID(uuidString: id), "The booking card must display a booking UUID")
        return id
    }

    private func tapVisible(_ target: XCUIElement, named label: String, file: StaticString = #filePath, line: UInt = #line) {
        let scroll = app.scrollViews.firstMatch
        // Short drags don't skip the booking card between the service and Safety Help.
        for step in 0...16 {
            if target.exists && target.isHittable {
                XCTAssertEqual(target.label, label, file: file, line: line)
                target.tap()
                return
            }
            if step == 16 { break }
            let fromY = step < 8 ? 0.76 : 0.31
            let toY = step < 8 ? 0.46 : 0.62
            scroll.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: fromY))
                .press(forDuration: 0.05, thenDragTo: scroll.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: toY)))
        }
        let detail = app.buttons["catalogue-back"].exists
        let panel = app.staticTexts["Request a test visit"].exists
        let unavailable = app.buttons["We couldn’t check the request. Try again."].exists
        XCTFail("Missing reachable button: \(label); detail=\(detail), bookingPanel=\(panel), storageUnavailable=\(unavailable)", file: file, line: line)
    }

    private func openDetail(from source: XCUIElement, named label: String) {
        let detail = app.staticTexts["catalogue-service-heading"]
        let back = app.buttons["catalogue-back"]
        tapVisible(source, named: label)

        // A settling scroll can consume the first tap. Retry only this
        // navigation gesture, while the catalogue still owns the control.
        if !detail.waitForExistence(timeout: 5), !back.exists, source.exists, source.isHittable {
            XCTAssertEqual(source.label, label)
            source.tap()
        }

        let opened = detail.waitForExistence(timeout: 10)
        XCTAssertTrue(opened, "Service detail did not open from \(label); sourceVisible=\(source.exists), backVisible=\(back.exists)")
        XCTAssertEqual(detail.label, "Cabinet hinge repair")
        XCTAssertTrue(back.exists)
        XCTAssertEqual(back.label, "Back to catalogue")
        XCTAssertFalse(source.exists)
        XCTAssertFalse(app.staticTexts["catalogue-heading"].exists)
    }

    private func fixtureText(_ identifier: String, allowed: [String]) -> String {
        let marker = app.staticTexts.matching(identifier: identifier).firstMatch
        guard marker.exists else { return "missing" }
        let label = marker.label
        return allowed.contains(label) ? label : "unexpected"
    }

    func testRequestCommitsButAppShowsUncertainty() {
        let catalogue = app.staticTexts["catalogue-heading"]
        if !catalogue.waitForExistence(timeout: 45) {
            let bootstrap = fixtureText("isolated-booking-bootstrap", allowed: [
                "Preparing isolated booking test", "Test session unavailable",
                "Test session unavailable (read-session)", "Test session unavailable (consume-session)",
                "Test session unavailable (configure)"
            ])
            let render = fixtureText("isolated-booking-render-error", allowed: ["type-error", "range-error", "other-error"])
            let fixtureMounted = app.staticTexts["isolated-booking-transport"].exists
            XCTFail("Catalogue not ready; bootstrap=\(bootstrap), render=\(render), fixtureMounted=\(fixtureMounted)")
        }
        let service = app.buttons["catalogue-view-service"]
        openDetail(from: service, named: "View service")
        tapVisible(bookingAction("load-quote"), named: "Get a test quote")
        let reviewReady = app.staticTexts["Review your test quote"].waitForExistence(timeout: 15)
        let transport = app.staticTexts.matching(identifier: "isolated-booking-transport").firstMatch
        let state = transport.exists ? transport.label : "missing"
        let safeState = state.range(of: "^(not-started|waiting|network-error|HTTP [0-9]{1,3}( endpoint-mismatch)?|missing)$", options: .regularExpression) == nil ? "unexpected" : state
        let quoteUnavailable = app.staticTexts["No quote is available right now. Try again."].exists
        let render = app.staticTexts.matching(identifier: "isolated-booking-render-error").firstMatch
        let renderState = render.exists ? render.label : "none"
        let safeRenderState = ["type-error", "range-error", "other-error", "none"].contains(renderState) ? renderState : "unexpected"
        XCTAssertTrue(reviewReady, "Quote review missing; transport=\(safeState), quoteUnavailable=\(quoteUnavailable), render=\(safeRenderState)")
        XCTAssertTrue(app.staticTexts["Visit time"].exists)
        XCTAssertTrue(app.staticTexts["₹600.00"].exists, "Show the synthetic server price to exact paise")
        XCTAssertFalse(bookingReference.exists)
        tapVisible(bookingAction("send"), named: "Send test request")
        XCTAssertTrue(bookingAction("retry-send").waitForExistence(timeout: 15))
        XCTAssertFalse(app.staticTexts[receipt].exists)
        XCTAssertFalse(bookingReference.exists)
        app.terminate()
    }

    func testRelaunchRecoversThePendingRequestAndReopensSameID() {
        let next = app.buttons.matching(identifier: "catalogue-resume-request").firstMatch
        XCTAssertTrue(next.waitForExistence(timeout: 45), "Saved request must be reachable from catalogue")
        openDetail(from: next, named: "Resume test request")
        let retry = bookingAction("retry-send")
        XCTAssertTrue(retry.waitForExistence(timeout: 15))
        XCTAssertFalse(bookingAction("load-quote").exists)
        tapVisible(retry, named: "Retry same request")
        let savedReceipt = app.staticTexts[receipt]
        var receiptVisible = savedReceipt.waitForExistence(timeout: 15)
        if !receiptVisible,
           fixtureText("isolated-booking-replay", allowed: ["fetch-rejected"]) == "fetch-rejected",
           fixtureText("isolated-booking-transport", allowed: ["network-error"]) == "network-error",
           retry.exists, retry.isHittable {
            // Use the existing saved intent once more after a fixture network failure.
            XCTContext.runActivity(named: "Retry the saved request after a network failure") { _ in
                self.tapVisible(retry, named: "Retry same request")
            }
            receiptVisible = savedReceipt.waitForExistence(timeout: 15)
        }
        if !receiptVisible {
            let replay = app.staticTexts.matching(identifier: "isolated-booking-replay").firstMatch
            let replayState = replay.exists ? replay.label : "missing"
            let allowedReplay = ["not-started", "fetch-started", "fetch-rejected", "fetch-returned", "response-dropped", "missing"]
            let transport = app.staticTexts.matching(identifier: "isolated-booking-transport").firstMatch
            let state = transport.exists ? transport.label : "missing"
            let safeState = state.range(of: "^(not-started|waiting|network-error|HTTP [0-9]{1,3}( endpoint-mismatch)?|missing)$", options: .regularExpression) == nil ? "unexpected" : state
            let retryVisible = bookingAction("retry-send").exists
            let rejected = app.staticTexts["This request couldn’t be saved. Get a fresh quote."].exists
            let render = app.staticTexts.matching(identifier: "isolated-booking-render-error").firstMatch
            let renderState = render.exists ? render.label : "none"
            let safeRender = ["type-error", "range-error", "other-error", "none"].contains(renderState) ? renderState : "unexpected"
            XCTFail("Receipt missing after retry; replay=\(allowedReplay.contains(replayState) ? replayState : "unexpected"), transport=\(safeState), retry=\(retryVisible), rejected=\(rejected), render=\(safeRender)")
        }
        XCTAssertTrue(app.staticTexts[notConfirmed].exists)
        let initialBookingID = displayedBookingID()
        let freshRead = app.staticTexts.matching(identifier: "isolated-booking-read-completed").firstMatch
        XCTAssertFalse(freshRead.exists)
        tapVisible(bookingAction("reopen"), named: "Check request status")
        let unavailable = app.staticTexts["We couldn’t check the request. Try again."]
        XCTAssertTrue(unavailable.waitForExistence(timeout: 15), "The dropped status response must remain retryable")
        XCTAssertTrue(app.staticTexts["Last known test request details"].exists)
        XCTAssertEqual(displayedBookingID(), initialBookingID, "The known booking ID must stay visible")
        XCTAssertFalse(app.staticTexts["Test visit confirmed"].exists)
        XCTAssertFalse(app.staticTexts["isolated-booking-execution-step"].exists)
        XCTAssertFalse(bookingAction("load-quote").exists)
        XCTAssertFalse(freshRead.exists)
        tapVisible(bookingAction("reopen"), named: "Check request status")
        XCTAssertTrue(freshRead.waitForExistence(timeout: 15), "No successful status read after the tap")
        XCTAssertEqual(freshRead.label, "Read complete: " + initialBookingID)
        XCTAssertTrue(bookingReference.waitForExistence(timeout: 15))
        XCTAssertEqual(displayedBookingID(), initialBookingID)
        XCTAssertTrue(app.staticTexts[receipt].exists)
        XCTAssertTrue(app.staticTexts[notConfirmed].exists)
    }
    func testRelaunchShowsCommittedAssignment() {
        let next = app.buttons.matching(identifier: "catalogue-resume-request").firstMatch
        XCTAssertTrue(next.waitForExistence(timeout: 45))
        openDetail(from: next, named: "Resume test request")
        let status = bookingAction("reopen")
        XCTAssertTrue(status.waitForExistence(timeout: 15))
        let confirmed = app.staticTexts["Test visit confirmed"]
        XCTAssertFalse(confirmed.exists)
        XCTAssertFalse(bookingAction("retry-send").exists)
        let freshRead = app.staticTexts.matching(identifier: "isolated-booking-read-completed").firstMatch
        XCTAssertFalse(freshRead.exists)
        tapVisible(status, named: "Check request status")
        let unavailable = app.staticTexts["We couldn’t check the request. Try again."]
        var confirmationVisible = confirmed.waitForExistence(timeout: 15)
        if !confirmationVisible,
           !freshRead.exists, unavailable.exists, status.exists,
           fixtureText("isolated-booking-transport", allowed: ["network-error"]) == "network-error" {
            // Retry only the explicit status read, after the fixture reports a transport failure.
            XCTContext.runActivity(named: "Retry the assignment read after a network failure") { _ in
                self.tapVisible(status, named: "Check request status")
            }
            confirmationVisible = confirmed.waitForExistence(timeout: 15)
        }
        if !confirmationVisible {
            let transport = fixtureText("isolated-booking-transport", allowed: ["not-started", "waiting", "network-error", "HTTP 200", "HTTP 401", "HTTP 403", "HTTP 404", "HTTP 503"])
            let render = fixtureText("isolated-booking-render-error", allowed: ["type-error", "range-error", "other-error"])
            XCTFail("Assignment receipt missing; transport=\(transport), readCompleted=\(freshRead.exists), retryVisible=\(status.exists), unavailable=\(unavailable.exists), render=\(render)")
        }
        XCTAssertTrue(app.staticTexts["Confirmed for this test only. No real visit is scheduled."].exists)
        XCTAssertTrue(freshRead.exists)
        XCTAssertEqual(freshRead.label, "Read complete: " + displayedBookingID())
        XCTAssertFalse(app.staticTexts[notConfirmed].exists)
    }

    func testRelaunchConfirmsCompletedTestVisit() {
        let next = app.buttons.matching(identifier: "catalogue-resume-request").firstMatch
        XCTAssertTrue(next.waitForExistence(timeout: 45))
        openDetail(from: next, named: "Resume test request")
        let freshRead = app.staticTexts.matching(identifier: "isolated-booking-read-completed").firstMatch
        let confirm = bookingAction("confirm-completion")
        XCTAssertFalse(freshRead.exists)
        XCTAssertFalse(confirm.exists, "Completion must wait for a verified status read")
        tapVisible(bookingAction("reopen"), named: "Check request status")
        XCTAssertTrue(app.staticTexts["Waiting for customer confirmation (test)"].waitForExistence(timeout: 20))
        let step = app.staticTexts["isolated-booking-execution-step"]
        XCTAssertTrue(step.waitForExistence(timeout: 5))
        XCTAssertEqual(step.label, "Step 5 of 6")
        XCTAssertFalse(app.staticTexts["Test visit completed"].exists)
        let id = displayedBookingID()
        XCTAssertTrue(freshRead.waitForExistence(timeout: 5), "Completion requires a successful status read")
        XCTAssertEqual(freshRead.label, "Read complete: " + id,
                       "The successful status read must match the booking being confirmed")
        tapVisible(confirm, named: "Confirm test completion")
        XCTAssertTrue(app.staticTexts["Test visit completed"].waitForExistence(timeout: 25))
        XCTAssertEqual(step.label, "Step 6 of 6")
        XCTAssertEqual(displayedBookingID(), id)
        XCTAssertFalse(confirm.exists)
        app.terminate()
    }

    func testRelaunchShowsCompletedTestVisit() {
        let next = app.buttons.matching(identifier: "catalogue-resume-request").firstMatch
        XCTAssertTrue(next.waitForExistence(timeout: 45))
        openDetail(from: next, named: "Resume test request")
        tapVisible(bookingAction("reopen"), named: "Check request status")
        XCTAssertTrue(app.staticTexts["Test visit completed"].waitForExistence(timeout: 20))
        let step = app.staticTexts["isolated-booking-execution-step"]
        XCTAssertTrue(step.waitForExistence(timeout: 5))
        XCTAssertEqual(step.label, "Step 6 of 6")
        XCTAssertEqual(app.staticTexts["isolated-booking-read-completed"].label, "Read complete: " + displayedBookingID())
        XCTAssertFalse(bookingAction("confirm-completion").exists)
    }

}

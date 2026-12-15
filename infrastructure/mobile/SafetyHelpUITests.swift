import CoreGraphics
import Foundation
import XCTest

final class SafetyHelpUITests: XCTestCase {
    override func setUp() {
        super.setUp()
        continueAfterFailure = false
    }

    func testBundledSafetyHelpBackAndHindiPersistence() {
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

        XCTAssertTrue(trigger.isHittable)
        trigger.tap()
        selectHindi(in: app)
        let hindiLanguage = languageHeading(in: app, label: "जानकारी की भाषा")
        XCTAssertTrue(hindiLanguage.waitForExistence(timeout: 10))
        let hindiBack = app.buttons["वापस"]
        for _ in 0..<4 {
            if hindiBack.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(hindiBack.isHittable)
        hindiBack.tap()
        let hindiTrigger = app.buttons["सुरक्षा के लिए तुरंत मदद"]
        XCTAssertTrue(hindiTrigger.waitForExistence(timeout: 10))
        XCTAssertFalse(hindiLanguage.exists)

        app.terminate()
        app.launch()
        XCTAssertTrue(hindiTrigger.waitForExistence(timeout: 15))
        XCTAssertTrue(hindiTrigger.isHittable)
        hindiTrigger.tap()
        XCTAssertTrue(hindiLanguage.waitForExistence(timeout: 10))
    }

    private func languageHeading(in app: XCUIApplication, label: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(
            format: "identifier == %@ AND label == %@", "safety-help-language-heading", label
        )).firstMatch
    }

    private func selectHindi(in app: XCUIApplication) {
        let choice = app.descendants(matching: .any).matching(NSPredicate(
            format: "identifier == %@ AND label == %@", "safety-help-language-hi", "हिन्दी"
        )).firstMatch
        scrollTo(in: app) { choice.isHittable }
        XCTAssertTrue(choice.isHittable, "The exact Hindi control must be reachable")
        choice.tap()
    }

    private func scrollTo(in app: XCUIApplication, until reached: () -> Bool) {
        let scrollView = app.scrollViews.firstMatch
        guard scrollView.exists else { return }
        let lower = scrollView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.68))
        let upper = scrollView.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.34))
        for (start, end) in [(lower, upper), (upper, lower)] {
            for _ in 0..<12 {
                if reached() { return }
                start.press(forDuration: 0.06, thenDragTo: end)
            }
        }
    }

    private func isWithinViewport(_ label: XCUIElement, in app: XCUIApplication) -> Bool {
        let scrollView = app.scrollViews.firstMatch
        guard scrollView.exists, label.exists else { return false }
        let frame = label.frame
        return !frame.isEmpty && scrollView.frame.contains(frame)
    }

    func testHindiSafetyHelpAndBackAtMaximumTextSize() {
        let app = XCUIApplication()
        app.launch()

        let englishTrigger = app.buttons["Urgent safety help"]
        let hindiTrigger = app.buttons["सुरक्षा के लिए तुरंत मदद"]
        let english = englishTrigger.waitForExistence(timeout: 5)
        let initialTrigger = english ? englishTrigger : hindiTrigger
        XCTAssertTrue(initialTrigger.waitForExistence(timeout: 15))
        scrollTo(in: app) { initialTrigger.isHittable }
        XCTAssertTrue(initialTrigger.isHittable)
        initialTrigger.tap()

        XCTAssertTrue(app.staticTexts[english ? "Urgent safety help" : "सुरक्षा के लिए तुरंत मदद"]
            .waitForExistence(timeout: 10), "The Safety Help panel must be open")
        if english { selectHindi(in: app) }

        let language = languageHeading(in: app, label: "जानकारी की भाषा")
        scrollTo(in: app) { isWithinViewport(language, in: app) }
        XCTAssertTrue(isWithinViewport(language, in: app), "The Hindi language label must fit in the scroll viewport")
        let back = app.buttons["वापस"]
        scrollTo(in: app) { back.isHittable }
        XCTAssertTrue(back.isHittable)
        back.tap()
        XCTAssertTrue(hindiTrigger.waitForExistence(timeout: 10))
        scrollTo(in: app) { hindiTrigger.isHittable }
        XCTAssertTrue(hindiTrigger.isHittable)
        XCTAssertFalse(language.exists)
    }
}

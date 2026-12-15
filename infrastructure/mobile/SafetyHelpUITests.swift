import CoreGraphics
import Foundation
import XCTest

final class SafetyHelpUITests: XCTestCase {
    override func setUp() {
        super.setUp()
        continueAfterFailure = false
    }

    func testBundledSafetyHelpAllLanguagesAndRestartPersistence() {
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

        verifyAdditionalLanguages(in: app)
        scrollTo(in: app) { trigger.isHittable }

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

    private func verifyAdditionalLanguages(in app: XCUIApplication) {
        let localeChecks: [(id: String, choice: String, title: String, heading: String, back: String)] = [
            ("hi-Latn", "Hinglish", "Safety ke liye turant madad", "Jaankari ki language", "Wapas"),
            ("gu-Latn", "Gujlish", "Safety mate tatkalik madad", "Mahiti ni language", "Pachha jao"),
            ("gu", "ગુજરાતી", "સલામતી માટે તાત્કાલિક મદદ", "માહિતીની ભાષા", "પાછા જાઓ"),
            ("en", "English", "Urgent safety help", "Guidance language", "Back")
        ]
        var previousTitle = "Urgent safety help"
        for locale in localeChecks {
            let trigger = app.buttons[previousTitle]
            XCTAssertTrue(trigger.waitForExistence(timeout: 10), "Missing pre-switch trigger for \(locale.id)")
            scrollTo(in: app) { trigger.isHittable }
            XCTAssertTrue(trigger.isHittable)
            trigger.tap()

            selectLanguage(in: app, id: locale.id, label: locale.choice)
            let heading = languageHeading(in: app, label: locale.heading)
            XCTAssertTrue(heading.waitForExistence(timeout: 10), "Missing translated heading for \(locale.id)")
            let back = app.buttons[locale.back]
            scrollTo(in: app) { back.isHittable }
            XCTAssertTrue(back.isHittable, "Missing translated Back for \(locale.id)")
            back.tap()
            let updatedTrigger = app.buttons[locale.title]
            XCTAssertTrue(updatedTrigger.waitForExistence(timeout: 10))
            XCTAssertFalse(heading.exists)
            if locale.id == "gu" {
                app.terminate()
                app.launch()
                XCTAssertTrue(updatedTrigger.waitForExistence(timeout: 15), "Gujarati must survive relaunch")
            }
            previousTitle = locale.title
        }
    }

    private func selectHindi(in app: XCUIApplication) {
        selectLanguage(in: app, id: "hi", label: "हिन्दी")
    }

    private func selectLanguage(in app: XCUIApplication, id: String, label: String) {
        let choice = app.descendants(matching: .any).matching(NSPredicate(
            format: "identifier == %@ AND label == %@", "safety-help-language-\(id)", label
        )).firstMatch
        scrollTo(in: app) { choice.isHittable }
        XCTAssertTrue(choice.isHittable, "The exact \(id) control must be reachable")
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

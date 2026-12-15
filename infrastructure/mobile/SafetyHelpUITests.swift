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
        let hindiChoice = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label == %@", "हिन्दी")).firstMatch
        for _ in 0..<4 {
            if hindiChoice.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(hindiChoice.isHittable)
        hindiChoice.tap()

        let hindiLanguage = app.staticTexts["जानकारी की भाषा"]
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

    private func scrollTo(_ element: XCUIElement, in app: XCUIApplication) {
        for _ in 0..<8 {
            if element.isHittable { return }
            app.swipeUp()
        }
        for _ in 0..<8 {
            if element.isHittable { return }
            app.swipeDown()
        }
    }

    func testHindiSafetyHelpAndBackAtMaximumTextSize() {
        let app = XCUIApplication()
        app.launch()

        let englishTrigger = app.buttons["Urgent safety help"]
        let hindiTrigger = app.buttons["सुरक्षा के लिए तुरंत मदद"]
        let english = englishTrigger.waitForExistence(timeout: 5)
        let initialTrigger = english ? englishTrigger : hindiTrigger
        XCTAssertTrue(initialTrigger.waitForExistence(timeout: 15))
        scrollTo(initialTrigger, in: app)
        XCTAssertTrue(initialTrigger.isHittable)
        initialTrigger.tap()

        if english {
            let hindiChoice = app.descendants(matching: .any)
                .matching(NSPredicate(format: "label == %@", "हिन्दी")).firstMatch
            scrollTo(hindiChoice, in: app)
            XCTAssertTrue(hindiChoice.isHittable)
            hindiChoice.tap()
        }

        let language = app.staticTexts["जानकारी की भाषा"]
        scrollTo(language, in: app)
        XCTAssertTrue(language.isHittable)
        let back = app.buttons["वापस"]
        scrollTo(back, in: app)
        XCTAssertTrue(back.isHittable)
        back.tap()
        XCTAssertTrue(hindiTrigger.waitForExistence(timeout: 10))
        scrollTo(hindiTrigger, in: app)
        XCTAssertTrue(hindiTrigger.isHittable)
        XCTAssertFalse(language.exists)
    }
}

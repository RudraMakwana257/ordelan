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
}

import CoreGraphics
import Foundation
import XCTest

final class SafetyHelpUITests: XCTestCase {
    private var lastLanguageTap = "none"

    override func setUp() {
        super.setUp()
        continueAfterFailure = false
        lastLanguageTap = "none"
    }

    func testBundledSafetyHelpAllLanguagesAndRestartPersistence() {
        let app = XCUIApplication()
        app.launch()

        openPanel(in: app, title: "Urgent safety help")
        assertLanguageHeading("Guidance language", in: app)
        closePanel(in: app, backLabel: "Back", title: "Urgent safety help")

        verifyAdditionalLanguages(in: app)

        openPanel(in: app, title: "Urgent safety help")
        selectHindi(in: app)
        assertLanguageHeading("जानकारी की भाषा", in: app)
        let hindiTitle = "सुरक्षा के लिए तुरंत मदद"
        closePanel(in: app, backLabel: "वापस", title: hindiTitle)

        app.terminate()
        app.launch()
        openPanel(in: app, title: hindiTitle)
        assertLanguageHeading("जानकारी की भाषा", in: app)
    }

    private func waitForLabel(
        _ expected: String, on element: XCUIElement, timeout: TimeInterval
    ) -> Bool {
        return waitForOneOfLabels([expected], on: element, timeout: timeout)
    }

    private func waitForOneOfLabels(
        _ expected: [String], on element: XCUIElement, timeout: TimeInterval
    ) -> Bool {
        let predicate = NSCompoundPredicate(orPredicateWithSubpredicates: expected.map {
            NSPredicate(format: "exists == true AND label == %@", $0)
        })
        let labelChange = XCTNSPredicateExpectation(predicate: predicate, object: element)
        return XCTWaiter.wait(for: [labelChange], timeout: timeout) == .completed
    }

    private func assertLabel(
        _ expected: String, on element: XCUIElement, timeout: TimeInterval = 10,
        diagnostics: (() -> String)? = nil,
        file: StaticString = #filePath, line: UInt = #line
    ) {
        guard !waitForLabel(expected, on: element, timeout: timeout) else { return }
        // The final UI snapshot can already contain the expected label.
        let observed = element.exists ? element.label : "missing element"
        guard observed != expected else { return }
        XCTAssertEqual(observed, expected, diagnostics?() ?? "", file: file, line: line)
    }

    private func assertLanguageHeading(
        _ expected: String, in app: XCUIApplication,
        file: StaticString = #filePath, line: UInt = #line
    ) {
        assertLabel(expected, on: app.staticTexts["safety-help-language-heading"],
            diagnostics: { self.languageControlDiagnostics(in: app) }, file: file, line: line)
    }

    // On a failed locale assertion, distinguish an unchanged accessibility
    // selection from a control that moved, disappeared, or became unreachable.
    // Only report the five fixed Safety Help controls, never the app hierarchy.
    private func languageControlDiagnostics(in app: XCUIApplication) -> String {
        let viewport = app.scrollViews.firstMatch
        let viewportFrame = viewport.exists ? String(describing: viewport.frame) : "missing"
        let choices = ["en", "hi", "gu", "hi-Latn", "gu-Latn"].map { id -> String in
            let identifier = "safety-help-language-\(id)"
            let matches = app.descendants(matching: .any).matching(identifier: identifier)
            let count = matches.count
            guard count > 0 else { return "\(id):missing" }
            let choice = matches.firstMatch
            guard choice.exists else { return "\(id):disappeared" }
            let rawValue = String(describing: choice.value ?? "")
            let knownValues = ["0", "1", "checked", "unchecked", "mixed", "selected", "not selected"]
            let value = rawValue.isEmpty ? "none" : (knownValues.contains(rawValue) ? rawValue : "other")
            return "\(id):count=\(count),selected=\(choice.isSelected),value=\(value)," +
                "hittable=\(choice.isHittable),frame=\(choice.frame)"
        }
        return "Safety Help locale diagnostics: lastTap=\(lastLanguageTap); viewport=\(viewportFrame); " +
            choices.joined(separator: "; ")
    }

    private func openPanel(in app: XCUIApplication, title: String) {
        openPanel(in: app, titles: [title])
    }

    private func openPanel(in app: XCUIApplication, titles: [String]) {
        let trigger = app.buttons["safety-help-trigger"]
        guard waitForOneOfLabels(titles, on: trigger, timeout: 15) ||
            (trigger.exists && titles.contains(trigger.label)) else {
            XCTFail("Expected one of the supported Safety Help trigger titles: \(titles)")
            return
        }
        scrollTo(in: app) { isWithinViewport(trigger, in: app) && trigger.isHittable }
        XCTAssertTrue(isWithinViewport(trigger, in: app), "The Safety Help trigger must be fully visible")
        XCTAssertTrue(trigger.isHittable, "The Safety Help trigger must be reachable")
        let heading = app.staticTexts["safety-help-panel-heading"]
        let center = trigger.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        center.tap()
        if waitForOneOfLabels(titles, on: heading, timeout: 4) { return }
        // Only retry while the panel is still closed and the same trigger
        // remains reachable with an allowed title (locale restore may finish).
        if !heading.exists, isWithinViewport(trigger, in: app), trigger.isHittable,
           titles.contains(trigger.label) {
            XCTContext.runActivity(named: "Retry the unchanged Safety Help trigger at its native hit point") { _ in
                // Repeating the frame center can miss the same reachable button
                // after relaunch. Let XCTest choose the button's hit point.
                trigger.tap()
            }
        }
        guard !waitForOneOfLabels(titles, on: heading, timeout: 10) else { return }
        let observed = heading.exists ? heading.label : "missing element"
        XCTAssertTrue(titles.contains(observed), "Expected Safety Help heading in \(titles), got \(observed)")
    }

    private func closePanel(in app: XCUIApplication, backLabel: String, title: String) {
        let back = app.buttons["safety-help-back"]
        let trigger = app.buttons["safety-help-trigger"]
        let heading = app.staticTexts["safety-help-panel-heading"]
        scrollTo(in: app) { isWithinViewport(back, in: app) && back.isHittable }
        XCTAssertTrue(isWithinViewport(back, in: app), "The Safety Help Back control must be fully visible")
        XCTAssertTrue(back.isHittable, "The Safety Help Back control must be reachable")
        XCTAssertEqual(back.label, backLabel)
        let center = back.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        center.tap()
        if !waitForLabel(title, on: trigger, timeout: 4),
           !trigger.exists, heading.exists, heading.label == title,
           isWithinViewport(back, in: app), back.isHittable, back.label == backLabel {
            XCTContext.runActivity(named: "Retry the unchanged Safety Help Back control at its native hit point") { _ in
                back.tap()
            }
        }
        assertLabel(title, on: trigger)
        XCTAssertFalse(app.staticTexts["safety-help-language-heading"].exists)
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
            openPanel(in: app, title: previousTitle)
            selectLanguage(in: app, id: locale.id, label: locale.choice, expectedHeading: locale.heading)
            assertLanguageHeading(locale.heading, in: app)
            closePanel(in: app, backLabel: locale.back, title: locale.title)
            if locale.id == "gu" {
                app.terminate()
                app.launch()
                assertLabel(locale.title, on: app.buttons["safety-help-trigger"], timeout: 15)
            }
            previousTitle = locale.title
        }
    }

    private func selectHindi(in app: XCUIApplication) {
        selectLanguage(in: app, id: "hi", label: "हिन्दी", expectedHeading: "जानकारी की भाषा")
    }

    private func selectLanguage(in app: XCUIApplication, id: String, label: String, expectedHeading: String) {
        let heading = app.staticTexts["safety-help-language-heading"]
        let previous = heading.exists ? heading.label : nil
        let identifier = "safety-help-language-\(id)"
        let choice = app.descendants(matching: .any).matching(identifier: identifier).firstMatch
        scrollTo(in: app) { isWithinViewport(choice, in: app) && choice.isHittable }
        XCTAssertTrue(isWithinViewport(choice, in: app), "The exact \(id) control must be fully visible")
        XCTAssertTrue(choice.isHittable, "The exact \(id) control must be reachable")
        XCTAssertEqual(choice.identifier, identifier)
        let expectedLabel = "\(expectedHeading): \(label)"
        XCTAssertEqual(choice.label, expectedLabel)
        // XCTest exposes the React Native radio control as Other. Tap the
        // center of the verified control instead of its inferred hit point.
        let center = choice.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        lastLanguageTap = "\(id):center,frame=\(choice.frame),selected=\(choice.isSelected)"
        center.tap()
        if !waitForLabel(expectedHeading, on: heading, timeout: 4),
           let previous, heading.exists, heading.label == previous,
           isWithinViewport(choice, in: app), choice.isHittable,
           choice.identifier == identifier, choice.label == expectedLabel {
            XCTContext.runActivity(named: "Retry the unchanged \(id) language selection at its native hit point") { _ in
                // A second tap at the same frame center can miss the same radio.
                self.lastLanguageTap = "\(id):native,frame=\(choice.frame),selected=\(choice.isSelected)"
                choice.tap()
            }
        }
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

    private func isWithinViewport(_ element: XCUIElement, in app: XCUIApplication) -> Bool {
        let scrollView = app.scrollViews.firstMatch
        guard scrollView.exists, element.exists else { return false }
        let frame = element.frame
        return !frame.isEmpty && scrollView.frame.contains(frame)
    }

    func testHindiSafetyHelpAndBackAtMaximumTextSize() {
        let app = XCUIApplication()
        app.launch()

        let trigger = app.buttons["safety-help-trigger"]
        let englishTitle = "Urgent safety help"
        let hindiTitle = "सुरक्षा के लिए तुरंत मदद"
        // The previous test may have saved Hindi. A slow lookup is not evidence
        // of English. Wait for a supported label after revealing the trigger.
        XCTAssertTrue(trigger.waitForExistence(timeout: 15))
        scrollTo(in: app) { trigger.isHittable }
        guard trigger.isHittable else {
            XCTFail("The Safety Help trigger must be reachable at maximum text size")
            return
        }
        // Keep both supported titles valid through the actual panel open.
        // A late locale restoration can change the label after the first read.
        openPanel(in: app, titles: [englishTitle, hindiTitle])
        let heading = app.staticTexts["safety-help-panel-heading"]
        if heading.label != hindiTitle { selectHindi(in: app) }

        let language = app.staticTexts["safety-help-language-heading"]
        scrollTo(in: app) { isWithinViewport(language, in: app) }
        XCTAssertTrue(isWithinViewport(language, in: app), "The Hindi language label must fit in the scroll viewport")
        assertLanguageHeading("जानकारी की भाषा", in: app)
        closePanel(in: app, backLabel: "वापस", title: hindiTitle)
        scrollTo(in: app) { trigger.isHittable }
        XCTAssertTrue(trigger.isHittable)
    }
}

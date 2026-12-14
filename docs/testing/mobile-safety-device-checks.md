# Installed-device checks for Safety Help

Run this card on both the customer and partner apps, on Android with TalkBack
and iOS with VoiceOver. Use a local or approved development build with an
embedded bundle, not a Metro session for cold offline tests. Use synthetic data
and do not sign into a live account. The standard build exports bundles but does
not create an installable app or execute native accessibility behavior.

**Status:** physical devices and language review are pending. A bundle export,
emulator check, or ICU test is separate evidence, not a substitute. This card
covers the current Safety Help slice of T11, T12 and T21, not the installed-app
release checks in full.

## Run on each app and platform

1. **Cold offline access:** Install the test build, launch once, and confirm the
   build identity. Close it, turn on airplane mode with Wi-Fi off, then relaunch.
   Open Safety Help without signing in. The instructions and contact must be
   visible without an account or network.
2. **Focus:** With the screen reader on, focus the safety trigger. Opening the
   panel should move accessibility focus to the heading once. Explore the
   controls in order. Activate Back and confirm focus returns to the safety
   trigger. Repeat. Initial load and a language change should not move focus
   to an unrelated element or replay the heading announcement.
   On Android, repeat once using the system Back button or gesture while the
   panel is open. It should close the panel and restore focus to the trigger.
   With the panel already closed, system Back should keep its normal app
   navigation behavior.
3. **Language and large text:** Preview English, Hindi, Gujarati, Hinglish and
   Gujlish. Check the guidance, contact, action and Back at large text sizes.
   Select a non-default language, close the app fully and reopen offline.
   Confirm the selection persisted. Have a fluent reviewer record any unclear
   or misleading wording separately. A rendered string is not a language review.
4. **Dialer:** Check the displayed contact and guidance without activating the dialer. Never place a
   real emergency call. Exercise the button only in an approved test environment
   that can safely suppress or intercept outgoing calls. Verify one dialer
   request for rapid taps, visible fallback if handoff fails, ability to retry,
   and no stale alert on a reopened panel. In the controlled Android setup,
   also close the panel with system Back while a handoff is pending; reopen it
   and verify a late failure from the prior attempt does not appear. If a
   controlled environment is unavailable, mark the dialer cases blocked.

## Record evidence

Copy one row per app, device, locale and case. Use a scenario or defect ID instead
of names, personal phone numbers, location, account details or production data.

| Source SHA / build ID | App | Device model / OS | Locale | Screen reader / text size / network | Case | Result (pass, fail, blocked, not run) | Evidence or defect ID |
| --------------------- | --- | ----------------- | ------ | ----------------------------------- | ---- | ------------------------------------- | --------------------- |
|                       |     |                   |        |                                     |      |                                       |                       |

A failed or blocked case stays open with a reproducible observation or missing
prerequisite. Keep the evidence with the
[acceptance matrix](acceptance-matrix.md) and leave the
[release checklist](../operations/launch-checklist.md) unchecked until its
requirements have actually been verified.

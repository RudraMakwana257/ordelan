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

## Existing CI evidence

These checks cover the customer and partner apps on the source revisions below.
They establish a simulator baseline, not physical-device acceptance.

| Platform                             | Verified behavior                                                                                                                                                                                                                                                                                | Source revision and run                                                                                                                                                                                                                                                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android (API 36 emulator) | With airplane mode on, Wi-Fi and mobile data disabled, and no Metro connection, both apps opened Safety Help and switched among English, Hinglish, Gujlish, Gujarati and Hindi. Gujarati and Hindi each persisted after force-stop and relaunch. Android system Back still closed the panel. No dialer action was activated. These are emulator checks, not native-speaker, screen-reader or physical-device evidence. | [Customer log](https://github.com/RudraMakwana257/ordelan/actions/runs/49520395500/job/152458062177) · [Partner log](https://github.com/RudraMakwana257/ordelan/actions/runs/49520395500/job/152458061760) · [Tested source](https://github.com/RudraMakwana257/ordelan/commit/c131a60431e6fa840c805a206691be72d7e2bf1c) |
| Android (API 36, maximum font)       | With font scale at 2.0, both offline apps reopened Hindi Safety Help, reached the language label, and returned using the in-panel Back control. This did not verify clipping, screen-reader speech, or physical devices.                                                                         | [`2bd26cc`](https://github.com/RudraMakwana257/ordelan/commit/2bd26ccbb2d0e24f457cddce70170f5caee2ba59), [Android smoke](https://github.com/RudraMakwana257/ordelan/actions/runs/49415080958)                                                                                                                                          |
| iOS (iPhone simulator)               | Both bundled Release apps launched without Metro, opened Safety Help, switched to Hindi, returned via the in-panel Back button, and reopened Safety Help in Hindi after relaunch. The dialer was not activated. Network isolation, large text, VoiceOver, and physical devices were not checked. | [`b55b85a`](https://github.com/RudraMakwana257/ordelan/commit/b55b85abbfd1c5441748303ed2c30d0c994168b9), [customer simulator log](https://github.com/RudraMakwana257/ordelan/actions/runs/49439541720/job/152185113246), [partner simulator log](https://github.com/RudraMakwana257/ordelan/actions/runs/49439541720/job/152185113588) |
| iOS (iPhone simulator, maximum text) | After the simulator reported its largest accessibility text category, both apps reached the Hindi guidance-language label in the scroll viewport and returned using the in-panel Back button. This did not verify full-screen clipping, network isolation, VoiceOver, or physical devices.       | [`6a2cf61`](https://github.com/RudraMakwana257/ordelan/commit/6a2cf61d5b7ce7ced4acffccb11498ad37aa013e), [customer simulator log](https://github.com/RudraMakwana257/ordelan/actions/runs/49451672370/job/152226388863), [partner simulator log](https://github.com/RudraMakwana257/ordelan/actions/runs/49451672370/job/152226388467) |

Changes to either mobile app, shared mobile runtime source, or root build inputs such as the dependency lockfile start both checks on pull requests. Shared mobile test-only changes do not start the native checks.

For another revision, manually dispatch the [Android test APK smoke](../../.github/workflows/android-test-apk.yml)
or [iOS simulator launch smoke](../../.github/workflows/ios-simulator.yml) workflow
on the intended branch. Confirm the source SHA in both job logs. These workflows
do not upload installable builds. Follow the checks below on approved physical
devices with separately prepared test builds.

## Build the Android test APKs locally

On an Android build machine, use a fresh checkout of the intended source revision,
the project's pinned Node and pnpm, JDK 21, and an Android SDK with platform
`android-37.0`, Build Tools `37.0.0`, and NDK `27.1.12297006`. Set
`JAVA_HOME` and `ANDROID_HOME` and accept the SDK licenses on that machine.
From the repository root:

```bash
pnpm install --frozen-lockfile
bash infrastructure/mobile/build-android-test-apk.sh customer-mobile
bash infrastructure/mobile/build-android-test-apk.sh partner-mobile
```

The same helper runs in Android CI. Each command prints the local APK path,
source revision, and checksum after verifying the signature, local app ID,
embedded bundle, and packaged architectures. It does not install or upload
anything. Use the local test builds only on approved test devices, not for
production distribution. If a retry is needed, use a fresh worktree at the
same source revision rather than rerunning over generated native files.

## Prepare a local iPhone test build

This is an unverified device-build procedure, not a physical-device result.
Use an approved Mac, connected test iPhone, existing team authorized to sign
the local test identifiers, and the repository's pinned Node and pnpm. Use the
same Xcode version as the simulator workflow where it supports the test iPhone,
and CocoaPods. Start with a fresh checkout at the recorded source revision.
Generate the iOS workspace without changing the tracked app configuration:

```bash
(
  if ! pnpm install --frozen-lockfile; then
    printf '%s\n' 'Workspace dependency install failed; neither iPhone workspace was prepared.' >&2
    exit 1
  fi

  prepare_ios_workspace() (
    cd "apps/$1" || exit 1
    pnpm exec expo prebuild --platform ios --no-install || exit 1
    cd ios || exit 1
    pod install
  )

  status=0
  for app in customer-mobile partner-mobile; do
    if prepare_ios_workspace "$app"; then
      printf '%s\n' "$app: workspace prepared"
    else
      printf '%s\n' "$app: workspace preparation failed; do not open it" >&2
      status=1
    fi
  done
  exit "$status"
)
```

Continue only with an app explicitly reported as prepared. Use a new worktree
before retrying an app that stopped with a partially generated workspace.

Open `apps/customer-mobile/ios/Ordelan.xcworkspace` for Customer or
`apps/partner-mobile/ios/OrdelanPartner.xcworkspace` for Partner. In Xcode, select
the app scheme, not a Pods or test scheme. Under **Edit Scheme → Run**, set the
build configuration to **Release** to exercise the bundled app without Metro.
For **Signing & Capabilities**, use development signing with the already
approved team. Keep the local bundle identifiers
`in.ordelan.local.customer` and `in.ordelan.local.partner`. If Xcode cannot sign
these identifiers, record provisioning as blocked and stop. Do not switch to
a production identifier, buy a membership, export an archive, or upload a build.

Enable Developer Mode only on the approved test iPhone if needed. Select that
iPhone as the run destination and use **Product → Run** for each app. Stop the
Xcode session after installation and launch each app from its home-screen icon.
With Metro stopped and Xcode disconnected, run the cold-offline check below.
Record the source SHA, app bundle ID, iOS and Xcode versions, and outcome without
recording account credentials, team identifiers or device serial numbers.
Treat the two apps independently.

[Expo local builds](https://docs.expo.dev/guides/local-app-development/) ·
[Apple device signing and running](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices) ·
[Apple Developer Mode](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)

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
   and no stale alert on a reopened panel. If a controlled environment is
   unavailable, mark the dialer cases blocked.

   For the Android late-failure case, use an approved test setup that prevents
   outgoing calls and can hold and reject the original handoff. Start a handoff,
   press system Back while it is pending, and reopen Safety Help. Then trigger
   the rejection and record that the setup confirmed delivery of the original
   rejection after reopening. Pass only if that rejection was confirmed and no
   stale alert appears in the reopened panel. Mark this case blocked if the
   setup cannot safely induce or confirm the late rejection.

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

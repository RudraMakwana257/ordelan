# Sourced by the checked-in disposable iOS runner, never by either app.
partner_app_dir=apps/partner-mobile
partner_bundle=in.ordelan.local.partner

prepare_native_partner() {
  test ! -e "$partner_app_dir/ios"
  cp "$partner_app_dir/package.json" "$d/partner-package.json"
  node --input-type=module - <<'JS'
import fs from "node:fs";
const path = "apps/partner-mobile/package.json";
const manifest = JSON.parse(fs.readFileSync(path, "utf8"));
manifest.main = "test-preview/entry.tsx";
fs.writeFileSync(path, JSON.stringify(manifest, null, 2) + "\n");
JS
  (cd "$partner_app_dir"
    pnpm exec tsc --project tsconfig.test-preview.json
    pnpm exec expo prebuild --platform ios --no-install
    cd ios
    pod install
    ruby "$d/add-target.rb" OrdelanPartner.xcodeproj OrdelanPartner "$partner_bundle" "$SUPPORT_DIR/PartnerOfferUITests.swift"
    xcodebuild -workspace OrdelanPartner.xcworkspace -scheme SafetyHelpUITests -configuration Debug \
      -sdk iphonesimulator -destination "id=$device" -derivedDataPath "$d/partner-build" -jobs 2 \
      -parallel-testing-enabled NO CODE_SIGNING_ALLOWED=NO build-for-testing -quiet
  )
  local app="$d/partner-build/Build/Products/Debug-iphonesimulator/OrdelanPartner.app"
  test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Info.plist")" = "$partner_bundle"
  xcrun simctl install "$device" "$app"
}

run_native_partner() {
  local booking_id=$1 container operator_fixture="$d/dispatch-operator-session.json"
  NODE_EXTRA_CA_CERTS="$d/ca.pem" node "$SUPPORT_DIR/native-partner-offer.mjs" prepare \
    "$operator_fixture" "$d/simulator-session.json" "$booking_id" "$d/partner-session.json"
  container=$(xcrun simctl get_app_container "$device" "$partner_bundle" data)
  python3 "$SUPPORT_DIR/provision-ios-simulator-booking.py" --partner "$d/partner-session.json" "$container"
  stop_preview_metro
  start_preview_metro "$partner_app_dir"
  (cd "$partner_app_dir/ios"
    TEST_RUNNER_ORDELAN_EXPECTED_BOOKING_ID="$booking_id" \
      xcodebuild -workspace OrdelanPartner.xcworkspace -scheme SafetyHelpUITests -configuration Debug \
      -sdk iphonesimulator -destination "id=$device" -derivedDataPath "$d/partner-build" -jobs 2 \
      -parallel-testing-enabled NO -only-testing:SafetyHelpUITests/PartnerOfferUITests/testAcceptsOneSyntheticOffer \
      CODE_SIGNING_ALLOWED=NO test-without-building | tee "$d/partner-offer.log"
  )
  grep -Eq "^Test Case .* testAcceptsOneSyntheticOffer]' passed" "$d/partner-offer.log"
  NODE_EXTRA_CA_CERTS="$d/ca.pem" node "$SUPPORT_DIR/native-partner-offer.mjs" verify \
    "$operator_fixture" "$d/simulator-session.json" "$booking_id"
  stop_preview_metro
  start_preview_metro apps/customer-mobile
}

# Explicitly provision a newly issued, one-time test session after the offer
# test proved the original was consumed. No automatic reuse by the installed app.
run_native_partner_execution() {
  local session=$1 container
  # The enclosing preview runner reads original_id from the committed booking.
  local booking_id=${original_id:?Expected the committed synthetic booking ID}
  container=$(xcrun simctl get_app_container "$device" "$partner_bundle" data)
  python3 "$SUPPORT_DIR/provision-ios-simulator-booking.py" --partner "$session" "$container"
  stop_preview_metro
  start_preview_metro "$partner_app_dir"
  (cd "$partner_app_dir/ios"
    TEST_RUNNER_ORDELAN_EXPECTED_BOOKING_ID="$booking_id" \
      xcodebuild -workspace OrdelanPartner.xcworkspace -scheme SafetyHelpUITests -configuration Debug \
      -sdk iphonesimulator -destination "id=$device" -derivedDataPath "$d/partner-build" -jobs 2 \
      -parallel-testing-enabled NO -only-testing:SafetyHelpUITests/PartnerOfferUITests/testAdvancesAssignedTestVisit \
      CODE_SIGNING_ALLOWED=NO test-without-building | tee "$d/partner-execution.log"
  )
  grep -Eq "^Test Case .* testAdvancesAssignedTestVisit]' passed" "$d/partner-execution.log"
  stop_preview_metro
  start_preview_metro apps/customer-mobile
}

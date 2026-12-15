require "xcodeproj"

project_path, app_name, bundle_id, source_path = ARGV
expected = {
  "Ordelan" => "in.ordelan.local.customer",
  "OrdelanPartner" => "in.ordelan.local.partner",
}
abort "Expected a local iOS simulator app" unless expected[app_name] == bundle_id && bundle_id
abort "Missing UI test source" unless source_path && File.file?(source_path)

project = Xcodeproj::Project.open(project_path)
app_target = project.targets.find { |target| target.name == app_name && target.symbol_type == :application }
abort "App target not found" unless app_target
test_name = "SafetyHelpUITests"
abort "UI test target already present" if project.targets.any? { |target| target.name == test_name }

test_target = project.new_target(:ui_test_bundle, test_name, :ios, "16.4")
test_target.add_dependency(app_target)
ref = project.main_group.new_file(File.expand_path(source_path))
test_target.source_build_phase.add_file_reference(ref)
test_target.build_configurations.each do |configuration|
  configuration.build_settings.merge!(
    "PRODUCT_BUNDLE_IDENTIFIER" => "#{bundle_id}.safety-help-ui-tests",
    "PRODUCT_NAME" => test_name,
    "GENERATE_INFOPLIST_FILE" => "YES",
    "SWIFT_VERSION" => "5.0",
    "TEST_TARGET_NAME" => app_name,
    "LD_RUNPATH_SEARCH_PATHS" => ["$(inherited)", "@executable_path/Frameworks", "@loader_path/Frameworks"],
  )
end
project.root_object.attributes["TargetAttributes"] ||= {}
project.root_object.attributes["TargetAttributes"][test_target.uuid] = {
  "TestTargetID" => app_target.uuid,
}
project.save

scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(app_target, test_target)
scheme.test_action.build_configuration = "Release"
scheme.save_as(project.path, test_name, true)

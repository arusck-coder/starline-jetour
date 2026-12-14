# Jetour Connect iOS

The native client is being built with SwiftUI. The current screens use demo values only; no vehicle commands are sent.

## Project

`project.yml` is an XcodeGen spec. On macOS with Xcode and XcodeGen installed:

```sh
cd ios
xcodegen generate
xcodebuild -project JetourConnect.xcodeproj -scheme JetourConnect -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

The GitHub Actions workflow builds the iOS Simulator app. Installing a signed build on a personal iPhone is a separate provisioning step.


# Changelog

All notable changes to Aphrodite are documented in this file.

## [0.1.1] - 2027-01-02

Aphrodite 0.1.1 introduces in-browser update checking and verification, full Korean and English localization, and targeted fixes for Settings controls and the floating dock.

### New Features

- In-browser automatic update checker and SHA-256-verified installer downloader in Settings.
- Full Korean & English UI language selector with system-locale auto-detection.

### Fixes

- Fixed dropdown menus in Settings closing without applying the selected option.
- Fixed the custom accent color picker not responding to pointer input inside Settings.
- Fixed pinned sites in the floating dock not opening when clicked.

### Changes

- Removed opinionated default pinned sites so new installations start with a clean dock.

## [0.1.0] - 2027-01-02

Initial stable release of Aphrodite, a translucent vertical-tab Chromium browser built for Windows 11.

### New Features

- Windows 11 translucent floating dock with vertical tabs, workspace support, and glassmorphic appearance controls.
- Caelestia scroll notch for compact media, navigation, and quick-action controls.
- Widevine DRM playback support via CastLabs Electron with VMP signing.
- Signed NSIS Windows installer (`Aphrodite-Setup-0.1.0.exe`) with `SHA256SUMS.txt` verification.

### Security

- Built-in ad and tracker blocking powered by `@ghostery/adblocker-electron`.

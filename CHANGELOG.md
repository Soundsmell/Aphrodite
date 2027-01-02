# Changelog

All notable changes to Aphrodite are documented in this file.

## [0.1.5] - 2027-01-02

Aphrodite 0.1.5 delivers silent background in-browser updates and resolves a Windows 11 DirectComposition compositing artifact beside the floating dock.

### Changes

- In-browser updates now install silently in the background without opening the NSIS installer wizard, and automatically relaunch the browser once updated.

### Fixes

- Eliminated a faint translucent rectangle artifact beside the floating dock caused by Windows 11 DirectComposition DPI-offset backdrop compositing and clipped shadow bounds on child views.

## [0.1.4] - 2027-01-02

Aphrodite 0.1.4 refines media-playback dock behavior and center notch window dragging for a smoother, distraction-free browsing experience.

### Changes

- The floating dock now automatically hides during active video or audio playback even when Dock Visibility is set to Always Show, and glides smoothly back into view when playback stops or when switching to a non-playing tab.

### Fixes

- Replaced the legacy hand cursor and eliminated cursor flicker when dragging the browser window from the center floating notch by locking pointer capture until mouse release.

## [0.1.3] - 2027-01-02

Aphrodite 0.1.3 introduces border-fused top-right corner window controls and OS cursor-tracking window dragging from the center floating notch, alongside layout fixes for the outer acrylic frame border and URL pill width.

### New Features

- Border-fused top-right corner window controls (`Minimize`, `Maximize`, `Close`) aligned flush to the inner stage corner with dual concave fillets and a diagonal top-right to bottom-left unfold animation.
- Reliable OS cursor-tracking window drag from the empty grip space inside the center floating notch (including tear-off from maximized state and top-edge snap-to-maximize).

### Fixes

- Fixed the center floating notch and top-right window controls overlapping the outer 6px translucent acrylic frame border or leaving a scrollbar gap.
- Restored the center floating notch URL pill to its full 336px width while preserving comfortable left and right drag whitespace.

## [0.1.2] - 2027-01-02

Aphrodite 0.1.2 refines the floating chrome with independent top-right hover window controls, native notch dragging, and an auto-hiding floating dock, alongside fixes for YouTube feed ad-slot gaps and dock button hover states.

### New Features

- Separate top-right hover window controls (`Minimize`, `Maximize`, `Close`) when the top bar is collapsed on scroll, independent of the center address notch.
- Native window dragging from the empty grip space inside the center floating notch (with double-click to maximize/restore and zero misclicks on high-DPI mice).
- Fluid auto-hiding floating dock that glides off-screen after 2.5 seconds of inactivity — and hides immediately without waiting whenever video or audio starts playing on the active tab (configurable between Auto-hide and Always Show in Settings).

### Fixes

- Fixed an empty black card gap appearing in the first slot of the YouTube Home feed when blocking in-feed ad slots.
- Fixed overlapping double hover circles between the New Tab (`+`) button and the active tab in the floating dock.
- Fixed the New Tab (`+`) button keeping a stuck hover state after opening a new site.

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

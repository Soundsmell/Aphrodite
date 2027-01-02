<p align="center">
  <img src="resources/icon.png" width="120" alt="Aphrodite" />
</p>

<h1 align="center">Aphrodite</h1>

<p align="center">Windows 11 Translucent Floating-Dock Chromium Browser</p>

<p align="center"><strong>English</strong> · <a href="README.ko.md">한국어</a></p>

<p align="center">
  <a href="https://github.com/Soundsmell/Aphrodite/releases">
    <img src="https://img.shields.io/github/v/release/Soundsmell/Aphrodite?include_prereleases&style=flat-square&color=6366f1" alt="Releases" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-ec4899?style=flat-square" alt="MIT License" />
  </a>
</p>

<p align="center"><img src="resources/preview.png" alt="Aphrodite Browser Preview" width="880" /></p>

---

## Features

- **Floating `56px` Vertical Dock**: Fluid sliding active-tab pill, live thumbnail hover previews, instant right-click tab closing (`Shift+Right-Click` for the context menu), and a configurable top or bottom `+` new-tab button.
- **Scroll-Aware Caelestia Top Notch**: Concave-fillet top notch that smoothly reacts to page scroll direction to maximize your viewport.
- **0-Tab Clock & Instant Type-to-Search**: When no tabs are open, a minimal clock canvas lets you start typing immediately to search—no extra click or dialog required.
- **Windows 11 Native Translucency**: Supports native **Acrylic**, **Mica**, and **Tabbed** backdrops to blend seamlessly with the Windows 11 desktop.
- **Built-in Widevine DRM**: Powered by castLabs Electron with EVS VMP signing for out-of-the-box playback of DRM-protected streaming services without extra plugins.
- **Browsing Essentials Included**: `@ghostery/adblocker-electron` ad & YouTube shield, Chrome extension support, Windows DPAPI-encrypted password vault, WebHID / WebUSB / WebSerial hardware access, and automatic background tab sleep.

## Controls & Shortcuts

| Input / Shortcut | Action |
| :--- | :--- |
| `Left-Click` | Switch tab |
| `Right-Click` / `Middle-Click` | Close tab immediately |
| `Shift+Right-Click` | Open tab context menu |
| `Ctrl+T` | New tab |
| `Ctrl+L` | Focus address bar |
| `Ctrl+W` | Close current tab |
| `Ctrl+Shift+T` | Reopen closed tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Next / previous tab |
| `Ctrl+D` | Bookmark current page |
| `Ctrl+,` | Open settings |
| `F11` | Toggle fullscreen |

## Installation

1. Download the latest `Aphrodite-Setup-*.exe` installer from the [Releases page](https://github.com/Soundsmell/Aphrodite/releases).
2. Run the installer and follow the setup prompts.

## Development & Build

### Prerequisites

- **OS**: Windows 11 x64
- **Node.js**: 22+
- **Python**: 3.12+ *(required for Widevine VMP signing)*

### Commands

```powershell
# Install dependencies
npm install

# Run in development mode
npm run dev

# Type-check with TypeScript
npm run typecheck

# Build production bundle
npm run build

# Run smoke test
npm run smoke

# Package Windows x64 installer
npm run dist:win
```

## GitHub Actions CI

Pushing a `v*` tag (for example, `v0.1.0`) triggers the GitHub Actions workflow to build the Windows x64 installer and publish a GitHub Release automatically.

### Required Repository Secrets

| Secret | Required | Description |
| :--- | :---: | :--- |
| `EVS_ACCOUNT` | Yes | castLabs EVS VMP signing account |
| `EVS_PASSWORD` | Yes | castLabs EVS VMP signing password |
| `CSC_LINK` | Optional | Windows code-signing certificate (`.pfx` Base64 or URL) |
| `CSC_KEY_PASSWORD` | Optional | Code-signing certificate password |

## License

Released under the [MIT License](LICENSE).

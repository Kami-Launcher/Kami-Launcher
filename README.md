<div align="center">
  <img src="website/public/game-launcher-logo.png" alt="Kami Launcher logo" width="112" />
  <h1>Kami Launcher</h1>
  <p><strong>All your games. Your activity. Your experience.</strong></p>
  <p>A modern, customizable PC launcher that brings your game library together, tracks playtime, manages saves, and captures your best moments.</p>
  <p>
    <a href="README.fr.md">Français</a> · <strong>English</strong>
  </p>
  <p>
    <a href="https://github.com/Kami-Launcher/Kami-Launcher/releases/latest"><img src="https://img.shields.io/github/v/release/Kami-Launcher/Kami-Launcher?display_name=tag" alt="Latest release" /></a>
    <a href="https://github.com/Kami-Launcher/Kami-Launcher/stargazers"><img src="https://img.shields.io/github/stars/Kami-Launcher/Kami-Launcher" alt="GitHub stars" /></a>
    <a href="https://github.com/Kami-Launcher/Kami-Launcher/raw/refs/heads/master/LICENSE"><img src="https://img.shields.io/github/license/Kami-Launcher/Kami-Launcher" alt="License" /></a>
  </p>
  <p>
    <a href="https://github.com/Kami-Launcher/Kami-Launcher/releases/latest"><strong>⬇ Download</strong></a> ·
    <a href="https://kami-launcher.vercel.app/"><strong>Official website</strong></a> ·
    <a href="https://discord.gg/tMqwcEmC9W"><strong>Discord</strong></a> ·
    <a href="https://github.com/Kami-Launcher/Kami-Launcher/issues"><strong>Report an issue</strong></a>
  </p>
</div>

---

## 🎮 Your entire game library, in one place

Steam, Epic Games, GOG, Riot, EA app, Battle.net, Ubisoft Connect, Xbox, and games installed manually: keep your titles together without switching between multiple launchers.

Kami Launcher is a native desktop application built with **Tauri 2, Rust, React, and TypeScript**. It runs locally with no account required. Optional cross-device synchronization is available through Supabase.

<!-- SCREENSHOT PLACEHOLDER: overall launcher / library screenshot -->
<!-- Add the image to website/public/screenshots/ and uncomment the next line: -->
<!-- ![Kami Launcher main interface](website/public/screenshots/kami-library-overview.png) -->

> 📸 **Preparing screenshots:** the complete list of screenshots to capture, including framing and what each image should show, is available in [docs/README_SCREENSHOTS.md](docs/README_SCREENSHOTS.md).

## ✨ What makes Kami Launcher different

### 🕹️ A smart game library

- Detects installed games from supported launchers.
- Add local games with an executable, launch arguments, and working directory.
- Search, favorites, sorting, and grid or list views.
- Launch and close games from one interface.
- Customize covers, icons, logos, and artwork.
- Steam details, screenshots, and achievement summaries when data is available.

### Optional integrations

The integrations manager groups detected tools by category and lets you enable or disable each source independently. It displays compatibility with Windows, macOS, and Linux, detection status, discovered paths, and the number of recognized games or profiles.

- **Minecraft:** Prism Launcher (native Kami integration), CurseForge, Modrinth App, OneClient, NoRisk Client, Lunar Client, Dawn, Feather, Badlion, ATLauncher, and GDLauncher.
- **Modding:** Thunderstore and r2modman profiles for supported Steam games.
- **Emulators:** RetroArch, Dolphin, and PCSX2 libraries.

When an integration supports it, Kami launches the selected profile or game directly. Some applications open their parent launcher instead; this is indicated in the integrations manager. Optional integrations are disabled by default, while Prism is enabled by default.

<!-- SCREENSHOT PLACEHOLDER: library with custom game artwork -->
<!-- ![Game library](website/public/screenshots/kami-library-custom-artwork.png) -->

### 🎨 Appearance Studio — make the interface yours

Give your launcher a look of its own. Appearance settings include:

- Accent colors and overall visual mood.
- Glass effects and transparency intensity.
- Interface animations and motion.
- Library layout and selected presentation elements.

Available options may change between versions.

<!-- SCREENSHOT PLACEHOLDER: Appearance Studio theme and color panel -->
<!-- ![Appearance Studio](website/public/screenshots/kami-appearance-studio.png) -->
<!-- SCREENSHOT PLACEHOLDER: glass effects, transparency, and animation preview -->
<!-- ![Visual customization](website/public/screenshots/kami-appearance-effects.png) -->

### 📊 Playtime statistics and history

Keep track of your gaming sessions:

- Local playtime and session tracking.
- Daily, weekly, last-30-days, yearly, and all-time views.
- Activity calendar, heatmaps, and per-game charts.
- Recent sessions, monthly summaries, and library statistics.
- Export sessions and daily totals to CSV.

Detailed historical statistics are based on sessions recorded by Kami Launcher. Totals imported from Playnite or Steam do not recreate past individual sessions.

<!-- SCREENSHOT PLACEHOLDER: statistics, heatmap, and monthly summary -->
<!-- ![Gaming statistics](website/public/screenshots/kami-activity-analytics.png) -->

### 🎬 Capture Studio — keep your best moments

Capture Studio brings together tools to record and revisit your gaming moments:

- Replay buffer with configurable duration, quality, resolution, and frame rate.
- Hardware or software encoder selection when available.
- Game audio and microphone settings.
- Global shortcuts to save a replay, take a screenshot, or add a marker.
- Clip trimming, waveform preview, and frame extraction.
- Notifications, sound feedback, and optional Discord webhook sharing.
- Automatic detection of selected events and highlights on supported integrations.

**Platform notes:** capture capabilities vary by operating system. On Linux, replay requires an X11/XWayland session and FFmpeg; it is not available in a Wayland-only session. On macOS, screenshots are available, but replay buffer is not supported in the current configuration. Windows capture is still being stabilized in the published version.

<!-- SCREENSHOT PLACEHOLDER: Capture Studio / replay buffer -->
<!-- ![Capture Studio](website/public/screenshots/kami-capture-studio.png) -->
<!-- SCREENSHOT PLACEHOLDER: clip editor and timeline -->
<!-- ![Clip editing](website/public/screenshots/kami-clip-editor.png) -->

### 🎞️ Medal.tv — browse your clips

Connect your Medal.tv account to browse your clip library directly from Kami Launcher:

- Sign in to Medal.tv from the application.
- Sync clips associated with the connected account, including private clips accessible through that session.
- View titles, associated games, thumbnails, dates, durations, and view counts.
- Paginated loading for large libraries and a local cache for faster browsing.
- Pin your favorite clips.

<!-- SCREENSHOT PLACEHOLDER: Medal.tv library inside Kami, showing multiple clips, thumbnails, and details -->
<!-- ![Medal.tv integration](website/public/screenshots/kami-medal-library.png) -->

### 🎮 Discord Rich Presence

Show your Kami Launcher activity on Discord and customize how it appears:

- Enable or disable Rich Presence.
- Choose artwork and light or dark variants.
- Customize large and small images.
- Preview the result inside Kami Launcher.
- Configure individual Rich Presence profiles for supported games.

<!-- SCREENSHOT PLACEHOLDER: Discord Rich Presence settings, image choices, and theme -->
<!-- ![Discord Rich Presence settings](website/public/screenshots/kami-discord-rich-presence-settings.png) -->
<!-- SCREENSHOT PLACEHOLDER: Kami Launcher profile as displayed in a user's Discord profile -->
<!-- ![Discord Rich Presence in action](website/public/screenshots/kami-discord-rich-presence-live.png) -->

### 🐱 System icons and custom shortcuts

Customize Kami's identity even when its window is closed:

- Separate application icon for the Windows taskbar and macOS Dock.
- Independently configurable Windows notification-area icon and macOS menu bar icon.
- Multiple Kami logo styles, body colors, and eye colors.
- Transparent or colored backgrounds, with color selection and preview before applying.
- Restore default icons.
- On Windows, customize the Desktop shortcut icon, generate multi-resolution icons, and refresh existing shortcuts.

<!-- SCREENSHOT PLACEHOLDER: application icon and notification-area icon customization screen -->
<!-- ![System icon customization](website/public/screenshots/kami-system-icon-customization.png) -->
<!-- SCREENSHOT PLACEHOLDER: Kami Launcher Windows desktop shortcut with its custom icon -->
<!-- ![Windows shortcut icon](website/public/screenshots/kami-windows-shortcut-icon.png) -->

### ⚡ Performance tools

Adjust system behavior while you play:

- Balanced, Competitive, and Extreme profiles.
- Process priority and CPU settings depending on the operating system.
- CPU affinity and I/O priority controls on Linux.
- Windows-specific options for power plans, hybrid cores, and selected gaming settings.
- Per-game profiles where supported by the platform.

These settings modify selected system parameters. Results depend on hardware, drivers, and the game; no FPS improvement is guaranteed.

<!-- SCREENSHOT PLACEHOLDER: performance profiles panel -->
<!-- ![Performance tools](website/public/screenshots/kami-performance-tools.png) -->

### 📈 FPS Benchmark and hardware monitoring

Analyze a game's performance during a benchmark session. The system uses PresentMon to collect rendering and smoothness metrics, then saves results for later review:

- Average, minimum, and maximum FPS.
- **1% Low** and **0.1% Low**, along with frame times and their changes over time.
- Rendering and latency metrics exposed by PresentMon, depending on hardware and available data.
- Hardware telemetry during the session: CPU usage, clock speed, and temperature; GPU usage, temperature, power, clock speeds, video memory, and fan speed when supported.
- Benchmark history, trend charts, and minimum/average/maximum statistics.
- Export benchmark results and telemetry data to CSV.

Hardware metric availability depends on the operating system, GPU, drivers, and exposed sensors. Some metrics may therefore be unavailable on a given system.

<!-- SCREENSHOT PLACEHOLDER: FPS Benchmark results showing average FPS, 1% low, 0.1% low, and session overview -->
<!-- ![FPS Benchmark — results](website/public/screenshots/kami-fps-benchmark-results.png) -->
<!-- SCREENSHOT PLACEHOLDER: FPS/frametime charts and CPU/GPU telemetry during a benchmark -->
<!-- ![FPS Benchmark — charts and telemetry](website/public/screenshots/kami-fps-benchmark-telemetry.png) -->
<!-- SCREENSHOT PLACEHOLDER: benchmark history with selectable sessions and result comparisons -->
<!-- ![Benchmark history](website/public/screenshots/kami-fps-benchmark-history.png) -->
<!-- SCREENSHOT PLACEHOLDER: exported CSV report or its columns shown in a spreadsheet -->
<!-- ![Benchmark CSV report](website/public/screenshots/kami-fps-benchmark-csv.png) -->

### 🖥️ Customizable FPS overlay

Display performance information over your game with a standalone overlay:

- In-game display of FPS and selected metrics.
- Arrange modules into rows and columns.
- Add, remove, move, and resize modules.
- Customize size, position, transparency, and style.
- Global settings and per-game preferences.

Visible information depends on the data available during the session.

<!-- SCREENSHOT PLACEHOLDER: FPS overlay displayed over a game, with several readable statistics -->
<!-- ![FPS overlay in-game](website/public/screenshots/kami-fps-overlay-in-game.png) -->
<!-- SCREENSHOT PLACEHOLDER: overlay editor showing grid layout, draggable modules, and customization controls -->
<!-- ![FPS overlay editor](website/public/screenshots/kami-fps-overlay-editor.png) -->

### 💾 Save Manager

Protect your progress with the [Ludusavi](https://github.com/mtkennerly/ludusavi) integration:

- Detect or download a compatible version.
- Back up and restore game saves individually or in batches.
- Initialize and update the manifest.
- Upload and download cloud backups through providers configured in Ludusavi and Rclone.

<!-- SCREENSHOT PLACEHOLDER: Save Manager backup list -->
<!-- ![Save Manager](website/public/screenshots/kami-save-manager.png) -->

### ☁️ Optional multi-PC synchronization

Choose how you want to use Kami Launcher:

- **Local only:** no account or remote service required.
- **Official service:** when the Kami Launcher service is available to you.
- **Your own Supabase:** use your hosted or self-hosted project.

Once configured, synchronization can share tracked sessions and per-device statistics. Changes made offline remain stored locally until synchronization is available.

> Synchronization requires a configured and reachable Supabase project. Never enter a Supabase `service_role` or secret key into the application. See the [Supabase documentation](supabase/README.md).

<!-- SCREENSHOT PLACEHOLDER: account settings and synchronized devices -->
<!-- ![Multi-device synchronization](website/public/screenshots/kami-device-sync.png) -->

## 🌐 Interactive browser demo

A web demo lets you explore parts of the Kami Launcher interface without installing the application: a pre-populated library, Capture Studio preview, Medal preview, and simulated settings. The demo runs in a simulated environment; features that require direct system access (launching games, real capture, hardware monitoring, and native integrations) are only available in the desktop application.

- **[Open the website and demo](https://kami-launcher.vercel.app/)**

<!-- SCREENSHOT PLACEHOLDER: browser screenshot of the web demo with its sample library -->
<!-- ![Kami Launcher web demo](website/public/screenshots/kami-web-demo.png) -->

## 🖥️ Compatibility

Kami Launcher is designed for **Windows, Linux, and macOS**. Detected sources and available tools depend on the operating system and installed applications.

| Platform | Detected game sources |
| --- | --- |
| **Windows** | Steam, Epic Games, Riot Games, Battle.net, Ubisoft Connect, EA app, GOG Galaxy, Xbox / Microsoft Store, and local games |
| **Linux** | Steam, Epic Games and GOG through Heroic Games Launcher, and local games |
| **macOS** | Steam, Epic Games, and local games |

On Linux, Heroic can manage Epic and GOG libraries. Compatibility for advanced features (capture, performance controls, OCR) also depends on the tools and components installed on the machine.

<!-- SCREENSHOT PLACEHOLDER: Kami Launcher running on Windows, Linux, and macOS -->
<!-- ![Kami Launcher on multiple platforms](website/public/screenshots/kami-cross-platform.png) -->

## 📱 Mobile companion

**[Kami Launcher Activity Mobile](https://github.com/LeNomade75/game-launcher-mobile)** is a mobile web application that can be installed as a PWA. It displays synchronized statistics: playtime, activity, recent sessions, summaries, and device status.

It does not launch games or access local PC files. It requires a network connection and a Kami Launcher account configured with Supabase.

- **Open:** [Kami Launcher Activity Mobile](https://lenomade75.github.io/game-launcher-mobile/)
- **Source code:** [game-launcher-mobile](https://github.com/LeNomade75/game-launcher-mobile)

<!-- SCREENSHOT PLACEHOLDER: mobile companion -->
<!-- ![Mobile companion](website/public/screenshots/kami-mobile-companion.png) -->

## ⬇️ Download and install

Visit the releases page to download the package for your operating system:

<div align="center">
  <a href="https://github.com/Kami-Launcher/Kami-Launcher/releases/latest"><strong>➡️ DOWNLOAD THE LATEST RELEASE</strong></a>
</div>

Depending on the release, available packages may include:

- **Windows:** `.exe` installer and/or `.msi` package.
- **Linux:** `.AppImage`, `.deb`, and/or `.rpm`.
- **macOS:** `.dmg` disk image and application archive.

Open the release and choose the file that matches your system. The files actually available are listed in each release's attachments.

## 🧰 Build from source

### Requirements

- Node.js 20 or later and npm.
- Stable Rust through [rustup](https://rustup.rs/).
- Native dependencies required by [Tauri 2](https://v2.tauri.app/start/prerequisites/).

### Run in development

From the repository root:

```bash
npm ci
npm run tauri dev
```

### Build the application

```bash
npm run tauri build
```

Executables and bundles are generated in `src-tauri/target/release/`. On Linux (Debian/Ubuntu), see the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) to install the required system libraries before building.

## 🔌 Additional tools

Some features rely on optional external software:

| Tool | Purpose |
| --- | --- |
| [FFmpeg](https://ffmpeg.org/) | Replay buffer, clips, and selected capture features |
| [Tesseract](https://tesseract-ocr.github.io/) | OCR on supported Linux configurations |
| `grim`, `spectacle`, `gnome-screenshot` | Screenshots on Linux |
| `pactl` | Audio detection and capture on Linux |
| `powerprofilesctl` | Linux power profiles |
| [Heroic Games Launcher](https://heroicgameslauncher.com/) | Epic and GOG detection on Linux |
| [Ludusavi](https://github.com/mtkennerly/ludusavi) and [Rclone](https://rclone.org/) | Game save backups and cloud storage |

Missing optional software may disable the related feature without preventing use of the local game library.

## 🔐 Privacy and security

- Kami Launcher can be used without an account or remote synchronization.
- Locally tracked game data remains available on your computer.
- IGDB credentials and account tokens are stored in the operating system's credential vault.
- Some settings and integration secrets remain in the local configuration file and are not encrypted: protect your user session.
- CSV exports contain activity data. Review their contents before sharing them.

Read [SECURITY_NOTES.md](SECURITY_NOTES.md) before submitting diagnostics. Never post a password, token, API key, or webhook URL in a public issue.

### Playnite exporter

A community add-on for [Playnite](https://playnite.link/) can export custom game entries from Playnite to Kami Launcher. It is useful for transferring manually added games. **It does not export games imported by Playnite library plugins** (Steam, Epic, GOG, Xbox, and others).

The exporter is provided separately in the repository under `tools/playnite-exporter/`. See its [build guide](tools/playnite-exporter/README.md).

<!-- SCREENSHOT PLACEHOLDER: Playnite Extensions menu showing the Kami exporter command -->
<!-- ![Kami Launcher exporter in Playnite](website/public/screenshots/kami-playnite-exporter-menu.png) -->
<!-- SCREENSHOT PLACEHOLDER: imported custom Playnite games shown in Kami -->
<!-- ![Games imported from Playnite](website/public/screenshots/kami-playnite-imported-games.png) -->

## 🤝 Contributing

Feedback, ideas, and contributions are welcome!

1. Check the [existing issues](https://github.com/Kami-Launcher/Kami-Launcher/issues).
2. For a bug report, include your operating system, Kami Launcher version, and reproduction steps.
3. Mention installed external tools when reporting capture or performance issues.
4. Describe the tests you ran with your pull request.

For security issues, avoid publishing exploitable details in a public issue.

## 📄 Licensing

Kami Launcher's original code is distributed under the [MIT License](LICENSE).

Adapted integrations from Kuro Launcher, including `src-tauri/src/plugins_extra.rs` and the OneClient / NoRisk implementations in `src-tauri/src/plugins.rs`, remain under the **PolyForm Noncommercial License 1.0.0**. The required copyright notice and license text are preserved in [LICENSE.md](LICENSE.md). These portions are not relicensed under MIT.

Reuse and distribution of these portions must comply with the PolyForm Noncommercial terms, including the noncommercial-use restriction and preservation of notices.

## 🔗 Useful links

- [Official website](https://kami-launcher.vercel.app/)
- [Downloads](https://github.com/Kami-Launcher/Kami-Launcher/releases)
- [Discord](https://discord.gg/tMqwcEmC9W)
- [Issues and suggestions](https://github.com/Kami-Launcher/Kami-Launcher/issues)
- [French README](README.fr.md)
- [Mobile companion](https://github.com/LeNomade75/game-launcher-mobile)

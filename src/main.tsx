import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { ScreenOverlay } from "./components/ScreenOverlay";
import { FpsStatsOverlay } from "./components/FpsStatsOverlay";
import { preloadPlatformInfo } from "./lib/platformInfo";
import { installGlobalErrorLogging } from "./lib/debug";
import { installScrollFade } from "./lib/scrollFade";
import { migrateThemedPrefs } from "./lib/themeScope";
import "./assets/fonts/fonts.css";
import "./index.css";

installGlobalErrorLogging();
installScrollFade();
migrateThemedPrefs();

const searchParams = new URLSearchParams(window.location.search);
const isOverlay = searchParams.get("overlay") === "1";
const isFpsOverlay = searchParams.get("fps-overlay") === "1";
const isMacOS = typeof navigator !== "undefined" && navigator.platform.toLowerCase().includes("mac");

// Keep the app's startup splash responsive on macOS: do not make the first
// React paint (and therefore the hidden main window reveal) wait for the OS probe.
// The App also subscribes to this shared promise through usePlatformInfo().
const renderRoot = () => {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      {isFpsOverlay && !isMacOS
        ? <FpsStatsOverlay />
        : isOverlay
          ? <ScreenOverlay />
          : <App />}
    </React.StrictMode>
  );
};

// The FPS overlay route is deliberately disabled on macOS. The regular screen
// overlay remains available there and on every other supported platform.
if (isOverlay || (isFpsOverlay && !isMacOS)) {
  renderRoot();
} else {
  const platformInfo = preloadPlatformInfo();

  if (isMacOS) {
    // Render the loading screen immediately; platform capabilities finish loading
    // in the background before the startup overlay is dismissed.
    renderRoot();
  } else {
    // Preserve the existing no-flicker behavior on Windows and Linux.
    void platformInfo.then(renderRoot);
  }
}

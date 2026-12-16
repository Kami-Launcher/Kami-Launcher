import { useSyncExternalStore } from "react";

/**
 * Appearance customisations (logo style, panel readability, vignettes…) belong to the active appearance profile:
 * each one is stored under "<key>@<profile id>", so switching profile brings back that profile's own settings.
 */
const ACTIVE_KEY = "game-launcher.appearance-active.v1";
export const THEME_EVENT = "game-launcher:theme-changed";

/** Preferences that follow the theme (the legacy un-suffixed value is migrated once, see migrateThemedPrefs). */
export const THEMED_KEYS = [
  "game-launcher.logo-style",
  "game-launcher.panel-glass",
  "game-launcher.vignette-global",
  "game-launcher.vignette-games",
];

/** Id of the theme used when none was ever chosen (set by the appearance code to the first built-in profile). */
let defaultThemeId = "mono";
export function setDefaultThemeId(id: string) {
  defaultThemeId = id;
}

export function currentThemeId(): string {
  try {
    return window.localStorage.getItem(ACTIVE_KEY) || defaultThemeId;
  } catch {
    return defaultThemeId;
  }
}

export function themedKey(key: string): string {
  return `${key}@${currentThemeId()}`;
}

export function notifyThemeChanged() {
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** Once: what the user had set before themes owned these settings goes to the theme that is active now. */
export function migrateThemedPrefs() {
  try {
    for (const key of THEMED_KEYS) {
      const legacy = window.localStorage.getItem(key);
      if (legacy === null) continue;
      const target = themedKey(key);
      if (window.localStorage.getItem(target) === null) window.localStorage.setItem(target, legacy);
      window.localStorage.removeItem(key);
    }
  } catch { /* storage unavailable */ }
}

export function subscribeTheme(cb: () => void) {
  window.addEventListener(THEME_EVENT, cb);
  return () => window.removeEventListener(THEME_EVENT, cb);
}

export function useThemeId(): string {
  return useSyncExternalStore(subscribeTheme, currentThemeId, () => defaultThemeId);
}

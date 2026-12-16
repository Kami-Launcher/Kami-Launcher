import { useLocalPref } from "./localPref";

/** Entries of the navigation menu that can be shown or hidden. */
export type MenuEntry = "hero" | "library" | "captures" | "activity" | "settings";
/** Optional round shortcuts that sit after the entries (all off by default). */
export type MenuShortcut = "appearance" | "saves" | "system" | "boost" | "fullscreen" | "theme" | "resume" | "random";

export const MAX_SHORTCUTS = 4;

export interface MenuPrefs {
  hiddenEntries: MenuEntry[];
  shortcuts: MenuShortcut[];
  /** The two themes the "theme" shortcut switches between. */
  themePair: [string, string] | null;
}

export const DEFAULT_MENU_PREFS: MenuPrefs = { hiddenEntries: [], shortcuts: [], themePair: null };

export const MENU_PREFS_KEY = "game-launcher.menu-prefs";

export function useMenuPrefs() {
  const [prefs, setPrefs] = useLocalPref<MenuPrefs>(MENU_PREFS_KEY, DEFAULT_MENU_PREFS);
  const safe: MenuPrefs = { ...DEFAULT_MENU_PREFS, ...prefs };
  return {
    prefs: safe,
    setEntryVisible: (entry: MenuEntry, visible: boolean) =>
      setPrefs({
        ...safe,
        hiddenEntries: visible ? safe.hiddenEntries.filter((e) => e !== entry) : [...new Set([...safe.hiddenEntries, entry])],
      }),
    toggleShortcut: (shortcut: MenuShortcut) => {
      const has = safe.shortcuts.includes(shortcut);
      if (!has && safe.shortcuts.length >= MAX_SHORTCUTS) return;
      setPrefs({ ...safe, shortcuts: has ? safe.shortcuts.filter((s) => s !== shortcut) : [...safe.shortcuts, shortcut] });
    },
    setThemePair: (pair: [string, string]) => setPrefs({ ...safe, themePair: pair }),
    reset: () => setPrefs(DEFAULT_MENU_PREFS),
  };
}

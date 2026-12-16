import type { ComponentType } from "react";
import { motion } from "framer-motion";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Activity, Compass, Cpu, Dices, GripHorizontal, GripVertical, LayoutGrid, Maximize, Palette, Play, RotateCw, Save, SlidersHorizontal, SunMoon, Gauge } from "lucide-react";
import type { ViewMode } from "../types";
import { usePlatformInfo } from "../lib/platformInfo";
import { useI18n, tr } from "../lib/i18n";
import { BrandLogo, ClipIcon } from "./BrandLogo";
import { isVertical } from "../lib/dockLayout";
import { useDockDrag } from "./DockDragLayer";
import { DockItemSlot } from "./DockZones";
import { DockMenu, MenuCheck, menuItemClass, useDockMenu } from "./DockMenu";
import { MAX_SHORTCUTS, useMenuPrefs, type MenuEntry, type MenuShortcut } from "../lib/menuPrefs";
import { activeAppearanceProfileId, applyAppearanceProfileById, listAppearanceProfiles } from "../lib/appearanceProfile";
import type { SettingsTab } from "./SettingsView";

interface LeftDockProps {
  activeView: ViewMode;
  onSelectView: (view: ViewMode) => void;
  onRefresh: () => void;
  refreshing: boolean;
  onOpenSettingsTab: (tab: SettingsTab) => void;
  onResumeLast: () => void;
  onRandomGame: () => void;
  canResume: boolean;
}

export function LeftDock({
  activeView,
  onSelectView,
  onRefresh,
  refreshing,
  onOpenSettingsTab,
  onResumeLast,
  onRandomGame,
  canResume,
}: LeftDockProps) {
  const { pick } = useI18n();
  const platform = usePlatformInfo();
  const drag = useDockDrag("menu");
  const menu = useDockMenu();
  const { prefs, setEntryVisible, toggleShortcut, setThemePair, reset } = useMenuPrefs();
  const themes = listAppearanceProfiles();
  const navItemsAll: {
    id: ViewMode;
    label: string;
    icon: ComponentType<{ className?: string; strokeWidth?: string | number }>;
  }[] = [
    { id: "hero", label: pick("Accueil", "Home", "Inicio", "Start"), icon: Compass },
    {
      id: "library",
      label: pick(
        "Bibliothèque complète",
        "Full Library",
        "Biblioteca completa",
        "Gesamte Bibliothek"
      ),
      icon: LayoutGrid,
    },
    {
      id: "captures",
      label: pick(
        "Captures & Clips",
        "Captures & Clips",
        "Capturas y Clips",
        "Aufnahmen & Clips"
      ),
      icon: ClipIcon,
    },
    {
      id: "activity",
      label: pick("Activité", "Activity", "Actividad", "Aktivität"),
      icon: Activity,
    },
    {
      id: "settings",
      label: pick("Paramètres", "Settings", "Ajustes", "Einstellungen"),
      icon: SlidersHorizontal,
    },
  ];
  // Keep the entry point available on Windows even when FFmpeg is not detected.
  // This lets users reach capture settings and see/fix the missing dependency.
  const availableItems = navItemsAll.filter(
    (n) =>
      n.id !== "captures" ||
      platform?.os === "windows" ||
      (platform !== null && (platform.replay_capture || platform.screenshot))
  );
  // Home and Settings always stay: they are the way back into the app.
  const navItems = availableItems.filter((n) => n.id === "hero" || n.id === "settings" || !prefs.hiddenEntries.includes(n.id as MenuEntry));

  const toggleTheme = () => {
    const pair = prefs.themePair;
    if (!pair) return;
    applyAppearanceProfileById(activeAppearanceProfileId() === pair[0] ? pair[1] : pair[0]);
  };
  const toggleFullscreen = async () => {
    try {
      const win = getCurrentWindow();
      await win.setFullscreen(!(await win.isFullscreen()));
    } catch {
      // not running inside Tauri
    }
  };

  const shortcutDefs: Record<MenuShortcut, { label: string; icon: ComponentType<{ className?: string; strokeWidth?: string | number }>; run: () => void; hidden?: boolean }> = {
    appearance: { label: pick("Apparence", "Appearance", "Apariencia", "Darstellung"), icon: Palette, run: () => onOpenSettingsTab("appearance") },
    saves: { label: pick("Sauvegardes", "Saves", "Copias de seguridad", "Sicherungen"), icon: Save, run: () => onOpenSettingsTab("saves") },
    system: { label: pick("Système", "System", "Sistema", "System"), icon: Cpu, run: () => onOpenSettingsTab("system") },
    boost: { label: pick("Performance", "Performance", "Rendimiento", "Leistung"), icon: Gauge, run: () => onOpenSettingsTab("boost") },
    fullscreen: { label: pick("Plein écran", "Fullscreen", "Pantalla completa", "Vollbild"), icon: Maximize, run: () => void toggleFullscreen() },
    theme: { label: pick("Changer de thème", "Switch theme", "Cambiar tema", "Thema wechseln"), icon: SunMoon, run: toggleTheme, hidden: !prefs.themePair },
    resume: { label: pick("Reprendre le dernier jeu", "Resume last game", "Reanudar el último juego", "Letztes Spiel fortsetzen"), icon: Play, run: onResumeLast, hidden: !canResume },
    random: { label: pick("Jeu au hasard", "Random game", "Juego al azar", "Zufälliges Spiel"), icon: Dices, run: onRandomGame },
  };
  const activeShortcuts = prefs.shortcuts.filter((id) => !shortcutDefs[id].hidden);

  return (
    <>
      {/* Top-left bare brand emblem without background or circle (always in place) */}
      <div className="fixed left-5 top-4 z-40 w-[52px] flex flex-col items-center pointer-events-none">
        <button
          data-pad-skip
          tabIndex={-1}
          onClick={() => onSelectView("hero")}
          title="Accueil"
          className="pointer-events-auto w-11 h-11 flex items-center justify-center text-white/95 hover:text-white active:scale-95 transition-all drop-shadow-[0_4px_14px_rgba(0,0,0,0.75)]"
        >
          <BrandLogo className="w-7 h-7 -translate-x-[5px]" />
        </button>
      </div>

      {drag.layer}
      <DockMenu pos={menu.pos} onClose={menu.close} title={pick("Menu de navigation", "Navigation menu")}>
        <div className="px-3 pt-1 text-[11px] text-white/55">{pick("Entrées affichées", "Visible entries")}</div>
        {availableItems.map((item) => (
          <MenuCheck
            key={item.id}
            label={item.label}
            checked={item.id === "hero" || item.id === "settings" || !prefs.hiddenEntries.includes(item.id as MenuEntry)}
            disabled={item.id === "hero" || item.id === "settings"}
            onChange={(next) => setEntryVisible(item.id as MenuEntry, next)}
          />
        ))}
        <div className="mt-1 border-t border-white/10 px-3 pt-2 text-[11px] text-white/55">
          {pick(`Raccourcis (${prefs.shortcuts.length}/${MAX_SHORTCUTS} max)`, `Shortcuts (${prefs.shortcuts.length}/${MAX_SHORTCUTS} max)`)}
        </div>
        {(Object.keys(shortcutDefs) as MenuShortcut[]).map((id) => (
          <MenuCheck
            key={id}
            label={shortcutDefs[id].label}
            checked={prefs.shortcuts.includes(id)}
            disabled={!prefs.shortcuts.includes(id) && prefs.shortcuts.length >= MAX_SHORTCUTS}
            onChange={() => toggleShortcut(id)}
          />
        ))}
        {prefs.shortcuts.includes("theme") && themes.length > 1 && (
          <div className="px-3 py-2">
            <div className="mb-1.5 text-[11px] text-white/55">{pick("Alterner entre ces deux thèmes", "Switch between these two themes")}</div>
            {[0, 1].map((slot) => (
              <select
                key={slot}
                value={(prefs.themePair ?? [themes[0].id, themes[1].id])[slot]}
                onChange={(e) => {
                  const current = prefs.themePair ?? [themes[0].id, themes[1].id];
                  const next: [string, string] = [current[0], current[1]];
                  next[slot] = e.target.value;
                  setThemePair(next);
                }}
                className="mb-1 w-full rounded-lg border border-white/10 bg-[#222226] px-2 py-1.5 text-xs text-white"
              >
                {themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            ))}
            {!prefs.themePair && (
              <button type="button" className={`${menuItemClass} mt-1 justify-center bg-white/10`} onClick={() => setThemePair([themes[0].id, themes[1].id])}>
                {pick("Valider cette paire", "Confirm this pair")}
              </button>
            )}
          </div>
        )}
        <button type="button" className={`${menuItemClass} mt-1 border-t border-white/10 text-white/70`} onClick={() => { reset(); menu.close(); }}>
          {pick("Rétablir le menu par défaut", "Restore default menu")}
        </button>
      </DockMenu>
      {/* Navigation pill + integrated refresh button: can be moved to any zone */}
      <DockItemSlot item="menu">
        {(zone) => {
          const vertical = isVertical(zone);
          return (
            <nav
              aria-label="Navigation principale"
              onContextMenu={menu.onContextMenu}
              className={`gl-nav-dock rounded-full bg-black border-0 shadow-[0_12px_36px_rgba(0,0,0,0.65)] flex items-center gap-1.5 transition-opacity duration-200 ${
                vertical ? "w-11 py-2 flex-col" : "h-11 px-2 flex-row"
              }`}
            >
              <button
                type="button"
                onPointerDown={drag.start}
                aria-label={tr("Déplacer le menu")}
                title={tr("Déplacer le menu (glisse vers une zone)")}
                className="cursor-grab active:cursor-grabbing text-white/15 hover:text-white/60 touch-none"
              >
                {vertical ? <GripHorizontal className="w-4 h-4" /> : <GripVertical className="w-4 h-4" />}
              </button>
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => onSelectView(item.id)}
                    title={item.label}
                    aria-current={isActive ? "page" : undefined}
                    className={`relative w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                      isActive ? "gl-nav-selected text-zinc-950" : "text-white/60 hover:text-white hover:bg-white/10"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="left-dock-pill"
                        transition={{ type: "spring", stiffness: 460, damping: 34 }}
                        className="gl-nav-selection absolute inset-0 rounded-full bg-white shadow-sm"
                      />
                    )}
                    <Icon className="relative z-10 w-[18px] h-[18px]" strokeWidth={1.75} />
                  </button>
                );
              })}

              {activeShortcuts.length > 0 && (
                <>
                  {navItems.length > 0 && <div className={vertical ? "w-5 border-t border-white/10 my-0.5" : "h-5 border-l border-white/10 mx-0.5"} />}
                  {activeShortcuts.map((id) => {
                    const def = shortcutDefs[id];
                    const Icon = def.icon;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={def.run}
                        title={def.label}
                        aria-label={def.label}
                        className="w-8 h-8 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 active:scale-95 transition"
                      >
                        <Icon className="w-[15px] h-[15px]" strokeWidth={1.75} />
                      </button>
                    );
                  })}
                </>
              )}

              <div className={vertical ? "w-6 border-t border-white/10 my-1" : "h-6 border-l border-white/10 mx-1"} />

              <button
                onClick={onRefresh}
                title={pick("Actualiser la bibliothèque", "Refresh library", "Actualizar biblioteca", "Bibliothek aktualisieren")}
                className="w-9 h-9 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 active:scale-95 transition"
              >
                <RotateCw className={`w-[16px] h-[16px] ${refreshing ? "animate-spin" : ""}`} strokeWidth={1.75} />
              </button>
            </nav>
          );
        }}
      </DockItemSlot>
    </>
  );
}

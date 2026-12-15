import { useEffect } from "react";
import { useLocalPref } from "./localPref";

/** Readability of the panels (settings cards, lists…): how strongly they are covered by a colour. Stored per appearance profile. */
export type PanelGlass = { opacity: number; color?: string };
export const PANEL_GLASS_KEY = "game-launcher.panel-glass";
export const DEFAULT_PANEL_GLASS: PanelGlass = { opacity: 0 };

/** Applies the setting app-wide (called once, from App). 0 % opacity leaves the theme untouched. */
export function useApplyPanelGlass() {
  const [glass] = useLocalPref<PanelGlass>(PANEL_GLASS_KEY, DEFAULT_PANEL_GLASS);
  useEffect(() => {
    const root = document.documentElement;
    const opacity = Math.max(0, Math.min(100, Number(glass?.opacity) || 0));
    root.style.setProperty("--gl-panel-op", `${opacity}%`);
    if (glass?.color && /^#[0-9a-f]{6}$/i.test(glass.color)) root.style.setProperty("--gl-panel-user", glass.color);
    else root.style.removeProperty("--gl-panel-user");
    root.classList.remove("gl-panel-blur");
    root.classList.toggle("gl-panels", opacity > 0);
  }, [glass]);
}

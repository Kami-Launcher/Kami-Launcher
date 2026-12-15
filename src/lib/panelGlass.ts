import { useEffect } from "react";
import { useLocalPref } from "./localPref";

/** Readability of the panels (settings cards, lists…) for every theme: how opaque and how blurred they are. */
export type PanelGlass = { opacity: number; blur: number };
export const PANEL_GLASS_KEY = "game-launcher.panel-glass";
export const DEFAULT_PANEL_GLASS: PanelGlass = { opacity: 0, blur: 0 };

/** Applies the setting app-wide (called once, from App). 0 % opacity leaves the theme untouched. */
export function useApplyPanelGlass() {
  const [glass] = useLocalPref<PanelGlass>(PANEL_GLASS_KEY, DEFAULT_PANEL_GLASS);
  useEffect(() => {
    const root = document.documentElement;
    const opacity = Math.max(0, Math.min(100, Number(glass?.opacity) || 0));
    const blur = Math.max(0, Math.min(40, Number(glass?.blur) || 0));
    root.style.setProperty("--gl-panel-opacity", `${opacity}%`);
    // Two gentle stages: translucent white -> soft tint of the theme colour (first half), then -> deep theme colour (second half).
    root.style.setProperty("--gl-panel-a", `${Math.min(100, opacity * 2)}%`);
    root.style.setProperty("--gl-panel-b", `${Math.max(0, (opacity - 50) * 2)}%`);
    root.style.setProperty("--gl-panel-blur", `${blur}px`);
    root.classList.toggle("gl-panels", opacity > 0 || blur > 0);
  }, [glass]);
}

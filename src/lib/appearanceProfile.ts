import { notifyThemeChanged, setDefaultThemeId } from "./themeScope";
import { fontStack, fontTracking } from "./fonts";

type RuntimeProfile = {
  id: string;
  name: string;
  font: string;
  accent: string;
  surface: string;
  surfaceOpacity: number;
  text: string;
  muted: string;
  border: string;
  borderOpacity: number;
  glass: string;
  glassOpacity: number;
  charts: [string, string, string, string, string];
  selectionBg?: string;
  selectionText?: string;
  dock?: string;
  selectorA?: string;
  selectorB?: string;
  selectorC?: string;
  statusOnline?: string;
  statusInGame?: string;
  statusOffline?: string;
  statusDevice?: string;
  dots?: string;
  trackBg?: string;
  panelColor?: string;
  loadingBg?: string;
};

type ProfileFile = { format: string; version: number; profile: RuntimeProfile };

const KEY = "game-launcher.appearance-profiles.v1";
const ACTIVE = "game-launcher.appearance-active.v1";

const presetFiles = import.meta.glob("../appearance-profiles/*.glprofile.json", {
  eager: true,
  import: "default",
}) as Record<string, ProfileFile>;

const presets = Object.entries(presetFiles)
  .filter(([, file]) => file?.format === "game-launcher-appearance-profile" && file.version === 1 && file.profile?.id && file.profile?.name)
  .sort(([a], [b]) => {
    const order = ["mono", "ocean", "sage", "amber", "cncbunni", "lavin"];
    const ai = order.indexOf(a.split("/").pop()?.replace(".glprofile.json", "") || "");
    const bi = order.indexOf(b.split("/").pop()?.replace(".glprofile.json", "") || "");
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.localeCompare(b);
  })
  .map(([, file]) => file.profile);

const base = presets.find((profile) => profile.id === "mono") || presets[0];
setDefaultThemeId(base.id);

function tint(hex: string, alpha: number) {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${value >> 16},${(value >> 8) & 255},${value & 255},${alpha})`;
}

/** Perceived brightness (0 = black, 1 = white) of a #rrggbb colour. */
function luminance(hex: string | undefined) {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return 0;
  const value = parseInt(hex.slice(1), 16);
  return (0.2126 * (value >> 16) + 0.7152 * ((value >> 8) & 255) + 0.0722 * (value & 255)) / 255;
}

function apply(profile: RuntimeProfile) {
  const root = document.documentElement;
  root.classList.add("gl-custom-appearance");
  // Native form controls (notably the password "reveal" eye of WebView2) are drawn black or white
  // depending on color-scheme: follow the theme so the eye stays visible on any background.
  root.style.setProperty("--gl-color-scheme", luminance(profile.surface) > 0.55 && luminance(profile.text) < 0.45 ? "light" : "dark");
  for (const [key, value] of Object.entries({
    "font-family": fontStack(profile.font),
    "font-tracking": fontTracking(profile.font),
    accent: profile.accent,
    surface: tint(profile.surface, profile.surfaceOpacity),
    "text-primary": profile.text,
    "text-secondary": profile.muted,
    border: tint(profile.border, profile.borderOpacity),
    "glass-tint": tint(profile.glass, profile.glassOpacity),
    "glass-solid": profile.glass,
    "selection-bg": profile.selectionBg || profile.accent,
    "selection-text": profile.selectionText || "#101116",
    "dock-bg": profile.dock || "#08090d",
    "selector-a": profile.selectorA || profile.charts[0],
    "selector-b": profile.selectorB || profile.charts[1],
    "selector-c": profile.selectorC || profile.charts[2],
    "status-online": profile.statusOnline || "#38bdf8",
    "status-ingame": profile.statusInGame || "#34d399",
    "status-offline": profile.statusOffline || "#71717a",
    "status-device": profile.statusDevice || profile.accent,
    dots: profile.dots || profile.muted,
  })) root.style.setProperty("--gl-" + key, value);
  // Colour of the selector tracks: only when the profile sets one (otherwise the default translucent grey stays).
  if (profile.trackBg) root.style.setProperty("--gl-track-bg", profile.trackBg);
  else root.style.removeProperty("--gl-track-bg");
  if (profile.panelColor) root.style.setProperty("--gl-panel-color", profile.panelColor);
  else root.style.removeProperty("--gl-panel-color");
  // Background of the startup screen; without one the launcher picks it by itself (see splashBackground.ts).
  if (profile.loadingBg) root.style.setProperty("--gl-loading-bg", profile.loadingBg);
  else root.style.removeProperty("--gl-loading-bg");
  profile.charts.forEach((color, index) => {
    root.style.setProperty("--gl-chart-" + (index + 1), color);
    root.style.setProperty("--gl-heat-" + (index + 1), color);
  });
}

export function restoreAppearanceProfile() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) || "[]");
    const custom = Array.isArray(saved) ? saved as RuntimeProfile[] : [];
    const profiles = [...presets, ...custom.filter((profile) => !presets.some((preset) => preset.id === profile.id))
      .map((profile) => ({ ...base, ...profile, charts: profile.charts || base.charts }))];
    const activeId = localStorage.getItem(ACTIVE);
    apply(profiles.find((profile) => profile.id === activeId) || base);
  } catch {
    // localStorage or appearance data may be unavailable.
  }
}

function allProfiles(): RuntimeProfile[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) || "[]");
    const custom = Array.isArray(saved) ? saved as RuntimeProfile[] : [];
    return [...presets, ...custom.filter((profile) => !presets.some((preset) => preset.id === profile.id))
      .map((profile) => ({ ...base, ...profile, charts: profile.charts || base.charts }))];
  } catch {
    return [...presets];
  }
}

/** Themes the user can pick from (built-in presets + the ones they saved). */
export function listAppearanceProfiles(): { id: string; name: string }[] {
  return allProfiles().map((profile) => ({ id: profile.id, name: profile.name }));
}

export function activeAppearanceProfileId(): string {
  try {
    return localStorage.getItem(ACTIVE) || base.id;
  } catch {
    return base.id;
  }
}

/** Applies a theme by id and remembers it as the active one. */
export function applyAppearanceProfileById(id: string) {
  const profile = allProfiles().find((candidate) => candidate.id === id);
  if (!profile) return;
  apply(profile);
  try {
    localStorage.setItem(ACTIVE, id);
    notifyThemeChanged();
  } catch {
    // ignore
  }
}

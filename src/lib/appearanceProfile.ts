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
    const order = ["mono", "ocean", "sage", "amber"];
    const ai = order.indexOf(a.split("/").pop()?.replace(".glprofile.json", "") || "");
    const bi = order.indexOf(b.split("/").pop()?.replace(".glprofile.json", "") || "");
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi) || a.localeCompare(b);
  })
  .map(([, file]) => file.profile);

const base = presets.find((profile) => profile.id === "mono") || presets[0];

function tint(hex: string, alpha: number) {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${value >> 16},${(value >> 8) & 255},${value & 255},${alpha})`;
}

function apply(profile: RuntimeProfile) {
  const root = document.documentElement;
  root.classList.add("gl-custom-appearance");
  for (const [key, value] of Object.entries({
    "font-family": profile.font,
    accent: profile.accent,
    surface: tint(profile.surface, profile.surfaceOpacity),
    "text-primary": profile.text,
    "text-secondary": profile.muted,
    border: tint(profile.border, profile.borderOpacity),
    "glass-tint": tint(profile.glass, profile.glassOpacity),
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
  })) root.style.setProperty("--gl-" + key, value);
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

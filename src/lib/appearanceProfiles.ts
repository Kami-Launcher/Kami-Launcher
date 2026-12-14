import type { CSSProperties } from "react";
import type {
  AccentPalette,
  ActivityChartPalette,
  AppearanceProfile,
  AppSettings,
} from "../types";

const CHART_PRESETS: Record<AccentPalette, AppearanceProfile["chart_colors"]> = {
  mono: ["#ffffff", "#d4d4d8", "#a1a1aa", "#71717a", "#52525b"],
  ocean: ["#56a3d9", "#9cd3f8", "#38bdf8", "#818cf8", "#22d3ee"],
  sage: ["#8fd1ad", "#c9e8d3", "#56a07b", "#ece2a8", "#a9dcc6"],
  amber: ["#f6c96c", "#fde68a", "#d69429", "#fb923c", "#f59e0b"],
};

const HEATMAP_PRESETS: Record<AccentPalette, AppearanceProfile["heatmap_colors"]> = {
  mono: ["#262626", "#3f3f46", "#71717a", "#a1a1aa", "#f4f4f5"],
  ocean: ["#0f2438", "#1d4e73", "#2b73a8", "#56a3d9", "#9cd3f8"],
  sage: ["#142c20", "#1f4b38", "#2f6b4f", "#56a07b", "#96dbb6"],
  amber: ["#33250d", "#664410", "#9c6818", "#d69429", "#f6c96c"],
};

export function createDefaultAppearanceProfile(
  palette: AccentPalette = "mono"
): AppearanceProfile {
  return {
    id: "default",
    name: "Game Launcher",
    font_family: "Inter",
    colors: {
      background: "#09090b",
      surface: "#18181b",
      surface_elevated: "#27272a",
      text: "#fafafa",
      text_muted: "#a1a1aa",
      accent: "#6ee7b7",
      accent_foreground: "#052e24",
      border: "#ffffff",
      button: "#ffffff",
      button_text: "#09090b",
      input: "#09090b",
      input_text: "#fafafa",
      nav_active: "#6ee7b7",
      nav_inactive: "#a1a1aa",
      success: "#6ee7b7",
      warning: "#fbbf24",
      danger: "#fb7185",
    },
    chart_colors: [...CHART_PRESETS[palette]] as AppearanceProfile["chart_colors"],
    heatmap_colors: [...HEATMAP_PRESETS[palette]] as AppearanceProfile["heatmap_colors"],
    glass_tint: "#ffffff",
    glass_tint_strength: 8,
  };
}

export function getAppearanceProfiles(
  settings: Pick<AppSettings, "appearance_profiles" | "accent_palette">
): AppearanceProfile[] {
  return settings.appearance_profiles?.length
    ? settings.appearance_profiles
    : [createDefaultAppearanceProfile(settings.accent_palette ?? "mono")];
}

export function getActiveAppearanceProfile(
  settings: Pick<AppSettings, "appearance_profiles" | "active_appearance_profile_id" | "accent_palette">
): AppearanceProfile {
  const profiles = getAppearanceProfiles(settings);
  return (
    profiles.find((profile) => profile.id === settings.active_appearance_profile_id) ??
    profiles[0] ??
    createDefaultAppearanceProfile(settings.accent_palette ?? "mono")
  );
}

export function toActivityChartPalette(profile: AppearanceProfile): ActivityChartPalette {
  return {
    chart: profile.chart_colors,
    heatmap: profile.heatmap_colors,
  };
}

export function appearanceProfileToCssVariables(profile: AppearanceProfile): CSSProperties {
  const { colors } = profile;
  return {
    backgroundColor: colors.background,
    color: colors.text,
    fontFamily: `"${profile.font_family}", system-ui, sans-serif`,
    ["--appearance-background" as string]: colors.background,
    ["--appearance-surface" as string]: colors.surface,
    ["--appearance-surface-elevated" as string]: colors.surface_elevated,
    ["--appearance-text" as string]: colors.text,
    ["--appearance-text-muted" as string]: colors.text_muted,
    ["--appearance-accent" as string]: colors.accent,
    ["--appearance-accent-foreground" as string]: colors.accent_foreground,
    ["--appearance-border" as string]: colors.border,
    ["--appearance-button" as string]: colors.button,
    ["--appearance-button-text" as string]: colors.button_text,
    ["--appearance-input" as string]: colors.input,
    ["--appearance-input-text" as string]: colors.input_text,
    ["--appearance-nav-active" as string]: colors.nav_active,
    ["--appearance-nav-inactive" as string]: colors.nav_inactive,
    ["--appearance-success" as string]: colors.success,
    ["--appearance-warning" as string]: colors.warning,
    ["--appearance-danger" as string]: colors.danger,
    ["--appearance-glass-tint" as string]: profile.glass_tint,
    ["--appearance-glass-strength" as string]: `${Math.max(0, Math.min(40, profile.glass_tint_strength))}%`,
  } as CSSProperties;
}

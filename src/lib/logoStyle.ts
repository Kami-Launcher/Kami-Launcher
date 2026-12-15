/** How the Kami logo is coloured. The logo is always white somewhere, mixed with the theme's own colour. */
export type LogoPreset = "white-accent" | "accent-white" | "custom";

export interface LogoStyle {
  preset: LogoPreset;
  /** Used when preset === "custom". */
  body: string;
  eyes: string;
}

export const LOGO_STYLE_KEY = "game-launcher.logo-style";
export const DEFAULT_LOGO_STYLE: LogoStyle = { preset: "white-accent", body: "#ffffff", eyes: "#0b0c10" };

export const LOGO_PRESET_LABELS: Record<Exclude<LogoPreset, "custom">, string> = {
  "white-accent": "Corps blanc · yeux couleur du thème",
  "accent-white": "Corps couleur du thème · yeux blancs",
};

/** Earlier versions stored other presets ("auto", black ones…): they all become the default. */
export function normalizeLogoStyle(style: Partial<LogoStyle> | null | undefined): LogoStyle {
  const preset = style?.preset;
  return {
    ...DEFAULT_LOGO_STYLE,
    ...style,
    preset: preset === "accent-white" || preset === "custom" ? preset : "white-accent",
  };
}

/** The CSS variable that holds the theme colour used for the logo. */
export const LOGO_THEME_VAR = "--gl-logo-theme";

function parseColor(value: string): [number, number, number] | null {
  const v = value.trim();
  const hex = v.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgb = v.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

const luma = ([r, g, b]: [number, number, number]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/**
 * The theme colour for the logo, taken from the theme's accent: always dark enough to read next to white.
 * A white accent (the mono theme) becomes black; any other accent is darkened when it is too light.
 */
export function themeLogoColor(accent: string): string {
  const rgb = parseColor(accent);
  if (!rgb) return "#0b0c10";
  if (luma(rgb) > 0.9) return "#0b0c10";
  const target = 0.42;
  const l = luma(rgb);
  const k = l > target ? target / l : 1;
  const [r, g, b] = rgb.map((c) => Math.round(c * k));
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/** Colours as CSS values; the theme colour comes from the variable written by the theme watcher. */
export function resolveLogoColors(style: LogoStyle): { body: string; eyes: string } {
  const theme = `var(${LOGO_THEME_VAR}, #0b0c10)`;
  switch (style.preset) {
    case "accent-white": return { body: theme, eyes: "#ffffff" };
    case "custom": return { body: style.body, eyes: style.eyes };
    default: return { body: "#ffffff", eyes: theme };
  }
}

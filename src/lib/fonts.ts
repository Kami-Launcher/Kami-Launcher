/**
 * Fonts of the appearance profiles. The bundled ones (see assets/fonts/fonts.css) are size-adjusted so their text is as wide as
 * the default font's; the two that cannot be matched with the size alone also get a small letter-spacing.
 */
const TRACKING: Record<string, string> = { "Grenze Gotisch": "0.02em", "Courier New": "-0.04em", "DotGothic16": "0.07em" };

/** CSS font-family value for a profile font name ("Inter" is the app's default font and stays unquoted-safe). */
export function fontStack(name: string): string {
  if (name === "Courier New") return '"GL Courier", "Courier New"';
  return name.includes(",") || name.includes('"') ? name : `"${name}"`;
}

/** Extra letter-spacing that keeps a font as wide as the default one ("normal" when none is needed). */
export function fontTracking(name: string): string {
  return TRACKING[name] ?? "normal";
}

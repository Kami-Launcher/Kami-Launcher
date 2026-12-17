import { useEffect } from "react";
import { LOGO_STYLE_KEY, LOGO_THEME_VAR, DEFAULT_LOGO_STYLE, normalizeLogoStyle, resolveLogoColors, themeLogoColor, type LogoStyle } from "../lib/logoStyle";
import { useLocalPref } from "../lib/localPref";

/** Writes the logo colours as CSS variables (they reference the theme accent, so theme changes follow automatically). */
function useApplyLogoStyle() {
  const [stored] = useLocalPref<LogoStyle>(LOGO_STYLE_KEY, DEFAULT_LOGO_STYLE);
  const style = normalizeLogoStyle(stored);
  useEffect(() => {
    const root = document.documentElement;
    const write = () => {
      const theme = themeLogoColor(getComputedStyle(root).getPropertyValue("--gl-accent") || "#ffffff");
      if (root.style.getPropertyValue(LOGO_THEME_VAR) !== theme) root.style.setProperty(LOGO_THEME_VAR, theme);
      const colors = resolveLogoColors(style);
      if (root.style.getPropertyValue("--gl-logo-body") !== colors.body) root.style.setProperty("--gl-logo-body", colors.body);
      if (root.style.getPropertyValue("--gl-logo-eyes") !== colors.eyes) root.style.setProperty("--gl-logo-eyes", colors.eyes);
    };
    write();
    // The "auto" preset depends on the active theme: re-evaluate whenever a theme rewrites the root variables.
    const observer = new MutationObserver(write);
    observer.observe(root, { attributes: true, attributeFilter: ["style"] });
    return () => observer.disconnect();
  }, [stored]);
}

/** Kami mascot, drawn as two separately coloured parts (body + eyes) so it can follow the theme. */
export const KAMI_BODY = "M 81.336546,6.2100868e-4 C 79.899396,0.02622101 78.447316,0.78716101 77.693966,2.318981 l -8.875,18.04492 c -1.22537,2.4916 -3.61564,4.20295 -6.36914,4.56055 l -10.90625,1.41601 c -2.57335,0.33421 -5.10289,-0.85678 -6.48242,-3.05468 l -9.27344,-14.77735 c -1.67466,-2.66813 -5.77945,-2.15309 -6.74414,0.84571 L 0.35607579,98.533821 C -1.1660742,103.26548 2.3836558,108.13539 7.3541258,108.13539 H 96.606076 c 5.220474,1e-5 9.148594,-4.80355 8.111334,-9.919929 L 85.479126,3.324841 c -0.38763,-1.91201 -1.90969,-3.07948999 -3.53125,-3.28905999 -0.2027,-0.0262 -0.40603,-0.0388 -0.61133,-0.0352000013 z";
export const KAMI_EYES = "m 73.067016,41.967421 c -3.11193,0 -5.61719,2.61486 -5.61719,5.86328 v 19.36328 c 0,3.24842 2.50526,5.86328 5.61719,5.86328 3.11192,0 5.61718,-2.61486 5.61718,-5.86328 v -19.36328 c 0,-3.24842 -2.50526,-5.86328 -5.61718,-5.86328 z m -32.91797,1.65625 c -3.11193,0 -5.61719,2.50525 -5.61719,5.61718 v 18.28907 c 0,3.11192 2.50526,5.61718 5.61719,5.61718 3.11193,0 5.61719,-2.50526 5.61719,-5.61718 v -18.28907 c 0,-3.11193 -2.50526,-5.61718 -5.61719,-5.61718 z";

export function BrandLogo({ className = "w-5 h-5" }: { className?: string }) {
  useApplyLogoStyle();
  return (
    <svg
      viewBox="0 0 104.88437 108.1354"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* style (not the fill attribute): Safari/WebKit (macOS) ignores var() in presentation attributes */}
      <path d={KAMI_BODY} style={{ fill: "var(--gl-logo-body, #ffffff)" }} />
      <path d={KAMI_EYES} style={{ fill: "var(--gl-logo-eyes, #0b0c10)" }} />
    </svg>
  );
}

/**
 * Sleek modern Instant Replay / Clip aperture icon:
 * geometric replay arc with arrowhead framing a rounded play triangle.
 */
export function ClipIcon({
  className = "w-[18px] h-[18px]",
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M20.2 12.2a8.2 8.2 0 1 1-2.55-5.95L19.6 8.2"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M20.2 4.6V8.4H16.4"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10.35 8.85L15.65 12L10.35 15.15V8.85Z"
        fill="currentColor"
      />
    </svg>
  );
}

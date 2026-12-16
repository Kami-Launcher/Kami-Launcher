import { useEffect, useState } from "react";

type Rgb = [number, number, number];

/** Any CSS colour (hex, rgb(), color-mix(), var() already substituted…) as 0-255 channels, read back from the browser. */
function toRgb(color: string): Rgb | null {
  const probe = document.createElement("span");
  probe.style.color = color;
  if (!probe.style.color) return null;
  document.body.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  const legacy = computed.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (legacy) return [Number(legacy[1]), Number(legacy[2]), Number(legacy[3])];
  const modern = computed.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i);
  return modern ? [Number(modern[1]) * 255, Number(modern[2]) * 255, Number(modern[3]) * 255] : null;
}

const luma = ([r, g, b]: Rgb) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** Below this gap in lightness, two colours are too close to tell apart. */
const MIN_GAP = 0.3;

/** The colour is kept so the next start can paint it before the app code even loads (see public/boot.js). */
function remember(color: string) {
  try { localStorage.setItem("game-launcher.splash-bg", color); } catch { /* storage may be unavailable */ }
}

export interface SplashBackground {
  color: string;
  /** True when the colour is light, so the bar and text must be dark. */
  light: boolean;
}

/**
 * Background of the startup screen: the colour chosen in a custom theme if there is one. Otherwise it is the theme's own colour, unless the mascot's body has (almost) the same lightness:
 * then the background takes the colour of the mascot's eyes, so the whole mascot shows. If the eyes are no different
 * either (an all-black mascot on purpose), nothing changes. Returns null when nothing has to change.
 */
export function useSplashBackground(): SplashBackground | null {
  const [background, setBackground] = useState<SplashBackground | null>(null);
  useEffect(() => {
    const root = document.documentElement;
    const evaluate = () => {
      const styles = getComputedStyle(root);
      // A custom theme can choose this colour itself: it wins over the automatic rule.
      const chosen = toRgb(styles.getPropertyValue("--gl-loading-bg").trim());
      if (chosen) {
        const color = `rgb(${Math.round(chosen[0])}, ${Math.round(chosen[1])}, ${Math.round(chosen[2])})`;
        remember(color);
        return setBackground((current) => (current?.color === color ? current : { color, light: luma(chosen) > 0.6 }));
      }
      const themeBg = toRgb(styles.getPropertyValue("--gl-dock-bg").trim() || "#08090d");
      const body = toRgb(styles.getPropertyValue("--gl-logo-body").trim() || "#ffffff");
      const eyes = toRgb(styles.getPropertyValue("--gl-logo-eyes").trim() || "#0b0c10");
      const bodyLight = body ? luma(body) : 0;
      if (themeBg) remember(`rgb(${Math.round(themeBg[0])}, ${Math.round(themeBg[1])}, ${Math.round(themeBg[2])})`);
      if (!themeBg || !body || !eyes || Math.abs(bodyLight - luma(themeBg)) >= MIN_GAP || Math.abs(luma(eyes) - bodyLight) < MIN_GAP) {
        return setBackground((current) => (current === null ? current : null));
      }
      const color = `rgb(${Math.round(eyes[0])}, ${Math.round(eyes[1])}, ${Math.round(eyes[2])})`;
      remember(color);
      setBackground((current) => (current?.color === color ? current : { color, light: luma(eyes) > 0.6 }));
    };
    evaluate();
    // The mascot's colours are written to the root a moment after the first render, and follow theme changes.
    const observer = new MutationObserver(evaluate);
    observer.observe(root, { attributes: true, attributeFilter: ["style", "class"] });
    return () => observer.disconnect();
  }, []);
  return background;
}

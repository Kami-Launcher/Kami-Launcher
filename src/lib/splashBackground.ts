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

/** Below this gap in lightness, the mascot would melt into the background. */
const MIN_GAP = 0.3;

/**
 * Background of the startup screen. It is the theme's own colour, unless the mascot has (almost) the same lightness as that
 * colour: then the background turns light (dark mascot) or dark (light mascot) so the mascot stays fully visible.
 * Returns null when nothing has to change.
 */
export function useSplashBackground(): string | null {
  const [background, setBackground] = useState<string | null>(null);
  useEffect(() => {
    const root = document.documentElement;
    const evaluate = () => {
      const styles = getComputedStyle(root);
      const themeBg = toRgb(styles.getPropertyValue("--gl-dock-bg").trim() || "#08090d");
      const body = toRgb(styles.getPropertyValue("--gl-logo-body").trim() || "#ffffff");
      if (!themeBg || !body) return setBackground(null);
      const bodyLight = luma(body);
      if (Math.abs(bodyLight - luma(themeBg)) >= MIN_GAP) return setBackground(null);
      setBackground(bodyLight < 0.5 ? "#ececf0" : "#08090d");
    };
    evaluate();
    // The mascot's colours are written to the root a moment after the first render, and follow theme changes.
    const observer = new MutationObserver(evaluate);
    observer.observe(root, { attributes: true, attributeFilter: ["style", "class"] });
    return () => observer.disconnect();
  }, []);
  return background;
}

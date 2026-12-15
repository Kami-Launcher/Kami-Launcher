import { useLocalPref } from "../lib/localPref";
import { DEFAULT_PANEL_GLASS, PANEL_GLASS_KEY, type PanelGlass } from "../lib/panelGlass";
import { useI18n } from "../lib/i18n";
import { ColorDot } from "./ColorDot";

export function PanelGlassCard() {
  const { pick } = useI18n();
  const [glass, setGlass] = useLocalPref<PanelGlass>(PANEL_GLASS_KEY, DEFAULT_PANEL_GLASS);
  const value = { ...DEFAULT_PANEL_GLASS, ...glass };
  const shown = value.color || (typeof document !== "undefined"
    ? getComputedStyle(document.documentElement).getPropertyValue("--gl-panel-color").trim() || getComputedStyle(document.documentElement).getPropertyValue("--gl-dock-bg").trim() || "#0b0c10"
    : "#0b0c10");
  return (
    <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-4">
      <div className="text-xs font-medium text-white/45 uppercase tracking-wider">{pick("Lisibilité des panneaux", "Panel readability")}</div>
      <label className="block text-xs text-white/70">
        {pick("Opacité", "Opacity")} · {value.opacity}%
        <input type="range" min={0} max={100} step={5} value={value.opacity} onChange={(e) => setGlass({ ...value, opacity: Number(e.target.value) })} className="mt-2 w-full accent-white" />
      </label>
      <label className="block text-xs text-white/70">
        {pick("Flou", "Blur")} · {value.blur ?? 0}px
        <input type="range" min={0} max={40} step={2} value={value.blur ?? 0} onChange={(e) => setGlass({ ...value, blur: Number(e.target.value) })} className="mt-2 w-full accent-white" />
      </label>
      <div className="flex items-center gap-2.5 text-xs text-white/70">
        <ColorDot value={shown.startsWith("#") && shown.length === 7 ? shown : "#0b0c10"} onChange={(color) => setGlass({ ...value, color })} label={pick("Couleur des panneaux", "Panel colour")} size={28} />
        {pick("Couleur des panneaux", "Panel colour")}
      </div>
      {(value.opacity > 0 || value.color || (value.blur ?? 0) > 0) && (
        <button type="button" onClick={() => setGlass(DEFAULT_PANEL_GLASS)} className="self-start rounded-full bg-white/[0.08] px-3 py-1.5 text-xs text-white/80 hover:bg-white/[0.15]">
          {pick("Remettre comme le thème", "Back to the theme")}
        </button>
      )}
    </div>
  );
}

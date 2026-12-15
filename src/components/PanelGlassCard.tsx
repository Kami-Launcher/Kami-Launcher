import { useLocalPref } from "../lib/localPref";
import { DEFAULT_PANEL_GLASS, PANEL_GLASS_KEY, type PanelGlass } from "../lib/panelGlass";
import { useI18n } from "../lib/i18n";

export function PanelGlassCard() {
  const { pick } = useI18n();
  const [glass, setGlass] = useLocalPref<PanelGlass>(PANEL_GLASS_KEY, DEFAULT_PANEL_GLASS);
  const value = { ...DEFAULT_PANEL_GLASS, ...glass };
  return (
    <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-4">
      <div>
        <div className="text-xs font-medium text-white/45 uppercase tracking-wider">{pick("Lisibilité des panneaux", "Panel readability")}</div>
        <p className="mt-1 text-xs text-white/50">
          {pick(
            "Pour tous les thèmes : l'opacité fait passer les cartes du blanc translucide du thème à une version foncée de la couleur du thème (100 %), sans jamais virer au gris. Le flou floute le fond derrière. 0 % = comme le thème.",
            "For every theme: opacity takes cards from the theme's translucent white to a dark shade of the theme colour (100 %), never turning grey. Blur softens the background behind. 0 % = as the theme."
          )}
        </p>
      </div>
      <label className="block text-xs text-white/70">
        {pick("Opacité", "Opacity")} · {value.opacity}%
        <input type="range" min={0} max={100} step={5} value={value.opacity} onChange={(e) => setGlass({ ...value, opacity: Number(e.target.value) })} className="mt-2 w-full accent-white" />
      </label>
      <label className="block text-xs text-white/70">
        {pick("Flou", "Blur")} · {value.blur}px
        <input type="range" min={0} max={40} step={2} value={value.blur} onChange={(e) => setGlass({ ...value, blur: Number(e.target.value) })} className="mt-2 w-full accent-white" />
      </label>
      {(value.opacity > 0 || value.blur > 0) && (
        <button type="button" onClick={() => setGlass(DEFAULT_PANEL_GLASS)} className="self-start rounded-full bg-white/[0.08] px-3 py-1.5 text-xs text-white/80 hover:bg-white/[0.15]">
          {pick("Remettre comme le thème", "Back to the theme")}
        </button>
      )}
    </div>
  );
}

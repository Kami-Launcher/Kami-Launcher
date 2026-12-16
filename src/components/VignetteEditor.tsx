import { useI18n } from "../lib/i18n";
import { ColorDot } from "./ColorDot";
import type { VignetteConfig, VignetteMode } from "../lib/vignette";

/** Mode buttons + colour + intensity, shared by Settings and the per-game popup. */
export function VignetteEditor({ value, onChange }: { value: VignetteConfig; onChange: (next: VignetteConfig) => void }) {
  const { pick } = useI18n();
  const modes: [VignetteMode, string][] = [
    ["none", pick("Aucune", "None")],
    ["light", pick("Légère", "Light")],
    ["normal", pick("Normale", "Normal")],
    ["dark", pick("Sombre", "Dark")],
    ["color", pick("Colorée", "Coloured")],
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-5 gap-1 rounded-2xl bg-white/[0.06] gl-track p-1">
        {modes.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => onChange({ ...value, mode: id })}
            className={`h-8 min-w-0 truncate rounded-xl px-1 text-[11px] font-semibold transition ${value.mode === id ? "bg-white text-zinc-950" : "text-white/65 hover:text-white"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {value.mode !== "none" && (
        <div className="flex items-center gap-4 text-xs text-white/70">
          {value.mode === "color" && (
            <label className="flex shrink-0 cursor-pointer items-center gap-2">
              <ColorDot value={value.color} onChange={(color) => onChange({ ...value, color })} label={pick("Couleur de la vignette", "Vignette colour")} />
              {pick("Couleur", "Colour")}
            </label>
          )}
          <input type="range" min={0} max={100} step={5} value={value.intensity} onChange={(e) => onChange({ ...value, intensity: Number(e.target.value) })} aria-label={pick("Intensité", "Intensity")} title={`${pick("Intensité", "Intensity")} · ${value.intensity}%`} className="min-w-0 flex-1 accent-white" />
        </div>
      )}
      {value.mode !== "none" && (
        <div className="flex items-center gap-4 text-xs text-white/70">
          <span className="w-16 shrink-0">{pick("Étendue", "Spread")}</span>
          <input type="range" min={0} max={100} step={5} value={value.spread} onChange={(e) => onChange({ ...value, spread: Number(e.target.value) })} aria-label={pick("Étendue", "Spread")} title={`${pick("Étendue", "Spread")} · ${value.spread}%`} className="min-w-0 flex-1 accent-white" />
        </div>
      )}
    </div>
  );
}

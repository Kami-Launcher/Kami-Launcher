import { useI18n } from "../lib/i18n";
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
      <div className="grid grid-cols-5 gap-1 rounded-2xl bg-white/[0.06] p-1">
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
              <span className="relative block h-7 w-7 overflow-hidden rounded-full border border-white/30 transition hover:scale-110" style={{ backgroundColor: value.color }}>
                <input type="color" value={value.color} onChange={(e) => onChange({ ...value, color: e.target.value })} aria-label={pick("Couleur de la vignette", "Vignette colour")} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
              </span>
              {pick("Couleur", "Colour")}
            </label>
          )}
          <label className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span>{pick("Intensité", "Intensity")} · {value.intensity}%</span>
            <input type="range" min={0} max={100} step={5} value={value.intensity} onChange={(e) => onChange({ ...value, intensity: Number(e.target.value) })} className="w-full accent-white" />
          </label>
        </div>
      )}
    </div>
  );
}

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
      <div className="inline-flex flex-wrap rounded-full bg-white/[0.06] p-1 gap-1">
        {modes.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => onChange({ ...value, mode: id })}
            className={`px-3 h-7 rounded-full text-xs font-semibold transition ${value.mode === id ? "bg-white text-zinc-950" : "text-white/65 hover:text-white"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {value.mode === "color" && (
        <label className="flex items-center justify-between gap-3 text-xs text-white/70">
          {pick("Couleur", "Colour")}
          <input type="color" value={value.color} onChange={(e) => onChange({ ...value, color: e.target.value })} className="h-7 w-10 bg-transparent" />
        </label>
      )}
      {value.mode !== "none" && (
        <label className="block text-xs text-white/70">
          {pick("Intensité", "Intensity")} · {value.intensity}%
          <input type="range" min={0} max={100} step={5} value={value.intensity} onChange={(e) => onChange({ ...value, intensity: Number(e.target.value) })} className="mt-2 w-full accent-white" />
        </label>
      )}
    </div>
  );
}

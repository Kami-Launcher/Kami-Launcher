import { useLocalPref } from "../lib/localPref";
import { DEFAULT_LOGO_STYLE, LOGO_PRESET_LABELS, LOGO_STYLE_KEY, normalizeLogoStyle, resolveLogoColors, type LogoPreset, type LogoStyle } from "../lib/logoStyle";
import { BrandLogo } from "./BrandLogo";
import { useI18n } from "../lib/i18n";

/** Small standalone preview so each choice shows its own colours (the main logo uses the chosen style). */
function Preview({ body, eyes }: { body: string; eyes: string }) {
  return (
    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#101116]">
      <span style={{ ["--gl-logo-body" as string]: body, ["--gl-logo-eyes" as string]: eyes }}>
        <BrandLogo className="h-8 w-8" />
      </span>
    </span>
  );
}

const SWATCHES = ["#ffffff", "#101116", "#ff9cc4", "#8f3a63", "#3d749a", "#6aa57f", "#d98a2b", "#a78bfa"];

/** One line of the custom box: the part's name, round colour swatches, and a round picker for any other colour. */
function ColorRow({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  const known = SWATCHES.some((c) => c.toLowerCase() === value.toLowerCase());
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <span className="w-12 shrink-0 text-white/70">{label}</span>
      {SWATCHES.map((color) => {
        const selected = color.toLowerCase() === value.toLowerCase();
        return (
          <button
            key={color}
            type="button"
            aria-label={`${label} ${color}`}
            aria-pressed={selected}
            onClick={() => onChange(color)}
            style={{ backgroundColor: color }}
            className={`h-7 w-7 rounded-full border border-white/25 transition ${selected ? "ring-2 ring-white ring-offset-2 ring-offset-[#1a1b20]" : "hover:scale-110"}`}
          />
        );
      })}
      <label
        title="Autre couleur"
        style={{ backgroundColor: known ? "transparent" : value }}
        className={`relative flex h-7 w-7 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-white/50 text-white/70 transition hover:scale-110 ${known ? "" : "ring-2 ring-white ring-offset-2 ring-offset-[#1a1b20]"}`}
      >
        {known && <span aria-hidden="true">+</span>}
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={`${label} : autre couleur`} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </label>
    </div>
  );
}

export function LogoStyleCard() {
  const { pick } = useI18n();
  const [style, setStyle] = useLocalPref<LogoStyle>(LOGO_STYLE_KEY, DEFAULT_LOGO_STYLE);
  const current: LogoStyle = normalizeLogoStyle(style);
  const choose = (preset: LogoPreset) => setStyle({ ...current, preset });
  const entries: [LogoPreset, string][] = [
    ...(Object.entries(LOGO_PRESET_LABELS) as [LogoPreset, string][]),
    ["custom", pick("Personnalisé", "Custom")],
  ];
  return (
    <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-4">
      <div>
        <div className="text-xs font-medium text-white/45 uppercase tracking-wider">{pick("Logo", "Logo")}</div>
        <p className="mt-1 text-xs text-white/50">{pick("Le logo est toujours en partie blanc, mélangé à la couleur de ton thème (noir pour Mono, bleu, vert, orange, rose pour les autres).", "The logo is always partly white, mixed with your theme colour (black for Mono, blue, green, orange, pink for the others).")}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {entries.map(([preset, label]) => {
          const colors = resolveLogoColors({ ...current, preset });
          const active = current.preset === preset;
          const isCustom = preset === "custom";
          return (
            <div
              key={preset}
              className={`rounded-xl transition ${isCustom && active ? "sm:col-span-2" : ""} ${active ? "bg-white/15 ring-1 ring-white/70 text-white" : "bg-white/[0.05] text-white/70 hover:bg-white/10"}`}
            >
              <button
                type="button"
                onClick={() => choose(preset)}
                aria-pressed={active}
                className="flex w-full items-center gap-3 rounded-xl p-2.5 text-left text-xs"
              >
                <Preview body={colors.body} eyes={colors.eyes} />
                <span className="min-w-0 flex-1">{label}</span>
              </button>
              {isCustom && active && (
                <div className="flex flex-col gap-3 px-3 pb-3 pt-1 text-xs text-white/80">
                  <ColorRow label={pick("Corps", "Body")} value={current.body} onChange={(body) => setStyle({ ...current, body })} />
                  <ColorRow label={pick("Yeux", "Eyes")} value={current.eyes} onChange={(eyes) => setStyle({ ...current, eyes })} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

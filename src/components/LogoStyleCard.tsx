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
          return (
            <button
              key={preset}
              type="button"
              onClick={() => choose(preset)}
              aria-pressed={active}
              className={`flex items-center gap-3 rounded-xl p-2.5 text-left text-xs transition ${active ? "bg-white/15 ring-1 ring-white/70 text-white" : "bg-white/[0.05] text-white/70 hover:bg-white/10"}`}
            >
              <Preview body={colors.body} eyes={colors.eyes} />
              <span className="min-w-0 flex-1">{label}</span>
            </button>
          );
        })}
      </div>
      {current.preset === "custom" && (
        <div className="flex flex-wrap items-center gap-4 text-xs text-white/70">
          <label className="flex items-center gap-2">{pick("Corps", "Body")}
            <input type="color" value={current.body} onChange={(e) => setStyle({ ...current, body: e.target.value })} className="h-8 w-12 rounded bg-transparent" />
          </label>
          <label className="flex items-center gap-2">{pick("Yeux", "Eyes")}
            <input type="color" value={current.eyes} onChange={(e) => setStyle({ ...current, eyes: e.target.value })} className="h-8 w-12 rounded bg-transparent" />
          </label>
        </div>
      )}
    </div>
  );
}

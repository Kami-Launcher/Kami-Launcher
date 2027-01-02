import { useEffect, useMemo, useRef, useState } from "react";
import { useLocalPref } from "../lib/localPref";
import { ColorDot } from "./ColorDot";
import { api } from "../lib/tauri";
import { usePlatformInfo } from "../lib/platformInfo";
import { useI18n, tr } from "../lib/i18n";
import { KAMI_BODY, KAMI_EYES } from "./BrandLogo";
import { LOGO_PRESET_LABELS, normalizeLogoStyle, resolveLogoColors, type LogoPreset, type LogoStyle } from "../lib/logoStyle";

type IconTarget = "tray" | "app";
type SystemIconStyle = LogoStyle & {
  backgroundMode: "transparent" | "color";
  backgroundColor: string;
};
const KEYS: Record<IconTarget, string> = { tray: "game-launcher.tray-icon-style", app: "game-launcher.app-icon-style" };
const DEFAULT_STYLE: SystemIconStyle = {
  preset: "white-accent", body: "#ffffff", eyes: "#0b0c10",
  backgroundMode: "color", backgroundColor: "#101116",
};

function normalizeSystemIconStyle(value: Partial<SystemIconStyle> | null | undefined): SystemIconStyle {
  return {
    ...normalizeLogoStyle(value),
    backgroundMode: value?.backgroundMode === "color" ? "color" : "transparent",
    backgroundColor: /^#[0-9a-f]{6}$/i.test(value?.backgroundColor ?? "") ? value!.backgroundColor! : DEFAULT_STYLE.backgroundColor,
  };
}

function drawIcon(canvas: HTMLCanvasElement, style: SystemIconStyle, size: number) {
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext("2d"); if (!ctx) return;
  ctx.clearRect(0, 0, size, size);
  if (style.backgroundMode === "color") {
    // Match the official app icon: a full-bleed, heavily rounded square tile.
    const radius = size * 0.285;
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, radius);
    ctx.fillStyle = style.backgroundColor;
    ctx.fill();
  }
  const colors = resolveLogoColors(style);
  const theme = getComputedStyle(document.documentElement).getPropertyValue("--gl-logo-theme").trim() || "#0b0c10";
  const color = (value: string) => value.startsWith("var(") ? theme : value;
  // The official icon leaves generous, even breathing room around the mascot.
  // Keep the original logo proportions and center it in the icon tile.
  const height = size * (style.backgroundMode === "color" ? 0.66 : 0.92);
  const scale = height / 108.1354, width = 104.88437 * scale;
  ctx.save(); ctx.translate((size - width) / 2, (size - height) / 2); ctx.scale(scale, scale);
  ctx.fillStyle = color(colors.body); ctx.fill(new Path2D(KAMI_BODY));
  ctx.fillStyle = color(colors.eyes); ctx.fill(new Path2D(KAMI_EYES));
  ctx.restore();
}
function makePreview(style: SystemIconStyle) {
  const canvas = document.createElement("canvas"); drawIcon(canvas, style, 112); return canvas.toDataURL("image/png");
}
async function makePng(style: SystemIconStyle) {
  const canvas = document.createElement("canvas"); drawIcon(canvas, style, 512);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Impossible de générer l’icône PNG.");
  return Array.from(new Uint8Array(await blob.arrayBuffer()));
}

export function SystemIconStyleCard({ target }: { target: IconTarget }) {
  const { pick } = useI18n(); const platform = usePlatformInfo();
  const [stored, setStored] = useLocalPref<SystemIconStyle>(KEYS[target], DEFAULT_STYLE);
  const style = useMemo(() => normalizeSystemIconStyle(stored), [stored]);
  const [pendingStyle, setPendingStyle] = useState<SystemIconStyle | null>(null);
  const applyQueueRef = useRef<Promise<void>>(Promise.resolve());
  const latestApplyIdRef = useRef(0);
  const updateStyle = (nextStyle: SystemIconStyle) => {
    const normalized = normalizeSystemIconStyle(nextStyle);
    setStored(normalized);
    setPendingStyle(normalized);
  };
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const image = useMemo(() => makePreview(style), [style]);
  const defaultImage = useMemo(() => makePreview(DEFAULT_STYLE), []);
  const choose = (preset: LogoPreset) => updateStyle({ ...style, preset });
  const entries: [LogoPreset, string][] = [
    ...(Object.entries(LOGO_PRESET_LABELS) as [LogoPreset, string][]).map(([preset, label]): [LogoPreset, string] => [preset, tr(label)]),
    ["custom", pick("Personnalisé", "Custom")],
  ];
  const isTray = target === "tray";
  const label = isTray ? pick("Icône du Tray / barre des menus", "Tray / menu bar icon")
    : platform?.os === "macos" ? pick("Icône du Dock", "Dock icon") : pick("Icône de la barre des tâches", "Taskbar icon");
  const applyStyle = async (nextStyle: SystemIconStyle) => {
    setBusy(true); setNotice(null);
    try {
      const png = await makePng(nextStyle);
      if (isTray) await api.updateTrayIcon(png, false); else await api.updateAppIcon(png);
      setNotice({ ok: true, text: pick("Icône mise à jour.", "Icon updated.") });
    } catch (error) { setNotice({ ok: false, text: String(error) }); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (!pendingStyle) return;
    const applyId = ++latestApplyIdRef.current;
    const nextStyle = pendingStyle;
    const timer = window.setTimeout(() => {
      setBusy(true);
      setNotice(null);
      applyQueueRef.current = applyQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          const png = await makePng(nextStyle);
          // Skip stale renders before writing the icon. Newer edits are queued after this one.
          if (applyId !== latestApplyIdRef.current) return;
          if (isTray) await api.updateTrayIcon(png, false);
          else await api.updateAppIcon(png);
          if (applyId === latestApplyIdRef.current) {
            setNotice({ ok: true, text: pick("Icône mise à jour.", "Icon updated.") });
            setPendingStyle(null);
            setBusy(false);
          }
        })
        .catch((error) => {
          if (applyId === latestApplyIdRef.current) {
            setNotice({ ok: false, text: String(error) });
            setPendingStyle(null);
            setBusy(false);
          }
        });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [pendingStyle, isTray, pick]);
  const resetToDefault = () => updateStyle({ ...DEFAULT_STYLE });
  return <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-4">
    <div><div className="text-xs font-medium text-white/45 uppercase tracking-wider">{label}</div>
      <p className="mt-1 text-xs text-white/50">{pick("Personnalisation indépendante du logo et de l’autre icône, avec les mêmes styles, couleurs et réglages que la section Logo.", "Independent from the logo and the other icon, with the same styles, colours and controls as the Logo section.")}</p></div>
    <div className="flex items-center gap-4">
      <img src={image} alt="" className="h-14 w-14 shrink-0 rounded-xl bg-[repeating-conic-gradient(#2a2c35_0%_25%,#1b1c23_0%_50%)] bg-[length:12px_12px]" />
      <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
        <button type="button" onClick={resetToDefault} disabled={busy} aria-pressed={JSON.stringify(style) === JSON.stringify(DEFAULT_STYLE)}
          className={`flex items-center gap-2 rounded-xl p-2 text-left text-xs transition ${JSON.stringify(style) === JSON.stringify(DEFAULT_STYLE) ? "bg-white/15 ring-1 ring-white/70 text-white" : "bg-white/[0.05] text-white/70 hover:bg-white/10"} disabled:opacity-50`}>
          <span className="h-8 w-8 shrink-0 overflow-hidden rounded-lg bg-[#101116]">
            <img src={defaultImage} alt="" className="h-full w-full object-contain" />
          </span>
          <span>{pick("Par défaut", "Default")}</span>
        </button>
        {entries.map(([preset, entryLabel]) => {
          const active = style.preset === preset; const colors = resolveLogoColors({ ...style, preset });
          const theme = getComputedStyle(document.documentElement).getPropertyValue("--gl-logo-theme").trim() || "#0b0c10";
          const body = colors.body.startsWith("var(") ? theme : colors.body;
          const eyes = colors.eyes.startsWith("var(") ? theme : colors.eyes;
          return <button key={preset} type="button" onClick={() => choose(preset)} aria-pressed={active}
            className={`flex items-center gap-2 rounded-xl p-2 text-left text-xs transition ${active ? "bg-white/15 ring-1 ring-white/70 text-white" : "bg-white/[0.05] text-white/70 hover:bg-white/10"}`}>
            <span className="h-8 w-8 shrink-0 rounded-lg bg-[#101116] p-1.5"><svg viewBox="0 0 104.88437 108.1354" className="h-full w-full" aria-hidden="true"><path d={KAMI_BODY} fill={body}/><path d={KAMI_EYES} fill={eyes}/></svg></span>
            <span>{entryLabel}</span>
          </button>;
        })}
      </div>
    </div>
    {style.preset === "custom" && <div className="flex flex-wrap items-center gap-6 text-xs">
      <label className="flex items-center gap-2.5"><ColorDot value={style.body} onChange={body => updateStyle({ ...style, body })} label={pick("Corps : choisir la couleur", "Body: choose colour")} size={32}/><span className="text-white/80">{pick("Corps", "Body")}</span></label>
      <label className="flex items-center gap-2.5"><ColorDot value={style.eyes} onChange={eyes => updateStyle({ ...style, eyes })} label={pick("Yeux : choisir la couleur", "Eyes: choose colour")} size={32}/><span className="text-white/80">{pick("Yeux", "Eyes")}</span></label>
    </div>}
    <div className="rounded-xl bg-white/[0.04] p-3">
      <div className="mb-2 flex items-center justify-between gap-3 text-xs">
        <span className="font-medium text-white/80">{pick("Fond de l’icône", "Icon background")}</span>
        <span className="text-white/55">{style.backgroundMode === "color" ? pick("Fond coloré", "Coloured") : pick("Transparent", "Transparent")}</span>
      </div>
      <div className="inline-flex rounded-full bg-white/[0.06] gl-track p-1 gap-1" role="group" aria-label={pick("Fond transparent ou coloré", "Transparent or coloured background")}>
        {([["transparent", pick("Transparent", "Transparent")], ["color", pick("Fond coloré", "Coloured background")]] as const).map(([mode, modeLabel]) => (
          <button key={mode} type="button" aria-pressed={style.backgroundMode === mode}
            onClick={() => updateStyle({ ...style, backgroundMode: mode })}
            className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${style.backgroundMode === mode ? "bg-white text-zinc-950" : "text-white/65 hover:text-white"}`}>
            {modeLabel}
          </button>
        ))}
      </div>
      {style.backgroundMode === "color" && (
        <div className="mt-3 flex items-center gap-2.5 text-xs">
          <ColorDot value={style.backgroundColor} onChange={backgroundColor => updateStyle({ ...style, backgroundColor })} label={pick("Choisir la couleur du fond", "Choose background colour")} size={32}/>
          <span className="text-white/80">{pick("Couleur du fond", "Background colour")}</span>
        </div>
      )}
    </div>
    {(busy || notice) && <p role="status" aria-live="polite" className={`text-xs ${notice && !notice.ok ? "text-red-300" : "text-emerald-300"}`}>{busy ? pick("Mise à jour automatique…", "Applying automatically…") : notice?.text}</p>}
  </div>;
}

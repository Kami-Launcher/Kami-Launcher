import { useEffect, useMemo, useState } from "react";
import { Check, Download, Image as ImageIcon } from "lucide-react";
import type { AppSettings } from "../types";
import { useI18n } from "../lib/i18n";
import { shortcutPngBytes, shortcutPreviewUrl, type ShortcutStyle } from "../lib/shortcutIcon";

type RpcArtworkTheme = "dark" | "light";

type ArtworkVariant = {
  file: string;
  size: number;
  style: ShortcutStyle;
  label: string;
  background: "solid" | "transparent";
};

const LAUNCHER_ARTWORK: Record<RpcArtworkTheme, ArtworkVariant> = {
  dark: {
    file: "launcher-dark.png",
    size: 512,
    style: { shape: "square", cat: "white" },
    label: "Chat blanc · yeux noirs",
    background: "solid",
  },
  light: {
    file: "launcher-light.png",
    size: 512,
    style: { shape: "square", cat: "black" },
    label: "Chat noir · yeux blancs",
    background: "solid",
  },
};

const SMALL_ARTWORK: Record<RpcArtworkTheme, ArtworkVariant> = {
  dark: {
    file: "small-dark.png",
    size: 256,
    style: { shape: "transparent", cat: "white" },
    label: "Chat blanc · yeux noirs",
    background: "transparent",
  },
  light: {
    file: "small-light.png",
    size: 256,
    style: { shape: "transparent", cat: "black" },
    label: "Chat noir · yeux blancs",
    background: "transparent",
  },
};

export function DiscordRpcAppearanceCard({
  settings,
  onSave,
}: {
  settings: AppSettings;
  onSave: (launcherTheme: RpcArtworkTheme, smallImageTheme: RpcArtworkTheme, useGameCover: boolean) => Promise<void>;
}) {
  const { pick } = useI18n();
  const [launcherTheme, setLauncherTheme] = useState<RpcArtworkTheme>(settings.discord_rpc_launcher_theme ?? "dark");
  const [smallImageTheme, setSmallImageTheme] = useState<RpcArtworkTheme>(settings.discord_rpc_small_image_theme ?? "dark");
  const [useGameCover, setUseGameCover] = useState(settings.discord_rpc_use_game_cover ?? true);
  const [saving, setSaving] = useState(false);
  const [exportingFile, setExportingFile] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const variants = useMemo(
    () => [...Object.values(LAUNCHER_ARTWORK), ...Object.values(SMALL_ARTWORK)],
    []
  );
  const previews = useMemo(
    () => Object.fromEntries(variants.map((variant) => [
      variant.file,
      shortcutPreviewUrl(variant.style, variant.size),
    ])) as Record<string, string>,
    [variants]
  );

  useEffect(() => {
    setLauncherTheme(settings.discord_rpc_launcher_theme ?? "dark");
    setSmallImageTheme(settings.discord_rpc_small_image_theme ?? "dark");
    setUseGameCover(settings.discord_rpc_use_game_cover ?? true);
  }, [settings.discord_rpc_launcher_theme, settings.discord_rpc_small_image_theme, settings.discord_rpc_use_game_cover]);

  const save = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await onSave(launcherTheme, smallImageTheme, useGameCover);
      setNotice(pick("Apparence Discord RPC enregistrée.", "Discord RPC appearance saved."));
    } catch (error) {
      setNotice(String(error));
    } finally {
      setSaving(false);
    }
  };

  const exportPng = async (variant: ArtworkVariant) => {
    setExportingFile(variant.file);
    setNotice(null);
    try {
      const bytes = await shortcutPngBytes(variant.style, variant.size);
      const objectUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = variant.file;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (error) {
      setNotice(`${pick("Impossible de générer le PNG : ", "Could not generate PNG: ")}${String(error)}`);
    } finally {
      setExportingFile(null);
    }
  };

  const artworkTile = (variant: ArtworkVariant, selected: boolean, choose: () => void) => (
    <div key={variant.file} className={`flex min-w-0 items-center gap-2 rounded-xl border p-2 transition ${selected ? "border-white/45 bg-white/[0.09]" : "border-white/10 bg-black/15"}`}>
      <button type="button" onClick={choose} aria-pressed={selected} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border ${variant.background === "solid"
          ? (variant.style.cat === "white" ? "border-white/15 bg-black" : "border-black/15 bg-white")
          : "border-white/15 bg-[repeating-conic-gradient(#2a2c35_0%_25%,#1b1c23_0%_50%)] bg-[length:10px_10px]"}`}>
          <img src={previews[variant.file]} alt={variant.label} className={variant.background === "solid" ? "h-full w-full object-contain" : "h-[88%] w-[88%] object-contain"} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[11px] font-semibold text-white/85">{variant.label}</span>
          <span className="mt-0.5 block truncate text-[9px] text-white/40">{variant.file}</span>
          <span className="mt-0.5 block text-[9px] text-white/45">{selected ? pick("Sélectionné", "Selected") : pick("Choisir", "Select")}</span>
        </span>
      </button>
      <button type="button" onClick={() => void exportPng(variant)} disabled={exportingFile !== null} title={pick("Exporter le PNG", "Export PNG")} aria-label={`${pick("Exporter", "Export")} ${variant.file}`} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-white/55 hover:bg-white/10 hover:text-white disabled:opacity-40">
        <Download className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  return (
    <section className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-3">
      <div>
        <div className="flex items-center gap-2 text-xs font-medium text-white/55 uppercase tracking-wider">
          <ImageIcon className="h-3.5 w-3.5" />
          {pick("Image Kami RPC par défaut", "Default Kami RPC image")}
        </div>
      </div>

      <label className="flex items-start gap-3 rounded-xl bg-black/15 p-3">
        <input type="checkbox" checked={useGameCover} onChange={(event) => setUseGameCover(event.target.checked)} className="mt-0.5 accent-white" />
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-white/85">{pick("Utiliser la jaquette sélectionnée dans Kami comme grande image", "Use the cover selected in Kami as the large image")}</span>
          <span className="mt-1 block text-[10px] text-white/45">{pick("Activé : jaquette du jeu + petite icône transparente. Désactivé : image du launcher uniquement, sans petite image.", "On: game cover + transparent small icon. Off: launcher artwork only, with no small image.")}</span>
        </span>
      </label>

      <div className="flex flex-col gap-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-white/50">{pick("Grande image du launcher", "Launcher large image")}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          {artworkTile(LAUNCHER_ARTWORK.dark, launcherTheme === "dark", () => setLauncherTheme("dark"))}
          {artworkTile(LAUNCHER_ARTWORK.light, launcherTheme === "light", () => setLauncherTheme("light"))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-white/60">{pick("Petite image transparente", "Transparent small image")}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          {artworkTile(SMALL_ARTWORK.dark, smallImageTheme === "dark", () => setSmallImageTheme("dark"))}
          {artworkTile(SMALL_ARTWORK.light, smallImageTheme === "light", () => setSmallImageTheme("light"))}
        </div>
        <p className="text-[10px] text-white/40">{pick("La petite image est affichée uniquement avec une jaquette automatique ou lorsqu’un profil RPC personnalisé fournit sa propre image.", "The small image is only shown with an automatic game cover or when a custom RPC profile supplies its own image.")}</p>
      </div>

      {notice && <p className="text-xs text-white/70">{notice}</p>}
      <div className="flex justify-end">
        <button type="button" onClick={() => void save()} disabled={saving || exportingFile !== null} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-zinc-950 disabled:opacity-50">
          <Check className="h-3.5 w-3.5" />
          {saving ? pick("Enregistrement…", "Saving…") : pick("Enregistrer l'apparence RPC", "Save RPC appearance")}
        </button>
      </div>
    </section>
  );
}

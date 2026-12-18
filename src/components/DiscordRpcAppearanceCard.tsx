import { useEffect, useMemo, useState } from "react";
import { Check, Image as ImageIcon } from "lucide-react";
import type { AppSettings, Game, GameDiscordRpcKamiArtwork } from "../types";
import { useI18n } from "../lib/i18n";
import { shortcutPreviewUrl, type ShortcutStyle } from "../lib/shortcutIcon";
import { DiscordRpcPreview } from "./DiscordRpcPreview";
import { api } from "../lib/tauri";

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
  game,
  onSave,
}: {
  settings: AppSettings;
  game: Game | null;
  onSave: (launcherTheme: RpcArtworkTheme, smallImageTheme: RpcArtworkTheme, useGameCover: boolean) => Promise<void>;
}) {
  const { pick } = useI18n();
  const [launcherTheme, setLauncherTheme] = useState<RpcArtworkTheme>(settings.discord_rpc_launcher_theme ?? "dark");
  const [smallImageTheme, setSmallImageTheme] = useState<RpcArtworkTheme>(settings.discord_rpc_small_image_theme ?? "dark");
  const [artwork, setArtwork] = useState<GameDiscordRpcKamiArtwork>(game ? (settings.game_discord_rpc_kami_artwork_modes?.[game.id] as GameDiscordRpcKamiArtwork | undefined) ?? (settings.discord_rpc_use_game_cover === false ? "launcher" : "cover") : "cover");
  const [saving, setSaving] = useState(false);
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
    setArtwork(game ? (settings.game_discord_rpc_kami_artwork_modes?.[game.id] as GameDiscordRpcKamiArtwork | undefined) ?? (settings.discord_rpc_use_game_cover === false ? "launcher" : "cover") : "cover");
  }, [settings.discord_rpc_launcher_theme, settings.discord_rpc_small_image_theme, settings.discord_rpc_use_game_cover, settings.game_discord_rpc_kami_artwork_modes, game?.id]);

  const save = async () => {
    setSaving(true);
    setNotice(null);
    try {
      await onSave(launcherTheme, smallImageTheme, artwork !== "launcher");
      if (game) await api.setGameDiscordRpcKamiOption(game.id, "artwork", artwork);
      setNotice(pick("Apparence Discord RPC enregistrée.", "Discord RPC appearance saved."));
    } catch (error) {
      setNotice(String(error));
    } finally {
      setSaving(false);
    }
  };

  const artworkTile = (variant: ArtworkVariant, selected: boolean, choose: () => void) => (
    <div key={variant.file} className={`flex min-w-0 items-center gap-2 rounded-xl border p-2 transition ${selected ? "border-cyan-300 bg-cyan-400/20 ring-2 ring-cyan-300/70 shadow-[0_0_0_3px_rgba(34,211,238,0.12)]" : "border-white/10 bg-black/15 hover:border-white/30"}`}>
      <button type="button" onClick={choose} aria-pressed={selected} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border ${variant.background === "solid"
          ? (variant.style.cat === "white" ? "border-white/15 bg-black" : "border-black/15 bg-white")
          : "border-white/15 bg-[repeating-conic-gradient(#2a2c35_0%_25%,#1b1c23_0%_50%)] bg-[length:10px_10px]"}`}>
          <img src={previews[variant.file]} alt={variant.label} className={variant.background === "solid" ? "h-full w-full object-contain" : "h-[88%] w-[88%] object-contain"} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[11px] font-semibold text-white/85">{variant.label}</span>
          <span className="mt-0.5 block truncate text-[9px] text-white/40">{variant.file}</span>
          <span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold ${selected ? "bg-cyan-300 text-slate-950" : "bg-white/10 text-white/50"}`}>{selected ? <><Check className="h-3 w-3" />{pick("ACTIF", "ACTIVE")}</> : pick("Choisir", "Select")}</span>
        </span>
      </button>

    </div>
  );

  return (
    <section className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-3">
      <div>
        <div className="flex items-center gap-2 text-xs font-medium text-white/55 uppercase tracking-wider">
          <ImageIcon className="h-3.5 w-3.5" />
          {pick("Apparence Discord RPC", "Discord RPC appearance")}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-white/50">{pick("Grande image Discord", "Discord large image")}</div>
        <div className="grid grid-cols-3 gap-2 rounded-xl bg-black/25 p-1.5">
          {([
            ["launcher", pick("Logo du lanceur", "Launcher logo")],
            ["cover", pick("Jaquette du jeu", "Game cover")],
            ["icon", pick("Icône du jeu", "Game icon")],
          ] as const).map(([value, label]) => (
            <button key={value} type="button" onClick={() => setArtwork(value)} aria-pressed={artwork === value}
              className={`min-h-12 rounded-lg px-2 py-2 text-[10px] font-semibold transition ${artwork === value ? "bg-cyan-300 text-slate-950 shadow-lg ring-2 ring-cyan-200" : "text-white/55 hover:bg-white/10 hover:text-white"}`}>
              {label}
            </button>
          ))}
        </div>
        <p className="text-[10px] text-white/45">{game ? pick(`Aperçu basé sur « ${game.name} », le jeu sélectionné sur l’accueil.`, `Preview based on “${game.name}”, the game selected on the home screen.`) : pick("Sélectionnez un jeu sur l’accueil pour afficher son aperçu.", "Select a game on the home screen to show its preview.")}</p>
      </div>
      {game && <div className="rounded-xl border border-white/10 bg-black/20 p-3">
        <div className="mb-3 text-[10px] font-semibold uppercase tracking-wider text-white/50">{pick("Aperçu Discord", "Discord preview")}</div>
        <DiscordRpcPreview game={game} mode="kami" kamiArtwork={artwork} launcherTheme={launcherTheme} smallImageTheme={smallImageTheme} />
      </div>}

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
        <button type="button" onClick={() => void save()} disabled={saving} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-zinc-950 disabled:opacity-50">
          <Check className="h-3.5 w-3.5" />
          {saving ? pick("Enregistrement…", "Saving…") : pick("Enregistrer l'apparence RPC", "Save RPC appearance")}
        </button>
      </div>
    </section>
  );
}

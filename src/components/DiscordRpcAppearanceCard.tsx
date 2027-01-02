import { useEffect, useMemo, useState } from "react";
import { Check, Image as ImageIcon } from "lucide-react";
import type { AppSettings, Game, GameDiscordRpcKamiArtwork } from "../types";
import { useI18n } from "../lib/i18n";
import { shortcutPreviewUrl, type ShortcutStyle } from "../lib/shortcutIcon";
import { DiscordRpcPreview } from "./DiscordRpcPreview";
import { api } from "../lib/tauri";
import { getDiscordRpcCoverUrl, getDiscordRpcIconUrl } from "../lib/discordRpcArtwork";

type RpcArtworkTheme = "dark" | "light";
type ArtworkVariant = { file: string; size: number; style: ShortcutStyle; label: string; background: "solid" | "transparent" };
const LAUNCHER_ARTWORK: Record<RpcArtworkTheme, ArtworkVariant> = {
  dark: { file: "launcher-dark.png", size: 512, style: { shape: "square", cat: "white" }, label: "Chat blanc · yeux noirs", background: "solid" },
  light: { file: "launcher-light.png", size: 512, style: { shape: "square", cat: "black" }, label: "Chat noir · yeux blancs", background: "solid" },
};
const SMALL_ARTWORK: Record<RpcArtworkTheme, ArtworkVariant> = {
  dark: { file: "small-dark.png", size: 256, style: { shape: "transparent", cat: "white" }, label: "Chat blanc · yeux noirs", background: "transparent" },
  light: { file: "small-light.png", size: 256, style: { shape: "transparent", cat: "black" }, label: "Chat noir · yeux blancs", background: "transparent" },
};

export function DiscordRpcAppearanceCard({ settings, game, games, enabled, onNavigateDiscordRpc, onSave }: {
  settings: AppSettings;
  game: Game | null;
  games: Game[];
  enabled: boolean;
  onNavigateDiscordRpc: () => void;
  onSave: (launcherTheme: RpcArtworkTheme, smallImageTheme: RpcArtworkTheme, artwork: GameDiscordRpcKamiArtwork) => Promise<void>;
}) {
  const { pick } = useI18n();
  const [launcherTheme, setLauncherTheme] = useState<RpcArtworkTheme>(settings.discord_rpc_launcher_theme ?? "dark");
  const [smallImageTheme, setSmallImageTheme] = useState<RpcArtworkTheme>(settings.discord_rpc_small_image_theme ?? "dark");
  const [artwork, setArtwork] = useState<GameDiscordRpcKamiArtwork>(settings.discord_rpc_kami_artwork ?? (settings.discord_rpc_use_game_cover === false ? "launcher" : "cover"));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [overridesOpen, setOverridesOpen] = useState(false);
  const [unavailableOpen, setUnavailableOpen] = useState(false);
  const [savingOverride, setSavingOverride] = useState<string | null>(null);
  const [overrideSettings, setOverrideSettings] = useState(settings);
  useEffect(() => setOverrideSettings(settings), [settings]);
  const variants = useMemo(() => [...Object.values(LAUNCHER_ARTWORK), ...Object.values(SMALL_ARTWORK)], []);
  const gameCoverUrl = game ? getDiscordRpcCoverUrl(game, settings.custom_covers?.[game.id]) : undefined;
  const gameIconUrl = game ? getDiscordRpcIconUrl(game, settings.custom_icons?.[game.id]) : undefined;
  const previews = useMemo(() => Object.fromEntries(variants.map(v => [v.file, shortcutPreviewUrl(v.style, v.size)])) as Record<string, string>, [variants]);

  useEffect(() => {
    setLauncherTheme(settings.discord_rpc_launcher_theme ?? "dark");
    setSmallImageTheme(settings.discord_rpc_small_image_theme ?? "dark");
    setArtwork(settings.discord_rpc_kami_artwork ?? (settings.discord_rpc_use_game_cover === false ? "launcher" : "cover"));
  }, [settings.discord_rpc_launcher_theme, settings.discord_rpc_small_image_theme, settings.discord_rpc_use_game_cover, settings.discord_rpc_kami_artwork]);

  const applyAppearance = async (
    nextLauncherTheme: RpcArtworkTheme,
    nextSmallImageTheme: RpcArtworkTheme,
    nextArtwork: GameDiscordRpcKamiArtwork
  ) => {
    if (nextLauncherTheme === launcherTheme && nextSmallImageTheme === smallImageTheme && nextArtwork === artwork) return;
    setLauncherTheme(nextLauncherTheme);
    setSmallImageTheme(nextSmallImageTheme);
    setArtwork(nextArtwork);
    setSaving(true);
    setNotice(null);
    try {
      await onSave(nextLauncherTheme, nextSmallImageTheme, nextArtwork);
      setNotice(pick("Réglage appliqué.", "Setting applied."));
    } catch (error) {
      setNotice(String(error));
    } finally {
      setSaving(false);
    }
  };

  const overrideIds = useMemo(() => [...new Set([
    ...Object.keys(overrideSettings.game_discord_rpc_kami_artwork_modes ?? {}),
    ...Object.keys(overrideSettings.game_discord_rpc_launcher_themes ?? {}),
    ...Object.keys(overrideSettings.game_discord_rpc_small_image_themes ?? {}),
  ])].sort((a, b) => (games.find(g => g.id === a)?.name ?? a).localeCompare(games.find(g => g.id === b)?.name ?? b)), [overrideSettings.game_discord_rpc_kami_artwork_modes, overrideSettings.game_discord_rpc_launcher_themes, overrideSettings.game_discord_rpc_small_image_themes, games]);
  const removeOverride = async (id: string) => {
    setSavingOverride(id);
    try { setOverrideSettings(await api.removeGameDiscordRpcAppearanceOverride(id)); } catch (error) { setNotice(String(error)); } finally { setSavingOverride(null); }
  };
  const resetOverrides = async () => {
    if (!window.confirm(pick("Réinitialiser les overrides d’apparence Discord RPC de tous les jeux ? Les profils RPC personnalisés seront conservés.", "Reset appearance overrides for every game? Custom RPC profiles will be kept."))) return;
    setSavingOverride("all");
    try { setOverrideSettings(await api.resetAllDiscordRpcAppearanceOverrides()); } catch (error) { setNotice(String(error)); } finally { setSavingOverride(null); }
  };
  const artworkTile = (variant: ArtworkVariant, selected: boolean, choose: () => void) => (
    <div key={variant.file} className={`flex min-w-0 items-center gap-2 rounded-xl border p-2 transition ${selected ? "border-white/50 bg-white/15 ring-1 ring-white/70 text-white" : "border-white/10 bg-white/[0.05] text-white/70 hover:bg-white/10"}`}>
      <button type="button" onClick={choose} aria-pressed={selected} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border ${variant.background === "solid" ? (variant.style.cat === "white" ? "border-white/15 bg-black" : "border-black/15 bg-white") : "border-white/15 bg-[repeating-conic-gradient(#2a2c35_0%_25%,#1b1c23_0%_50%)] bg-[length:10px_10px]"}`}>
          <img src={previews[variant.file]} alt={variant.label} className={variant.background === "solid" ? "h-full w-full object-contain" : "h-[88%] w-[88%] object-contain"} />
        </span>
        <span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-semibold text-white/85">{variant.label}</span><span className="mt-0.5 block truncate text-[9px] text-white/40">{variant.file}</span><span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold ${selected ? "bg-white text-zinc-950" : "bg-white/10 text-white/50"}`}>{selected ? <><Check className="h-3 w-3" />{pick("ACTIF", "ACTIVE")}</> : pick("Choisir", "Select")}</span></span>
      </button>
    </div>
  );
  return (
    <section className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-3">
      <div className="flex items-center gap-2 text-xs font-medium text-white/55 uppercase tracking-wider"><ImageIcon className="h-3.5 w-3.5" />{pick("Apparence Discord RPC", "Discord RPC appearance")}</div>
      {!enabled ? (
        <div className="rounded-xl border border-white/10 bg-black/15 p-3">
          <button type="button" onClick={() => setUnavailableOpen(v => !v)} aria-expanded={unavailableOpen} className="flex w-full items-center justify-between text-left text-xs font-semibold text-white/65">
            <span>{pick("Kami RPC indisponible", "Kami RPC unavailable")}</span>
            <span>{unavailableOpen ? "−" : "+"}</span>
          </button>
          {unavailableOpen && <div className="mt-3 flex flex-col gap-4">
            <div className="flex flex-col gap-2 opacity-40 pointer-events-none">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-white/50">{pick("Grande image Discord", "Discord large image")}</div>
              <div className="grid grid-cols-3 gap-1 rounded-full bg-white/[0.06] p-1">{([["launcher", pick("Logo du lanceur", "Launcher logo")], ["cover", pick("Jaquette du jeu", "Game cover")], ["icon", pick("Icône du jeu", "Game icon")]] as const).map(([value, label]) => <button key={value} type="button" disabled aria-pressed={artwork === value} className={`min-h-9 rounded-full px-2 py-2 text-[10px] font-semibold ${artwork === value ? "bg-white text-zinc-950" : "text-white/60"}`}>{label}</button>)}</div>
              <p className="text-[10px] text-white/45">{game ? pick(`Exemple visuel basé sur « ${game.name} » : cela ne modifie aucun réglage de ce jeu.`, `Example artwork based on “${game.name}”. This does not change that game’s settings.`) : pick("Sélectionnez un jeu sur l’accueil pour afficher son aperçu.", "Select a game on the home screen to show its preview.")}</p>
            </div>
            <div className="flex flex-col gap-2 opacity-40 pointer-events-none"><div className="text-[10px] font-semibold uppercase tracking-wider text-white/50">{pick("Grande image du launcher", "Launcher large image")}</div><div className="grid gap-3 sm:grid-cols-2">{artworkTile(LAUNCHER_ARTWORK.dark, launcherTheme === "dark", () => {})}{artworkTile(LAUNCHER_ARTWORK.light, launcherTheme === "light", () => {})}</div></div>
            <div className="flex flex-col gap-2 opacity-40 pointer-events-none"><div className="text-[11px] font-semibold uppercase tracking-wider text-white/60">{pick("Petite image transparente", "Transparent small image")}</div><div className="grid gap-3 sm:grid-cols-2">{artworkTile(SMALL_ARTWORK.dark, smallImageTheme === "dark", () => {})}{artworkTile(SMALL_ARTWORK.light, smallImageTheme === "light", () => {})}<p className="text-[10px] text-white/40">{pick("La petite image est affichée uniquement avec une jaquette automatique ou lorsqu’un profil RPC personnalisé fournit sa propre image.", "The small image is only shown with an automatic game cover or when a custom RPC profile supplies its own image.")}</p></div></div>
            {game && <div className="opacity-40 pointer-events-none rounded-xl border border-white/10 bg-black/20 p-3"><div className="mb-3 text-[10px] font-semibold uppercase tracking-wider text-white/50">{pick("Aperçu Discord · EXEMPLE", "Discord preview · EXAMPLE")}</div><DiscordRpcPreview game={game} gameCoverUrl={gameCoverUrl} gameIconUrl={gameIconUrl} mode="kami" kamiArtwork={artwork} launcherTheme={launcherTheme} smallImageTheme={smallImageTheme} /></div>}
            <button type="button" onClick={onNavigateDiscordRpc} className="w-fit text-xs text-white/80 underline underline-offset-4 hover:text-white">{pick("Aller au switch Discord RPC", "Go to Discord RPC switch")}</button>
          </div>}
        </div>
      ) : <> 
      <div className="flex flex-col gap-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-white/50">{pick("Grande image Discord", "Discord large image")}</div>
        <div className="relative grid grid-cols-3 gap-1 rounded-full bg-white/[0.06] p-1">{([["launcher", pick("Logo du lanceur", "Launcher logo")], ["cover", pick("Jaquette du jeu", "Game cover")], ["icon", pick("Icône du jeu", "Game icon")]] as const).map(([value, label]) => <button key={value} type="button" onClick={() => void applyAppearance(launcherTheme, smallImageTheme, value)} aria-pressed={artwork === value} className={`relative z-[1] min-h-9 rounded-full px-2 py-2 text-[10px] font-semibold transition-colors ${artwork === value ? "bg-white text-zinc-950 shadow-sm" : "text-white/60 hover:text-white"}`}>{label}</button>)}</div>
        <p className="text-[10px] text-white/45">{game ? pick(`Exemple visuel basé sur « ${game.name} » : cela ne modifie aucun réglage de ce jeu.`, `Example artwork based on “${game.name}”. This does not change that game’s settings.`) : pick("Sélectionnez un jeu sur l’accueil pour afficher son aperçu.", "Select a game on the home screen to show its preview.")}</p>
      </div>
      <div className="flex flex-col gap-2"><div className="text-[10px] font-semibold uppercase tracking-wider text-white/50">{pick("Grande image du launcher", "Launcher large image")}</div><div className="grid gap-3 sm:grid-cols-2">{artworkTile(LAUNCHER_ARTWORK.dark, launcherTheme === "dark", () => void applyAppearance("dark", smallImageTheme, artwork))}{artworkTile(LAUNCHER_ARTWORK.light, launcherTheme === "light", () => void applyAppearance("light", smallImageTheme, artwork))}</div></div>
      <div className="flex flex-col gap-2"><div className="text-[11px] font-semibold uppercase tracking-wider text-white/60">{pick("Petite image transparente", "Transparent small image")}</div><div className="grid gap-3 sm:grid-cols-2">{artworkTile(SMALL_ARTWORK.dark, smallImageTheme === "dark", () => void applyAppearance(launcherTheme, "dark", artwork))}{artworkTile(SMALL_ARTWORK.light, smallImageTheme === "light", () => void applyAppearance(launcherTheme, "light", artwork))}</div><p className="text-[10px] text-white/40">{pick("La petite image est affichée uniquement avec une jaquette automatique ou lorsqu’un profil RPC personnalisé fournit sa propre image.", "The small image is only shown with an automatic game cover or when a custom RPC profile supplies its own image.")}</p></div>
      {game && <div className="rounded-xl border border-white/10 bg-black/20 p-3"><div className="mb-3 text-[10px] font-semibold uppercase tracking-wider text-white/50">{pick("Aperçu Discord · EXEMPLE", "Discord preview · EXAMPLE")}</div><DiscordRpcPreview game={game} gameCoverUrl={gameCoverUrl} gameIconUrl={gameIconUrl} mode="kami" kamiArtwork={artwork} launcherTheme={launcherTheme} smallImageTheme={smallImageTheme} /></div>}
      {notice && <p className="text-xs text-white/70">{notice}</p>}
      <div className="rounded-xl border border-white/10 bg-black/15 p-3">
        <button type="button" onClick={() => setOverridesOpen(v => !v)} className="flex w-full items-center justify-between text-left text-xs font-semibold text-white/75"><span>{pick("Jeux avec un override", "Games with overrides")} ({overrideIds.length})</span><span>{overridesOpen ? "−" : "+"}</span></button>
        {overridesOpen && <div className="mt-3 flex flex-col gap-2">{overrideIds.length === 0 ? <p className="text-[11px] text-white/40">{pick("Aucun override d’apparence.", "No appearance overrides.")}</p> : overrideIds.map(id => <div key={id} className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.04] px-3 py-2"><span className="min-w-0 truncate text-xs text-white/75">{games.find(g => g.id === id)?.name ?? id}</span><button type="button" disabled={savingOverride !== null} onClick={() => void removeOverride(id)} className="shrink-0 rounded-full bg-white/10 px-3 py-1.5 text-[10px] text-white/70 hover:bg-white/20 disabled:opacity-40">{savingOverride === id ? "…" : pick("Retirer", "Remove")}</button></div>)}{overrideIds.length > 0 && <button type="button" disabled={savingOverride !== null} onClick={() => void resetOverrides()} className="mt-1 self-start rounded-full border border-red-300/20 px-3 py-2 text-[10px] font-semibold text-red-200/80 hover:bg-red-400/10 disabled:opacity-40">{savingOverride === "all" ? "…" : pick("Réinitialiser les overrides de tous les jeux", "Reset all game overrides")}</button>}</div>}
      </div>
      {saving && <p className="text-[10px] text-white/40">{pick("Application…", "Applying…")}</p>}
      </>}
    </section>
  );
}

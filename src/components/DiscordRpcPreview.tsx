import { useEffect, useState } from "react";
import { Gamepad2, MoreHorizontal, Sparkles } from "lucide-react";
import type { Game, GameDiscordRpcKamiArtwork, GameDiscordRpcMode, GameDiscordRpcProfile } from "../types";
import { api, resolveImageSrc } from "../lib/tauri";
import { useI18n } from "../lib/i18n";

const DISCORD_RPC_ART_BASE = "https://raw.githubusercontent.com/LeNomade75/Kami-Launcher/feature/discord-rpc-egdata-optimizations/assets/discord-rpc";
const isPublicRpcImage = (value?: string | null) => Boolean(value && /^https:\/\/\S+$/i.test(value.trim()));

export function DiscordRpcPreview({
  game,
  profile,
  gameCoverUrl,
  gameIconUrl,
  mode,
  kamiArtwork = "cover",
  launcherTheme,
  smallImageTheme,
  fallbackApplicationId = "",
  previewDraft = false,
  example = false,
}: {
  game: Game;
  profile?: GameDiscordRpcProfile;
  gameCoverUrl?: string;
  gameIconUrl?: string;
  mode: GameDiscordRpcMode;
  kamiArtwork?: GameDiscordRpcKamiArtwork;
  launcherTheme: "dark" | "light";
  smallImageTheme: "dark" | "light";
  fallbackApplicationId?: string;
  /** Show the unsaved custom profile while it is being edited, even if it is not enabled yet. */
  previewDraft?: boolean;
  /** Marks a non-persistent illustrative preview with example-only text. */
  example?: boolean;
}) {
  const { pick } = useI18n();
  const customProfile = mode === "custom" && profile ? profile : undefined;
  const hasPresence = mode === "kami" || Boolean(customProfile);
  const resolvedGameCoverUrl = gameCoverUrl?.trim() || (isPublicRpcImage(game.cover_source_url) ? game.cover_source_url : game.cover_url);
  const resolvedGameIconUrl = gameIconUrl?.trim() || (isPublicRpcImage(game.icon_url) ? game.icon_url : "");
  const selectedGameArtUrl = kamiArtwork === "cover"
    ? resolvedGameCoverUrl
    : kamiArtwork === "icon"
      ? (isPublicRpcImage(resolvedGameIconUrl) ? resolvedGameIconUrl : null)
      : null;
  const selectedGameArt = mode === "kami" && selectedGameArtUrl && isPublicRpcImage(selectedGameArtUrl)
    ? selectedGameArtUrl.trim()
    : null;
  const customLargeImage = customProfile && isPublicRpcImage(customProfile.large_image_url)
    ? customProfile.large_image_url.trim()
    : null;
  const largeImageUrl = customLargeImage
    ?? selectedGameArt
    ?? `${DISCORD_RPC_ART_BASE}/launcher-${launcherTheme}.png`;
  const customSmallImage = customProfile && isPublicRpcImage(customProfile.small_image_url)
    ? customProfile.small_image_url.trim()
    : null;
  const smallImageUrl = customSmallImage
    ?? (selectedGameArt ? `${DISCORD_RPC_ART_BASE}/small-${smallImageTheme}.png` : null);
  const largeText = example ? "Exemple · Image principale" : customProfile?.large_text.trim()
    || (selectedGameArt ? game.name : "Kami Launcher");
  const smallText = example ? "Exemple · Petite image" : customProfile?.small_text.trim() || "Kami Launcher";
  const details = example ? "Exemple · Activité en cours" : customProfile?.details.trim() || `Joue à ${game.name}`;
  const state = example ? "Exemple · État de la session" : customProfile?.state.trim() || "Session en cours";
  const showElapsed = customProfile?.show_elapsed_time ?? true;
  const effectiveApplicationId = customProfile
    ? (customProfile.application_id.trim() || fallbackApplicationId.trim())
    : mode === "kami"
      ? fallbackApplicationId.trim()
      : "";
  const [applicationName, setApplicationName] = useState<string | null>(null);
  const [applicationNameLoading, setApplicationNameLoading] = useState(false);
  const [largeImageFailed, setLargeImageFailed] = useState(false);
  const [smallImageFailed, setSmallImageFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setApplicationName(null);
    setApplicationNameLoading(Boolean(effectiveApplicationId));
    if (!effectiveApplicationId) return () => { cancelled = true; };

    const timeout = window.setTimeout(() => {
      void api.getDiscordApplicationName(effectiveApplicationId)
        .then((name) => {
          if (!cancelled) setApplicationName(name);
        })
        .catch(() => {
          if (!cancelled) setApplicationName(null);
        })
        .finally(() => {
          if (!cancelled) setApplicationNameLoading(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [effectiveApplicationId]);

  useEffect(() => {
    setLargeImageFailed(false);
    setSmallImageFailed(false);
  }, [largeImageUrl, smallImageUrl]);

  if (!hasPresence) {
    return (
      <div className="rounded-2xl border border-white/[0.08] bg-black/20 p-3">
        <div className="mb-1 text-[11px] font-semibold text-white/75">{pick("Aperçu Discord", "Discord preview", "Vista previa de Discord", "Discord-Vorschau")}</div>
        <p className="text-xs leading-relaxed text-white/45">
          {mode === "native"
            ? pick("Le mode « Aucun RPC » est actif. Kami ne publiera pas de présence pour ce jeu.", "“No RPC” mode is active. Kami will not publish a presence for this game.", "El modo « Sin RPC » está activo. Kami no publicará presencia para este juego.", "Der Modus „Kein RPC“ ist aktiv. Kami veröffentlicht keine Präsenz für dieses Spiel.")
            : pick("Active le profil personnalisé pour afficher l’aperçu de cette présence.", "Enable the custom profile to preview this presence.", "Activa el perfil personalizado para ver esta presencia.", "Aktiviere das eigene Profil, um diese Präsenz in der Vorschau zu sehen.")}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] font-semibold text-white/65">{previewDraft ? pick("Aperçu en direct", "Live preview", "Vista previa en directo", "Live-Vorschau") : pick("Aperçu Discord", "Discord preview", "Vista previa de Discord", "Discord-Vorschau")}</span>
        <span className="rounded-full border border-emerald-300/15 bg-emerald-300/[0.07] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-200/75">
          {example ? pick("EXEMPLE", "EXAMPLE") : mode === "kami" ? pick("RPC Kami", "Kami RPC", "RPC de Kami", "Kami-RPC") : pick("RPC personnalisé", "Custom RPC", "RPC personalizado", "Eigener RPC")}
        </span>
      </div>
      <div className="overflow-hidden rounded-[24px] border border-white/[0.08] bg-[linear-gradient(135deg,rgba(40,40,43,0.96),rgba(22,22,24,0.98))] p-4 shadow-[0_12px_36px_rgba(0,0,0,0.18)] sm:p-5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-white/90">{example ? pick("EXEMPLE", "EXAMPLE") : pick("Joue à", "Playing", "Jugando a", "Spielt")}</span>
          <MoreHorizontal className="h-5 w-5 text-white/65" />
        </div>
        <div className="mt-3 flex items-center gap-3.5 sm:gap-4">
          <div className="relative h-[88px] w-[88px] shrink-0 overflow-hidden rounded-[22px] bg-[#101116] shadow-inner sm:h-[104px] sm:w-[104px]">
            {!largeImageFailed ? (
              <img
                src={resolveImageSrc(largeImageUrl)}
                alt={largeText}
                title={largeText}
                loading="lazy"
                onError={() => setLargeImageFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-white/75"><Sparkles className="h-8 w-8" /></div>
            )}
            {smallImageUrl && !smallImageFailed && (
              <img
                src={resolveImageSrc(smallImageUrl)}
                alt={smallText}
                title={smallText}
                loading="lazy"
                onError={() => setSmallImageFailed(true)}
                className="absolute -bottom-0.5 -right-0.5 h-8 w-8 rounded-xl border-2 border-[#202023] bg-[#101116] object-cover shadow-lg"
              />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-base font-bold leading-tight text-white sm:text-lg" title={applicationName ?? "Kami Launcher"}>
              {example ? "Exemple · Kami Launcher" : applicationNameLoading
                ? pick("Recherche de l’application…", "Looking up application…")
                : applicationName ?? (effectiveApplicationId ? pick("Application Discord", "Discord application") : "Kami Launcher")}
            </div>
            <div className="mt-1 truncate text-sm leading-snug text-white/90" title={details}>{details}</div>
            <div className="mt-0.5 truncate text-sm leading-snug text-white/90" title={state}>{state}</div>
            {showElapsed && (
              <div className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium tabular-nums text-[#8ed4a4]">
                <Gamepad2 className="h-4 w-4 fill-current" />
                <span>0:00</span>
              </div>
            )}
          </div>
        </div>
      </div>
      {customProfile && effectiveApplicationId && (
        <p className="text-[10px] leading-relaxed text-white/35">
          {applicationNameLoading
            ? pick("Recherche du nom de l’application Discord…", "Looking up the Discord application name…")
            : applicationName
              ? pick(`Application Discord : ${applicationName}`, `Discord application: ${applicationName}`)
              : pick("Nom d’application Discord indisponible pour cet ID.", "The Discord application name could not be resolved for this ID.")}
        </p>
      )}
    </div>
  );
}

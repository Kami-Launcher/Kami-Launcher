import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ExternalLink, Loader2, Play, RefreshCw, ShieldCheck, X } from "lucide-react";
import { api, type MedalClip } from "../lib/tauri";
import { useI18n } from "../lib/i18n";

function formatClipDate(created: number, locale: string): string {
  if (!created) return "";
  const date = new Date(created);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" });
}

export function MedalPanel() {
  const { pick, locale } = useI18n();
  const [clips, setClips] = useState<MedalClip[]>([]);
  const [loading, setLoading] = useState(false);
  const [openingLogin, setOpeningLogin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedClip, setSelectedClip] = useState<MedalClip | null>(null);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [loadingClip, setLoadingClip] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setClips(await api.medalListClips());
    } catch (reason) {
      setError(String(reason));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const openLogin = async () => {
    setOpeningLogin(true);
    setError(null);
    try {
      await api.medalOpenLogin();
    } catch (reason) {
      setError(String(reason));
    } finally {
      setOpeningLogin(false);
    }
  };

  const playClip = async (clip: MedalClip) => {
    setLoadingClip(true);
    setError(null);
    setSelectedClip(clip);
    setStreamUrl(null);
    try {
      setStreamUrl(await api.medalClipStream(clip.id));
    } catch (reason) {
      setSelectedClip(null);
      setError(String(reason));
    } finally {
      setLoadingClip(false);
    }
  };

  const closePlayer = () => {
    setSelectedClip(null);
    setStreamUrl(null);
  };

  return (
    <section className="w-full space-y-4 pb-6 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.035] p-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="h-4 w-4 text-emerald-300" />
            {pick("Tes clips publics Medal", "Your public Medal clips", "Tus clips públicos de Medal", "Deine öffentlichen Medal-Clips")}
          </div>
          <p className="mt-1 text-xs text-white/50">
            {clips.length > 0
              ? clips.length + pick(" clips publics synchronisés", " public clips synced", " clips públicos sincronizados", " öffentliche Clips synchronisiert")
              : pick("Connecte-toi à Medal pour synchroniser tes clips.", "Sign in to Medal to sync your clips.", "Inicia sesión en Medal para sincronizar tus clips.", "Melde dich bei Medal an, um deine Clips zu synchronisieren.")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void openLogin()} disabled={openingLogin}
            className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-medium text-white/85 transition hover:bg-white/10 disabled:opacity-50">
            {openingLogin ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
            {pick("Se connecter à Medal", "Sign in to Medal", "Conectar Medal", "Bei Medal anmelden")}
          </button>
          <button type="button" onClick={() => void refresh()} disabled={loading}
            className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {pick("Synchroniser", "Sync clips", "Sincronizar", "Synchronisieren")}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3 text-xs text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {selectedClip && (
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-black/50">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{selectedClip.title}</p>
              <p className="mt-0.5 text-[11px] text-white/45">{selectedClip.game}</p>
            </div>
            <button type="button" onClick={closePlayer} className="rounded-full p-2 text-white/65 transition hover:bg-white/10 hover:text-white" aria-label={pick("Fermer le lecteur", "Close player", "Cerrar reproductor", "Player schließen")}>
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex aspect-video max-h-[62vh] items-center justify-center bg-black">
            {loadingClip || !streamUrl ? (
              <Loader2 className="h-7 w-7 animate-spin text-white/60" />
            ) : (
              <video key={streamUrl} src={streamUrl} controls autoPlay playsInline preload="metadata" className="h-full w-full object-contain" />
            )}
          </div>
        </div>
      )}

      {loading && clips.length === 0 ? (
        <div className="flex min-h-40 items-center justify-center gap-2 text-xs text-white/50">
          <Loader2 className="h-4 w-4 animate-spin" />
          {pick("Chargement des clips Medal…", "Loading Medal clips…", "Cargando clips de Medal…", "Medal-Clips werden geladen…")}
        </div>
      ) : clips.length === 0 ? (
        <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/10 px-6 text-center">
          <ShieldCheck className="h-7 w-7 text-white/25" />
          <p className="text-sm font-medium text-white/70">{pick("Aucun clip public trouvé", "No public clips found", "No se encontraron clips públicos", "Keine öffentlichen Clips gefunden")}</p>
          <p className="max-w-lg text-xs leading-relaxed text-white/40">
            {pick("Ouvre la connexion Medal, connecte-toi à ton compte, puis reviens ici et clique sur Synchroniser. Kami ne récupère et n'affiche que les clips publics.", "Open the Medal sign-in window, sign in, then return here and click Sync. Kami only fetches and displays public clips.", "Abre la ventana de Medal, inicia sesión y vuelve aquí para sincronizar. Kami solo obtiene y muestra clips públicos.", "Öffne das Medal-Anmeldefenster, melde dich an und synchronisiere dann hier. Kami ruft nur öffentliche Clips ab und zeigt sie an.")}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {clips.map((clip) => (
            <button type="button" key={clip.id} onClick={() => void playClip(clip)} className="group min-w-0 text-left">
              <div className="relative aspect-video overflow-hidden rounded-xl border border-white/10 bg-zinc-900">
                {clip.thumbnail ? (
                  <img src={clip.thumbnail} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-white/30">Medal</div>
                )}
                <span className="absolute inset-0 flex items-center justify-center bg-black/15 transition group-hover:bg-black/35">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-zinc-950 shadow-lg">
                    <Play className="ml-0.5 h-4 w-4 fill-current" />
                  </span>
                </span>
                {clip.seconds > 0 && (
                  <span className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-mono text-white/90">
                    {Math.floor(clip.seconds / 60)}:{String(Math.floor(clip.seconds % 60)).padStart(2, "0")}
                  </span>
                )}
              </div>
              <div className="mt-2 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-white/90">{clip.title}</p>
                  <p className="mt-0.5 truncate text-[11px] text-white/45">{clip.game}</p>
                </div>
                <span className="shrink-0 text-[10px] tabular-nums text-white/40">{clip.views.toLocaleString(locale)}</span>
              </div>
              <p className="mt-1 text-[10px] text-white/35">{formatClipDate(clip.created, locale)}</p>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

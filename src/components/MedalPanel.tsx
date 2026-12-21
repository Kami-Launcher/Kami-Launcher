import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, ChevronLeft, ChevronRight, ExternalLink, Loader2, Lock, Play, RefreshCw, ShieldCheck, X } from "lucide-react";
import { api, resolveImageSrc, type MedalClip } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { CustomVideoPlayer } from "./CustomVideoPlayer";

const CLIPS_PER_PAGE = 100;

function mergeMedalClips(existing: MedalClip[], incoming: MedalClip[]): MedalClip[] {
  const merged = [...existing];
  const positions = new Map<string, number>(merged.map((clip, index) => [clip.id, index]));
  for (const clip of incoming) {
    const position = positions.get(clip.id);
    if (position === undefined) {
      positions.set(clip.id, merged.length);
      merged.push(clip);
    } else {
      const current = merged[position];
      merged[position] = {
        ...current,
        ...clip,
        // Keep a downloaded thumbnail when Medal sends its remote URL again.
        thumbnail: current.thumbnail && !current.thumbnail.startsWith("http://") && !current.thumbnail.startsWith("https://")
          ? current.thumbnail
          : (clip.thumbnail || current.thumbnail),
      };
    }
  }
  return merged;
}

function formatClipDate(created: number, locale: string): string {
  if (!created) return "";
  const date = new Date(created);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale, { day: "2-digit", month: "short", year: "numeric" });
}

export function MedalPanel() {
  const { pick, locale } = useI18n();
  const [clips, setClips] = useState<MedalClip[]>([]);
  const [pageStart, setPageStart] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [usingCache, setUsingCache] = useState(false);
  const [openingLogin, setOpeningLogin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedClip, setSelectedClip] = useState<MedalClip | null>(null);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [loadingClip, setLoadingClip] = useState(false);
  const playRequestRef = useRef(0);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const page = await api.medalListClips(0);
      setClips((current) => mergeMedalClips(current, page.clips));
      setPageStart(0);
      // Keep the saved cursor when cached pages already extend past the first page.
      setNextOffset((current) => {
        if (current === null) return null;
        if (current > (page.nextOffset ?? 0)) return current;
        return page.nextOffset;
      });
      setUsingCache(false);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const loadCacheThenRefresh = async () => {
      try {
        const cachedPage = await api.medalCachedClips();
        if (active) {
          setClips(cachedPage.clips);
          setPageStart(0);
          setNextOffset(cachedPage.nextOffset);
          setUsingCache(cachedPage.clips.length > 0);
        }
      } catch {
        // A missing or unreadable cache should not prevent a normal Medal sync.
      }
      if (active) void refresh();
    };
    void loadCacheThenRefresh();
    return () => { active = false; };
  }, [refresh]);

  const goToNextPage = async () => {
    if (loadingMore || loading) return;

    // Cached clips are browsed locally, 100 at a time, without growing the DOM.
    if (pageStart + CLIPS_PER_PAGE < clips.length) {
      setPageStart(pageStart + CLIPS_PER_PAGE);
      return;
    }
    if (nextOffset === null) return;

    setLoadingMore(true);
    setError(null);
    try {
      const page = await api.medalListClips(nextOffset);
      const merged = mergeMedalClips(clips, page.clips);
      const previousLength = clips.length;
      setClips(merged);
      if (merged.length > previousLength) {
        setPageStart(previousLength);
      }
      setNextOffset(page.nextOffset);
      setUsingCache(false);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setLoadingMore(false);
    }
  };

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

  const closePlayer = useCallback(() => {
    // Invalidate a pending stream lookup so a late response cannot reopen the player.
    playRequestRef.current += 1;
    setSelectedClip(null);
    setStreamUrl(null);
    setLoadingClip(false);
  }, []);

  const playClip = async (clip: MedalClip) => {
    const requestId = playRequestRef.current + 1;
    playRequestRef.current = requestId;
    setError(null);
    setSelectedClip(clip);
    setStreamUrl(null);
    setLoadingClip(true);

    try {
      const url = await api.medalClipStream(clip.id);
      if (playRequestRef.current === requestId) setStreamUrl(url);
    } catch (reason) {
      if (playRequestRef.current === requestId) {
        setSelectedClip(null);
        setError(String(reason));
      }
    } finally {
      if (playRequestRef.current === requestId) setLoadingClip(false);
    }
  };

  // Match the local-capture lightbox: Escape closes the full-screen player.
  useEffect(() => {
    if (!selectedClip) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closePlayer();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [selectedClip, closePlayer]);

  return (
    <section className="w-full space-y-4 pb-6 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.035] p-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="h-4 w-4 text-emerald-300" />
            {pick("Tes clips Medal", "Your Medal clips", "Tus clips de Medal", "Deine Medal-Clips")}
          </div>
          <p className="mt-1 text-xs text-white/50">
            {clips.length > 0
              ? clips.length + (usingCache
                ? pick(" clips Medal en cache local", " Medal clips in local cache", " clips de Medal en caché local", " Medal-Clips im lokalen Cache")
                : pick(" clips Medal synchronisés", " Medal clips synced", " clips de Medal sincronizados", " Medal-Clips synchronisiert"))
              : pick("Connecte-toi à Medal pour synchroniser tes clips.", "Sign in to Medal to sync your clips.", "Inicia sesión en Medal para sincronizar tus clips.", "Melde dich bei Medal an, um deine Clips zu synchronisieren.")}
            {usingCache && loading && <span className="text-white/35"> · {pick("actualisation…", "refreshing…", "actualizando…", "wird aktualisiert…")}</span>}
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

      {loading && clips.length === 0 ? (
        <div className="flex min-h-40 items-center justify-center gap-2 text-xs text-white/50">
          <Loader2 className="h-4 w-4 animate-spin" />
          {pick("Chargement des clips Medal…", "Loading Medal clips…", "Cargando clips de Medal…", "Medal-Clips werden geladen…")}
        </div>
      ) : clips.length === 0 ? (
        <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/10 px-6 text-center">
          <ShieldCheck className="h-7 w-7 text-white/25" />
          <p className="text-sm font-medium text-white/70">{pick("Aucun clip trouvé", "No clips found", "No se encontraron clips", "Keine Clips gefunden")}</p>
          <p className="max-w-lg text-xs leading-relaxed text-white/40">
            {pick("Ouvre la connexion Medal, connecte-toi à ton compte, puis synchronise. Kami récupère les clips de ce compte, y compris les clips non publics auxquels Medal autorise l'accès.", "Open the Medal sign-in window, sign in, then sync. Kami fetches clips from that account, including non-public clips Medal allows the account to access.", "Abre la ventana de Medal, inicia sesión y sincroniza. Kami obtiene los clips de esa cuenta, incluidos los no públicos a los que Medal permite acceder.", "Öffne das Medal-Anmeldefenster, melde dich an und synchronisiere. Kami ruft Clips dieses Kontos ab, einschließlich nicht öffentlicher Clips, auf die Medal Zugriff gewährt.")}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {clips.slice(pageStart, pageStart + CLIPS_PER_PAGE).map((clip) => (
            <button type="button" key={clip.id} onClick={() => void playClip(clip)} className="group min-w-0 text-left">
              <div className="relative aspect-video overflow-hidden rounded-xl border border-white/10 bg-zinc-900">
                {clip.thumbnail ? (
                  <img src={resolveImageSrc(clip.thumbnail)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-white/30">Medal</div>
                )}
                <span className="absolute inset-0 flex items-center justify-center bg-black/15 transition group-hover:bg-black/35">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-zinc-950 shadow-lg">
                    <Play className="ml-0.5 h-4 w-4 fill-current" />
                  </span>
                </span>
                {clip.privacy !== 0 && (
                  <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white/90">
                    <Lock className="h-3 w-3" />
                    {pick("Non public", "Non-public", "No público", "Nicht öffentlich")}
                  </span>
                )}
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

      {clips.length > 0 && (
        <div className="flex items-center justify-center gap-4 pt-2">
          <button
            type="button"
            onClick={() => setPageStart(Math.max(0, pageStart - CLIPS_PER_PAGE))}
            disabled={pageStart === 0 || loading || loadingMore}
            className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-white/85 transition hover:bg-white/10 disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
            {pick("Précédent", "Previous", "Anterior", "Zurück")}
          </button>
          <div className="min-w-0 text-center text-[10px] text-white/40 tabular-nums">
            {pick(
              `${pageStart + 1}–${Math.min(pageStart + CLIPS_PER_PAGE, clips.length)} sur ${clips.length} chargés`,
              `${pageStart + 1}–${Math.min(pageStart + CLIPS_PER_PAGE, clips.length)} of ${clips.length} loaded`,
              `${pageStart + 1}–${Math.min(pageStart + CLIPS_PER_PAGE, clips.length)} de ${clips.length} cargados`,
              `${pageStart + 1}–${Math.min(pageStart + CLIPS_PER_PAGE, clips.length)} von ${clips.length} geladen`
            )}
          </div>
          <button
            type="button"
            onClick={() => void goToNextPage()}
            disabled={loading || loadingMore || (pageStart + CLIPS_PER_PAGE >= clips.length && nextOffset === null)}
            className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-white/85 transition hover:bg-white/10 disabled:opacity-35"
          >
            {loadingMore ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {pick("Suivant", "Next", "Siguiente", "Weiter")}
            {!loadingMore && <ChevronRight className="h-4 w-4" />}
          </button>
        </div>
      )}

      {/* Use the exact same full-screen lightbox and custom player as local captures. */}
      {typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          {selectedClip && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={closePlayer}
              className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-3xl flex items-center justify-center p-6 text-white select-none"
            >
              <div className="fixed top-4 right-5 z-20 flex items-center gap-2">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    closePlayer();
                  }}
                  title={pick("Fermer (Échap)", "Close (Esc)", "Cerrar (Esc)", "Schließen (Esc)")}
                  aria-label={pick("Fermer le lecteur", "Close player", "Cerrar reproductor", "Player schließen")}
                  className="w-10 h-10 rounded-full bg-black/75 hover:bg-black border border-white/15 flex items-center justify-center text-white transition shadow-xl"
                >
                  <X className="w-4 h-4" strokeWidth={1.85} />
                </button>
              </div>

              <div
                onClick={(event) => event.stopPropagation()}
                className="w-full max-w-6xl h-full max-h-[88vh] flex flex-col"
              >
                <div className="mb-3 flex min-w-0 items-center justify-between gap-3 px-1 pr-14">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white/90">{selectedClip.title}</p>
                    <p className="mt-0.5 truncate text-[11px] text-white/45">{selectedClip.game}</p>
                  </div>
                  <span className="shrink-0 text-[10px] tabular-nums text-white/40">
                    {selectedClip.views.toLocaleString(locale)} {pick("vues", "views", "vistas", "Aufrufe")}
                  </span>
                </div>

                {loadingClip || !streamUrl ? (
                  <div className="flex flex-1 min-h-0 items-center justify-center rounded-2xl bg-black/50 backdrop-blur-xl ring-1 ring-white/[0.1] shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
                    <div className="flex items-center gap-3 text-xs text-white/55">
                      <Loader2 className="h-5 w-5 animate-spin" />
                      {pick("Préparation du clip…", "Preparing clip…", "Preparando clip…", "Clip wird vorbereitet…")}
                    </div>
                  </div>
                ) : (
                  <CustomVideoPlayer key={streamUrl} src={streamUrl} loop />
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </section>
  );
}

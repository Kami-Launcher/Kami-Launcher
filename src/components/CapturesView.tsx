import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Check,
  Bookmark,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download as DownloadIcon,
  Copy,
  FolderOpen,
  Loader2,
  Lock,
  Mic,
  Pin,
  Pencil,
  Play,
  Search,
  Send,
  SlidersHorizontal,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { CaptureItem, ReplayStatus } from "../types";
import { dlog } from "../lib/debug";
import { OVERLAY_FADE, useLeavingGuard } from "../lib/overlayMotion";
import { usePlatformInfo } from "../lib/platformInfo";
import { api, formatSize, resolveImageSrc, type MedalClip } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { ClipIcon } from "./BrandLogo";
import { CustomVideoPlayer } from "./CustomVideoPlayer";
import { MedalPanel } from "./MedalPanel";

type CaptureFilter = "all" | "clip" | "auto" | "pinned" | "screenshot" | "medal";

interface CapturesViewProps {
  captures: CaptureItem[];
  replayStatus: ReplayStatus;
  togglingReplay: boolean;
  savingClip: boolean;
  takingScreen: boolean;
  hasFriendsDock: boolean;
  hasDiscordWebhook: boolean;
  medalSyncPages: number;
  onToggleReplay: () => Promise<void>;
  onSaveClip: () => Promise<void>;
  onAddBookmark: () => Promise<void>;
  onTogglePin: (filename: string) => Promise<void>;
  onRenameCapture: (filename: string, title: string) => Promise<void>;
  onCopyCapture: (path: string) => Promise<void>;
  onSendToDiscord: (path: string) => Promise<void>;
  onTakeScreenshot: () => Promise<void>;
  onDeleteCapture: (path: string) => Promise<void>;
  onApplyAudioVolumes: (
    path: string,
    systemVolume: number,
    microphoneVolume: number
  ) => Promise<CaptureItem>;
  onOpenFolder: () => Promise<void>;
  onOpenCaptureSettings: () => void;
  onClose: () => void;
}

const CALM: [number, number, number, number] = [0.16, 1, 0.3, 1];

function formatCaptureDate(unixSec: number, locale: string): string {
  if (!unixSec) return "";
  return new Date(unixSec * 1000).toLocaleString(locale, {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function mergeLoadedMedalClips(existing: MedalClip[], incoming: MedalClip[]): MedalClip[] {
  const merged = new Map(existing.map((clip) => [clip.id, clip]));
  for (const clip of incoming) {
    const current = merged.get(clip.id);
    if (!current) {
      merged.set(clip.id, clip);
      continue;
    }
    const cachedThumbnail = current.thumbnail && !/^https?:\/\//i.test(current.thumbnail)
      ? current.thumbnail
      : null;
    merged.set(clip.id, {
      ...current,
      ...clip,
      pinned: current.pinned,
      thumbnail: cachedThumbnail ?? (clip.thumbnail || current.thumbnail),
    });
  }
  return [...merged.values()].sort((a, b) => Number(b.created) - Number(a.created));
}

// Thumbnails that already loaded once this session: skip the fade so reopening the view doesn't flash
const loadedThumbs = new Set<string>();

function Thumb({ src, kind, id }: { src: string; kind: "clip" | "screenshot"; id: string }) {
  const [ready, setReady] = useState(() => loadedThumbs.has(src));
  const startedAt = useRef(performance.now());
  const done = () => {
    if (!loadedThumbs.has(src)) {
      dlog("captures", `thumb loaded ${kind} ${id}`, {
        ms: Math.round(performance.now() - startedAt.current),
      });
    }
    loadedThumbs.add(src);
    setReady(true);
  };
  const cls = `w-full h-full object-cover transition-opacity duration-200 ${
    ready ? "opacity-100" : "opacity-0"
  }`;
  return kind === "screenshot" ? (
    <img src={src} alt={id} loading="lazy" decoding="async" onLoad={done} onError={() => dlog("captures", `thumb FAILED ${id}`, { src })} className={cls} />
  ) : (
    <video
      // #t=0.1 makes the engine decode and paint a real frame instead of a black box
      src={src.includes("#") ? src : `${src}#t=0.1`}
      preload="metadata"
      muted
      onLoadedData={done}
      onError={() => dlog("captures", `thumb FAILED ${id}`, { src })}
      className={cls}
    />
  );
}

export function CapturesView({
  captures,
  replayStatus,
  togglingReplay,
  savingClip,
  takingScreen,
  hasFriendsDock,
  hasDiscordWebhook,
  medalSyncPages,
  onToggleReplay,
  onSaveClip,
  onAddBookmark,
  onTogglePin,
  onRenameCapture,
  onCopyCapture,
  onSendToDiscord,
  onTakeScreenshot,
  onDeleteCapture,
  onApplyAudioVolumes,
  onOpenFolder,
  onOpenCaptureSettings,
  onClose,
}: CapturesViewProps) {
  const leavingGuard = useLeavingGuard();
  useEffect(() => {
    dlog("mount", "CapturesView mounted");
    return () => dlog("mount", "CapturesView unmounted");
  }, []);
  const { pick, locale } = useI18n();
  const platform = usePlatformInfo();
  const [filter, setFilter] = useState<CaptureFilter>("all");
  const [gameFilter, setGameFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [renameDialog, setRenameDialog] = useState<CaptureItem | null>(null);
  const [renameTitle, setRenameTitle] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [previewItem, setPreviewItem] = useState<CaptureItem | null>(null);
  const [medalClips, setMedalClips] = useState<MedalClip[]>([]);
  const medalClipsRef = useRef<MedalClip[]>([]);
  const setMedalClipList = useCallback((next: MedalClip[] | ((current: MedalClip[]) => MedalClip[])) => {
    const resolved = typeof next === "function" ? next(medalClipsRef.current) : next;
    medalClipsRef.current = resolved;
    setMedalClips(resolved);
  }, []);
  const [medalCacheLoading, setMedalCacheLoading] = useState(false);
  const [medalTotalCount, setMedalTotalCount] = useState<number | null>(null);
  const [loadingMoreMedal, setLoadingMoreMedal] = useState(false);
  const medalLoadingMoreRef = useRef(false);
  const [medalCacheNextOffset, setMedalCacheNextOffset] = useState<number | null>(null);
  const medalCacheNextOffsetRef = useRef<number | null>(null);
  const [medalNetworkNextOffset, setMedalNetworkNextOffset] = useState<number | null>(null);
  const medalNetworkNextOffsetRef = useRef<number | null>(null);
  const medalSearchLoadedRef = useRef(false);
  const [allPageStart, setAllPageStart] = useState(0);
  const [medalPreview, setMedalPreview] = useState<MedalClip | null>(null);
  const [medalStreamUrl, setMedalStreamUrl] = useState<string | null>(null);
  const [loadingMedalClip, setLoadingMedalClip] = useState(false);
  const [medalPlaybackError, setMedalPlaybackError] = useState<string | null>(null);
  const medalPlayRequestRef = useRef(0);
  const [audioVolumes, setAudioVolumes] = useState({ system: 100, microphone: 100 });
  const [applyingAudioVolumes, setApplyingAudioVolumes] = useState(false);
  const [audioVolumeError, setAudioVolumeError] = useState<string | null>(null);
  const [audioVolumeNotice, setAudioVolumeNotice] = useState<string | null>(null);
  // Per-source audio files of the previewed clip, used to apply the volume
  // sliders in real time (a <video> can only play its first audio track).
  const [audioPreview, setAudioPreview] = useState<{
    path: string;
    system?: ArrayBuffer;
    microphone?: ArrayBuffer;
  } | null>(null);
  const [sendingPath, setSendingPath] = useState<string | null>(null);
  const [installingFfmpeg, setInstallingFfmpeg] = useState(false);
  const [ffmpegInstalled, setFfmpegInstalled] = useState(false);
  const [ffmpegInstallError, setFfmpegInstallError] = useState<string | null>(null);
  const needsFfmpegInstall =
    platform?.os === "windows" &&
    !platform.ffmpeg &&
    !replayStatus.ffmpeg_available &&
    !ffmpegInstalled;
  const needsFfmpegOnMac =
    platform?.os === "macos" &&
    !platform.ffmpeg &&
    !replayStatus.ffmpeg_available;
  const replayCaptureAvailable = Boolean(
    platform?.replay_capture ||
      (platform?.os === "windows" && (replayStatus.ffmpeg_available || ffmpegInstalled)) ||
      (platform?.os === "macos" && replayStatus.ffmpeg_available)
  );

  const handleSendDiscordClick = async (path: string) => {
    setSendingPath(path);
    try {
      await onSendToDiscord(path);
    } finally {
      setSendingPath((cur) => (cur === path ? null : cur));
    }
  };

  const handleApplyAudioVolumes = async () => {
    if (!previewItem || previewItem.kind !== "clip") return;
    setApplyingAudioVolumes(true);
    setAudioVolumeError(null);
    setAudioVolumeNotice(null);
    try {
      await onApplyAudioVolumes(
        previewItem.path,
        audioVolumes.system / 100,
        audioVolumes.microphone / 100
      );
      setAudioVolumeNotice(
        pick(
          "Nouvelle copie exportée. Le clip original est conservé.",
          "A new copy was exported. The original clip is unchanged.",
          "Se exportó una nueva copia. El clip original no se modificó.",
          "Eine neue Kopie wurde exportiert. Der Originalclip bleibt unverändert."
        )
      );
    } catch (error) {
      setAudioVolumeError(String(error));
    } finally {
      setApplyingAudioVolumes(false);
    }
  };

  useEffect(() => {
    setAudioVolumes({ system: 100, microphone: 100 });
    setAudioVolumeError(null);
    setAudioVolumeNotice(null);
  }, [previewItem?.path]);

  useEffect(() => {
    if (filter !== "all" && filter !== "pinned") return;
    let active = true;
    setAllPageStart(0);
    setMedalCacheLoading(true);
    setMedalPlaybackError(null);
    void (async () => {
      try {
        if (filter === "all") {
          // Read the first cached page. Legacy single-file caches are migrated
          // into 100-clip page files on first access; later openings read only this page.
          const cachedPage = await api.medalCachedClipsPage(0);
          if (!active) return;
          setMedalClipList(cachedPage.clips);
          setMedalTotalCount(cachedPage.totalCount);
          medalCacheNextOffsetRef.current = cachedPage.nextCacheOffset;
          setMedalCacheNextOffset(cachedPage.nextCacheOffset);
          medalNetworkNextOffsetRef.current = cachedPage.nextMedalOffset;
          setMedalNetworkNextOffset(cachedPage.nextMedalOffset);
          setMedalCacheLoading(false);

          // Refresh the newest Medal page in the background. Cached clips remain
          // visible and the current combined-feed page is never reset.
          try {
            await api.medalSyncRecentClips(1);
            const refreshedPage = await api.medalCachedClipsPage(0);
            if (!active) return;
            setMedalClipList((current) => mergeLoadedMedalClips(current, refreshedPage.clips));
            setMedalTotalCount(refreshedPage.totalCount);
            if (!medalSearchLoadedRef.current &&
              (medalCacheNextOffsetRef.current === null || medalCacheNextOffsetRef.current <= 100)) {
              medalCacheNextOffsetRef.current = refreshedPage.nextCacheOffset;
              setMedalCacheNextOffset(refreshedPage.nextCacheOffset);
            }
            medalNetworkNextOffsetRef.current = refreshedPage.nextMedalOffset;
            setMedalNetworkNextOffset(refreshedPage.nextMedalOffset);
          } catch {
            // Offline or signed-out sessions still retain their local Medal cache.
          }
        } else {
          // Pinned view needs the entire local index because pins may be old.
          const cachedPage = await api.medalCachedClips();
          if (!active) return;
          setMedalClipList(cachedPage.clips);
          setMedalTotalCount(cachedPage.clips.length);
          medalCacheNextOffsetRef.current = null;
          setMedalCacheNextOffset(null);
          medalNetworkNextOffsetRef.current = null;
          setMedalNetworkNextOffset(null);
        }
      } catch {
        // A missing Medal cache should not hide local captures.
      } finally {
        if (active) setMedalCacheLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [filter, setMedalClipList]);

  useEffect(() => {
    if (filter !== "all") {
      medalSearchLoadedRef.current = false;
      return;
    }

    const query = searchQuery.trim();
    let active = true;
    if (query) {
      if (medalSearchLoadedRef.current) return;
      const timer = window.setTimeout(() => {
        setMedalCacheLoading(true);
        void (async () => {
          try {
            // Search the full local metadata index only when the user asks for it.
            const cachedPage = await api.medalCachedClips();
            if (!active) return;
            medalSearchLoadedRef.current = true;
            setMedalClipList(cachedPage.clips);
            setMedalTotalCount(cachedPage.clips.length);
            medalCacheNextOffsetRef.current = null;
            setMedalCacheNextOffset(null);
            medalNetworkNextOffsetRef.current = cachedPage.nextOffset;
            setMedalNetworkNextOffset(cachedPage.nextOffset);
          } catch (reason) {
            if (active) setMedalPlaybackError(String(reason));
          } finally {
            if (active) setMedalCacheLoading(false);
          }
        })();
      }, 250);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }

    if (!medalSearchLoadedRef.current) return;
    medalSearchLoadedRef.current = false;
    setMedalCacheLoading(true);
    void api.medalCachedClipsPage(0).then((cachedPage) => {
      if (!active) return;
      setMedalClipList(cachedPage.clips);
      setMedalTotalCount(cachedPage.totalCount);
      medalCacheNextOffsetRef.current = cachedPage.nextCacheOffset;
      setMedalCacheNextOffset(cachedPage.nextCacheOffset);
      medalNetworkNextOffsetRef.current = cachedPage.nextMedalOffset;
      setMedalNetworkNextOffset(cachedPage.nextMedalOffset);
    }).catch((reason) => {
      if (active) setMedalPlaybackError(String(reason));
    }).finally(() => {
      if (active) setMedalCacheLoading(false);
    });
    return () => { active = false; };
  }, [filter, searchQuery, setMedalClipList]);

  useEffect(() => {
    setAllPageStart(0);
  }, [gameFilter, searchQuery, filter]);

  const handleMedalClipsChange = useCallback((nextClips: MedalClip[]) => {
    setMedalClipList(nextClips);
    setMedalTotalCount(nextClips.length);
  }, [setMedalClipList]);

  useEffect(() => {
    setAudioPreview(null);
    if (!previewItem || previewItem.audio_tracks.length === 0) return;
    const clipPath = previewItem.path;
    let cancelled = false;
    void (async () => {
      try {
        const result = await api.extractClipAudioTracks(clipPath);
        const [system, microphone] = await Promise.all([
          result.system ? api.readClipAudioPreview(result.system) : Promise.resolve(undefined),
          result.microphone ? api.readClipAudioPreview(result.microphone) : Promise.resolve(undefined),
        ]);
        if (!cancelled) setAudioPreview({ path: clipPath, system, microphone });
      } catch {
        if (!cancelled) setAudioPreview(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [previewItem?.path]);

  useEffect(() => {
    if (!previewItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setPreviewItem(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [previewItem]);

  const closeMedalPlayer = () => {
    medalPlayRequestRef.current += 1;
    setMedalPreview(null);
    setMedalStreamUrl(null);
    setLoadingMedalClip(false);
  };

  const playMedalClip = async (clip: MedalClip) => {
    const requestId = medalPlayRequestRef.current + 1;
    medalPlayRequestRef.current = requestId;
    setMedalPlaybackError(null);
    setMedalPreview(clip);
    setMedalStreamUrl(null);
    setLoadingMedalClip(true);
    try {
      const url = await api.medalClipStream(clip.id);
      if (medalPlayRequestRef.current === requestId) setMedalStreamUrl(url);
    } catch (reason) {
      if (medalPlayRequestRef.current === requestId) {
        setMedalPreview(null);
        setMedalPlaybackError(String(reason));
      }
    } finally {
      if (medalPlayRequestRef.current === requestId) setLoadingMedalClip(false);
    }
  };

  useEffect(() => {
    if (!medalPreview) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeMedalPlayer();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [medalPreview]);

  useEffect(() => {
    setAllPageStart(0);
  }, [gameFilter]);

  const gameNames = useMemo(() => {
    const set = new Set<string>();
    for (const c of captures) {
      if (c.game_name) set.add(c.game_name);
    }
    return Array.from(set);
  }, [captures]);

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return captures.filter((c) => {
      if (gameFilter !== "ALL" && c.game_name !== gameFilter) return false;
      if (filter === "auto" && !c.auto_captured) return false;
      if (filter === "pinned" && !c.pinned) return false;
      if ((filter === "clip" || filter === "screenshot") && c.kind !== filter) return false;
      if (!query) return true;
      return [
        c.custom_title,
        c.game_name,
        c.filename,
        c.trigger_label,
        c.kind,
      ].some((value) => value?.toLocaleLowerCase().includes(query));
    });
  }, [captures, filter, gameFilter, searchQuery]);

  const allMedia = useMemo(() => {
    const localEntries = filtered.map((item) => ({
      type: "local" as const,
      key: `local:${item.id}`,
      createdAt: (Number(item.created_at) || 0) * 1000,
      item,
    }));
    const query = searchQuery.trim().toLocaleLowerCase();
    const medalEntries = (filter === "all" || filter === "pinned" ? medalClips : [])
      .filter((clip) => filter !== "pinned" || clip.pinned)
      .filter((clip) => !query || `${clip.title} ${clip.game} ${clip.id}`.toLocaleLowerCase().includes(query))
      .map((clip) => ({
        type: "medal" as const,
        key: `medal:${clip.id}`,
        createdAt: Number(clip.created) || 0,
        clip,
      }));
    return [...localEntries, ...medalEntries].sort((a, b) => {
      const byDate = b.createdAt - a.createdAt;
      if (byDate !== 0) return byDate;
      // Keep local captures ahead of Medal clips when timestamps are identical.
      return a.type === b.type ? 0 : a.type === "local" ? -1 : 1;
    });
  }, [filtered, medalClips]);

  const loadMedalClipsThrough = useCallback(async (targetCount: number) => {
    if (filter !== "all" || medalLoadingMoreRef.current || medalClipsRef.current.length >= targetCount) return;
    medalLoadingMoreRef.current = true;
    setLoadingMoreMedal(true);
    setMedalPlaybackError(null);

    let loaded = medalClipsRef.current;
    let cacheOffset = medalCacheNextOffsetRef.current;
    let remoteOffset = medalNetworkNextOffsetRef.current;
    let safety = 0;
    try {
      while (loaded.length < targetCount && safety < 100) {
        safety += 1;

        if (cacheOffset !== null) {
          const cachedPage = await api.medalCachedClipsPage(cacheOffset);
          setMedalTotalCount(cachedPage.totalCount);
          remoteOffset = cachedPage.nextMedalOffset;
          if (cachedPage.clips.length > 0) {
            loaded = mergeLoadedMedalClips(loaded, cachedPage.clips);
            setMedalClipList(loaded);
            cacheOffset = cachedPage.nextCacheOffset;
            medalCacheNextOffsetRef.current = cacheOffset;
            setMedalCacheNextOffset(cacheOffset);
            medalNetworkNextOffsetRef.current = remoteOffset;
            setMedalNetworkNextOffset(remoteOffset);
            continue;
          }

          // No more cached records at this offset: continue from Medal's remote cursor.
          cacheOffset = null;
          medalCacheNextOffsetRef.current = null;
          setMedalCacheNextOffset(null);
          medalNetworkNextOffsetRef.current = remoteOffset;
          setMedalNetworkNextOffset(remoteOffset);
        }

        if (remoteOffset === null) break;
        const requestedOffset = remoteOffset;
        const nextPage = await api.medalListClips(requestedOffset);
        loaded = mergeLoadedMedalClips(loaded, nextPage.clips);
        setMedalClipList(loaded);
        const updatedCachePage = await api.medalCachedClipsPage(0);
        setMedalTotalCount(updatedCachePage.totalCount);
        remoteOffset = nextPage.nextOffset;
        cacheOffset = null;
        medalCacheNextOffsetRef.current = null;
        setMedalCacheNextOffset(null);
        medalNetworkNextOffsetRef.current = remoteOffset;
        setMedalNetworkNextOffset(remoteOffset);

        if (remoteOffset !== null && remoteOffset <= requestedOffset) {
          throw new Error("La pagination Medal n'a pas avancé. Le chargement a été arrêté.");
        }
      }
    } catch (reason) {
      setMedalPlaybackError(String(reason));
    } finally {
      medalLoadingMoreRef.current = false;
      setLoadingMoreMedal(false);
    }
  }, [filter, setMedalClipList]);

  const toggleMedalPin = async (clip: MedalClip) => {
    try {
      const pinned = await api.medalTogglePin(clip.id);
      setMedalClipList((current) =>
        current.map((item) => item.id === clip.id ? { ...item, pinned } : item)
      );
      setMedalPlaybackError(null);
    } catch (reason) {
      setMedalPlaybackError(String(reason));
    }
  };

  const saveRename = async () => {
    if (!renameDialog || savingRename) return;
    setSavingRename(true);
    setRenameError(null);
    try {
      await onRenameCapture(renameDialog.filename, renameTitle);
      setRenameDialog(null);
    } catch (reason) {
      setRenameError(String(reason));
    } finally {
      setSavingRename(false);
    }
  };

  const renderCaptureCard = (item: CaptureItem) => {
    const src = resolveImageSrc(item.path);
    const instanceSlug = (item.game_name || "Minecraft")
      .split("")
      .map((character) => /[a-z0-9]/i.test(character) ? character.toLowerCase() : "-")
      .join("")
      .replace(/^-+|-+$/g, "");
    const instancePrefix = `minecraft-${instanceSlug}-`;
    const sourceFilename = item.filename.startsWith(instancePrefix)
      ? item.filename.slice(instancePrefix.length)
      : item.filename;
    const primaryLabel = item.game_source === "minecraft"
      ? `${item.game_name || "Minecraft"} ${item.custom_title || sourceFilename}`
      : item.custom_title || item.game_name || (item.kind === "clip" ? item.filename : "Screenshot");

    return (
      <div
        key={item.id}
        onClick={() => setPreviewItem(item)}
        className="group cursor-pointer flex flex-col"
      >
        <div className="relative aspect-video rounded-xl overflow-hidden bg-zinc-900 transition-transform duration-200 group-hover:scale-[1.02]">
          <Thumb src={src} kind={item.kind === "screenshot" ? "screenshot" : "clip"} id={item.filename} />
          {item.kind !== "screenshot" && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/25 group-hover:bg-black/35 transition">
              <span className="w-10 h-10 rounded-full bg-white/90 text-zinc-950 flex items-center justify-center shadow-lg">
                <Play className="w-4 h-4 fill-current ml-0.5" />
              </span>
            </div>
          )}

          {item.markers && item.markers.length > 0 && (
            <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-black/65 backdrop-blur-md text-[10px] font-medium text-white/85 flex items-center gap-1">
              <Bookmark className="w-2.5 h-2.5" />
              <span>{item.markers.length}</span>
            </span>
          )}

          <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
            {(
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRenameDialog(item);
                  setRenameTitle(item.custom_title ?? "");
                  setRenameError(null);
                }}
                title={pick("Renommer", "Rename", "Renombrar", "Umbenennen")}
                aria-label={pick("Renommer", "Rename", "Renombrar", "Umbenennen")}
                className="w-7 h-7 rounded-full bg-black/65 text-white/75 hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                void onTogglePin(item.filename);
              }}
              title={
                item.pinned
                  ? pick("Retirer l'épingle", "Unpin", "Desfijar", "Lösen")
                  : pick(
                      "Épingler (protège du nettoyage auto)",
                      "Pin (protects from auto-cleanup)",
                      "Fijar (protege de la limpieza auto)",
                      "Anheften (schützt vor Auto-Bereinigung)"
                    )
              }
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-opacity ${
                item.pinned
                  ? "bg-white text-zinc-950 opacity-100 shadow"
                  : "bg-black/65 text-white/75 hover:text-white opacity-0 group-hover:opacity-100"
              }`}
            >
              <Pin className="w-3.5 h-3.5" strokeWidth={1.9} />
            </button>

            <button
              disabled={sendingPath === item.path}
              onClick={(e) => {
                e.stopPropagation();
                void handleSendDiscordClick(item.path);
              }}
              title={
                hasDiscordWebhook
                  ? pick("Envoyer sur Discord", "Send to Discord", "Enviar a Discord", "An Discord senden")
                  : pick(
                      "Configurer le Webhook Discord",
                      "Configure Discord Webhook",
                      "Configurar Webhook de Discord",
                      "Discord-Webhook konfigurieren"
                    )
              }
              className="w-7 h-7 rounded-full bg-black/65 text-white/75 hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-70"
            >
              {sendingPath === item.path ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" strokeWidth={1.75} />
              )}
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
                void onCopyCapture(item.path);
              }}
              title={pick(
                "Copier le fichier (Ctrl+V sur Discord)",
                "Copy file (Ctrl+V on Discord)",
                "Copiar archivo (Ctrl+V en Discord)",
                "Datei kopieren (Strg+V in Discord)"
              )}
              className="w-7 h-7 rounded-full bg-black/65 text-white/75 hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>

            <button
              onClick={(e) => {
                e.stopPropagation();
                void onDeleteCapture(item.path);
              }}
              title={pick("Supprimer", "Delete", "Eliminar", "Löschen")}
              className="w-7 h-7 rounded-full bg-black/65 text-white/75 hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
          <span className="flex min-w-0 items-center gap-1.5 font-medium text-white/85 truncate">
            {item.game_source === "minecraft" && <span title={item.game_name || "Minecraft"} className="shrink-0 rounded-md border border-emerald-300/20 bg-emerald-300/10 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-200">Minecraft</span>}
            <span className="truncate">{primaryLabel}{item.trigger_label ? ` · ${item.trigger_label}` : ` · ${formatCaptureDate(item.created_at, locale)}`}</span>
          </span>
          <span className="text-white/45 tabular-nums shrink-0">
            {formatSize(item.size_bytes)}
          </span>
        </div>
      </div>
    );
  };

  const filters: { id: CaptureFilter; label: string }[] = [
    {
      id: "all",
      label: pick("Tout", "All", "Todo", "Alle"),
    },
    {
      id: "clip",
      label: `Clips (${captures.filter((c) => c.kind === "clip").length})`,
    },
    {
      id: "auto",
      label: `Auto (${captures.filter((c) => c.auto_captured).length})`,
    },
    {
      id: "pinned",
      label: `${pick("Épinglés", "Pinned", "Fijados", "Angeheftet")} (${captures.filter((c) => c.pinned).length + medalClips.filter((clip) => clip.pinned).length})`,
    },
    {
      id: "screenshot",
      label: `${pick("Screens", "Shots", "Capturas", "Shots")} (${captures.filter((c) => c.kind === "screenshot").length})`,
    },
    { id: "medal", label: `Medal (${medalTotalCount === null ? "…" : medalTotalCount.toLocaleString(locale)})` },
  ];
  const filterIdx = filters.findIndex((f) => f.id === filter);

  return (
    <motion.section
      variants={OVERLAY_FADE}
      initial="hidden"
      animate={previewItem || medalPreview ? "preview" : "shown"}
      exit="leave"
      style={leavingGuard.style}
      aria-hidden={leavingGuard["aria-hidden"]}
      className={`fixed inset-0 z-20 flex flex-col bg-black/82 pl-28 pt-[74px] pb-8 overflow-hidden ${
        previewItem || medalPreview ? "pointer-events-none" : ""
      } ${hasFriendsDock ? "pr-28" : "pr-10"}`}
    >
      <div className="max-w-7xl mx-auto w-full flex flex-col flex-1 min-h-0">
        {/* Header & Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div className="flex flex-wrap items-center gap-5">
            <h2 className="text-lg font-semibold text-white tracking-tight">
              {pick(
                "Captures & Clips",
                "Captures & Clips",
                "Capturas y Clips",
                "Aufnahmen & Clips"
              )}
            </h2>

            <div className="relative inline-grid auto-cols-fr grid-flow-col rounded-full bg-white/[0.06] gl-track p-[3px]">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-[3px] left-[3px]"
                style={{ width: `calc((100% - 6px) / ${filters.length})` }}
              >
                <motion.span
                  className="block h-full rounded-full bg-white shadow-sm"
                  initial={false}
                  animate={{ x: `${filterIdx * 100}%` }}
                  transition={{ duration: 0.35, ease: CALM }}
                />
              </span>
              {filters.map((f) => {
                const active = filter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilter(f.id)}
                    className={`relative z-[1] h-7 px-3 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                      active ? "text-zinc-950" : "text-white/60 hover:text-white"
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Replay Switch */}
            {replayCaptureAvailable && (
            <div className="flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/[0.06]">
              <span className="text-xs font-medium text-white/85">
                Replay {replayStatus.replay_duration}s
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={replayStatus.active}
                disabled={togglingReplay || (!replayStatus.ffmpeg_available && !ffmpegInstalled)}
                onClick={() => void onToggleReplay()}
                title={
                  replayStatus.ffmpeg_available
                    ? pick(
                        "Activer/désactiver le tampon vidéo matériel",
                        "Toggle hardware video replay buffer",
                        "Activar/desactivar búfer de vídeo por hardware",
                        "Hardware-Videopuffer umschalten"
                      )
                    : pick(
                        "FFmpeg requis",
                        "FFmpeg required",
                        "Se requiere FFmpeg",
                        "FFmpeg erforderlich"
                      )
                }
                className={`relative inline-flex h-6 w-10 flex-none items-center rounded-full p-[2px] transition-colors duration-300 disabled:opacity-40 ${
                  replayStatus.active ? "bg-white" : "bg-white/20"
                }`}
              >
                <motion.span
                  aria-hidden="true"
                  className={`block h-5 w-5 rounded-full shadow-sm ${
                    replayStatus.active ? "bg-zinc-950" : "bg-white"
                  }`}
                  initial={false}
                  animate={{ x: replayStatus.active ? 16 : 0 }}
                  transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                />
              </button>
            </div>
            )}

            {replayStatus.active && (
              <button
                onClick={() => void onAddBookmark()}
                title={pick(
                  `Poser un marqueur sur le replay (${replayStatus.bookmark_hotkey || "F10"})`,
                  `Place bookmark on replay (${replayStatus.bookmark_hotkey || "F10"})`,
                  `Colocar marcador en la repetición (${replayStatus.bookmark_hotkey || "F10"})`,
                  `Markierung im Replay setzen (${replayStatus.bookmark_hotkey || "F10"})`
                )}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.16] text-xs font-medium text-white transition"
              >
                <Bookmark className="w-3.5 h-3.5" strokeWidth={1.85} />
                {replayStatus.bookmark_hotkey && (
                  <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono text-white/80">
                    {replayStatus.bookmark_hotkey}
                  </kbd>
                )}
              </button>
            )}

            {replayCaptureAvailable && (
            <button
              onClick={() => void onSaveClip()}
              disabled={!replayStatus.active || savingClip}
              title={
                replayStatus.active
                  ? pick(
                      `Sauvegarder les ${replayStatus.replay_duration} dernières secondes (${replayStatus.clip_hotkey || "sans raccourci"})`,
                      `Save the last ${replayStatus.replay_duration} seconds (${replayStatus.clip_hotkey || "no hotkey"})`,
                      `Guardar los últimos ${replayStatus.replay_duration} segundos (${replayStatus.clip_hotkey || "sin atajo"})`,
                      `Die letzten ${replayStatus.replay_duration} Sekunden speichern (${replayStatus.clip_hotkey || "kein Kürzel"})`
                    )
                  : pick(
                      "Activez d'abord le Replay",
                      "Enable Replay first",
                      "Activa primero la repetición",
                      "Aktiviere zuerst Replay"
                    )
              }
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-zinc-950 font-semibold text-xs hover:bg-zinc-100 transition disabled:opacity-40"
            >
              <ClipIcon className="w-3.5 h-3.5" />
              <span>
                {savingClip
                  ? pick("Export...", "Exporting...", "Exportando...", "Exportiere...")
                  : `Clip ${replayStatus.replay_duration}s`}
              </span>
              {replayStatus.clip_hotkey && (
                <kbd className="px-1.5 py-0.5 rounded bg-zinc-950/10 text-[10px] font-mono">
                  {replayStatus.clip_hotkey}
                </kbd>
              )}
            </button>
            )}

            {platform?.screenshot && (
            <button
              onClick={() => void onTakeScreenshot()}
              disabled={takingScreen}
              title={pick(
                `Capture d'écran (${replayStatus.screenshot_hotkey || "sans raccourci"})`,
                `Screenshot (${replayStatus.screenshot_hotkey || "no hotkey"})`,
                `Captura de pantalla (${replayStatus.screenshot_hotkey || "sin atajo"})`,
                `Screenshot (${replayStatus.screenshot_hotkey || "kein Kürzel"})`
              )}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/[0.1] hover:bg-white/[0.18] text-xs font-semibold text-white transition disabled:opacity-40"
            >
              <Camera className="w-3.5 h-3.5" strokeWidth={1.85} />
              <span>
                {takingScreen
                  ? pick("Capture...", "Capturing...", "Capturando...", "Aufnahme...")
                  : pick("Screen", "Shot", "Captura", "Shot")}
              </span>
              {replayStatus.screenshot_hotkey && (
                <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono text-white/80">
                  {replayStatus.screenshot_hotkey}
                </kbd>
              )}
            </button>
            )}

            <button
              onClick={onOpenCaptureSettings}
              title={pick(
                "Paramètres des captures, audio, codec et overlay",
                "Capture, audio, codec & overlay settings",
                "Ajustes de captura, audio, códec y overlay",
                "Aufnahme-, Audio-, Codec- & Overlay-Einstellungen"
              )}
              className="w-8 h-8 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition"
            >
              <SlidersHorizontal className="w-4 h-4" strokeWidth={1.75} />
            </button>

            <button
              onClick={() => void onOpenFolder()}
              title={pick(
                "Ouvrir le dossier captures",
                "Open captures folder",
                "Abrir carpeta de capturas",
                "Aufnahmeordner öffnen"
              )}
              className="w-8 h-8 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition"
            >
              <FolderOpen className="w-4 h-4" strokeWidth={1.75} />
            </button>

            <button
              onClick={onClose}
              title={pick("Fermer (Échap)", "Close (Esc)", "Cerrar (Esc)", "Schließen (Esc)")}
              className="w-8 h-8 rounded-full flex items-center justify-center text-white/55 hover:text-white hover:bg-white/10 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Engine Telemetry Strip */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-white/[0.04] text-[11px] text-white/70">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <span
                className={`w-2 h-2 rounded-full ${
                  replayStatus.active ? "bg-white animate-pulse" : "bg-white/30"
                }`}
              />
              {replayStatus.active
                ? pick("Buffer actif", "Buffer active", "Búfer activo", "Puffer aktiv")
                : pick("En veille", "Standby", "En espera", "Bereit")}
            </span>

            {replayStatus.active && (
              <>
                <span className="text-white/30">·</span>
                <span className="font-mono text-white/85">
                  {replayStatus.encoder} · {replayStatus.fps}fps
                </span>
                <span className="text-white/30">·</span>
                <span className="font-mono tabular-nums text-white/85">
                  {pick("Tampon", "Buffer", "Búfer", "Puffer")}{" "}
                  {replayStatus.buffered_secs ?? 0}s / {replayStatus.replay_duration}s
                </span>
                <span className="text-white/30">·</span>
                <span className="inline-flex items-center gap-1">
                  {replayStatus.audio_active ? (
                    <>
                      <Volume2 className="w-3.5 h-3.5 text-white/80" />
                      <span>Audio OK</span>
                    </>
                  ) : (
                    <>
                      <VolumeX className="w-3.5 h-3.5 text-white/45" />
                      <span className="text-white/45">
                        {pick("Vidéo seule", "Video only", "Solo vídeo", "Nur Video")}
                      </span>
                    </>
                  )}
                </span>
                {replayStatus.mic_active && (
                  <>
                    <span className="text-white/30">·</span>
                    <span className="inline-flex items-center gap-1 text-white/85">
                      <Mic className="w-3.5 h-3.5" />
                      <span>
                        {pick("Micro ON", "Mic ON", "Micro ON", "Mikro EIN")}
                      </span>
                    </span>
                  </>
                )}
              </>
            )}

            {replayStatus.active_game && (
              <>
                <span className="text-white/30">·</span>
                <span className="text-white/85">
                  {pick("Jeu", "Game", "Juego", "Spiel")} :{" "}
                  <strong className="font-semibold">
                    {replayStatus.active_game}
                  </strong>
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 max-w-full">
            {needsFfmpegInstall ? (
              <div
                role="status"
                aria-live="polite"
                className="flex flex-wrap items-center justify-end gap-2 text-amber-200"
              >
                <span className="inline-flex items-center gap-1.5 text-[11px]">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  {pick(
                    "FFmpeg requis pour activer les clips et le Replay.",
                    "FFmpeg is required to enable clips and Replay.",
                    "FFmpeg es necesario para activar clips y Replay.",
                    "FFmpeg wird benötigt, um Clips und Replay zu aktivieren."
                  )}
                </span>
                <button
                  type="button"
                  disabled={installingFfmpeg}
                  onClick={async () => {
                    setInstallingFfmpeg(true);
                    setFfmpegInstallError(null);
                    try {
                      await api.installFfmpeg();
                      setFfmpegInstalled(true);
                    } catch (error) {
                      setFfmpegInstallError(String(error));
                    } finally {
                      setInstallingFfmpeg(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:cursor-wait disabled:opacity-60"
                >
                  {installingFfmpeg ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <DownloadIcon className="h-3.5 w-3.5" />
                  )}
                  {installingFfmpeg
                    ? pick("Installation…", "Installing…", "Instalando…", "Installation…")
                    : pick("Installer FFmpeg", "Install FFmpeg", "Instalar FFmpeg", "FFmpeg installieren")}
                </button>
                {ffmpegInstallError && (
                  <span className="w-full text-right text-[10px] text-rose-300">
                    {ffmpegInstallError}
                  </span>
                )}
              </div>
            ) : needsFfmpegOnMac ? (
              <div
                role="status"
                className="flex flex-wrap items-center justify-end gap-2 text-amber-200"
              >
                <span className="inline-flex items-center gap-1.5 text-[11px]">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  {pick(
                    "FFmpeg est requis pour le Replay macOS. Installez-le avec Homebrew :",
                    "FFmpeg is required for macOS Replay. Install it with Homebrew:",
                    "FFmpeg es necesario para Replay en macOS. Instálalo con Homebrew:",
                    "FFmpeg wird für macOS-Replay benötigt. Installiere es mit Homebrew:"
                  )}
                </span>
                <code className="rounded bg-black/30 px-2 py-1 text-[11px] text-white">brew install ffmpeg</code>
              </div>
            ) : ffmpegInstalled ? (
              <span className="text-[11px] text-emerald-300">
                {pick(
                  "FFmpeg installé — Replay et clips prêts.",
                  "FFmpeg installed — Replay and clips are ready.",
                  "FFmpeg instalado — Replay y clips están listos.",
                  "FFmpeg installiert — Replay und Clips sind bereit."
                )}
              </span>
            ) : replayStatus.last_error ? (
              <span className="inline-flex items-center gap-1.5 text-amber-300 text-[11px]">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{replayStatus.last_error}</span>
              </span>
            ) : replayStatus.last_event ? (
              <span className="truncate text-[11px] text-white/50 font-mono">{replayStatus.last_event}</span>
            ) : (
              <span className="text-[11px] text-white/50">
                {pick(
                  "Segra Studio prêt",
                  "Segra Studio ready",
                  "Segra Studio listo",
                  "Segra Studio bereit"
                )}
              </span>
            )}
          </div>
        </div>

        {/* Per-game Segra filter pills */}
        {filter !== "medal" && gameNames.length > 1 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setGameFilter("ALL")}
              className={`px-3 py-1 rounded-full text-[11px] font-medium transition ${
                gameFilter === "ALL"
                  ? "bg-white text-zinc-950 font-semibold"
                  : "bg-white/[0.06] text-white/65 hover:text-white"
              }`}
            >
              {pick("Tous les jeux", "All games", "Todos los juegos", "Alle Spiele")}
            </button>
            {gameNames.map((gname) => (
              <button
                key={gname}
                type="button"
                onClick={() => setGameFilter(gname)}
                className={`px-3 py-1 rounded-full text-[11px] font-medium transition ${
                  gameFilter === gname
                    ? "bg-white text-zinc-950 font-semibold"
                    : "bg-white/[0.06] text-white/65 hover:text-white"
                }`}
              >
                {gname}
              </button>
            ))}
          </div>
        )}

        {/* Media Grid */}
        <div className="gl-scroll-fade flex-1 overflow-y-auto no-scrollbar pt-4 pr-1">
          {["all", "clip", "screenshot", "pinned"].includes(filter) && (
            <div className="mb-4 flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.035] px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-white/40" />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={pick(
                  "Rechercher par titre, jeu ou nom de fichier…",
                  "Search by title, game or filename…",
                  "Buscar por título, juego o nombre de archivo…",
                  "Nach Titel, Spiel oder Dateiname suchen…"
                )}
                aria-label={pick("Rechercher dans les captures et clips", "Search captures and clips", "Buscar capturas y clips", "Aufnahmen und Clips durchsuchen")}
                className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/35"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={pick("Effacer la recherche", "Clear search", "Borrar búsqueda", "Suche löschen")}
                  className="rounded-full p-1 text-white/45 transition hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          )}

          {filter === "medal" ? (
            <MedalPanel syncPages={medalSyncPages} onClipsChange={handleMedalClipsChange} />
          ) : filter === "all" || filter === "pinned" ? (
            <>
              {medalPlaybackError && (
                <div role="alert" className="mb-3 flex items-start gap-2 rounded-xl border border-rose-400/20 bg-rose-400/[0.07] px-4 py-3 text-xs text-rose-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="min-w-0 break-words">{medalPlaybackError}</span>
                </div>
              )}

              {medalCacheLoading && allMedia.length === 0 && (
                <div className="flex items-center justify-center gap-2 py-5 text-xs text-white/45">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {pick("Chargement des clips Medal…", "Loading Medal clips…", "Cargando clips de Medal…", "Medal-Clips werden geladen…")}
                </div>
              )}

              {allMedia.length === 0 && !medalCacheLoading ? (
                <div className="h-full flex flex-col items-center justify-center text-center gap-2.5">
                  <ClipIcon className="w-10 h-10 text-white/25" />
                  <p className="text-sm text-white/60">
                    {pick(
                      filter === "pinned"
                        ? "Aucun clip ou capture épinglé"
                        : "Aucune capture ou clip Medal",
                      filter === "pinned"
                        ? "No pinned clips or captures"
                        : "No captures or Medal clips",
                      filter === "pinned"
                        ? "No hay clips ni capturas fijados"
                        : "No hay capturas ni clips de Medal",
                      filter === "pinned"
                        ? "Keine angehefteten Clips oder Aufnahmen"
                        : "Keine Aufnahmen oder Medal-Clips"
                    )}
                  </p>
                </div>
              ) : allMedia.length > 0 ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 pb-4">
                    {allMedia
                      .slice(allPageStart, allPageStart + 100)
                      .map((entry) => entry.type === "local" ? (
                        renderCaptureCard(entry.item)
                      ) : (
                        <div key={entry.key} className="group relative min-w-0">
                          <button
                            type="button"
                            onClick={() => void playMedalClip(entry.clip)}
                            className="block w-full min-w-0 text-left"
                          >
                            <div className="relative aspect-video overflow-hidden rounded-xl border border-white/10 bg-zinc-900">
                              {entry.clip.thumbnail ? (
                                <img
                                  src={resolveImageSrc(entry.clip.thumbnail)}
                                  alt=""
                                  loading="lazy"
                                  decoding="async"
                                  className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-xs text-white/30">Medal</div>
                              )}
                              <span className="absolute inset-0 flex items-center justify-center bg-black/15 transition group-hover:bg-black/35">
                                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-zinc-950 shadow-lg">
                                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                                </span>
                              </span>
                              <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white/90">
                                Medal
                              </span>
                              {entry.clip.privacy !== 0 && (
                                <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white/90">
                                  <Lock className="h-3 w-3" />
                                  {pick("Non public", "Non-public", "No público", "Nicht öffentlich")}
                                </span>
                              )}
                              {entry.clip.seconds > 0 && (
                                <span className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-mono text-white/90">
                                  {Math.floor(entry.clip.seconds / 60)}:{String(Math.floor(entry.clip.seconds % 60)).padStart(2, "0")}
                                </span>
                              )}
                            </div>
                            <div className="mt-2 min-w-0">
                              <p className="truncate text-xs font-semibold text-white/90">{entry.clip.title}</p>
                              <p className="mt-0.5 truncate text-[11px] text-white/45">{entry.clip.game}</p>
                              <p className="mt-1 text-[10px] text-white/35">
                                {entry.clip.created
                                  ? new Date(entry.clip.created).toLocaleString(locale, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
                                  : ""}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleMedalPin(entry.clip)}
                            title={entry.clip.pinned
                              ? pick("Retirer des épinglés", "Unpin clip", "Quitar de fijados", "Clip lösen")
                              : pick("Épingler ce clip", "Pin this clip", "Fijar este clip", "Clip anheften")}
                            aria-label={entry.clip.pinned
                              ? pick("Retirer des épinglés", "Unpin clip", "Quitar de fijados", "Clip lösen")
                              : pick("Épingler ce clip", "Pin this clip", "Fijar este clip", "Clip anheften")}
                            aria-pressed={entry.clip.pinned}
                            className={`absolute right-2 top-2 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 shadow-lg transition ${
                              entry.clip.pinned
                                ? "bg-white text-zinc-950"
                                : "bg-black/70 text-white/80 opacity-70 hover:opacity-100"
                            }`}
                          >
                            <Pin className={`h-3.5 w-3.5 ${entry.clip.pinned ? "fill-current" : ""}`} />
                          </button>
                        </div>
                      ))}
                  </div>

                  {(allMedia.length > 100 || (filter === "all" && (medalCacheNextOffset !== null || medalNetworkNextOffset !== null))) && (
                    <div className="flex items-center justify-center gap-4 py-2">
                      <button
                        type="button"
                        onClick={() => setAllPageStart((current) => Math.max(0, current - 100))}
                        disabled={allPageStart === 0}
                        className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-white/85 transition hover:bg-white/10 disabled:opacity-35"
                      >
                        <ChevronLeft className="h-4 w-4" />
                        {pick("Précédent", "Previous", "Anterior", "Zurück")}
                      </button>
                      <div className="min-w-0 text-center text-[10px] text-white/40 tabular-nums">
                        {allPageStart + 1}–{Math.min(allPageStart + 100, allMedia.length)} / {allMedia.length}
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          // If a cached Medal page contains fewer than 100 visible entries,
                          // continue from the actual end instead of skipping the gap.
                          const nextStart = Math.min(allPageStart + 100, allMedia.length);
                          const medalTargetCount = Math.max(0, nextStart + 100 - filtered.length);
                          await loadMedalClipsThrough(medalTargetCount);
                          const query = searchQuery.trim().toLocaleLowerCase();
                          const matchingMedalCount = medalClipsRef.current.filter((clip) =>
                            !query || `${clip.title} ${clip.game} ${clip.id}`.toLocaleLowerCase().includes(query)
                          ).length;
                          const availableCount = filtered.length + matchingMedalCount;
                          if (availableCount > nextStart) setAllPageStart(nextStart);
                        }}
                        disabled={medalCacheLoading || loadingMoreMedal || (allPageStart + 100 >= allMedia.length && medalCacheNextOffset === null && medalNetworkNextOffset === null)}
                        className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-4 py-2.5 text-xs font-semibold text-white/85 transition hover:bg-white/10 disabled:opacity-35"
                      >
                        {loadingMoreMedal
                          ? pick("Chargement…", "Loading…", "Cargando…", "Laden…")
                          : pick("Suivant", "Next", "Siguiente", "Weiter")}
                        {loadingMoreMedal ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronRight className="h-4 w-4" />}
                      </button>
                    </div>
                  )}
                </>
              ) : null}
            </>
          ) : filtered.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center gap-2.5">
              <ClipIcon className="w-10 h-10 text-white/25" />
              <p className="text-sm text-white/60">
                {pick(
                  "Aucune capture dans cette catégorie",
                  "No captures in this category",
                  "No hay capturas en esta categoría",
                  "Keine Aufnahmen in dieser Kategorie"
                )}
              </p>
              <p className="text-xs text-white/40 max-w-md">
                {pick("Appuyez sur", "Press", "Pulsa", "Drücke")}{" "}
                <kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-white/80">
                  {replayStatus.screenshot_hotkey || "F8"}
                </kbd>{" "}
                {pick("pour un screenshot,", "for a screenshot,", "para una captura,", "für einen Screenshot,")}{" "}
                <kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-white/80">
                  {replayStatus.clip_hotkey || "F9"}
                </kbd>{" "}
                {pick(
                  `pour un clip ${replayStatus.replay_duration}s, ou`,
                  `for a ${replayStatus.replay_duration}s clip, or`,
                  `para un clip de ${replayStatus.replay_duration}s, o`,
                  `für einen ${replayStatus.replay_duration}s-Clip, oder`
                )}{" "}
                <kbd className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-white/80">
                  {replayStatus.bookmark_hotkey || "F10"}
                </kbd>{" "}
                {pick(
                  "pour poser un marqueur.",
                  "to place a bookmark.",
                  "para colocar un marcador.",
                  "um eine Markierung zu setzen."
                )}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 pb-4">
              {filtered.map(renderCaptureCard)}
            </div>
          )}
        </div>
      </div>

      {typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          {renameDialog && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !savingRename && setRenameDialog(null)}
              className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-5 backdrop-blur-xl text-white"
            >
              <motion.form
                initial={{ opacity: 0, y: 10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.98 }}
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveRename();
                }}
                onClick={(event) => event.stopPropagation()}
                className="w-full max-w-md rounded-2xl border border-white/10 bg-zinc-950/95 p-5 shadow-2xl"
              >
                <div className="mb-4">
                  <h3 className="text-sm font-semibold">
                    {pick("Renommer", "Rename", "Renombrar", "Umbenennen")}
                  </h3>
                  <p className="mt-1 text-xs text-white/45">{renameDialog.filename}</p>
                </div>
                <input
                  autoFocus
                  type="text"
                  value={renameTitle}
                  onChange={(event) => setRenameTitle(event.target.value)}
                  maxLength={120}
                  placeholder={pick("Nom personnalisé", "Custom name", "Nombre personalizado", "Eigener Name")}
                  aria-label={pick("Nom du clip", "Clip name", "Nombre del clip", "Clipname")}
                  className="w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2.5 text-sm text-white outline-none placeholder:text-white/30 focus:border-white/35"
                />
                <p className="mt-2 text-[11px] text-white/40">
                  {pick("Laisse vide pour revenir au nom par défaut.", "Leave empty to restore the default name.", "Déjalo vacío para volver al nombre predeterminado.", "Leer lassen, um den Standardnamen wiederherzustellen.")}
                </p>
                {renameError && (
                  <p role="alert" className="mt-3 text-xs text-rose-300">{renameError}</p>
                )}
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={savingRename}
                    onClick={() => setRenameDialog(null)}
                    className="rounded-full border border-white/15 px-4 py-2 text-xs font-medium text-white/75 transition hover:bg-white/10 disabled:opacity-40"
                  >
                    {pick("Annuler", "Cancel", "Cancelar", "Abbrechen")}
                  </button>
                  <button
                    type="submit"
                    disabled={savingRename}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
                  >
                    {savingRename && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {pick("Enregistrer", "Save", "Guardar", "Speichern")}
                  </button>
                </div>
              </motion.form>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Medal player for clips shown inside the combined chronological feed. */}
      {typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          {medalPreview && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={closeMedalPlayer}
              className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-3xl flex items-center justify-center p-6 text-white select-none"
            >
              <div className="fixed top-4 right-5 z-20 flex items-center gap-2">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    closeMedalPlayer();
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
                    <p className="truncate text-sm font-semibold text-white/90">{medalPreview.title}</p>
                    <p className="mt-0.5 truncate text-[11px] text-white/45">{medalPreview.game}</p>
                  </div>
                  <span className="shrink-0 text-[10px] tabular-nums text-white/40">
                    {medalPreview.views.toLocaleString(locale)} {pick("vues", "views", "vistas", "Aufrufe")}
                  </span>
                </div>
                {loadingMedalClip || !medalStreamUrl ? (
                  <div className="flex flex-1 min-h-0 items-center justify-center rounded-2xl bg-black/50 backdrop-blur-xl ring-1 ring-white/[0.1] shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
                    <div className="flex items-center gap-3 text-xs text-white/55">
                      <Loader2 className="h-5 w-5 animate-spin" />
                      {pick("Préparation du clip…", "Preparing clip…", "Preparando clip…", "Clip wird vorbereitet…")}
                    </div>
                  </div>
                ) : (
                  <CustomVideoPlayer key={medalStreamUrl} src={medalStreamUrl} loop />
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Minimalist Full-View Capture Lightbox Portal (no header bar, delete & close only) */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {previewItem && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setPreviewItem(null)}
                className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-3xl flex items-center justify-center p-6 text-white select-none"
              >
                {/* Floating Top-Right Discord Send, Delete & Close Actions */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="fixed top-4 right-5 z-20 flex items-center gap-2"
                >
                  <button
                    type="button"
                    disabled={sendingPath === previewItem.path}
                    onClick={() => void handleSendDiscordClick(previewItem.path)}
                    title={
                      hasDiscordWebhook
                        ? pick(
                            "Envoyer sur Discord",
                            "Send to Discord",
                            "Enviar a Discord",
                            "An Discord senden"
                          )
                        : pick(
                            "Configurer le Webhook Discord",
                            "Configure Discord Webhook",
                            "Configurar Webhook de Discord",
                            "Discord-Webhook konfigurieren"
                          )
                    }
                    aria-label={pick(
                      "Envoyer sur Discord",
                      "Send to Discord",
                      "Enviar a Discord",
                      "An Discord senden"
                    )}
                    className="w-10 h-10 rounded-full bg-black/75 hover:bg-black border border-white/15 flex items-center justify-center text-white/80 hover:text-white transition shadow-xl disabled:opacity-50"
                  >
                    {sendingPath === previewItem.path ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" strokeWidth={1.85} />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const p = previewItem.path;
                      setPreviewItem(null);
                      void onDeleteCapture(p);
                    }}
                    title={pick("Supprimer", "Delete", "Eliminar", "Löschen")}
                    aria-label={pick(
                      "Supprimer la capture",
                      "Delete capture",
                      "Eliminar captura",
                      "Aufnahme löschen"
                    )}
                    className="w-10 h-10 rounded-full bg-black/75 hover:bg-black border border-white/15 flex items-center justify-center text-white/80 hover:text-white transition shadow-xl"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.85} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setPreviewItem(null)}
                    title={pick("Fermer (Échap)", "Close (Esc)", "Cerrar (Esc)", "Schließen (Esc)")}
                    aria-label={pick("Fermer", "Close", "Cerrar", "Schließen")}
                    className="w-10 h-10 rounded-full bg-black/75 hover:bg-black border border-white/15 flex items-center justify-center text-white transition shadow-xl"
                  >
                    <X className="w-4 h-4" strokeWidth={1.85} />
                  </button>
                </div>

                {/* Centered Media Stage */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-6xl h-full max-h-[88vh] flex flex-col"
                >
                  {previewItem.kind === "screenshot" ? (
                    <div className="flex-1 min-h-0 rounded-2xl overflow-hidden bg-black/50 ring-1 ring-white/[0.1] flex items-center justify-center shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
                      <img
                        src={resolveImageSrc(previewItem.path)}
                        alt={previewItem.filename}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  ) : (
                    <>
                      <CustomVideoPlayer
                        src={resolveImageSrc(previewItem.path)}
                        markers={previewItem.markers}
                        loop
                        audioSources={audioPreview?.path === previewItem.path ? audioPreview : undefined}
                        audioGains={{
                          system: audioVolumes.system / 100,
                          microphone: audioVolumes.microphone / 100,
                        }}
                      />
                      {previewItem.audio_tracks.length > 0 && (
                      <div className="shrink-0 mt-3 rounded-2xl border border-white/10 bg-black/55 backdrop-blur-xl px-5 py-4 shadow-xl">
                        <div className="flex items-center justify-between gap-4 mb-3">
                          <div>
                            <div className="text-sm font-semibold text-white">
                              {pick("Volumes des pistes audio", "Audio track volumes", "Volumen de las pistas de audio", "Lautstärke der Audiospuren")}
                            </div>
                            <div className="text-[11px] text-white/50 mt-0.5">
                              {pick("Chaque source reste sur sa propre piste.", "Each source stays on its own track.", "Cada fuente permanece en su propia pista.", "Jede Quelle bleibt auf einer eigenen Spur.")}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleApplyAudioVolumes()}
                            disabled={applyingAudioVolumes}
                            className="shrink-0 inline-flex items-center gap-2 rounded-full bg-white px-4 h-9 text-xs font-semibold text-zinc-950 hover:bg-zinc-100 transition disabled:opacity-50"
                          >
                            {applyingAudioVolumes ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            {applyingAudioVolumes
                              ? pick("Export...", "Exporting...", "Exportando...", "Exportiere...")
                              : pick("Exporter une copie", "Export a copy", "Exportar una copia", "Kopie exportieren")}
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {previewItem.audio_tracks.includes("system") && (
                            <label className="block min-w-0">
                              <div className="flex items-center justify-between gap-3 text-xs mb-2">
                                <span className="font-medium text-white/85">
                                  {pick("Audio de l'ordinateur", "Computer audio", "Audio del ordenador", "Computer-Audio")}
                                </span>
                                <span className="font-mono tabular-nums text-white">{audioVolumes.system}%</span>
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={200}
                                step={1}
                                value={audioVolumes.system}
                                onChange={(event) => setAudioVolumes((current) => ({ ...current, system: Number(event.target.value) }))}
                                className="w-full accent-white cursor-pointer"
                                aria-label={pick("Volume de l'audio de l'ordinateur", "Computer audio volume", "Volumen del audio del ordenador", "Computer-Audio-Lautstärke")}
                              />
                            </label>
                          )}
                          {previewItem.audio_tracks.includes("microphone") && (
                            <label className="block min-w-0">
                              <div className="flex items-center justify-between gap-3 text-xs mb-2">
                                <span className="font-medium text-white/85">
                                  {pick("Microphone", "Microphone", "Micrófono", "Mikrofon")}
                                </span>
                                <span className="font-mono tabular-nums text-white">{audioVolumes.microphone}%</span>
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={200}
                                step={1}
                                value={audioVolumes.microphone}
                                onChange={(event) => setAudioVolumes((current) => ({ ...current, microphone: Number(event.target.value) }))}
                                className="w-full accent-white cursor-pointer"
                                aria-label={pick("Volume du microphone", "Microphone volume", "Volumen del micrófono", "Mikrofonlautstärke")}
                              />
                            </label>
                          )}
                        </div>
                        <div className="mt-2 text-[10px] text-white/45">
                          {pick("100 % = volume d'origine · 0 % = muet · 200 % = +6 dB environ. L'original n'est jamais modifié.", "100% = original level · 0% = mute · 200% = about +6 dB. The source clip is never changed.", "100 % = nivel original · 0 % = silencio · 200 % = unos +6 dB. El clip original no se modifica.", "100 % = Originalpegel · 0 % = stumm · 200 % = ca. +6 dB. Das Original bleibt unverändert.")}
                        </div>
                        {audioVolumeNotice && (
                          <div className="mt-2 text-xs text-emerald-300">{audioVolumeNotice}</div>
                        )}
                        {audioVolumeError && (
                          <div className="mt-2 text-xs text-rose-300">{audioVolumeError}</div>
                        )}
                      </div>
                      )}
                    </>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </motion.section>
  );
}

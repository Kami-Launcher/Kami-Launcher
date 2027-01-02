import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DiscordRpcPreview } from "./DiscordRpcPreview";
import { FpsOverlayOptions } from "./SettingsView";
import { FpsBenchmarkPanel } from "./FpsBenchmarkPanel";
import { motion } from "framer-motion";
import { ColorDot } from "./ColorDot";
import { IconCropper } from "./IconCropper";
import { SlidingChoice } from "./SlidingChoice";
import { ImageLinkButton } from "./ImageLinkButton";
import { SgdbPicker } from "./SgdbPicker";
import { EgdataPicker } from "./EgdataPicker";
import { HeroCropper } from "./HeroCropper";
import { DEFAULT_CROP, HERO_CROPS_KEY, NO_CROPS, isDefaultCrop, type HeroCrop } from "../lib/heroCrop";
import { AddedImages } from "./AddedImages";
import { IgdbPicker, type PickerKind } from "./IgdbPicker";
import { useLocalPref } from "../lib/localPref";
import { useIconStyle } from "../lib/iconStyle";
import { RoundIconImage } from "./RoundIconImage";
import { DEFAULT_IDENTITIES, GAME_IDENTITY_KEY, type GameIdentity } from "../lib/gameIdentity";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Check,
  Crop,
  FolderOpen,
  Image as ImageIcon,
  Lock,
  RefreshCw,
  Sparkles,
  RotateCcw,
  Trophy,
  Upload,
  X,
  Package,
  Shuffle,
  BookOpen,
  Boxes,
  Server,
  Image as ScreenshotIcon,
  FileText,
  Settings as SettingsIcon,
  Terminal,
  X as CloseIcon,
} from "lucide-react";
import type { Game, GameArtKind, GameAchievementsSummary, GameDetails, GameDiscordRpcKamiArtwork, GameDiscordRpcKamiOption, GameDiscordRpcMode, GameDiscordRpcProfile, FpsOverlayGamePreferences, LauncherPreferences, PrismInstanceDetails, PrismInstanceAsset, PrismInstalledMod, PrismModrinthProject, PrismModpackVersion, PrismServerEntry } from "../types";
import { api, formatLastPlayed, formatMinutesShort, formatPlaytime, formatSize, resolveImageSrc } from "../lib/tauri";
import { PLATFORM_LABELS } from "../lib/platforms";
import { usePlatformInfo } from "../lib/platformInfo";
import { useI18n } from "../lib/i18n";
import { ConfirmDialog } from "./ConfirmDialog";
import { sumDaysInWindow } from "./StatsCharts";

interface GameDossierProps {
  game: Game | null;
  gameDailyMinutes?: Record<string, number>;
  hasCustomHero: boolean;
  customHeroUrl: string | null;
  shuffleImages: string[];
  onUpdateShuffleImages: (gameId: string, images: string[]) => Promise<void>;
  hasFriendsDock: boolean;
  onSetCustomHero: (gameId: string, heroUrl: string) => Promise<void>;
  customArt: Record<GameArtKind, boolean>;
  onSetCustomArt: (gameId: string, kind: GameArtKind, path: string) => Promise<void>;
  playtimeOffsetMinutes: number;
  onSetPlaytimeOffset: (gameId: string, minutes: number) => Promise<void>;
  onOpenFolder: (game: Game) => Promise<void>;
  /** Changes when the stored information of Epic games was updated. */
  epicMetadataVersion: number;
  onRefreshEpicMetadata: (game: Game) => Promise<void>;
  onCustomizeRpc: (game: Game) => void;
  discordRpcEnabled: boolean;
  onNavigateDiscordRpc: () => void;
  onOpenPerformanceSettings: () => void;
  rpcProfile?: GameDiscordRpcProfile;
  rpcGameCoverUrl?: string;
  rpcGameIconUrl?: string;
  rpcMode: GameDiscordRpcMode;
  rpcKamiArtwork: GameDiscordRpcKamiArtwork;
  rpcLauncherTheme: "dark" | "light";
  rpcSmallImageTheme: "dark" | "light";
  rpcFallbackApplicationId?: string;
  onRpcModeChange: (mode: GameDiscordRpcMode) => Promise<void>;
  onRpcKamiOptionChange: (option: GameDiscordRpcKamiOption, value: string) => Promise<void>;
  fpsOverlaySettings: FpsOverlayGamePreferences;
  fpsOverlayHasOverride: boolean;
  onUpdateFpsOverlayPreferences: (patch: Partial<LauncherPreferences>) => Promise<void>;
  onResetFpsOverlayPreferences: () => Promise<void>;
}

const NO_WALLPAPERS: Record<string, string[]> = {};
const ADDED_WALLPAPERS_KEY = "game-launcher.added-wallpapers";
// Cover / logo / icon pictures the user added per game, and which one of them is applied.
// Where each added wallpaper came from, shown when the mouse rests on it.
const WALLPAPER_SOURCES_KEY = "game-launcher.added-wallpaper-sources";
type WallpaperSource = "link" | "local" | "sgdb" | "igdb" | "egdata";
const NO_SOURCES: Record<string, WallpaperSource> = {};
// Name the galleries search for, per game (e.g. "Minecraft" for a launcher entry called "26.1"). The game's own name is untouched.
const SEARCH_NAMES_KEY = "game-launcher.gallery-search-names";
const NO_SEARCH_NAMES: Record<string, string> = {};
const ADDED_ART_KEY = "game-launcher.added-art";
type AddedArt = Record<string, { items: string[]; active: string }>;
const NO_ART: AddedArt = {};

const DETAILS_CACHE_KEY = "game-launcher.details-cache";

const PRISM_ASSETS_CACHE_KEY = "game-launcher.prism-assets-cache";
const PRISM_ASSETS_CACHE_TTL = 30 * 60 * 1000;

type CachedPrismAssets = { savedAt: number; assets: PrismInstanceAsset[] };

function readPrismAssetsCache(instanceId: string, section: "resourcepacks" | "shaderpacks"): CachedPrismAssets | null {
  try {
    const cache = JSON.parse(window.localStorage.getItem(PRISM_ASSETS_CACHE_KEY) ?? "{}") as Record<string, CachedPrismAssets>;
    const entry = cache[`${instanceId}:${section}`];
    return entry && Array.isArray(entry.assets) && typeof entry.savedAt === "number" ? entry : null;
  } catch { return null; }
}

function rememberPrismAssets(instanceId: string, section: "resourcepacks" | "shaderpacks", assets: PrismInstanceAsset[]): void {
  try {
    const cache = JSON.parse(window.localStorage.getItem(PRISM_ASSETS_CACHE_KEY) ?? "{}") as Record<string, CachedPrismAssets>;
    window.localStorage.setItem(PRISM_ASSETS_CACHE_KEY, JSON.stringify({
      ...cache,
      [`${instanceId}:${section}`]: { savedAt: Date.now(), assets },
    }));
  } catch { /* The manager remains usable if local storage is unavailable or full. */ }
}

function invalidatePrismAssetsCache(instanceId: string): void {
  try {
    const cache = JSON.parse(window.localStorage.getItem(PRISM_ASSETS_CACHE_KEY) ?? "{}") as Record<string, CachedPrismAssets>;
    delete cache[`${instanceId}:resourcepacks`];
    delete cache[`${instanceId}:shaderpacks`];
    window.localStorage.setItem(PRISM_ASSETS_CACHE_KEY, JSON.stringify(cache));
  } catch { /* The next explicit refresh will repopulate the cache. */ }
}

const PRISM_MODS_CACHE_KEY = "game-launcher.prism-mods-cache";
const PRISM_MODS_CACHE_TTL = 30 * 60 * 1000;

type CachedPrismDetails = { savedAt: number; details: PrismInstanceDetails };

function readPrismModsCache(instanceId: string): CachedPrismDetails | null {
  try {
    const cache = JSON.parse(window.localStorage.getItem(PRISM_MODS_CACHE_KEY) ?? "{}") as Record<string, CachedPrismDetails>;
    const entry = cache[instanceId];
    return entry?.details
      && Array.isArray(entry.details.mods)
      && Object.prototype.hasOwnProperty.call(entry.details, "modpack")
      && typeof entry.savedAt === "number"
      ? entry
      : null;
  } catch {
    return null;
  }
}

function rememberPrismMods(instanceId: string, details: PrismInstanceDetails): void {
  try {
    const cache = JSON.parse(window.localStorage.getItem(PRISM_MODS_CACHE_KEY) ?? "{}") as Record<string, CachedPrismDetails>;
    window.localStorage.setItem(PRISM_MODS_CACHE_KEY, JSON.stringify({
      ...cache,
      [instanceId]: { savedAt: Date.now(), details },
    }));
  } catch {
    // The instance view still works when browser storage is unavailable or full.
  }
}

/** Returns the fresh details and stores them; when none could be loaded (offline, launcher missing), returns the stored ones. */
function rememberDetails(appid: string, fresh: GameDetails | null): GameDetails | null {
  try {
    const cache = JSON.parse(window.localStorage.getItem(DETAILS_CACHE_KEY) ?? "{}") as Record<string, GameDetails>;
    if (fresh?.short_description) {
      window.localStorage.setItem(DETAILS_CACHE_KEY, JSON.stringify({ ...cache, [appid]: fresh }));
      return fresh;
    }
    return fresh ?? cache[appid] ?? null;
  } catch {
    return fresh;
  }
}

/** Epic games: EGData / IGDB first, then what the launcher itself knows about the game. */
async function loadGameDetails(game: Game, launchId: string): Promise<GameDetails | null> {
  if (game.source !== "epic") return api.getGameDetails(launchId);
  const details = await api.getEpicMetadata(launchId, game.name).then((metadata) => metadata.details).catch(() => null);
  if (details?.short_description) return details;
  return (launchId.includes(":") ? await api.getGameDetails(launchId) : null) ?? details;
}

export function GameDossier({
  game,
  gameDailyMinutes,
  hasCustomHero,
  customHeroUrl,
  shuffleImages,
  onUpdateShuffleImages,
  hasFriendsDock,
  onSetCustomHero,
  customArt,
  onSetCustomArt,
  playtimeOffsetMinutes,
  onSetPlaytimeOffset,
  onOpenFolder,
  epicMetadataVersion,
  onRefreshEpicMetadata,
  onCustomizeRpc,
  discordRpcEnabled,
  onNavigateDiscordRpc,
  onOpenPerformanceSettings,
  rpcProfile,
  rpcGameCoverUrl,
  rpcGameIconUrl,
  rpcMode,
  rpcKamiArtwork,
  rpcLauncherTheme,
  rpcSmallImageTheme,
  rpcFallbackApplicationId,
  fpsOverlaySettings,
  fpsOverlayHasOverride,
  onUpdateFpsOverlayPreferences,
  onResetFpsOverlayPreferences,
  onRpcModeChange,
  onRpcKamiOptionChange,
}: GameDossierProps) {
  const { pick, locale } = useI18n();
  const platform = usePlatformInfo();
  const isMacOS = platform?.os === "macos" || (typeof navigator !== "undefined" && navigator.platform.toLowerCase().includes("mac"));
  const [confirmResetFor, setConfirmResetFor] = useState<string | null>(null);
  // Which kind of picture the IGDB gallery is open for (one at a time).
  const [galleryKind, setGalleryKind] = useState<PickerKind | null>(null);
  const [sgdbKind, setSgdbKind] = useState<PickerKind | null>(null);
  const [egdataKind, setEgdataKind] = useState<PickerKind | null>(null);
  const [refreshingMetadata, setRefreshingMetadata] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [crops, setCrops] = useLocalPref<Record<string, HeroCrop>>(HERO_CROPS_KEY, NO_CROPS);
  // The framing editor belongs to one game: it closes when another game is shown.
  useEffect(() => {
    setCropOpen(false);
  }, [game?.id]);

  // Wallpapers the user added (local file, link or IGDB gallery): kept per game so they can be picked again later.
  const [addedWallpapers, setAddedWallpapers] = useLocalPref<Record<string, string[]>>(ADDED_WALLPAPERS_KEY, NO_WALLPAPERS);
  const [wallpaperSources, setWallpaperSources] = useLocalPref<Record<string, WallpaperSource>>(WALLPAPER_SOURCES_KEY, NO_SOURCES);
  const [searchNames, setSearchNames] = useLocalPref<Record<string, string>>(SEARCH_NAMES_KEY, NO_SEARCH_NAMES);
  const [addedArt, setAddedArt] = useLocalPref<AddedArt>(ADDED_ART_KEY, NO_ART);
  const [identities] = useLocalPref<Record<string, GameIdentity>>(GAME_IDENTITY_KEY, DEFAULT_IDENTITIES);
  const iconStyle = useIconStyle();
  const lastIconBg = useRef("#27272a");
  const [iconCropOpen, setIconCropOpen] = useState(false);
  const [confirmRemoveOffset, setConfirmRemoveOffset] = useState(false);
  const [details, setDetails] = useState<GameDetails | null>(null);
  const [prismDetails, setPrismDetails] = useState<PrismInstanceDetails | null>(null);
  const [homePrismResourcePacks, setHomePrismResourcePacks] = useState<PrismInstanceAsset[]>([]);
  const [homePrismShaderPacks, setHomePrismShaderPacks] = useState<PrismInstanceAsset[]>([]);
  const [prismModUpdates, setPrismModUpdates] = useState<Set<string>>(new Set());
  const [checkingPrismModUpdates, setCheckingPrismModUpdates] = useState(false);
  const [modpackVersions, setModpackVersions] = useState<PrismModpackVersion[]>([]);
  const [selectedModpackVersionId, setSelectedModpackVersionId] = useState("");
  const [modpackVersionsLoading, setModpackVersionsLoading] = useState(false);
  const [modpackUpdating, setModpackUpdating] = useState(false);
  const [refreshingMods, setRefreshingMods] = useState(false);
  const [instanceManagerTab, setInstanceManagerTab] = useState<"mods" | "resourcepacks" | "shaderpacks" | "worlds" | "servers" | "screenshots" | "notes" | "settings" | "logs">("mods");
  const [instanceManagerOpen, setInstanceManagerOpen] = useState(false);
  const [instanceFiles, setInstanceFiles] = useState<string[]>([]);
  const [instanceScreenshotPaths, setInstanceScreenshotPaths] = useState<string[]>([]);
  const [previewInstanceScreenshot, setPreviewInstanceScreenshot] = useState<string | null>(null);
  const [instanceAssets, setInstanceAssets] = useState<PrismInstanceAsset[]>([]);
  const [instanceFilesLoading, setInstanceFilesLoading] = useState(false);
  const [instanceFileError, setInstanceFileError] = useState<string | null>(null);
  const [instanceFileContents, setInstanceFileContents] = useState<string | null>(null);
  const [modrinthQuery, setModrinthQuery] = useState("");
  const [modrinthResults, setModrinthResults] = useState<PrismModrinthProject[]>([]);
  const [modrinthSearching, setModrinthSearching] = useState(false);
  const [modrinthInstalling, setModrinthInstalling] = useState<string | null>(null);
  const [showModrinthAdd, setShowModrinthAdd] = useState(false);
  const [modsSearch, setModsSearch] = useState("");
  const [resourcePacksSearch, setResourcePacksSearch] = useState("");
  const [shaderPacksSearch, setShaderPacksSearch] = useState("");
  const [consoleFollow, setConsoleFollow] = useState(true);
  const [instanceServers, setInstanceServers] = useState<PrismServerEntry[]>([]);
  const [newServerName, setNewServerName] = useState("");
  const [newServerAddress, setNewServerAddress] = useState("");
  const [savingServers, setSavingServers] = useState(false);
  const [instanceOptions, setInstanceOptions] = useState("");
  const [instanceConfig, setInstanceConfig] = useState("");
  const [savingInstanceOptions, setSavingInstanceOptions] = useState(false);
  const [savingInstanceConfig, setSavingInstanceConfig] = useState(false);
  const [consoleLog, setConsoleLog] = useState("");
  const [consoleFind, setConsoleFind] = useState("");
  const [consoleFeedback, setConsoleFeedback] = useState("");
  const consoleOffsetRef = useRef(0);
  const consolePaneRef = useRef<HTMLPreElement | null>(null);
  const [achievements, setAchievements] = useState<GameAchievementsSummary | null>(
    null
  );
  const [achFilter, setAchFilter] = useState<"all" | "unlocked" | "locked">("all");
  const [showAllAch, setShowAllAch] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savingRpcMode, setSavingRpcMode] = useState(false);
  const [savingRpcKamiOption, setSavingRpcKamiOption] = useState(false);
  const rpcModeSaveRef = useRef(false);

  useEffect(() => {
    setInstanceManagerOpen(false);
    setInstanceFileContents(null);
    setPrismModUpdates(new Set());
    setCheckingPrismModUpdates(false);
    setModpackVersions([]);
    setSelectedModpackVersionId("");
    setModpackVersionsLoading(false);
    setModpackUpdating(false);
  }, [game?.id]);

  const handleRpcKamiOptionChange = async (option: GameDiscordRpcKamiOption, value: string) => {
    if (savingRpcKamiOption) return;
    setSavingRpcKamiOption(true);
    try {
      await onRpcKamiOptionChange(option, value);
    } finally {
      setSavingRpcKamiOption(false);
    }
  };

  const handleRpcModeChange = async (mode: GameDiscordRpcMode) => {
    if (rpcModeSaveRef.current || mode === rpcMode) return;
    rpcModeSaveRef.current = true;
    setSavingRpcMode(true);
    try {
      await onRpcModeChange(mode);
    } finally {
      rpcModeSaveRef.current = false;
      setSavingRpcMode(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setDetails(null);
    setPrismDetails(null);
    setAchievements(null);
    setAchFilter("all");
    setShowAllAch(false);

    if (!game || !game.appid) {
      setLoading(false);
      return;
    }

    setLoading(true);
    const detailsPromise = loadGameDetails(game, game.appid);
    const cachedPrism = game.source === "prism" ? readPrismModsCache(game.id) : null;
    const cacheIsFresh = !!cachedPrism && Date.now() - cachedPrism.savedAt < PRISM_MODS_CACHE_TTL;
    if (cachedPrism && !cancelled) setPrismDetails(cachedPrism.details);
    const prismPromise = game.source === "prism"
      ? cacheIsFresh
        ? Promise.resolve(cachedPrism!.details)
        : api.getPrismInstanceDetails(game.id).then((details) => {
            if (details) rememberPrismMods(game.id, details);
            return details;
          }).catch(() => cachedPrism?.details ?? null)
      : Promise.resolve(null);
    const achPromise =
      game.source === "steam"
        ? api.getGameAchievements(game.appid)
        : Promise.resolve(null);

    void Promise.all([detailsPromise, achPromise, prismPromise])
      .then(([det, ach, prism]) => {
        if (!cancelled) {
          // The description comes from the launcher / the store; keep the last one received so it stays available offline.
          const remembered = rememberDetails(game.appid ?? "", det);
          setDetails(remembered);
          setPrismDetails(prism);
          setAchievements(ach);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [game?.id, game?.appid, game?.source, epicMetadataVersion]);

  useEffect(() => {
    if (!game || game.source !== "prism") {
      setHomePrismResourcePacks([]);
      setHomePrismShaderPacks([]);
      return;
    }
    const gameId = game.id;
    setHomePrismResourcePacks([]);
    setHomePrismShaderPacks([]);
    let active = true;
    const loadAssets = async (
      section: "resourcepacks" | "shaderpacks",
      setter: (assets: PrismInstanceAsset[]) => void
    ) => {
      const cached = readPrismAssetsCache(gameId, section);
      if (cached && active) setter(cached.assets);
      if (!cached || Date.now() - cached.savedAt >= PRISM_ASSETS_CACHE_TTL) {
        try {
          const assets = await api.getPrismInstanceAssetMetadata(gameId, section);
          if (!active) return;
          rememberPrismAssets(gameId, section, assets);
          setter(assets);
        } catch {
          // Keep the last cached preview available when metadata lookup is offline.
        }
      }
    };
    void Promise.all([
      loadAssets("resourcepacks", setHomePrismResourcePacks),
      loadAssets("shaderpacks", setHomePrismShaderPacks),
    ]);
    return () => { active = false; };
  }, [game?.id, game?.source]);

  // Starting playtime typed by hand (hours + minutes), reset whenever the game or the saved value changes.
  const [offsetHours, setOffsetHours] = useState("");
  const [offsetMins, setOffsetMins] = useState("");
  useEffect(() => {
    setOffsetHours(playtimeOffsetMinutes > 0 ? String(Math.floor(playtimeOffsetMinutes / 60)) : "");
    setOffsetMins(playtimeOffsetMinutes > 0 ? String(playtimeOffsetMinutes % 60) : "");
  }, [game?.id, playtimeOffsetMinutes]);

  useEffect(() => {
    if (!instanceManagerOpen || instanceManagerTab !== "logs" || !game || game.source !== "prism") return;
    const gameId = game.id;
    let active = true;
    const pollConsole = async () => {
      try {
        const next = await api.getPrismInstanceConsoleLog(gameId);
        if (!active) return;
        const previousLength = consoleOffsetRef.current;
        if (next.length >= previousLength) {
          const appended = next.slice(previousLength);
          if (appended) setConsoleLog((current) => current + appended);
        } else {
          // The game rotated or truncated latest.log.
          setConsoleLog(next);
        }
        consoleOffsetRef.current = next.length;
      } catch (error) {
        if (active) setConsoleFeedback(String(error));
      }
    };
    void pollConsole();
    const interval = window.setInterval(() => void pollConsole(), 1500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [instanceManagerOpen, instanceManagerTab, game?.id, game?.source]);

  useEffect(() => {
    if (!consoleFollow || !instanceManagerOpen || instanceManagerTab !== "logs") return;
    const pane = consolePaneRef.current;
    if (pane) pane.scrollTop = pane.scrollHeight;
  }, [consoleLog, consoleFind, consoleFollow, instanceManagerOpen, instanceManagerTab]);

  useEffect(() => {
    const managedPack = prismDetails?.modpack;
    if (!instanceManagerOpen || !game || !managedPack || managedPack.pack_type.toLowerCase() !== "modrinth" || !managedPack.project_id) {
      setModpackVersions([]);
      setSelectedModpackVersionId("");
      setModpackVersionsLoading(false);
      return;
    }
    let active = true;
    setModpackVersionsLoading(true);
    api.getPrismInstanceModpackVersions(game.id)
      .then((versions) => {
        if (!active) return;
        setModpackVersions(versions);
        setSelectedModpackVersionId((current) => {
          if (current && versions.some((version) => version.id === current)) return current;
          // Default to the newest published release so an available update is visible immediately.
          return versions[0]?.id ?? managedPack.version_id ?? "";
        });
      })
      .catch((error) => {
        if (active) setInstanceFileError(String(error));
      })
      .finally(() => {
        if (active) setModpackVersionsLoading(false);
      });
    return () => { active = false; };
  }, [instanceManagerOpen, game?.id, prismDetails?.modpack?.pack_type, prismDetails?.modpack?.project_id, prismDetails?.modpack?.version_id]);

  if (!game) {
    return null;
  }

  const readPrismOption = (key: string, fallback: string) => {
    const line = instanceOptions.split(/\r?\n/).find((item) => item.startsWith(key + ":"));
    return line === undefined ? fallback : line.slice(key.length + 1);
  };

  const updatePrismOption = (key: string, value: string) => {
    const lines = instanceOptions.split(/\r?\n/);
    const index = lines.findIndex((line) => line.startsWith(key + ":"));
    if (index >= 0) lines[index] = key + ":" + value;
    else lines.push(key + ":" + value);
    setInstanceOptions(lines.filter((line, lineIndex) => line.length > 0 || lineIndex < lines.length - 1).join("\n"));
  };

  const filteredPrismMods = (prismDetails?.mods ?? []).filter((mod) => {
    const query = modsSearch.trim().toLocaleLowerCase();
    return !query || [mod.title, mod.file_name, mod.description ?? "", mod.version ?? ""].join(" ").toLocaleLowerCase().includes(query);
  });
  const filteredDisabledPrismMods = instanceFiles.filter((file) => {
    const query = modsSearch.trim().toLocaleLowerCase();
    return file.toLowerCase().endsWith(".jar.disabled") && (!query || file.toLocaleLowerCase().includes(query));
  });
  const assetSearch = (instanceManagerTab === "resourcepacks" ? resourcePacksSearch : shaderPacksSearch).trim().toLocaleLowerCase();
  const filteredPrismAssets = instanceAssets.filter((asset) =>
    !assetSearch || [asset.title, asset.file_name, asset.description ?? "", asset.version ?? ""].join(" ").toLocaleLowerCase().includes(assetSearch)
  );

  const detectPrismModUpdates = async (mods: PrismInstalledMod[], isManagedPack = !!prismDetails?.modpack) => {
    if (isManagedPack || !mods.some((mod) => mod.project_id && mod.version)) {
      setPrismModUpdates(new Set());
      setCheckingPrismModUpdates(false);
      return;
    }
    setCheckingPrismModUpdates(true);
    try {
      const fileNames = await api.getPrismInstanceModUpdates(game.id, mods);
      setPrismModUpdates(new Set(fileNames));
    } catch {
      // If Modrinth cannot be reached, do not show an update action we cannot confirm.
      setPrismModUpdates(new Set());
    } finally {
      setCheckingPrismModUpdates(false);
    }
  };

  const openPrismInstanceManager = async (tab: "mods" | "resourcepacks" | "shaderpacks") => {
    setInstanceManagerOpen(true);
    setInstanceManagerTab(tab);
    setInstanceFileContents(null);
    setInstanceAssets([]);
    setInstanceFileError(null);
    setInstanceFilesLoading(true);
    setModrinthResults([]);
    setModrinthQuery("");
    setShowModrinthAdd(false);
    setModsSearch("");
    setResourcePacksSearch("");
    setShaderPacksSearch("");
    setConsoleLog("");
    setConsoleFind("");
    setConsoleFeedback("");
    consoleOffsetRef.current = 0;
    try {
      if (tab === "mods") {
        const cached = readPrismModsCache(game.id);
        if (cached) setPrismDetails(cached.details);
        let modsForUpdateCheck = cached?.details.mods ?? [];
        let isManagedPackForUpdateCheck = !!cached?.details.modpack;
        if (!cached || Date.now() - cached.savedAt >= PRISM_MODS_CACHE_TTL) {
          const fresh = await api.getPrismInstanceDetails(game.id);
          if (fresh) {
            rememberPrismMods(game.id, fresh);
            setPrismDetails(fresh);
            modsForUpdateCheck = fresh.mods;
            isManagedPackForUpdateCheck = !!fresh.modpack;
          } else if (!cached) {
            throw new Error(pick("Impossible de lire la liste des mods.", "Unable to load the mod list."));
          }
        }
        void detectPrismModUpdates(modsForUpdateCheck, isManagedPackForUpdateCheck);
        setInstanceFiles(await api.getPrismInstanceFiles(game.id, "mods"));
      } else {
        const cached = readPrismAssetsCache(game.id, tab);
        if (cached) setInstanceAssets(cached.assets);
        if (!cached || Date.now() - cached.savedAt >= PRISM_ASSETS_CACHE_TTL) {
          const assets = await api.getPrismInstanceAssetMetadata(game.id, tab);
          rememberPrismAssets(game.id, tab, assets);
          setInstanceAssets(assets);
          if (tab === "resourcepacks") setHomePrismResourcePacks(assets);
          else setHomePrismShaderPacks(assets);
        }
        setInstanceFiles([]);
      }
    } catch (error) {
      setInstanceFileError(String(error));
    } finally {
      setInstanceFilesLoading(false);
    }
  };

  const refreshPrismManagerSection = async () => {
    if (instanceManagerTab === "mods") {
      const [fresh, files] = await Promise.all([
        api.getPrismInstanceDetails(game.id),
        api.getPrismInstanceFiles(game.id, "mods"),
      ]);
      if (!fresh) throw new Error(pick("Impossible de lire la liste des mods.", "Unable to load the mod list."));
      rememberPrismMods(game.id, fresh);
      setPrismDetails(fresh);
      void detectPrismModUpdates(fresh.mods, !!fresh.modpack);
      setInstanceFiles(files);
      setInstanceAssets([]);
    } else if (instanceManagerTab === "resourcepacks" || instanceManagerTab === "shaderpacks") {
      const assets = await api.getPrismInstanceAssetMetadata(game.id, instanceManagerTab);
      rememberPrismAssets(game.id, instanceManagerTab, assets);
      setInstanceAssets(assets);
      if (instanceManagerTab === "resourcepacks") setHomePrismResourcePacks(assets);
      else setHomePrismShaderPacks(assets);
      setInstanceFiles([]);
    } else if (instanceManagerTab === "screenshots") {
      const [files, paths] = await Promise.all([
        api.getPrismInstanceFiles(game.id, "screenshots"),
        api.getPrismInstanceScreenshotPaths(game.id),
      ]);
      setInstanceFiles(files);
      setInstanceScreenshotPaths(paths);
      setInstanceAssets([]);
    } else if (instanceManagerTab === "servers") {
      setInstanceServers(await api.getPrismInstanceServers(game.id));
      setInstanceFiles([]);
      setInstanceAssets([]);
    } else if (instanceManagerTab === "settings") {
      const [options, config, files] = await Promise.all([
        api.readPrismInstanceOptions(game.id),
        api.readPrismInstanceConfig(game.id),
        api.getPrismInstanceFiles(game.id, "settings"),
      ]);
      setInstanceOptions(options);
      setInstanceConfig(config);
      setInstanceFiles(files);
    } else {
      setInstanceFiles(await api.getPrismInstanceFiles(game.id, instanceManagerTab));
      setInstanceAssets([]);
    }
  };

  const handlePrismModpackUpdate = async () => {
    const selected = modpackVersions.find((version) => version.id === selectedModpackVersionId);
    if (!selected || modpackUpdating || selected.id === prismDetails?.modpack?.version_id) return;
    const targetMinecraft = selected.game_versions.length
      ? selected.game_versions.join(", ")
      : pick("définie dans le manifeste", "defined by the pack manifest");
    const confirmed = window.confirm(pick(
      `Remplacer le contenu géré de ce modpack par la version « ${selected.name} » ? La version de Minecraft sera définie par le manifeste (${targetMinecraft}). Une sauvegarde des fichiers locaux remplacés sera conservée.`,
      `Replace this modpack's managed files with version "${selected.name}"? Minecraft will be set by its manifest (${targetMinecraft}). A backup of replaced local files will be kept.`
    ));
    if (!confirmed) return;

    setModpackUpdating(true);
    setInstanceFileError(null);
    try {
      const result = await api.updatePrismInstanceModpack(game.id, selected.id);
      setConsoleFeedback(result);
      const [fresh, files] = await Promise.all([
        api.getPrismInstanceDetails(game.id),
        api.getPrismInstanceFiles(game.id, "mods"),
      ]);
      if (!fresh) throw new Error(pick("Modpack mis à jour, mais impossible de relire les informations de l'instance.", "Modpack updated, but instance details could not be reloaded."));
      rememberPrismMods(game.id, fresh);
      invalidatePrismAssetsCache(game.id);
      setPrismDetails(fresh);
      setInstanceAssets([]);
      setInstanceFiles(files);
      setSelectedModpackVersionId(fresh.modpack?.version_id ?? selected.id);
      setPrismModUpdates(new Set());
      setCheckingPrismModUpdates(false);
    } catch (error) {
      setInstanceFileError(String(error));
    } finally {
      setModpackUpdating(false);
    }
  };

  const handlePrismModrinthSearch = async () => {
    if (!modrinthQuery.trim()) return;
    setModrinthSearching(true);
    setInstanceFileError(null);
    try {
      setModrinthResults(await api.searchPrismModrinthProjects(game.id, instanceManagerTab, modrinthQuery.trim()));
    } catch (error) {
      setInstanceFileError(String(error));
      setModrinthResults([]);
    } finally {
      setModrinthSearching(false);
    }
  };

  const handlePrismAssetImport = async () => {
    const section = instanceManagerTab;
    const selected = await open({
      multiple: false,
      title: pick("Importer un fichier dans l'instance", "Import a file into this instance"),
      filters: [{ name: section === "mods" ? "Mods" : "Archives", extensions: section === "mods" ? ["jar"] : ["zip", "jar"] }],
    });
    if (typeof selected !== "string" || !selected) return;
    setInstanceFilesLoading(true);
    setInstanceFileError(null);
    try {
      await api.importPrismInstanceFile(game.id, section, selected);
      await refreshPrismManagerSection();
    } catch (error) {
      setInstanceFileError(String(error));
    } finally {
      setInstanceFilesLoading(false);
    }
  };

  const handlePrismWorldImport = async () => {
    const selected = await open({ directory: true, multiple: false, title: pick("Choisir le dossier du monde Minecraft", "Choose the Minecraft world folder") });
    if (typeof selected !== "string" || !selected) return;
    setInstanceFilesLoading(true);
    setInstanceFileError(null);
    try {
      await api.importPrismInstanceWorld(game.id, selected);
      await refreshPrismManagerSection();
    } catch (error) {
      setInstanceFileError(String(error));
    } finally {
      setInstanceFilesLoading(false);
    }
  };

  const handlePrismServerSave = async (servers: PrismServerEntry[]) => {
    setSavingServers(true);
    setInstanceFileError(null);
    try {
      await api.savePrismInstanceServers(game.id, servers);
      setInstanceServers(await api.getPrismInstanceServers(game.id));
    } catch (error) {
      setInstanceFileError(String(error));
    } finally {
      setSavingServers(false);
    }
  };

  const handleBrowseWallpaper = async () => {
    const selected = await open({
      multiple: false,
      title: pick("Choisir un fond d'écran personnalisé", "Choose a custom wallpaper", "Elegir un fondo personalizado", "Eigenes Hintergrundbild wählen"),
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
    });
    if (typeof selected === "string" && selected) await applyAddedWallpaper(selected, "local");
  };

  const handleBrowseArt = async (kind: GameArtKind) => {
    const selected = await open({
      multiple: false,
      title: pick("Choisir une image personnalisée", "Choose a custom image", "Elegir una imagen personalizada", "Eigenes Bild wählen"),
      filters: [{ name: "Images", extensions: kind === "cover" ? ["png", "jpg", "jpeg", "webp"] : ["png", "jpg", "jpeg", "webp", "svg"] }],
    });
    if (typeof selected === "string" && selected) await applyArt(kind, selected);
  };

  // The three pictures a game can have, each with its own preview shape.
  const artRows: { kind: GameArtKind; title: string; hint: string; src: string }[] = [
    {
      kind: "cover",
      title: pick("Jaquette", "Cover art", "Carátula", "Cover"),
      hint: pick("L'affiche du jeu dans la bibliothèque et la recherche.", "The game's poster in the library and search.", "El póster del juego en la biblioteca y la búsqueda.", "Das Poster des Spiels in Bibliothek und Suche."),
      src: game.cover_url || game.icon_url,
    },
    {
      kind: "logo",
      title: pick("Logo du jeu", "Game logo", "Logo del juego", "Spiel-Logo"),
      hint: pick("Le logo transparent affiché par-dessus le fond d'écran, sur l'accueil.", "The transparent logo drawn over the wallpaper on the home page.", "El logo transparente sobre el fondo de la pantalla de inicio.", "Das transparente Logo über dem Hintergrund auf der Startseite."),
      src: game.logo_url,
    },
    {
      kind: "icon",
      title: pick("Icône du jeu", "Game icon", "Icono del juego", "Spiel-Symbol"),
      hint: pick("La petite photo de profil du jeu : dock, statistiques, activité.", "The game's small profile picture: docks, statistics, activity.", "La pequeña foto de perfil del juego: docks, estadísticas, actividad.", "Das kleine Profilbild des Spiels: Docks, Statistiken, Aktivität."),
      src: game.icon_url || game.cover_url,
    },
  ];

  // EGData only knows Epic games, by their Epic id.
  const epicLaunchId = game.source === "epic" ? game.appid : null;
  const screenshots = details?.screenshots ?? [];
  // When a custom wallpaper is set, the app replaces game.hero_url with it. Remember the
  // original one so it stays available in the list of wallpapers.
  const originalHeroKey = "game-launcher.original-heroes";
  let originalHero = game.hero_url;
  try {
    const cache = JSON.parse(window.localStorage.getItem(originalHeroKey) ?? "{}") as Record<string, string>;
    if (!customHeroUrl && game.hero_url) {
      if (cache[game.id] !== game.hero_url) window.localStorage.setItem(originalHeroKey, JSON.stringify({ ...cache, [game.id]: game.hero_url }));
    } else if (customHeroUrl) {
      originalHero = cache[game.id] ?? (game.source === "steam" && game.appid ? `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${game.appid}/library_hero.jpg` : "");
    }
  } catch {
    // Storage unavailable: fall back to the current hero only.
  }
  const wallpaperOptions = Array.from(new Set([originalHero, game.hero_url, ...(addedWallpapers[game.id] ?? []), ...screenshots, customHeroUrl ?? ""].filter(Boolean)));
  // Sets a wallpaper chosen by the user (also joins the shuffle when it is on) and remembers it for this game.
  const applyAddedWallpaper = async (url: string, source: WallpaperSource) => {
    setWallpaperSources({ ...wallpaperSources, [url]: source });
    const known = addedWallpapers[game.id] ?? [];
    if (!known.includes(url)) setAddedWallpapers({ ...addedWallpapers, [game.id]: [...known, url] });
    await onSetCustomHero(game.id, url);
    if (shuffleEnabled && !shuffleImages.includes(url)) await onUpdateShuffleImages(game.id, [...shuffleImages, url]);
  };
  const customSearchName = searchNames[game.id];
  const searchName = customSearchName || game.name;
  const renameSearch = (name: string | null) => {
    const rest = { ...searchNames };
    if (name) rest[game.id] = name;
    else delete rest[game.id];
    setSearchNames(rest);
  };
  const isOriginalWallpaper = (url: string) => url === originalHero || (!customHeroUrl && url === game.hero_url);
  const isAddedWallpaper = (url: string) => !isOriginalWallpaper(url) && ((addedWallpapers[game.id] ?? []).includes(url) || url === customHeroUrl);
  const wallpaperLabel = (url: string) => {
    if (isOriginalWallpaper(url)) return pick("Fond d'écran d'origine", "Original wallpaper");
    if (screenshots.includes(url) && !isAddedWallpaper(url)) return pick("Capture d'écran du jeu", "Game screenshot");
    switch (wallpaperSources[url]) {
      case "link": return pick("Fond d'écran ajouté depuis un lien", "Wallpaper added from a link");
      case "local": return pick("Fond d'écran ajouté depuis une image locale", "Wallpaper added from a local image");
      case "sgdb": return pick("Fond d'écran ajouté depuis la galerie SteamGridDB", "Wallpaper added from the SteamGridDB gallery");
      case "igdb": return pick("Fond d'écran ajouté depuis la galerie IGDB", "Wallpaper added from the IGDB gallery");
      case "egdata": return pick("Fond d'écran ajouté depuis la galerie EGData", "Wallpaper added from the EGData gallery");
      default: return pick("Fond d'écran ajouté", "Added wallpaper");
    }
  };
  // The wallpaper the launcher shows right now; its framing is stored under this address.
  const currentWallpaperSrc = resolveImageSrc(customHeroUrl ?? game.hero_url);
  const isWallpaperSelected = (url: string) =>
    shuffleEnabled ? shuffleImages.includes(url) : resolveImageSrc(customHeroUrl ?? game.hero_url) === resolveImageSrc(url);
  const chooseWallpaper = (url: string) => (shuffleEnabled ? toggleShuffleImage(url) : void onSetCustomHero(game.id, url));
  const removeAddedWallpaper = async (url: string) => {
    setAddedWallpapers({ ...addedWallpapers, [game.id]: (addedWallpapers[game.id] ?? []).filter((known) => known !== url) });
    if (customHeroUrl === url) await onSetCustomHero(game.id, "");
    if (shuffleImages.includes(url)) await onUpdateShuffleImages(game.id, shuffleImages.filter((image) => image !== url));
  };
  const artEntry = (kind: GameArtKind) => addedArt[`${game.id}:${kind}`] ?? { items: [], active: "" };
  const writeArtEntry = (kind: GameArtKind, entry: { items: string[]; active: string }) => setAddedArt({ ...addedArt, [`${game.id}:${kind}`]: entry });
  // Applies a picture chosen by the user (local file, link or gallery) and keeps it in the "Mes ajouts" list.
  const applyArt = async (kind: GameArtKind, url: string) => {
    const entry = artEntry(kind);
    writeArtEntry(kind, { items: entry.items.includes(url) ? entry.items : [...entry.items, url], active: url });
    await onSetCustomArt(game.id, kind, url);
  };
  const resetArt = async (kind: GameArtKind) => {
    if (kind === "icon") iconStyle.clear(game.id);
    writeArtEntry(kind, { ...artEntry(kind), active: "" });
    await onSetCustomArt(game.id, kind, "");
  };
  const removeAddedArt = async (kind: GameArtKind, url: string) => {
    const entry = artEntry(kind);
    const wasActive = entry.active === url;
    writeArtEntry(kind, { items: entry.items.filter((known) => known !== url), active: wasActive ? "" : entry.active });
    if (wasActive && customArt[kind]) await onSetCustomArt(game.id, kind, "");
  };
  const shuffleEnabled = shuffleImages.length > 0;
  const toggleShuffleImage = (imageUrl: string) => {
    const next = shuffleImages.includes(imageUrl) ? shuffleImages.filter((url) => url !== imageUrl) : [...shuffleImages, imageUrl];
    void onUpdateShuffleImages(game.id, next);
  };
  const real14DaysMins = Math.max(
    game.playtime_2weeks_minutes || 0,
    sumDaysInWindow(gameDailyMinutes, 14)
  );

  return (
    <section
      aria-label={`${pick("Fiche de", "Details for", "Ficha de", "Details zu")} ${game.name}`}
      className={`relative z-10 w-full min-h-screen bg-black/75 backdrop-blur-2xl border-t border-white/10 pl-28 pt-16 pb-24 ${
        hasFriendsDock ? "pr-28" : "pr-24"
      }`}
    >
      <div className="max-w-6xl mx-auto flex flex-col gap-8">
        {/* Top Row: Title, Genres, Metacritic, Open Folder */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-2xl font-bold tracking-tight text-white">
                {game.name}
              </h2>
              {details?.metacritic_score !== null &&
                details?.metacritic_score !== undefined && (
                  <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-white/85 text-xs font-semibold tabular-nums">
                    Metacritic {details.metacritic_score}
                  </span>
                )}
            </div>

            {details && details.genres.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {details.genres.map((genre) => (
                  <span
                    key={genre}
                    className="px-3 py-0.5 rounded-full bg-white/[0.07] text-[11px] font-medium text-white/75"
                  >
                    {genre}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {epicLaunchId && (
              <button
                type="button"
                disabled={refreshingMetadata}
                onClick={() => {
                  setRefreshingMetadata(true);
                  void onRefreshEpicMetadata(game).finally(() => setRefreshingMetadata(false));
                }}
                title={pick("Redemander à EGData et IGDB le nom, la description et les images de ce jeu", "Ask EGData and IGDB again for this game's name, description and pictures")}
                className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/[0.15] disabled:cursor-wait disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingMetadata ? "animate-spin" : ""}`} />
                <span>{refreshingMetadata ? pick("Actualisation…", "Refreshing…") : pick("Actualiser les métadonnées", "Refresh metadata")}</span>
              </button>
            )}
            <button
              onClick={() => void onOpenFolder(game)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white transition shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>{pick("Ouvrir le dossier", "Open folder", "Abrir carpeta", "Ordner öffnen")}</span>
            </button>
          </div>
        </div>

        {/* Synopsis + Metadata Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-2xl bg-white/[0.04] p-5 flex flex-col justify-between gap-4">
            <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
              {pick("À propos", "About", "Acerca de", "Info")}
            </div>
            {loading ? (
              <div className="flex flex-col gap-2 animate-pulse">
                <div className="h-3 w-full rounded-full bg-white/10" />
                <div className="h-3 w-5/6 rounded-full bg-white/10" />
                <div className="h-3 w-2/3 rounded-full bg-white/10" />
              </div>
            ) : details?.short_description ? (
              <p className="text-sm text-white/80 leading-relaxed">
                {details.short_description}
              </p>
            ) : (
              <p className="text-sm text-white/55 leading-relaxed">
                {game.source === "local"
                  ? pick(
                      `Exécutable local situé dans ${game.exe_path ?? "votre disque"}.`,
                      `Local executable located at ${game.exe_path ?? "your disk"}.`,
                      `Ejecutable local ubicado en ${game.exe_path ?? "tu disco"}.`,
                      `Lokale Datei unter ${game.exe_path ?? "deinem Laufwerk"}.`
                    )
                  : pick(
                      `Description ${PLATFORM_LABELS[game.source] ?? game.source} indisponible hors ligne.`,
                      `${PLATFORM_LABELS[game.source] ?? game.source} description unavailable offline.`,
                      `Descripción de ${PLATFORM_LABELS[game.source] ?? game.source} no disponible sin conexión.`,
                      `${PLATFORM_LABELS[game.source] ?? game.source}-Beschreibung offline nicht verfügbar.`
                    )}
              </p>
            )}
          </div>

          <div className="lg:col-span-5 rounded-2xl bg-white/[0.04] p-5 grid grid-cols-2 gap-4">
            <div>
              <div className="text-[11px] text-white/45">{pick("Développeur", "Developer", "Desarrollador", "Entwickler")}</div>
              <div className="text-xs font-semibold text-white mt-0.5 truncate">
                {details?.developers.join(", ") ||
                  (game.source === "local"
                    ? "Local"
                    : game.source !== "steam"
                      ? PLATFORM_LABELS[game.source] ?? game.source
                      : "—")}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-white/45">{pick("Éditeur", "Publisher", "Editor", "Publisher")}</div>
              <div className="text-xs font-semibold text-white mt-0.5 truncate">
                {details?.publishers.join(", ") || "—"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-white/45">{pick("Temps de jeu total", "Total playtime", "Tiempo de juego total", "Gesamtspielzeit")}</div>
              <div className="text-xs font-semibold text-white mt-0.5">
                {game.source === "local" && game.playtime_minutes === 0
                  ? "Local"
                  : formatPlaytime(game.playtime_minutes)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-white/45">{pick("14 derniers jours", "Last 14 days", "Últimos 14 días", "Letzte 14 Tage")}</div>
              <div className="text-xs font-semibold text-white mt-0.5">
                {game.source !== "local"
                  ? formatMinutesShort(real14DaysMins)
                  : real14DaysMins > 0
                    ? formatMinutesShort(real14DaysMins)
                    : "—"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-white/45">{pick("Dernière session", "Last session", "Última sesión", "Letzte Sitzung")}</div>
              <div className="text-xs font-semibold text-white mt-0.5">
                {formatLastPlayed(game.last_played)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-white/45">{pick("Sortie", "Release", "Lanzamiento", "Erscheinung")}</div>
              <div className="text-xs font-semibold text-white mt-0.5 truncate">
                {details?.release_date || "—"}
              </div>
            </div>
          </div>
        </div>

        {/* Prism instance manager */}
        {game.source === "prism" && (
          <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-white/65" />
                <h3 className="text-sm font-semibold text-white">{pick("Gestion de l'instance", "Instance management", "Gestión de instancia", "Instanzverwaltung")}</h3>
              </div>
              <button type="button" onClick={() => void openPrismInstanceManager("mods")} className="inline-flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-zinc-200">
                <SettingsIcon className="h-3.5 w-3.5" /> {pick("Ouvrir la gestion", "Open manager", "Abrir gestión", "Verwaltung öffnen")}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {([
                ["mods", "Mods", Package],
                ["resourcepacks", "Resource Packs", Boxes],
                ["shaderpacks", "Shader Packs", Sparkles],
                ["worlds", "Worlds", BookOpen],
                ["servers", "Servers", Server],
                ["screenshots", "Screenshots", ScreenshotIcon],
                ["notes", "Notes", FileText],
                ["settings", "Settings", SettingsIcon],
                ["logs", "Other Logs", Terminal],
              ] as const).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={async () => {
                    await openPrismInstanceManager("mods");
                    if (id !== "mods") {
                      document.querySelector<HTMLButtonElement>(`[data-instance-tab="${id}"]`)?.click();
                    }
                  }}
                  className="flex min-h-[60px] flex-col items-center justify-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.025] px-1.5 py-2 text-center text-white/80 transition hover:border-white/15 hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70"
                >
                  <Icon className="h-5 w-5" />
                  <span className="text-[10px] font-medium sm:text-[11px]">{label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {instanceManagerOpen && game.source === "prism" && createPortal((
          <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) { setInstanceManagerOpen(false); setInstanceFileContents(null); } }}>
            <section role="dialog" aria-modal="true" aria-label={pick("Gestion de l'instance", "Instance management")} className="gl-nav-glass flex max-h-[90vh] h-[min(82vh,760px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 shadow-2xl">
              <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-4">
                <div>
                  <div className="text-sm font-semibold text-white">{pick("Gestion de l'instance", "Instance management", "Gestión de instancia", "Instanzverwaltung")}</div>
                  <div className="text-[11px] text-white/45">{game.name} · {prismDetails?.minecraft_version ?? "Minecraft"}</div>
                  {prismDetails?.modpack && (
                    <div className="mt-1 flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-[10px]">
                        <span className="rounded-md border border-violet-300/20 bg-violet-300/10 px-2 py-0.5 font-semibold text-violet-200">Modpack</span>
                        <span className="font-medium text-white/80">{prismDetails.modpack.name}</span>
                        <span className="text-white/40">· {prismDetails.modpack.pack_type === "flame" || prismDetails.modpack.pack_type === "curseforge" ? "CurseForge" : prismDetails.modpack.pack_type === "modrinth" ? "Modrinth" : prismDetails.modpack.pack_type}</span>
                        {prismDetails.modpack.version_name && <span className="text-white/45">· {prismDetails.modpack.version_name}</span>}
                        {prismDetails.modpack.url && <a href={prismDetails.modpack.url} target="_blank" rel="noreferrer" className="text-blue-300 hover:text-blue-200">Page du modpack ↗</a>}
                      </div>
                      {prismDetails.modpack.pack_type.toLowerCase() === "modrinth" && prismDetails.modpack.project_id ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={selectedModpackVersionId}
                            onChange={(event) => setSelectedModpackVersionId(event.target.value)}
                            disabled={modpackVersionsLoading || modpackUpdating || modpackVersions.length === 0}
                            aria-label={pick("Version du modpack", "Modpack version")}
                            className="min-w-[220px] flex-1 rounded-lg border border-white/10 bg-[#202020] px-3 py-2 text-[11px] text-white outline-none disabled:opacity-50"
                          >
                            {modpackVersions.length === 0 && <option value="">{modpackVersionsLoading ? pick("Chargement des versions…", "Loading versions…") : pick("Aucune version disponible", "No versions available")}</option>}
                            {modpackVersions.map((version) => (
                              <option key={version.id} value={version.id}>
                                {version.version_number} · {version.name}{version.game_versions.length ? " · MC " + version.game_versions.join(", ") : ""}{version.id === prismDetails.modpack?.version_id ? pick(" · installée", " · installed") : ""}
                              </option>
                            ))}
                          </select>
                          {selectedModpackVersionId !== prismDetails.modpack.version_id && selectedModpackVersionId && (
                            <button
                              type="button"
                              onClick={() => void handlePrismModpackUpdate()}
                              disabled={modpackUpdating || modpackVersionsLoading}
                              className="rounded-lg bg-blue-500 px-3 py-2 text-[11px] font-semibold text-white hover:bg-blue-400 disabled:opacity-50"
                            >
                              {modpackUpdating ? pick("Mise à jour du modpack…", "Updating modpack…") : pick("Mettre à jour le modpack", "Update modpack")}
                            </button>
                          )}
                          {modpackVersionsLoading && <span className="text-[10px] text-white/40">{pick("Recherche des versions…", "Checking versions…")}</span>}
                        </div>
                      ) : (
                        <p className="text-[10px] text-amber-200/65">
                          {prismDetails.modpack.pack_type.toLowerCase() === "modrinth"
                            ? pick("Ce modpack n'est pas lié à un projet Modrinth : le changement de version n'est pas disponible.", "This pack is not linked to a Modrinth project, so version switching is unavailable.")
                            : prismDetails.modpack.pack_type.toLowerCase() === "flame" || prismDetails.modpack.pack_type.toLowerCase() === "curseforge"
                              ? pick("Mises à jour globales des modpacks CurseForge non disponibles actuellement.", "Full CurseForge modpack updates are not available yet.")
                              : pick("La plateforme de ce modpack n'est pas prise en charge pour les mises à jour globales.", "This modpack platform is not supported for full updates.")}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <button type="button" onClick={() => { setInstanceManagerOpen(false); setInstanceFileContents(null); }} aria-label={pick("Fermer", "Close", "Cerrar", "Schließen")} className="rounded-lg p-2 text-white/60 hover:bg-white/10 hover:text-white"><CloseIcon className="h-4 w-4" /></button>
              </div>
              <div className="flex min-h-0 flex-1 bg-white/[0.015]">
                <nav className="w-48 shrink-0 overflow-y-auto border-r border-white/10 bg-black/10 p-2">
                  {([
                    ["mods", "Mods", Package],
                    ["resourcepacks", "Resource Packs", Boxes],
                    ["shaderpacks", "Shader Packs", Sparkles],
                    ["worlds", "Worlds", BookOpen],
                    ["servers", "Servers", Server],
                    ["screenshots", "Screenshots", ScreenshotIcon],
                    ["notes", "Notes", FileText],
                    ["settings", "Settings", SettingsIcon],
                    ["logs", "Console", Terminal],
                  ] as const).map(([id,label,Icon]) => (
                    <button key={id} data-instance-tab={id} type="button" onClick={async () => {
                      setInstanceManagerTab(id); setInstanceFileContents(null); setInstanceFileError(null); setInstanceFilesLoading(true); setModrinthResults([]); setModrinthQuery(""); setShowModrinthAdd(false);
                      try {
                        if (id === "mods") {
                          const cached = readPrismModsCache(game.id);
                          if (cached) setPrismDetails(cached.details);
                          let modsForUpdateCheck = cached?.details.mods ?? [];
                          let isManagedPackForUpdateCheck = !!cached?.details.modpack;
                          if (!cached || Date.now() - cached.savedAt >= PRISM_MODS_CACHE_TTL) {
                            const fresh = await api.getPrismInstanceDetails(game.id);
                            if (fresh) {
                              rememberPrismMods(game.id, fresh);
                              setPrismDetails(fresh);
                              modsForUpdateCheck = fresh.mods;
                              isManagedPackForUpdateCheck = !!fresh.modpack;
                            } else if (!cached) {
                              throw new Error(pick("Impossible de lire la liste des mods.", "Unable to load the mod list."));
                            }
                          }
                          void detectPrismModUpdates(modsForUpdateCheck, isManagedPackForUpdateCheck);
                          setInstanceFiles(await api.getPrismInstanceFiles(game.id, "mods")); setInstanceAssets([]);
                        } else if (id === "resourcepacks" || id === "shaderpacks") {
                          const cached = readPrismAssetsCache(game.id, id);
                          if (cached) setInstanceAssets(cached.assets);
                          if (!cached || Date.now() - cached.savedAt >= PRISM_ASSETS_CACHE_TTL) {
                            const assets = await api.getPrismInstanceAssetMetadata(game.id, id);
                            rememberPrismAssets(game.id, id, assets);
                            setInstanceAssets(assets);
                            if (id === "resourcepacks") setHomePrismResourcePacks(assets);
                            else setHomePrismShaderPacks(assets);
                          }
                          setInstanceFiles([]);
                        } else if (id === "screenshots") {
                          setInstanceAssets([]);
                          const [files, paths] = await Promise.all([
                            api.getPrismInstanceFiles(game.id, "screenshots"),
                            api.getPrismInstanceScreenshotPaths(game.id),
                          ]);
                          setInstanceFiles(files);
                          setInstanceScreenshotPaths(paths);
                        } else if (id === "servers") {
                          setInstanceAssets([]); setInstanceFiles([]);
                          setInstanceServers(await api.getPrismInstanceServers(game.id));
                        } else if (id === "settings") {
                          setInstanceAssets([]);
                          const [options, config, files] = await Promise.all([
                            api.readPrismInstanceOptions(game.id),
                            api.readPrismInstanceConfig(game.id),
                            api.getPrismInstanceFiles(game.id, id),
                          ]);
                          setInstanceOptions(options); setInstanceConfig(config); setInstanceFiles(files);
                        } else {
                          setInstanceAssets([]);
                          setInstanceFiles(await api.getPrismInstanceFiles(game.id, id));
                        }
                      } catch(error) { setInstanceFileError(String(error)); }
                      finally { setInstanceFilesLoading(false); }
                    }} className={`mb-1 flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs backdrop-blur-md transition ${instanceManagerTab===id ? "border-blue-300/30 bg-blue-500/25 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]" : "border-transparent bg-white/[0.025] text-white/65 hover:border-white/10 hover:bg-white/[0.08] hover:text-white"}`}>
                      <Icon className="h-4 w-4 shrink-0" />{label}
                    </button>
                  ))}
                </nav>
                <div className="flex min-w-0 flex-1 flex-col p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <h4 className="text-base font-semibold text-white">{({
                      mods:"Mods", resourcepacks:"Resource Packs", shaderpacks:"Shader Packs", worlds:"Worlds", servers:"Servers", screenshots:"Screenshots", notes:"Notes", settings:"Settings", logs:"Console"
                    } as Record<string,string>)[instanceManagerTab]}</h4>
                    <div className="flex gap-2">
                      <button type="button" disabled={instanceFilesLoading} onClick={async () => {
                        setInstanceFilesLoading(true); setInstanceFileError(null); setInstanceFileContents(null);
                        try {
                          await refreshPrismManagerSection();
                        } catch(error) { setInstanceFileError(String(error)); }
                        finally { setInstanceFilesLoading(false); }
                      }} className="rounded-xl border border-white/15 bg-white/[0.035] px-3 py-2 text-xs text-white/75 backdrop-blur-md hover:bg-white/[0.09] disabled:opacity-40">
                        <RefreshCw className={`mr-1 inline h-3 w-3 ${instanceFilesLoading?"animate-spin":""}`} />{pick("Actualiser", "Refresh")}
                      </button>
                      <button type="button" onClick={() => void api.openPrismInstanceLocation(game.id,instanceManagerTab)} className="rounded-xl border border-white/15 bg-white/[0.035] px-3 py-2 text-xs text-white/75 backdrop-blur-md hover:bg-white/[0.09]">
                        <FolderOpen className="mr-1 inline h-3 w-3" />{pick("Ouvrir le dossier", "Open folder")}
                      </button>
                    </div>
                  </div>
                  {instanceFileError && <p className="mb-3 text-xs text-red-300">{instanceFileError}</p>}
                  {(instanceManagerTab === "mods" || instanceManagerTab === "resourcepacks" || instanceManagerTab === "shaderpacks") && (
                    <div className="mb-3 flex flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {instanceManagerTab === "mods" ? (
                          <input value={modsSearch} onChange={(event) => setModsSearch(event.target.value)} placeholder={pick("Rechercher dans les mods installés…", "Search installed mods…")} className="min-w-[180px] flex-1 rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-xs text-white outline-none placeholder:text-white/35 focus:border-blue-400/60" />
                        ) : instanceManagerTab === "resourcepacks" ? (
                          <input value={resourcePacksSearch} onChange={(event) => setResourcePacksSearch(event.target.value)} placeholder={pick("Rechercher dans les packs de ressources…", "Search resource packs…")} className="min-w-[180px] flex-1 rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-xs text-white outline-none placeholder:text-white/35 focus:border-blue-400/60" />
                        ) : (
                          <input value={shaderPacksSearch} onChange={(event) => setShaderPacksSearch(event.target.value)} placeholder={pick("Rechercher dans les shaders installés…", "Search installed shaders…")} className="min-w-[180px] flex-1 rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-xs text-white outline-none placeholder:text-white/35 focus:border-blue-400/60" />
                        )}
                        <button type="button" onClick={() => { setShowModrinthAdd((value) => !value); setModrinthResults([]); setModrinthQuery(""); }} className="rounded-lg bg-white px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-zinc-200">
                          {showModrinthAdd ? pick("Fermer", "Close") : instanceManagerTab === "mods" ? pick("Ajouter un mod", "Add a mod") : instanceManagerTab === "resourcepacks" ? pick("Ajouter un pack de ressources", "Add a resource pack") : pick("Ajouter un shader", "Add a shader")}
                        </button>
                      </div>
                      {showModrinthAdd && (
                        <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-black/25 p-3">
                          <div className="flex flex-wrap gap-2">
                            <input value={modrinthQuery} onChange={(event) => setModrinthQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void handlePrismModrinthSearch(); }} placeholder={instanceManagerTab === "mods" ? pick("Nom du mod à chercher sur Modrinth…", "Search for a mod on Modrinth…") : instanceManagerTab === "resourcepacks" ? pick("Nom du pack de ressources…", "Search for a resource pack…") : pick("Nom du shader…", "Search for a shader…")} className="min-w-[180px] flex-1 rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-xs text-white outline-none placeholder:text-white/35 focus:border-blue-400/60" />
                            <button type="button" disabled={modrinthSearching || !modrinthQuery.trim()} onClick={() => void handlePrismModrinthSearch()} className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40">{modrinthSearching ? pick("Recherche…", "Searching…") : pick("Rechercher sur Modrinth", "Search Modrinth")}</button>
                            <button type="button" disabled={instanceFilesLoading} onClick={() => void handlePrismAssetImport()} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/75 hover:bg-white/10 disabled:opacity-40">{pick("Importer depuis le Mac", "Import from computer")}</button>
                          </div>
                          {modrinthResults.length > 0 && (
                            <div className="max-h-52 overflow-y-auto rounded-xl border border-white/10 bg-black/25 p-2">
                              <div className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-wide text-white/40">{pick("Résultats Modrinth", "Modrinth results")}</div>
                              <div className="flex flex-col gap-1.5">
                                {modrinthResults.map((project) => (
                                  <div key={project.project_id} className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-2 hover:bg-white/[0.05]">
                                    {project.icon_url ? <img src={project.icon_url} alt="" className="h-8 w-8 shrink-0 rounded-md object-cover" /> : <div className="h-8 w-8 shrink-0 rounded-md bg-white/10" />}
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate text-xs font-semibold text-white">{project.title}</div>
                                      <div className="text-[10px] text-white/40">{project.downloads.toLocaleString()} downloads · {project.latest_version ?? "Modrinth"}</div>
                                      {project.description && <div className="line-clamp-1 text-[10px] text-white/50">{project.description}</div>}
                                    </div>
                                    <button type="button" disabled={!!modrinthInstalling} onClick={async () => {
                                      setModrinthInstalling(project.project_id); setInstanceFileError(null);
                                      try { await api.installPrismModrinthProject(game.id, instanceManagerTab, project.project_id); await refreshPrismManagerSection(); setModrinthResults((items) => items.filter((item) => item.project_id !== project.project_id)); }
                                      catch (error) { setInstanceFileError(String(error)); }
                                      finally { setModrinthInstalling(null); }
                                    }} className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-[10px] font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-40">{modrinthInstalling === project.project_id ? pick("Installation…", "Installing…") : pick("Installer", "Install")}</button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  {instanceManagerTab === "mods" ? (
                    instanceFilesLoading ? (
                      <div className="flex flex-1 items-center justify-center text-xs text-white/45">{pick("Analyse des mods…", "Scanning mods…")}</div>
                    ) : prismDetails ? (
                      (prismDetails.mods.length + instanceFiles.filter((file) => file.toLowerCase().endsWith(".jar.disabled")).length) > 0 ? (
                        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 mod-list-scroll" style={{ scrollbarGutter: "stable" }}>
                          <div className={`mb-3 grid grid-cols-2 gap-2 ${prismDetails.modpack ? "sm:grid-cols-3" : "sm:grid-cols-4"}`}>
                            <div className="rounded-xl bg-white/[0.04] p-3"><div className="text-[10px] text-white/45">Minecraft</div><div className="mt-1 text-xs font-semibold text-white">{prismDetails.minecraft_version ?? "—"}</div></div>
                            <div className="rounded-xl bg-white/[0.04] p-3"><div className="text-[10px] text-white/45">{pick("Chargeur", "Loader")}</div><div className="mt-1 text-xs font-semibold text-white">{prismDetails.mod_loader ?? "—"}</div></div>
                            <div className="rounded-xl bg-white/[0.04] p-3"><div className="text-[10px] text-white/45">{pick("Mods actifs", "Enabled mods")}</div><div className="mt-1 text-xs font-semibold text-white">{prismDetails.mods.length}</div></div>
                            {!prismDetails.modpack && <div className="rounded-xl bg-white/[0.04] p-3"><div className="text-[10px] text-white/45">{pick("Mises à jour", "Updates")}</div><div className="mt-1 text-xs font-semibold text-white">{checkingPrismModUpdates ? "…" : prismModUpdates.size}</div></div>}
                          </div>
                          <div className="flex flex-col gap-2">
                            {filteredPrismMods.map((mod) => (
                              <div key={mod.file_name} className="flex min-w-0 items-center gap-3 rounded-xl bg-white/[0.035] px-3 py-2.5">
                                {mod.icon_url ? <img src={mod.icon_url} alt="" className="h-9 w-9 shrink-0 rounded-lg bg-white/5 object-cover" /> : <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.07]"><Package className="h-4 w-4 text-white/45" /></div>}
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-xs font-semibold text-white">{mod.title}</div>
                                  <div className="truncate text-[10px] text-white/45">{mod.version ? "v" + mod.version + " · " : ""}{mod.file_name}</div>
                                  {mod.description && <div className="mt-0.5 line-clamp-2 text-[10px] text-white/55">{mod.description}</div>}
                                </div>
                                <div className="shrink-0 text-[10px] text-white/40">{formatSize(mod.size_bytes)}</div>
                                {mod.project_url && <a href={mod.project_url} target="_blank" rel="noreferrer" className="shrink-0 text-[10px] text-white/60 hover:text-white">Modrinth ↗</a>}
                                {!prismDetails.modpack && prismModUpdates.has(mod.file_name) && <button type="button" onClick={async () => { setInstanceFileError(null); try { const result = await api.updatePrismInstanceMod(game.id, mod.file_name); setConsoleFeedback(result); await refreshPrismManagerSection(); } catch (error) { setInstanceFileError(String(error)); } }} className="shrink-0 rounded-md border border-blue-400/20 px-2 py-1 text-[10px] text-blue-200 hover:bg-blue-500/10">{pick("Mettre à jour", "Update")}</button>}
                                <button type="button" onClick={async () => { try { await api.setPrismInstanceModEnabled(game.id, mod.file_name, false); await refreshPrismManagerSection(); } catch (error) { setInstanceFileError(String(error)); } }} className="shrink-0 rounded-md border border-white/10 px-2 py-1 text-[10px] text-white/70 hover:bg-white/10">{pick("Désactiver", "Disable")}</button>
                                <button type="button" onClick={async () => { if (!window.confirm(pick("Supprimer " + mod.file_name + " ?", "Delete " + mod.file_name + "?"))) return; try { await api.deletePrismInstanceFile(game.id, "mods", mod.file_name); await refreshPrismManagerSection(); } catch (error) { setInstanceFileError(String(error)); } }} className="shrink-0 rounded-md border border-red-400/20 px-2 py-1 text-[10px] text-red-300 hover:bg-red-500/10">{pick("Supprimer", "Delete")}</button>
                              </div>
                            ))}
                            {filteredDisabledPrismMods.map((file) => (
                              <div key={file} className="flex min-w-0 items-center gap-3 rounded-xl border border-amber-300/10 bg-amber-300/[0.035] px-3 py-2.5">
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.07]"><Lock className="h-4 w-4 text-amber-200/60" /></div>
                                <div className="min-w-0 flex-1"><div className="truncate text-xs font-semibold text-white">{file.replace(/\.jar\.disabled$/i, "")}</div><div className="truncate text-[10px] text-amber-200/50">{file} · {pick("Désactivé", "Disabled")}</div></div>
                                <button type="button" onClick={async () => { try { await api.setPrismInstanceModEnabled(game.id, file, true); await refreshPrismManagerSection(); } catch (error) { setInstanceFileError(String(error)); } }} className="shrink-0 rounded-md border border-white/10 px-2 py-1 text-[10px] text-white/70 hover:bg-white/10">{pick("Activer", "Enable")}</button>
                                <button type="button" onClick={async () => { if (!window.confirm(pick("Supprimer " + file + " ?", "Delete " + file + "?"))) return; try { await api.deletePrismInstanceFile(game.id, "mods", file); await refreshPrismManagerSection(); } catch (error) { setInstanceFileError(String(error)); } }} className="shrink-0 rounded-md border border-red-400/20 px-2 py-1 text-[10px] text-red-300 hover:bg-red-500/10">{pick("Supprimer", "Delete")}</button>
                              </div>
                            ))}
                            {filteredPrismMods.length === 0 && filteredDisabledPrismMods.length === 0 && (
                              <p className="py-8 text-center text-xs text-white/45">{pick("Aucun mod ne correspond à cette recherche.", "No mods match this search.")}</p>
                            )}
                          </div>
                        </div>
                      ) : <div className="flex flex-1 items-center justify-center text-xs text-white/45">{pick("Aucun mod installé. Recherche sur Modrinth ou importe un fichier .jar.", "No mods installed. Search Modrinth or import a .jar file.")}</div>
                    ) : <div className="flex flex-1 items-center justify-center text-xs text-white/45">{pick("Impossible de lire les informations de cette instance.", "Unable to read this instance's details.")}</div>
                  ) : (instanceManagerTab === "resourcepacks" || instanceManagerTab === "shaderpacks") ? (
                    instanceFilesLoading ? (
                      <div className="flex flex-1 items-center justify-center text-xs text-white/45">{pick("Lecture des fichiers…", "Loading files…")}</div>
                    ) : (
                      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 mod-list-scroll" style={{ scrollbarGutter: "stable" }}>
                        {instanceAssets.length > 0 && <div className="mb-3 rounded-xl bg-white/[0.04] p-3 text-[10px] text-white/45">{instanceAssets.filter((asset) => asset.project_id).length} / {instanceAssets.length} {pick("éléments identifiés sur Modrinth", "items matched on Modrinth")}</div>}
                        {filteredPrismAssets.length ? <div className="flex flex-col gap-2">
                          {filteredPrismAssets.map((asset) => (
                            <div key={asset.file_name} className="flex min-w-0 items-center gap-3 rounded-xl bg-white/[0.035] px-3 py-2.5">
                              {asset.icon_url ? <img src={asset.icon_url} alt="" className="h-10 w-10 shrink-0 rounded-lg bg-white/5 object-cover" /> : <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/[0.07]"><Boxes className="h-4 w-4 text-white/45" /></div>}
                              <div className="min-w-0 flex-1"><div className="truncate text-xs font-semibold text-white">{asset.title}</div><div className="truncate text-[10px] text-white/45">{asset.version ? "v" + asset.version + " · " : ""}{asset.file_name}</div>{asset.description && <div className="mt-0.5 line-clamp-2 text-[10px] text-white/55">{asset.description}</div>}</div>
                              <div className="shrink-0 text-[10px] text-white/40">{formatSize(asset.size_bytes)}</div>
                              {asset.project_url && <a href={asset.project_url} target="_blank" rel="noreferrer" className="shrink-0 text-[10px] text-white/60 hover:text-white">Modrinth ↗</a>}
                              <button type="button" onClick={async () => { if (!window.confirm(pick("Supprimer " + asset.file_name + " ?", "Delete " + asset.file_name + "?"))) return; try { await api.deletePrismInstanceFile(game.id, instanceManagerTab, asset.file_name); await refreshPrismManagerSection(); } catch (error) { setInstanceFileError(String(error)); } }} className="shrink-0 rounded-md border border-red-400/20 px-2 py-1 text-[10px] text-red-300 hover:bg-red-500/10">{pick("Supprimer", "Delete")}</button>
                            </div>
                          ))}
                        </div> : <div className="flex flex-1 items-center justify-center py-16 text-xs text-white/45">{instanceAssets.length > 0 ? pick("Aucun élément ne correspond à cette recherche.", "No items match this search.") : pick("Aucun fichier dans ce dossier. Utilise le bouton Ajouter pour installer un élément.", "No files in this folder. Use Add to install an item.")}</div>}
                      </div>
                    )
                  ) : instanceManagerTab === "screenshots" ? (
                    <div className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-black/20 p-3">
                      <div className="mb-3 text-xs text-white/50">{instanceScreenshotPaths.length} {pick("capture(s) d'écran", "screenshot(s)")} · {game.name}</div>
                      {instanceScreenshotPaths.length ? (
                        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                          {instanceScreenshotPaths.map((path) => {
                            const filename = path.split(/[\\/]/).pop() || path;
                            return <div key={path} className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.04]">
                              <button type="button" onClick={() => setPreviewInstanceScreenshot(path)} title={pick("Afficher en grand", "View full size")} className="block w-full cursor-zoom-in bg-black/30">
                                <img src={resolveImageSrc(path)} alt={filename} loading="lazy" className="aspect-video w-full object-cover transition-opacity hover:opacity-85" />
                              </button>
                              <div className="flex items-center gap-2 p-2">
                                <span className="min-w-0 flex-1 truncate text-[10px] text-white/75" title={filename}>{filename}</span>
                                <button type="button" onClick={async () => { if (!window.confirm(pick("Supprimer cette capture ?", "Delete this screenshot?"))) return; try { await api.deletePrismInstanceFile(game.id, "screenshots", filename); const [files, paths] = await Promise.all([api.getPrismInstanceFiles(game.id, "screenshots"), api.getPrismInstanceScreenshotPaths(game.id)]); setInstanceFiles(files); setInstanceScreenshotPaths(paths); await api.syncAllPrismInstanceScreenshots(); } catch (error) { setInstanceFileError(String(error)); } }} className="rounded-md border border-red-400/20 px-2 py-1 text-[10px] text-red-300 hover:bg-red-500/10">{pick("Supprimer", "Delete")}</button>
                              </div>
                            </div>;
                          })}
                        </div>
                      ) : <div className="py-16 text-center text-xs text-white/45">{pick("Aucune capture d'écran dans cette instance.", "No screenshots in this instance.")}</div>}
                    </div>
                  ) : instanceManagerTab === "worlds" ? (
                    <div className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-black/20 p-3">
                      <div className="mb-3 flex items-center justify-between gap-3"><span className="text-xs text-white/50">{instanceFiles.length} {pick("monde(s)", "world(s)")}</span><button type="button" onClick={() => void handlePrismWorldImport()} className="rounded-lg bg-white px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-zinc-200">{pick("Importer un monde", "Import world")}</button></div>
                      {instanceFiles.length ? <div className="flex flex-col gap-2">{instanceFiles.map((name) => <div key={name} className="flex items-center gap-3 rounded-lg bg-white/[0.04] px-3 py-2.5"><BookOpen className="h-4 w-4 text-white/40" /><span className="min-w-0 flex-1 truncate text-xs text-white">{name}</span><button type="button" onClick={async () => { try { const file = await api.backupPrismInstanceWorld(game.id, name); setConsoleFeedback(pick("Sauvegarde créée : " + file, "Backup created: " + file)); } catch (error) { setInstanceFileError(String(error)); } }} className="rounded-md border border-white/10 px-2.5 py-1.5 text-[10px] text-white/75 hover:bg-white/10">{pick("Sauvegarder", "Back up")}</button><button type="button" onClick={async () => { if (!window.confirm(pick("Supprimer le monde « " + name + " » ? Cette action est irréversible.", "Delete world \"" + name + "\"? This cannot be undone."))) return; try { await api.deletePrismInstanceFile(game.id, "worlds", name); await refreshPrismManagerSection(); } catch (error) { setInstanceFileError(String(error)); } }} className="rounded-md border border-red-400/20 px-2.5 py-1.5 text-[10px] text-red-300 hover:bg-red-500/10">{pick("Supprimer", "Delete")}</button></div>)}</div> : <div className="py-16 text-center text-xs text-white/45">{pick("Aucun monde trouvé dans cette instance.", "No worlds found in this instance.")}</div>}
                    </div>
                  ) : instanceManagerTab === "servers" ? (
                    <div className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-black/20 p-3">
                      <div className="mb-3 text-xs text-white/50">{pick("Liste enregistrée dans servers.dat", "Server list stored in servers.dat")}</div>
                      <div className="flex flex-col gap-2">
                        {instanceServers.map((server, index) => <div key={server.address + "-" + index} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2 rounded-lg bg-white/[0.04] p-2"><input value={server.name} onChange={(event) => setInstanceServers((items) => items.map((item, i) => i === index ? { ...item, name: event.target.value } : item))} aria-label={pick("Nom du serveur", "Server name")} className="min-w-0 rounded-md border border-white/10 bg-black/30 px-2 py-2 text-xs text-white outline-none" /><input value={server.address} onChange={(event) => setInstanceServers((items) => items.map((item, i) => i === index ? { ...item, address: event.target.value } : item))} aria-label={pick("Adresse du serveur", "Server address")} className="min-w-0 rounded-md border border-white/10 bg-black/30 px-2 py-2 text-xs text-white outline-none" /><button type="button" onClick={() => setInstanceServers((items) => items.filter((_, i) => i !== index))} className="rounded-md px-2 py-2 text-xs text-red-300 hover:bg-red-500/10">{pick("Retirer", "Remove")}</button></div>)}
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2"><input value={newServerName} onChange={(event) => setNewServerName(event.target.value)} placeholder={pick("Nom du serveur", "Server name")} className="min-w-[120px] flex-1 rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none" /><input value={newServerAddress} onChange={(event) => setNewServerAddress(event.target.value)} placeholder="play.example.net" className="min-w-[160px] flex-1 rounded-md border border-white/10 bg-black/30 px-3 py-2 text-xs text-white outline-none" /><button type="button" disabled={!newServerName.trim() || !newServerAddress.trim()} onClick={() => { setInstanceServers((items) => [...items, { name: newServerName.trim(), address: newServerAddress.trim() }]); setNewServerName(""); setNewServerAddress(""); }} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/80 hover:bg-white/10 disabled:opacity-40">{pick("Ajouter", "Add")}</button></div>
                      <div className="mt-4 flex justify-end"><button type="button" disabled={savingServers} onClick={() => void handlePrismServerSave(instanceServers)} className="rounded-lg bg-white px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-40">{savingServers ? pick("Enregistrement…", "Saving…") : pick("Enregistrer les serveurs", "Save servers")}</button></div>
                    </div>
                  ) : instanceManagerTab === "settings" ? (
                    <div className="min-h-0 flex-1 overflow-y-auto flex flex-col gap-4 pr-1">
                      <section className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-semibold text-white">{pick("Paramètres graphiques", "Graphics settings")}</div>
                            <div className="text-[10px] text-white/45">{pick("Réglages Minecraft modifiés directement dans options.txt.", "Minecraft settings are edited directly in options.txt.")}</div>
                          </div>
                          <button type="button" disabled={savingInstanceOptions} onClick={async () => { setSavingInstanceOptions(true); setInstanceFileError(null); try { await api.savePrismInstanceOptions(game.id, instanceOptions); setConsoleFeedback(pick("Paramètres Minecraft enregistrés.", "Minecraft settings saved.")); } catch (error) { setInstanceFileError(String(error)); } finally { setSavingInstanceOptions(false); } }} className="rounded-lg bg-white px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-zinc-200 disabled:opacity-40">{savingInstanceOptions ? pick("Enregistrement…", "Saving…") : pick("Enregistrer les paramètres", "Save settings")}</button>
                        </div>
                        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="rounded-xl bg-black/20 p-3">
                            <label className="mb-2 block text-[11px] font-medium text-white/65">{pick("Qualité graphique", "Graphics quality")}</label>
                            <select value={readPrismOption("gfxMode", "1")} onChange={(event) => updatePrismOption("gfxMode", event.target.value)} className="w-full rounded-lg border border-white/10 bg-[#202020] px-3 py-2 text-xs text-white outline-none">
                              <option value="0">Fast</option><option value="1">Fancy</option><option value="2">Fabulous</option>
                            </select>
                          </div>
                          <div className="rounded-xl bg-black/20 p-3">
                            <label className="mb-2 block text-[11px] font-medium text-white/65">{pick("Échelle de l'interface", "GUI scale")}</label>
                            <select value={readPrismOption("guiScale", "0")} onChange={(event) => updatePrismOption("guiScale", event.target.value)} className="w-full rounded-lg border border-white/10 bg-[#202020] px-3 py-2 text-xs text-white outline-none">
                              <option value="0">{pick("Automatique", "Auto")}</option><option value="1">1×</option><option value="2">2×</option><option value="3">3×</option><option value="4">4×</option>
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {[
                            { key: "renderDistance", label: pick("Distance d'affichage", "Render distance"), min: 2, max: 32, step: 1, fallback: "12", suffix: " chunks", percent: false },
                            { key: "simulationDistance", label: pick("Distance de simulation", "Simulation distance"), min: 2, max: 32, step: 1, fallback: "12", suffix: " chunks", percent: false },
                            { key: "maxFps", label: pick("Limite d'images par seconde", "Max frame rate"), min: 10, max: 260, step: 10, fallback: "120", suffix: " FPS", percent: false },
                            { key: "mipmapLevels", label: "Mipmap", min: 0, max: 4, step: 1, fallback: "4", suffix: "", percent: false },
                            { key: "gamma", label: pick("Luminosité", "Brightness"), min: 0, max: 1, step: 0.05, fallback: "0", suffix: "%", percent: true },
                          ].map((setting) => {
                            const parsed = Number(readPrismOption(setting.key, setting.fallback));
                            const value = Number.isFinite(parsed) ? Math.min(setting.max, Math.max(setting.min, parsed)) : Number(setting.fallback);
                            return (
                              <div key={setting.key} className="rounded-xl bg-black/20 p-3">
                                <div className="mb-2 flex items-center justify-between gap-2"><label className="text-[11px] font-medium text-white/65">{setting.label}</label><span className="text-[10px] tabular-nums text-white/80">{setting.percent ? Math.round(value * 100) + "%" : value + setting.suffix}</span></div>
                                <input type="range" min={setting.min} max={setting.max} step={setting.step} value={value} onChange={(event) => updatePrismOption(setting.key, setting.key === "gamma" ? Number(event.target.value).toFixed(2) : event.target.value)} className="w-full accent-blue-400" />
                              </div>
                            );
                          })}
                        </div>
                        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {[
                            { key: "fullscreen", label: pick("Plein écran", "Fullscreen"), fallback: "false" },
                            { key: "enableVsync", label: "V-Sync", fallback: "true" },
                            { key: "entityShadows", label: pick("Ombres des entités", "Entity shadows"), fallback: "true" },
                            { key: "bobView", label: pick("Balancement de la caméra", "View bobbing"), fallback: "true" },
                            { key: "autoJump", label: pick("Saut automatique", "Auto jump"), fallback: "false" },
                          ].map((setting) => (
                            <label key={setting.key} className="flex items-center justify-between gap-3 rounded-xl bg-black/20 px-3 py-2.5 text-[11px] text-white/70">
                              {setting.label}
                              <input type="checkbox" checked={readPrismOption(setting.key, setting.fallback) === "true"} onChange={(event) => updatePrismOption(setting.key, event.target.checked ? "true" : "false")} className="h-4 w-4 accent-blue-400" />
                            </label>
                          ))}
                        </div>
                      </section>
                      <section className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
                        <div className="mb-3 text-sm font-semibold text-white">{pick("Volumes audio", "Audio volumes")}</div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {[
                            { key: "soundCategory_master", label: pick("Volume général", "Master") },
                            { key: "soundCategory_music", label: pick("Musique", "Music") },
                            { key: "soundCategory_weather", label: pick("Météo", "Weather") },
                            { key: "soundCategory_block", label: pick("Blocs", "Blocks") },
                            { key: "soundCategory_hostile", label: pick("Créatures hostiles", "Hostile creatures") },
                            { key: "soundCategory_neutral", label: pick("Créatures neutres", "Neutral creatures") },
                            { key: "soundCategory_player", label: pick("Joueur", "Player") },
                            { key: "soundCategory_ambient", label: pick("Ambiance", "Ambient") },
                            { key: "soundCategory_voice", label: pick("Voix", "Voice") },
                          ].map((setting) => {
                            const parsed = Number(readPrismOption(setting.key, "1.0"));
                            const value = Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 1;
                            return (
                              <div key={setting.key} className="rounded-xl bg-black/20 p-3">
                                <div className="mb-2 flex items-center justify-between gap-2"><label className="text-[11px] text-white/65">{setting.label}</label><span className="text-[10px] tabular-nums text-white/80">{Math.round(value * 100)}%</span></div>
                                <input type="range" min="0" max="1" step="0.05" value={value} onChange={(event) => updatePrismOption(setting.key, Number(event.target.value).toFixed(2))} className="w-full accent-blue-400" />
                              </div>
                            );
                          })}
                        </div>
                      </section>
                      <details className="rounded-xl border border-white/10 bg-black/20 p-3">
                        <summary className="cursor-pointer text-xs font-semibold text-white/75">{pick("Configuration avancée · options.txt", "Advanced configuration · options.txt")}</summary>
                        <p className="my-2 text-[10px] text-white/40">{pick("Les réglages graphiques ci-dessus sont synchronisés avec ce fichier. Modifie-le uniquement si tu connais les options Minecraft.", "The visual controls above are synced with this file. Edit it directly only if you know the Minecraft options.")}</p>
                        <textarea value={instanceOptions} onChange={(event) => setInstanceOptions(event.target.value)} spellCheck={false} className="min-h-[160px] w-full resize-y rounded-xl border border-white/10 bg-black/30 p-3 font-mono text-[10px] leading-5 text-white/80 outline-none focus:border-blue-400/50" />
                        <div className="mt-2 flex justify-end"><button type="button" disabled={savingInstanceOptions} onClick={async () => { setSavingInstanceOptions(true); setInstanceFileError(null); try { await api.savePrismInstanceOptions(game.id, instanceOptions); } catch (error) { setInstanceFileError(String(error)); } finally { setSavingInstanceOptions(false); } }} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/80 hover:bg-white/10 disabled:opacity-40">{savingInstanceOptions ? pick("Enregistrement…", "Saving…") : pick("Enregistrer options.txt", "Save options.txt")}</button></div>
                      </details>
                      <details className="rounded-xl border border-white/10 bg-black/20 p-3">
                        <summary className="cursor-pointer text-xs font-semibold text-white/75">Prism · instance.cfg</summary>
                        <p className="my-2 text-[10px] text-white/40">{pick("Fichier avancé de configuration de l'instance Prism.", "Advanced Prism instance configuration file.")}</p>
                        <textarea value={instanceConfig} onChange={(event) => setInstanceConfig(event.target.value)} spellCheck={false} className="min-h-[140px] w-full resize-y rounded-xl border border-white/10 bg-black/30 p-3 font-mono text-[10px] leading-5 text-white/80 outline-none focus:border-blue-400/50" />
                        <div className="mt-2 flex justify-end"><button type="button" disabled={savingInstanceConfig} onClick={async () => { setSavingInstanceConfig(true); setInstanceFileError(null); try { await api.savePrismInstanceConfig(game.id, instanceConfig); } catch (error) { setInstanceFileError(String(error)); } finally { setSavingInstanceConfig(false); } }} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/80 hover:bg-white/10 disabled:opacity-40">{savingInstanceConfig ? pick("Enregistrement…", "Saving…") : pick("Enregistrer instance.cfg", "Save instance.cfg")}</button></div>
                      </details>
                    </div>
                  ) : instanceManagerTab === "logs" ? (
                    <div className="flex min-h-0 flex-1 flex-col gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => void navigator.clipboard.writeText(consoleLog)} className="rounded-md border border-white/10 px-2.5 py-1.5 text-[10px] text-white/75 hover:bg-white/10">Copy</button>
                        <button type="button" onClick={() => setConsoleLog("")} className="rounded-md border border-white/10 px-2.5 py-1.5 text-[10px] text-white/75 hover:bg-white/10">Clear</button>
                        <input value={consoleFind} onChange={(event) => setConsoleFind(event.target.value)} placeholder="Find…" className="min-w-[100px] flex-1 rounded-md border border-white/10 bg-black/30 px-2.5 py-1.5 text-[10px] text-white outline-none" />
                        <button type="button" aria-pressed={consoleFollow} onClick={() => setConsoleFollow((value) => !value)} className={"rounded-md border px-2.5 py-1.5 text-[10px] transition " + (consoleFollow ? "border-blue-400/40 bg-blue-500/15 text-blue-200" : "border-white/10 text-white/65 hover:bg-white/10")}>{consoleFollow ? pick("Follow activé", "Follow on") : pick("Follow désactivé", "Follow off")}</button>
                        <button type="button" onClick={async () => { if (!window.confirm(pick("Le journal sera envoyé à mclo.gs et accessible via un lien public. Continuer ?", "This log will be uploaded to mclo.gs and accessible through a public link. Continue?"))) return; try { const url = await api.uploadPrismInstanceConsoleLog(game.id); await navigator.clipboard.writeText(url); setConsoleFeedback(pick("Lien copié : " + url, "Link copied: " + url)); } catch (error) { setConsoleFeedback(String(error)); } }} className="rounded-md border border-white/10 px-2.5 py-1.5 text-[10px] text-white/75 hover:bg-white/10">Upload</button>
                        <button type="button" onClick={() => void api.launchGame(game.id, game.source, game.exe_path)} className="rounded-md border border-emerald-400/20 px-2.5 py-1.5 text-[10px] text-emerald-200 hover:bg-emerald-500/10">Launch</button>
                        <button type="button" onClick={() => void api.stopGame(game.id, game.source, game.exe_path)} className="rounded-md border border-red-400/20 px-2.5 py-1.5 text-[10px] text-red-200 hover:bg-red-500/10">Kill</button>
                      </div>
                      {consoleFeedback && <div className="text-[10px] text-white/50">{consoleFeedback}</div>}
                      <pre ref={consolePaneRef} className="min-h-0 flex-1 overflow-auto rounded-xl bg-black/40 p-3 font-mono text-[10px] leading-5 text-white/75 whitespace-pre-wrap">{consoleFind.trim() ? consoleLog.split(/\r?\n/).filter((line) => line.toLowerCase().includes(consoleFind.toLowerCase())).join("\n") : consoleLog || pick("En attente des lignes de logs… Lance l'instance pour afficher la console.", "Waiting for log output… Launch the instance to show the console.")}</pre>
                    </div>
                  ) : instanceFileContents !== null ? (
                    <pre className="min-h-0 flex-1 overflow-auto rounded-xl bg-black/30 p-3 text-xs text-white/75 whitespace-pre-wrap">{instanceFileContents}</pre>
                  ) : instanceFilesLoading ? (
                    <div className="flex flex-1 items-center justify-center text-xs text-white/45">{pick("Lecture du contenu…", "Loading contents…")}</div>
                  ) : instanceFiles.length ? (
                    <div className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-black/20 p-2">
                      {instanceFiles.map((name) => <button key={name} type="button" onClick={async () => {
                        try { setInstanceFileContents(await api.readPrismInstanceTextFile(game.id,instanceManagerTab,name)); }
                        catch(error) { setInstanceFileError(String(error)); }
                      }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-white/75 hover:bg-white/10"><FileText className="h-3.5 w-3.5 text-white/40" />{name}</button>)}
                    </div>
                  ) : (
                    <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
                      <Package className="h-8 w-8 text-white/20" />
                      <p className="text-xs text-white/50">{pick("Aucun élément trouvé dans cette section.", "No items found in this section.")}</p>
                    </div>
                  )}
                </div>
              </div>
            </section>
          </div>
        ), document.body)}

        {previewInstanceScreenshot && createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/90 p-4 backdrop-blur-md"
            onClick={() => setPreviewInstanceScreenshot(null)}
            role="dialog"
            aria-modal="true"
            aria-label={pick("Aperçu de la capture", "Screenshot preview")}
          >
            <button type="button" onClick={() => setPreviewInstanceScreenshot(null)} aria-label={pick("Fermer", "Close")} className="absolute right-5 top-5 z-10 rounded-full border border-white/15 bg-black/60 p-2 text-white/80 transition hover:bg-white/15 hover:text-white">
              <X className="h-5 w-5" />
            </button>
            <img
              src={resolveImageSrc(previewInstanceScreenshot)}
              alt={previewInstanceScreenshot.split(/[\\/]/).pop() || ""}
              onClick={(event) => event.stopPropagation()}
              className="max-h-[92vh] max-w-[94vw] rounded-lg object-contain shadow-2xl"
            />
          </div>,
          document.body
        )}

        {/* Prism instance: loader and installed mods resolved through Modrinth hashes */}
        {game.source === "prism" && (
          <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] p-5 flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-white/65" />
                <h3 className="text-sm font-semibold text-white">
                  {pick("Instance Minecraft", "Minecraft instance", "Instancia Minecraft", "Minecraft-Instanz")}
                </h3>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-white/55">
                  {prismDetails ? formatSize(prismDetails.size_on_disk) : "—"}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    if (refreshingMods) return;
                    setRefreshingMods(true);
                    try {
                      const fresh = await api.getPrismInstanceDetails(game.id);
                      if (fresh) {
                        rememberPrismMods(game.id, fresh);
                        setPrismDetails(fresh);
                      }
                    } finally {
                      setRefreshingMods(false);
                    }
                  }}
                  disabled={refreshingMods}
                  title={pick("Actualiser la liste des mods", "Refresh mod list", "Actualizar lista de mods", "Modliste aktualisieren")}
                  aria-label={pick("Actualiser la liste des mods", "Refresh mod list", "Actualizar lista de mods", "Modliste aktualisieren")}
                  className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.05] p-2 text-white/65 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshingMods ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>
            {prismDetails ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="rounded-xl bg-white/[0.04] p-3">
                    <div className="text-[11px] text-white/45">Minecraft</div>
                    <div className="text-sm font-semibold text-white mt-1">{prismDetails.minecraft_version ?? "—"}</div>
                  </div>
                  <div className="rounded-xl bg-white/[0.04] p-3">
                    <div className="text-[11px] text-white/45">{pick("Chargeur de mods", "Mod loader", "Cargador de mods", "Mod-Loader")}</div>
                    <div className="text-sm font-semibold text-white mt-1">{prismDetails.mod_loader ?? pick("Non détecté", "Not detected", "No detectado", "Nicht erkannt")}</div>
                  </div>
                  {prismDetails.modpack ? (
                    <div className="flex min-w-0 items-center gap-3 rounded-xl bg-white/[0.04] p-3">
                      {prismDetails.modpack.icon_url ? (
                        <img src={prismDetails.modpack.icon_url} alt="" className="h-14 w-14 shrink-0 rounded-xl bg-white/5 object-cover" />
                      ) : (
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/[0.07]"><Package className="h-6 w-6 text-white/55" /></div>
                      )}
                      <div className="min-w-0">
                        <div className="text-[11px] text-white/45">{pick("Modpack installé", "Installed modpack")}</div>
                        <div className="mt-1 truncate text-sm font-semibold text-white" title={prismDetails.modpack.name}>{prismDetails.modpack.name}</div>
                        <div className="mt-0.5 truncate text-[10px] text-white/40">{prismDetails.modpack.version_name ?? prismDetails.modpack.pack_type}</div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl bg-white/[0.04] p-3">
                      <div className="text-[11px] text-white/45">{pick("Mods installés", "Installed mods", "Mods instalados", "Installierte Mods")}</div>
                      <div className="mt-1 text-sm font-semibold text-white">{prismDetails.mods.length}</div>
                      <div className="text-[10px] text-white/40">{prismDetails.modrinth_matched} Modrinth</div>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
                  <section className="min-w-0 rounded-xl border border-white/[0.06] bg-black/10 p-3">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2"><Package className="h-3.5 w-3.5 text-white/55" /><h4 className="text-xs font-semibold text-white">{pick("Mods", "Mods")}</h4></div>
                      <span className="text-sm font-semibold tabular-nums text-white/75">{prismDetails.mods.length}</span>
                    </div>
                    {prismDetails.mods.length > 0 ? (
                      <div className="flex flex-col gap-2">
                        {prismDetails.mods.slice(0, 5).map((mod) => (
                          <div key={mod.file_name} className="flex min-w-0 items-center gap-2 rounded-lg bg-white/[0.035] px-2 py-2">
                            {mod.icon_url ? <img src={mod.icon_url} alt="" className="h-7 w-7 shrink-0 rounded-md bg-white/5 object-cover" /> : <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/[0.07]"><Package className="h-3.5 w-3.5 text-white/45" /></div>}
                            <div className="min-w-0 flex-1"><div className="truncate text-[11px] font-medium text-white">{mod.title}</div><div className="truncate text-[10px] text-white/40">{mod.version ? "v" + mod.version : mod.file_name}</div></div>
                          </div>
                        ))}
                      </div>
                    ) : <p className="py-4 text-center text-[10px] text-white/40">{pick("Aucun mod installé.", "No mods installed.")}</p>}
                    <button type="button" onClick={() => void openPrismInstanceManager("mods")} className="mt-3 flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.08] px-2.5 py-2 text-left text-[10px] font-medium text-white/65 transition hover:border-white/20 hover:bg-white/[0.05] hover:text-white">
                      <span>{prismDetails.mods.length > 5 ? `+ ${prismDetails.mods.length - 5} ${pick("mods", "mods")}` : pick("Voir la liste des mods", "View all mods")}</span><span aria-hidden="true">→</span>
                    </button>
                  </section>

                  <section className="min-w-0 rounded-xl border border-white/[0.06] bg-black/10 p-3">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2"><Sparkles className="h-3.5 w-3.5 text-white/55" /><h4 className="text-xs font-semibold text-white">{pick("Shaders", "Shaders")}</h4></div>
                      <span className="text-sm font-semibold tabular-nums text-white/75">{homePrismShaderPacks.length}</span>
                    </div>
                    {homePrismShaderPacks.length > 0 ? (
                      <div className="flex flex-col gap-2">
                        {homePrismShaderPacks.slice(0, 5).map((asset) => (
                          <div key={asset.file_name} className="flex min-w-0 items-center gap-2 rounded-lg bg-white/[0.035] px-2 py-2">
                            {asset.icon_url ? <img src={asset.icon_url} alt="" className="h-7 w-7 shrink-0 rounded-md bg-white/5 object-cover" /> : <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/[0.07]"><Sparkles className="h-3.5 w-3.5 text-white/45" /></div>}
                            <div className="min-w-0 flex-1"><div className="truncate text-[11px] font-medium text-white">{asset.title}</div><div className="truncate text-[10px] text-white/40">{asset.version ? "v" + asset.version : asset.file_name}</div></div>
                          </div>
                        ))}
                      </div>
                    ) : <p className="py-4 text-center text-[10px] text-white/40">{pick("Aucun shader installé.", "No shaders installed.")}</p>}
                    <button type="button" onClick={() => void openPrismInstanceManager("shaderpacks")} className="mt-3 flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.08] px-2.5 py-2 text-left text-[10px] font-medium text-white/65 transition hover:border-white/20 hover:bg-white/[0.05] hover:text-white">
                      <span>{homePrismShaderPacks.length > 5 ? `+ ${homePrismShaderPacks.length - 5} ${pick("shaders", "shaders")}` : pick("Voir la liste des shaders", "View all shaders")}</span><span aria-hidden="true">→</span>
                    </button>
                  </section>

                  <section className="min-w-0 rounded-xl border border-white/[0.06] bg-black/10 p-3">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2"><Boxes className="h-3.5 w-3.5 text-white/55" /><h4 className="text-xs font-semibold text-white">{pick("Packs de ressources", "Resource packs")}</h4></div>
                      <span className="text-sm font-semibold tabular-nums text-white/75">{homePrismResourcePacks.length}</span>
                    </div>
                    {homePrismResourcePacks.length > 0 ? (
                      <div className="flex flex-col gap-2">
                        {homePrismResourcePacks.slice(0, 5).map((asset) => (
                          <div key={asset.file_name} className="flex min-w-0 items-center gap-2 rounded-lg bg-white/[0.035] px-2 py-2">
                            {asset.icon_url ? <img src={asset.icon_url} alt="" className="h-7 w-7 shrink-0 rounded-md bg-white/5 object-cover" /> : <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/[0.07]"><Boxes className="h-3.5 w-3.5 text-white/45" /></div>}
                            <div className="min-w-0 flex-1"><div className="truncate text-[11px] font-medium text-white">{asset.title}</div><div className="truncate text-[10px] text-white/40">{asset.version ? "v" + asset.version : asset.file_name}</div></div>
                          </div>
                        ))}
                      </div>
                    ) : <p className="py-4 text-center text-[10px] text-white/40">{pick("Aucun pack de ressources installé.", "No resource packs installed.")}</p>}
                    <button type="button" onClick={() => void openPrismInstanceManager("resourcepacks")} className="mt-3 flex w-full items-center justify-between gap-2 rounded-lg border border-white/[0.08] px-2.5 py-2 text-left text-[10px] font-medium text-white/65 transition hover:border-white/20 hover:bg-white/[0.05] hover:text-white">
                      <span>{homePrismResourcePacks.length > 5 ? `+ ${homePrismResourcePacks.length - 5} ${pick("packs de ressources", "resource packs")}` : pick("Voir les packs de ressources", "View resource packs")}</span><span aria-hidden="true">→</span>
                    </button>
                  </section>
                </div>
              </>
            ) : loading ? (
              <div className="text-xs text-white/45 animate-pulse">
                {pick("Analyse de l'instance et identification des mods…", "Scanning instance and identifying mods…", "Analizando la instancia e identificando mods…", "Instanz und Mods werden analysiert…")}
              </div>
            ) : (
              <p className="text-xs text-white/45">
                {pick("Impossible de lire les informations de cette instance.", "Unable to read this instance's details.", "No se pudo leer la información de esta instancia.", "Instanzinformationen konnten nicht gelesen werden.")}
              </p>
            )}
          </div>
        )}

        {/* Steam Achievements Showcase */}
        {game.source === "steam" && achievements && achievements.total > 0 && (() => {
          const list = achievements.achievements.filter((a) => {
            if (achFilter === "unlocked") return a.unlocked;
            if (achFilter === "locked") return !a.unlocked;
            return true;
          });
          const visibleList = showAllAch ? list : list.slice(0, 8);
          return (
            <div className="rounded-2xl bg-white/[0.04] border border-white/[0.07] p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Trophy className="w-4 h-4 text-amber-300" />
                  <h3 className="text-sm font-semibold text-white">
                    {pick("Succès Steam", "Steam Achievements", "Logros de Steam", "Steam-Erfolge")}
                  </h3>
                  <span className="px-2.5 py-0.5 rounded-full bg-white/[0.08] text-xs font-mono text-white/85 tabular-nums">
                    {achievements.unlocked} / {achievements.total} · {achievements.percent}%
                  </span>
                </div>

                <div className="inline-flex rounded-full bg-white/[0.06] gl-track p-0.5 gap-0.5">
                  {(
                    [
                      ["all", pick("Tous", "All", "Todos", "Alle")],
                      ["unlocked", pick("Débloqués", "Unlocked", "Desbloqueados", "Freigeschaltet")],
                      ["locked", pick("Verrouillés", "Locked", "Bloqueados", "Gesperrt")],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setAchFilter(id)}
                      className={`px-3 h-7 rounded-full text-[11px] font-medium transition ${
                        achFilter === id
                          ? "bg-white text-zinc-950 font-semibold"
                          : "text-white/60 hover:text-white"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-white transition-all duration-500"
                  style={{ width: `${Math.min(100, achievements.percent)}%` }}
                />
              </div>

              {visibleList.length === 0 ? (
                <p className="text-xs text-white/45 py-2">
                  {pick("Aucun succès dans cette catégorie.", "No achievements in this category.", "Sin logros en esta categoría.", "Keine Erfolge in dieser Kategorie.")}
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {visibleList.map((ach) => (
                    <div
                      key={ach.api_name || ach.name}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 transition ${
                        ach.unlocked ? "bg-white/[0.06]" : "bg-white/[0.025] opacity-70"
                      }`}
                    >
                      <div className="relative w-10 h-10 rounded-lg overflow-hidden bg-zinc-900 shrink-0 flex items-center justify-center">
                        {ach.icon_url ? (
                          <img
                            src={ach.icon_url}
                            alt={ach.name}
                            loading="lazy"
                            className={`w-full h-full object-cover ${
                              ach.unlocked ? "" : "grayscale opacity-65"
                            }`}
                          />
                        ) : (
                          <Trophy className="w-4 h-4 text-white/35" />
                        )}
                        {!ach.unlocked && (
                          <span className="absolute bottom-0.5 right-0.5 w-4 h-4 rounded-full bg-black/75 flex items-center justify-center">
                            <Lock className="w-2.5 h-2.5 text-white/70" />
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white truncate">
                            {ach.name}
                          </span>
                          {ach.unlock_time && (
                            <span className="text-[10px] font-mono text-white/40 shrink-0">
                              {new Date(ach.unlock_time * 1000).toLocaleDateString(
                                locale,
                                { day: "2-digit", month: "short", year: "2-digit" }
                              )}
                            </span>
                          )}
                        </div>
                        {ach.description && (
                          <p className="text-[11px] text-white/50 line-clamp-1 mt-0.5">
                            {ach.description}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {list.length > 8 && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAllAch((v) => !v)}
                    className="px-4 h-8 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-xs font-medium text-white/80 hover:text-white transition"
                  >
                    {showAllAch
                      ? pick("Réduire", "Collapse", "Reducir", "Einklappen")
                      : `${pick("Voir tout", "View all", "Ver todo", "Alle anzeigen")} (${list.length})`}
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {/* Customize Wallpapers & HD Screenshots */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-white/60" />
              <h3 className="text-sm font-semibold text-white">
                {pick("Personnaliser le fond d'écran", "Customize wallpaper", "Personalizar fondo", "Hintergrund anpassen")}
              </h3>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => void onUpdateShuffleImages(game.id, shuffleEnabled ? [] : wallpaperOptions)}
                disabled={wallpaperOptions.length < 2 && !shuffleEnabled}
                aria-pressed={shuffleEnabled}
                title={pick("Mélanger uniquement les images cochées", "Shuffle only the checked images")}
                className={"inline-flex items-center gap-1.5 px-1.5 py-1.5 text-xs font-semibold transition disabled:opacity-30 " + (shuffleEnabled ? "text-yellow-400" : "text-white/60 hover:text-white")}
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>shuffle</span>
              </button>
              <button
                type="button"
                onClick={() => setCropOpen((current) => !current)}
                disabled={!currentWallpaperSrc}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15] disabled:opacity-40"
              >
                <Crop className="h-3.5 w-3.5" />
                <span>{pick("Recadrer", "Frame")}</span>
              </button>
              <button
                onClick={() => void handleBrowseWallpaper()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white transition"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{pick("Image locale", "Local image", "Imagen local", "Lokales Bild")}</span>
              </button>
              <ImageLinkButton onSubmit={(url) => applyAddedWallpaper(url, "link")} />
              <button
                type="button"
                onClick={() => { setGalleryKind(null); setEgdataKind(null); setSgdbKind((current) => (current === "hero" ? null : "hero")); }}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15]"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>{pick("Galerie SteamGridDB", "SteamGridDB gallery")}</span>
              </button>
              <button
                type="button"
                onClick={() => { setSgdbKind(null); setEgdataKind(null); setGalleryKind((current) => (current === "hero" ? null : "hero")); }}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15]"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>{pick("Galerie IGDB", "IGDB gallery")}</span>
              </button>
              {epicLaunchId && (
                <button
                  type="button"
                  onClick={() => { setSgdbKind(null); setGalleryKind(null); setEgdataKind((current) => (current === "hero" ? null : "hero")); }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15]"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>{pick("Galerie EGData", "EGData gallery")}</span>
                </button>
              )}
              {hasCustomHero && (
                <button
                  onClick={() => setConfirmResetFor(game.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-white/75 hover:text-white transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{pick("Par défaut", "Default", "Predeterminado", "Standard")}</span>
                </button>
              )}
              {hasCustomHero && confirmResetFor === game.id && (
                <ConfirmDialog
                  title={pick("Réinitialiser le fond ?", "Reset wallpaper?")}
                  message={pick(`Le fond personnalisé de ${game.name} sera remplacé par celui d'origine.`, `The custom wallpaper of ${game.name} will be replaced by the original one.`)}
                  onCancel={() => setConfirmResetFor(null)}
                  onConfirm={async () => {
                    setConfirmResetFor(null);
                    await onSetCustomHero(game.id, "");
                    if (customHeroUrl) await onUpdateShuffleImages(game.id, shuffleImages.filter((url) => url !== customHeroUrl));
                  }}
                />
              )}
            </div>
          </div>

          {cropOpen && currentWallpaperSrc && (
            <HeroCropper
              src={currentWallpaperSrc}
              crop={crops[currentWallpaperSrc] ?? DEFAULT_CROP}
              onChange={(next) => {
                const rest = { ...crops };
                if (isDefaultCrop(next)) delete rest[currentWallpaperSrc];
                else rest[currentWallpaperSrc] = next;
                setCrops(rest);
              }}
              onClose={() => setCropOpen(false)}
            />
          )}
          {epicLaunchId && egdataKind === "hero" && (
            <EgdataPicker
              launchId={epicLaunchId}
              gameName={game.name}
              kind="hero"
              version={epicMetadataVersion}
              onClose={() => setEgdataKind(null)}
              onPick={async (url) => {
                await applyAddedWallpaper(url, "egdata");
                setEgdataKind(null);
              }}
            />
          )}
          {sgdbKind === "hero" && (
            <SgdbPicker
              gameId={game.id}
              gameName={searchName}
              kind="hero"
              customized={Boolean(customSearchName)}              onRename={renameSearch}              onClose={() => setSgdbKind(null)}
              onPick={async (url) => {
                await applyAddedWallpaper(url, "sgdb");
                setSgdbKind(null);
              }}
            />
          )}
          {galleryKind === "hero" && (
            <IgdbPicker
              gameName={searchName}
              knownIgdbId={customSearchName ? undefined : identities[game.id]?.igdbId}
              kind="hero"
              customized={Boolean(customSearchName)}              onRename={renameSearch}              onClose={() => setGalleryKind(null)}
              onPick={async (url) => {
                await applyAddedWallpaper(url, "igdb");
                setGalleryKind(null);
              }}
            />
          )}

          {wallpaperOptions.length > 0 ? (
            <>
              {shuffleEnabled && (
                <p className="text-xs text-yellow-400/80">
                  {shuffleImages.length} image(s) sélectionnée(s) pour le shuffle.
                </p>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                {wallpaperOptions.map((shotUrl) => {
                const isSelected = isWallpaperSelected(shotUrl);
                const removable = isAddedWallpaper(shotUrl);
                const label = wallpaperLabel(shotUrl);
                return (
                  <div
                    key={shotUrl}
                    className={`group relative aspect-video rounded-xl overflow-hidden bg-zinc-900 transition-transform duration-200 hover:scale-[1.02] ${
                      isSelected ? "ring-2 ring-white" : ""
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => chooseWallpaper(shotUrl)}
                      title={shuffleEnabled ? `${label} · ${pick("clic : inclure ou exclure du shuffle", "click: include or exclude from shuffle")}` : label}
                      aria-pressed={isSelected}
                      className="absolute inset-0 block h-full w-full"
                    >
                      <img
                        src={resolveImageSrc(shotUrl)}
                        alt={game.name}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                      <div
                        className={`absolute inset-0 transition-opacity ${
                          isSelected
                            ? "bg-black/25 opacity-100"
                            : "bg-black/35 opacity-0 group-hover:opacity-100"
                        }`}
                      />
                      {isSelected && (
                        <span className={`absolute top-2 w-6 h-6 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow ${removable ? "left-2" : "right-2"}`}>
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </button>
                    {removable && (
                      <button
                        type="button"
                        onClick={() => void removeAddedWallpaper(shotUrl)}
                        title={pick("Supprimer ce fond d'écran", "Remove this wallpaper")}
                        aria-label={pick("Supprimer ce fond d'écran", "Remove this wallpaper")}
                        className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition hover:bg-rose-500 group-hover:opacity-100 focus:opacity-100"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
              </div>
            </>
          ) : (
            !loading && (
              <p className="text-xs text-white/45">
                {pick(
                  "Utilisez le bouton « Image locale » ci-dessus pour personnaliser l'arrière-plan de ce jeu.",
                  "Use the “Local image” button above to customize this game's background.",
                  "Usa el botón «Imagen local» de arriba para personalizar el fondo de este juego.",
                  "Nutze die Schaltfläche „Lokales Bild“ oben, um den Hintergrund anzupassen."
                )}
              </p>
            )
          )}
        </div>

        {/* Advanced game customization: cover, logo and icon (always available) */}
        {(
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-white/60" />
              <h3 className="text-sm font-semibold text-white">
                {pick("Personnalisation avancée du jeu", "Advanced game customization", "Personalización avanzada del juego", "Erweiterte Spielanpassung")}
              </h3>
            </div>
            <div className="flex flex-col gap-2 rounded-2xl border border-white/[0.08] bg-black/20 p-3">
              {artRows.map((row) => (
                <div key={row.kind} className="flex flex-col gap-2.5 rounded-xl bg-white/[0.03] p-2.5">
                <div className="flex items-center gap-3">
                  <div
                    className={`relative shrink-0 overflow-hidden ${row.kind === "icon" ? "" : "bg-zinc-900"} ${
                      row.kind === "cover" ? "h-24 w-16 rounded-lg" : row.kind === "icon" ? `h-14 w-14 rounded-full bg-white/[0.06] ` : "h-14 w-28 rounded-lg"
                    }`}
                    style={row.kind === "icon" && iconStyle.bg(game.id) ? { backgroundColor: iconStyle.bg(game.id) } : undefined}
                  >
                    {row.src && row.kind === "icon" ? (
                      <RoundIconImage src={resolveImageSrc(row.src)} alt={row.title} zoom={iconStyle.zoom(game.id)} dx={iconStyle.dx(game.id)} dy={iconStyle.dy(game.id)} />
                    ) : row.src ? (
                      <img
                        src={resolveImageSrc(row.src)}
                        alt={row.title}
                        className={`h-full w-full ${row.kind === "logo" ? "object-contain p-1.5" : "object-contain"}`}
                        draggable={false}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[10px] text-white/30">—</div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-white">{row.title}</div>
                    <div className="mt-0.5 text-[11px] text-white/45">{row.hint}</div>
                  </div>
                  <div className="flex max-w-[62%] flex-wrap items-center justify-end gap-2">
                    {row.kind === "icon" && (
                      <button
                        type="button"
                        onClick={() => setIconCropOpen((current) => !current)}
                        disabled={!row.src}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15] disabled:opacity-40"
                      >
                        <Crop className="h-3.5 w-3.5" />
                        <span>{pick("Recadrer", "Frame", "Recortar", "Zuschneiden", "Kadruj")}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleBrowseArt(row.kind)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15]"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{pick("Image locale", "Local image", "Imagen local", "Lokales Bild")}</span>
                    </button>
                    <ImageLinkButton onSubmit={(url) => applyArt(row.kind, url)} />
                    <button
                      type="button"
                      onClick={() => { setGalleryKind(null); setEgdataKind(null); setSgdbKind((current) => (current === row.kind ? null : row.kind)); }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15]"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      <span>{pick("Galerie SteamGridDB", "SteamGridDB gallery")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => { setSgdbKind(null); setEgdataKind(null); setGalleryKind((current) => (current === row.kind ? null : row.kind)); }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15]"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      <span>{pick("Galerie IGDB", "IGDB gallery")}</span>
                    </button>
                    {epicLaunchId && (
                      <button
                        type="button"
                        onClick={() => { setSgdbKind(null); setGalleryKind(null); setEgdataKind((current) => (current === row.kind ? null : row.kind)); }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/[0.15]"
                      >
                        <ImageIcon className="h-3.5 w-3.5" />
                        <span>{pick("Galerie EGData", "EGData gallery")}</span>
                      </button>
                    )}
                    {customArt[row.kind] && (
                      <button
                        type="button"
                        onClick={() => void resetArt(row.kind)}
                        title={pick("Revenir à l'image d'origine", "Back to the original image", "Volver a la imagen original", "Zurück zum Originalbild")}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white/75 transition hover:bg-white/[0.12] hover:text-white"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{pick("Par défaut", "Default", "Predeterminado", "Standard")}</span>
                      </button>
                    )}
                  </div>
                </div>
                {row.kind === "icon" && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-xs text-white/70">
                    <div className="flex items-center gap-2">
                      <span>{pick("Fond", "Background", "Fondo", "Hintergrund", "Tło")}</span>
                      <SlidingChoice
                        value={iconStyle.bg(game.id) ? "color" : "none"}
                        options={[
                          { value: "none", label: pick("Transparent", "Transparent", "Transparente", "Transparent", "Przezroczyste") },
                          { value: "color", label: pick("Couleur", "Colour", "Color", "Farbe", "Kolor") },
                        ]}
                        onChange={(next) => iconStyle.setBg(game.id, next === "color" ? lastIconBg.current : "")}
                      />
                      <motion.div
                        initial={false}
                        animate={{ width: iconStyle.bg(game.id) ? 30 : 0, opacity: iconStyle.bg(game.id) ? 1 : 0 }}
                        transition={{ duration: 0.25, ease: "easeOut" }}
                        className="flex shrink-0 items-center justify-center"
                        style={{ pointerEvents: iconStyle.bg(game.id) ? "auto" : "none" }}
                      >
                        <ColorDot
                          value={iconStyle.bg(game.id) || lastIconBg.current}
                          onChange={(color) => { lastIconBg.current = color; iconStyle.setBg(game.id, color); }}
                          label={pick("Couleur du fond", "Background colour", "Color del fondo", "Hintergrundfarbe", "Kolor tła")}
                          size={24}
                        />
                      </motion.div>
                    </div>
                  </div>
                )}
                {row.kind === "icon" && iconCropOpen && row.src && <IconCropper gameId={game.id} src={resolveImageSrc(row.src)} onClose={() => setIconCropOpen(false)} />}
                <AddedImages
                  items={artEntry(row.kind).items}
                  shape={row.kind}
                  isSelected={(url) => Boolean(customArt[row.kind]) && artEntry(row.kind).active === url}
                  onSelect={(url) => void applyArt(row.kind, url)}
                  onRemove={(url) => void removeAddedArt(row.kind, url)}
                />
                {epicLaunchId && egdataKind === row.kind && (
                  <EgdataPicker
                    launchId={epicLaunchId}
                    gameName={game.name}
                    kind={row.kind}
                    version={epicMetadataVersion}
                    onClose={() => setEgdataKind(null)}
                    onPick={async (url) => {
                      await applyArt(row.kind, url);
                      setEgdataKind(null);
                    }}
                  />
                )}
                {sgdbKind === row.kind && (
                  <SgdbPicker
                    gameId={game.id}
                    gameName={searchName}
                    kind={row.kind}
                    customized={Boolean(customSearchName)}                    onRename={renameSearch}                    onClose={() => setSgdbKind(null)}
                    onPick={async (url) => {
                      await applyArt(row.kind, url);
                      setSgdbKind(null);
                    }}
                  />
                )}
                {galleryKind === row.kind && (
                  <IgdbPicker
                    gameName={searchName}
                    knownIgdbId={customSearchName ? undefined : identities[game.id]?.igdbId}
                    kind={row.kind}
                    customized={Boolean(customSearchName)}                    onRename={renameSearch}                    onClose={() => setGalleryKind(null)}
                    onPick={async (url) => {
                      await applyArt(row.kind, url);
                      setGalleryKind(null);
                    }}
                  />
                )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Starting playtime for launchers that expose no counter (Epic, Riot...) */}
        {game.source !== "steam" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-white">
                {pick("Temps de jeu de départ", "Starting playtime", "Tiempo de juego inicial", "Startspielzeit")}
              </h3>
            </div>
            <div className="gl-nav-glass flex flex-wrap items-center gap-2 rounded-2xl border border-white/[0.08] p-3">
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={offsetHours}
                onChange={(event) => setOffsetHours(event.target.value)}
                placeholder="0"
                aria-label={pick("Heures", "Hours", "Horas", "Stunden")}
                style={{ color: "var(--gl-text-primary, #fff)", borderColor: "var(--gl-border, rgba(255,255,255,.18))", backgroundColor: "rgba(0,0,0,.25)" }}
                className="h-9 w-20 rounded-xl border bg-black/30 px-3 text-sm text-white outline-none focus:border-white/40"
              />
              <span className="text-xs" style={{ color: "var(--gl-text-secondary, rgba(255,255,255,.7))" }}>{pick("h", "h", "h", "Std.")}</span>
              <input
                type="number"
                min={0}
                max={59}
                inputMode="numeric"
                value={offsetMins}
                onChange={(event) => setOffsetMins(event.target.value)}
                placeholder="0"
                aria-label={pick("Minutes", "Minutes", "Minutos", "Minuten")}
                style={{ color: "var(--gl-text-primary, #fff)", borderColor: "var(--gl-border, rgba(255,255,255,.18))", backgroundColor: "rgba(0,0,0,.25)" }}
                className="h-9 w-20 rounded-xl border bg-black/30 px-3 text-sm text-white outline-none focus:border-white/40"
              />
              <span className="text-xs" style={{ color: "var(--gl-text-secondary, rgba(255,255,255,.7))" }}>min</span>
              <button
                type="button"
                onClick={() => {
                  const minutes = (Math.max(0, parseInt(offsetHours, 10) || 0)) * 60 + Math.max(0, parseInt(offsetMins, 10) || 0);
                  // Erasing a time that was typed by hand always asks first.
                  if (minutes === 0 && playtimeOffsetMinutes > 0) setConfirmRemoveOffset(true);
                  else void onSetPlaytimeOffset(game.id, minutes);
                }}
                className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200"
              >
                {pick("Enregistrer", "Save", "Guardar", "Speichern")}
              </button>
              {playtimeOffsetMinutes > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmRemoveOffset(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-white/75 transition hover:bg-white/[0.12] hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {pick("Retirer", "Remove", "Quitar", "Entfernen")}
                </button>
              )}
            </div>
            {confirmRemoveOffset && (
              <ConfirmDialog
                title={pick("Supprimer le temps de jeu saisi à la main ?", "Remove the hand-entered playtime?", "¿Quitar el tiempo de juego introducido a mano?", "Von Hand eingetragene Spielzeit entfernen?")}
                message={pick(
                  `Les ${Math.floor(playtimeOffsetMinutes / 60)} h ${playtimeOffsetMinutes % 60} min que tu as saisies pour ${game.name} seront retirées. Tu devras les ressaisir si tu changes d'avis.`,
                  `The ${Math.floor(playtimeOffsetMinutes / 60)} h ${playtimeOffsetMinutes % 60} min you entered for ${game.name} will be removed. You will have to enter them again if you change your mind.`
                )}
                confirmLabel={pick("Supprimer", "Remove", "Quitar", "Entfernen")}
                onConfirm={() => { setConfirmRemoveOffset(false); void onSetPlaytimeOffset(game.id, 0); }}
                onCancel={() => setConfirmRemoveOffset(false)}
              />
            )}
            <p className="text-xs text-white/45">
              {pick(
                "Ajouté au temps déjà mesuré par le launcher. Utile pour Epic ou Riot, qui ne fournissent aucun historique de temps de jeu.",
                "Added on top of the time the launcher has measured. Useful for Epic or Riot, which provide no playtime history.",
                "Se suma al tiempo medido por el launcher. Útil para Epic o Riot, que no ofrecen historial.",
                "Wird zur vom Launcher gemessenen Zeit addiert. Nützlich für Epic oder Riot ohne Spielzeitverlauf."
              )}
            </p>
          </div>
        )}

        {/* Discord Rich Presence controls stay visible but unavailable when the integration is off. */}
        {!discordRpcEnabled && <div className="mb-3 flex flex-col items-start gap-1">
          <p className="text-[10px] text-white/40">{pick("Indisponible tant que Discord Rich Presence est désactivé.", "Unavailable while Discord Rich Presence is disabled.")}</p>
          <button type="button" onClick={onNavigateDiscordRpc} className="text-[10px] font-medium text-white/70 underline underline-offset-4 hover:text-white">{pick("Aller au switch Discord RPC", "Go to Discord RPC switch")}</button>
        </div>}
        <fieldset disabled={!discordRpcEnabled} className={`min-w-0 space-y-4 border-0 p-0 ${discordRpcEnabled ? "" : "opacity-40"}`}>
        <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-black/20 p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-white">{pick("Mode Discord Rich Presence", "Discord Rich Presence mode", "Modo Discord Rich Presence", "Discord-Rich-Presence-Modus")}</h3>
            {savingRpcMode && <span className="text-[10px] text-white/40">{pick("Enregistrement…", "Saving…", "Guardando…", "Speichern…")}</span>}
          </div>
          <div
            role="tablist"
            aria-label={pick("Mode Discord Rich Presence", "Discord Rich Presence mode", "Modo Discord Rich Presence", "Discord-Rich-Presence-Modus")}
            className="relative grid w-full grid-cols-3 rounded-full bg-white/[0.06] gl-track p-[3px]"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-[3px] left-[3px] transition-transform duration-300 ease-out"
              style={{
                width: "calc((100% - 6px) / 3)",
                transform: `translateX(${rpcMode === "native" ? 0 : rpcMode === "kami" ? 100 : 200}%)`,
              }}
            >
              <span className="block h-full rounded-full bg-white shadow-sm" />
            </span>
            {([
              ["native", pick("Aucun RPC", "No RPC", "Sin RPC", "Kein RPC")],
              ["kami", pick("RPC Kami", "Kami Launcher RPC", "RPC de Kami", "Kami-Launcher-RPC")],
              ["custom", pick("RPC personnalisé", "Custom RPC", "RPC personalizado", "Benutzerdefinierter RPC")],
            ] as const).map(([mode, label]) => {
              const active = rpcMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  disabled={savingRpcMode}
                  onClick={() => void handleRpcModeChange(mode)}
                  className={`relative z-[1] min-w-0 h-10 rounded-full px-1 text-[10px] font-semibold whitespace-nowrap transition-colors sm:px-2 sm:text-xs ${
                    active ? "text-zinc-950" : "text-white/60 hover:text-white"
                  } disabled:cursor-wait disabled:opacity-70`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {rpcMode === "native" && <p className="text-xs text-white/45">{pick("Kami n’envoie aucune présence pour ce jeu et laisse Discord afficher celle du jeu, si elle existe.", "Kami sends no presence for this game and lets Discord show the game’s own activity, if available.", "Kami no envía presencia para este juego y deja que Discord muestre la actividad propia del juego, si existe.", "Kami sendet für dieses Spiel keine Präsenz und überlässt Discord die Spielaktivität, falls vorhanden.")}</p>}
          {rpcMode === "custom" && !rpcProfile && <p className="text-xs text-amber-200/80">{pick("Configurez d’abord votre RPC personnalisé ci-dessous.", "Configure your custom RPC below first.", "Configura primero tu RPC personalizado abajo.", "Richte zuerst unten deinen benutzerdefinierten RPC ein.")}</p>}
          {rpcMode === "kami" && (
            <div className="space-y-3 rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
              <div>
                <div className="mb-2 text-xs font-medium text-white/75">{pick("Image principale affichée sur Discord", "Main image shown on Discord")}</div>
                <SlidingChoice<GameDiscordRpcKamiArtwork>
                  value={rpcKamiArtwork}
                  options={[
                    { value: "launcher", label: pick("Logo du lanceur", "Launcher logo") },
                    { value: "cover", label: pick("Jaquette du jeu", "Game cover") },
                    { value: "icon", label: pick("Icône du jeu", "Game icon") },
                  ]}
                  onChange={(next) => void handleRpcKamiOptionChange("artwork", next)}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white/75">{rpcKamiArtwork === "launcher" ? pick("Couleur du logo du lanceur", "Launcher logo colour") : pick("Couleur du petit logo Kami", "Small Kami logo colour")}</div>
                  <p className="mt-0.5 text-[10px] text-white/35">{pick("Ce choix remplace le réglage général pour ce jeu.", "This choice overrides the global setting for this game.")}</p>
                </div>
                <SlidingChoice<"dark" | "light">
                  value={rpcKamiArtwork === "launcher" ? rpcLauncherTheme : rpcSmallImageTheme}
                  options={[
                    { value: "dark", label: pick("Logo blanc", "White logo") },
                    { value: "light", label: pick("Logo noir", "Black logo") },
                  ]}
                  onChange={(next) => void handleRpcKamiOptionChange(
                    rpcKamiArtwork === "launcher" ? "launcher_theme" : "small_image_theme",
                    next,
                  )}
                />
              </div>
              {savingRpcKamiOption && <p className="text-[10px] text-white/40">{pick("Enregistrement…", "Saving…")}</p>}
            </div>
          )}
        </div>

        {/* Discord Rich Presence customization */}
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-white/60" />
              <h3 className="text-sm font-semibold text-white">
                {pick("Personnaliser Discord RPC", "Customize Discord Rich Presence", "Personalizar Discord RPC", "Discord RPC anpassen")}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onCustomizeRpc(game)}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-4 py-2 text-xs font-semibold text-white/85 transition hover:bg-white/[0.15]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {rpcProfile ? pick("Modifier la configuration", "Edit configuration", "Editar configuración", "Konfiguration bearbeiten") : pick("Configurer le RPC", "Configure RPC", "Configurar RPC", "RPC konfigurieren")}
            </button>
          </div>
          {rpcProfile ? (
            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-white/[0.08] bg-black/20 p-3 sm:grid-cols-2">
              {([
                [pick("Application ID", "Application ID", "Application ID", "Application ID"), rpcProfile.application_id || pick("ID Kami Launcher par défaut", "Kami Launcher default ID", "ID predeterminado de Kami Launcher", "Standard-ID von Kami Launcher")],
                [pick("Détails", "Details", "Detalles", "Details"), rpcProfile.details],
                [pick("État", "State", "Estado", "Status"), rpcProfile.state],
                [pick("Grande image", "Large image", "Imagen grande", "Großes Bild"), rpcProfile.large_image_url],
                [pick("Texte grande image", "Large image hover", "Texto imagen grande", "Text großes Bild"), rpcProfile.large_text],
                [pick("Petite image", "Small image", "Imagen pequeña", "Kleines Bild"), rpcProfile.small_image_url],
                [pick("Texte petite image", "Small image hover", "Texto imagen pequeña", "Text kleines Bild"), rpcProfile.small_text],
                [pick("Temps écoulé", "Elapsed time", "Tiempo transcurrido", "Verstrichene Zeit"), rpcProfile.show_elapsed_time ? pick("Affiché", "Shown", "Mostrado", "Angezeigt") : pick("Masqué", "Hidden", "Oculto", "Ausgeblendet")],
              ] as const).map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-white/35">{label}</div>
                  <div className="truncate text-xs text-white/75" title={value}>{value || "—"}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-white/45">
              {pick("Aucune configuration personnalisée. Personnalisez les informations et les images affichées sur votre profil Discord lorsque vous jouez à ce jeu.", "No custom configuration yet. Customize the information and images shown on your Discord profile while playing this game.", "Aún no hay configuración personalizada. Personaliza la información e imágenes de tu perfil de Discord al jugar.", "Noch keine eigene Konfiguration. Passe die Informationen und Bilder an, die Discord während des Spielens anzeigt.")}
            </p>
          )}
          <DiscordRpcPreview
            game={game}
            profile={rpcProfile}
            gameCoverUrl={rpcGameCoverUrl}
            gameIconUrl={rpcGameIconUrl}
            mode={rpcMode}
            kamiArtwork={rpcKamiArtwork}
            launcherTheme={rpcLauncherTheme}
            smallImageTheme={rpcSmallImageTheme}
            fallbackApplicationId={rpcFallbackApplicationId}
          />
        </div>
        </fieldset>
        {!isMacOS && (
          <>
            <div className="mt-6 border-t border-white/[0.08] pt-6">
              <FpsOverlayOptions
                key={game?.id ?? "no-game"}
                settings={fpsOverlaySettings}
                onUpdatePreferences={onUpdateFpsOverlayPreferences}
                title="Overlay FPS pour ce jeu"
                scopeLabel={fpsOverlayHasOverride ? "Personnalisation du jeu" : "Hérite des valeurs par défaut"}
                onReset={fpsOverlayHasOverride ? onResetFpsOverlayPreferences : undefined}
              />
            </div>
            {game && (
              <div className="mt-6 border-t border-white/[0.08] pt-6">
                <FpsBenchmarkPanel key={game.id} games={[game]} scope="game" showOverlayControls={false} onOpenPerformanceSettings={onOpenPerformanceSettings} />
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

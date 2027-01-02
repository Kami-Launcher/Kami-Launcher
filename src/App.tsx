import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import type {
  AppSettings,
  GameArtKind,
  IgdbGameMetadata,
  BoostPreset,
  BoostSettings,
  CaptureItem,
  CaptureSettings,
  Game,
  GameCollection,
  GameDiscordRpcProfile,
  GameDiscordRpcKamiArtwork,
  GameDiscordRpcKamiOption,
  LauncherPreferences,
  PlaytimeAnalytics,
  ProfileCustomization,
  ReplayStatus,
  SteamSocialData,
  ViewMode,
} from "./types";
import { api, playCaptureChime, resolveImageSrc, type UpdateCheckResult } from "./lib/tauri";
import { detectSystemLanguage, I18nProvider, normalizeLang, pickText, tr } from "./lib/i18n";
import { installSmoothWheelScroll } from "./lib/smoothScroll";
import { useGamepadNavigation } from "./lib/gamepadNav";
import { HeroBackdrop } from "./components/HeroBackdrop";
import { useSplashBackground } from "./lib/splashBackground";
import { HeroDetails } from "./components/HeroDetails";
import { HeroQuickDock } from "./components/HeroQuickDock";
import { LeftDock } from "./components/LeftDock";
import { TopBar } from "./components/TopBar";
import { FriendsDock } from "./components/FriendsDock";
import { GameContextMenu } from "./components/GameContextMenu";
import type { SettingsTab } from "./components/SettingsView";
import { BrandLogo } from "./components/BrandLogo";
import { dlog, watchFrames } from "./lib/debug";
import { restoreAppearanceProfile } from "./lib/appearanceProfile";
import { resolveVignette, useVignetteStore } from "./lib/vignette";
import { useApplyPanelGlass } from "./lib/panelGlass";
import { useDockLayoutValue } from "./lib/dockLayout";
import { useLocalPref } from "./lib/localPref";
import { getDiscordRpcCoverUrl, getDiscordRpcIconUrl } from "./lib/discordRpcArtwork";
import { ConfirmHost } from "./components/ConfirmHost";
import { LanguagePrompt } from "./components/LanguagePrompt";
import {
  DEFAULT_IDENTITIES, GAME_IDENTITY_KEY, applyGameIdentities, IDENTITY_VERSION, identityFromIgdb, identityQueries, needsArtRefresh, needsAutoIdentity, pickIgdbMatch,
  type GameIdentity,
} from "./lib/gameIdentity";
import { useThemeId } from "./lib/themeScope";
import { DockZones, heroFade } from "./components/DockZones";

const LibraryGrid = lazy(() => import("./components/LibraryGrid").then((m) => ({ default: m.LibraryGrid })));
const SettingsView = lazy(() => import("./components/SettingsView").then((m) => ({ default: m.SettingsView })));
const GameDossier = lazy(() => import("./components/GameDossier").then((m) => ({ default: m.GameDossier })));
const GameRpcEditor = lazy(() => import("./components/GameRpcEditor").then((m) => ({ default: m.GameRpcEditor })));
const CapturesView = lazy(() => import("./components/CapturesView").then((m) => ({ default: m.CapturesView })));

function renderReleaseNotesMarkdown(markdown: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const inline = (s: string) => {
    let v = esc(s);
    v = v.replace(/\x60([^\x60]+)\x60/g, '<code class="rounded bg-white/10 px-1 text-emerald-200">$1</code>');
    v = v.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="text-emerald-300 underline underline-offset-4">$1</a>');
    v = v.replace(/\*\*(.+?)\*\*/g, '<strong class="font-semibold text-white">$1</strong>');
    v = v.replace(/__(.+?)__/g, '<strong class="font-semibold text-white">$1</strong>');
    v = v.replace(/~~(.+?)~~/g, '<del>$1</del>');
    v = v.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    v = v.replace(/_([^_\n]+)_/g, '<em>$1</em>');
    return v;
  };
  const out: string[] = [];
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [], items: string[] = [], listTag = "", code: string[] = [], fenced = false;
  const flushPara = () => { if (para.length) out.push('<p class="my-3 leading-7">' + inline(para.join(" ")) + "</p>"); para = []; };
  const flushList = () => { if (items.length) out.push("<" + listTag + ' class="my-3 list-outside space-y-1.5 pl-6 ' + (listTag === "ol" ? "list-decimal" : "list-disc") + '">' + items.map(x => '<li class="pl-1 leading-7">' + inline(x) + "</li>").join("") + "</" + listTag + ">"); items = []; listTag = ""; };
  for (const line of lines) {
    if (fenced) { if (/^\s*\x60\x60\x60/.test(line)) { out.push('<pre class="my-4 overflow-x-auto rounded-xl bg-black/50 p-4 text-xs leading-6 text-emerald-100"><code>' + esc(code.join("\n")) + "</code></pre>"); code = []; fenced = false; } else code.push(line); continue; }
    if (/^\s*\x60\x60\x60/.test(line)) { flushPara(); flushList(); fenced = true; continue; }
    if (!line.trim()) { flushPara(); flushList(); continue; }
    const h = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (h) { flushPara(); flushList(); const tag = h[1].length <= 2 ? "h3" : "h4"; out.push('<' + tag + ' class="mt-6 mb-2 text-lg font-bold tracking-tight text-white">' + inline(h[2]) + "</" + tag + ">"); continue; }
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) { flushPara(); flushList(); out.push('<hr class="my-5 border-white/10" />'); continue; }
    const q = line.match(/^\s*>\s?(.*)$/);
    if (q) { flushPara(); flushList(); out.push('<blockquote class="my-3 border-l-2 border-emerald-400/50 pl-4 text-white/60">' + inline(q[1]) + "</blockquote>"); continue; }
    const li = line.match(/^\s*[-+*]\s+(.+)$/) || line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (li) { flushPara(); const tag = /^\s*\d/.test(line) ? "ol" : "ul"; if (listTag && listTag !== tag) flushList(); listTag = tag; items.push(li[1]); continue; }
    flushList(); para.push(line.trim());
  }
  if (fenced) out.push('<pre class="my-4 overflow-x-auto rounded-xl bg-black/50 p-4 text-xs"><code>' + esc(code.join("\n")) + "</code></pre>");
  flushPara(); flushList(); return out.join("");
}

const BACK_BUTTON_AUTO_HIDE_KEY = "game-launcher.back-button-auto-hide-seconds";
const BACK_BUTTON_AUTO_HIDE_OPTIONS = [0, 3, 5, 8, 15] as const;
const SETTINGS_TAB_MEMORY_KEY = "game-launcher.settings-last-tab";
const SETTINGS_TAB_MEMORY_SECONDS_KEY = "game-launcher.settings-tab-memory-seconds";
const SETTINGS_TAB_MEMORY_OPTIONS = [30, 60, 300, 900, 1800, 0] as const;
const SETTINGS_TAB_IDS: SettingsTab[] = [
  "account", "captures", "boost", "local", "saves", "appearance", "system", "about",
];

const DEMO_PAGE = typeof window === "undefined"
  ? null
  : new URLSearchParams(window.location.search).get("page");
const DEMO_PAGE_VIEW_MODES: Record<string, ViewMode> = {
  library: "library",
  activity: "activity",
  captures: "captures",
  appearance: "settings",
  boost: "settings",
  fps: "settings",
  saves: "settings",
};
const DEMO_PAGE_SETTINGS_TABS: Record<string, SettingsTab> = {
  activity: "activity",
  appearance: "appearance",
  boost: "boost",
  fps: "boost",
  saves: "saves",
};
const INITIAL_DEMO_VIEW_MODE: ViewMode = DEMO_PAGE
  ? (DEMO_PAGE_VIEW_MODES[DEMO_PAGE] ?? "hero")
  : "hero";
const INITIAL_DEMO_SETTINGS_TAB: SettingsTab = DEMO_PAGE
  ? (DEMO_PAGE_SETTINGS_TABS[DEMO_PAGE] ?? "account")
  : "account";

type NavigationSnapshot = {
  viewMode: ViewMode;
  settingsTab: SettingsTab;
  libraryFilter: "all" | "favorites";
  selectedGameId: string | null;
};

export default function App() {
  useEffect(() => {
    restoreAppearanceProfile();
    // Start the legacy Medal cache migration early, without blocking the UI.
    void api.medalPrepareCachePages().catch(() => undefined);
  }, []);
  const [rawGames, setGames] = useState<Game[]>([]);
  // Raised when EGData brought something new, so the open game page reads it again.
  const [epicMetadataVersion, setEpicMetadataVersion] = useState(0);
  // Names/artwork found on IGDB for games the launchers cannot describe (see lib/gameIdentity).
  const [gameIdentities, setGameIdentities] = useLocalPref<Record<string, GameIdentity>>(GAME_IDENTITY_KEY, DEFAULT_IDENTITIES);
  const identitiesRef = useRef(gameIdentities);
  identitiesRef.current = gameIdentities;
  const [runningGameIds, setRunningGameIds] = useState<Set<string>>(new Set());
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [rpcEditorGame, setRpcEditorGame] = useState<Game | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(INITIAL_DEMO_VIEW_MODE);
  const [libraryFilter, setLibraryFilter] = useState<"all" | "favorites">("all");
  const [showUninstalledSteam, setShowUninstalledSteam] = useState<boolean>(() => {
    try {
      return localStorage.getItem("game_launcher_show_uninstalled_steam") === "1";
    } catch {
      return false;
    }
  });
  const [settingsReady, setSettingsReady] = useState(false);
  const libraryOrderSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const customCollectionsSaveVersionRef = useRef(0);
  const favoriteOrderSaveVersionRef = useRef(0);
  const persistedCustomCollectionsRef = useRef<GameCollection[]>([]);
  const persistedFavoriteOrderRef = useRef<string[]>([]);
  const [uninstalledSteamGames, setUninstalledSteamGames] = useState<Game[]>([]);
  const [loadingUninstalled, setLoadingUninstalled] = useState(false);
  const [uninstalledSteamLoaded, setUninstalledSteamLoaded] = useState(false);
  const [settings, setSettings] = useState<AppSettings>({
    steam_api_key: "",
    steam_id: "",
    favorites: [],
    custom_collections: [],
    custom_games: [],
    activity_log: {},
    game_daily_playtime: {},
    accent_palette: "mono",
    show_friends: true,
    show_favorites_bar: true,
    show_profile_pill: true,
    show_hero_teaser: true,
    right_list_count: 6,
    glass_intensity: "normal",
    hero_vignette: "normal",
    reduced_motion: false,
    default_sort: "recent",
    hide_unplayed_quick: false,
    minimize_on_launch: false,
    fps_overlay_auto_game: true,
    fps_overlay_show_on_game_launch: false,
    fps_overlay_background_opacity: 0.88,
    fps_overlay_text_opacity: 0.88,
    fps_overlay_layout: [
      ["current_fps", "average_fps", "one_percent_low", "gpu_temperature"],
      ["gpu_usage", "gpu_vram", "cpu_usage", "ram_usage"],
    ],
    fps_overlay_scale: 1,
    fps_overlay_position_x: null,
    fps_overlay_position_y: null,
    process_poll_secs: 3,
    language: detectSystemLanguage(),
    custom_heroes: {},
    custom_covers: {},
    custom_logos: {},
    custom_icons: {},
    playtime_offsets: {},
    hero_shuffle_images: {},    capture: {
      enabled: true,
      clip_hotkey: "F9",
      screenshot_hotkey: "F8",
      bookmark_hotkey: "F10",
      replay_duration: 30,
      fps: 60,
      codec: "h264",
      quality: "medium",
      resolution: "native",
      include_cursor: true,
      auto_start_replay: false,
      auto_record_on_game: true,
      auto_clip_achievements: true,
      auto_clip_cs2_gsi: false,
      auto_clip_dota2_gsi: false,
      auto_clip_ocr: true,
      auto_clip_lol_api: true,
      auto_clip_cooldown_secs: 25,
      sound_feedback: true,
      custom_captures_dir: "",
      audio_device: "auto",
      mic_device: "none",
      mic_noise_suppression: true,
      max_storage_gb: 0,
      overlay_enabled: true,
      overlay_position: "top-right",
      medal_sync_pages: 3,
    },
  });
  const games = useMemo(
    () => applyGameIdentities(rawGames, gameIdentities, { cover: settings.custom_covers ?? {}, logo: settings.custom_logos ?? {}, hero: settings.custom_heroes ?? {} }),
    [rawGames, gameIdentities, settings.custom_covers, settings.custom_logos, settings.custom_heroes]
  );
  const discordRpcCoverUrls = useMemo(() => {
    const urls: Record<string, string> = {};
    for (const game of games) {
      const candidate = getDiscordRpcCoverUrl(game, settings.custom_covers?.[game.id]);
      if (candidate) urls[game.id] = candidate;
    }
    return urls;
  }, [games, settings.custom_covers]);

  const discordRpcIconUrls = useMemo(() => {
    const urls: Record<string, string> = {};
    for (const game of games) {
      const candidate = getDiscordRpcIconUrl(game, settings.custom_icons?.[game.id]);
      if (candidate) urls[game.id] = candidate;
    }
    return urls;
  }, [games, settings.custom_icons]);

  useEffect(() => {
    if (!settingsReady || games.length === 0) return;
    // Serialize these settings writes: both commands persist the full settings object.
    void api.syncDiscordRpcCoverUrls(discordRpcCoverUrls)
      .then(() => api.syncDiscordRpcIconUrls(discordRpcIconUrls))
      .catch(() => {
        // RPC art synchronization is best-effort; library and launch behavior stay independent.
      });
  }, [settingsReady, games.length, discordRpcCoverUrls, discordRpcIconUrls]);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(INITIAL_DEMO_SETTINGS_TAB);
  const [gamepadNavigationEnabled, setGamepadNavigationEnabled] = useState(true);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const vignetteStore = useVignetteStore();
  useApplyPanelGlass();
  // Only these values matter here: the App must not re-render each time a dock slides or is pushed aside.
  const capQuick = useDockLayoutValue((layout) => layout.caps.quick);
  const capQuick2 = useDockLayoutValue((layout) => layout.caps.quick2);
  const friendsZone = useDockLayoutValue((layout) => layout.zones.friends);
  // The quick dock on the home page and the one shown at the top of other pages are two separate choices.
  const [homeDockEnabled] = useLocalPref<boolean>("game-launcher.home-dock", true);
  const [otherDockEnabled] = useLocalPref<boolean>("game-launcher.dock-other-pages", true);
  const [keepPageLevel, setKeepPageLevel] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("game-launcher.keep-page-level") !== "0";
    } catch {
      return true;
    }
  });
  const handleKeepPageLevelChange = useCallback((value: boolean) => {
    setKeepPageLevel(value);
    try { window.localStorage.setItem("game-launcher.keep-page-level", value ? "1" : "0"); } catch { /* keep in memory */ }
  }, []);
  const [showHiddenSection, setShowHiddenSection] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("game-launcher.show-hidden-section") === "1";
    } catch {
      return false;
    }
  });
  const handleShowHiddenSectionChange = useCallback((value: boolean) => {
    setShowHiddenSection(value);
    try { window.localStorage.setItem("game-launcher.show-hidden-section", value ? "1" : "0"); } catch { /* keep in memory */ }
  }, []);
  const [navMode, setNavMode] = useState<"back" | "arrows">(() => {
    try {
      return window.localStorage.getItem("game-launcher.nav-mode") === "arrows" ? "arrows" : "back";
    } catch {
      return "back";
    }
  });
  const handleNavModeChange = useCallback((mode: "back" | "arrows") => {
    setNavMode(mode);
    try { window.localStorage.setItem("game-launcher.nav-mode", mode); } catch { /* keep in memory */ }
  }, []);
  const [backButtonVisible, setBackButtonVisible] = useState(false);
  const [backButtonActivity, setBackButtonActivity] = useState(0);
  const [backButtonAutoHideSeconds, setBackButtonAutoHideSeconds] = useState<number>(() => {
    try {
      const stored = window.localStorage.getItem(BACK_BUTTON_AUTO_HIDE_KEY);
      const parsed = stored === null ? 5 : Number(stored);
      return BACK_BUTTON_AUTO_HIDE_OPTIONS.includes(parsed as (typeof BACK_BUTTON_AUTO_HIDE_OPTIONS)[number])
        ? parsed
        : 5;
    } catch {
      return 5;
    }
  });
  const [settingsTabMemorySeconds, setSettingsTabMemorySeconds] = useState<number>(() => {
    try {
      const stored = window.localStorage.getItem(SETTINGS_TAB_MEMORY_SECONDS_KEY);
      const parsed = stored === null ? 300 : Number(stored);
      return SETTINGS_TAB_MEMORY_OPTIONS.includes(parsed as (typeof SETTINGS_TAB_MEMORY_OPTIONS)[number])
        ? parsed
        : 300;
    } catch {
      return 300;
    }
  });
  const navigationHistoryRef = useRef<NavigationSnapshot[]>([]);
  const forwardHistoryRef = useRef<NavigationSnapshot[]>([]);
  const restoringNavigationRef = useRef(false);
  const previousNavigationSnapshotRef = useRef<NavigationSnapshot>({
    viewMode,
    settingsTab,
    libraryFilter: "all",
    selectedGameId: null,
  });
  const prevViewRef = useRef<ViewMode>(viewMode);
  // Overlay -> overlay swaps are instant; only hero <-> overlay fades
  const [nav, setNav] = useState({ cur: viewMode, instant: false });
  if (nav.cur !== viewMode) {
    setNav({ cur: viewMode, instant: nav.cur !== "hero" && viewMode !== "hero" });
  }
  const prevSelectedGameRef = useRef<string | null>(null);
  useEffect(() => {
    const from = prevViewRef.current;
    if (from !== viewMode) {
      if (from === "settings" && viewMode !== "settings") {
        try {
          localStorage.setItem(SETTINGS_TAB_MEMORY_KEY, JSON.stringify({
            tab: previousNavigationSnapshotRef.current.settingsTab,
            leftAt: Date.now(),
          }));
        } catch {
          // The in-memory navigation history still works if storage is unavailable.
        }
      }

      if (restoringNavigationRef.current) {
        restoringNavigationRef.current = false;
      } else {
        navigationHistoryRef.current.push(previousNavigationSnapshotRef.current);
        // A new visit replaces whatever "forward" used to point to.
        forwardHistoryRef.current = [];
        setCanGoForward(false);
        if (navigationHistoryRef.current.length > 40) {
          navigationHistoryRef.current.shift();
        }
        setBackButtonActivity((activity) => activity + 1);
      }

      dlog("nav", `view ${from} -> ${viewMode}`, { settingsTab });
      watchFrames(`${from}->${viewMode}`);
      if (
        from !== "hero" &&
        viewMode === "hero" &&
        prevSelectedGameRef.current === selectedGameId
      ) {
        setHeroSelectionNonce((n) => n + 1);
      }
      prevViewRef.current = viewMode;
      setCanGoBack(navigationHistoryRef.current.length > 0);
    }
    restoringNavigationRef.current = false;

    previousNavigationSnapshotRef.current = {
      viewMode,
      settingsTab,
      libraryFilter,
      selectedGameId,
    };
    prevSelectedGameRef.current = selectedGameId;
  }, [viewMode, settingsTab, libraryFilter, selectedGameId]);

  useEffect(() => {
    if (!canGoBack) {
      setBackButtonVisible(false);
      return;
    }

    setBackButtonVisible(true);
    if (backButtonAutoHideSeconds === 0) return;

    const timer = window.setTimeout(() => {
      setBackButtonVisible(false);
    }, backButtonAutoHideSeconds * 1000);

    return () => window.clearTimeout(timer);
  }, [canGoBack, backButtonActivity, backButtonAutoHideSeconds]);

  const handleBackButtonAutoHideChange = useCallback((seconds: number) => {
    if (!BACK_BUTTON_AUTO_HIDE_OPTIONS.includes(seconds as (typeof BACK_BUTTON_AUTO_HIDE_OPTIONS)[number])) {
      return;
    }
    setBackButtonAutoHideSeconds(seconds);
    try {
      window.localStorage.setItem(BACK_BUTTON_AUTO_HIDE_KEY, String(seconds));
    } catch {
      // Keep the in-memory preference if local storage is unavailable.
    }
  }, []);

  const handleSettingsTabMemoryChange = useCallback((seconds: number) => {
    if (!SETTINGS_TAB_MEMORY_OPTIONS.includes(seconds as (typeof SETTINGS_TAB_MEMORY_OPTIONS)[number])) {
      return;
    }
    setSettingsTabMemorySeconds(seconds);
    try {
      localStorage.setItem(SETTINGS_TAB_MEMORY_SECONDS_KEY, String(seconds));
    } catch {
      // Keep the in-memory preference if local storage is unavailable.
    }
  }, []);

  const openSettings = useCallback((requestedTab?: SettingsTab) => {
    if (viewMode === "settings") {
      if (requestedTab) setSettingsTab(requestedTab);
      return;
    }

    let targetTab = requestedTab ?? "account";
    if (!requestedTab) {
      try {
        const raw = localStorage.getItem(SETTINGS_TAB_MEMORY_KEY);
        const saved = raw ? JSON.parse(raw) as { tab?: unknown; leftAt?: unknown } : null;
        const validTab = saved && SETTINGS_TAB_IDS.includes(saved.tab as SettingsTab);
        const validTimestamp = saved && typeof saved.leftAt === "number" && Number.isFinite(saved.leftAt);
        const ageMs = validTimestamp ? Date.now() - (saved!.leftAt as number) : Number.POSITIVE_INFINITY;
        const withinDelay = settingsTabMemorySeconds === 0 || ageMs <= settingsTabMemorySeconds * 1000;

        if (validTab && validTimestamp && ageMs >= 0 && withinDelay) {
          targetTab = saved!.tab as SettingsTab;
        } else {
          localStorage.removeItem(SETTINGS_TAB_MEMORY_KEY);
        }
      } catch {
        try { localStorage.removeItem(SETTINGS_TAB_MEMORY_KEY); } catch { /* Ignore storage errors. */ }
      }
    }

    setSettingsTab(targetTab);
    setViewMode("settings");
  }, [viewMode, settingsTabMemorySeconds]);
  const navigateToDiscordRpcSwitch = useCallback(() => {
    openSettings("system");
    window.setTimeout(() => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          document.getElementById("discord-rpc-toggle")?.scrollIntoView({ behavior: "smooth", block: "center" });
          const row = document.getElementById("discord-rpc-integration-row");
          if (!row) return;
          const highlightClasses = [
            "border-indigo-300/80",
            "bg-indigo-400/15",
            "shadow-[0_0_0_1px_rgba(165,180,252,0.35),0_0_28px_rgba(129,140,248,0.55)]",
            "ring-2",
            "ring-indigo-300/40",
          ];
          row.classList.add(...highlightClasses);
          window.setTimeout(() => row.classList.remove(...highlightClasses), 3500);
        });
      });
    }, 1100);
  }, [openSettings]);

  // Back / forward share one routine. The "live" snapshot is updated synchronously here (not only in
  // the effect) so that very fast successive clicks always start from the page really being shown.
  const restoreSnapshot = useCallback((target: NavigationSnapshot, direction: "back" | "forward") => {
    const current = previousNavigationSnapshotRef.current;
    if (direction === "back") {
      forwardHistoryRef.current.push(current);
    } else {
      navigationHistoryRef.current.push(current);
    }
    // Only a real page change goes through the history effect; otherwise the flag would stay armed
    // and swallow the next genuine navigation.
    restoringNavigationRef.current = target.viewMode !== current.viewMode;
    previousNavigationSnapshotRef.current = target;
    setBackButtonActivity((activity) => activity + 1);
    setSettingsTab(target.settingsTab);
    setLibraryFilter(target.libraryFilter);
    setSelectedGameId(target.selectedGameId);
    setViewMode(target.viewMode);
    setCanGoBack(navigationHistoryRef.current.length > 0);
    setCanGoForward(forwardHistoryRef.current.length > 0);
  }, []);
  const handleNavigateBack = useCallback(() => {
    const previous = navigationHistoryRef.current.pop();
    if (!previous) {
      setCanGoBack(false);
      return;
    }
    restoreSnapshot(previous, "back");
  }, [restoreSnapshot]);
  const handleNavigateForward = useCallback(() => {
    const next = forwardHistoryRef.current.pop();
    if (!next) {
      setCanGoForward(false);
      return;
    }
    restoreSnapshot(next, "forward");
  }, [restoreSnapshot]);
  useEffect(() => {
    dlog("nav", `settingsTab = ${settingsTab}`);
  }, [settingsTab]);
  const [analytics, setAnalytics] = useState<PlaytimeAnalytics>({
    daily_totals: {},
    game_daily_minutes: {},
    hourly_matrix: [
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
    ],
    total_sessions: 0,
    avg_session_mins: 0,
    recent_sessions: [],
  });
  const [steamPath, setSteamPath] = useState<string | null>(null);
  const [epicPath, setEpicPath] = useState<string | null>(null);
  const [social, setSocial] = useState<SteamSocialData | null>(null);
  const [socialLoading, setSocialLoading] = useState(false);
  const [refreshingLibrary, setRefreshingLibrary] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [justLaunched, setJustLaunched] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const splashBackground = useSplashBackground();
  // Schedule the reveal immediately after React commits the startup splash.
  // A hidden macOS WebView can pause requestAnimationFrame, so keep a short
  // timer fallback instead of making window visibility depend on animation frames.
  useLayoutEffect(() => {
    let cancelled = false;
    let revealed = false;
    let firstFrame = 0;
    let secondFrame = 0;

    const reveal = () => {
      if (cancelled || revealed) return;
      revealed = true;
      void api.revealMainWindow().catch((error) => {
        dlog("startup", "Could not reveal main window", String(error));
      });
    };

    firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(reveal);
    });
    const fallbackTimer = window.setTimeout(reveal, 180);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
      window.clearTimeout(fallbackTimer);
    };
  }, []);
  // The colour painted before the app loaded (public/boot.js) is no longer needed once the app itself is drawn.
  useEffect(() => { if (!initialLoading) document.documentElement.style.removeProperty("background"); }, [initialLoading]);
  // On a light loading background, the bar and text turn dark too.
  const splashLight = splashBackground?.light ?? false;
  const [bootMessage, setBootMessage] = useState(() =>
    pickText(
      detectSystemLanguage(),
      "Détection des jeux...",
      "Detecting games...",
      "Detectando juegos...",
      "Spiele werden erkannt..."
    )
  );
  const [captures, setCaptures] = useState<CaptureItem[]>([]);
  const [replayStatus, setReplayStatus] = useState<ReplayStatus>({
    active: false,
    encoder: "",
    ffmpeg_available: true,
    replay_duration: 30,
    fps: 60,
    clip_hotkey: "F9",
    screenshot_hotkey: "F8",
    bookmark_hotkey: "F10",
    buffered_secs: 0,
    audio_active: false,
    mic_active: false,
    audio_device: "",
    active_game: null,
    last_error: null,
    last_event: null,
  });
  const [togglingReplay, setTogglingReplay] = useState(false);
  const [savingClip, setSavingClip] = useState(false);
  const [takingScreen, setTakingScreen] = useState(false);
  const [heroSelectionNonce, setHeroSelectionNonce] = useState(0);
  const [heroScrolled, setHeroScrolled] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [releaseNotesPopup, setReleaseNotesPopup] = useState<UpdateCheckResult | null>(null);
  const heroScrollRef = useRef<HTMLDivElement>(null);
  const heroTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const heroMouseDragStartRef = useRef<{ x: number; y: number } | null>(null);
  const activeLibraryScansRef = useRef(0);

  const lang = normalizeLang(settings.language);
  const pick = (fr: string, en: string, es?: string, de?: string) =>
    pickText(lang, fr, en, es, de);

  const showToast = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3200);
  }, []);

  const loadUninstalledSteam = useCallback(async (notify = false) => {
    setLoadingUninstalled(true);
    try {
      const list = await api.getUninstalledSteamGames();
      setUninstalledSteamGames(list);
      setUninstalledSteamLoaded(true);
      if (notify) {
        showToast(
          list.length > 0
            ? pick(
                `${list.length} jeu(x) Steam non installé(s) détecté(s)`,
                `Found ${list.length} uninstalled Steam game(s)`
              )
            : pick(
                "Aucun jeu Steam non installé détecté dans le cache local",
                "No uninstalled Steam games found in the local cache"
              )
        );
      }
    } catch (error) {
      setUninstalledSteamLoaded(true);
      if (notify) showToast(`${pick("Erreur Steam", "Steam error")}: ${String(error)}`);
    } finally {
      setLoadingUninstalled(false);
    }
  }, [pick, showToast]);

  useEffect(() => {
    if (
      viewMode === "library" &&
      showUninstalledSteam &&
      !uninstalledSteamLoaded &&
      !loadingUninstalled
    ) {
      void loadUninstalledSteam(false);
    }
  }, [viewMode, showUninstalledSteam, uninstalledSteamLoaded, loadingUninstalled, loadUninstalledSteam]);

  const handleToggleShowUninstalled = useCallback(() => {
    const next = !showUninstalledSteam;
    setShowUninstalledSteam(next);
    if (!next) setUninstalledSteamLoaded(false);
    try {
      localStorage.setItem("game_launcher_show_uninstalled_steam", next ? "1" : "0");
    } catch {
      // Ignore unavailable local storage.
    }
    if (next && !uninstalledSteamLoaded) {
      void loadUninstalledSteam(true);
    }
  }, [showUninstalledSteam, uninstalledSteamLoaded, loadUninstalledSteam]);

  const loadLibrary = useCallback(async () => {
    activeLibraryScansRef.current += 1;
    setRefreshingLibrary(true);
    const scanStartedAt = Date.now();
    const pending = new Set<string>();

    // Apply each result as soon as it arrives instead of making the whole UI
    // wait for the slowest library/statistics probe.
    const load = <T,>(name: string, request: () => Promise<T>, apply: (value: T) => void) => {
      pending.add(name);
      return Promise.resolve()
        .then(request)
        .then(apply)
        .catch((error) => {
          dlog("startup", `${name} loading failed`, String(error));
        })
        .finally(() => pending.delete(name));
    };

    try {
      const tasks = [
        load("games", () => api.getGames(), (fetchedGames) => {
          setGames(fetchedGames);
          setSelectedGameId((prev) => {
            if (prev && fetchedGames.some((game) => game.id === prev)) return prev;
            return fetchedGames[0]?.id ?? null;
          });
        }),
        load("settings", () => api.getSettings(), (loadedSettings) => {
          persistedCustomCollectionsRef.current = loadedSettings.custom_collections ?? [];
          persistedFavoriteOrderRef.current = loadedSettings.favorites ?? [];
          setSettings(loadedSettings);
        }).finally(() => setSettingsReady(true)),
        load("Steam path", () => api.getSteamPath(), setSteamPath),
        load("Epic path", () => api.getEpicPath(), setEpicPath),
        load("playtime analytics", () => api.getPlaytimeAnalytics(), setAnalytics),
      ];

      // A stalled native scan must never leave the startup splash on screen
      // forever. Slow commands remain active and still update the UI when done.
      const startupDeadline = new Promise<void>((resolve) => {
        window.setTimeout(() => {
          if (pending.size > 0) {
            dlog("startup", "Loading deadline reached; continuing with pending tasks", [...pending]);
          }
          setSettingsReady(true);
          resolve();
        }, 12_000);
      });
      await Promise.race([Promise.all(tasks).then(() => undefined), startupDeadline]);
      setSettingsReady(true);
    } finally {
      // Keep the visual scan indicator on screen long enough to be perceived,
      // even when the parallel library scan completes very quickly.
      const minIndicatorDurationMs = 350;
      const remainingMs = minIndicatorDurationMs - (Date.now() - scanStartedAt);
      if (remainingMs > 0) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, remainingMs));
      }

      activeLibraryScansRef.current = Math.max(0, activeLibraryScansRef.current - 1);
      if (activeLibraryScansRef.current === 0) {
        setRefreshingLibrary(false);
      }
    }
  }, []);

  const loadRunningGames = useCallback(async () => {
    try {
      const ids = await api.getRunningGames();
      setRunningGameIds(new Set(ids));
    } catch {
      // Ignore transient process polling errors
    }
  }, []);

  const loadSocial = useCallback(async () => {
    setSocialLoading(true);
    try {
      const data = await api.getSteamSocial();
      setSocial(data);
    } catch {
      // Silently ignore network issues; local info remains available
    } finally {
      setSocialLoading(false);
    }
  }, []);

  const loadCaptures = useCallback(async () => {
    try {
      // Import newly-created screenshots from every detected Prism instance before listing captures.
      await api.syncAllPrismInstanceScreenshots().catch((error) =>
        dlog("captures", "Minecraft screenshot sync skipped", error)
      );
      const [items, status] = await Promise.all([
        api.listCaptures(),
        api.getReplayStatus(),
      ]);
      dlog("captures", "list loaded", { count: items.length, replayActive: status.active });
      setCaptures(items);
      setReplayStatus(status);
    } catch (e) {
      dlog("captures", "list load failed", e);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const boot = async () => {
      const minDelay = new Promise<void>((resolve) => setTimeout(resolve, 650));
      setBootMessage(
        pick(
          "Scan des bibliothèques PC...",
          "Scanning PC game libraries...",
          "Escaneando bibliotecas de PC...",
          "PC-Bibliotheken werden gescannt..."
        )
      );
      await Promise.all([loadLibrary(), minDelay]);
      if (!active) return;
      setBootMessage(
        pick(
          "Préparation de l'interface...",
          "Preparing interface...",
          "Preparando la interfaz...",
          "Oberfläche wird vorbereitet..."
        )
      );
      setInitialLoading(false);
    };
    void boot();
    void loadSocial();
    void loadRunningGames();
    void loadCaptures();
    return () => {
      active = false;
    };
  }, [loadLibrary, loadSocial, loadRunningGames, loadCaptures]);

  // Keep the native tray's favorite-game submenu in sync with the library and favorite toggles.
  useEffect(() => {
    if (initialLoading) return;

    const knownGames = new Map<string, Game>();
    for (const game of [...games, ...uninstalledSteamGames]) {
      knownGames.set(game.id, game);
    }
    const favoriteGames = settings.favorites.flatMap((gameId) => {
      const game = knownGames.get(gameId);
      return game ? [{ ...game, is_favorite: true }] : [];
    });

    void api.syncTrayFavorites(favoriteGames).catch((error) => {
      dlog("tray", "Could not sync favorite games with tray menu", error);
    });
  }, [games, uninstalledSteamGames, settings.favorites, settings.tray_pinned_favorites, initialLoading, settings.language]);

  // Inertial wheel smoothing across every scrollable container
  useEffect(() => {
    return installSmoothWheelScroll(!(settings.reduced_motion ?? false));
  }, [settings.reduced_motion]);

  // Block F11 fullscreen globally and close active overlays with Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F11") {
        e.preventDefault();
        return;
      }
      if (e.key !== "Escape" || viewMode === "hero") return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        (e.target as HTMLElement).blur();
        return;
      }
      setViewMode("hero");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [viewMode]);

  // Listen to global hotkey captures & runtime events emitted from Rust
  useEffect(() => {
    const unlistenCreated = listen<CaptureItem>("capture-created", (event) => {
      setCaptures((prev) => {
        if (prev.some((c) => c.id === event.payload.id)) return prev;
        return [event.payload, ...prev];
      });
    });

    const unlistenNotice = listen<{
      message: string;
      kind: string;
      play_sound: boolean;
    }>("capture-notice", (event) => {
      showToast(event.payload.message);
      if (event.payload.play_sound) {
        if (event.payload.kind === "clip") playCaptureChime("clip");
        else if (event.payload.kind === "screenshot") playCaptureChime("screenshot");
      }
    });

    const unlistenPlaytime = listen("playtime-updated", () => {
      void loadLibrary();
    });

    // Thumbnails finished generating in the background: swap them in without the refresh spinner
    const unlistenThumbs = listen("thumbs-updated", () => {
      void api.getGames().then(setGames).catch(() => {});
    });

    // EGData answered for new Epic games: show their names and pictures, and reload the open game page.
    const unlistenEpic = listen("epic-metadata-updated", () => {
      void api.getGames().then(setGames).catch(() => {});
      setEpicMetadataVersion((version) => version + 1);
    });

    const unlistenReplay = listen<ReplayStatus>(
      "replay-status-changed",
      (event) => {
        setReplayStatus(event.payload);
      }
    );

    return () => {
      void unlistenCreated.then((fn) => fn());
      void unlistenNotice.then((fn) => fn());
      void unlistenPlaytime.then((fn) => fn());
      void unlistenReplay.then((fn) => fn());
      void unlistenThumbs.then((fn) => fn());
      void unlistenEpic.then((fn) => fn());
    };
  }, [showToast, loadLibrary]);

  // Poll running Steam / local .exe processes at user-configured interval
  useEffect(() => {
    const pollMs = Math.max(2, Math.min(15, settings.process_poll_secs ?? 3)) * 1000;
    const interval = setInterval(() => {
      void loadRunningGames();
    }, pollMs);
    return () => clearInterval(interval);
  }, [loadRunningGames, settings.process_poll_secs]);

  // Auto-refresh Steam profile & friends every 60 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      void loadSocial();
    }, 60_000);
    return () => clearInterval(interval);
  }, [loadSocial]);

  // Refresh the capture library while it is open so new Minecraft screenshots appear automatically.
  useEffect(() => {
    if (viewMode !== "captures") return;
    void loadCaptures();
    const timer = window.setInterval(() => void loadCaptures(), 30000);
    return () => window.clearInterval(timer);
  }, [viewMode, loadCaptures]);

  // Live telemetry polling while Captures overlay is open (buffered seconds, active game, audio state)
  useEffect(() => {
    if (viewMode !== "captures") return;
    const sync = () => {
      void api
        .getReplayStatus()
        .then((st) => {
          dlog("captures", "status poll", { active: st.active, buffered: st.buffered_secs, event: st.last_event });
          setReplayStatus(st);
        })
        .catch((e) => dlog("captures", "status poll failed", e));
    };
    sync();
    const interval = setInterval(sync, 4_000);
    return () => clearInterval(interval);
  }, [viewMode]);

  const sortedGames = useMemo(() => {
    const mode = settings.default_sort ?? "recent";
    const copy = [...games];
    copy.sort((a, b) => {
      if (mode === "name") return a.name.localeCompare(b.name);
      if (mode === "playtime") {
        return b.playtime_minutes - a.playtime_minutes || a.name.localeCompare(b.name);
      }
      if (mode === "size") {
        return b.size_on_disk - a.size_on_disk || a.name.localeCompare(b.name);
      }
      return b.last_played - a.last_played || a.name.localeCompare(b.name);
    });
    return copy;
  }, [games, settings.default_sort]);

  const visibleGames = useMemo(
    () => sortedGames.filter((game) => !(settings.hidden_game_ids ?? []).includes(game.id)),
    [sortedGames, settings.hidden_game_ids]
  );

  const quickListGames = useMemo(() => {
    if (!settings.hide_unplayed_quick) return visibleGames;
    const played = visibleGames.filter(
      (g) => g.last_played > 0 || g.playtime_minutes > 0 || g.source !== "steam"
    );
    return played.length > 0 ? played : visibleGames;
  }, [visibleGames, settings.hide_unplayed_quick]);

  const selectedGame = useMemo(
    () =>
      visibleGames.find((g) => g.id === selectedGameId) ??
      uninstalledSteamGames.find((g) => g.id === selectedGameId && !(settings.hidden_game_ids ?? []).includes(g.id)) ??
      visibleGames[0] ??
      null,
    [visibleGames, uninstalledSteamGames, selectedGameId, settings.hidden_game_ids]
  );

  const quickDockGames = useMemo(() => {
    const favoriteMap = new Map(visibleGames.filter((g) => g.is_favorite).map((g) => [g.id, g]));
    const favs = (settings.favorites ?? []).map((id) => favoriteMap.get(id)).filter((g): g is Game => Boolean(g));
    for (const g of favoriteMap.values()) if (!favs.some((fav) => fav.id === g.id)) favs.push(g);
    const seen = new Set(favs.map((g) => g.id));
    const merged = [...favs];
    for (const g of quickListGames) {
      if (!seen.has(g.id)) {
        merged.push(g);
        seen.add(g.id);
      }
    }
    const configured = Math.min(16, Math.max(4, settings.right_list_count ?? 10));
    const limit = Math.min(16, Math.max(favs.length, configured));
    // Squeezed when the window is too small (never saved).
    return merged.slice(0, Math.min(limit, capQuick ?? 99));
  }, [visibleGames, quickListGames, settings.favorites, settings.right_list_count, capQuick]);

  // The dock of the other pages has its own number of icons.
  const [otherDockCount, setOtherDockCount] = useLocalPref<number>("game-launcher.other-dock-count", 8);
  const otherDockGames = useMemo(() => {
    const favoriteMap = new Map(visibleGames.filter((g) => g.is_favorite).map((g) => [g.id, g]));
    const favs = (settings.favorites ?? []).map((id) => favoriteMap.get(id)).filter((g): g is Game => Boolean(g));
    for (const g of favoriteMap.values()) if (!favs.some((fav) => fav.id === g.id)) favs.push(g);
    const seen = new Set(favs.map((g) => g.id));
    const merged = [...favs];
    for (const g of quickListGames) {
      if (!seen.has(g.id)) {
        merged.push(g);
        seen.add(g.id);
      }
    }
    const configured = Math.min(16, Math.max(4, otherDockCount));
    return merged.slice(0, Math.min(16, Math.max(favs.length, configured), capQuick2 ?? 99));
  }, [visibleGames, quickListGames, settings.favorites, otherDockCount, capQuick2]);

  // Move through the same ordered games shown in the top quick dock.
  const stepQuickDockGame = useCallback((delta: number) => {
    if (quickDockGames.length < 2) return;
    const currentIndex = quickDockGames.findIndex((game) => game.id === selectedGameId);
    const baseIndex = currentIndex >= 0 ? currentIndex : 0;
    const nextIndex = (baseIndex + delta + quickDockGames.length) % quickDockGames.length;
    const nextGame = quickDockGames[nextIndex];
    if (!nextGame || nextGame.id === selectedGameId) return;
    setSelectedGameId(nextGame.id);
    setHeroSelectionNonce((nonce) => nonce + 1);
    if (!keepPageLevel) heroScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }, [quickDockGames, selectedGameId, keepPageLevel]);

  useGamepadNavigation(gamepadNavigationEnabled, () => {
    openSettings("system");
  }, (delta) => {
    if (viewMode !== "hero") return false;
    stepQuickDockGame(delta);
    return true;
  });

  const hasFriends = Boolean(
    (settings.show_friends ?? true) && ((social?.all_friends?.length ?? 0) > 0 || (social?.friends?.length ?? 0) > 0)
  );
  // Right-hand padding bookkeeping: true while the friends column sits on the right edge (arrows line up with it).
  const hasFriendsDock = hasFriends && friendsZone === "right";

  const handlePlay = async (game: Game) => {
    if (game.source === "steam" && !game.install_dir && game.appid) {
      try {
        await api.installSteamGame(game.appid);
        showToast(
          pick(
            `Installation Steam ouverte pour ${game.name}`,
            `Opened Steam install for ${game.name}`
          )
        );
      } catch (error) {
        showToast(`${pick("Erreur", "Error")}: ${String(error)}`);
      }
      return;
    }

    setLaunching(true);
    try {
      await api.launchGame(game.id, game.source, game.exe_path);
      setJustLaunched(true);
      showToast(
        pick(
          `Lancement de ${game.name}`,
          `Launching ${game.name}`,
          `Iniciando ${game.name}`,
          `Starte ${game.name}`
        )
      );
      setTimeout(() => setJustLaunched(false), 2500);
      setTimeout(() => void loadRunningGames(), 1500);
      const updatedSettings = await api.getSettings();
      setSettings(updatedSettings);
      if (updatedSettings.minimize_on_launch) {
        void getCurrentWindow().minimize();
      }
    } catch (err) {
      showToast(
        `${pick("Erreur", "Error", "Error", "Fehler")}: ${String(err)}`
      );
    } finally {
      setLaunching(false);
    }
  };

  const handleStop = async (game: Game) => {
    setStopping(true);
    try {
      await api.stopGame(game.id, game.source, game.exe_path);
      showToast(
        pick(
          `${game.name} arrêté`,
          `${game.name} stopped`,
          `${game.name} detenido`,
          `${game.name} beendet`
        )
      );
      await loadRunningGames();
    } catch (err) {
      showToast(
        `${pick("Erreur arrêt", "Stop error", "Error al detener", "Stopp-Fehler")}: ${String(err)}`
      );
    } finally {
      setStopping(false);
    }
  };

  const handleToggleFavorite = async (game: Game) => {
    try {
      const updatedFavs = await api.toggleFavorite(game.id);
      const favSet = new Set(updatedFavs);
      setGames((prev) =>
        prev.map((g) => ({ ...g, is_favorite: favSet.has(g.id) }))
      );
      setSettings((prev) => ({
        ...prev,
        favorites: updatedFavs,
        tray_pinned_favorites: updatedFavs.includes(game.id)
          ? prev.tray_pinned_favorites
          : (prev.tray_pinned_favorites ?? []).filter((id) => id !== game.id),
      }));
    } catch (err) {
      showToast(
        `${pick("Erreur favoris", "Favorites error", "Error de favoritos", "Favoriten-Fehler")}: ${String(err)}`
      );
    }
  };

  const handleReorderFavorites = (favoriteIds: string[]) => {
    const writeVersion = ++favoriteOrderSaveVersionRef.current;
    setSettings((current) => ({ ...current, favorites: favoriteIds }));

    const save = libraryOrderSaveQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        const saved = await api.setFavoriteOrder(favoriteIds);
        persistedFavoriteOrderRef.current = saved;
        if (writeVersion === favoriteOrderSaveVersionRef.current) {
          setSettings((current) => ({ ...current, favorites: saved }));
        }
      })
      .catch((error) => {
        if (writeVersion === favoriteOrderSaveVersionRef.current) {
          setSettings((current) => ({ ...current, favorites: persistedFavoriteOrderRef.current }));
          showToast(`Erreur de réorganisation des favoris : ${String(error)}`);
        }
      });

    libraryOrderSaveQueueRef.current = save;
  };

  const handleUpdateCustomCollections = (collections: GameCollection[]) => {
    const writeVersion = ++customCollectionsSaveVersionRef.current;
    setSettings((current) => ({ ...current, custom_collections: collections }));

    const save = libraryOrderSaveQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        const saved = await api.setCustomCollections(collections);
        persistedCustomCollectionsRef.current = saved;
        // An older request may finish after a newer drag operation. Never let
        // its response replace the latest optimistic order in the UI.
        if (writeVersion === customCollectionsSaveVersionRef.current) {
          setSettings((current) => ({ ...current, custom_collections: saved }));
        }
      })
      .catch((error) => {
        if (writeVersion === customCollectionsSaveVersionRef.current) {
          setSettings((current) => ({
            ...current,
            custom_collections: persistedCustomCollectionsRef.current,
          }));
          showToast(`Erreur d’enregistrement des collections : ${String(error)}`);
        }
      });

    libraryOrderSaveQueueRef.current = save;
  };

  const handleToggleTrayPin = async (game: Game) => {
    try {
      const pinnedIds = await api.toggleTrayFavoritePin(game.id);
      setSettings((prev) => ({ ...prev, tray_pinned_favorites: pinnedIds }));
      showToast(
        pinnedIds.includes(game.id)
          ? `${game.name} épinglé au menu tray`
          : `${game.name} retiré du menu tray`
      );
    } catch (err) {
      showToast(`Erreur d’épinglage tray : ${String(err)}`);
    }
  };

  const handleSetGameVisibility = async (game: { id: string; name: string }, hideLibrary: boolean, hideStats: boolean) => {
    try { const updated = await api.setGameVisibility(game.id, hideLibrary, hideStats); setSettings(updated); showToast(game.name + tr(" : préférences enregistrées")); }
    catch (error) { showToast(tr("Erreur de visibilité : ") + String(error)); }
  };

  const handleUpdatePreferences = async (patch: Partial<LauncherPreferences>) => {
    const nextPrefs: LauncherPreferences = {
      accent_palette: patch.accent_palette ?? settings.accent_palette ?? "mono",
      show_friends: patch.show_friends ?? settings.show_friends ?? true,
      show_favorites_bar:
        patch.show_favorites_bar ?? settings.show_favorites_bar ?? true,
      show_profile_pill:
        patch.show_profile_pill ?? settings.show_profile_pill ?? true,
      show_hero_teaser: patch.show_hero_teaser ?? settings.show_hero_teaser ?? true,
      right_list_count: patch.right_list_count ?? settings.right_list_count ?? 6,
      glass_intensity: patch.glass_intensity ?? settings.glass_intensity ?? "normal",
      hero_vignette: patch.hero_vignette ?? settings.hero_vignette ?? "normal",
      hero_shuffle_images: patch.hero_shuffle_images ?? settings.hero_shuffle_images ?? {},
      reduced_motion: patch.reduced_motion ?? settings.reduced_motion ?? false,
      default_sort: patch.default_sort ?? settings.default_sort ?? "recent",
      hide_unplayed_quick:
        patch.hide_unplayed_quick ?? settings.hide_unplayed_quick ?? false,
      minimize_on_launch:
        patch.minimize_on_launch ?? settings.minimize_on_launch ?? false,
      fps_overlay_auto_game:
        patch.fps_overlay_auto_game ?? settings.fps_overlay_auto_game ?? true,
      fps_overlay_show_on_game_launch:
        patch.fps_overlay_show_on_game_launch ?? settings.fps_overlay_show_on_game_launch ?? false,
      fps_overlay_background_opacity:
        patch.fps_overlay_background_opacity ?? settings.fps_overlay_background_opacity ?? 0.88,
      fps_overlay_text_opacity:
        patch.fps_overlay_text_opacity ?? settings.fps_overlay_text_opacity ?? 0.88,
      fps_overlay_layout:
        patch.fps_overlay_layout ?? settings.fps_overlay_layout ?? [
          ["current_fps", "average_fps", "one_percent_low", "gpu_temperature"],
          ["gpu_usage", "gpu_vram", "cpu_usage", "ram_usage"],
        ],
      process_poll_secs: patch.process_poll_secs ?? settings.process_poll_secs ?? 3,
      // Keep the first-run language prompt pending until the visitor explicitly chooses.
      language: patch.language ?? settings.language,
    };
    const updated = await api.updatePreferences(nextPrefs);
    setSettings(updated);
  };

  const handleUpdateGameFpsOverlayPreferences = async (gameId: string, patch: Partial<LauncherPreferences>) => {
    const current = settings.fps_overlay_game_overrides?.[gameId] ?? {
      fps_overlay_auto_game: settings.fps_overlay_auto_game ?? true,
      fps_overlay_show_on_game_launch: settings.fps_overlay_show_on_game_launch ?? false,
      fps_overlay_background_opacity: settings.fps_overlay_background_opacity ?? 0.88,
      fps_overlay_text_opacity: settings.fps_overlay_text_opacity ?? 0.88,
      fps_overlay_layout: settings.fps_overlay_layout ?? [
        ["current_fps", "average_fps", "one_percent_low", "gpu_temperature"],
        ["gpu_usage", "gpu_vram", "cpu_usage", "ram_usage"],
      ],
    };
    const next = {
      fps_overlay_auto_game: patch.fps_overlay_auto_game ?? current.fps_overlay_auto_game,
      fps_overlay_show_on_game_launch: patch.fps_overlay_show_on_game_launch ?? current.fps_overlay_show_on_game_launch,
      fps_overlay_background_opacity: patch.fps_overlay_background_opacity ?? current.fps_overlay_background_opacity,
      fps_overlay_text_opacity: patch.fps_overlay_text_opacity ?? current.fps_overlay_text_opacity,
      fps_overlay_layout: patch.fps_overlay_layout ?? current.fps_overlay_layout,
    };
    const updated = await api.setGameFpsOverlayPreferences(gameId, next);
    setSettings(updated);
  };

  const handleResetGameFpsOverlayPreferences = async (gameId: string) => {
    const updated = await api.resetGameFpsOverlayPreferences(gameId);
    setSettings(updated);
  };

  // "Intensité du verre" belongs to the appearance profile: each profile remembers its own value.
  const themeId = useThemeId();
  const glassThemeRef = useRef<string | null>(null);
  useEffect(() => {
    if (!settingsReady) return;
    const valid = ["subtle", "normal", "strong"];
    if (!valid.includes(settings.glass_intensity)) return;
    const key = `game-launcher.glass-intensity@${themeId}`;
    try {
      if (glassThemeRef.current !== themeId) {
        glassThemeRef.current = themeId;
        const stored = window.localStorage.getItem(key);
        const saved = stored && valid.includes(stored) ? stored : null;
        if (saved && saved !== settings.glass_intensity) {
          void handleUpdatePreferences({ glass_intensity: saved as AppSettings["glass_intensity"] });
        } else if (!saved) {
          // First time with this profile: it starts from the default (the value set before profiles owned it goes to the active one).
          const migratedKey = "game-launcher.glass-intensity-migrated";
          if (!window.localStorage.getItem(migratedKey)) {
            window.localStorage.setItem(migratedKey, "1");
            window.localStorage.setItem(key, settings.glass_intensity);
          } else if (settings.glass_intensity !== "normal") {
            void handleUpdatePreferences({ glass_intensity: "normal" });
          } else {
            window.localStorage.setItem(key, "normal");
          }
        }
      } else if (settings.glass_intensity) {
        window.localStorage.setItem(key, settings.glass_intensity);
      }
    } catch { /* storage unavailable */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeId, settings.glass_intensity, settingsReady]);

  const handleUpdateProfileCustom = async (profile: ProfileCustomization) => {
    const updated = await api.updateProfileCustomization(profile);
    setSettings(updated);
    showToast(
      pick(
        "Profil mis à jour",
        "Profile updated",
        "Perfil actualizado",
        "Profil aktualisiert"
      )
    );
  };

  // Automatic IGDB lookup (only when IGDB is set up, and only for obvious matches; the rest is left to the manual button in Settings).
  const identityBusyRef = useRef(false);
  useEffect(() => {
    if (identityBusyRef.current) return;
    const todo = rawGames.filter((game) => needsAutoIdentity(game, gameIdentities)).slice(0, 6);
    if (todo.length === 0) return;
    identityBusyRef.current = true;
    void (async () => {
      try {
        const status = await api.getIgdbStatus();
        if (!status.configured) return;
        const found: Record<string, GameIdentity> = {};
        for (const game of todo) {
          let match = null;
          const seen: Record<number, IgdbGameMetadata> = {};
          for (const query of identityQueries(game.name)) {
            const results = await api.searchIgdbGames(query);
            results.forEach((result) => { seen[result.id] = result; });
            match = pickIgdbMatch(game.name, Object.values(seen));
            if (match) break;
          }
          found[game.id] = match ? { ...identityFromIgdb(match, false), renamed: !game.cover_url && !game.hero_url } : { failedAt: Date.now() };
        }
        const next = { ...identitiesRef.current };
        for (const [id, identity] of Object.entries(found)) if (!next[id]?.manual) next[id] = identity;
        setGameIdentities(next);
      } catch {
        /* IGDB unreachable: tried again at the next library refresh */
      } finally {
        identityBusyRef.current = false;
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawGames, gameIdentities]);

  // Matches stored with older image rules get their images fetched again from IGDB (same game id, nothing else changes).
  const refreshBusyRef = useRef(false);
  useEffect(() => {
    if (refreshBusyRef.current) return;
    const stale = Object.entries(gameIdentities).filter(([, identity]) => needsArtRefresh(identity)).slice(0, 6);
    if (stale.length === 0) return;
    refreshBusyRef.current = true;
    void (async () => {
      try {
        const status = await api.getIgdbStatus();
        if (!status.configured) return;
        const updates: Record<string, GameIdentity> = {};
        for (const [gameId, identity] of stale) {
          const results = await api.searchIgdbGames(identity.name ?? "");
          const same = results.find((result) => result.id === identity.igdbId);
          updates[gameId] = same ? { ...identityFromIgdb(same, !!identity.manual), renamed: identity.renamed } : { ...identity, v: IDENTITY_VERSION };
        }
        const next = { ...identitiesRef.current };
        for (const [id, identity] of Object.entries(updates)) next[id] = identity;
        setGameIdentities(next);
      } catch {
        /* IGDB unreachable: tried again at the next launch */
      } finally {
        refreshBusyRef.current = false;
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameIdentities]);

  // Asks EGData and IGDB again for an Epic game, then shows its official name and new pictures everywhere.
  const handleRefreshEpicMetadata = async (game: Game) => {
    if (!game.appid) return;
    try {
      const metadata = await api.getEpicMetadata(game.appid, game.name, true);
      // The official name replaces one guessed on IGDB, but never a match chosen by hand.
      const identity = identitiesRef.current[game.id];
      if (metadata.title && identity?.igdbId && !identity.manual) {
        setGameIdentities({ ...identitiesRef.current, [game.id]: { ...identity, renamed: false } });
      }
      setGames(await api.getGames());
      setEpicMetadataVersion((version) => version + 1);
      showToast(`${metadata.title || game.name} : métadonnées actualisées`);
    } catch (error) {
      showToast(String(error));
    }
  };

  // Per-game launch arguments (for Epic games: the full launch link of the launcher's desktop shortcut).
  const handleSetGameLaunchArgs = async (gameId: string, args: string) => {
    const updated = await api.setGameBoostConfig(gameId, settings.game_boost_profiles?.[gameId] ?? "inherit", args);
    setSettings(updated);
  };

  const handleResetCustomHeroes = async () => {
    const updated = await api.resetCustomHeroes();
    setSettings(updated);
    await loadLibrary();
    showToast(
      pick(
        "Fonds d'écran personnalisés réinitialisés",
        "Custom wallpapers reset",
        "Fondos personalizados restablecidos",
        "Benutzerdefinierte Hintergründe zurückgesetzt"
      )
    );
  };

  const handleUpdateCaptureSettings = async (capture: CaptureSettings) => {
    const updated = await api.updateCaptureSettings(capture);
    setSettings(updated);
    const status = await api.getReplayStatus();
    setReplayStatus(status);
    showToast(
      pick(
        "Paramètres de capture mis à jour",
        "Capture settings updated",
        "Ajustes de captura actualizados",
        "Aufnahmeeinstellungen aktualisiert"
      )
    );
  };

  const handleUpdateBoostSettings = async (boost: BoostSettings) => {
    const updated = await api.updateBoostSettings(boost);
    setSettings(updated);
    showToast(
      pick(
        "Paramètres Kami Launcher Boost mis à jour",
        "Kami Launcher Boost settings updated",
        "Ajustes de Kami Launcher Boost actualizados",
        "Kami Launcher Boost-Einstellungen aktualisiert"
      )
    );
  };

  const handleApplyBoostPreset = async (preset: BoostPreset) => {
    const updated = await api.applyBoostPreset(preset);
    setSettings(updated);
    showToast(
      pick(
        `Profil ${preset} activé`,
        `${preset} profile activated`,
        `Perfil ${preset} activado`,
        `Profil ${preset} aktiviert`
      )
    );
  };

  const handleUpdateDiscordSettings = async (
    enabled: boolean,
    clientId: string,
    webhookUrl: string,
    showIdle: boolean,
    onlySelectedGames: boolean,
    selectedGameIds: string[]
  ) => {
    const updated = await api.updateDiscordSettings(enabled, clientId, webhookUrl, showIdle, onlySelectedGames, selectedGameIds);
    setSettings(updated);
  };

  const handleUpdateDiscordRpcAssets = async (
    launcherTheme: "dark" | "light",
    smallImageTheme: "dark" | "light",
    artwork: GameDiscordRpcKamiArtwork
  ) => {
    try {
      const updated = await api.updateDiscordRpcAssets(launcherTheme, smallImageTheme, artwork);
      setSettings(updated);
      showToast(pick("Apparence RPC enregistrée", "RPC appearance saved"));
    } catch (error) {
      showToast(`${pick("Erreur Discord", "Discord error")}: ${String(error)}`);
      throw error;
    }
  };

  const handleSetCustomHero = async (gameId: string, heroUrl: string) => {
    const updated = await api.setCustomHero(gameId, heroUrl);
    setSettings(updated);
    await loadLibrary();
    showToast(
      heroUrl.trim()
        ? pick(
            "Fond d'écran mis à jour",
            "Wallpaper updated",
            "Fondo de pantalla actualizado",
            "Hintergrundbild aktualisiert"
          )
        : pick(
            "Fond d'écran par défaut restauré",
            "Default wallpaper restored",
            "Fondo predeterminado restaurado",
            "Standard-Hintergrund wiederhergestellt"
          )
    );
  };

  const handleSetCustomArt = async (gameId: string, kind: GameArtKind, path: string) => {
    try {
      const updated = await api.setCustomArt(gameId, kind, path);
      setSettings(updated);
      await loadLibrary();
      showToast(
        path.trim()
          ? pick("Image personnalisée enregistrée", "Custom image saved", "Imagen personalizada guardada", "Eigenes Bild gespeichert")
          : pick("Image par défaut restaurée", "Default image restored", "Imagen predeterminada restaurada", "Standardbild wiederhergestellt")
      );
    } catch (error) {
      showToast(tr("Erreur d'image : ") + String(error));
    }
  };

  const handleSetPlaytimeOffset = async (gameId: string, minutes: number) => {
    try {
      const updated = await api.setPlaytimeOffset(gameId, Math.max(0, Math.round(minutes)));
      setSettings(updated);
      await loadLibrary();
      showToast(pick("Temps de départ enregistré", "Starting playtime saved", "Tiempo inicial guardado", "Startspielzeit gespeichert"));
    } catch (error) {
      showToast(tr("Erreur de temps de jeu : ") + String(error));
    }
  };

  const handleOpenFolder = async (game: Game) => {
    try {
      await api.openGameFolder(game.id, game.source, game.exe_path);
    } catch (err) {
      showToast(
        `${pick("Erreur", "Error", "Error", "Fehler")}: ${String(err)}`
      );
    }
  };

  const handleToggleReplay = async () => {
    setTogglingReplay(true);
    try {
      const status = replayStatus.active
        ? await api.stopReplayBuffer()
        : await api.startReplayBuffer();
      setReplayStatus(status);
      showToast(
        status.active
          ? pick(
              `Replay ${status.replay_duration}s activé (${status.encoder})`,
              `Replay ${status.replay_duration}s enabled (${status.encoder})`,
              `Repetición ${status.replay_duration}s activada (${status.encoder})`,
              `Replay ${status.replay_duration}s aktiv (${status.encoder})`
            )
          : pick(
              "Replay désactivé",
              "Replay disabled",
              "Repetición desactivada",
              "Replay deaktiviert"
            )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur Replay", "Replay error", "Error de repetición", "Replay-Fehler")}: ${String(err)}`
      );
    } finally {
      setTogglingReplay(false);
    }
  };

  const handleSaveClip = async () => {
    setSavingClip(true);
    try {
      const clip = await api.saveReplayClip();
      setCaptures((prev) => [clip, ...prev]);
      if (settings.capture.sound_feedback) playCaptureChime("clip");
      showToast(
        pick(
          "Clip sauvegardé",
          "Clip saved",
          "Clip guardado",
          "Clip gespeichert"
        )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur clip", "Clip error", "Error de clip", "Clip-Fehler")}: ${String(err)}`
      );
    } finally {
      setSavingClip(false);
    }
  };

  const handleApplyCaptureAudioVolumes = async (
    path: string,
    systemVolume: number,
    microphoneVolume: number
  ): Promise<CaptureItem> => {
    const adjusted = await api.applyClipAudioVolumes(path, systemVolume, microphoneVolume);
    setCaptures((prev) => [adjusted, ...prev]);
    showToast(
      pick(
        "Copie du clip exportée avec les volumes séparés",
        "Clip copy exported with separate track volumes",
        "Copia del clip exportada con volúmenes separados",
        "Clipkopie mit getrennten Spurlautstärken exportiert"
      )
    );
    return adjusted;
  };

  const handleTakeScreenshot = async () => {
    setTakingScreen(true);
    try {
      const shot = await api.takeScreenshot();
      setCaptures((prev) => [shot, ...prev]);
      if (settings.capture.sound_feedback) playCaptureChime("screenshot");
      showToast(
        pick(
          "Capture d'écran enregistrée",
          "Screenshot saved",
          "Captura de pantalla guardada",
          "Screenshot gespeichert"
        )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur capture", "Screenshot error", "Error de captura", "Aufnahmefehler")}: ${String(err)}`
      );
    } finally {
      setTakingScreen(false);
    }
  };

  const handleDeleteCapture = async (path: string) => {
    try {
      await api.deleteCapture(path);
      setCaptures((prev) => prev.filter((c) => c.path !== path));
      showToast(
        pick(
          "Capture supprimée",
          "Capture deleted",
          "Captura eliminada",
          "Aufnahme gelöscht"
        )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur suppression", "Delete error", "Error al eliminar", "Löschfehler")}: ${String(err)}`
      );
    }
  };

  const handleOpenCapturesFolder = async () => {
    try {
      await api.openCapturesFolder();
    } catch (err) {
      showToast(
        `${pick("Erreur", "Error", "Error", "Fehler")}: ${String(err)}`
      );
    }
  };

  const handleRenameCapture = async (filename: string, title: string) => {
    try {
      const customTitle = await api.renameCapture(filename, title);
      setCaptures((prev) =>
        prev.map((capture) =>
          capture.filename === filename ? { ...capture, custom_title: customTitle } : capture
        )
      );
      showToast(
        pick(
          customTitle ? "Capture renommée" : "Nom personnalisé supprimé",
          customTitle ? "Capture renamed" : "Custom name cleared",
          customTitle ? "Captura renombrada" : "Nombre personalizado eliminado",
          customTitle ? "Aufnahme umbenannt" : "Eigener Name entfernt"
        )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur de renommage", "Rename error", "Error al renombrar", "Fehler beim Umbenennen")}: ${String(err)}`
      );
      throw err;
    }
  };

  const handleTogglePinCapture = async (filename: string) => {
    try {
      const pinned = await api.togglePinCapture(filename);
      setCaptures((prev) =>
        prev.map((c) => (c.filename === filename ? { ...c, pinned } : c))
      );
      showToast(
        pinned
          ? pick("Clip épinglé", "Clip pinned", "Clip fijado", "Clip angeheftet")
          : pick(
              "Épingle retirée",
              "Pin removed",
              "Fijación quitada",
              "Anheftung entfernt"
            )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur", "Error", "Error", "Fehler")}: ${String(err)}`
      );
    }
  };

  const handleCopyCapture = async (path: string) => {
    try {
      await api.copyCaptureToClipboard(path);
      showToast(
        pick(
          "Copié — faites Ctrl+V sur Discord",
          "Copied — press Ctrl+V on Discord",
          "Copiado — pulsa Ctrl+V en Discord",
          "Kopiert — drücke Strg+V in Discord"
        )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur copie", "Copy error", "Error al copiar", "Kopierfehler")}: ${String(err)}`
      );
    }
  };

  const handleSendToDiscord = async (path: string) => {
    if (!settings.discord_webhook_url?.trim()) {
      showToast(
        pick(
          "Configurez votre Webhook Discord dans Paramètres → Système",
          "Configure your Discord Webhook in Settings → System",
          "Configura tu Webhook de Discord en Ajustes → Sistema",
          "Konfiguriere deinen Discord-Webhook unter Einstellungen → System"
        )
      );
      openSettings("system");
      return;
    }
    try {
      const msg = await api.sendCaptureToDiscordWebhook(path);
      showToast(msg);
    } catch (err) {
      showToast(
        `${pick("Erreur Discord", "Discord error", "Error de Discord", "Discord-Fehler")}: ${String(err)}`
      );
    }
  };

  const handleAddBookmark = async () => {
    try {
      await api.addTimelineBookmark(
        pick(
          "Marqueur manuel",
          "Manual bookmark",
          "Marcador manual",
          "Manuelle Markierung"
        )
      );
      showToast(
        pick(
          "Marqueur posé sur le replay",
          "Bookmark placed on replay",
          "Marcador colocado en la repetición",
          "Markierung im Replay gesetzt"
        )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur marqueur", "Bookmark error", "Error de marcador", "Markierungsfehler")}: ${String(err)}`
      );
    }
  };

  // The home dock fades with the page scroll. After coming back to the home page (new scroll area at the top) its
  // fade must follow the real scroll position, otherwise it stays half hidden until the next scroll.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const el = heroScrollRef.current;
      const progress = viewMode === "hero" && el ? Math.min(1, Math.max(0, el.scrollTop / 200)) : 0;
      heroFade.progress = progress;
      const dockEl = document.querySelector<HTMLElement>('[data-dock-item="quick"] > div');
      if (dockEl) {
        dockEl.style.setProperty("--hero-scroll", progress.toFixed(3));
        dockEl.style.setProperty("--hero-dock-vis", progress >= 1 ? "hidden" : "visible");
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [viewMode, selectedGameId]);

  // Where the top line for movable docks starts: right after the logo, or after the navigation arrows when they are shown.
  useEffect(() => {
    const arrowsShown = !initialLoading && navMode === "arrows";
    document.documentElement.style.setProperty("--gl-top-left", arrowsShown ? "166px" : "76px");
  }, [navMode, initialLoading]);

  const handleAddCustomGame = async (
    name: string,
    exePath: string,
    heroUrl?: string,
    coverUrl?: string,
    igdbMetadata?: IgdbGameMetadata | null,
    logoUrl?: string,
    installDir?: string
  ) => {
    const created = await api.addCustomGame(name, exePath, heroUrl, coverUrl, igdbMetadata, logoUrl, installDir);
    await loadLibrary();
    setSelectedGameId(created.id);
    showToast(
      pick(
        `${created.name} ajouté à la bibliothèque`,
        `${created.name} added to library`,
        `${created.name} añadido a la biblioteca`,
        `${created.name} zur Bibliothek hinzugefügt`
      )
    );
  };

  const handleUpdateCustomGame = async (
    gameId: string,
    name: string,
    exePath: string,
    heroUrl?: string,
    coverUrl?: string,
    igdbMetadata?: IgdbGameMetadata | null,
    logoUrl?: string,
    installDir?: string
  ) => {
    await api.updateCustomGame(gameId, name, exePath, heroUrl, coverUrl, igdbMetadata, logoUrl, installDir);
    await loadLibrary();
    setSettings(await api.getSettings());
    showToast(pick("Modifications enregistrées", "Changes saved"));
  };

  const handleImportPlaynite = async (filePath: string) => {
    const result = await api.importPlayniteCustomGames(filePath);
    await loadLibrary();
    const updatedSettings = await api.getSettings();
    setSettings(updatedSettings);
    return result;
  };

  const handleSetCustomGameLogo = async (gameId: string, logoUrl: string | null) => {
    await api.setCustomGameLogo(gameId, logoUrl);
    await loadLibrary();
    setSettings(await api.getSettings());
    showToast(
      logoUrl
        ? pick("Logo du jeu mis à jour", "Game logo updated")
        : pick("Logo personnalisé retiré", "Custom logo removed")
    );
  };

  const handleSaveGameDiscordRpcProfile = async (gameId: string, profile: GameDiscordRpcProfile) => {
    const updated = await api.setGameDiscordRpcProfile(gameId, profile); setSettings(updated);
    showToast(pick("Profil Discord RPC enregistré", "Discord RPC profile saved"));
  };

  const handleRemoveCustomGame = async (gameId: string) => {
    await api.removeCustomGame(gameId);
    await loadLibrary();
    showToast(
      pick(
        "Jeu local supprimé",
        "Local game removed",
        "Juego local eliminado",
        "Lokales Spiel entfernt"
      )
    );
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const pendingRaw = localStorage.getItem("kami_pending_update_release_notes");
        if (!pendingRaw) return;
        const pending = JSON.parse(pendingRaw) as UpdateCheckResult;
        const installedVersion = (await api.getAppVersion()).replace(/^[vV]/, "");
        const targetVersion = pending.latest_version.replace(/^[vV]/, "");
        if (cancelled || installedVersion !== targetVersion) return;
        const releases = await api.getReleaseNotes();
        const release = releases.find((entry) => entry.tag_name.replace(/^[vV]/, "") === targetVersion);
        if (cancelled) return;
        setReleaseNotesPopup({
          ...pending,
          current_version: installedVersion,
          latest_version: targetVersion,
          notes: release?.body ?? pending.notes,
          release_url: release?.html_url ?? pending.release_url,
        });
        localStorage.removeItem("kami_pending_update_release_notes");
      } catch {
        // Keep the pending marker if startup verification or release lookup is temporarily unavailable.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void api
        .checkForUpdate()
        .then((res) => {
          if (!res.update_available) return;
          try {
            if ((localStorage.getItem("game_launcher_dismissed_update") ?? localStorage.getItem("kuro_dismissed_update")) === res.latest_version) {
              return;
            }
          } catch {
            // Ignore storage error
          }
          setAvailableUpdate(res);
        })
        .catch(() => {
          // Offline or GitHub rate limit: fail silently
        });
    }, 2500);
    return () => window.clearTimeout(timer);
  }, []);

  const handleCheckForUpdate = async (): Promise<UpdateCheckResult> => {
    const result = await api.checkForUpdate();
    setAvailableUpdate(result.update_available ? result : null);
    return result;
  };

  const handleInstallUpdate = async (
    targetUpdate: UpdateCheckResult | null = availableUpdate
  ) => {
    if (!targetUpdate) return;
    if (!targetUpdate.download_url || !targetUpdate.asset_name) {
      window.open(targetUpdate.release_url, "_blank", "noopener,noreferrer");
      return;
    }
    setInstallingUpdate(true);
    try {
      showToast(
        pick(
          `Téléchargement de Kami Launcher v${targetUpdate.latest_version}...`,
          `Downloading Kami Launcher v${targetUpdate.latest_version}...`
        )
      );
      localStorage.setItem("kami_pending_update_release_notes", JSON.stringify(targetUpdate));
      await api.downloadAndInstallUpdate(
        targetUpdate.download_url,
        targetUpdate.asset_name
      );
      showToast(
        pick(
          "Installeur lancé !",
          "Installer launched!"
        )
      );
    } catch (err) {
      showToast(
        pick(
          `Mise à jour impossible: ${String(err)}`,
          `Update failed: ${String(err)}`
        )
      );
    } finally {
      setInstallingUpdate(false);
    }
  };

  const handleDismissUpdate = () => {
    if (availableUpdate) {
      try {
        localStorage.setItem("game_launcher_dismissed_update", availableUpdate.latest_version);
      } catch {
        // Ignore
      }
    }
    setAvailableUpdate(null);
  };

  const lastPlayedGame = useMemo(
    () => visibleGames.reduce<Game | null>((best, g) => (g.last_played > 0 && (!best || g.last_played > best.last_played) ? g : best), null),
    [visibleGames]
  );

  const handleSelectGame = (game: Game) => {
    setSelectedGameId(game.id);
    setHeroSelectionNonce((n) => n + 1);
    if (viewMode !== "hero") {
      setViewMode("hero");
    }
    // Same page level when switching games on the home page (setting), top otherwise.
    if (viewMode !== "hero" || !keepPageLevel) {
      heroScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <I18nProvider language={lang}>
      <MotionConfig reducedMotion={settings.reduced_motion ? "always" : "user"}>
        <ConfirmHost />
        {settingsReady && !initialLoading && !settings.language && (
          <LanguagePrompt onChoose={(language) => void handleUpdatePreferences({ language })} />
        )}
      <div id="game-launcher-app-shell" className={`relative h-screen w-screen overflow-hidden bg-zinc-950 text-white select-none ${settings.reduced_motion ? "perf-eco" : ""}`}>
        {/* Dynamic Hero Background (randomized on selection unless custom, plus slideshow) */}
        <HeroBackdrop
          game={selectedGame}
          dimmed={viewMode !== "hero"}
          vignette={resolveVignette(vignetteStore, selectedGame?.id, settings.hero_vignette ?? "normal")}
          customHeroUrl={selectedGame ? settings.custom_heroes?.[selectedGame.id] ?? null : null}
          reducedMotion={settings.reduced_motion ?? false}
          selectionNonce={heroSelectionNonce}
          shuffleImages={selectedGame ? settings.hero_shuffle_images?.[selectedGame.id] ?? [] : []}
        />

        {/* Containers for the movable docks (menu, quick dock, friends, search) */}
        <DockZones />

        {/* Left Navigation Dock */}
        <LeftDock
          activeView={viewMode}
          onSelectView={(mode) => {
            if (mode === "library") {
              setLibraryFilter("all");
              setViewMode("library");
              return;
            }
            if (mode === "settings") {
              openSettings();
              return;
            }
            setViewMode(mode);
          }}
          onRefresh={() => void loadLibrary()}
          refreshing={refreshingLibrary}
          onOpenSettingsTab={(tab) => openSettings(tab)}
          canResume={lastPlayedGame !== null}
          onResumeLast={() => { if (lastPlayedGame) void handlePlay(lastPlayedGame); }}
          onRandomGame={() => {
            if (visibleGames.length === 0) return;
            handleSelectGame(visibleGames[Math.floor(Math.random() * visibleGames.length)]);
          }}
        />

        {/* Frameless Title Bar + Top-Right Quick Game Dock & Profile */}
        <TopBar
          quickGames={quickDockGames}
          allGames={visibleGames}
          selectedGameId={selectedGame?.id ?? null}
          profile={social?.profile ?? null}
          profileCustom={settings.profile_custom}
          socialLoading={socialLoading}
          showGameAndProfile={viewMode === "hero"}
          showFavorites={settings.show_favorites_bar ?? true}
          showProfile={settings.show_profile_pill ?? true}
          onHideProfile={() => void handleUpdatePreferences({ show_profile_pill: false })}
          heroScrolled={heroScrolled}
          onSelectGame={handleSelectGame}
          onPlayGame={(g) => void handlePlay(g)}
          onOpenLibrary={() => {
            setLibraryFilter("all");
            setViewMode("library");
          }}
          onRefreshSocial={() => void loadSocial()}
          onUpdateProfileCustom={handleUpdateProfileCustom}
        />

        <GameContextMenu
          scope={viewMode === "activity" || viewMode === "settings" ? "activity" : "library"}
          hiddenIds={settings.hidden_game_ids ?? []}
          statsExcludedIds={settings.stats_excluded_game_ids ?? []}
          onSetGameVisibility={handleSetGameVisibility}
          games={[...games, ...uninstalledSteamGames]}
          favoriteIds={settings.favorites}
          trayPinnedIds={settings.tray_pinned_favorites ?? []}
          onToggleTrayPin={(g) => void handleToggleTrayPin(g)}
          onCustomizeRpc={setRpcEditorGame}
          discordRpcEnabled={settings.discord_rpc_enabled ?? false}
          onNavigateDiscordRpc={navigateToDiscordRpcSwitch}
          onRefreshEpicMetadata={(g) => void handleRefreshEpicMetadata(g)}
          vignetteGameId={viewMode === "hero" ? selectedGame?.id ?? null : null}
        />

        {/* Quick game dock on every page except the home page (which has its own, with the previous / next arrows) */}
        {otherDockEnabled && viewMode !== "hero" && otherDockGames.length > 0 ? (
          <HeroQuickDock
            games={otherDockGames}
            listCount={otherDockCount}
            onListCountChange={setOtherDockCount}
            selectedGameId={selectedGame?.id ?? null}
            onSelectGame={handleSelectGame}
            onOpenLibrary={() => {
              setLibraryFilter("all");
              setViewMode("library");
            }}
            item="quick2"
            hidePref="game-launcher.dock-other-pages"
          />
        ) : null}

        {/* Right Friends Dock */}
        {hasFriends && <FriendsDock friends={social?.friends ?? []} allFriends={social?.all_friends ?? []} onHide={() => void handleUpdatePreferences({ show_friends: false })} />}

        {/* Main Hero Foreground View + Scrollable Game Dossier below */}
        {viewMode === "hero" && (
          <div
            ref={heroScrollRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              const scrolled = el.scrollTop > 60;
              if (scrolled !== heroScrolled) setHeroScrolled(scrolled);
              // Scroll-linked fade for the quick dock: written straight to CSS variables so the
              // (large) App component does not re-render on every scroll event.
              const progress = Math.min(1, Math.max(0, el.scrollTop / 200));
              heroFade.progress = progress;
              // The quick dock lives in a dock zone outside this scroll area, so it is updated directly.
              // (the fade styles sit on the first child of the dock's wrapper)
              const dockEl = document.querySelector<HTMLElement>('[data-dock-item="quick"] > div');
              if (dockEl) {
                dockEl.style.setProperty("--hero-scroll", progress.toFixed(3));
                dockEl.style.setProperty("--hero-dock-vis", progress >= 1 ? "hidden" : "visible");
              }
            }}
            className="relative z-10 h-full w-full overflow-y-auto no-scrollbar select-none"
            onTouchStart={(event) => {
              const target = event.target;
              if (target instanceof Element && target.closest("[data-no-home-swipe]")) {
                heroTouchStartRef.current = null;
                return;
              }
              const touch = event.changedTouches[0];
              if (touch) heroTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
            }}
            onTouchEnd={(event) => {
              const start = heroTouchStartRef.current;
              heroTouchStartRef.current = null;
              const touch = event.changedTouches[0];
              if (!start || !touch) return;
              const dx = touch.clientX - start.x;
              const dy = touch.clientY - start.y;
              if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
              stepQuickDockGame(dx < 0 ? 1 : -1);
            }}
            onDragStart={(event) => {
              const target = event.target;
              if (!(target instanceof Element) || !target.closest("[data-no-home-swipe]")) event.preventDefault();
            }}
            onPointerDown={(event) => {
              heroMouseDragStartRef.current = null;
              if (event.pointerType !== "mouse" || event.button !== 0 || !(event.target instanceof Element)) return;
              const control = event.target.closest("button, a, input, textarea, select, video, label, [role='dialog'], [role='slider'], .overflow-x-auto, .fixed, [data-no-home-swipe]");
              if (!event.currentTarget.contains(event.target) || (control && event.currentTarget.contains(control))) return;
              heroMouseDragStartRef.current = { x: event.clientX, y: event.clientY };
            }}
            onPointerUp={(event) => {
              const start = heroMouseDragStartRef.current;
              heroMouseDragStartRef.current = null;
              if (!start) return;
              const dx = event.clientX - start.x;
              const dy = event.clientY - start.y;
              if (Math.abs(dx) < 55 || Math.abs(dx) < Math.abs(dy) * 1.25) return;
              stepQuickDockGame(dx < 0 ? 1 : -1);
            }}
            onPointerLeave={() => {
              heroMouseDragStartRef.current = null;
            }}
          >
            <main
              data-game-id={selectedGame?.id}
              data-game-name={selectedGame?.name}
              className={`relative h-screen w-full flex items-center justify-between pl-28 pt-16 pb-20 ${
                hasFriendsDock ? "pr-28" : "pr-10"
              }`}
            >
              <div aria-hidden="true" className="absolute inset-0 z-0 cursor-grab active:cursor-grabbing" />
              {(!initialLoading || selectedGame) && (
                <HeroDetails
                  game={selectedGame}
                  launching={launching}
                  stopping={stopping}
                  isRunning={
                    selectedGame ? runningGameIds.has(selectedGame.id) : false
                  }
                  justLaunched={justLaunched}
                  onPlay={(g) => void handlePlay(g)}
                  onStop={(g) => void handleStop(g)}
                  onToggleFavorite={(g) => void handleToggleFavorite(g)}
                  onOpenSettings={() => openSettings()}
                />
              )}

              {homeDockEnabled ? (
                <HeroQuickDock
                  games={quickDockGames}
                        listCount={settings.right_list_count ?? 10}
                  onListCountChange={(count) => void handleUpdatePreferences({ right_list_count: count })}
                  selectedGameId={selectedGame?.id ?? null}
                  onSelectGame={handleSelectGame}
                  onOpenLibrary={() => {
                    setLibraryFilter("all");
                    setViewMode("library");
                  }}
                />
              ) : null}
            </main>

            <Suspense fallback={null}><GameDossier
              game={selectedGame}
              gameDailyMinutes={
                selectedGame
                  ? analytics.game_daily_minutes?.[selectedGame.id]
                  : undefined
              }
              hasCustomHero={Boolean(
                selectedGame && settings.custom_heroes?.[selectedGame.id]
              )}
              customHeroUrl={selectedGame ? settings.custom_heroes?.[selectedGame.id] ?? null : null}
              shuffleImages={selectedGame ? settings.hero_shuffle_images?.[selectedGame.id] ?? [] : []}
              onUpdateShuffleImages={(gameId, images) =>
                handleUpdatePreferences({
                  hero_shuffle_images: {
                    ...(settings.hero_shuffle_images ?? {}),
                    [gameId]: images,
                  },
                })
              }
              hasFriendsDock={hasFriendsDock}
              onSetCustomHero={handleSetCustomHero}
              customArt={{
                cover: Boolean(selectedGame && settings.custom_covers?.[selectedGame.id]),
                logo: Boolean(selectedGame && settings.custom_logos?.[selectedGame.id]),
                icon: Boolean(selectedGame && settings.custom_icons?.[selectedGame.id]),
              }}
              onSetCustomArt={handleSetCustomArt}
              playtimeOffsetMinutes={selectedGame ? settings.playtime_offsets?.[selectedGame.id] ?? 0 : 0}
              onSetPlaytimeOffset={handleSetPlaytimeOffset}
              onOpenFolder={handleOpenFolder}
              epicMetadataVersion={epicMetadataVersion}
              onRefreshEpicMetadata={handleRefreshEpicMetadata}
              onCustomizeRpc={setRpcEditorGame}
              discordRpcEnabled={settings.discord_rpc_enabled ?? false}
              onNavigateDiscordRpc={navigateToDiscordRpcSwitch}
              onOpenPerformanceSettings={() => {
                 openSettings("boost");
                 window.setTimeout(() => {
                   window.requestAnimationFrame(() => {
                     window.requestAnimationFrame(() => {
                       const highlightTarget = document.getElementById("fps-presentmon-installation-target");
                       highlightTarget?.scrollIntoView({ behavior: "smooth", block: "center" });
                       if (!highlightTarget) return;
                       const highlightClasses = [
                         "border-indigo-300/80",
                         "bg-indigo-400/15",
                         "shadow-[0_0_0_1px_rgba(165,180,252,0.35),0_0_28px_rgba(129,140,248,0.55)]",
                         "ring-2",
                         "ring-indigo-300/40",
                       ];
                       highlightTarget.classList.add(...highlightClasses);
                       window.setTimeout(() => highlightTarget.classList.remove(...highlightClasses), 3500);
                     });
                   });
                 }, 650);
               }}
              rpcProfile={selectedGame ? settings.game_discord_rpc_profiles?.[selectedGame.id] : undefined}
              rpcGameCoverUrl={selectedGame ? discordRpcCoverUrls[selectedGame.id] : undefined}
              rpcGameIconUrl={selectedGame ? discordRpcIconUrls[selectedGame.id] : undefined}
              rpcFallbackApplicationId={settings.discord_client_id ?? ""}
              rpcMode={selectedGame ? (settings.game_discord_rpc_modes?.[selectedGame.id] ?? (settings.game_discord_rpc_profiles?.[selectedGame.id]?.enabled ? "custom" : "kami")) : "kami"}
              rpcKamiArtwork={selectedGame ? settings.game_discord_rpc_kami_artwork_modes?.[selectedGame.id] ?? (settings.discord_rpc_kami_artwork ?? (settings.discord_rpc_use_game_cover === false ? "launcher" : "cover")) : (settings.discord_rpc_kami_artwork ?? "cover")}
              rpcLauncherTheme={selectedGame ? settings.game_discord_rpc_launcher_themes?.[selectedGame.id] ?? settings.discord_rpc_launcher_theme ?? "dark" : settings.discord_rpc_launcher_theme ?? "dark"}
              rpcSmallImageTheme={selectedGame ? settings.game_discord_rpc_small_image_themes?.[selectedGame.id] ?? settings.discord_rpc_small_image_theme ?? "dark" : settings.discord_rpc_small_image_theme ?? "dark"}
              fpsOverlaySettings={selectedGame ? settings.fps_overlay_game_overrides?.[selectedGame.id] ?? {
                fps_overlay_auto_game: settings.fps_overlay_auto_game ?? true,
                fps_overlay_show_on_game_launch: settings.fps_overlay_show_on_game_launch ?? false,
                fps_overlay_background_opacity: settings.fps_overlay_background_opacity ?? 0.88,
                fps_overlay_text_opacity: settings.fps_overlay_text_opacity ?? 0.88,
                fps_overlay_layout: settings.fps_overlay_layout ?? [["current_fps", "average_fps", "one_percent_low", "gpu_temperature"], ["gpu_usage", "gpu_vram", "cpu_usage", "ram_usage"]],
              } : {
                fps_overlay_auto_game: true,
                fps_overlay_show_on_game_launch: false,
                fps_overlay_background_opacity: 0.88,
                fps_overlay_text_opacity: 0.88,
                fps_overlay_layout: [["current_fps", "average_fps", "one_percent_low", "gpu_temperature"], ["gpu_usage", "gpu_vram", "cpu_usage", "ram_usage"]],
              }}
              fpsOverlayHasOverride={Boolean(selectedGame && settings.fps_overlay_game_overrides?.[selectedGame.id])}
              onUpdateFpsOverlayPreferences={(patch) => selectedGame ? handleUpdateGameFpsOverlayPreferences(selectedGame.id, patch) : Promise.resolve()}
              onResetFpsOverlayPreferences={() => selectedGame ? handleResetGameFpsOverlayPreferences(selectedGame.id) : Promise.resolve()}
              onRpcKamiOptionChange={async (option: GameDiscordRpcKamiOption, value: string) => {
                if (!selectedGame) return;
                const gameId = selectedGame.id;
                try {
                  await api.setGameDiscordRpcKamiOption(gameId, option, value);
                  setSettings((current) => {
                    if (option === "artwork") {
                      return { ...current, game_discord_rpc_kami_artwork_modes: { ...(current.game_discord_rpc_kami_artwork_modes ?? {}), [gameId]: value as GameDiscordRpcKamiArtwork } };
                    }
                    if (option === "launcher_theme") {
                      return { ...current, game_discord_rpc_launcher_themes: { ...(current.game_discord_rpc_launcher_themes ?? {}), [gameId]: value as "dark" | "light" } };
                    }
                    return { ...current, game_discord_rpc_small_image_themes: { ...(current.game_discord_rpc_small_image_themes ?? {}), [gameId]: value as "dark" | "light" } };
                  });
                } catch (error) {
                  showToast(tr("Erreur de configuration RPC : ") + String(error));
                }
              }}
              onRpcModeChange={async (mode) => {
                if (!selectedGame) return;
                const gameId = selectedGame.id;
                try {
                  await api.setGameDiscordRpcMode(gameId, mode);
                  setSettings((current) => ({
                    ...current,
                    game_discord_rpc_modes: {
                      ...(current.game_discord_rpc_modes ?? {}),
                      [gameId]: mode,
                    },
                  }));
                } catch (error) {
                  showToast(tr("Erreur de configuration RPC : ") + String(error));
                }
              }}
            /></Suspense>
          </div>
        )}

        {/* Full-screen overlays: one at a time, so a leaving view never shows through the next */}
        <AnimatePresence
          custom={nav.instant}
          onExitComplete={() => dlog("nav", "overlay exit complete", { viewMode })}
        >
          {/* Full Library Grid Overlay */}
          {viewMode === "library" && (
            <Suspense key="library" fallback={null}><LibraryGrid
              resolveImageSrc={resolveImageSrc}
              onDebug={dlog}
              games={sortedGames}
              uninstalledGames={uninstalledSteamGames}
              showUninstalled={showUninstalledSteam}
              loadingUninstalled={loadingUninstalled}
              onToggleShowUninstalled={handleToggleShowUninstalled}
              runningGameIds={runningGameIds}
              initialFilter={libraryFilter}
              defaultSort={settings.default_sort ?? "recent"}
              hasFriendsDock={hasFriendsDock}
              onSelectGame={handleSelectGame}
              onPlayGame={(g) => void handlePlay(g)}
              onStopGame={(g) => void handleStop(g)}
              onToggleFavorite={(g) => void handleToggleFavorite(g)}
              favoriteOrder={settings.favorites ?? []}
              onReorderFavorites={(ids) => void handleReorderFavorites(ids)}
              customCollections={settings.custom_collections ?? []}
              onUpdateCustomCollections={(collections) => void handleUpdateCustomCollections(collections)}
              hiddenGameIds={settings.hidden_game_ids ?? []}
              showHiddenSection={showHiddenSection}
              onOpenSettings={() => openSettings("local")}
              onClose={() => setViewMode("hero")}
            /></Suspense>
          )}

          {/* Captures & Clips Overlay */}
          {viewMode === "captures" && (
            <Suspense key="captures" fallback={null}><CapturesView
              captures={captures}
              replayStatus={replayStatus}
              togglingReplay={togglingReplay}
              savingClip={savingClip}
              takingScreen={takingScreen}
              hasFriendsDock={hasFriendsDock}
              hasDiscordWebhook={Boolean(settings.discord_webhook_url?.trim())}
              medalSyncPages={settings.capture.medal_sync_pages ?? 3}
              onToggleReplay={handleToggleReplay}
              onSaveClip={handleSaveClip}
              onAddBookmark={handleAddBookmark}
              onTogglePin={handleTogglePinCapture}
              onRenameCapture={handleRenameCapture}
              onCopyCapture={handleCopyCapture}
              onSendToDiscord={handleSendToDiscord}
              onTakeScreenshot={handleTakeScreenshot}
              onDeleteCapture={handleDeleteCapture}
              onApplyAudioVolumes={handleApplyCaptureAudioVolumes}
              onOpenFolder={handleOpenCapturesFolder}
              onOpenCaptureSettings={() => openSettings("captures")}
              onClose={() => setViewMode("hero")}
            /></Suspense>
          )}

          {/* Dedicated Activity page and Settings overlay */}
          {(viewMode === "settings" || viewMode === "activity") && (
            <Suspense key={viewMode} fallback={null}><SettingsView
              settings={settings}
              analytics={analytics}
              standalone={viewMode === "activity"}
              initialTab={viewMode === "activity" ? "activity" : settingsTab}
              onTabChange={setSettingsTab}
              showHiddenSection={showHiddenSection}
              onShowHiddenSectionChange={handleShowHiddenSectionChange}
              keepPageLevel={keepPageLevel}
              onKeepPageLevelChange={handleKeepPageLevelChange}
              navMode={navMode}
              onNavModeChange={handleNavModeChange}
              backButtonAutoHideSeconds={backButtonAutoHideSeconds}
              onBackButtonAutoHideSecondsChange={handleBackButtonAutoHideChange}
              settingsTabMemorySeconds={settingsTabMemorySeconds}
              onSettingsTabMemorySecondsChange={handleSettingsTabMemoryChange}
              games={games}
              selectedGame={selectedGame}
              onSetGameVisibility={handleSetGameVisibility}
              steamPath={steamPath}
              epicPath={epicPath}
              profile={social?.profile ?? null}
              hasFriendsDock={hasFriendsDock}
              gamepadNavigationEnabled={gamepadNavigationEnabled}
              onGamepadNavigationChange={setGamepadNavigationEnabled}
              onUpdatePreferences={handleUpdatePreferences}
              onUpdateCaptureSettings={handleUpdateCaptureSettings}
              onUpdateBoostSettings={handleUpdateBoostSettings}
              onApplyBoostPreset={handleApplyBoostPreset}
              onUpdateDiscordSettings={handleUpdateDiscordSettings}
              onUpdateDiscordRpcAssets={handleUpdateDiscordRpcAssets}
              onResetCustomHeroes={handleResetCustomHeroes}
              onSetGameLaunchArgs={handleSetGameLaunchArgs}
              onRefreshBoostStatus={() => void loadRunningGames()}
              onRefreshSocial={loadSocial}
              onAddCustomGame={handleAddCustomGame}
              onUpdateCustomGame={handleUpdateCustomGame}
              onSetCustomGameLogo={handleSetCustomGameLogo}
              onSaveGameDiscordRpcProfile={handleSaveGameDiscordRpcProfile}
              onRemoveCustomGame={handleRemoveCustomGame}
              onImportPlaynite={handleImportPlaynite}
              availableUpdate={availableUpdate}
              onCheckForUpdate={handleCheckForUpdate}
              onInstallUpdate={handleInstallUpdate}
              onRescanSteam={() => void loadLibrary()}
              onClose={() => setViewMode("hero")}
            /></Suspense>
          )}
        </AnimatePresence>

        {/* Startup Loading Screen */}
        <AnimatePresence>
          {initialLoading && (
            <motion.div
              data-tauri-drag-region
              data-startup-splash
              initial={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-0 z-[120] flex flex-col items-center justify-center gap-6 select-none"
              style={{ backgroundColor: splashBackground?.color ?? "var(--gl-dock-bg, #08090d)", transition: "background-color 0.2s" }}
            >
              <motion.div
                data-startup-logo
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                className="flex items-center justify-center text-white pointer-events-none"
              >
                <BrandLogo className="w-14 h-14" />
              </motion.div>

              <div className="flex flex-col items-center gap-3 pointer-events-none">
                <div
                  data-startup-progress
                  className={`w-40 h-[2px] rounded-full overflow-hidden relative ${splashLight ? "bg-black/10" : "bg-white/10"}`}
                >
                  <motion.div
                    data-startup-progress-fill
                    className="absolute inset-y-0 w-16 rounded-full"
                    style={{ backgroundColor: splashLight ? "#1a1b20" : "var(--gl-chart-1, #ffffff)" }}
                    initial={{ x: -64 }}
                    animate={{ x: 160 }}
                    transition={{
                      repeat: Infinity,
                      duration: 1.05,
                      ease: "easeInOut",
                    }}
                  />
                </div>
                <span className={`text-[11px] uppercase tracking-[0.2em] font-medium ${splashLight ? "text-black/55" : "text-white/45"}`}>
                  {bootMessage}
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Release notes shown after the update installer has been launched */}
        <AnimatePresence>
          {releaseNotesPopup && (
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-[130] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
              onMouseDown={(event) => { if (event.target === event.currentTarget) setReleaseNotesPopup(null); }}
            >
              <motion.div
                initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }}
                role="dialog" aria-modal="true" aria-labelledby="update-release-notes-title"
                className="gl-nav-dock flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-white/15 shadow-2xl backdrop-blur-2xl"
              >
                <div className="flex items-start justify-between gap-4 border-b border-white/10 px-6 py-5">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-300/80">{pick("Mise à jour lancée", "Update started")}</div>
                    <h2 id="update-release-notes-title" className="mt-1 text-lg font-bold text-white">{pick("Notes de version · v" + releaseNotesPopup.latest_version, "Release notes · v" + releaseNotesPopup.latest_version)}</h2>
                  </div>
                  <button type="button" onClick={() => setReleaseNotesPopup(null)} aria-label={pick("Fermer", "Close")} className="rounded-full p-2 text-white/55 transition hover:bg-white/10 hover:text-white">×</button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 text-sm leading-7 text-white/75">
                  {releaseNotesPopup.notes.trim() ? <div className="release-notes-markdown" dangerouslySetInnerHTML={{ __html: renderReleaseNotesMarkdown(releaseNotesPopup.notes) }} /> : <p className="text-white/45">{pick("Aucune note de version disponible.", "No release notes are available.")}</p>}
                </div>
                <div className="flex justify-end border-t border-white/10 px-6 py-4">
                  <button type="button" onClick={() => setReleaseNotesPopup(null)} className="rounded-full bg-white px-5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200">{pick("Fermer", "Close")}</button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
        {/* Automatic Update Notification */}
        <AnimatePresence>
          {availableUpdate && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              className="fixed bottom-5 left-24 z-50 flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-black/95 border border-white/15 shadow-[0_16px_40px_rgba(0,0,0,0.85)] text-xs text-white"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
              <div className="flex flex-col">
                <span className="font-semibold">
                  {pick(
                    `Mise à jour disponible : v${availableUpdate.latest_version}`,
                    `Update available: v${availableUpdate.latest_version}`
                  )}
                </span>
                <span className="text-[11px] text-white/50">
                  {pick(
                    `Version actuelle v${availableUpdate.current_version}`,
                    `Current v${availableUpdate.current_version}`
                  )}
                </span>
              </div>
              <button
                type="button"
                disabled={installingUpdate}
                onClick={() => void handleInstallUpdate()}
                className="ml-1 h-7 px-3 rounded-full bg-white text-zinc-950 font-semibold hover:bg-zinc-100 transition disabled:opacity-60"
              >
                {installingUpdate
                  ? pick("Téléchargement...", "Downloading...")
                  : pick("Mettre à jour", "Update")}
              </button>
              <a
                href={availableUpdate.release_url}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] text-white/60 hover:text-white underline"
              >
                {pick("Notes", "Notes")}
              </a>
              <button
                type="button"
                onClick={handleDismissUpdate}
                aria-label={pick("Ignorer", "Dismiss")}
                className="text-white/45 hover:text-white pl-1"
              >
                ×
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <Suspense fallback={null}>{rpcEditorGame && settings.discord_rpc_enabled && <GameRpcEditor key={rpcEditorGame.id} game={rpcEditorGame} profile={settings.game_discord_rpc_profiles?.[rpcEditorGame.id]} fallbackApplicationId={settings.discord_client_id ?? ""} launcherTheme={settings.discord_rpc_launcher_theme ?? "dark"} smallImageTheme={settings.discord_rpc_small_image_theme ?? "dark"} onClose={() => setRpcEditorGame(null)} onSave={async (profile) => { await handleSaveGameDiscordRpcProfile(rpcEditorGame.id, profile); }} />}</Suspense>

        {/* Visible progress indicator while the library is rescanned after startup. */}
        <AnimatePresence>
          {refreshingLibrary && !initialLoading && (
            <motion.div
              role="progressbar"
              aria-label={pick("Scan des bibliothèques en cours", "Scanning game libraries")}
              aria-valuemin={0}
              aria-valuemax={100}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="pointer-events-none fixed inset-x-0 top-0 z-[110] h-[3px] overflow-hidden bg-white/10"
            >
              <motion.div
                className="absolute inset-y-0 w-1/3 rounded-full bg-white/90"
                initial={{ x: "-100%" }}
                animate={{ x: "400%" }}
                transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Discreet toast notification */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              className={`fixed bottom-5 z-50 px-4 py-2 rounded-full bg-black/85 backdrop-blur-xl text-xs font-medium text-white shadow-xl ${
                hasFriendsDock ? "right-28" : "right-8"
              }`}
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>

        {!initialLoading && navMode === "arrows" && (
          <div className="gl-nav-dock fixed left-[76px] top-4 z-40 h-11 flex items-center gap-0.5 px-1.5 rounded-full bg-black border-0 shadow-[0_10px_30px_rgba(0,0,0,0.65)]">
            <button key={canGoBack ? "back-on" : "back-off"} type="button" onClick={handleNavigateBack} disabled={!canGoBack} aria-label={pick("Page précédente", "Previous page")} title={pick("Page précédente", "Previous page")} className={`${canGoBack ? "gl-pop-in " : ""}grid h-8 w-8 place-items-center rounded-full text-white/80 transition hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:text-white/25`}>
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
            </button>
            <button type="button" onClick={handleNavigateForward} disabled={!canGoForward} aria-label={pick("Page suivante", "Next page")} title={pick("Page suivante", "Next page")} className="grid h-8 w-8 place-items-center rounded-full text-white/80 transition hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:text-white/25">
              <ChevronRight className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
        )}

        <AnimatePresence>
          {!initialLoading && navMode === "back" && canGoBack && backButtonVisible && (
            <motion.button
              type="button"
              initial={{ opacity: 0, scale: 0.82, x: -8, y: 10, filter: "blur(4px)" }}
              animate={{
                opacity: 1,
                scale: 1,
                x: 0,
                y: 0,
                filter: "blur(0px)",
                transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] },
              }}
              exit={{
                opacity: 0,
                scale: 0.78,
                x: -14,
                y: 10,
                rotate: -8,
                filter: "blur(5px)",
                transition: { duration: 0.32, ease: [0.4, 0, 1, 1] },
              }}
              style={{ transformOrigin: "bottom left" }}
              onClick={handleNavigateBack}
              title={pick("Revenir à la fenêtre précédente", "Return to the previous view")}
              aria-label={pick("Retour à la fenêtre précédente", "Back to previous view")}
              className={`fixed ${viewMode === "hero" ? "bottom-20" : "bottom-5"} ${viewMode === "hero" ? "left-[26px]" : "left-5"} z-[90] gl-nav-dock pointer-events-auto grid h-10 w-10 place-items-center rounded-full border border-white/10 text-white/75 shadow-[0_10px_30px_rgba(0,0,0,0.65)] transition hover:text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white/80`}
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2} />
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
    </I18nProvider>
  );
}

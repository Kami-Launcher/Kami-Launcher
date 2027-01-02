import type {
  AppSettings,
  BoostSettings,
  CaptureItem,
  Game,
  GameSource,
  PluginInfo,
  PrismInstanceDetails,
  PrismInstanceAsset,
  PrismInstalledMod,
  PrismModrinthProject,
  PrismServerEntry,
  PlaytimeAnalytics,
  ReplayStatus,
  SteamProfile,
  SteamSocialData,
  StorageOverview,
} from "../../../src/types";
import { DEMO_GAMES } from "../data/demoGames";

const BASE = import.meta.env.BASE_URL || "/";
const now = () => Math.floor(Date.now() / 1000);
const dayKey = (date: Date) => date.toISOString().slice(0, 10);

const defaultCapture = {
  enabled: true,
  clip_hotkey: "F9",
  screenshot_hotkey: "F8",
  bookmark_hotkey: "F10",
  replay_duration: 30,
  fps: 60,
  codec: "h264" as const,
  quality: "medium" as const,
  resolution: "native" as const,
  include_cursor: true,
  auto_start_replay: false,
  auto_record_on_game: true,
  auto_clip_achievements: true,
  auto_clip_cs2_gsi: false,
  auto_clip_dota2_gsi: false,
  auto_clip_ocr: true,
  auto_clip_lol_api: true,
  auto_clip_cooldown_secs: 25,
  sound_feedback: false,
  custom_captures_dir: "",
  audio_device: "auto",
  mic_device: "none",
  mic_noise_suppression: true,
  max_storage_gb: 0,
  overlay_enabled: true,
  overlay_position: "top-right" as const,
  medal_sync_pages: 3,
};

const defaultBoost: BoostSettings = {
  profile: "competitive",
  realtime_boost: true,
  auto_boost_on_launch: true,
  high_performance_power: true,
  high_cpu_priority: true,
  cpu_sets_optimization: true,
  eco_qos_background: true,
  pro_balance_dynamic: true,
  high_res_timer: true,
  directx_gpu_optimizations: true,
  trim_ram_on_launch: true,
  throttle_background_apps: true,
  enable_windows_game_mode: true,
  disable_game_dvr: false,
  disable_mouse_accel: false,
};

function buildDailyMinutes(): Record<string, number> {
  const values: Record<string, number> = {};
  const anchor = new Date();
  for (let offset = 0; offset < 365; offset += 1) {
    if (offset % 3 === 0 || offset % 8 === 0) {
      const date = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate() - offset));
      values[dayKey(date)] = 25 + ((offset * 37) % 205);
    }
  }
  return values;
}

const activityLog = buildDailyMinutes();

const DEMO_LANGUAGE_CHOICE_KEY = "kami-web-demo-language-choice";

const defaultSettings: AppSettings = {
  steam_api_key: "",
  steam_id: "",
  favorites: DEMO_GAMES.filter((game) => game.is_favorite).map((game) => game.id),
  tray_pinned_favorites: [],
  hidden_game_ids: [],
  stats_excluded_game_ids: [],
  custom_games: [],
  activity_log: activityLog,
  game_daily_playtime: {},
  profile_custom: {
    display_name: "Kami Player",
    avatar_path: "",
    banner_path: "",
    status_mode: "online",
    status_text: "En ligne",
    accent_ring: "violet",
  },
  discord_rpc_enabled: false,
  discord_rpc_show_idle: true,
  discord_rpc_only_selected_games: false,
  discord_rpc_selected_games: [],
  discord_rpc_use_game_cover: true,
  discord_rpc_kami_artwork: "cover",
  discord_rpc_launcher_theme: "dark",
  discord_rpc_small_image_theme: "dark",
  discord_webhook_url: "",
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
  process_poll_secs: 3,
  custom_heroes: {},
  custom_covers: {},
  custom_logos: {},
  custom_icons: {},
  playtime_offsets: {},
  hero_shuffle_images: {},
  capture: defaultCapture,
  boost: defaultBoost,
  game_boost_profiles: {},
  game_launch_args: {},
  game_discord_rpc_profiles: {},
  game_discord_rpc_modes: {},
  game_discord_rpc_kami_artwork_modes: {},
  game_discord_rpc_launcher_themes: {},
  game_discord_rpc_small_image_themes: {},
  enabled_plugins: ["steam", "epic", "riot", "gog"],
  plugins_initialized: true,
};

let settingsCache: AppSettings | null = null;
let runningGameIds = new Set<string>();
let replayActive = false;
let replaySeconds = 18;
let demoMicrophoneTestActive = false;
const DEMO_LOCAL_CLIP_VIDEO_URLS = [
  "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4",
  "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4",
  "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4",
];
let demoLocalClipSequence = 0;

type DemoMedalClip = {
  id: string;
  title: string;
  game: string;
  /** Unix timestamp in milliseconds, matching the desktop MedalClip contract. */
  created: number;
  seconds: number;
  views: number;
  thumbnail: string;
  privacy: number;
  pinned: boolean;
};

type DemoMedalClipPage = {
  clips: DemoMedalClip[];
  nextOffset: number | null;
};

const DEMO_MEDAL_PINS_KEY = "kami-web-demo-medal-pins";
const DEMO_MEDAL_PREVIEW_VIDEO =
  "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4";

function demoMedalThumbnail(gameId: string): string {
  const game = DEMO_GAMES.find((item) => item.id === gameId);
  return game?.hero_url || game?.cover_url || BASE + "screenshots/game-launcher-replay.webp";
}

const demoMedalSeeds = [
  { id: "demo-medal-cs2-ace", title: "ACE clutch sur Mirage", gameId: "demo-cs2", game: "Counter-Strike 2", age: 18 * 60, seconds: 34, views: 1842, privacy: 0 },
  { id: "demo-medal-fortnite-win", title: "Dernier cercle — victoire royale", gameId: "demo-fortnite", game: "Fortnite", age: 2 * 3600, seconds: 48, views: 936, privacy: 0 },
  { id: "demo-medal-valorant-1v3", title: "Un 1v3 qui termine le round", gameId: "demo-valorant", game: "VALORANT", age: 9 * 3600, seconds: 29, views: 2741, privacy: 1 },
  { id: "demo-medal-elden-boss", title: "Le boss tombe enfin", gameId: "demo-elden-ring", game: "ELDEN RING", age: 26 * 3600, seconds: 62, views: 510, privacy: 0 },
  { id: "demo-medal-hades-run", title: "Une sortie parfaite des Enfers", gameId: "demo-hades", game: "Hades", age: 2 * 86400, seconds: 41, views: 1280, privacy: 0 },
  { id: "demo-medal-cyberpunk", title: "Night City sous les néons", gameId: "demo-cyberpunk", game: "Cyberpunk 2077", age: 4 * 86400, seconds: 55, views: 702, privacy: 1 },
  { id: "demo-medal-bg3", title: "Le plan qui retourne le combat", gameId: "demo-bg3", game: "Baldur’s Gate 3", age: 6 * 86400, seconds: 73, views: 398, privacy: 0 },
  { id: "demo-medal-witcher", title: "Un contrat de sorceleur mouvementé", gameId: "demo-witcher3-gog", game: "The Witcher 3: Wild Hunt", age: 9 * 86400, seconds: 46, views: 861, privacy: 0 },
] as const;

function readDemoMedalPins(): Set<string> {
  try {
    const stored = localStorage.getItem(DEMO_MEDAL_PINS_KEY);
    if (stored !== null) {
      const parsed = JSON.parse(stored) as unknown;
      return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
    }
  } catch {
    // The preview remains usable when browser storage is unavailable or invalid.
  }
  return new Set(["demo-medal-fortnite-win"]);
}

let demoMedalClips: DemoMedalClip[] = (() => {
  const pinnedIds = readDemoMedalPins();
  const currentTime = Date.now();
  return demoMedalSeeds.map((seed) => ({
    id: seed.id,
    title: seed.title,
    game: seed.game,
    created: currentTime - seed.age * 1000,
    seconds: seed.seconds,
    views: seed.views,
    thumbnail: demoMedalThumbnail(seed.gameId),
    privacy: seed.privacy,
    pinned: pinnedIds.has(seed.id),
  }));
})();

function persistDemoMedalPins(): void {
  try {
    localStorage.setItem(
      DEMO_MEDAL_PINS_KEY,
      JSON.stringify(demoMedalClips.filter((clip) => clip.pinned).map((clip) => clip.id)),
    );
  } catch {
    // Pins remain active for the current page session when browser storage is unavailable.
  }
}

function demoMedalPage(offset = 0, limit = 100): DemoMedalClipPage {
  const safeOffset = Math.max(0, Math.floor(offset));
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const clips = demoMedalClips.slice(safeOffset, safeOffset + safeLimit).map((clip) => ({ ...clip }));
  const nextOffset = safeOffset + clips.length < demoMedalClips.length
    ? safeOffset + clips.length
    : null;
  return { clips, nextOffset };
}


let captureItems: CaptureItem[] = [
  {
    id: "web-local-clip-cs2",
    filename: "kami-cs2-ace.mp4",
    path: DEMO_LOCAL_CLIP_VIDEO_URLS[0] + "#t=0.1",
    kind: "clip",
    created_at: now() - 12 * 60,
    size_bytes: 18_420_000,
    game_name: "Counter-Strike 2",
    auto_captured: false,
    trigger_label: "Clip manuel",
    pinned: true,
    custom_title: "ACE sur Mirage",
    markers: [],
    audio_tracks: [],
  },
  {
    id: "web-local-clip-valorant",
    filename: "kami-valorant-clutch.mp4",
    path: DEMO_LOCAL_CLIP_VIDEO_URLS[1] + "#t=0.1",
    kind: "clip",
    created_at: now() - 3 * 3600,
    size_bytes: 24_800_000,
    game_name: "VALORANT",
    auto_captured: true,
    trigger_label: "Élimination automatique",
    pinned: false,
    custom_title: "Clutch 1v3",
    markers: [],
    audio_tracks: [],
  },
  {
    id: "web-local-clip-cyberpunk",
    filename: "kami-cyberpunk-drive.mp4",
    path: DEMO_LOCAL_CLIP_VIDEO_URLS[2] + "#t=0.1",
    kind: "clip",
    created_at: now() - 2 * 86400,
    size_bytes: 31_600_000,
    game_name: "Cyberpunk 2077",
    auto_captured: false,
    trigger_label: "Clip manuel",
    pinned: false,
    custom_title: "Virée nocturne à Night City",
    markers: [],
    audio_tracks: [],
  },
  {
    id: "web-capture-library",
    filename: "kami-library-overview.png",
    path: BASE + "screenshots/game-launcher-library.png",
    kind: "screenshot",
    created_at: now() - 3600,
    size_bytes: 2_480_000,
    game_name: "Bibliothèque",
    auto_captured: false,
    trigger_label: null,
    pinned: true,
    custom_title: "Bibliothèque Kami",
    markers: [],
    audio_tracks: [],
  },
  {
    id: "web-capture-hero",
    filename: "kami-home-screen.png",
    path: BASE + "screenshots/game-launcher-hero.png",
    kind: "screenshot",
    created_at: now() - 86_400,
    size_bytes: 3_120_000,
    game_name: "Accueil",
    auto_captured: false,
    trigger_label: null,
    pinned: false,
    custom_title: "Accueil",
    markers: [],
    audio_tracks: [],
  },
];

const WEB_DEMO_CAPTURES_KEY = "kami-web-demo-captures";
try {
  const savedCaptures = JSON.parse(localStorage.getItem(WEB_DEMO_CAPTURES_KEY) || "null") as unknown;
  if (Array.isArray(savedCaptures)) {
    captureItems = savedCaptures.filter((item): item is CaptureItem =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as CaptureItem).id === "string" &&
      typeof (item as CaptureItem).filename === "string" &&
      typeof (item as CaptureItem).path === "string" &&
      ((item as CaptureItem).kind === "clip" || (item as CaptureItem).kind === "screenshot")
    );
  }
} catch {
  // Use the example captures when browser storage is unavailable or invalid.
}
demoLocalClipSequence = captureItems.filter((capture) => capture.kind === "clip").length;

function persistDemoCaptures(): void {
  try {
    localStorage.setItem(WEB_DEMO_CAPTURES_KEY, JSON.stringify(captureItems));
  } catch {
    // Capture interactions remain available in memory if browser storage is unavailable.
  }
}

const plugins: PluginInfo[] = [
  { id: "steam", name: "Steam", category: "launcher", platforms: ["windows", "macos", "linux"], supported: true, enabled: true, detected: true, data_path: "/demo/Steam", instance_count: 1, direct_launch: true },
  { id: "epic", name: "Epic Games", category: "launcher", platforms: ["windows", "macos", "linux"], supported: true, enabled: true, detected: true, data_path: "/demo/Epic", instance_count: 1, direct_launch: true },
  { id: "riot", name: "Riot Client", category: "launcher", platforms: ["windows", "macos"], supported: true, enabled: true, detected: true, data_path: "/demo/Riot Games", instance_count: 1, direct_launch: true },
  { id: "gog", name: "GOG Galaxy", category: "launcher", platforms: ["windows", "macos"], supported: true, enabled: true, detected: true, data_path: "/demo/GOG Galaxy", instance_count: 1, direct_launch: true },
  { id: "battlenet", name: "Battle.net", category: "launcher", platforms: ["windows", "macos"], supported: true, enabled: true, detected: true, data_path: "/demo/Battle.net", instance_count: 1, direct_launch: true },
  { id: "ubisoft", name: "Ubisoft Connect", category: "launcher", platforms: ["windows", "macos"], supported: true, enabled: true, detected: true, data_path: "/demo/Ubisoft Connect", instance_count: 1, direct_launch: true },
  { id: "ea", name: "EA app", category: "launcher", platforms: ["windows", "macos"], supported: true, enabled: true, detected: true, data_path: "/demo/EA app", instance_count: 1, direct_launch: true },
  { id: "rockstar", name: "Rockstar Games Launcher", category: "launcher", platforms: ["windows"], supported: true, enabled: true, detected: true, data_path: "/demo/Rockstar Games", instance_count: 1, direct_launch: true },
  { id: "xbox", name: "Xbox app", category: "launcher", platforms: ["windows"], supported: true, enabled: true, detected: true, data_path: "/demo/Xbox", instance_count: 1, direct_launch: true },
  { id: "prism", name: "Prism Launcher", category: "minecraft", platforms: ["windows", "macos", "linux"], supported: true, enabled: true, detected: true, data_path: "/demo/PrismLauncher", instance_count: 2, direct_launch: true },
];

// Les interrupteurs des launchers restent mémorisés entre les visites de la démo.
try {
  const savedPluginIds = JSON.parse(localStorage.getItem("kami-web-demo-plugins") || "null") as unknown;
  if (Array.isArray(savedPluginIds)) {
    plugins.forEach((plugin) => {
      plugin.enabled = savedPluginIds.includes(plugin.id);
    });
  }
} catch {
  // Ignore les préférences invalides et conserve les valeurs par défaut.
}

function readSettings(): AppSettings {
  if (settingsCache) return settingsCache;
  let stored: Partial<AppSettings> = {};
  try {
    stored = JSON.parse(localStorage.getItem("kami-web-demo-settings") || "{}") as Partial<AppSettings>;
  } catch {
    stored = {};
  }
  let chosenLanguage: AppSettings["language"] = undefined;
  try {
    const savedLanguage = localStorage.getItem(DEMO_LANGUAGE_CHOICE_KEY);
    if (savedLanguage === "fr" || savedLanguage === "en" || savedLanguage === "es" || savedLanguage === "de" || savedLanguage === "pl") {
      chosenLanguage = savedLanguage;
    }
  } catch {
    // The LanguagePrompt still works in memory when browser storage is disabled.
  }
  settingsCache = {
    ...defaultSettings,
    ...stored,
    // Ignore legacy demo defaults: the language is considered chosen only after
    // the visitor explicitly selects it in the first-run language prompt.
    language: chosenLanguage,
    capture: { ...defaultCapture, ...(stored.capture ?? {}) },
    boost: { ...defaultBoost, ...(stored.boost ?? {}) },
    custom_heroes: stored.custom_heroes ?? defaultSettings.custom_heroes,
    custom_covers: stored.custom_covers ?? defaultSettings.custom_covers,
    custom_logos: stored.custom_logos ?? defaultSettings.custom_logos,
    custom_icons: stored.custom_icons ?? defaultSettings.custom_icons,
    game_boost_profiles: stored.game_boost_profiles ?? {},
    game_launch_args: stored.game_launch_args ?? {},
    game_discord_rpc_profiles: stored.game_discord_rpc_profiles ?? {},
    game_discord_rpc_modes: stored.game_discord_rpc_modes ?? {},
    game_discord_rpc_kami_artwork_modes: stored.game_discord_rpc_kami_artwork_modes ?? {},
    game_discord_rpc_launcher_themes: stored.game_discord_rpc_launcher_themes ?? {},
    game_discord_rpc_small_image_themes: stored.game_discord_rpc_small_image_themes ?? {},
  } as AppSettings;
  return settingsCache;
}

function persistSettings(next: AppSettings): AppSettings {
  settingsCache = next;
  try {
    localStorage.setItem("kami-web-demo-settings", JSON.stringify(next));
    if (next.language) localStorage.setItem(DEMO_LANGUAGE_CHOICE_KEY, next.language);
  } catch {
    // The preview remains usable in memory if browser storage is disabled.
  }
  if (next.language) {
    window.dispatchEvent(new CustomEvent("kami-web-demo-language-changed", { detail: next.language }));
  }
  return next;
}

function patchSettings(patch: Partial<AppSettings>): AppSettings {
  const current = readSettings();
  return persistSettings({
    ...current,
    ...patch,
    capture: { ...current.capture, ...(patch.capture ?? {}) },
    boost: { ...defaultBoost, ...current.boost, ...(patch.boost ?? {}) },
  });
}

function getGames(): Game[] {
  const settings = readSettings();
  const favoriteIds = new Set(settings.favorites);
  const demo = DEMO_GAMES
    .filter((game) => plugins.find((plugin) => plugin.id === game.source)?.enabled !== false)
    .map((game) => ({
      ...game,
      hero_url: settings.custom_heroes?.[game.id] || game.hero_url,
      cover_url: settings.custom_covers?.[game.id] || game.cover_url,
      logo_url: settings.custom_logos?.[game.id] || game.logo_url,
      icon_url: settings.custom_icons?.[game.id] || game.icon_url,
      is_favorite: favoriteIds.has(game.id),
    }));
  const custom = settings.custom_games.map((game) => ({
    id: game.id,
    appid: null,
    name: game.name,
    source: "local" as GameSource,
    size_on_disk: 0,
    last_played: game.last_played ?? 0,
    playtime_minutes: game.playtime_minutes ?? 0,
    playtime_2weeks_minutes: 0,
    exe_path: game.exe_path,
    install_dir: game.install_dir ?? null,
    hero_url: game.hero_url ?? "",
    logo_url: game.logo_url ?? "",
    cover_url: game.cover_url ?? "",
    icon_url: game.logo_url ?? "",
    is_favorite: favoriteIds.has(game.id),
    tag: "Local",
  }));
  return [...demo, ...custom];
}

function getAnalytics(): PlaytimeAnalytics {
  const games = getGames();
  const daily_totals: Record<string, number> = {};
  const game_daily_minutes: Record<string, Record<string, number>> = {};
  const game_lifetime_minutes: Record<string, number> = {};
  const daily_session_counts: Record<string, number> = {};
  const game_metadata: NonNullable<PlaytimeAnalytics["game_metadata"]> = {};

  games.forEach((game) => {
    game_daily_minutes[game.id] = {};
    game_lifetime_minutes[game.id] = game.playtime_minutes;
    game_metadata[game.id] = {
      game_name: game.name,
      source: game.source,
      hero_url: game.hero_url,
      logo_url: game.logo_url,
      cover_url: game.cover_url,
      icon_url: game.icon_url,
      last_played: game.last_played,
    };
  });

  for (let offset = 0; offset < 365; offset += 1) {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - offset);
    const key = dayKey(date);
    let total = 0;
    let sessions = 0;
    if (offset % 3 === 0 || offset % 8 === 0) {
      games.forEach((game, index) => {
        if ((offset + index * 3) % 5 === 0) return;
        const mins = 18 + ((offset * 19 + index * 43) % 150);
        game_daily_minutes[game.id][key] = mins;
        total += mins;
        sessions += 1;
      });
    }
    if (total > 0) {
      daily_totals[key] = total;
      daily_session_counts[key] = sessions;
    }
  }

  const recent_sessions = Array.from({ length: 14 }, (_, index) => {
    const game = games[index % games.length];
    const startedAt = now() - (index * 7_200 + 1_800);
    return {
      session_id: "web-session-" + index,
      game_id: game.id,
      game_name: game.name,
      hero_url: game.hero_url,
      logo_url: game.logo_url,
      cover_url: game.cover_url,
      icon_url: game.icon_url,
      date: dayKey(new Date(startedAt * 1000)),
      start_time: new Date(startedAt * 1000).toISOString(),
      duration_mins: 24 + ((index * 17) % 126),
      started_at: startedAt,
    };
  });

  return {
    daily_totals,
    game_daily_minutes,
    game_lifetime_minutes,
    daily_session_counts,
    hourly_matrix: [
      [12, 22, 38, 17, 7, 3, 1],
      [4, 14, 42, 48, 24, 8, 2],
      [2, 8, 28, 54, 41, 18, 5],
      [1, 4, 13, 30, 52, 33, 12],
    ],
    total_sessions: 186,
    avg_session_mins: 74,
    recent_sessions,
    current_device_id: "kami-web-preview",
    current_device_name: "Navigateur web",
    game_metadata,
  };
}

function getReplayStatus(): ReplayStatus {
  return {
    active: replayActive,
    encoder: "Web preview",
    ffmpeg_available: true,
    replay_duration: readSettings().capture.replay_duration,
    fps: readSettings().capture.fps,
    clip_hotkey: readSettings().capture.clip_hotkey,
    screenshot_hotkey: readSettings().capture.screenshot_hotkey,
    bookmark_hotkey: readSettings().capture.bookmark_hotkey,
    buffered_secs: replayActive ? replaySeconds : 0,
    audio_active: false,
    mic_active: false,
    audio_device: "Navigateur",
    active_game: runningGameIds.size ? getGames().find((game) => runningGameIds.has(game.id))?.name ?? null : null,
    last_error: null,
    last_event: replayActive ? "buffering" : null,
  };
}

function makeScreenshot(): CaptureItem {
  const game = getGames()[0];
  return {
    id: "web-screenshot-" + crypto.randomUUID(),
    filename: "kami-web-capture-" + new Date().toISOString().replace(/[:.]/g, "-") + ".png",
    path: BASE + "screenshots/game-launcher-library.png",
    kind: "screenshot",
    created_at: now(),
    size_bytes: 1_840_000,
    game_name: game?.name ?? null,
    auto_captured: false,
    trigger_label: "Capture de démonstration",
    pinned: false,
    custom_title: "Capture web de démonstration",
    markers: [],
    audio_tracks: [],
  };
}

function makeClip(): CaptureItem {
  const id = "web-clip-" + crypto.randomUUID();
  const sequence = demoLocalClipSequence++;
  const videoUrl = DEMO_LOCAL_CLIP_VIDEO_URLS[sequence % DEMO_LOCAL_CLIP_VIDEO_URLS.length];
  const previewTime = (sequence % 12) * 0.5 + 0.1;
  return {
    id,
    filename: `${id}.mp4`,
    path: `${videoUrl}#t=${previewTime.toFixed(1)}`,
    kind: "clip",
    created_at: now(),
    size_bytes: 18_420_000,
    game_name: getGames()[0]?.name ?? "Jeu de démonstration",
    auto_captured: false,
    trigger_label: "Replay web simulé",
    pinned: false,
    custom_title: "Nouveau clip de démonstration",
    markers: [],
    audio_tracks: [],
  };
}

function steamProfile(name: string, id: string, state: number, game: string | null = null, showLogo = false): SteamProfile {
  return {
    steam_id: id,
    persona_name: name,
    avatar_url: showLogo ? BASE + "game-launcher-logo.png" : "",
    persona_state: state,
    game_extra_info: game,
    game_id: null,
  };
}

const demoFriends: SteamProfile[] = [
  steamProfile("Nina", "76561198000000001", 1),
  steamProfile("LeNomade", "76561198000000002", 1, "Counter-Strike 2"),
  steamProfile("Mika", "76561198000000003", 3),
  steamProfile("Sacha", "76561198000000004", 1, "Minecraft"),
  steamProfile("Jules", "76561198000000007", 1),
  steamProfile("Inès", "76561198000000008", 3),
  steamProfile("Maxime", "76561198000000009", 0),
  steamProfile("Yuki", "76561198000000010", 0),
  steamProfile("Noah", "76561198000000005", 0),
  steamProfile("Léa", "76561198000000006", 3),
  steamProfile("Emma", "76561198000000011", 0),
  steamProfile("Lucas", "76561198000000012", 0),
  steamProfile("Chloé", "76561198000000013", 3),
  steamProfile("Théo", "76561198000000014", 0),
  steamProfile("Maya", "76561198000000015", 3),
  steamProfile("Rayan", "76561198000000016", 0),
  steamProfile("Iris", "76561198000000017", 0),
  steamProfile("Kylian", "76561198000000018", 0),
  steamProfile("Sam", "76561198000000019", 3),
  steamProfile("Aïcha", "76561198000000020", 0),
];

const socialData: SteamSocialData = {
  profile: steamProfile("Kami Player", "76561198000000000", 1, null, true),
  friends: demoFriends.slice(0, 8),
  all_friends: demoFriends,
  total_friends: demoFriends.length,
};


const prismDemoDetails: Record<string, PrismInstanceDetails> = {
  "demo-prism-better-mc": {
    size_on_disk: 38 * 1024 * 1024 * 1024,
    minecraft_version: "1.20.1",
    mod_loader: "Forge 47.3.0",
    modrinth_matched: 8,
    modpack: null,
    mods: [
      { file_name: "embeddium-0.3.31.jar", size_bytes: 7_800_000, title: "Embeddium", description: "Optimisation du rendu et des performances.", icon_url: null, project_url: "https://modrinth.com/mod/embeddium", version: "0.3.31", project_id: "embeddium" },
      { file_name: "oculus-mc1.20.1-1.7.0.jar", size_bytes: 3_900_000, title: "Oculus", description: "Compatibilité shaders pour Forge.", icon_url: null, project_url: "https://modrinth.com/mod/oculus", version: "1.7.0", project_id: "oculus" },
      { file_name: "jei-1.20.1-forge-15.20.0.106.jar", size_bytes: 1_500_000, title: "Just Enough Items", description: "Recettes et usages des objets.", icon_url: null, project_url: "https://modrinth.com/mod/jei", version: "15.20.0.106", project_id: "jei" },
      { file_name: "waystones-forge-1.20.1-14.1.6.jar", size_bytes: 2_100_000, title: "Waystones", description: "Téléportation entre points de passage.", icon_url: null, project_url: "https://modrinth.com/mod/waystones", version: "14.1.6", project_id: "waystones" },
      { file_name: "appleskin-forge-mc1.20.1-2.5.1.jar", size_bytes: 260_000, title: "AppleSkin", description: "Informations de faim et de saturation.", icon_url: null, project_url: "https://modrinth.com/mod/appleskin", version: "2.5.1", project_id: "appleskin" },
      { file_name: "xaeros-minimap- forge-24.6.1.jar", size_bytes: 1_900_000, title: "Xaero's Minimap", description: "Mini-carte et repères.", icon_url: null, project_url: "https://modrinth.com/mod/xaeros-minimap", version: "24.6.1", project_id: "xaeros-minimap" },
      { file_name: "sophisticatedbackpacks-1.20.1-3.23.4.1.jar", size_bytes: 4_100_000, title: "Sophisticated Backpacks", description: "Sacs à dos améliorables et configurables.", icon_url: null, project_url: "https://modrinth.com/mod/sophisticated-backpacks", version: "3.23.4.1", project_id: "sophisticated-backpacks" },
      { file_name: "bettercombat-forge-1.8.6.jar", size_bytes: 1_200_000, title: "Better Combat", description: "Système de combat animé.", icon_url: null, project_url: "https://modrinth.com/mod/better-combat", version: "1.8.6", project_id: "better-combat" },
    ],
  },
  "demo-prism-cobblemon": {
    size_on_disk: 24 * 1024 * 1024 * 1024,
    minecraft_version: "1.21.1",
    mod_loader: "Fabric 0.16.5",
    modrinth_matched: 7,
    modpack: null,
    mods: [
      { file_name: "Cobblemon-fabric-1.6.1+1.21.1.jar", size_bytes: 18_400_000, title: "Cobblemon", description: "Ajoute un univers de créatures à collectionner dans Minecraft.", icon_url: null, project_url: "https://modrinth.com/mod/cobblemon", version: "1.6.1", project_id: "cobblemon" },
      { file_name: "fabric-api-0.110.0+1.21.1.jar", size_bytes: 2_200_000, title: "Fabric API", description: "Bibliothèque commune aux mods Fabric.", icon_url: null, project_url: "https://modrinth.com/mod/fabric-api", version: "0.110.0", project_id: "fabric-api" },
      { file_name: "sodium-fabric-0.6.5+mc1.21.1.jar", size_bytes: 1_100_000, title: "Sodium", description: "Rendu graphique optimisé.", icon_url: null, project_url: "https://modrinth.com/mod/sodium", version: "0.6.5", project_id: "sodium" },
      { file_name: "lithium-fabric-0.14.3+mc1.21.1.jar", size_bytes: 730_000, title: "Lithium", description: "Optimisations du moteur de jeu.", icon_url: null, project_url: "https://modrinth.com/mod/lithium", version: "0.14.3", project_id: "lithium" },
      { file_name: "iris-fabric-1.8.1+mc1.21.1.jar", size_bytes: 2_600_000, title: "Iris Shaders", description: "Prise en charge des shaders.", icon_url: null, project_url: "https://modrinth.com/mod/iris", version: "1.8.1", project_id: "iris" },
      { file_name: "terralith-2.5.8.jar", size_bytes: 14_000_000, title: "Terralith", description: "Génération de nouveaux biomes et paysages.", icon_url: null, project_url: "https://modrinth.com/mod/terralith", version: "2.5.8", project_id: "terralith" },
      { file_name: "emi-1.1.22+1.21.1.jar", size_bytes: 2_400_000, title: "EMI", description: "Recettes et recherche d'objets.", icon_url: null, project_url: "https://modrinth.com/mod/emi", version: "1.1.22", project_id: "emi" },
    ],
  },
};


type PrismDemoState = {
  details: Record<string, PrismInstanceDetails>;
  disabledMods: Record<string, PrismInstalledMod[]>;
  assets: Record<string, { resourcepacks: PrismInstanceAsset[]; shaderpacks: PrismInstanceAsset[] }>;
  files: Record<string, Record<string, string[]>>;
  servers: Record<string, PrismServerEntry[]>;
  options: Record<string, string>;
  config: Record<string, string>;
  screenshots: Record<string, string[]>;
  logs: Record<string, string>;
};

const PRISM_DEMO_STORAGE_KEY = "kami-web-demo-prism-instances";

const prismModrinthCatalog: Record<"mods" | "resourcepacks" | "shaderpacks", PrismModrinthProject[]> = {
  mods: [
    { project_id: "jade", title: "Jade", description: "Affiche des informations utiles sur les blocs et les entités.", icon_url: null, downloads: 28400000, latest_version: "15.10.0" },
    { project_id: "ferrite-core", title: "FerriteCore", description: "Réduit l'utilisation de mémoire de Minecraft.", icon_url: null, downloads: 18700000, latest_version: "7.0.2" },
    { project_id: "modernfix", title: "ModernFix", description: "Optimisations de performances et corrections de chargement.", icon_url: null, downloads: 24600000, latest_version: "5.21.0" },
    { project_id: "mouse-tweaks", title: "Mouse Tweaks", description: "Améliore la gestion des objets dans les interfaces.", icon_url: null, downloads: 12300000, latest_version: "2.26" },
    { project_id: "journeymap", title: "JourneyMap", description: "Carte du monde, minimap et marqueurs.", icon_url: null, downloads: 36100000, latest_version: "6.0.0" },
    { project_id: "entityculling", title: "Entity Culling", description: "Évite de rendre les entités invisibles à l'écran.", icon_url: null, downloads: 15800000, latest_version: "1.7.4" },
    { project_id: "sodium", title: "Sodium", description: "Moteur de rendu optimisé pour Minecraft.", icon_url: null, downloads: 62000000, latest_version: "0.6.6" },
    { project_id: "iris", title: "Iris Shaders", description: "Prise en charge des shaders avec Sodium.", icon_url: null, downloads: 31200000, latest_version: "1.8.8" },
  ],
  resourcepacks: [
    { project_id: "faithful-32x", title: "Faithful 32x", description: "Textures Minecraft classiques en résolution 32×.", icon_url: null, downloads: 48200000, latest_version: "1.20.6" },
    { project_id: "stay-true", title: "Stay True", description: "Une direction artistique fidèle à Minecraft, plus détaillée.", icon_url: null, downloads: 9600000, latest_version: "1.21" },
    { project_id: "fresh-animations", title: "Fresh Animations", description: "Animations améliorées pour les créatures.", icon_url: null, downloads: 17400000, latest_version: "1.10" },
    { project_id: "bare-bones", title: "Bare Bones", description: "Textures simples inspirées des bandes-annonces Minecraft.", icon_url: null, downloads: 8100000, latest_version: "1.21" },
  ],
  shaderpacks: [
    { project_id: "complementary-reimagined", title: "Complementary Reimagined", description: "Éclairage et atmosphère améliorés, avec de nombreuses options.", icon_url: null, downloads: 22700000, latest_version: "r5.5.1" },
    { project_id: "complementary-unbound", title: "Complementary Unbound", description: "Rendu visuel réaliste et effets avancés.", icon_url: null, downloads: 14900000, latest_version: "r5.5.1" },
    { project_id: "bsl-shaders", title: "BSL Shaders", description: "Éclairage doux, eau et effets atmosphériques.", icon_url: null, downloads: 10800000, latest_version: "8.4.1" },
    { project_id: "makeup-ultra-fast", title: "MakeUp - Ultra Fast", description: "Shader configurable conçu pour limiter son impact sur les performances.", icon_url: null, downloads: 7200000, latest_version: "9.2" },
  ],
};

const prismLatestModVersions: Record<string, string> = {
  embeddium: "0.3.32",
  appleskin: "2.5.2",
  sodium: "0.6.6",
  "fabric-api": "0.111.0",
};

function createDefaultPrismDemoState(): PrismDemoState {
  return {
    details: JSON.parse(JSON.stringify(prismDemoDetails)) as Record<string, PrismInstanceDetails>,
    disabledMods: {
      "demo-prism-better-mc": [
        { file_name: "journeymap-1.20.1-forge-5.10.3.jar", size_bytes: 8400000, title: "JourneyMap", description: "Carte du monde et minimap.", icon_url: null, project_url: "https://modrinth.com/mod/journeymap", version: "5.10.3", project_id: "journeymap" },
      ],
      "demo-prism-cobblemon": [],
    },
    assets: {
      "demo-prism-better-mc": {
        resourcepacks: [
          { file_name: "Faithful-32x-1.20.1.zip", size_bytes: 18200000, title: "Faithful 32x", description: "Textures détaillées tout en conservant le style original.", icon_url: null, project_url: "https://modrinth.com/resourcepack/faithful-32x", version: "1.20.1", project_id: "faithful-32x" },
        ],
        shaderpacks: [
          { file_name: "ComplementaryReimagined_r5.3.zip", size_bytes: 22600000, title: "Complementary Reimagined", description: "Éclairage retravaillé et atmosphère configurable.", icon_url: null, project_url: "https://modrinth.com/shader/complementary-reimagined", version: "r5.3", project_id: "complementary-reimagined" },
        ],
      },
      "demo-prism-cobblemon": {
        resourcepacks: [
          { file_name: "StayTrue-1.21.zip", size_bytes: 12800000, title: "Stay True", description: "Textures affinées pour un style Minecraft naturel.", icon_url: null, project_url: "https://modrinth.com/resourcepack/stay-true", version: "1.21", project_id: "stay-true" },
        ],
        shaderpacks: [
          { file_name: "ComplementaryUnbound_r5.4.zip", size_bytes: 25100000, title: "Complementary Unbound", description: "Éclairage et effets visuels avancés.", icon_url: null, project_url: "https://modrinth.com/shader/complementary-unbound", version: "r5.4", project_id: "complementary-unbound" },
        ],
      },
    },
    files: {
      "demo-prism-better-mc": {
        worlds: ["Survie — Vallée des pins", "Base coop — Montagnes"],
        notes: ["README.txt", "instance-notes.txt"],
        settings: ["options.txt", "instance.cfg"],
      },
      "demo-prism-cobblemon": {
        worlds: ["Cobblemon — Ranch", "Exploration — Plaines"],
        notes: ["README.txt", "instance-notes.txt"],
        settings: ["options.txt", "instance.cfg"],
      },
    },
    servers: {
      "demo-prism-better-mc": [
        { name: "Serveur communautaire", address: "play.example.net" },
        { name: "Serveur privé", address: "mc.example.org:25565" },
      ],
      "demo-prism-cobblemon": [
        { name: "Cobblemon Club", address: "cobblemon.example.net" },
      ],
    },
    options: {
      "demo-prism-better-mc": "gfxMode:1\nguiScale:0\nrenderDistance:16\nsimulationDistance:12\nmaxFps:144\nmipmapLevels:4\ngamma:0.15\nfullscreen:false\nenableVsync:true\nentityShadows:true\nbobView:true\nautoJump:false\nsoundCategory_master:1.0\nsoundCategory_music:0.7",
      "demo-prism-cobblemon": "gfxMode:2\nguiScale:0\nrenderDistance:12\nsimulationDistance:10\nmaxFps:120\nmipmapLevels:4\ngamma:0.1\nfullscreen:false\nenableVsync:true\nentityShadows:true\nbobView:true\nautoJump:false\nsoundCategory_master:1.0\nsoundCategory_music:0.6",
    },
    config: {
      "demo-prism-better-mc": "InstanceType=OneSix\nname=Better MC [FORGE]\niconKey=default\nnotes=Web preview sample instance",
      "demo-prism-cobblemon": "InstanceType=OneSix\nname=Cobblemon Official Modpack\niconKey=default\nnotes=Web preview sample instance",
    },
    screenshots: {
      "demo-prism-better-mc": [],
      "demo-prism-cobblemon": [],
    },
    logs: {
      "demo-prism-better-mc": "[17:42:08] [main/INFO]: Loading Minecraft 1.20.1 with Forge 47.3.0\n[17:42:09] [main/INFO]: Found 8 mod files\n[17:42:11] [Render thread/INFO]: Reloading ResourceManager: vanilla, mod_resources\n[17:42:13] [main/INFO]: Loaded 8 mods\n[17:42:14] [Render thread/INFO]: Sound engine started\n[17:42:15] [main/INFO]: Demo console — no local Minecraft process is connected.",
      "demo-prism-cobblemon": "[17:42:08] [main/INFO]: Loading Minecraft 1.21.1 with Fabric Loader 0.16.5\n[17:42:09] [main/INFO]: Found 7 mod files\n[17:42:11] [Render thread/INFO]: Reloading ResourceManager: vanilla, mod_resources\n[17:42:13] [main/INFO]: Loaded 7 mods\n[17:42:14] [Render thread/INFO]: Sound engine started\n[17:42:15] [main/INFO]: Demo console — no local Minecraft process is connected.",
    },
  };
}

function readPrismDemoState(): PrismDemoState {
  const fallback = createDefaultPrismDemoState();
  try {
    const saved = JSON.parse(localStorage.getItem(PRISM_DEMO_STORAGE_KEY) || "null") as Partial<PrismDemoState> | null;
    if (!saved || typeof saved !== "object") return fallback;
    return {
      ...fallback,
      ...saved,
      details: { ...fallback.details, ...(saved.details ?? {}) },
      disabledMods: { ...fallback.disabledMods, ...(saved.disabledMods ?? {}) },
      assets: { ...fallback.assets, ...(saved.assets ?? {}) },
      files: { ...fallback.files, ...(saved.files ?? {}) },
      servers: { ...fallback.servers, ...(saved.servers ?? {}) },
      options: { ...fallback.options, ...(saved.options ?? {}) },
      config: { ...fallback.config, ...(saved.config ?? {}) },
      screenshots: { ...fallback.screenshots, ...(saved.screenshots ?? {}) },
      logs: { ...fallback.logs, ...(saved.logs ?? {}) },
    };
  } catch {
    return fallback;
  }
}

let prismDemoState = readPrismDemoState();

function persistPrismDemoState(): void {
  try {
    localStorage.setItem(PRISM_DEMO_STORAGE_KEY, JSON.stringify(prismDemoState));
  } catch {
    // Prism interactions remain available in memory if browser storage is unavailable or full.
  }
}

function copyDemoValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function prismDemoFiles(gameId: string, section: string): string[] {
  const details = prismDemoState.details[gameId];
  if (!details) return [];
  if (section === "mods") {
    return [
      ...details.mods.map((mod) => mod.file_name),
      ...(prismDemoState.disabledMods[gameId] ?? []).map((mod) => mod.file_name + ".disabled"),
    ];
  }
  if (section === "resourcepacks" || section === "shaderpacks") {
    return (prismDemoState.assets[gameId]?.[section] ?? []).map((asset) => asset.file_name);
  }
  return [...(prismDemoState.files[gameId]?.[section] ?? [])];
}

function prismDemoAssetSection(section: string): "resourcepacks" | "shaderpacks" {
  return section === "shaderpacks" ? "shaderpacks" : "resourcepacks";
}

function findPrismProject(section: string, projectId: string): PrismModrinthProject | undefined {
  const key = section === "resourcepacks" || section === "shaderpacks" ? section : "mods";
  return prismModrinthCatalog[key].find((project) => project.project_id === projectId);
}


const platformInfo = {
  os: "windows" as const,
  launchers: ["steam", "epic", "riot", "gog", "battlenet", "ubisoft", "ea", "rockstar", "xbox", "prism", "local"] as GameSource[],
  hyperboost: true,
  timer_resolution: true,
  directx: true,
  windows_game_mode: true,
  game_dvr: true,
  mouse_accel: true,
  power_profile: true,
  ram_trim: true,
  eco_qos: true,
  cpu_sets: true,
  replay_capture: true,
  ffmpeg: true,
  ocr: true,
  screenshot: true,
  system_audio_capture: true,
};

const boostStatus = {
  active: false,
  boosted_game: null,
  ram_freed_mb: 1240,
  ram_used_pct: 46,
  ram_available_gb: 15.8,
  ram_total_gb: 32,
  cpu_usage_pct: 19,
  power_plan_name: "Équilibré",
  boosted_pids_count: 0,
  protected_pids_count: 3,
  throttled_apps_count: 5,
  game_mode_enabled: true,
  hags_enabled: true,
  last_boost_summary: "Aucune optimisation active dans l'aperçu web.",
  optimization_score: 78,
  timer_resolution_ms: 1,
  timer_boost_active: false,
  direct_flip_enabled: true,
  mouse_accel_disabled: false,
  eco_qos_apps_count: 5,
  pro_balance_caught_count: 0,
  cpu_topology: {
    architecture_kind: "hybrid" as const,
    label: "CPU hybride de démonstration",
    physical_cores: 12,
    logical_threads: 20,
    p_core_threads: 8,
    e_core_threads: 12,
    l3_clusters: 1,
  },
  contained_apps: [],
  realtime_loop_active: false,
  realtime_ticks: 0,
  foreground_boosted_app: null,
};

const diskOverview: StorageOverview = {
  disks: [
    {
      name: "Disque principal",
      mount_point: "WEB",
      file_system: "Preview",
      total_bytes: 1_000_000_000_000,
      used_bytes: 420_000_000_000,
      available_bytes: 580_000_000_000,
      games_bytes: 286_000_000_000,
      other_bytes: 134_000_000_000,
    },
  ],
  total_games_bytes: getGames().reduce((sum, game) => sum + game.size_on_disk, 0),
};

function saveManagerResult(action: string): { success: boolean; exit_code: number; stdout: string; stderr: string } {
  const previewGames = {
    "Baldur's Gate 3": {
      decision: "Needed",
      files: {
        "profiles/player1/savegames": { bytes: 42_000_000 },
        "PlayerProfiles/Public": { bytes: 8_000_000 },
      },
    },
    "Cyberpunk 2077": {
      decision: "Needed",
      files: {
        "Saved Games/CD Projekt Red": { bytes: 18_000_000 },
      },
    },
    "Stardew Valley": {
      decision: "Already in backup",
      files: {
        "AppData/Roaming/StardewValley": { bytes: 4_000_000 },
      },
    },
  };
  const backups = {
    games: {
      "Baldur's Gate 3": { backups: [{ when: "2026-12-18T19:24:00Z" }] },
      "Cyberpunk 2077": { backups: [{ when: "2026-12-17T17:10:00Z" }, { when: "2026-12-10T12:00:00Z" }] },
      "Stardew Valley": { backups: [{ when: "2026-12-16T08:30:00Z" }] },
    },
  };
  const payload = action === "backups" ? backups : { games: previewGames };
  return { success: true, exit_code: 0, stdout: JSON.stringify(payload), stderr: "" };
}

function getSaveManagerStatus() {
  return {
    ludusavi_path: "web-preview://ludusavi",
    ludusavi_version: "0.31.0",
    rclone_path: null,
    rclone_version: null,
  };
}

function gameById(id: string | undefined) {
  return getGames().find((game) => game.id === id);
}

function patchCustomGameArt(gameId: string, kind: string, path: string) {
  const game = gameById(gameId);
  if (!game) return readSettings();
  const field = kind === "cover" ? "custom_covers" : kind === "logo" ? "custom_logos" : "custom_icons";
  return patchSettings({
    [field]: { ...(readSettings()[field as keyof AppSettings] as Record<string, string>), [gameId]: path },
  } as Partial<AppSettings>);
}

type DemoApiStatus = {
  igdb: { configured: boolean };
  steamGridDb: { configured: boolean };
};

let demoApiStatusPromise: Promise<DemoApiStatus> | null = null;

async function getDemoApiStatus(): Promise<DemoApiStatus> {
  if (!demoApiStatusPromise) {
    demoApiStatusPromise = fetch("/api/demo", { cache: "no-store", credentials: "same-origin" })
      .then(async (response) => {
        const payload = await response.json().catch(() => null) as { services?: DemoApiStatus; error?: string } | null;
        if (!response.ok || !payload?.services) {
          throw new Error(payload?.error || "Les services API de la démo sont indisponibles.");
        }
        return payload.services;
      })
      .catch((error) => {
        demoApiStatusPromise = null;
        throw error;
      });
  }
  return demoApiStatusPromise;
}

async function callDemoApi<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch("/api/demo", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...payload }),
  });
  const result = await response.json().catch(() => null) as { data?: T; error?: string } | null;
  if (!response.ok || !result || !("data" in result)) {
    throw new Error(result?.error || "L’appel API de la démo a échoué.");
  }
  return result.data as T;
}

const WEB_DEMO_KEY_ERROR = "Les clés API de la démo sont gérées côté serveur et ne peuvent pas être modifiées depuis le navigateur.";

export async function invoke<T = unknown>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  let result: unknown;

  switch (command) {
    case "get_plugins":
      result = plugins.map((plugin) => ({ ...plugin, platforms: [...plugin.platforms] }));
      break;
    case "set_plugin_enabled": {
      const pluginId = String(args.id ?? "");
      const plugin = plugins.find((item) => item.id === pluginId);
      if (plugin) plugin.enabled = Boolean(args.enabled);
      try {
        localStorage.setItem(
          "kami-web-demo-plugins",
          JSON.stringify(plugins.filter((item) => item.enabled).map((item) => item.id)),
        );
      } catch {
        // Les launchers restent activés en mémoire si le stockage du navigateur est indisponible.
      }
      result = plugins.map((item) => ({ ...item, platforms: [...item.platforms] }));
      break;
    }
    // FPS / PresentMon: the browser has no access to native processes, drivers or files.
    // Keep configuration interactive, but never report a real benchmark or overlay as running.
    case "get_fps_benchmark_environment":
      result = {
        supported: false,
        presentmon_installed: false,
        presentmon_version: null,
        presentmon_path: null,
        installable: false,
        active: null,
        message: "Le benchmark FPS nécessite PresentMon et l'accès aux processus du système. Ces fonctions sont disponibles dans l'application desktop, pas dans la démo Web.",
      };
      break;
    case "toggle_fps_stats_overlay":
    case "is_fps_stats_overlay_visible":
      result = false;
      break;
    case "set_fps_stats_overlay_interaction_active":
    case "update_fps_stats_overlay_bounds":
    case "save_fps_stats_overlay_bounds":
      result = undefined;
      break;
    case "install_fps_benchmark_tool":
      throw new Error("L'installation de PresentMon n'est pas disponible dans la démo Web. Utilise la version desktop de Kami Launcher.");
    case "set_fps_benchmark_tool_path":
      throw new Error("La sélection d'un exécutable local n'est pas disponible dans un navigateur. Configure PresentMon dans la version desktop.");
    case "get_fps_recording_config": {
      const fallback = {
        game_id: "",
        mode: "hotkeys",
        start_hotkey: "CTRL+SHIFT+F9",
        stop_hotkey: "CTRL+SHIFT+F10",
        preset_name: "Default",
        armed: false,
        wait_for_exit: true,
      };
      try {
        const saved = localStorage.getItem("kami-web-demo-fps-recording-config");
        const parsed = saved ? JSON.parse(saved) as Record<string, unknown> : null;
        result = parsed && typeof parsed === "object" ? { ...fallback, ...parsed } : fallback;
      } catch {
        result = fallback;
      }
      break;
    }
    case "save_fps_recording_config": {
      const config = args.config && typeof args.config === "object"
        ? args.config as Record<string, unknown>
        : {};
      const current = {
        game_id: "",
        mode: "hotkeys",
        start_hotkey: "CTRL+SHIFT+F9",
        stop_hotkey: "CTRL+SHIFT+F10",
        preset_name: "Default",
        armed: false,
        wait_for_exit: true,
      };
      const next = { ...current, ...config };
      try {
        localStorage.setItem("kami-web-demo-fps-recording-config", JSON.stringify(next));
      } catch {
        // Keep the new config for this command even when browser storage is disabled.
      }
      result = next;
      break;
    }
    case "stop_fps_session_recording":
      result = null;
      break;
    case "get_fps_benchmark_processes":
      result = [];
      break;
    case "start_fps_benchmark":
      throw new Error("La mesure FPS réelle n'est pas disponible dans la démo Web : aucun processus de jeu ni PresentMon ne peut être piloté depuis le navigateur.");
    case "cancel_fps_benchmark":
      result = undefined;
      break;
    case "get_fps_benchmark_status":
      result = null;
      break;
    case "get_fps_benchmark_history":
      result = [];
      break;
    case "delete_fps_benchmark_record":
      result = undefined;
      break;
    case "export_fps_benchmark_csv":
      throw new Error("L'export CSV nécessite un accès au système de fichiers. Il est disponible dans la version desktop.");
    case "get_platform_info":
      result = platformInfo;
      break;
    case "get_games":
      result = getGames();
      break;
    case "get_settings":
      result = readSettings();
      break;
    case "get_steam_path":
    case "get_epic_path":
      result = null;
      break;
    case "get_playtime_analytics":
      result = getAnalytics();
      break;
    case "get_running_games":
      result = [...runningGameIds];
      break;
    case "get_uninstalled_steam_games":
      result = [];
      break;
    case "get_steam_social":
      result = socialData;
      break;
    case "get_game_details": {
      const game = getGames().find((item) => item.appid === String(args.appid ?? ""));
      result = game ? {
        appid: game.appid ?? "",
        short_description: game.tag,
        developers: ["Studio de démonstration"],
        publishers: ["Éditeur"],
        release_date: "2024",
        genres: [game.tag],
        metacritic_score: null,
        screenshots: [],
        header_image: game.hero_url,
      } : null;
      break;
    }
    case "get_hd_backdrop":
      result = gameById(String(args.gameId ?? ""))?.hero_url ?? null;
      break;
    case "get_prism_instance_details": {
      const details = prismDemoState.details[String(args.gameId ?? "")];
      result = details ? copyDemoValue(details) : null;
      break;
    }
    case "get_prism_instance_mod_updates": {
      const details = prismDemoState.details[String(args.gameId ?? "")];
      const requestedMods = Array.isArray(args.mods) ? args.mods as PrismInstalledMod[] : details?.mods ?? [];
      result = details?.modpack ? [] : requestedMods
        .filter((mod) => Boolean(mod.project_id && prismLatestModVersions[mod.project_id] && mod.version !== prismLatestModVersions[mod.project_id]))
        .map((mod) => mod.file_name);
      break;
    }
    case "get_prism_instance_modpack_versions":
      result = [];
      break;
    case "update_prism_instance_modpack":
      throw new Error("La gestion de versions de modpack n'est pas activée pour les instances d'exemple.");
    case "get_prism_instance_asset_metadata": {
      const gameId = String(args.gameId ?? "");
      const section = prismDemoAssetSection(String(args.section ?? ""));
      result = copyDemoValue(prismDemoState.assets[gameId]?.[section] ?? []);
      break;
    }
    case "get_prism_instance_files":
      result = prismDemoFiles(String(args.gameId ?? ""), String(args.section ?? ""));
      break;
    case "get_prism_instance_screenshot_paths":
      result = copyDemoValue(prismDemoState.screenshots[String(args.gameId ?? "")] ?? []);
      break;
    case "sync_all_prism_instance_screenshots":
      result = [];
      break;
    case "read_prism_instance_text_file": {
      const gameId = String(args.gameId ?? "");
      const name = String(args.name ?? "");
      const section = String(args.section ?? "");
      result = section === "notes" && name === "README.txt"
        ? "Instance de démonstration Kami Launcher\nLes données affichées sont fictives et stockées dans le navigateur."
        : section === "notes"
          ? "Notes de l'instance " + gameId + "\n\nConfiguration de démonstration — aucune donnée du PC n'est lue."
          : "Fichier de démonstration : " + name + "\n\nCe contenu est un exemple local à la démo Web.";
      break;
    }
    case "open_prism_instance_location":
      result = undefined;
      break;
    case "delete_prism_instance_file": {
      const gameId = String(args.gameId ?? "");
      const section = String(args.section ?? "");
      const name = String(args.name ?? "");
      if (section === "mods") {
        const baseName = name.replace(/\.disabled$/i, "");
        const details = prismDemoState.details[gameId];
        if (details) details.mods = details.mods.filter((mod) => mod.file_name !== name && mod.file_name !== baseName);
        prismDemoState.disabledMods[gameId] = (prismDemoState.disabledMods[gameId] ?? []).filter((mod) => mod.file_name !== baseName && mod.file_name !== name);
      } else if (section === "resourcepacks" || section === "shaderpacks") {
        const key = prismDemoAssetSection(section);
        prismDemoState.assets[gameId][key] = (prismDemoState.assets[gameId]?.[key] ?? []).filter((asset) => asset.file_name !== name);
      } else if (section === "screenshots") {
        prismDemoState.screenshots[gameId] = (prismDemoState.screenshots[gameId] ?? []).filter((file) => file.split(/[\\/]/).pop() !== name);
      } else {
        prismDemoState.files[gameId] = {
          ...(prismDemoState.files[gameId] ?? {}),
          [section]: (prismDemoState.files[gameId]?.[section] ?? []).filter((file) => file !== name),
        };
      }
      persistPrismDemoState();
      result = undefined;
      break;
    }
    case "set_prism_instance_mod_enabled": {
      const gameId = String(args.gameId ?? "");
      const fileName = String(args.fileName ?? "");
      const enabled = Boolean(args.enabled);
      const details = prismDemoState.details[gameId];
      if (!details) throw new Error("Instance Prism de démonstration introuvable.");
      if (enabled) {
        const baseName = fileName.replace(/\.disabled$/i, "");
        const disabled = prismDemoState.disabledMods[gameId] ?? [];
        const mod = disabled.find((item) => item.file_name === baseName);
        if (!mod) throw new Error("Mod désactivé introuvable dans l'instance de démonstration.");
        prismDemoState.disabledMods[gameId] = disabled.filter((item) => item.file_name !== baseName);
        details.mods = [...details.mods, mod];
      } else {
        const mod = details.mods.find((item) => item.file_name === fileName);
        if (!mod) throw new Error("Mod installé introuvable dans l'instance de démonstration.");
        details.mods = details.mods.filter((item) => item.file_name !== fileName);
        prismDemoState.disabledMods[gameId] = [...(prismDemoState.disabledMods[gameId] ?? []), mod];
      }
      details.modrinth_matched = details.mods.filter((mod) => Boolean(mod.project_id)).length;
      persistPrismDemoState();
      result = enabled ? "Mod activé dans l'instance de démonstration." : "Mod désactivé dans l'instance de démonstration.";
      break;
    }
    case "search_prism_modrinth_projects": {
      const section = String(args.section ?? "mods");
      const key = section === "resourcepacks" || section === "shaderpacks" ? section : "mods";
      const query = String(args.query ?? "").trim().toLocaleLowerCase();
      result = prismModrinthCatalog[key]
        .filter((project) => !query || [project.title, project.project_id, project.description ?? ""].join(" ").toLocaleLowerCase().includes(query))
        .slice(0, 8)
        .map((project) => ({ ...project }));
      break;
    }
    case "install_prism_modrinth_project": {
      const gameId = String(args.gameId ?? "");
      const section = String(args.section ?? "mods");
      const projectId = String(args.projectId ?? "");
      const project = findPrismProject(section, projectId);
      const details = prismDemoState.details[gameId];
      if (!details || !project) throw new Error("Projet Modrinth indisponible dans le catalogue de démonstration.");
      const version = project.latest_version ?? "1.0.0";
      const safeId = project.project_id.replace(/[^a-z0-9-]/gi, "-").toLowerCase();
      const loader = details.mod_loader?.split(" ")[0].toLowerCase() ?? "minecraft";
      const sizeBytes = 1800000 + (project.downloads % 5000000);
      if (section === "mods") {
        if (details.mods.some((mod) => mod.project_id === project.project_id)) throw new Error("Ce mod est déjà présent dans l'instance.");
        const mod: PrismInstalledMod = {
          file_name: safeId + "-" + loader + "-" + version + ".jar",
          size_bytes: sizeBytes,
          title: project.title,
          description: project.description,
          icon_url: project.icon_url,
          project_url: "https://modrinth.com/mod/" + project.project_id,
          version,
          project_id: project.project_id,
        };
        details.mods = [...details.mods, mod];
        details.modrinth_matched = details.mods.filter((item) => Boolean(item.project_id)).length;
      } else {
        const key = prismDemoAssetSection(section);
        const collection = prismDemoState.assets[gameId]?.[key] ?? [];
        if (collection.some((asset) => asset.project_id === project.project_id)) throw new Error("Cet élément est déjà présent dans l'instance.");
        const asset: PrismInstanceAsset = {
          file_name: safeId + "-" + version + ".zip",
          size_bytes: sizeBytes,
          title: project.title,
          description: project.description,
          icon_url: project.icon_url,
          project_url: "https://modrinth.com/" + (key === "shaderpacks" ? "shader/" : "resourcepack/") + project.project_id,
          version,
          project_id: project.project_id,
        };
        prismDemoState.assets[gameId] = prismDemoState.assets[gameId] ?? { resourcepacks: [], shaderpacks: [] };
        prismDemoState.assets[gameId][key] = [...collection, asset];
      }
      details.size_on_disk += sizeBytes;
      persistPrismDemoState();
      result = project.title + " ajouté à l'instance de démonstration.";
      break;
    }
    case "import_prism_instance_file":
      throw new Error("L'import de fichiers locaux nécessite un sélecteur natif, indisponible dans la démo Web.");
    case "import_prism_instance_world":
      throw new Error("L'import de mondes depuis le disque est disponible dans l'application desktop, pas dans la démo Web.");
    case "backup_prism_instance_world":
      result = "Sauvegarde de démonstration créée (aucun fichier local n'a été écrit).";
      break;
    case "read_prism_instance_options":
      result = prismDemoState.options[String(args.gameId ?? "")] ?? "";
      break;
    case "save_prism_instance_options": {
      const gameId = String(args.gameId ?? "");
      prismDemoState.options[gameId] = String(args.contents ?? "");
      persistPrismDemoState();
      result = undefined;
      break;
    }
    case "get_prism_instance_console_log":
      result = prismDemoState.logs[String(args.gameId ?? "")] ?? "Aucun journal de démonstration disponible.";
      break;
    case "upload_prism_instance_console_log":
      throw new Error("L'envoi des journaux vers mclo.gs n'est pas disponible dans la démo Web.");
    case "get_prism_instance_servers":
      result = copyDemoValue(prismDemoState.servers[String(args.gameId ?? "")] ?? []);
      break;
    case "save_prism_instance_servers": {
      const gameId = String(args.gameId ?? "");
      prismDemoState.servers[gameId] = Array.isArray(args.servers) ? copyDemoValue(args.servers as PrismServerEntry[]) : [];
      persistPrismDemoState();
      result = undefined;
      break;
    }
    case "update_prism_instance_mod": {
      const gameId = String(args.gameId ?? "");
      const fileName = String(args.fileName ?? "");
      const details = prismDemoState.details[gameId];
      const mod = details?.mods.find((item) => item.file_name === fileName);
      if (!details || !mod?.project_id || !prismLatestModVersions[mod.project_id]) {
        throw new Error("Aucune mise à jour de démonstration disponible pour ce mod.");
      }
      const nextVersion = prismLatestModVersions[mod.project_id];
      const updatedMod = { ...mod, version: nextVersion, file_name: mod.project_id + "-" + nextVersion + ".jar" };
      details.mods = details.mods.map((item) => item.file_name === fileName ? updatedMod : item);
      persistPrismDemoState();
      result = mod.title + " mis à jour vers " + nextVersion + " (simulation locale).";
      break;
    }
    case "read_prism_instance_config":
      result = prismDemoState.config[String(args.gameId ?? "")] ?? "";
      break;
    case "save_prism_instance_config": {
      const gameId = String(args.gameId ?? "");
      prismDemoState.config[gameId] = String(args.contents ?? "");
      persistPrismDemoState();
      result = undefined;
      break;
    }
    case "get_game_achievements":
      result = null;
      break;
    case "get_storage_overview":
      result = diskOverview;
      break;
    case "get_running_games":
      result = [...runningGameIds];
      break;
    case "get_steam_social":
      result = socialData;
      break;
    case "get_replay_status":
      result = getReplayStatus();
      break;
    // Medal commands are simulated locally for the public website demo.
    // These records never connect to or read a visitor's Medal account.
    case "medal_cached_clips":
      result = demoMedalPage();
      break;
    case "medal_cached_clips_page": {
      const offset = Math.max(0, Number(args.offset ?? 0));
      const page = demoMedalPage(offset);
      result = {
        clips: page.clips,
        totalCount: demoMedalClips.length,
        nextCacheOffset: page.clips.length === 100 ? offset + page.clips.length : null,
        nextMedalOffset: page.nextOffset,
      };
      break;
    }
    case "medal_prepare_cache_pages":
      result = null;
      break;
    case "medal_list_clips": {
      result = demoMedalPage(Number(args.offset ?? 0));
      break;
    }
    case "medal_sync_recent_clips": {
      const pages = Math.max(1, Math.min(20, Number(args.pages ?? 3)));
      result = demoMedalPage(0, pages * 100);
      break;
    }
    case "medal_toggle_pin": {
      const clipId = String(args.clipId ?? "");
      const clip = demoMedalClips.find((item) => item.id === clipId);
      if (!clip) throw new Error("Clip Medal de démonstration introuvable.");
      clip.pinned = !clip.pinned;
      persistDemoMedalPins();
      result = clip.pinned;
      break;
    }
    case "medal_clip_stream": {
      const clipId = String(args.clipId ?? "");
      if (!demoMedalClips.some((item) => item.id === clipId)) {
        throw new Error("Clip Medal de démonstration introuvable.");
      }
      result = DEMO_MEDAL_PREVIEW_VIDEO;
      break;
    }
    case "medal_open_login":
      throw new Error("La connexion à un compte Medal n'est pas disponible dans la démo web. Les clips affichés sont des exemples fictifs.");
    case "list_captures":
      result = captureItems;
      break;
    case "get_uninstalled_steam_games":
      result = [];
      break;
    case "get_plugins":
      result = plugins;
      break;
    case "get_boost_status":
      result = boostStatus;
      break;
    case "get_discord_rpc_status":
      result = { connected: false, status: "Discord non connecté dans l'aperçu web", active_game: null };
      break;
    case "get_autostart_enabled":
      result = false;
      break;
    case "get_app_version":
      result = "2.0.0";
      break;
    case "get_app_build_info":
      result = {
        displayVersion: "DEV",
        buildType: "dev",
        commitShort: "web-preview",
        commitFull: "web-preview",
      };
      break;
    case "check_for_update":
      result = {
        current_version: "2.0.0",
        latest_version: "2.0.0",
        update_available: false,
        release_url: "https://github.com/LeNomade75/Kami-Launcher/releases/latest",
        download_url: null,
        asset_name: null,
        notes: "",
      };
      break;
    case "save_manager_status":
      result = getSaveManagerStatus();
      break;
    case "save_manager_run":
      result = saveManagerResult(String(args.action ?? "preview-backup"));
      break;
    case "save_manager_install_ludusavi":
      result = getSaveManagerStatus();
      break;
    case "save_manager_set_ludusavi_path":
      result = getSaveManagerStatus();
      break;
    case "game_launcher_restore_session":
    case "game_launcher_auth_status":
      result = { authenticated: false, email: null, user_id: null };
      break;
    case "get_igdb_status": {
      const status = await getDemoApiStatus();
      result = { configured: status.igdb.configured };
      break;
    }
    case "get_sgdb_status": {
      const status = await getDemoApiStatus();
      result = { configured: status.steamGridDb.configured };
      break;
    }
    case "get_egdata_status":
      result = { configured: false };
      break;
    case "get_igdb_client_secret":
    case "get_egdata_key":
    case "get_sgdb_key":
      // Never return server-managed API secrets to the browser.
      result = null;
      break;
    case "search_igdb_games":
      result = await callDemoApi("igdb-search", { query: String(args.query ?? "") });
      break;
    case "search_sgdb_games":
      result = await callDemoApi("steamgriddb-search", { query: String(args.query ?? "") });
      break;
    case "get_sgdb_images":
      result = await callDemoApi("steamgriddb-images", { gameId: args.gameId, kind: args.kind });
      break;
    case "get_latest_overlay_toast":
      result = null;
      break;
    case "list_output_devices":
      result = ["Haut-parleurs (démo)", "Casque (démo)", "Sortie audio virtuelle (démo)"];
      break;
    case "list_audio_devices":
      result = ["Microphone (démo)", "Microphone USB (démo)", "Microphone virtuel (démo)"];
      break;
    case "get_microphone_input_level":
      result = 0.08;
      break;
    case "start_microphone_test":
      demoMicrophoneTestActive = true;
      result = undefined;
      break;
    case "stop_microphone_test":
      demoMicrophoneTestActive = false;
      result = undefined;
      break;
    case "get_microphone_test_level":
      result = demoMicrophoneTestActive ? 0.12 + Math.abs(Math.sin(Date.now() / 360)) * 0.42 : null;
      break;
    case "get_launcher_diagnostics":
      result = {
        report: {
          app_version: "2.0.0",
          os: "web-preview",
          arch: "browser",
          generated_at_unix: now(),
          launchers: plugins.map((plugin) => ({
            id: plugin.id,
            name: plugin.name,
            supported: plugin.supported,
            detected: plugin.detected,
            games: getGames().filter((game) => game.source === plugin.id).length,
            hint: "Données simulées pour l'interface web.",
            probes: [],
          })),
        },
        text: "Rapport de diagnostic de démonstration — interface web Kami Launcher.",
      };
      break;

    case "launch_game":
      if (typeof args.id === "string") runningGameIds.add(args.id);
      result = undefined;
      break;
    case "install_steam_game":
      // The desktop API sends `appid` for Steam installation requests.
      if (typeof args.appid === "string") runningGameIds.add("steam-" + args.appid);
      result = undefined;
      break;
    case "stop_game":
      if (typeof args.id === "string") runningGameIds.delete(args.id);
      result = undefined;
      break;
    case "toggle_favorite": {
      const id = String(args.gameId ?? "");
      const favorites = new Set(readSettings().favorites);
      favorites.has(id) ? favorites.delete(id) : favorites.add(id);
      result = [...favorites];
      patchSettings({ favorites: [...favorites] });
      break;
    }
    case "toggle_tray_favorite_pin": {
      const id = String(args.gameId ?? "");
      const pinned = new Set(readSettings().tray_pinned_favorites ?? []);
      pinned.has(id) ? pinned.delete(id) : pinned.add(id);
      result = [...pinned];
      patchSettings({ tray_pinned_favorites: [...pinned] });
      break;
    }
    case "set_game_visibility": {
      const id = String(args.gameId ?? "");
      const settings = readSettings();
      const hidden = new Set(settings.hidden_game_ids ?? []);
      const excluded = new Set(settings.stats_excluded_game_ids ?? []);
      if (args.hideLibrary) hidden.add(id); else hidden.delete(id);
      if (args.hideStats) excluded.add(id); else excluded.delete(id);
      result = patchSettings({ hidden_game_ids: [...hidden], stats_excluded_game_ids: [...excluded] });
      break;
    }
    case "update_preferences":
      result = patchSettings((args.preferences ?? {}) as Partial<AppSettings>);
      break;
    case "update_profile_customization":
      result = patchSettings({ profile_custom: args.profile as AppSettings["profile_custom"] });
      break;
    case "update_capture_settings":
      result = patchSettings({ capture: args.captureSettings as AppSettings["capture"] });
      break;
    case "update_boost_settings":
      result = patchSettings({ boost: args.boostSettings as BoostSettings });
      break;
    case "apply_boost_preset":
      result = patchSettings({ boost: { ...defaultBoost, ...readSettings().boost, profile: String(args.preset ?? "balanced") } });
      break;
    case "update_discord_settings":
      result = patchSettings({
        discord_rpc_enabled: Boolean(args.enabled),
        discord_client_id: String(args.clientId ?? ""),
        discord_webhook_url: String(args.webhookUrl ?? ""),
        discord_rpc_show_idle: Boolean(args.showIdle),
        discord_rpc_only_selected_games: Boolean(args.onlySelectedGames),
        discord_rpc_selected_games: (args.selectedGameIds as string[] | undefined) ?? [],
      });
      break;
    case "update_discord_rpc_assets":
      result = patchSettings({
        discord_rpc_launcher_theme: args.launcherTheme as "dark" | "light",
        discord_rpc_small_image_theme: args.smallImageTheme as "dark" | "light",
        discord_rpc_kami_artwork: args.artwork as AppSettings["discord_rpc_kami_artwork"],
      });
      break;
    case "update_cloud_sync_settings":
      result = patchSettings((args.config ?? {}) as Partial<AppSettings>);
      break;
    case "update_steam_api_key":
      throw new Error(WEB_DEMO_KEY_ERROR);
    case "set_game_fps_overlay_preferences": {
      const gameId = String(args.gameId ?? "");
      const preferences = args.preferences && typeof args.preferences === "object"
        ? args.preferences as AppSettings["fps_overlay_game_overrides"] extends Record<string, infer T> | undefined ? T : never
        : null;
      if (!gameId || !preferences) throw new Error("Préférences d'overlay FPS invalides.");
      const current = readSettings().fps_overlay_game_overrides ?? {};
      result = patchSettings({
        fps_overlay_game_overrides: { ...current, [gameId]: preferences },
      });
      break;
    }
    case "reset_game_fps_overlay_preferences": {
      const gameId = String(args.gameId ?? "");
      const current = readSettings().fps_overlay_game_overrides ?? {};
      const next = { ...current };
      delete next[gameId];
      result = patchSettings({ fps_overlay_game_overrides: next });
      break;
    }
    case "set_game_boost_config": {
      const id = String(args.gameId ?? "");
      result = patchSettings({
        game_boost_profiles: { ...(readSettings().game_boost_profiles ?? {}), [id]: String(args.profile ?? "inherit") },
        game_launch_args: { ...(readSettings().game_launch_args ?? {}), [id]: String(args.launchArgs ?? "") },
      });
      break;
    }
    case "set_game_discord_rpc_profile": {
      const id = String(args.gameId ?? "");
      result = patchSettings({
        game_discord_rpc_profiles: { ...(readSettings().game_discord_rpc_profiles ?? {}), [id]: args.profile as never },
      });
      break;
    }
    case "set_game_discord_rpc_mode": {
      const id = String(args.gameId ?? "");
      result = patchSettings({
        game_discord_rpc_modes: { ...(readSettings().game_discord_rpc_modes ?? {}), [id]: args.mode as never },
      });
      break;
    }
    case "set_game_discord_rpc_kami_option": {
      const id = String(args.gameId ?? "");
      const key = String(args.option ?? "");
      const field = key === "artwork" ? "game_discord_rpc_kami_artwork_modes" : key === "launcher_theme" ? "game_discord_rpc_launcher_themes" : "game_discord_rpc_small_image_themes";
      result = patchSettings({
        [field]: { ...(readSettings()[field as keyof AppSettings] as Record<string, string>), [id]: String(args.value ?? "") },
      } as Partial<AppSettings>);
      break;
    }
    case "reset_custom_heroes":
      result = patchSettings({ custom_heroes: {} });
      break;
    case "set_custom_hero": {
      const id = String(args.gameId ?? "");
      const url = String(args.heroUrl ?? "");
      result = patchSettings({ custom_heroes: { ...readSettings().custom_heroes, [id]: url } });
      break;
    }
    case "set_custom_art":
      result = patchCustomGameArt(String(args.gameId ?? ""), String(args.kind ?? "cover"), String(args.path ?? ""));
      break;
    case "set_custom_game_logo": {
      const id = String(args.gameId ?? "");
      const value = args.logoUrl ? String(args.logoUrl) : "";
      result = patchSettings({ custom_logos: { ...readSettings().custom_logos, [id]: value } });
      break;
    }
    case "set_playtime_offset": {
      const id = String(args.gameId ?? "");
      result = patchSettings({ playtime_offsets: { ...readSettings().playtime_offsets, [id]: Number(args.minutes ?? 0) } });
      break;
    }
    case "add_custom_game": {
      const name = String(args.name ?? "Jeu local");
      const game = {
        id: "web-local-" + crypto.randomUUID(),
        name,
        exe_path: String(args.exePath ?? ""),
        install_dir: String(args.installDir ?? ""),
        logo_url: String(args.logoUrl ?? ""),
        hero_url: String(args.heroUrl ? String(args.heroUrl) : null),
        cover_url: String(args.coverUrl ? String(args.coverUrl) : null),
        last_played: 0,
        playtime_minutes: 0,
      };
      result = game;
      patchSettings({ custom_games: [...readSettings().custom_games, game] });
      break;
    }
    case "update_custom_game": {
      const id = String(args.gameId ?? "");
      const next = readSettings().custom_games.map((game) => game.id === id ? {
        ...game,
        name: String(args.name ?? game.name),
        exe_path: String(args.exePath ?? game.exe_path),
        install_dir: String(args.installDir ?? game.install_dir ?? ""),
        hero_url: args.heroUrl ? String(args.heroUrl) : game.hero_url,
        cover_url: args.coverUrl ? String(args.coverUrl) : game.cover_url,
        logo_url: args.logoUrl ? String(args.logoUrl) : game.logo_url,
      } : game);
      result = next.find((game) => game.id === id) ?? null;
      patchSettings({ custom_games: next });
      break;
    }
    case "remove_custom_game": {
      const id = String(args.gameId ?? "");
      result = undefined;
      patchSettings({ custom_games: readSettings().custom_games.filter((game) => game.id !== id) });
      break;
    }
    case "import_playnite_custom_games":
      result = { imported: 0, enriched: 0, skipped_duplicates: 0, skipped_invalid: 0, already_completed: false };
      break;
    case "save_manager_run":
      result = saveManagerResult(String(args.action ?? "preview-backup"));
      break;
    case "save_manager_install_ludusavi":
    case "save_manager_set_ludusavi_path":
      result = getSaveManagerStatus();
      break;
    case "start_replay_buffer":
      replayActive = true;
      result = getReplayStatus();
      break;
    case "stop_replay_buffer":
      replayActive = false;
      result = getReplayStatus();
      break;
    case "save_replay_clip": {
      const clip = makeClip();
      captureItems = [clip, ...captureItems];
      persistDemoCaptures();
      result = clip;
      break;
    }
    case "take_screenshot": {
      const capture = makeScreenshot();
      captureItems = [capture, ...captureItems];
      persistDemoCaptures();
      result = capture;
      break;
    }
    case "delete_capture":
      captureItems = captureItems.filter((capture) => capture.path !== String(args.path ?? ""));
      persistDemoCaptures();
      result = undefined;
      break;
    case "toggle_pin_capture": {
      const filename = String(args.filename ?? "");
      let pinned = false;
      captureItems = captureItems.map((capture) => {
        if (capture.filename !== filename) return capture;
        pinned = !capture.pinned;
        return { ...capture, pinned };
      });
      persistDemoCaptures();
      result = pinned;
      break;
    }
    case "rename_capture": {
      const filename = String(args.filename ?? "");
      const title = String(args.title ?? "");
      captureItems = captureItems.map((capture) => capture.filename === filename ? { ...capture, custom_title: title || null } : capture);
      persistDemoCaptures();
      result = title || null;
      break;
    }
    case "saveManagerStatus":
      result = getSaveManagerStatus();
      break;
    case "get_autostart_enabled":
      result = false;
      break;
    case "set_autostart_enabled":
      result = Boolean(args.enabled);
      break;
    case "install_ffmpeg":
      result = "FFmpeg est simulé dans l'aperçu web.";
      break;
    case "get_discord_application_name":
      result = "Kami Launcher";
      break;
    case "get_igdb_client_secret":
    case "get_egdata_key":
    case "get_sgdb_key":
      result = null;
      break;
    case "set_igdb_credentials":
    case "clear_igdb_credentials":
    case "set_egdata_key":
    case "clear_egdata_key":
    case "set_sgdb_key":
    case "clear_sgdb_key":
      throw new Error(WEB_DEMO_KEY_ERROR);
    case "test_igdb_connection":
      result = await callDemoApi("igdb-test");
      break;
    case "test_supabase_connection":
      result = "Connexion de démonstration : aucun service externe n'est appelé.";
      break;
    case "game_launcher_sign_up":
    case "game_launcher_resend_confirmation":
      result = "Authentification indisponible dans l'aperçu web.";
      break;
    case "game_launcher_sign_in":
      result = { authenticated: false, email: null, user_id: null };
      break;
    case "game_launcher_sync_now":
    case "game_launcher_reset_cloud_playtime_data":
    case "reset_local_playtime_data":
      result = "Aucune donnée locale ou cloud réelle n'est connectée à cette prévisualisation.";
      break;
    case "game_launcher_sign_out":
    case "reveal_main_window":
    case "sync_tray_favorites":
    case "sync_discord_rpc_cover_urls":
    case "sync_discord_rpc_icon_urls":
    case "open_app_data_folder":
    case "open_game_folder":
    case "open_captures_folder":
    case "save_manager_launch_gui":
    case "download_playnite_exporter":
    case "export_launcher_diagnostics":
    case "export_playtime_csv":
    case "copy_capture_to_clipboard":
    case "add_timeline_bookmark":
    case "test_overlay_notification":
    case "send_capture_to_discord_webhook":
    case "compress_for_discord":
    case "trim_clip":
    case "apply_clip_audio_volumes":
    case "capture_clip_frame":
    case "install_cs2_gsi":
    case "install_dota2_gsi":
    case "uninstall_app":
    case "download_and_install_update":
      result = undefined;
      break;
    case "extract_clip_audio_tracks":
      result = { system: null, microphone: null };
      break;
    case "read_clip_audio_preview":
      result = new ArrayBuffer(0);
      break;
    case "get_clip_waveform":
      result = Array.from({ length: 48 }, (_, index) => 0.15 + Math.abs(Math.sin(index * 0.42)) * 0.7);
      break;
    case "share_clip_link":
      result = {
        url: "https://example.com/kami-demo-clip",
        direct_url: "https://example.com/kami-demo-clip",
        provider: "Web preview",
        expire_minutes: Number(args.expireMinutes ?? 60),
        expires_at: now() + 3600,
      };
      break;
    default: {
      // Unimplemented native commands stay harmless; common return shapes are supplied
      // so optional panels can render without a Tauri runtime.
      if (command.startsWith("get_") && command.includes("status")) result = { configured: false, connected: false, status: "Non disponible dans l'aperçu web" };
      else if (command.startsWith("get_") || command.startsWith("search_") || command.startsWith("list_")) result = null;
      else if (command.startsWith("update_") || command.startsWith("set_") || command.startsWith("reset_") || command.startsWith("clear_")) result = readSettings();
      else result = undefined;
    }
  }

  return result as T;
}

export function convertFileSrc(path: string): string {
  if (/^(https?:|data:|blob:)/i.test(path)) return path;
  return path;
}

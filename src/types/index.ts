export type AccentPalette = "mono" | "ocean" | "sage" | "amber";
export type GlassIntensity = "subtle" | "normal" | "strong";
export type HeroVignette = "light" | "normal" | "dark";
export type LibrarySortMode = "recent" | "playtime" | "name" | "size";
export type AppLanguage = "fr" | "en" | "es" | "de" | "pl";
export type GameSource =
  | "steam"
  | "epic"
  | "riot"
  | "battlenet"
  | "ubisoft"
  | "ea"
  | "rockstar"
  | "recomp"
  | "gog"
  | "xbox"
  | "roblox"
  | "prism"
  | "oneclient"
  | "norisk"
  | "mcclient"
  | "multimc"
  | "atlauncher"
  | "gdlauncher"
  | "thunderstore"
  | "retroarch"
  | "dolphin"
  | "pcsx2"
  | "curseforge"
  | "modrinth"
  | "playnite"
  | "local";
export type ProfileStatusMode = "auto" | "online" | "busy" | "away" | "offline";
export type ProfileAccentRing =
  | "none"
  | "white"
  | "emerald"
  | "sky"
  | "amber"
  | "violet";

export interface ProfileCustomization {
  display_name: string;
  avatar_path: string;
  banner_path: string;
  status_mode: ProfileStatusMode;
  status_text: string;
  accent_ring: ProfileAccentRing;
}

export interface Game {
  id: string;
  appid: string | null;
  name: string;
  source: GameSource;
  size_on_disk: number;
  last_played: number;
  playtime_minutes: number;
  playtime_2weeks_minutes: number;
  exe_path: string | null;
  install_dir: string | null;
  hero_url: string;
  logo_url: string;
  cover_url: string;
  /** Original public artwork URL, retained when cover_url points to a local thumbnail. */
  cover_source_url?: string | null;
  icon_url: string;
  is_favorite: boolean;
  tag: string;
}

export interface GameCollection {
  id: string;
  name: string;
  /** Ordered game IDs; order is preserved for manual drag-and-drop sorting. */
  game_ids: string[];
}

export interface CustomGame {
  id: string;
  name: string;
  exe_path: string;
  install_dir?: string | null;
  logo_url?: string | null;
  hero_url: string | null;
  cover_url: string | null;
  last_played: number;
  playtime_minutes?: number;
  launch_args?: string | null;
  working_dir?: string | null;
  igdb_id?: number | null;
  igdb_summary?: string | null;
  igdb_first_release_date?: number | null;
  igdb_genres?: string[];
  igdb_platforms?: string[];
  igdb_developers?: string[];
  igdb_publishers?: string[];
  igdb_url?: string | null;
}

export interface IgdbImageEntry {
  kind: string;
  label?: string | null;
  url: string;
  thumbUrl: string;
  width?: number | null;
  height?: number | null;
}

export interface IgdbGameMetadata {
  id: number;
  name: string;
  slug: string | null;
  summary: string | null;
  firstReleaseDate: number | null;
  coverUrl: string | null;
  logoUrl: string | null;
  artworkUrls: string[];
  genres: string[];
  platforms: string[];
  developers: string[];
  publishers: string[];
  url: string | null;
  images?: IgdbImageEntry[];
}

export interface IgdbStatus {
  configured: boolean;
}

export interface EgdataStatus {
  configured: boolean;
}

export interface EgdataImage {
  url: string;
  kind: string;
  category: "hero" | "cover" | "logo" | "icon";
  width: number | null;
  height: number | null;
}

/** Official name, texts and pictures of an Epic game (EGData, completed with IGDB). */
export interface EpicMetadata {
  title: string;
  details: GameDetails;
  images: EgdataImage[];
}

export interface SgdbStatus {
  configured: boolean;
}

export interface SgdbGame {
  id: number;
  name: string;
  releaseYear: number | null;
}

export interface SgdbImage {
  url: string;
  thumbUrl: string;
  width: number | null;
  height: number | null;
  style: string | null;
}

export interface GameDetails {
  appid: string;
  short_description: string;
  developers: string[];
  publishers: string[];
  release_date: string;
  genres: string[];
  metacritic_score: number | null;
  screenshots: string[];
  header_image: string;
}

export interface PrismInstalledMod {
  file_name: string;
  size_bytes: number;
  title: string;
  description: string | null;
  icon_url: string | null;
  project_url: string | null;
  version: string | null;
  project_id: string | null;
}

export interface PrismManagedPack {
  pack_type: string;
  name: string;
  project_id: string | null;
  version_id: string | null;
  version_name: string | null;
  url: string | null;
  icon_url: string | null;
}

export interface PrismModpackVersion {
  id: string;
  version_number: string;
  name: string;
  date_published: string;
  game_versions: string[];
  loaders: string[];
}

export interface PrismInstanceAsset {
  file_name: string;
  size_bytes: number;
  title: string;
  description: string | null;
  icon_url: string | null;
  project_url: string | null;
  version: string | null;
  project_id: string | null;
}

export interface PrismInstanceDetails {
  size_on_disk: number;
  minecraft_version: string | null;
  mod_loader: string | null;
  mods: PrismInstalledMod[];
  modrinth_matched: number;
  modpack: PrismManagedPack | null;
}

export interface PrismModrinthProject {
  project_id: string;
  title: string;
  description: string | null;
  icon_url: string | null;
  downloads: number;
  latest_version: string | null;
}

export interface PrismServerEntry {
  name: string;
  address: string;
}

export type VideoCodec = "h264" | "hevc" | "av1";
export type OverlayPosition = "top-right" | "top-left" | "bottom-right" | "bottom-left";

export interface CaptureSettings {
  enabled: boolean;
  clip_hotkey: string;
  screenshot_hotkey: string;
  bookmark_hotkey: string;
  replay_duration: number;
  fps: number;
  codec: VideoCodec;
  quality: "low" | "medium" | "high";
  resolution: "native" | "1440p" | "1080p" | "720p";
  include_cursor: boolean;
  auto_start_replay: boolean;
  auto_record_on_game: boolean;
  auto_clip_achievements: boolean;
  auto_clip_cs2_gsi: boolean;
  auto_clip_dota2_gsi: boolean;
  auto_clip_ocr: boolean;
  auto_clip_lol_api: boolean;
  auto_clip_cooldown_secs: number;
  sound_feedback: boolean;
  custom_captures_dir: string;
  audio_device: string;
  mic_device: string;
  mic_noise_suppression: boolean;
  max_storage_gb: number;
  overlay_enabled: boolean;
  overlay_position: OverlayPosition;
  /** Number of newest Medal pages (100 clips each) scanned by manual sync. */
  medal_sync_pages: number;
}

export interface FpsOverlayGamePreferences {
  fps_overlay_auto_game: boolean;
  fps_overlay_show_on_game_launch: boolean;
  fps_overlay_background_opacity: number;
  fps_overlay_text_opacity: number;
  fps_overlay_layout: string[][];
}

export interface LauncherPreferences {
  accent_palette: AccentPalette;
  show_friends: boolean;
  show_favorites_bar: boolean;
  show_profile_pill: boolean;
  show_hero_teaser: boolean;
  right_list_count: number;
  glass_intensity: GlassIntensity;
  hero_vignette: HeroVignette;
  reduced_motion: boolean;
  default_sort: LibrarySortMode;
  hide_unplayed_quick: boolean;
  minimize_on_launch: boolean;
  fps_overlay_auto_game: boolean;
  fps_overlay_show_on_game_launch: boolean;
  fps_overlay_background_opacity: number;
  fps_overlay_text_opacity: number;
  fps_overlay_layout: string[][];
  process_poll_secs: number;
  language?: AppLanguage;
  hero_shuffle_images: Record<string, string[]>;
}

export interface CloudSyncSettings {
  sync_mode: "local" | "custom";
  supabase_url: string;
  supabase_anon_key: string;
  device_name: string;
}

export type GameDiscordRpcMode = "native" | "kami" | "custom";
export type GameDiscordRpcKamiArtwork = "launcher" | "cover" | "icon";
export type GameDiscordRpcKamiOption = "artwork" | "launcher_theme" | "small_image_theme";

export interface GameDiscordRpcProfile { enabled: boolean; application_id: string; details: string; state: string; large_image_url: string; large_text: string; small_image_url: string; small_text: string; show_elapsed_time: boolean; }

export interface AppSettings {
  sync_mode?: "local" | "custom";
  supabase_url?: string;
  supabase_anon_key?: string;
  device_name?: string;
  steam_api_key: string;
  steam_id: string;
  favorites: string[];
  custom_collections?: GameCollection[];
  tray_pinned_favorites?: string[];
  hidden_game_ids?: string[];
  stats_excluded_game_ids?: string[];
  custom_games: CustomGame[];
  playnite_import_completed?: boolean;
  activity_log: Record<string, number>;
  game_daily_playtime: Record<string, Record<string, number>>;
  game_last_played?: Record<string, number>;
  profile_custom?: ProfileCustomization;
  discord_rpc_enabled?: boolean;
  discord_client_id?: string;
  discord_rpc_show_idle?: boolean;
  discord_rpc_only_selected_games?: boolean;
  discord_rpc_selected_games?: string[];
  discord_rpc_launcher_image_url?: string;
  discord_rpc_shortcut_image_url?: string;
  discord_rpc_use_game_cover?: boolean;
  discord_rpc_kami_artwork?: GameDiscordRpcKamiArtwork;
  discord_rpc_launcher_theme?: "dark" | "light";
  discord_rpc_small_image_theme?: "dark" | "light";
  discord_webhook_url?: string;
  accent_palette: AccentPalette;
  show_friends: boolean;
  show_favorites_bar: boolean;
  show_profile_pill: boolean;
  show_hero_teaser: boolean;
  right_list_count: number;
  glass_intensity: GlassIntensity;
  hero_vignette: HeroVignette;
  reduced_motion: boolean;
  default_sort: LibrarySortMode;
  hide_unplayed_quick: boolean;
  minimize_on_launch: boolean;
  fps_overlay_auto_game: boolean;
  fps_overlay_show_on_game_launch: boolean;
  fps_overlay_background_opacity: number;
  fps_overlay_text_opacity: number;
  fps_overlay_layout: string[][];
  /** Per-game overrides; absent entries inherit the global FPS overlay defaults. */
  fps_overlay_game_overrides?: Record<string, FpsOverlayGamePreferences>;
  fps_overlay_scale: number;
  fps_overlay_position_x?: number | null;
  fps_overlay_position_y?: number | null;
  fps_overlay_width?: number | null;
  fps_overlay_height?: number | null;
  process_poll_secs: number;
  language?: AppLanguage;
  custom_heroes: Record<string, string>;
  custom_covers: Record<string, string>;
  custom_logos: Record<string, string>;
  custom_icons: Record<string, string>;
  playtime_offsets: Record<string, number>;
  hero_shuffle_images: Record<string, string[]>;
  capture: CaptureSettings;
  boost?: BoostSettings;
  game_boost_profiles?: Record<string, string>;
  game_launch_args?: Record<string, string>;
  game_discord_rpc_profiles?: Record<string, GameDiscordRpcProfile>;
  game_discord_rpc_modes?: Record<string, GameDiscordRpcMode>;
  game_discord_rpc_kami_artwork_modes?: Record<string, GameDiscordRpcKamiArtwork>;
  game_discord_rpc_launcher_themes?: Record<string, "dark" | "light">;
  game_discord_rpc_small_image_themes?: Record<string, "dark" | "light">;
  /** Final public game-cover URLs after Steam, SteamGridDB, IGDB and EGData artwork selection. */
  game_discord_rpc_cover_urls?: Record<string, string>;
  /** Public game-icon URLs synced for Discord RPC; local thumbnail paths are never sent to Discord. */
  game_discord_rpc_icon_urls?: Record<string, string>;
  enabled_plugins?: string[];
  plugins_initialized?: boolean;
}

export interface PluginInfo {
  id: string;
  name: string;
  category: string;
  platforms: string[];
  supported: boolean;
  enabled: boolean;
  detected: boolean;
  data_path: string | null;
  instance_count: number;
  direct_launch: boolean;
}

export interface SteamProfile {
  steam_id: string;
  persona_name: string;
  avatar_url: string;
  persona_state: number;
  game_extra_info: string | null;
  game_id: string | null;
}

export interface SteamSocialData {
  profile: SteamProfile;
  friends: SteamProfile[];
  all_friends: SteamProfile[];
  total_friends: number;
}

export interface ClipMarker {
  time_sec: number;
  label: string;
  kind: "bookmark" | "autoclip" | string;
}

export interface ShareLinkResult {
  url: string;
  direct_url: string;
  provider: string;
  expire_minutes: number;
  expires_at: number;
}

export interface OverlayToastPayload {
  id: number;
  kind: "clip" | "autoclip" | "screenshot" | "bookmark" | "share" | string;
  title: string;
  subtitle: string;
  duration_ms: number;
}

export interface CaptureItem {
  id: string;
  filename: string;
  path: string;
  kind: "screenshot" | "clip";
  created_at: number;
  size_bytes: number;
  game_name: string | null;
  game_source?: string | null;
  auto_captured: boolean;
  trigger_label: string | null;
  pinned: boolean;
  custom_title: string | null;
  markers: ClipMarker[];
  /** Independent Replay audio streams available for post-recording volume adjustment. */
  audio_tracks: string[];
}

export interface ReplayStatus {
  active: boolean;
  encoder: string;
  ffmpeg_available: boolean;
  replay_duration: number;
  fps: number;
  clip_hotkey: string;
  screenshot_hotkey: string;
  bookmark_hotkey: string;
  buffered_secs: number;
  audio_active: boolean;
  mic_active: boolean;
  audio_device: string;
  active_game: string | null;
  last_error: string | null;
  last_event: string | null;
}

export interface PlaySession {
  session_id?: string;
  device_id?: string;
  device_name?: string;
  game_id: string;
  game_name: string;
  hero_url?: string;
  logo_url?: string;
  cover_url?: string;
  icon_url?: string;
  date: string;
  start_time: string;
  duration_mins: number;
  started_at: number;
}

export interface DeviceGameStat {
  device_id: string;
  device_name: string;
  game_id: string;
  game_name: string;
  source: string;
  playtime_minutes: number;
  playtime_2weeks_minutes: number;
  last_played: number;
  hero_url: string;
  logo_url: string;
  cover_url: string;
  icon_url: string;
  captured_at: number;
}

export interface GameActivityMetadata {
  game_name: string;
  source?: string;
  hero_url: string;
  logo_url: string;
  cover_url: string;
  icon_url: string;
  last_played: number;
}

export interface DevicePlaytimeAnalytics {
  device_id: string;
  device_name: string;
  daily_totals: Record<string, number>;
  game_daily_minutes: Record<string, Record<string, number>>;
  game_lifetime_minutes?: Record<string, number>;
  daily_session_counts?: Record<string, number>;
  hourly_matrix: number[][];
  total_sessions: number;
  avg_session_mins: number;
  recent_sessions: PlaySession[];
  longest_session_by_month?: Record<string, PlaySession>;
  game_metadata?: Record<string, GameActivityMetadata>;
}

export interface PlaytimeAnalytics {
  daily_totals: Record<string, number>;
  game_daily_minutes: Record<string, Record<string, number>>;
  game_lifetime_minutes?: Record<string, number>;
  daily_session_counts?: Record<string, number>;
  hourly_matrix: number[][];
  total_sessions: number;
  avg_session_mins: number;
  recent_sessions: PlaySession[];
  longest_session_by_month?: Record<string, PlaySession>;
  device_analytics?: DevicePlaytimeAnalytics[];
  game_metadata?: Record<string, GameActivityMetadata>;
  current_device_id?: string;
  current_device_name?: string;
}

export interface DiscordRpcStatus {
  connected: boolean;
  status: string;
  active_game: string | null;
}

export interface SteamAchievementItem {
  api_name: string;
  name: string;
  description: string;
  icon_url: string;
  unlocked: boolean;
  unlock_time: number | null;
}

export interface GameAchievementsSummary {
  appid: string;
  total: number;
  unlocked: number;
  percent: number;
  achievements: SteamAchievementItem[];
  source: string;
}

export type BoostPreset = "balanced" | "competitive" | "extreme";
export type GameBoostProfile = "inherit" | "balanced" | "competitive" | "extreme" | "off";

export interface BoostSettings {
  profile: string;
  realtime_boost: boolean;
  auto_boost_on_launch: boolean;
  high_performance_power: boolean;
  high_cpu_priority: boolean;
  cpu_sets_optimization: boolean;
  eco_qos_background: boolean;
  pro_balance_dynamic: boolean;
  high_res_timer: boolean;
  directx_gpu_optimizations: boolean;
  trim_ram_on_launch: boolean;
  throttle_background_apps: boolean;
  enable_windows_game_mode: boolean;
  disable_game_dvr: boolean;
  disable_mouse_accel: boolean;
}

export interface CpuTopologySummary {
  architecture_kind: "hybrid" | "multi_ccd" | "monolithic" | string;
  label: string;
  physical_cores: number;
  logical_threads: number;
  p_core_threads: number;
  e_core_threads: number;
  l3_clusters: number;
}

export interface BoostStatus {
  active: boolean;
  boosted_game: string | null;
  ram_freed_mb: number;
  ram_used_pct: number;
  ram_available_gb: number;
  ram_total_gb: number;
  cpu_usage_pct: number;
  power_plan_name: string;
  boosted_pids_count: number;
  protected_pids_count: number;
  throttled_apps_count: number;
  game_mode_enabled: boolean;
  hags_enabled: boolean;
  last_boost_summary: string;
  optimization_score: number;
  timer_resolution_ms: number;
  timer_boost_active: boolean;
  direct_flip_enabled: boolean;
  mouse_accel_disabled: boolean;
  eco_qos_apps_count: number;
  pro_balance_caught_count: number;
  cpu_topology: CpuTopologySummary;
  contained_apps: string[];
  realtime_loop_active: boolean;
  realtime_ticks: number;
  foreground_boosted_app: string | null;
}

export interface CacheCleanResult {
  files_removed: number;
  freed_mb: number;
  sources_cleaned: string[];
}

export type ViewMode = "hero" | "library" | "captures" | "activity" | "settings";

export interface PlatformInfo {
  os: "windows" | "macos" | "linux";
  launchers: GameSource[];
  hyperboost: boolean;
  timer_resolution: boolean;
  directx: boolean;
  windows_game_mode: boolean;
  game_dvr: boolean;
  mouse_accel: boolean;
  power_profile: boolean;
  ram_trim: boolean;
  eco_qos: boolean;
  cpu_sets: boolean;
  replay_capture: boolean;
  ffmpeg: boolean;
  ocr: boolean;
  screenshot: boolean;
  system_audio_capture: boolean;
}


export interface StorageDiskSummary {
  name: string;
  mount_point: string;
  file_system: string;
  total_bytes: number;
  used_bytes: number;
  available_bytes: number;
  games_bytes: number;
  other_bytes: number;
}

export interface StorageOverview {
  disks: StorageDiskSummary[];
  total_games_bytes: number;
}

/** The three independent pictures a game can have customised. */
export type GameArtKind = "cover" | "logo" | "icon";

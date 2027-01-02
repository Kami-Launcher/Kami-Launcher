import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import type {
  AppSettings,
  BoostSettings,
  BoostStatus,
  CacheCleanResult,
  CaptureItem,
  CaptureSettings,
  CustomGame,
  DiscordRpcStatus,
  Game,
  GameCollection,
  GameDiscordRpcProfile,
  GameDiscordRpcMode,
  GameDiscordRpcKamiArtwork,
  GameDiscordRpcKamiOption,
  FpsOverlayGamePreferences,
  GameAchievementsSummary,
  GameDetails,
  GameSource,
  IgdbGameMetadata,
  IgdbStatus,
  EgdataStatus,
  EpicMetadata,
  SgdbGame,
  SgdbImage,
  SgdbStatus,
  LauncherPreferences,
  OverlayToastPayload,
  PlatformInfo,
  PluginInfo,
  PrismInstanceDetails,
  PrismInstanceAsset,
  PrismInstalledMod,
  PrismModpackVersion,
  PrismModrinthProject,
  PrismServerEntry,
  PlaytimeAnalytics,
  ProfileCustomization,
  ReplayStatus,
  ShareLinkResult,
  SteamSocialData,
  StorageOverview,
} from "../types";
import { getActiveLanguage, LOCALE_BY_LANG, pickText } from "./i18n";
export { formatSize, formatPlaytime, formatMinutesShort } from "./format";

export interface LauncherDiagnostics {
  report: {
    app_version: string;
    os: string;
    arch: string;
    generated_at_unix: number;
    launchers: Array<{
      id: string;
      name: string;
      supported: boolean;
      detected: boolean;
      games: number;
      hint: string;
      probes: Array<{ kind: string; target: string; found: boolean }>;
    }>;
  };
  text: string;
}

export interface AppBuildInfo {
  displayVersion: string;
  buildType: "dev" | "release";
  commitShort: string;
  commitFull: string;
}

export interface ReleaseNoteEntry {
  tag_name: string;
  name: string;
  published_at: string | null;
  html_url: string;
  body: string;
}

export interface UpdateCheckResult {
  current_version: string;
  latest_version: string;
  update_available: boolean;
  release_url: string;
  download_url: string | null;
  asset_name: string | null;
  notes: string;
}

export interface SaveManagerStatus {
  ludusavi_path: string | null;
  ludusavi_version: string | null;
  rclone_path: string | null;
  rclone_version: string | null;
}

export interface SaveManagerCommandResult {
  success: boolean;
  exit_code: number | null;
  stdout: string;
  stderr: string;
}

export interface PlayniteImportResult {
  imported: number;
  enriched: number;
  skipped_duplicates: number;
  skipped_invalid: number;
  already_completed: boolean;
}

export interface MedalClip {
  id: string;
  title: string;
  game: string;
  /** Unix timestamp in milliseconds. */
  created: number;
  seconds: number;
  views: number;
  thumbnail: string;
  /** Medal privacy value: 0 is public, non-zero values are non-public. */
  privacy: number;
  /** User pin stored locally by Kami. */
  pinned: boolean;
}

export interface MedalClipPage {
  clips: MedalClip[];
  nextOffset: number | null;
}

export interface MedalCachedClipPage {
  clips: MedalClip[];
  /** Total number of Medal clips known to the local cache, not the current page size. */
  totalCount: number;
  nextCacheOffset: number | null;
  nextMedalOffset: number | null;
}

export interface FpsBenchmarkProcess {
  pid: number;
  name: string;
  executable_path: string | null;
}

export interface FpsBenchmarkGpuInfo {
  name: string | null;
  driver_version: string | null;
}

export interface FpsBenchmarkSystemInfo {
  os_name: string | null;
  os_version: string | null;
  os_build: string | null;
  cpu_name: string | null;
  total_ram_bytes: number | null;
  gpus: FpsBenchmarkGpuInfo[];
  motherboard: string | null;
  resolution: string | null;
  battery_percentage: number | null;
}

export interface FpsHardwareMetricStats {
  sample_count: number;
  min: number;
  average: number;
  max: number;
}

export interface FpsHardwareGpuSummary {
  index: number;
  name: string | null;
  provider: string | null;
  usage_percent: FpsHardwareMetricStats | null;
  temperature_celsius: FpsHardwareMetricStats | null;
  power_watts: FpsHardwareMetricStats | null;
  core_clock_mhz: FpsHardwareMetricStats | null;
  memory_clock_mhz: FpsHardwareMetricStats | null;
  memory_used_bytes: FpsHardwareMetricStats | null;
  memory_total_bytes: number | null;
  fan_percent: FpsHardwareMetricStats | null;
}

export interface FpsHardwareTelemetrySummary {
  sample_count: number;
  cpu_usage_percent: FpsHardwareMetricStats | null;
  cpu_frequency_mhz: FpsHardwareMetricStats | null;
  cpu_temperature_celsius: FpsHardwareMetricStats | null;
  ram_used_bytes: FpsHardwareMetricStats | null;
  ram_total_bytes: number | null;
  gpus: FpsHardwareGpuSummary[];
  providers: string[];
}

export interface FpsBenchmarkActive {
  id: string;
  comparison_id: string;
  game_id: string;
  game_name: string;
  preset_name: string;
  phase: "before" | "after" | "session" | "overlay";
  process_id: number;
  process_name: string;
  system_info: FpsBenchmarkSystemInfo;
  live_hardware_telemetry: FpsHardwareTelemetrySummary | null;
  started_at_ms: number;
  duration_secs: number;
  warmup_secs: number;
  live_sample_count: number;
  live_current_fps: number | null;
  live_average_fps: number | null;
  live_one_percent_low_fps: number | null;
  live_one_tenth_percent_low_fps: number | null;
  live_min_fps: number | null;
  live_max_fps: number | null;
  live_frame_times_ms: number[];
  live_frame_time_bucket_durations_ms: number[];
}

export interface FpsBenchmarkEnvironment {
  supported: boolean;
  presentmon_installed: boolean;
  presentmon_version: string | null;
  presentmon_path: string | null;
  installable: boolean;
  active: FpsBenchmarkActive | null;
  message: string | null;
}

export interface FpsRecordingConfig {
  game_id: string;
  mode: "full_session" | "hotkeys";
  start_hotkey: string;
  stop_hotkey: string;
  preset_name: string;
  armed: boolean;
  wait_for_exit: boolean;
}

export interface FpsPresentMonMetric {
  name: string;
  count: number;
  min: number;
  median: number;
  mean: number;
  p95: number;
  max: number;
}

export interface FpsTelemetryPoint {
  elapsed_ms: number;
  value: number;
}

export interface FpsTelemetrySeries {
  name: string;
  points: FpsTelemetryPoint[];
}

export interface FpsBenchmarkRecord {
  id: string;
  comparison_id: string;
  game_id: string;
  game_name: string;
  preset_name: string;
  phase: "before" | "after" | "session";
  created_at_ms: number;
  duration_secs: number;
  warmup_secs: number;
  process_id: number;
  process_name: string;
  system_info: FpsBenchmarkSystemInfo;
  hardware_telemetry: FpsHardwareTelemetrySummary | null;
  presentmon_metrics: FpsPresentMonMetric[];
  telemetry_series: FpsTelemetrySeries[];
  sample_count: number;
  average_fps: number;
  one_percent_low_fps: number;
  one_tenth_percent_low_fps: number | null;
  min_fps: number | null;
  max_fps: number | null;
  p99_frame_time_ms: number;
  average_frame_time_ms: number;
  frame_time_source: string;
  frame_times_ms: number[];
  frame_time_bucket_durations_ms: number[];
}

export const api = {
  getPlatformInfo: () => invoke<PlatformInfo>("get_platform_info"),
  installFfmpeg: () => invoke<string>("install_ffmpeg"),
  saveManagerStatus: () => invoke<SaveManagerStatus>("save_manager_status"),
  saveManagerSetLudusaviPath: (path: string) =>
    invoke<SaveManagerStatus>("save_manager_set_ludusavi_path", { path }),
  saveManagerInstallLudusavi: () => invoke<SaveManagerStatus>("save_manager_install_ludusavi"),
  downloadPlayniteExporter: () => invoke<string>("download_playnite_exporter"),
  saveManagerLaunchGui: () => invoke<void>("save_manager_launch_gui"),
  saveManagerRun: (action: string, gameName?: string) =>
    invoke<SaveManagerCommandResult>("save_manager_run", { action, gameName: gameName ?? null }),
  getSteamPath: () => invoke<string | null>("get_steam_path"),
  getEpicPath: () => invoke<string | null>("get_epic_path"),
  getLauncherDiagnostics: () => invoke<LauncherDiagnostics>("get_launcher_diagnostics"),
  exportLauncherDiagnostics: (path: string) => invoke<void>("export_launcher_diagnostics", { path }),
  getGames: () => invoke<Game[]>("get_games"),
  getUninstalledSteamGames: () => invoke<Game[]>("get_uninstalled_steam_games"),
  installSteamGame: (appid: string) => invoke<void>("install_steam_game", { appid }),
  getStorageOverview: () => invoke<StorageOverview>("get_storage_overview"),
  getPlaytimeAnalytics: () =>
    invoke<PlaytimeAnalytics>("get_playtime_analytics"),
  exportPlaytimeCsv: (outputPath: string) =>
    invoke<string>("export_playtime_csv", { outputPath }),
  launchGame: (id: string, source: GameSource, exePath: string | null) =>
    invoke<void>("launch_game", { id, source, exePath }),
  syncTrayFavorites: (games: Game[]) =>
    invoke<void>("sync_tray_favorites", { games }),
  toggleTrayFavoritePin: (gameId: string) =>
    invoke<string[]>("toggle_tray_favorite_pin", { gameId }),
  getFpsBenchmarkEnvironment: () =>
    invoke<FpsBenchmarkEnvironment>("get_fps_benchmark_environment"),
  toggleFpsStatsOverlay: () => invoke<boolean>("toggle_fps_stats_overlay"),
  isFpsStatsOverlayVisible: () => invoke<boolean>("is_fps_stats_overlay_visible"),
  setFpsStatsOverlayInteractionActive: (active: boolean) =>
    invoke<void>("set_fps_stats_overlay_interaction_active", { active }),
  updateFpsStatsOverlayBounds: (x: number, y: number, width: number, height: number) =>
    invoke<void>("update_fps_stats_overlay_bounds", { x, y, width, height }),
  saveFpsStatsOverlayBounds: () =>
    invoke<void>("save_fps_stats_overlay_bounds"),
  installFpsBenchmarkTool: () =>
    invoke<string>("install_fps_benchmark_tool"),
  setFpsBenchmarkToolPath: (path: string) =>
    invoke<FpsBenchmarkEnvironment>("set_fps_benchmark_tool_path", { path }),
  getFpsRecordingConfig: () =>
    invoke<FpsRecordingConfig>("get_fps_recording_config"),
  saveFpsRecordingConfig: (config: FpsRecordingConfig) =>
    invoke<FpsRecordingConfig>("save_fps_recording_config", { config }),
  stopFpsSessionRecording: () =>
    invoke<FpsBenchmarkRecord | null>("stop_fps_session_recording"),
  getFpsBenchmarkProcesses: (gameId: string) =>
    invoke<FpsBenchmarkProcess[]>("get_fps_benchmark_processes", { gameId }),
  startFpsBenchmark: (input: {
    gameId: string;
    processId: number;
    phase: "before" | "after";
    comparisonId: string;
    presetName?: string;
    durationSecs: number;
    warmupSecs: number;
  }) => invoke<FpsBenchmarkActive>("start_fps_benchmark", {
    gameId: input.gameId,
    processId: input.processId,
    phase: input.phase,
    comparisonId: input.comparisonId,
    presetName: input.presetName ?? null,
    durationSecs: input.durationSecs,
    warmupSecs: input.warmupSecs,
  }),
  cancelFpsBenchmark: () => invoke<void>("cancel_fps_benchmark"),
  getFpsBenchmarkStatus: () =>
    invoke<FpsBenchmarkActive | null>("get_fps_benchmark_status"),
  getFpsBenchmarkHistory: (gameId?: string) =>
    invoke<FpsBenchmarkRecord[]>("get_fps_benchmark_history", { gameId: gameId ?? null }),
  deleteFpsBenchmarkRecord: (recordId: string) =>
    invoke<void>("delete_fps_benchmark_record", { recordId }),
  exportFpsBenchmarkCsv: (recordId: string, outputPath: string) =>
    invoke<string>("export_fps_benchmark_csv", { recordId, outputPath }),
  getRunningGames: () => invoke<string[]>("get_running_games"),
  stopGame: (id: string, source: GameSource, exePath: string | null) =>
    invoke<void>("stop_game", { id, source, exePath }),
  getSettings: () => invoke<AppSettings>("get_settings"),
  getPlugins: () => invoke<PluginInfo[]>("get_plugins"),
  setPluginEnabled: (id: string, enabled: boolean) =>
    invoke<PluginInfo[]>("set_plugin_enabled", { id, enabled }),
  removeDesktopShortcut: () => invoke<number>("remove_desktop_shortcut"),
  applyDesktopShortcut: (png: number[]) => invoke<string>("apply_desktop_shortcut", { png }),
  updateTrayIcon: (png: number[], template = false) =>
    invoke<void>("update_tray_icon", { png, template }),
  updateAppIcon: (png: number[]) =>
    invoke<void>("update_app_icon", { png }),
  revealMainWindow: () => invoke<void>("reveal_main_window"),
  getAutostartEnabled: () => invoke<boolean>("get_autostart_enabled"),
  setAutostartEnabled: (enabled: boolean) =>
    invoke<boolean>("set_autostart_enabled", { enabled }),
  updateCloudSyncSettings: (config: import("../types").CloudSyncSettings) =>
    invoke<AppSettings>("update_cloud_sync_settings", { config }),
  updateSteamApiKey: (apiKey: string) =>
    invoke<AppSettings>("update_steam_api_key", { apiKey }),
  testSupabaseConnection: (url: string, anonKey: string) =>
    invoke<string>("test_supabase_connection", { url, anonKey }),
  gameLauncherSignUp: (email: string, password: string) =>
    invoke<string>("game_launcher_sign_up", { email, password }),
  gameLauncherResendConfirmation: (email: string) =>
    invoke<string>("game_launcher_resend_confirmation", { email }),
  gameLauncherSignIn: (email: string, password: string) =>
    invoke<{ authenticated: boolean; email: string | null; user_id: string | null }>(
      "game_launcher_sign_in", { email, password }
    ),
  gameLauncherRestoreSession: () =>
    invoke<{ authenticated: boolean; email: string | null; user_id: string | null }>(
      "game_launcher_restore_session"
    ),
  gameLauncherAuthStatus: () =>
    invoke<{ authenticated: boolean; email: string | null; user_id: string | null }>(
      "game_launcher_auth_status"
    ),
  gameLauncherSyncNow: () => invoke<string>("game_launcher_sync_now"),
  resetLocalPlaytimeData: () => invoke<string>("reset_local_playtime_data"),
  resetCloudPlaytimeData: () => invoke<string>("game_launcher_reset_cloud_playtime_data"),
  gameLauncherSignOut: () => invoke<void>("game_launcher_sign_out"),
  updatePreferences: (preferences: LauncherPreferences) =>
    invoke<AppSettings>("update_preferences", { preferences }),
  setGameFpsOverlayPreferences: (gameId: string, preferences: FpsOverlayGamePreferences) =>
    invoke<AppSettings>("set_game_fps_overlay_preferences", { gameId, preferences }),
  resetGameFpsOverlayPreferences: (gameId: string) =>
    invoke<AppSettings>("reset_game_fps_overlay_preferences", { gameId }),
  updateProfileCustomization: (profile: ProfileCustomization) =>
    invoke<AppSettings>("update_profile_customization", { profile }),
  updateDiscordSettings: (enabled: boolean, clientId: string, webhookUrl: string, showIdle: boolean, onlySelectedGames: boolean, selectedGameIds: string[]) =>
    invoke<AppSettings>("update_discord_settings", { enabled, clientId, webhookUrl, showIdle, onlySelectedGames, selectedGameIds }),
  updateDiscordRpcAssets: (launcherTheme: "dark" | "light", smallImageTheme: "dark" | "light", artwork: GameDiscordRpcKamiArtwork) =>
    invoke<AppSettings>("update_discord_rpc_assets", { launcherTheme, smallImageTheme, artwork }),
  getDiscordApplicationName: (applicationId: string) => invoke<string | null>("get_discord_application_name", { applicationId }),
  syncDiscordRpcCoverUrls: (coverUrls: Record<string, string>) => invoke<void>("sync_discord_rpc_cover_urls", { coverUrls }),
  syncDiscordRpcIconUrls: (iconUrls: Record<string, string>) => invoke<void>("sync_discord_rpc_icon_urls", { iconUrls }),
  setGameDiscordRpcProfile: (gameId: string, profile: GameDiscordRpcProfile) => invoke<AppSettings>("set_game_discord_rpc_profile", { gameId, profile }),
  setGameDiscordRpcMode: (gameId: string, mode: GameDiscordRpcMode) => invoke<void>("set_game_discord_rpc_mode", { gameId, mode }),
  setGameDiscordRpcKamiOption: (gameId: string, option: GameDiscordRpcKamiOption, value: string) => invoke<void>("set_game_discord_rpc_kami_option", { gameId, option, value }),
  removeGameDiscordRpcAppearanceOverride: (gameId: string) => invoke<AppSettings>("remove_game_discord_rpc_appearance_override", { gameId }),
  resetAllDiscordRpcAppearanceOverrides: () => invoke<AppSettings>("reset_all_discord_rpc_appearance_overrides"),
  getDiscordRpcStatus: () => invoke<DiscordRpcStatus>("get_discord_rpc_status"),
  sendCaptureToDiscordWebhook: (path: string) =>
    invoke<string>("send_capture_to_discord_webhook", { path }),
  getBoostStatus: () => invoke<BoostStatus>("get_boost_status"),
  updateBoostSettings: (boostSettings: BoostSettings) =>
    invoke<AppSettings>("update_boost_settings", { boostSettings }),
  applyBoostPreset: (preset: string) =>
    invoke<AppSettings>("apply_boost_preset", { preset }),
  setGameBoostConfig: (gameId: string, profile: string, launchArgs: string) =>
    invoke<AppSettings>("set_game_boost_config", { gameId, profile, launchArgs }),
  applyWindowsGamingBaseline: () =>
    invoke<BoostStatus>("apply_windows_gaming_baseline"),
  runManualBoost: () => invoke<BoostStatus>("run_manual_boost"),
  restoreBoost: () => invoke<BoostStatus>("restore_boost"),
  cleanShaderAndTempCache: () =>
    invoke<CacheCleanResult>("clean_shader_and_temp_cache"),
  getGameAchievements: (appid: string) =>
    invoke<GameAchievementsSummary | null>("get_game_achievements", { appid }),
  resetCustomHeroes: () => invoke<AppSettings>("reset_custom_heroes"),
  openAppDataFolder: () => invoke<void>("open_app_data_folder"),
  updateCaptureSettings: (captureSettings: CaptureSettings) =>
    invoke<AppSettings>("update_capture_settings", { captureSettings }),
  toggleFavorite: (gameId: string) =>
    invoke<string[]>("toggle_favorite", { gameId }),
  setFavoriteOrder: (favoriteIds: string[]) =>
    invoke<string[]>("set_favorite_order", { favoriteIds }),
  setCustomCollections: (collections: GameCollection[]) =>
    invoke<GameCollection[]>("set_custom_collections", { collections }),
  setGameVisibility: (gameId: string, hideLibrary: boolean, hideStats: boolean) =>
    invoke<AppSettings>("set_game_visibility", { gameId, hideLibrary, hideStats }),
  getIgdbStatus: () => invoke<IgdbStatus>("get_igdb_status"),
  getIgdbClientSecret: () => invoke<string | null>("get_igdb_client_secret"),
  setIgdbCredentials: (clientId: string, clientSecret: string) =>
    invoke<IgdbStatus>("set_igdb_credentials", { clientId, clientSecret }),
  clearIgdbCredentials: () => invoke<IgdbStatus>("clear_igdb_credentials"),
  testIgdbConnection: () => invoke<string>("test_igdb_connection"),
  searchIgdbGames: (query: string) =>
    invoke<IgdbGameMetadata[]>("search_igdb_games", { query }),
  getEgdataStatus: () => invoke<EgdataStatus>("get_egdata_status"),
  getEgdataKey: () => invoke<string | null>("get_egdata_key"),
  setEgdataKey: (key: string) => invoke<EgdataStatus>("set_egdata_key", { key }),
  clearEgdataKey: () => invoke<EgdataStatus>("clear_egdata_key"),
  getEpicMetadata: (launchId: string, gameName: string, force = false) =>
    invoke<EpicMetadata>("get_epic_metadata", { launchId, gameName, force }),
  getSgdbStatus: () => invoke<SgdbStatus>("get_sgdb_status"),
  getSgdbKey: () => invoke<string | null>("get_sgdb_key"),
  setSgdbKey: (key: string) => invoke<SgdbStatus>("set_sgdb_key", { key }),
  clearSgdbKey: () => invoke<SgdbStatus>("clear_sgdb_key"),
  searchSgdbGames: (query: string) => invoke<SgdbGame[]>("search_sgdb_games", { query }),
  getSgdbImages: (gameId: number, kind: "cover" | "hero" | "logo" | "icon") => invoke<SgdbImage[]>("get_sgdb_images", { gameId, kind }),
  addCustomGame: (
    name: string,
    exePath: string,
    heroUrl?: string,
    coverUrl?: string,
    igdbMetadata?: IgdbGameMetadata | null,
    logoUrl?: string,
    installDir?: string
  ) =>
    invoke<CustomGame>("add_custom_game", {
      name,
      exePath,
      heroUrl: heroUrl || null,
      coverUrl: coverUrl || null,
      igdbMetadata: igdbMetadata ?? null,
      logoUrl: logoUrl || null,
      installDir: installDir || null,
    }),
  updateCustomGame: (
    gameId: string,
    name: string,
    exePath: string,
    heroUrl?: string,
    coverUrl?: string,
    igdbMetadata?: IgdbGameMetadata | null,
    logoUrl?: string,
    installDir?: string
  ) =>
    invoke<CustomGame>("update_custom_game", {
      gameId,
      name,
      exePath,
      heroUrl: heroUrl || null,
      coverUrl: coverUrl || null,
      igdbMetadata: igdbMetadata ?? null,
      logoUrl: logoUrl || null,
      installDir: installDir || null,
    }),
  setCustomGameLogo: (gameId: string, logoUrl: string | null) =>
    invoke<void>("set_custom_game_logo", { gameId, logoUrl }),
  removeCustomGame: (gameId: string) =>
    invoke<void>("remove_custom_game", { gameId }),
  importPlayniteCustomGames: (filePath: string) =>
    invoke<PlayniteImportResult>("import_playnite_custom_games", { filePath }),
  getSteamSocial: () => invoke<SteamSocialData | null>("get_steam_social"),
  getHdBackdrop: (appid: string) =>
    invoke<string | null>("get_hd_backdrop", { appid }),
  getGameDetails: (appid: string) =>
    invoke<GameDetails | null>("get_game_details", { appid }),
  getPrismInstanceDetails: (gameId: string) =>
    invoke<PrismInstanceDetails | null>("get_prism_instance_details", { gameId }),
  getPrismInstanceModUpdates: (gameId: string, mods: PrismInstalledMod[]) =>
    invoke<string[]>("get_prism_instance_mod_updates", { gameId, mods }),
  getPrismInstanceModpackVersions: (gameId: string) =>
    invoke<PrismModpackVersion[]>("get_prism_instance_modpack_versions", { gameId }),
  updatePrismInstanceModpack: (gameId: string, versionId: string) =>
    invoke<string>("update_prism_instance_modpack", { gameId, versionId }),
  getPrismInstanceAssetMetadata: (gameId: string, section: string) =>
    invoke<PrismInstanceAsset[]>("get_prism_instance_asset_metadata", { gameId, section }),
  getPrismInstanceFiles: (gameId: string, section: string) =>
    invoke<string[]>("get_prism_instance_files", { gameId, section }),
  getPrismInstanceScreenshotPaths: (gameId: string) =>
    invoke<string[]>("get_prism_instance_screenshot_paths", { gameId }),
  syncAllPrismInstanceScreenshots: () =>
    invoke<CaptureItem[]>("sync_all_prism_instance_screenshots"),
  readPrismInstanceTextFile: (gameId: string, section: string, name: string) =>
    invoke<string>("read_prism_instance_text_file", { gameId, section, name }),
  openPrismInstanceLocation: (gameId: string, section: string) =>
    invoke<void>("open_prism_instance_location", { gameId, section }),
  deletePrismInstanceFile: (gameId: string, section: string, name: string) =>
    invoke<void>("delete_prism_instance_file", { gameId, section, name }),
  setPrismInstanceModEnabled: (gameId: string, fileName: string, enabled: boolean) =>
    invoke<string>("set_prism_instance_mod_enabled", { gameId, fileName, enabled }),
  searchPrismModrinthProjects: (gameId: string, section: string, query: string) =>
    invoke<PrismModrinthProject[]>("search_prism_modrinth_projects", { gameId, section, query }),
  installPrismModrinthProject: (gameId: string, section: string, projectId: string) =>
    invoke<string>("install_prism_modrinth_project", { gameId, section, projectId }),
  importPrismInstanceFile: (gameId: string, section: string, sourcePath: string) =>
    invoke<string>("import_prism_instance_file", { gameId, section, sourcePath }),
  importPrismInstanceWorld: (gameId: string, sourcePath: string) =>
    invoke<string>("import_prism_instance_world", { gameId, sourcePath }),
  backupPrismInstanceWorld: (gameId: string, worldName: string) =>
    invoke<string>("backup_prism_instance_world", { gameId, worldName }),
  readPrismInstanceOptions: (gameId: string) =>
    invoke<string>("read_prism_instance_options", { gameId }),
  savePrismInstanceOptions: (gameId: string, contents: string) =>
    invoke<void>("save_prism_instance_options", { gameId, contents }),
  getPrismInstanceConsoleLog: (gameId: string) =>
    invoke<string>("get_prism_instance_console_log", { gameId }),
  uploadPrismInstanceConsoleLog: (gameId: string) =>
    invoke<string>("upload_prism_instance_console_log", { gameId }),
  getPrismInstanceServers: (gameId: string) =>
    invoke<PrismServerEntry[]>("get_prism_instance_servers", { gameId }),
  savePrismInstanceServers: (gameId: string, servers: PrismServerEntry[]) =>
    invoke<void>("save_prism_instance_servers", { gameId, servers }),
  updatePrismInstanceMod: (gameId: string, fileName: string) =>
    invoke<string>("update_prism_instance_mod", { gameId, fileName }),
  readPrismInstanceConfig: (gameId: string) =>
    invoke<string>("read_prism_instance_config", { gameId }),
  savePrismInstanceConfig: (gameId: string, contents: string) =>
    invoke<void>("save_prism_instance_config", { gameId, contents }),
  setCustomHero: (gameId: string, heroUrl: string) =>
    invoke<AppSettings>("set_custom_hero", { gameId, heroUrl }),
  setPlaytimeOffset: (gameId: string, minutes: number) =>
    invoke<AppSettings>("set_playtime_offset", { gameId, minutes }),
  setCustomArt: (gameId: string, kind: "cover" | "logo" | "icon", path: string) =>
    invoke<AppSettings>("set_custom_art", { gameId, kind, path }),
  openGameFolder: (id: string, source: GameSource, exePath: string | null) =>
    invoke<void>("open_game_folder", { id, source, exePath }),
  installCs2Gsi: () => invoke<string>("install_cs2_gsi"),
  installDota2Gsi: () => invoke<string>("install_dota2_gsi"),
  listAudioDevices: () => invoke<string[]>("list_audio_devices"),
  listOutputDevices: () => invoke<string[]>("list_output_devices"),
  getMicrophoneInputLevel: (deviceName: string) =>
    invoke<number>("get_microphone_input_level", { deviceName }),
  startMicrophoneTest: (deviceName: string) =>
    invoke<void>("start_microphone_test", { deviceName }),
  getMicrophoneTestLevel: () =>
    invoke<number | null>("get_microphone_test_level"),
  stopMicrophoneTest: () =>
    invoke<void>("stop_microphone_test"),
  getReplayStatus: () => invoke<ReplayStatus>("get_replay_status"),
  startReplayBuffer: () => invoke<ReplayStatus>("start_replay_buffer"),
  stopReplayBuffer: () => invoke<ReplayStatus>("stop_replay_buffer"),
  saveReplayClip: () => invoke<CaptureItem>("save_replay_clip"),
  trimClip: (path: string, startSec: number, endSec: number) =>
    invoke<CaptureItem>("trim_clip", { path, startSec, endSec }),
  applyClipAudioVolumes: (path: string, systemVolume: number, microphoneVolume: number) =>
    invoke<CaptureItem>("apply_clip_audio_volumes", {
      path,
      systemVolume,
      microphoneVolume,
    }),
  extractClipAudioTracks: (path: string) =>
    invoke<{ system: string | null; microphone: string | null }>("extract_clip_audio_tracks", { path }),
  readClipAudioPreview: (path: string) =>
    invoke<ArrayBuffer>("read_clip_audio_preview", { path }),
  compressForDiscord: (path: string) =>
    invoke<CaptureItem>("compress_for_discord", { path }),
  shareClipLink: (path: string, expireMinutes: number) =>
    invoke<ShareLinkResult>("share_clip_link", { path, expireMinutes }),
  getClipWaveform: (path: string) =>
    invoke<number[]>("get_clip_waveform", { path }),
  captureClipFrame: (path: string, timeSec: number) =>
    invoke<CaptureItem>("capture_clip_frame", { path, timeSec }),
  renameCapture: (filename: string, title: string) =>
    invoke<string | null>("rename_capture", { filename, title }),
  addTimelineBookmark: (label?: string) =>
    invoke<void>("add_timeline_bookmark", { label: label ?? null }),
  getLatestOverlayToast: () =>
    invoke<OverlayToastPayload | null>("get_latest_overlay_toast"),
  testOverlayNotification: () => invoke<void>("test_overlay_notification"),
  copyCaptureToClipboard: (path: string) =>
    invoke<void>("copy_capture_to_clipboard", { path }),
  togglePinCapture: (filename: string) =>
    invoke<boolean>("toggle_pin_capture", { filename }),
  takeScreenshot: () => invoke<CaptureItem>("take_screenshot"),
  listCaptures: () => invoke<CaptureItem[]>("list_captures"),
  deleteCapture: (path: string) => invoke<void>("delete_capture", { path }),
  openCapturesFolder: () => invoke<void>("open_captures_folder"),
  medalOpenLogin: () => invoke<void>("medal_open_login"),
  medalCachedClips: () => invoke<MedalClipPage>("medal_cached_clips"),
  medalCachedClipsPage: (offset: number) => invoke<MedalCachedClipPage>("medal_cached_clips_page", { offset }),
  medalPrepareCachePages: () => invoke<void>("medal_prepare_cache_pages"),
  medalTogglePin: (clipId: string) => invoke<boolean>("medal_toggle_pin", { clipId }),
  medalListClips: (offset: number) => invoke<MedalClipPage>("medal_list_clips", { offset }),
  medalSyncRecentClips: (pages: number) => invoke<MedalClipPage>("medal_sync_recent_clips", { pages }),
  medalClipStream: (clipId: string) => invoke<string>("medal_clip_stream", { clipId }),
  uninstallApp: () => invoke<void>("uninstall_app"),
  getAppVersion: () => invoke<string>("get_app_version"),
  getAppBuildInfo: () => invoke<AppBuildInfo>("get_app_build_info"),
  checkForUpdate: () => invoke<UpdateCheckResult>("check_for_update"),
  getReleaseNotes: () => invoke<ReleaseNoteEntry[]>("get_release_notes"),
  downloadAndInstallUpdate: (url: string, filename: string) =>
    invoke<string>("download_and_install_update", { url, filename }),
};

export function resolveImageSrc(url: string | null | undefined): string {
  if (!url) return "";
  // Keep URLs already converted by Tauri (and other browser-supported sources)
  // intact. HeroBackdrop may resolve a source before passing it through its
  // slide normalizer, so converting an asset URL twice breaks local images.
  if (
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    url.startsWith("asset:") ||
    url.startsWith("data:") ||
    url.startsWith("blob:")
  ) {
    return url;
  }
  return convertFileSrc(url);
}

export function formatLastPlayed(unixSeconds: number): string {
  const lang = getActiveLanguage();
  if (!unixSeconds || unixSeconds <= 0) {
    return pickText(
      lang,
      "Jamais lancé",
      "Never played",
      "Nunca jugado",
      "Nie gespielt"
    );
  }
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  const days = Math.floor(diffSec / 86400);
  if (days === 0) {
    return pickText(
      lang,
      "Joué aujourd'hui",
      "Played today",
      "Jugado hoy",
      "Heute gespielt"
    );
  }
  if (days === 1) {
    return pickText(
      lang,
      "Joué hier",
      "Played yesterday",
      "Jugado ayer",
      "Gestern gespielt"
    );
  }
  if (days < 30) {
    return pickText(
      lang,
      `Il y a ${days} jours`,
      `${days} days ago`,
      `Hace ${days} días`,
      `Vor ${days} Tagen`
    );
  }
  const date = new Date(unixSeconds * 1000);
  return date.toLocaleDateString(LOCALE_BY_LANG[lang], {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function personaStateLabel(state: number, gameExtraInfo: string | null): string {
  const lang = getActiveLanguage();
  if (gameExtraInfo) {
    return `${pickText(lang, "En jeu", "In-Game", "Jugando", "Im Spiel")} : ${gameExtraInfo}`;
  }
  switch (state) {
    case 1:
      return pickText(lang, "En ligne", "Online", "En línea", "Online");
    case 2:
      return pickText(lang, "Occupé", "Busy", "Ocupado", "Beschäftigt");
    case 3:
      return pickText(lang, "Absent", "Away", "Ausente", "Abwesend");
    case 4:
      return pickText(lang, "Assoupi", "Snooze", "Inactivo", "Schlummernd");
    case 5:
    case 6:
      return pickText(lang, "En ligne", "Online", "En línea", "Online");
    default:
      return pickText(lang, "Hors ligne", "Offline", "Desconectado", "Offline");
  }
}

export function playCaptureChime(kind: "clip" | "screenshot") {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = kind === "clip" ? [523.25, 659.25] : [659.25, 880.0];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.08);
      gain.gain.setValueAtTime(0.0001, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.08 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.08 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.24);
    });
    setTimeout(() => void ctx.close(), 600);
  } catch {
    // Ignore audio context restriction errors
  }
}

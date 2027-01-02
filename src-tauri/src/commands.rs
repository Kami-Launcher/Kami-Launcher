use sha1::Digest;
use sha2::{Digest as Sha2Digest, Sha512};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use sysinfo::Disks;
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use serde::Deserialize;
use std::time::{SystemTime, UNIX_EPOCH};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_autostart::ManagerExt as AutostartManagerExt;

use crate::capture;
use crate::discord_rpc;
use crate::epic_local::{
    detect_epic_data_path, epic_known_process_names,
    get_epic_game_details, is_ignored_epic_helper_process, scan_epic_games,
};
use crate::launchers_local::{
    curated_external_artwork, get_external_game_details, is_external_launcher_source,
    is_ignored_launcher_helper, known_external_process_names, launch_external_launcher_game,
    scan_other_launcher_games, scan_other_launcher_games_without_prism,
};
use crate::models::{
    AppSettings, BoostSettings, BoostStatus, CacheCleanResult, CaptureItem, CaptureSettings,
    CustomGame, DevicePlaytimeAnalytics, DiscordRpcStatus, Game, GameCollection, GameAchievementsSummary, GameDiscordRpcProfile,
    GameDetails, PlaySession, PlaytimeAnalytics, PreferencesPayload, FpsOverlayGamePreferences,
    ProfileCustomization, ReplayStatus, ShareLinkResult, SteamSocialData,
};
use crate::optimizer;
use crate::proc_scan::ProcSnapshot;
use crate::overlay::{self, OverlayToastPayload};
use crate::steam_api::{
    fetch_auto_steam_social, fetch_game_achievements, fetch_game_details, fetch_hd_backdrop,
    fetch_steam_app_names,
};
use crate::steam_local::{
    detect_active_steam_account, detect_running_steam_appid, detect_steam_path,
    read_local_playtime, read_steam_log_appids, scan_steam_games, scan_uninstalled_steam_games_local,
};
use crate::storage::{load_settings, save_settings_to_disk};
use crate::watcher;

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn today_ymd() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

fn normalize_win_path(p: &str) -> String {
    p.replace('/', "\\").trim().to_ascii_lowercase()
}

/// Resolve the main executable declared by a macOS application bundle.
///
/// Enumerating every file in Contents/MacOS is not reliable: bundles may ship
/// helper processes, crash handlers, and other binaries. CFBundleExecutable is
/// the authoritative process name. plutil reads both XML and binary Info.plists.
#[cfg(target_os = "macos")]
fn macos_app_executable(app_path: &Path) -> Option<(String, PathBuf)> {
    static CACHE: OnceLock<
        Mutex<HashMap<String, (Option<SystemTime>, Option<(String, PathBuf)>)>>,
    > = OnceLock::new();

    let resolved_app_path = fs::canonicalize(app_path).unwrap_or_else(|_| app_path.to_path_buf());
    let info_plist = resolved_app_path.join("Contents").join("Info.plist");
    let modified = fs::metadata(&info_plist).and_then(|meta| meta.modified()).ok();
    let cache_key = resolved_app_path.to_string_lossy().into_owned();
    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));

    if let Ok(entries) = cache.lock() {
        if let Some((cached_modified, cached_executable)) = entries.get(&cache_key) {
            if *cached_modified == modified {
                return cached_executable.clone();
            }
        }
    }

    let executable = Command::new("/usr/bin/plutil")
        .args(["-extract", "CFBundleExecutable", "raw", "-o", "-"])
        .arg(&info_plist)
        .output()
        .ok()
        .filter(|output| output.status.success())
        .and_then(|output| String::from_utf8(output.stdout).ok())
        .map(|name| name.trim().to_string())
        .filter(|name| {
            !name.is_empty()
                && Path::new(name).components().count() == 1
                && !name.contains('/')
                && !name.contains('\\')
        })
        .and_then(|name| {
            let executable_path = resolved_app_path
                .join("Contents")
                .join("MacOS")
                .join(&name);
            fs::canonicalize(executable_path)
                .ok()
                .filter(|path| path.is_file())
                .map(|path| (name.to_ascii_lowercase(), path))
        });

    if let Ok(mut entries) = cache.lock() {
        entries.insert(cache_key, (modified, executable.clone()));
    }
    executable
}

/// Normalize a custom-game import once and persist the true process executable.
/// The bundle remains the launch target; process_path is the canonical binary
/// that sysinfo should report while the game is running.
#[cfg(target_os = "macos")]
fn resolve_custom_game_import_path(value: &str) -> Result<(String, Option<String>), String> {
    let selected_path = Path::new(value);
    let canonical_path = fs::canonicalize(selected_path)
        .map_err(|error| format!("Impossible de résoudre le chemin du jeu : {error}"))?;

    let is_app_bundle = canonical_path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(|extension| extension.eq_ignore_ascii_case("app"))
        .unwrap_or(false);

    if is_app_bundle {
        if !canonical_path.is_dir() {
            return Err("Le bundle .app sélectionné n'est pas un dossier valide.".to_string());
        }
        let (_, executable_path) = macos_app_executable(&canonical_path)
            .ok_or_else(|| {
                "Bundle .app invalide : CFBundleExecutable est absent ou son exécutable est introuvable dans Contents/MacOS.".to_string()
            })?;
        return Ok((
            canonical_path.to_string_lossy().into_owned(),
            Some(executable_path.to_string_lossy().into_owned()),
        ));
    }

    let process_path = canonical_path
        .is_file()
        .then(|| canonical_path.to_string_lossy().into_owned());
    Ok((canonical_path.to_string_lossy().into_owned(), process_path))
}

fn debug_log_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_local_data_dir().ok()?;
    fs::create_dir_all(&dir).ok()?;
    Some(dir.join("debug.log"))
}

/// Appends one UI debug line to `debug.log` (truncated once it passes 1 MB).
#[tauri::command]
pub fn debug_log(app: AppHandle, line: String) {
    use std::io::Write;
    let Some(path) = debug_log_path(&app) else {
        return;
    };
    if fs::metadata(&path).map(|m| m.len() > 1_048_576).unwrap_or(false) {
        let _ = fs::remove_file(&path);
    }
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "{line}");
    }
}

#[tauri::command]
pub fn get_debug_log_path(app: AppHandle) -> Option<String> {
    debug_log_path(&app).map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
pub fn reset_local_playtime_data(app: AppHandle) -> Result<String, String> {
    let mut settings = load_settings(&app);
    let count = settings.tracked_sessions.len();
    settings.tracked_sessions.clear();
    settings.game_daily_playtime.clear();
    settings.game_last_played.clear();
    save_settings_to_disk(&app, &settings)?;
    let _ = app.emit("playtime-updated", ());
    Ok(format!("Données locales réinitialisées ({count} session(s) supprimée(s))."))
}

#[tauri::command]
pub fn get_platform_info() -> crate::platform::PlatformInfo {
    crate::platform::platform_info()
}

#[tauri::command]
pub fn get_autostart_enabled(app: AppHandle) -> Result<bool, String> {
    app.autolaunch()
        .is_enabled()
        .map_err(|error| format!("Impossible de lire le démarrage automatique : {error}"))
}

#[tauri::command]
pub fn set_autostart_enabled(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let manager = app.autolaunch();
    if enabled {
        manager
            .enable()
            .map_err(|error| format!("Impossible d'activer le démarrage automatique : {error}"))?;
    } else {
        manager
            .disable()
            .map_err(|error| format!("Impossible de désactiver le démarrage automatique : {error}"))?;
    }

    manager
        .is_enabled()
        .map_err(|error| format!("Impossible de vérifier le démarrage automatique : {error}"))
}

#[tauri::command]
pub fn get_steam_path() -> Option<String> {
    detect_steam_path().map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
pub fn get_epic_path() -> Option<String> {
    detect_epic_data_path().map(|p| p.to_string_lossy().to_string())
}

#[derive(serde::Serialize)]
pub struct LauncherDiagnostics {
    report: crate::diagnostics::DiagnosticsReport,
    text: String,
}

fn collect_diagnostics() -> LauncherDiagnostics {
    let mut games = scan_steam_games();
    games.extend(scan_epic_games());
    games.extend(scan_other_launcher_games());
    let report = crate::diagnostics::build_report(&games);
    let text = crate::diagnostics::render_text(&report);
    LauncherDiagnostics { report, text }
}

#[tauri::command]
pub fn get_launcher_diagnostics() -> LauncherDiagnostics { collect_diagnostics() }

#[tauri::command]
pub fn export_launcher_diagnostics(path: String) -> Result<(), String> {
    fs::write(&path, collect_diagnostics().text).map_err(|e| e.to_string())
}

fn normalize_game_title(name: &str) -> String {
    name.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

fn is_shared_lifetime_total(game_id: &str, source: Option<&str>) -> bool {
    game_id.parse::<u32>().is_ok()
        || game_id.starts_with("playnite_")
        || source.map(|value| {
            value.eq_ignore_ascii_case("steam") || value.eq_ignore_ascii_case("playnite")
        }).unwrap_or(false)
}


fn infer_custom_game_install_dir(exe_path: &str) -> Option<String> {
    let path = Path::new(exe_path);
    if path.extension().and_then(|ext| ext.to_str()).map(|ext| ext.eq_ignore_ascii_case("app")).unwrap_or(false) {
        return Some(path.to_string_lossy().to_string());
    }
    path.parent().map(|parent| parent.to_string_lossy().to_string())
}

fn directory_size_bytes(path: &Path) -> u64 {
    let Ok(metadata) = fs::symlink_metadata(path) else { return 0; };
    if metadata.file_type().is_symlink() { return 0; }
    if metadata.is_file() { return metadata.len(); }
    if !metadata.is_dir() { return 0; }
    let Ok(entries) = fs::read_dir(path) else { return 0; };
    entries.flatten().fold(0u64, |total, entry| {
        total.saturating_add(directory_size_bytes(&entry.path()))
    })
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct StorageDiskSummary {
    pub name: String,
    pub mount_point: String,
    pub file_system: String,
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub available_bytes: u64,
    pub games_bytes: u64,
    pub other_bytes: u64,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct StorageOverview {
    pub disks: Vec<StorageDiskSummary>,
    pub total_games_bytes: u64,
}

#[tauri::command]
pub async fn get_storage_overview(app: AppHandle) -> Result<StorageOverview, String> {
    // Library discovery already runs asynchronously; recursive size walks and
    // disk enumeration are blocking OS work and belong on Tauri's blocking pool.
    let games = get_games(app.clone()).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut disks = Disks::new_with_refreshed_list();
        disks.refresh(true);
        let mut summaries: Vec<StorageDiskSummary> = disks.list().iter().map(|disk| {
            let total = disk.total_space();
            let available = disk.available_space().min(total);
            StorageDiskSummary {
                name: disk.name().to_string_lossy().to_string(),
                mount_point: disk.mount_point().to_string_lossy().to_string(),
                file_system: disk.file_system().to_string_lossy().to_string(),
                total_bytes: total,
                used_bytes: total.saturating_sub(available),
                available_bytes: available,
                games_bytes: 0,
                other_bytes: 0,
            }
        }).collect();

        for game in &games {
            let inferred_parent = game.exe_path.as_deref()
                .and_then(|path| Path::new(path).parent())
                .map(|path| path.to_string_lossy().to_string());
            let install_path = game.install_dir.as_deref()
                .or(inferred_parent.as_deref()).unwrap_or_default();
            if install_path.is_empty() { continue; }
            let path = Path::new(install_path);
            if !path.exists() { continue; }
            let bytes = if game.size_on_disk > 0 {
                game.size_on_disk
            } else {
                directory_size_bytes(path)
            };
            if let Some((index, _)) = summaries.iter().enumerate()
                .filter(|(_, disk)| path.starts_with(Path::new(&disk.mount_point)))
                .max_by_key(|(_, disk)| disk.mount_point.len())
            {
                summaries[index].games_bytes = summaries[index].games_bytes.saturating_add(bytes);
            }
        }
        for disk in &mut summaries {
            disk.games_bytes = disk.games_bytes.min(disk.used_bytes);
            disk.other_bytes = disk.used_bytes.saturating_sub(disk.games_bytes);
        }
        let total_games_bytes = summaries.iter().map(|disk| disk.games_bytes).sum();
        StorageOverview { disks: summaries, total_games_bytes }
    })
    .await
    .map_err(|error| format!("Storage overview task failed: {error}"))
}

#[tauri::command]
pub fn get_uninstalled_steam_games(app: AppHandle) -> Vec<Game> {
    let settings = load_settings(&app);
    let favorites: HashSet<String> = settings.favorites.into_iter().collect();
    let installed_ids: HashSet<String> = scan_steam_games()
        .into_iter()
        .map(|game| game.id)
        .collect();

    let mut games = scan_uninstalled_steam_games_local(&installed_ids);
    for game in &mut games {
        game.is_favorite = favorites.contains(&game.id);
        game.cover_url = crate::thumbs::cached_or_queue(
            &app,
            &game.cover_url,
            crate::thumbs::COVER_WIDTH,
        );
        game.icon_url = crate::thumbs::cached_or_queue(
            &app,
            &game.icon_url,
            crate::thumbs::ICON_WIDTH,
        );
    }
    games.sort_by(|a, b| {
        b.last_played
            .cmp(&a.last_played)
            .then_with(|| b.playtime_minutes.cmp(&a.playtime_minutes))
            .then_with(|| a.name.cmp(&b.name))
    });
    games
}

#[tauri::command]
pub fn install_steam_game(appid: String) -> Result<(), String> {
    let clean = appid.trim();
    if clean.is_empty() || !clean.chars().all(|c| c.is_ascii_digit()) {
        return Err("AppID Steam invalide.".to_string());
    }
    crate::platform::open_uri(&format!("steam://install/{clean}"))
        .map_err(|error| format!("Impossible d'ouvrir l'installation Steam : {error}"))
}

#[tauri::command]
pub fn get_plugins(app: AppHandle) -> Vec<crate::plugins::PluginInfo> {
    let settings = load_settings(&app);
    crate::plugins::list_plugins(&settings.enabled_plugins)
}

#[tauri::command]
pub fn set_plugin_enabled(
    app: AppHandle,
    id: String,
    enabled: bool,
) -> Result<Vec<crate::plugins::PluginInfo>, String> {
    if !crate::plugins::is_known_plugin(&id) {
        return Err("Unknown launcher plugin.".to_string());
    }
    let mut settings = load_settings(&app);
    let status = crate::plugins::list_plugins(&settings.enabled_plugins)
        .into_iter()
        .find(|plugin| plugin.id == id)
        .ok_or_else(|| "Launcher plugin not found.".to_string())?;
    if !status.supported {
        return Err("This launcher plugin is not supported on this platform.".to_string());
    }
    if enabled {
        if !settings.enabled_plugins.iter().any(|current| current == &id) {
            settings.enabled_plugins.push(id);
        }
    } else {
        settings.enabled_plugins.retain(|current| current != &id);
    }
    settings.plugins_initialized = true;
    save_settings_to_disk(&app, &settings)?;
    Ok(crate::plugins::list_plugins(&settings.enabled_plugins))
}

#[tauri::command]
pub async fn get_games(app: AppHandle) -> Result<Vec<Game>, String> {
    // Independent launcher databases can be scanned concurrently. Keep the
    // merge order in the function body stable for duplicate/artwork precedence.
    let settings = load_settings(&app);
    let enabled_plugins = settings.enabled_plugins.clone();
    let (steam_games, mut epic_games, other_games, plugin_games) =
        tauri::async_runtime::spawn_blocking(move || {
            std::thread::scope(|scope| {
                let steam = scope.spawn(scan_steam_games);
                let epic = scope.spawn(scan_epic_games);
                let other = scope.spawn(scan_other_launcher_games_without_prism);
                let plugins = scope.spawn(move || crate::plugins::scan_plugin_games(&enabled_plugins));
                (
                    steam.join().unwrap_or_default(),
                    epic.join().unwrap_or_default(),
                    other.join().unwrap_or_default(),
                    plugins.join().unwrap_or_default(),
                )
            })
        })
        .await
        .map_err(|error| format!("Game discovery task failed: {error}"))?;
    crate::egdata::enrich_games(&app, &mut epic_games);

    let fav_set: HashSet<String> = settings.favorites.into_iter().collect();

    let mut games = steam_games;
    let mut seen_ids: HashSet<String> = games.iter().map(|g| g.id.clone()).collect();
    let mut title_index: HashMap<String, usize> = HashMap::new();
    for (idx, g) in games.iter().enumerate() {
        let key = normalize_game_title(&g.name);
        if !key.is_empty() {
            title_index.entry(key).or_insert(idx);
        }
    }

    for g in epic_games.into_iter()
        .chain(other_games)
        .chain(plugin_games)
    {
        if !seen_ids.insert(g.id.clone()) {
            continue;
        }
        let title_key = normalize_game_title(&g.name);
        let is_minecraft_instance = matches!(g.source.as_str(), "prism" | "multimc" | "atlauncher");
        if !is_minecraft_instance {
            if let Some(&existing_idx) = title_index.get(&title_key) {
                let existing = &games[existing_idx];
                // Replace only if the existing entry lacks cover art while the new one has valid art
                let existing_has_art = !existing.cover_url.is_empty() || !existing.hero_url.is_empty();
                let new_has_art = !g.cover_url.is_empty() || !g.hero_url.is_empty();
                if !existing_has_art && new_has_art {
                    games[existing_idx] = g;
                }
                continue;
            }
            if !title_key.is_empty() {
                title_index.insert(title_key, games.len());
            }
        }
        // Minecraft launcher instances are distinct playable profiles, even when
        // their display names match the base Minecraft entry or another instance.
        games.push(g);
    }
    let steam_path_opt = detect_steam_path();
    let playtime_map = match (&steam_path_opt, detect_active_steam_account()) {
        (Some(path), Some(acc)) => read_local_playtime(path, acc.account_id),
        _ => HashMap::new(),
    };

    let cutoff_14d_ymd = (chrono::Local::now() - chrono::Duration::days(14))
        .format("%Y-%m-%d")
        .to_string();

    for custom in settings.custom_games {
        let install_dir = custom.install_dir.clone().or_else(|| infer_custom_game_install_dir(&custom.exe_path));
        let size_on_disk = install_dir.as_deref().map(|p| directory_size_bytes(Path::new(p))).unwrap_or(0);
        let hero_url = custom.hero_url.unwrap_or_default();
        let logo_url = custom.logo_url.unwrap_or_default();
        let cover_url = custom.cover_url.unwrap_or_default();
        // Capture the source before moving the stable custom-game ID into Game.
        let is_playnite_import = custom.id.starts_with("playnite_");
        games.push(Game {
            id: custom.id,
            appid: None,
            name: custom.name,
            // Playnite imports keep their stable Playnite UUID so totals can be
            // deduplicated across PCs just like account-synchronized Steam totals.
            source: if is_playnite_import { "playnite".to_string() } else { "local".to_string() },
            size_on_disk,
            last_played: custom.last_played,
            playtime_minutes: custom.playtime_minutes,
            playtime_2weeks_minutes: 0,
            exe_path: Some(custom.exe_path),
            install_dir,
            hero_url: hero_url.clone(),
            logo_url,
            cover_url: cover_url.clone(),
            cover_source_url: cover_url.trim().starts_with("https://").then(|| cover_url.clone()),
            icon_url: cover_url,
            is_favorite: false,
            tag: "Local".to_string(),
        });
    }

    for g in &mut games {
        g.is_favorite = fav_set.contains(&g.id);
        // Retain the provider URL before swapping a local cover for its cached thumbnail.
        if g.cover_source_url.as_deref().is_none_or(|url| url.trim().is_empty())
            && g.cover_url.trim().starts_with("https://")
        {
            g.cover_source_url = Some(g.cover_url.clone());
        }
        // Library lists only need small art; swap in cached thumbnails (generated in the background)
        g.cover_url = crate::thumbs::cached_or_queue(&app, &g.cover_url, crate::thumbs::COVER_WIDTH);
        g.icon_url = crate::thumbs::cached_or_queue(&app, &g.icon_url, crate::thumbs::ICON_WIDTH);

        if g.source == "steam" {
            if let Some(pt) = playtime_map.get(&g.id) {
                g.playtime_minutes = pt.playtime_minutes;
                if pt.last_played > g.last_played {
                    g.last_played = pt.last_played;
                }
            }
        }

        if let Some(&tracked_last) = settings.game_last_played.get(&g.id) {
            if tracked_last > g.last_played {
                g.last_played = tracked_last;
            }
        }

        // Steam's localconfig is the cumulative lifetime counter for this installation.
        // Dated sessions feed recent-period charts and must not be added on top of it.
        // Non-Steam launchers have no equivalent local lifetime counter, so use this
        // computer's own session-derived minutes as their cumulative fallback.
        if g.source != "steam" && g.source != "playnite" {
            let tracked_total: u64 = settings.tracked_sessions.iter()
                .filter(|session| session.session_id.starts_with("gl_")
                    && session.game_id == g.id)
                .map(|session| session.duration_mins as u64)
                .sum();
            if tracked_total > g.playtime_minutes {
                g.playtime_minutes = tracked_total;
            }
            // Starting playtime typed in by the user (Epic, Riot... have no counter to import).
            if let Some(offset) = settings.playtime_offsets.get(&g.id) {
                g.playtime_minutes = g.playtime_minutes.saturating_add(*offset);
            }
        }

        // Every recent-period value comes from Game Launcher watcher sessions,
        // never from Steam's 14-day counter or Steam process logs.
        g.playtime_2weeks_minutes = settings.tracked_sessions.iter()
            .filter(|session| session.session_id.starts_with("gl_")
                && session.game_id == g.id
                && session.date.as_str() >= cutoff_14d_ymd.as_str())
            .map(|session| session.duration_mins as u64)
            .sum();

        if let Some(custom_hero) = settings.custom_heroes.get(&g.id) {
            if !custom_hero.trim().is_empty() {
                g.hero_url = custom_hero.clone();
            }
        }

        // The user's own artwork replaces the launcher's: cover (library grid), icon (docks, stats,
        // activity) and logo (title art over the wallpaper) are three independent pictures.
        if let Some(custom_cover) = settings.custom_covers.get(&g.id) {
            let custom_cover = custom_cover.trim();
            if !custom_cover.is_empty() {
                // A custom remote cover has its own provider URL. A local file has no public URL.
                g.cover_source_url = custom_cover.starts_with("https://").then(|| custom_cover.to_string());
                g.cover_url = crate::thumbs::cached_or_queue(&app, custom_cover, crate::thumbs::COVER_WIDTH);
            }
        }
        if let Some(custom_icon) = settings.custom_icons.get(&g.id) {
            let custom_icon = custom_icon.trim();
            if !custom_icon.is_empty() {
                g.icon_url = crate::thumbs::cached_or_queue(&app, custom_icon, crate::thumbs::ICON_WIDTH);
            }
        }
        if let Some(custom_logo) = settings.custom_logos.get(&g.id) {
            let custom_logo = custom_logo.trim();
            if !custom_logo.is_empty() {
                // Used at full quality (no thumbnail) so the transparent title art stays sharp.
                g.logo_url = custom_logo.to_string();
            }
        }
    }

    games.sort_by(|a, b| {
        b.last_played
            .cmp(&a.last_played)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    let top_played_id = games
        .iter()
        .filter(|g| g.playtime_minutes > 0)
        .max_by_key(|g| g.playtime_minutes)
        .or_else(|| games.iter().filter(|g| g.last_played > 0).max_by_key(|g| g.last_played))
        .map(|g| g.id.clone());

    for g in &mut games {
        if Some(g.id.as_str()) == top_played_id.as_deref() {
            g.tag = "Le plus joué".to_string();
        } else if g.source == "epic" {
            g.tag = "Epic".to_string();
        } else if g.source == "riot" {
            g.tag = "Riot".to_string();
        } else if g.source == "battlenet" {
            g.tag = "Battle.net".to_string();
        } else if g.source == "ubisoft" {
            g.tag = "Ubisoft".to_string();
        } else if g.source == "ea" {
            g.tag = "EA".to_string();
        } else if g.source == "gog" {
            g.tag = "GOG".to_string();
        } else if g.source == "xbox" {
            g.tag = "Xbox".to_string();
        } else if g.source == "local" {
            g.tag = "Local".to_string();
        } else if g.last_played > 0 {
            g.tag = "Récent".to_string();
        } else {
            g.tag = "Installé".to_string();
        }
    }

    Ok(games)
}

fn trigger_launch_boost_if_enabled(
    settings: &AppSettings,
    game_id: &str,
    game_label: String,
    exe_path: Option<String>,
) {
    let override_profile = settings.game_boost_profiles.get(game_id).map(|s| s.as_str());
    if let Some(effective) =
        optimizer::resolve_effective_boost_settings(&settings.boost, override_profile)
    {
        std::thread::spawn(move || {
            let _ = optimizer::activate_boost_for_launch(
                &effective,
                &game_label,
                exe_path.as_deref(),
            );
        });
    }
}

#[tauri::command]
pub fn launch_game(
    app: AppHandle,
    id: String,
    source: String,
    exe_path: Option<String>,
) -> Result<(), String> {
    let mut settings = load_settings(&app);
    let custom_args = settings
        .game_launch_args
        .get(&id)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    if crate::plugins::is_plugin_source(&source) {
        let game = crate::plugins::scan_plugin_games(&settings.enabled_plugins)
            .into_iter()
            .find(|game| game.id == id && game.source == source)
            .ok_or_else(|| "This plugin integration is disabled or its instance is no longer available.".to_string())?;
        trigger_launch_boost_if_enabled(&settings, &id, game.name.clone(), None);
        crate::plugins::launch_plugin_game(&game)?;
        settings.game_last_played.insert(id, now_unix());
        let entry = settings.activity_log.entry(today_ymd()).or_insert(0);
        *entry = entry.saturating_add(1);
        save_settings_to_disk(&app, &settings)?;
        return Ok(());
    }

    if source == "steam" {
        trigger_launch_boost_if_enabled(&settings, &id, format!("Jeu {id}"), exe_path.clone());
        let uri = if let Some(ref args) = custom_args {
            format!("steam://run/{id}//{}/", args.replace(' ', "%20"))
        } else {
            format!("steam://rungameid/{id}")
        };
        crate::platform::open_uri(&uri)
            .map_err(|e| format!("Impossible de lancer Steam ({uri}): {e}"))?;
        settings.game_last_played.insert(id, now_unix());
        let entry = settings.activity_log.entry(today_ymd()).or_insert(0);
        *entry = entry.saturating_add(1);
        let _ = save_settings_to_disk(&app, &settings);
        return Ok(());
    }

    if source == "epic" {
        let found = scan_epic_games().into_iter().find(|g| g.id == id);
        let (gname, launch_id, known_exe) = match found {
            Some(g) => (g.name, g.appid, g.exe_path),
            None => (id.clone(), None, None),
        };
        let launch_id = launch_id.unwrap_or_else(|| id.strip_prefix("epic_").unwrap_or(&id).to_string());
        let launch_id = crate::egdata::cached_launch_id(&app, &launch_id);
        trigger_launch_boost_if_enabled(&settings, &id, gname.clone(), exe_path.clone().or(known_exe));

        let uri = crate::epic_local::epic_start_link(&launch_id, custom_args.as_deref());
        let opened = crate::platform::open_launcher_link(&uri, &id);
        crate::epic_log::log(&format!("Lancement de {gname} : {uri} -> {opened:?}"));
        opened.map_err(|e| format!("Impossible de lancer Epic Games ({uri}): {e}"))?;
        settings.game_last_played.insert(id, now_unix());
        let entry = settings.activity_log.entry(today_ymd()).or_insert(0);
        *entry = entry.saturating_add(1);
        let _ = save_settings_to_disk(&app, &settings);
        return Ok(());
    }

    if is_external_launcher_source(&source) {
        let found = scan_other_launcher_games()
            .into_iter()
            .find(|g| g.id == id);
        let gname = found
            .as_ref()
            .map(|g| g.name.clone())
            .unwrap_or_else(|| id.clone());
        let resolved_exe = exe_path.clone().or_else(|| found.and_then(|g| g.exe_path));
        trigger_launch_boost_if_enabled(&settings, &id, gname, resolved_exe.clone());
        launch_external_launcher_game(
            &id,
            &source,
            resolved_exe.as_deref(),
            custom_args.as_deref(),
        )?;
        settings.game_last_played.insert(id, now_unix());
        let entry = settings.activity_log.entry(today_ymd()).or_insert(0);
        *entry = entry.saturating_add(1);
        let _ = save_settings_to_disk(&app, &settings);
        return Ok(());
    }

    let path_str = exe_path.ok_or_else(|| "Chemin du jeu manquant".to_string())?;
    let path = Path::new(&path_str);
    if !path.exists() {
        return Err(format!("Exécutable introuvable: {path_str}"));
    }

    let custom_name = settings
        .custom_games
        .iter()
        .find(|g| g.id == id)
        .map(|g| g.name.clone())
        .unwrap_or_else(|| id.clone());
    trigger_launch_boost_if_enabled(&settings, &id, custom_name, Some(path_str.clone()));

    // Linux: Windows executables go through umu-run (Proton) or plain wine
    #[cfg(target_os = "linux")]
    let mut cmd = if path_str.to_ascii_lowercase().ends_with(".exe") {
        let runner = if Command::new("umu-run")
            .arg("--help")
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .is_ok()
        {
            "umu-run"
        } else {
            "wine"
        };
        let mut c = Command::new(runner);
        c.arg(path);
        c
    } else {
        Command::new(path)
    };
    // macOS application bundles are directories, not executable files. Launch
    // them through LaunchServices ("open -a") instead of spawning the .app path.
    #[cfg(target_os = "macos")]
    let is_app_bundle = path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("app"))
        .unwrap_or(false);

    #[cfg(target_os = "macos")]
    let mut cmd = if is_app_bundle {
        let mut command = Command::new("open");
        command.arg("-a").arg(path);
        if let Some(ref extra) = custom_args {
            command.arg("--args").args(extra.split_whitespace());
        }
        command
    } else {
        Command::new(path)
    };

    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    let mut cmd = Command::new(path);

    let working_dir = settings.custom_games.iter()
        .find(|g| g.id == id)
        .and_then(|g| g.working_dir.as_deref())
        .filter(|dir| Path::new(dir).is_dir())
        .map(PathBuf::from)
        .or_else(|| path.parent().map(PathBuf::from));
    if let Some(dir) = working_dir {
        cmd.current_dir(dir);
    }
    if let Some(ref extra) = custom_args {
        #[cfg(target_os = "macos")]
        if !is_app_bundle {
            cmd.args(extra.split_whitespace());
        }
        #[cfg(not(target_os = "macos"))]
        cmd.args(extra.split_whitespace());
    }
    cmd.spawn()
        .map_err(|e| format!("Impossible de lancer {path_str}: {e}"))?;

    if let Some(custom) = settings.custom_games.iter_mut().find(|g| g.id == id) {
        custom.last_played = now_unix();
    }
    let key = today_ymd();
    let entry = settings.activity_log.entry(key).or_insert(0);
    *entry = entry.saturating_add(1);
    let _ = save_settings_to_disk(&app, &settings);

    Ok(())
}

const IGNORED_UTILITY_APPIDS: &[&str] = &[
    "431960",  // Wallpaper Engine
    "250820",  // SteamVR
    "388080",  // Borderless Gaming
    "993090",  // Lossless Scaling
    "228980",  // Steamworks Common Redistributables
    "1009850", // Proton Experimental
    "1493710", // Proton Experimental
    "1070560", // Steam Linux Runtime
    "1391110", // Steam Linux Runtime
];

fn process_command_matches_prism_instance(command: &[std::ffi::OsString], instance_dir: &str) -> bool {
    let game_dir = command.iter().enumerate().find_map(|(index, arg)| {
        let value = arg.to_string_lossy();
        if value == "--gameDir" {
            command.get(index + 1).map(|next| next.to_string_lossy().into_owned())
        } else {
            value.strip_prefix("--gameDir=").map(str::to_string)
        }
    });
    let Some(game_dir) = game_dir else {
        return false;
    };

    let normalize = |raw: &str| {
        let path = Path::new(raw);
        let canonical = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
        let value = canonical.to_string_lossy().replace('\\', "/");
        if cfg!(target_os = "windows") { value.to_ascii_lowercase() } else { value }
    };
    let root = normalize(instance_dir).trim_end_matches('/').to_string();
    let game = normalize(&game_dir).trim_end_matches('/').to_string();
    game == root || game.starts_with(&format!("{root}/"))
}

pub fn collect_running_games_and_pids(app: &AppHandle) -> (Vec<String>, Vec<u32>) {
    #[cfg(target_os = "macos")]
    let mut settings = load_settings(app);
    #[cfg(not(target_os = "macos"))]
    let settings = load_settings(app);
    #[cfg(target_os = "macos")]
    {
        let mut settings_changed = false;
        for game in &mut settings.custom_games {
            let needs_resolution = game.process_path.as_deref()
                .map(|path| !Path::new(path).is_file())
                .unwrap_or(true);
            if needs_resolution && Path::new(&game.exe_path).exists() {
                if let Ok((launch_path, process_path)) = resolve_custom_game_import_path(&game.exe_path) {
                    if game.exe_path != launch_path {
                        game.exe_path = launch_path;
                        settings_changed = true;
                    }
                    if game.process_path != process_path {
                        game.process_path = process_path;
                        settings_changed = true;
                    }
                }
            } else if let Some(path) = game.process_path.as_deref() {
                if let Ok(canonical) = fs::canonicalize(path) {
                    let canonical = canonical.to_string_lossy().into_owned();
                    if path != canonical {
                        game.process_path = Some(canonical);
                        settings_changed = true;
                    }
                }
            }
        }
        if settings_changed {
            let _ = save_settings_to_disk(app, &settings);
        }
    }

    let steam_games = scan_steam_games();
    let epic_games = scan_epic_games();
    let other_games = scan_other_launcher_games();

    let mut running_ids = HashSet::new();
    let mut matched_pids: HashSet<u32> = HashSet::new();

    if let Some(running_appid) = detect_running_steam_appid() {
        if !IGNORED_UTILITY_APPIDS.contains(&running_appid.as_str())
            && steam_games.iter().any(|g| g.id == running_appid)
        {
            running_ids.insert(running_appid);
        }
    }

    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing()
            .with_exe(UpdateKind::OnlyIfNotSet)
            .with_cmd(UpdateKind::Always),
    );

    let steam_dirs: Vec<(String, String)> = steam_games
        .iter()
        .filter(|g| !IGNORED_UTILITY_APPIDS.contains(&g.id.as_str()))
        .filter_map(|g| {
            g.install_dir.as_ref().map(|dir| {
                (
                    g.id.clone(),
                    format!("{}\\", normalize_win_path(dir).trim_end_matches('\\')),
                )
            })
        })
        .collect();

    let epic_targets: Vec<(
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        &'static [&'static str],
    )> = epic_games
        .iter()
        .map(|g| {
            let dir_prefix = g
                .install_dir
                .as_ref()
                .map(|dir| format!("{}\\", normalize_win_path(dir).trim_end_matches('\\')));
            let exe_norm = g.exe_path.as_ref().map(|p| normalize_win_path(p));
            let exe_fname = g
                .exe_path
                .as_ref()
                .and_then(|p| Path::new(p).file_name())
                .map(|n| n.to_string_lossy().to_ascii_lowercase());
            let known = epic_known_process_names(&g.name);
            (g.id.clone(), dir_prefix, exe_norm, exe_fname, known)
        })
        .collect();

    let other_targets: Vec<(
        String,
        Option<String>,
        Option<String>,
        &'static [&'static str],
    )> = other_games
        .iter()
        .map(|g| {
            let dir_prefix = g
                .install_dir
                .as_ref()
                .map(|dir| format!("{}\\", normalize_win_path(dir).trim_end_matches('\\')));
            let exe_norm = if g.source == "riot" || g.source == "battlenet" {
                None
            } else {
                g.exe_path.as_ref().map(|p| normalize_win_path(p))
            };
            let known = known_external_process_names(&g.id, &g.name);
            (g.id.clone(), dir_prefix, exe_norm, known)
        })
        .collect();

    let local_exes: Vec<(String, String, Option<String>)> = settings
        .custom_games
        .iter()
        .map(|cg| {
            let norm = normalize_win_path(&cg.exe_path);
            let fname = Path::new(&cg.exe_path)
                .file_name()
                .map(|n| n.to_string_lossy().to_ascii_lowercase());
            (cg.id.clone(), norm, fname)
        })
        .collect();

    // Each macOS custom import stores the canonical main executable separately
    // from its .app launch bundle, so this lookup requires no plist parsing.
    #[cfg(target_os = "macos")]
    let local_app_executables: Vec<(String, String, PathBuf)> = settings
        .custom_games
        .iter()
        .filter_map(|game| {
            let process_path = game.process_path.as_deref()?;
            let path = PathBuf::from(process_path);
            let canonical_path = fs::canonicalize(&path).unwrap_or(path);
            let name = canonical_path.file_name()?.to_string_lossy().to_ascii_lowercase();
            Some((game.id.clone(), name, canonical_path))
        })
        .collect();

    let steam_ids: HashSet<&str> = steam_games.iter().map(|g| g.id.as_str()).collect();
    let mut proc_entries: Vec<(u32, PathBuf)> = Vec::new();
    let mut process_cmdlines: Vec<(u32, Vec<std::ffi::OsString>)> = Vec::new();
    for (pid, proc_info) in sys.processes() {
        let pid_u32 = pid.as_u32();
        process_cmdlines.push((pid_u32, proc_info.cmd().to_vec()));
        if let Some(exe) = proc_info.exe() {
            proc_entries.push((pid_u32, exe.to_path_buf()));
        }
        // Linux: Proton/Wine games run under a wine preloader; recover the real .exe and Steam app id
        if let Some(hint) = crate::platform::wine_exe_hint(pid_u32) {
            proc_entries.push((pid_u32, hint));
        }
        if let Some(app_id) = crate::platform::steam_app_id_of(pid_u32) {
            if !IGNORED_UTILITY_APPIDS.contains(&app_id.as_str()) && steam_ids.contains(app_id.as_str()) {
                running_ids.insert(app_id);
                matched_pids.insert(pid_u32);
            }
        }
    }

    // Prism: match Java by executable, cwd OR any argument that references the
    // instance root. This does not depend on --gameDir being visible on macOS.
    let process_snapshot = ProcSnapshot::capture();
    // Optional CurseForge and Modrinth instances are Java processes whose command
    // line or working directory points into the corresponding instance directory.
    for game in crate::plugins::scan_plugin_games(&settings.enabled_plugins)
        .into_iter()
        .filter(|game| crate::plugins::is_plugin_source(&game.source))
    {
        let pids = crate::plugins::plugin_game_pids(&game, &process_snapshot);
        if !pids.is_empty() {
            running_ids.insert(game.id.clone());
            matched_pids.extend(pids);
        }
    }
    for (pid_u32, exe) in &proc_entries {
        let pid_u32 = *pid_u32;
        let proc_path = normalize_win_path(&exe.to_string_lossy());
        let proc_name = exe
            .file_name()
            .map(|n| n.to_string_lossy().to_ascii_lowercase());

        for (id, dir_prefix) in &steam_dirs {
            if proc_path.starts_with(dir_prefix) {
                running_ids.insert(id.clone());
                matched_pids.insert(pid_u32);
            }
        }

        let is_epic_helper = proc_name
            .as_deref()
            .map(is_ignored_epic_helper_process)
            .unwrap_or(false);
        if !is_epic_helper {
            for (id, dir_prefix, exe_norm, exe_fname, known_names) in &epic_targets {
                let by_dir = dir_prefix
                    .as_ref()
                    .map(|p| proc_path.starts_with(p))
                    .unwrap_or(false);
                let by_exe = exe_norm
                    .as_ref()
                    .map(|p| proc_path == *p)
                    .unwrap_or(false);
                let by_fname = exe_fname.is_some() && *exe_fname == proc_name;
                let by_known = proc_name
                    .as_deref()
                    .map(|pn| known_names.contains(&pn))
                    .unwrap_or(false);
                if by_dir || by_exe || by_fname || by_known {
                    running_ids.insert(id.clone());
                    matched_pids.insert(pid_u32);
                }
            }
        }

        let is_other_helper = proc_name
            .as_deref()
            .map(is_ignored_launcher_helper)
            .unwrap_or(false);
        if !is_other_helper {
            for (id, dir_prefix, exe_norm, known_names) in &other_targets {
                let by_dir = dir_prefix
                    .as_ref()
                    .map(|p| proc_path.starts_with(p))
                    .unwrap_or(false);
                let by_exe = exe_norm
                    .as_ref()
                    .map(|p| proc_path == *p)
                    .unwrap_or(false);
                let by_known = proc_name
                    .as_deref()
                    .map(|pn| known_names.contains(&pn))
                    .unwrap_or(false);
                if by_dir || by_exe || by_known {
                    running_ids.insert(id.clone());
                    matched_pids.insert(pid_u32);
                }
            }
        }

        for (id, norm_exe, fname) in &local_exes {
            if proc_path == *norm_exe || (fname.is_some() && *fname == proc_name) {
                running_ids.insert(id.clone());
                matched_pids.insert(pid_u32);
            }
        }
    }

    // Match .app games by their declared main executable, including processes
    // whose executable path is unavailable to sysinfo on macOS.
    #[cfg(target_os = "macos")]
    for (pid, proc_info) in sys.processes() {
        let process_name = proc_info.name().to_string_lossy().trim().to_ascii_lowercase();
        let process_path = proc_info.exe().and_then(|path| fs::canonicalize(path).ok());

        for (id, expected_name, expected_path) in &local_app_executables {
            let by_path = process_path.as_ref() == Some(expected_path);
            // Only fall back to the process name when sysinfo cannot provide a path
            // and this executable name is unique among the configured .app bundles.
            let name_is_unique = local_app_executables
                .iter()
                .filter(|(_, name, _)| name == expected_name)
                .count() == 1;
            let by_name = process_path.is_none()
                && name_is_unique
                && process_name == *expected_name;
            if by_path || by_name {
                running_ids.insert(id.clone());
                matched_pids.insert(pid.as_u32());
            }
        }
    }

    (running_ids.into_iter().collect(), matched_pids.into_iter().collect())
}

#[tauri::command]
pub fn get_running_games(app: AppHandle) -> Vec<String> {
    collect_running_games_and_pids(&app).0
}

#[tauri::command]
pub fn stop_game(
    app: AppHandle,
    id: String,
    source: String,
    exe_path: Option<String>,
) -> Result<(), String> {
    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet),
    );

    let mut target_pids: Vec<u32> = Vec::new();

    if source == "steam" {
        let steam_games = scan_steam_games();
        let dir_prefix = steam_games
            .into_iter()
            .find(|g| g.id == id)
            .and_then(|g| g.install_dir)
            .map(|dir| format!("{}\\", normalize_win_path(&dir).trim_end_matches('\\')))
            .ok_or_else(|| "Dossier d'installation Steam introuvable".to_string())?;

        for (pid, proc_info) in sys.processes() {
            let Some(exe) = proc_info.exe() else {
                continue;
            };
            let proc_path = normalize_win_path(&exe.to_string_lossy());
            if proc_path.starts_with(&dir_prefix) {
                target_pids.push(pid.as_u32());
            }
        }
    } else if source == "epic" {
        let epic_game = scan_epic_games()
            .into_iter()
            .find(|g| g.id == id)
            .ok_or_else(|| "Jeu Epic Games introuvable".to_string())?;
        let dir_prefix = epic_game
            .install_dir
            .as_ref()
            .map(|dir| format!("{}\\", normalize_win_path(dir).trim_end_matches('\\')));
        let resolved_exe = exe_path.or(epic_game.exe_path);
        let norm_exe = resolved_exe.as_ref().map(|p| normalize_win_path(p));
        let exe_fname = resolved_exe
            .as_ref()
            .and_then(|p| Path::new(p).file_name())
            .map(|n| n.to_string_lossy().to_ascii_lowercase());
        let known_names = epic_known_process_names(&epic_game.name);

        for (pid, proc_info) in sys.processes() {
            let Some(exe) = proc_info.exe() else {
                continue;
            };
            let proc_path = normalize_win_path(&exe.to_string_lossy());
            let proc_name = exe
                .file_name()
                .map(|n| n.to_string_lossy().to_ascii_lowercase());
            if proc_name
                .as_deref()
                .map(is_ignored_epic_helper_process)
                .unwrap_or(false)
            {
                continue;
            }
            let by_dir = dir_prefix
                .as_ref()
                .map(|p| proc_path.starts_with(p))
                .unwrap_or(false);
            let by_exe = norm_exe
                .as_ref()
                .map(|p| proc_path == *p)
                .unwrap_or(false);
            let by_fname = exe_fname.is_some() && exe_fname == proc_name;
            let by_known = proc_name
                .as_deref()
                .map(|pn| known_names.contains(&pn))
                .unwrap_or(false);
            if by_dir || by_exe || by_fname || by_known {
                target_pids.push(pid.as_u32());
            }
        }
    } else if crate::plugins::is_plugin_source(&source) {
        let game = crate::plugins::scan_plugin_games(&load_settings(&app).enabled_plugins)
            .into_iter()
            .find(|game| game.id == id && game.source == source)
            .ok_or_else(|| "Minecraft launcher instance not found.".to_string())?;
        let snapshot = ProcSnapshot::capture();
        target_pids.extend(crate::plugins::plugin_game_pids(&game, &snapshot));
    } else if is_external_launcher_source(&source) {
        let target_game = scan_other_launcher_games()
            .into_iter()
            .find(|g| g.id == id)
            .ok_or_else(|| "Jeu introuvable".to_string())?;
        let dir_prefix = target_game
            .install_dir
            .as_ref()
            .map(|dir| format!("{}\\", normalize_win_path(dir).trim_end_matches('\\')));
        let known_names = known_external_process_names(&target_game.id, &target_game.name);
        let exe_norm = if target_game.source == "riot" || target_game.source == "battlenet" {
            None
        } else {
            exe_path
                .or(target_game.exe_path)
                .map(|p| normalize_win_path(&p))
        };

        for (pid, proc_info) in sys.processes() {
            let Some(exe) = proc_info.exe() else {
                continue;
            };
            let proc_path = normalize_win_path(&exe.to_string_lossy());
            let proc_name = exe
                .file_name()
                .map(|n| n.to_string_lossy().to_ascii_lowercase());
            if proc_name
                .as_deref()
                .map(is_ignored_launcher_helper)
                .unwrap_or(false)
            {
                continue;
            }
            let by_dir = dir_prefix
                .as_ref()
                .map(|p| proc_path.starts_with(p))
                .unwrap_or(false);
            let by_exe = exe_norm
                .as_ref()
                .map(|p| proc_path == *p)
                .unwrap_or(false);
            let by_known = proc_name
                .as_deref()
                .map(|pn| known_names.contains(&pn))
                .unwrap_or(false);
            if by_dir || by_exe || by_known {
                target_pids.push(pid.as_u32());
            }
        }
    } else {
        let settings = load_settings(&app);
        let resolved_exe = exe_path.or_else(|| {
            settings
                .custom_games
                .iter()
                .find(|g| g.id == id)
                .map(|g| g.exe_path.clone())
        });
        let path_str = resolved_exe.ok_or_else(|| "Chemin du jeu introuvable".to_string())?;
        let norm_exe = normalize_win_path(&path_str);
        let fname = Path::new(&path_str)
            .file_name()
            .map(|n| n.to_string_lossy().to_ascii_lowercase());
        #[cfg(target_os = "macos")]
        let app_executable = settings.custom_games.iter()
            .find(|game| game.id == id)
            .and_then(|game| game.process_path.as_deref())
            .and_then(|path| fs::canonicalize(path).ok())
            .map(|path| {
                let name = path.file_name()
                    .map(|value| value.to_string_lossy().to_ascii_lowercase())
                    .unwrap_or_default();
                (name, path)
            })
            .or_else(|| {
                Path::new(&path_str)
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .filter(|ext| ext.eq_ignore_ascii_case("app"))
                    .and_then(|_| macos_app_executable(Path::new(&path_str)))
            });
        #[cfg(target_os = "macos")]
        let app_executable_name_is_unique = app_executable
            .as_ref()
            .map(|(expected_name, _)| {
                settings.custom_games.iter()
                    .filter_map(|game| game.process_path.as_deref())
                    .filter_map(|path| Path::new(path).file_name())
                    .filter(|name| name.to_string_lossy().eq_ignore_ascii_case(expected_name))
                    .count() == 1
            })
            .unwrap_or(false);

        for (pid, proc_info) in sys.processes() {
            let process_executable = proc_info.exe();
            let process_path = process_executable
                .map(|exe| normalize_win_path(&exe.to_string_lossy()));
            #[cfg(target_os = "macos")]
            let process_name = proc_info.name().to_string_lossy().trim().to_ascii_lowercase();
            // Derive the basename before path normalization: on macOS, backslashes
            // are not native separators and Path::file_name would otherwise fail.
            let process_file_name = process_executable
                .and_then(|exe| exe.file_name())
                .map(|name| name.to_string_lossy().to_ascii_lowercase());
            let by_executable = process_path.as_deref() == Some(norm_exe.as_str())
                || (fname.is_some() && fname == process_file_name);
            #[cfg(target_os = "macos")]
            let by_app_executable = app_executable
                .as_ref()
                .map(|(expected_name, expected_path)| {
                    let canonical_process_path = process_executable
                        .and_then(|path| fs::canonicalize(path).ok());
                    let by_path = canonical_process_path.as_ref() == Some(expected_path);
                    let by_name = canonical_process_path.is_none()
                        && app_executable_name_is_unique
                        && process_name == *expected_name;
                    by_path || by_name
                })
                .unwrap_or(false);
            #[cfg(not(target_os = "macos"))]
            let by_app_executable = false;

            if by_executable || by_app_executable {
                target_pids.push(pid.as_u32());
            }
        }
    }

    if target_pids.is_empty() {
        return Err("Aucun processus actif détecté pour ce jeu".to_string());
    }

    let mut killed_any = false;
    for pid in target_pids {
        #[cfg(target_os = "windows")]
        let killed_via_taskkill = {
            let mut cmd = Command::new("taskkill");
            cmd.args(["/PID", &pid.to_string(), "/T", "/F"]);
            crate::platform::no_window(&mut cmd);
            matches!(cmd.status(), Ok(s) if s.success())
        };
        #[cfg(not(target_os = "windows"))]
        let killed_via_taskkill = false;

        if killed_via_taskkill {
            killed_any = true;
        } else if let Some(p) = sys.process(sysinfo::Pid::from_u32(pid)) {
            if p.kill() {
                killed_any = true;
            }
        }
    }

    if killed_any {
        Ok(())
    } else {
        Err("Impossible d'arrêter le processus du jeu".to_string())
    }
}

fn sanitize_fps_overlay_layout(layout: Vec<Vec<String>>) -> Vec<Vec<String>> {
    const ALLOWED_MODULES: &[&str] = &[
        "current_fps", "average_fps", "one_percent_low", "one_tenth_percent_low",
        "min_fps", "max_fps", "average_frame_time", "p99_frame_time", "frame_time_range",
        "frame_time_buckets", "frame_samples", "capture_phase", "capture_preset",
        "capture_duration", "capture_started_at", "game_name", "game_id",
        "process_name", "process_id", "comparison_id", "capture_id", "target_duration",
        "warmup_duration", "frame_time_samples", "cpu_model", "cpu_usage",
        "cpu_frequency", "cpu_temperature", "ram_usage", "ram_total", "gpu_name",
        "gpu_driver", "gpu_provider", "gpu_usage", "gpu_temperature", "gpu_power",
        "gpu_core_clock", "gpu_memory_clock", "gpu_vram", "gpu_fan", "gpu_samples",
        "hardware_samples", "telemetry_providers", "os", "os_build", "resolution",
        "motherboard", "battery",
    ];

    layout
        .into_iter()
        .take(8)
        .filter_map(|row| {
            let modules: Vec<String> = row
                .into_iter()
                .take(8)
                .filter_map(|module| {
                    let id = module.trim().to_string();
                    ALLOWED_MODULES.contains(&id.as_str()).then_some(id)
                })
                .collect();
            (!modules.is_empty()).then_some(modules)
        })
        .collect()
}

#[tauri::command]
pub fn update_preferences(
    app: AppHandle,
    preferences: PreferencesPayload,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.accent_palette = preferences.accent_palette;
    settings.show_friends = preferences.show_friends;
    settings.show_favorites_bar = preferences.show_favorites_bar;
    settings.show_profile_pill = preferences.show_profile_pill;
    settings.show_hero_teaser = preferences.show_hero_teaser;
    settings.right_list_count = preferences.right_list_count.clamp(4, 16);
    settings.glass_intensity = preferences.glass_intensity;
    settings.hero_vignette = preferences.hero_vignette;
    settings.hero_shuffle_images = preferences.hero_shuffle_images;
    settings.reduced_motion = preferences.reduced_motion;
    settings.default_sort = preferences.default_sort;
    settings.hide_unplayed_quick = preferences.hide_unplayed_quick;
    settings.minimize_on_launch = preferences.minimize_on_launch;
    settings.fps_overlay_auto_game = preferences.fps_overlay_auto_game;
    settings.fps_overlay_show_on_game_launch = preferences.fps_overlay_show_on_game_launch;
    settings.fps_overlay_background_opacity = preferences.fps_overlay_background_opacity.clamp(0.10, 1.0);
    settings.fps_overlay_text_opacity = preferences.fps_overlay_text_opacity.clamp(0.10, 1.0);
    settings.fps_overlay_layout = sanitize_fps_overlay_layout(preferences.fps_overlay_layout);
    settings.process_poll_secs = preferences.process_poll_secs.clamp(2, 15);
    settings.language = match preferences.language.trim().to_ascii_lowercase().as_str() {
        "en" | "es" | "de" | "fr" | "pl" => preferences.language.trim().to_ascii_lowercase(),
        _ => "fr".to_string(),
    };
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn set_game_fps_overlay_preferences(
    app: AppHandle,
    game_id: String,
    preferences: FpsOverlayGamePreferences,
) -> Result<AppSettings, String> {
    let game_id = game_id.trim().to_string();
    if game_id.is_empty() {
        return Err("Identifiant de jeu invalide".to_string());
    }
    let mut settings = load_settings(&app);
    settings.fps_overlay_game_overrides.insert(
        game_id,
        FpsOverlayGamePreferences {
            fps_overlay_auto_game: preferences.fps_overlay_auto_game,
            fps_overlay_show_on_game_launch: preferences.fps_overlay_show_on_game_launch,
            fps_overlay_background_opacity: preferences.fps_overlay_background_opacity.clamp(0.10, 1.0),
            fps_overlay_text_opacity: preferences.fps_overlay_text_opacity.clamp(0.10, 1.0),
            fps_overlay_layout: sanitize_fps_overlay_layout(preferences.fps_overlay_layout),
        },
    );
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn reset_game_fps_overlay_preferences(
    app: AppHandle,
    game_id: String,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.fps_overlay_game_overrides.remove(game_id.trim());
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[derive(Debug, Clone, serde::Deserialize)]
pub struct CloudSyncSettingsPayload {
    pub sync_mode: String,
    pub supabase_url: String,
    pub supabase_anon_key: String,
    pub device_name: String,
}

#[tauri::command]
pub fn update_cloud_sync_settings(
    app: AppHandle,
    config: CloudSyncSettingsPayload,
) -> Result<AppSettings, String> {
    let mode = config.sync_mode.trim();
    if !matches!(mode, "local" | "custom") {
        return Err("Mode de synchronisation invalide".to_string());
    }

    let url = config.supabase_url.trim().trim_end_matches('/').to_string();
    let key = config.supabase_anon_key.trim().to_string();
    if mode == "custom" {
        let parsed = reqwest::Url::parse(&url)
            .map_err(|_| "URL Supabase invalide".to_string())?;
        if parsed.scheme() != "https"
            && parsed.host_str() != Some("localhost")
            && parsed.host_str() != Some("127.0.0.1")
        {
            return Err("Utilisez une URL HTTPS (sauf pour un serveur local)".to_string());
        }
        if key.is_empty() || key.len() > 4096 {
            return Err("La clé publique Supabase est requise".to_string());
        }
    }

    if config.device_name.trim().is_empty() || config.device_name.trim().len() > 80 {
        return Err("Le nom de cet appareil doit contenir entre 1 et 80 caractères".to_string());
    }

    let mut settings = load_settings(&app);
    settings.sync_mode = mode.to_string();
    settings.supabase_url = url;
    settings.supabase_anon_key = key;
    settings.device_name = config.device_name.trim().to_string();
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn update_steam_api_key(app: AppHandle, api_key: String) -> Result<AppSettings, String> {
    let key = api_key.trim();
    if key.len() > 256 {
        return Err("La clé API Steam est trop longue".to_string());
    }
    let mut settings = load_settings(&app);
    settings.steam_api_key = key.to_string();
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub async fn test_supabase_connection(url: String, anon_key: String) -> Result<String, String> {
    let base = url.trim().trim_end_matches('/');
    let parsed = reqwest::Url::parse(base).map_err(|_| "URL Supabase invalide".to_string())?;
    if parsed.scheme() != "https"
        && parsed.host_str() != Some("localhost")
        && parsed.host_str() != Some("127.0.0.1")
    {
        return Err("L'URL doit utiliser HTTPS".to_string());
    }
    if anon_key.trim().is_empty() {
        return Err("La clé publique est vide".to_string());
    }

    let response = reqwest::Client::new()
        .get(format!("{base}/auth/v1/settings"))
        .header("apikey", anon_key.trim())
        .send()
        .await
        .map_err(|e| format!("Connexion impossible : {e}"))?;
    if response.status().is_success() {
        Ok("Connexion au serveur Supabase réussie".to_string())
    } else {
        Err(format!("Supabase a répondu avec le statut HTTP {}", response.status()))
    }
}

#[tauri::command]
pub fn update_profile_customization(
    app: AppHandle,
    profile: ProfileCustomization,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    let clean_mode = match profile.status_mode.trim() {
        "online" | "busy" | "away" | "offline" => profile.status_mode.trim().to_string(),
        _ => "auto".to_string(),
    };
    let clean_ring = match profile.accent_ring.trim() {
        "white" | "emerald" | "sky" | "amber" | "violet" => profile.accent_ring.trim().to_string(),
        _ => "none".to_string(),
    };
    settings.profile_custom = ProfileCustomization {
        display_name: profile.display_name.trim().to_string(),
        avatar_path: profile.avatar_path.trim().to_string(),
        banner_path: profile.banner_path.trim().to_string(),
        status_mode: clean_mode,
        status_text: profile.status_text.trim().to_string(),
        accent_ring: clean_ring,
    };
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn reset_custom_heroes(app: AppHandle) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.custom_heroes.clear();
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn open_app_data_folder(app: AppHandle) -> Result<(), String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Dossier introuvable: {e}"))?;
    let _ = fs::create_dir_all(&dir);
    crate::platform::open_folder(&dir)
}

#[tauri::command]
pub fn uninstall_app(app: AppHandle) -> Result<(), String> {
    capture::stop_replay_buffer_process();
    discord_rpc::disconnect_discord_rpc();
    let _ = optimizer::restore_after_game();

    #[cfg(target_os = "windows")]
    {
        // The installed uninstaller is looked up first and decides what happens to the data
        // (the user can cancel it); only the fallback below erases the data folder itself.
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_string_lossy().to_ascii_lowercase().replace('/', "\\")))
            .unwrap_or_default();
        let uninstall_roots = [
            (winreg::enums::HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg::enums::HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
        ];
        for (hive, subkey) in uninstall_roots {
            if let Ok(root) = winreg::RegKey::predef(hive).open_subkey(subkey) {
                for key_name in root.enum_keys().flatten() {
                    if let Ok(entry) = root.open_subkey(&key_name) {
                        let display_name: String = entry.get_value("DisplayName").unwrap_or_default();
                        let uninstall_cmd: String =
                            entry.get_value("UninstallString").unwrap_or_default();
                        let install_location: String =
                            entry.get_value("InstallLocation").unwrap_or_default();
                        let by_name = ["Kami Launcher", "Game Launcher", "game-launcher", "Kuro", "steam-launcher"]
                            .iter()
                            .any(|name| display_name.eq_ignore_ascii_case(name));
                        // Also match the install that this very executable runs from.
                        let by_location = !exe_dir.is_empty()
                            && (install_location.trim().trim_end_matches('\\').to_ascii_lowercase() == exe_dir
                                || uninstall_cmd.to_ascii_lowercase().contains(&format!("{exe_dir}\\")));
                        if by_name || by_location {
                            if !uninstall_cmd.trim().is_empty() {
                                use std::os::windows::process::CommandExt;
                                let mut cmd = Command::new("cmd");
                                cmd.raw_arg(format!("/C start \"\" {}", uninstall_cmd.trim()));
                                crate::platform::no_window(&mut cmd);
                                let _ = cmd.spawn();
                                app.exit(0);
                                return Ok(());
                            }
                        }
                    }
                }
            }
        }

        if let Ok(dir) = app.path().app_data_dir() {
            let _ = fs::remove_dir_all(&dir);
        }
        if let Ok(exe_path) = std::env::current_exe() {
            let exe_str = exe_path.to_string_lossy().replace('"', "");
            let script = format!("timeout /t 2 /nobreak >nul & del /f /q \"{exe_str}\"");
            let mut cmd = Command::new("cmd");
            cmd.args(["/C", &script]);
            crate::platform::no_window(&mut cmd);
            let _ = cmd.spawn();
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(dir) = app.path().app_data_dir() {
            let _ = fs::remove_dir_all(&dir);
        }
        if let Ok(exe_path) = std::env::current_exe() {
            #[cfg(target_os = "macos")]
            {
                // Remove legacy Kuro.app bundle if running from *.app/Contents/MacOS/*
                if let Some(app_bundle) = exe_path
                    .parent()
                    .and_then(|p| p.parent())
                    .and_then(|p| p.parent())
                    .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("app"))
                {
                    let _ = fs::remove_dir_all(app_bundle);
                } else {
                    let _ = fs::remove_file(exe_path);
                }
            }
            #[cfg(not(target_os = "macos"))]
            {
                let _ = fs::remove_file(exe_path);
            }
        }
    }

    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> AppSettings {
    load_settings(&app)
}

#[tauri::command]
pub fn save_settings(
    app: AppHandle,
    steam_api_key: String,
    steam_id: String,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.steam_api_key = steam_api_key.trim().to_string();
    settings.steam_id = steam_id.trim().to_string();
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn set_game_visibility(app: AppHandle, game_id: String, hide_library: bool, hide_stats: bool) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    if hide_library { if !settings.hidden_game_ids.contains(&game_id) { settings.hidden_game_ids.push(game_id.clone()); } } else { settings.hidden_game_ids.retain(|id| id != &game_id); }
    if hide_stats { if !settings.stats_excluded_game_ids.contains(&game_id) { settings.stats_excluded_game_ids.push(game_id.clone()); } } else { settings.stats_excluded_game_ids.retain(|id| id != &game_id); }
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn set_favorite_order(app: AppHandle, favorite_ids: Vec<String>) -> Result<Vec<String>, String> {
    let mut settings = load_settings(&app);
    let current: std::collections::HashSet<String> = settings.favorites.iter().cloned().collect();
    let mut seen = std::collections::HashSet::new();
    let mut ordered: Vec<String> = favorite_ids
        .into_iter()
        .filter(|id| current.contains(id) && seen.insert(id.clone()))
        .collect();
    for id in &settings.favorites {
        if seen.insert(id.clone()) {
            ordered.push(id.clone());
        }
    }
    settings.favorites = ordered;
    save_settings_to_disk(&app, &settings)?;
    Ok(settings.favorites)
}

#[cfg(test)]
mod custom_collection_tests {
    use super::{normalize_custom_collections, GameCollection};

    #[test]
    fn trims_names_and_deduplicates_collection_and_game_ids() {
        let collections = normalize_custom_collections(vec![
            GameCollection {
                id: "  favourites  ".to_string(),
                name: "  Mes favoris  ".to_string(),
                game_ids: vec![
                    "game-a".to_string(),
                    " game-a ".to_string(),
                    "game-b".to_string(),
                    "".to_string(),
                ],
            },
            GameCollection {
                id: "favourites".to_string(),
                name: "Duplicate".to_string(),
                game_ids: vec![],
            },
            GameCollection {
                id: "empty-name".to_string(),
                name: "   ".to_string(),
                game_ids: vec![],
            },
        ]);

        assert_eq!(collections.len(), 1);
        assert_eq!(collections[0].id, "favourites");
        assert_eq!(collections[0].name, "Mes favoris");
        assert_eq!(collections[0].game_ids, vec!["game-a", "game-b"]);
    }

    #[test]
    fn limits_collection_names_to_sixty_four_characters() {
        let collections = normalize_custom_collections(vec![GameCollection {
            id: "long-name".to_string(),
            name: "x".repeat(80),
            game_ids: vec![],
        }]);

        assert_eq!(collections[0].name.chars().count(), 64);
    }
}

fn normalize_custom_collections(collections: Vec<GameCollection>) -> Vec<GameCollection> {
    let mut seen_collection_ids = HashSet::new();
    collections
        .into_iter()
        .filter_map(|mut collection| {
            let id = collection.id.trim().to_string();
            let name: String = collection.name.trim().chars().take(64).collect();
            if id.is_empty() || name.is_empty() || !seen_collection_ids.insert(id.clone()) {
                return None;
            }
            collection.id = id;
            collection.name = name;
            let mut seen_game_ids = HashSet::new();
            collection.game_ids = collection.game_ids.into_iter().filter_map(|game_id| {
                let game_id = game_id.trim().to_string();
                if game_id.is_empty() || !seen_game_ids.insert(game_id.clone()) { None } else { Some(game_id) }
            }).collect();
            Some(collection)
        })
        .collect()
}

#[tauri::command]
pub fn set_custom_collections(app: AppHandle, collections: Vec<GameCollection>) -> Result<Vec<GameCollection>, String> {
    let mut settings = load_settings(&app);
    let normalized = normalize_custom_collections(collections);
    settings.custom_collections = normalized.clone();
    save_settings_to_disk(&app, &settings)?;
    Ok(normalized)
}

#[tauri::command]
pub fn toggle_favorite(app: AppHandle, game_id: String) -> Result<Vec<String>, String> {
    let mut settings = load_settings(&app);
    if let Some(pos) = settings.favorites.iter().position(|id| id == &game_id) {
        settings.favorites.remove(pos);
        settings.tray_pinned_favorites.retain(|pinned_id| pinned_id != &game_id);
    } else {
        settings.favorites.push(game_id);
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(settings.favorites)
}

#[tauri::command]
pub fn add_custom_game(
    app: AppHandle,
    name: String,
    exe_path: String,
    hero_url: Option<String>,
    cover_url: Option<String>,
    igdb_metadata: Option<crate::igdb::IgdbGame>,
    logo_url: Option<String>,
    install_dir: Option<String>,
) -> Result<CustomGame, String> {
    let clean_name = name.trim().to_string();
    let clean_exe = exe_path.trim().to_string();
    if clean_name.is_empty() || clean_exe.is_empty() {
        return Err("Le nom et le chemin du jeu sont requis".to_string());
    }
    if !Path::new(&clean_exe).exists() {
        return Err("Le fichier ou dossier du jeu sélectionné n'existe pas".to_string());
    }

    #[cfg(target_os = "macos")]
    let (clean_exe, process_path) = resolve_custom_game_import_path(&clean_exe)?;
    #[cfg(not(target_os = "macos"))]
    let process_path: Option<String> = None;

    let id = format!("local_{}", now_unix());
    let custom = CustomGame {
        id,
        name: clean_name,
        exe_path: clean_exe,
        install_dir: install_dir.map(|value| value.trim().to_string()).filter(|value| !value.is_empty()),
        process_path,
        logo_url: logo_url.map(|value| value.trim().to_string()).filter(|value| !value.is_empty()),
        hero_url: hero_url.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
            .or_else(|| igdb_metadata.as_ref().and_then(|metadata| metadata.artwork_urls.first().cloned())),
        cover_url: cover_url.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
            .or_else(|| igdb_metadata.as_ref().and_then(|metadata| metadata.cover_url.clone())),
        last_played: 0,
        playtime_minutes: 0,
        launch_args: None,
        working_dir: None,
        igdb_id: igdb_metadata.as_ref().map(|metadata| metadata.id),
        igdb_summary: igdb_metadata.as_ref().and_then(|metadata| metadata.summary.clone()),
        igdb_first_release_date: igdb_metadata.as_ref().and_then(|metadata| metadata.first_release_date),
        igdb_genres: igdb_metadata.as_ref().map(|metadata| metadata.genres.clone()).unwrap_or_default(),
        igdb_platforms: igdb_metadata.as_ref().map(|metadata| metadata.platforms.clone()).unwrap_or_default(),
        igdb_developers: igdb_metadata.as_ref().map(|metadata| metadata.developers.clone()).unwrap_or_default(),
        igdb_publishers: igdb_metadata.as_ref().map(|metadata| metadata.publishers.clone()).unwrap_or_default(),
        igdb_url: igdb_metadata.as_ref().and_then(|metadata| metadata.url.clone()),
    };

    let mut settings = load_settings(&app);
    settings.custom_games.push(custom.clone());
    save_settings_to_disk(&app, &settings)?;
    Ok(custom)
}

/// Edits a custom game in place (same id, so playtime, favourites and settings keyed on it are kept).
#[tauri::command]
pub fn update_custom_game(
    app: AppHandle,
    game_id: String,
    name: String,
    exe_path: String,
    hero_url: Option<String>,
    cover_url: Option<String>,
    igdb_metadata: Option<crate::igdb::IgdbGame>,
    logo_url: Option<String>,
    install_dir: Option<String>,
) -> Result<CustomGame, String> {
    let clean_name = name.trim().to_string();
    let clean_exe = exe_path.trim().to_string();
    if clean_name.is_empty() || clean_exe.is_empty() {
        return Err("Le nom et le chemin du jeu sont requis".to_string());
    }
    if !Path::new(&clean_exe).exists() {
        return Err("Le fichier ou dossier du jeu sélectionné n'existe pas".to_string());
    }

    #[cfg(target_os = "macos")]
    let (clean_exe, process_path) = resolve_custom_game_import_path(&clean_exe)?;
    #[cfg(not(target_os = "macos"))]
    let process_path: Option<String> = None;

    let clean = |value: Option<String>| value.map(|v| v.trim().to_string()).filter(|v| !v.is_empty());

    let mut settings = load_settings(&app);
    let game = settings
        .custom_games
        .iter_mut()
        .find(|g| g.id == game_id)
        .ok_or_else(|| "Jeu introuvable".to_string())?;

    game.name = clean_name;
    game.exe_path = clean_exe;
    game.install_dir = clean(install_dir);
    game.process_path = process_path;
    game.logo_url = clean(logo_url);
    game.hero_url = clean(hero_url);
    game.cover_url = clean(cover_url);
    if let Some(metadata) = igdb_metadata.as_ref() {
        game.igdb_id = Some(metadata.id);
        game.igdb_summary = metadata.summary.clone();
        game.igdb_first_release_date = metadata.first_release_date;
        game.igdb_genres = metadata.genres.clone();
        game.igdb_platforms = metadata.platforms.clone();
        game.igdb_developers = metadata.developers.clone();
        game.igdb_publishers = metadata.publishers.clone();
        game.igdb_url = metadata.url.clone();
    }
    let updated = game.clone();
    save_settings_to_disk(&app, &settings)?;
    Ok(updated)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlayniteExportPayload { schema_version: u32, source: String, games: Vec<PlayniteExportGame> }

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlayniteExportGame {
    id: String, name: String, is_custom_game: bool, executable_path: String,
    #[serde(default)] arguments: Option<String>,
    #[serde(default)] working_directory: Option<String>,
    #[serde(default)] cover_path: Option<String>,
    #[serde(default)] background_path: Option<String>,
    #[serde(default)] playtime_seconds: u64,
    #[serde(default)] last_activity: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct PlayniteImportResult {
    pub imported: usize, pub enriched: usize, pub skipped_duplicates: usize,
    pub skipped_invalid: usize, pub already_completed: bool,
}

fn normalized_import_path(value: &str) -> String {
    let trimmed = value.trim();
    #[cfg(target_os = "macos")]
    let normalized = fs::canonicalize(trimmed)
        .map(|path| path.to_string_lossy().into_owned())
        .unwrap_or_else(|_| trimmed.to_string());
    #[cfg(not(target_os = "macos"))]
    let normalized = trimmed.to_string();

    normalized.replace('\\', "/").to_ascii_lowercase()
}

// When a Playnite entry matches a manually-created local custom game, migrate
// its references to Playnite's stable UUID-derived ID so other PCs deduplicate it.
fn migrate_custom_game_id_references(
    settings: &mut crate::models::AppSettings,
    old_id: &str,
    new_id: &str,
) {
    if old_id == new_id { return; }

    for favorite in &mut settings.favorites {
        if favorite == old_id { *favorite = new_id.to_string(); }
    }
    let mut seen = HashSet::new();
    settings.favorites.retain(|favorite| seen.insert(favorite.clone()));

    if let Some(old_count) = settings.activity_log.remove(old_id) {
        let current = settings.activity_log.entry(new_id.to_string()).or_insert(0);
        *current = current.saturating_add(old_count);
    }
    if let Some(old_last) = settings.game_last_played.remove(old_id) {
        let current = settings.game_last_played.entry(new_id.to_string()).or_insert(0);
        *current = (*current).max(old_last);
    }
    if let Some(old_days) = settings.game_daily_playtime.remove(old_id) {
        let target = settings.game_daily_playtime.entry(new_id.to_string()).or_default();
        for (date, minutes) in old_days {
            let current = target.entry(date).or_insert(0);
            *current = current.saturating_add(minutes);
        }
    }

    for session in settings.tracked_sessions.iter_mut().chain(settings.synced_sessions.iter_mut()) {
        if session.game_id == old_id { session.game_id = new_id.to_string(); }
    }

    if let Some(value) = settings.custom_heroes.remove(old_id) {
        settings.custom_heroes.entry(new_id.to_string()).or_insert(value);
    }
    if let Some(value) = settings.custom_covers.remove(old_id) {
        settings.custom_covers.entry(new_id.to_string()).or_insert(value);
    }
    if let Some(value) = settings.custom_logos.remove(old_id) {
        settings.custom_logos.entry(new_id.to_string()).or_insert(value);
    }
    if let Some(value) = settings.custom_icons.remove(old_id) {
        settings.custom_icons.entry(new_id.to_string()).or_insert(value);
    }
    if let Some(value) = settings.playtime_offsets.remove(old_id) {
        settings.playtime_offsets.entry(new_id.to_string()).or_insert(value);
    }
    if let Some(value) = settings.game_boost_profiles.remove(old_id) {
        settings.game_boost_profiles.entry(new_id.to_string()).or_insert(value);
    }
    if let Some(value) = settings.game_launch_args.remove(old_id) {
        settings.game_launch_args.entry(new_id.to_string()).or_insert(value);
    }
}

fn copy_playnite_art(value: Option<String>, import_dir: &Path, app_data_dir: &Path, game_id: &str, kind: &str) -> Option<String> {
    let value = value?.trim().to_string();
    if value.is_empty() { return None; }
    if value.starts_with("https://") || value.starts_with("http://") { return Some(value); }
    let source = PathBuf::from(&value);
    let source = if source.is_absolute() { source } else { import_dir.join(source) };
    if !source.is_file() { return None; }
    let extension = source.extension().and_then(|v| v.to_str()).unwrap_or("img");
    let safe_id: String = game_id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').take(64).collect();
    let target_dir = app_data_dir.join("playnite-import-media");
    fs::create_dir_all(&target_dir).ok()?;
    let target = target_dir.join(format!("{safe_id}_{kind}.{extension}"));
    fs::copy(&source, &target).ok()?;
    Some(target.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn import_playnite_custom_games(app: AppHandle, file_path: String) -> Result<PlayniteImportResult, String> {
    let mut settings = load_settings(&app);
    if settings.playnite_import_completed {
        return Ok(PlayniteImportResult { imported: 0, enriched: 0, skipped_duplicates: 0, skipped_invalid: 0, already_completed: true });
    }
    let json_path = PathBuf::from(file_path.trim());
    if !json_path.is_file() { return Err("Fichier d'export Playnite introuvable.".to_string()); }
    let size = fs::metadata(&json_path).map_err(|e| e.to_string())?.len();
    if size > 50 * 1024 * 1024 { return Err("Le fichier d'export dépasse la limite de 50 Mo.".to_string()); }
    let raw = fs::read_to_string(&json_path).map_err(|e| format!("Impossible de lire l'export Playnite: {e}"))?;
    let payload: PlayniteExportPayload = serde_json::from_str(&raw).map_err(|e| format!("Export Playnite invalide: {e}"))?;
    if payload.schema_version != 1 || payload.source != "playnite" { return Err("Format d'export Playnite non pris en charge.".to_string()); }
    if payload.games.len() > 20_000 { return Err("L'export contient trop d'entrées (maximum 20 000).".to_string()); }

    let import_dir = json_path.parent().unwrap_or_else(|| Path::new("."));
    let app_data_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    // Only custom_games are eligible for in-place enrichment. The visible library
    // also contains automatically discovered Steam/storefront entries; those must
    // not cause a Playnite custom game to be silently discarded.
    let mut known_paths: HashSet<String> = settings.custom_games.iter()
        .map(|g| normalized_import_path(&g.exe_path))
        .collect();
    let mut known_titles: HashSet<String> = settings.custom_games.iter()
        .map(|g| normalize_game_title(&g.name))
        .filter(|s| !s.is_empty())
        .collect();
    let discovered_library = get_games(app.clone()).await?;
    let mut result = PlayniteImportResult { imported: 0, enriched: 0, skipped_duplicates: 0, skipped_invalid: 0, already_completed: false };

    for game in payload.games {
        if !game.is_custom_game || game.name.trim().is_empty() || game.executable_path.trim().is_empty() {
            result.skipped_invalid += 1;
            continue;
        }

        // Playnite exports paths from the source computer. A path can legitimately
        // be absent on this computer (different drive letter or install location).
        // Prefer a same-title local executable/bundle discovered here when possible.
        let raw_exe_path = game.executable_path.trim().to_string();
        let title_key = normalize_game_title(&game.name);
        let matching_discovered = discovered_library.iter().find(|candidate| {
            candidate.source != "playnite"
                && normalize_game_title(&candidate.name) == title_key
                && candidate.exe_path.as_deref().map(|path| Path::new(path).exists()).unwrap_or(false)
        });
        let resolved_exe = if Path::new(&raw_exe_path).exists() {
            raw_exe_path.clone()
        } else if let Some(candidate_path) = matching_discovered.and_then(|candidate| candidate.exe_path.clone()) {
            candidate_path
        } else {
            result.skipped_invalid += 1;
            continue;
        };

        #[cfg(target_os = "macos")]
        let (exe_path, process_path) = match resolve_custom_game_import_path(&resolved_exe) {
            Ok(paths) => paths,
            Err(_) => {
                result.skipped_invalid += 1;
                continue;
            }
        };
        #[cfg(not(target_os = "macos"))]
        let (exe_path, process_path) = (resolved_exe, None);

        let path_key = normalized_import_path(&exe_path);
        let suffix = game.id.trim().replace('-', "");
        let id = format!("playnite_{}", if suffix.is_empty() { now_unix().to_string() } else { suffix });

        // A matching custom game is enriched and promoted to Playnite's stable ID.
        // An automatically discovered game is copied into custom_games so the imported
        // Playnite entry becomes independently launchable/manageable as a local game.
        let existing_custom_index = settings.custom_games.iter().position(|g| g.id == id)
            .or_else(|| settings.custom_games.iter().position(|g| normalized_import_path(&g.exe_path) == path_key))
            .or_else(|| {
                (!title_key.is_empty()).then(|| settings.custom_games.iter().position(|g|
                    normalize_game_title(&g.name) == title_key
                )).flatten()
            });

        let background = copy_playnite_art(game.background_path, import_dir, &app_data_dir, &id, "background");
        let cover = copy_playnite_art(game.cover_path, import_dir, &app_data_dir, &id, "cover");
        let launch_args = game.arguments.clone().filter(|v| !v.trim().is_empty());
        let working_dir = game.working_directory.clone().filter(|v| !v.trim().is_empty());
        let last_played = game.last_activity.as_deref()
            .and_then(|v| chrono::DateTime::parse_from_rfc3339(v).ok())
            .map(|v| v.timestamp().max(0) as u64)
            .unwrap_or(0);
        let minutes = game.playtime_seconds / 60;

        if let Some(index) = existing_custom_index {
            let old_id = settings.custom_games[index].id.clone();
            if old_id != id {
                migrate_custom_game_id_references(&mut settings, &old_id, &id);
                settings.custom_games[index].id = id.clone();
            }
            let existing = &mut settings.custom_games[index];
            let mut changed = old_id != id;
            if existing.exe_path != exe_path {
                existing.exe_path = exe_path.clone();
                changed = true;
            }
            if existing.process_path != process_path {
                existing.process_path = process_path.clone();
                changed = true;
            }
            if existing.install_dir.is_none() {
                existing.install_dir = infer_custom_game_install_dir(&exe_path);
                changed |= existing.install_dir.is_some();
            }
            if existing.hero_url.as_deref().unwrap_or("").is_empty() && background.is_some() {
                existing.hero_url = background;
                changed = true;
            }
            if existing.cover_url.as_deref().unwrap_or("").is_empty() && cover.is_some() {
                existing.cover_url = cover;
                changed = true;
            }
            if minutes > existing.playtime_minutes {
                existing.playtime_minutes = minutes;
                changed = true;
            }
            if last_played > existing.last_played {
                existing.last_played = last_played;
                changed = true;
            }
            if existing.launch_args.as_deref().unwrap_or("").is_empty() && launch_args.is_some() {
                existing.launch_args = launch_args.clone();
                changed = true;
            }
            if existing.working_dir.as_deref().unwrap_or("").is_empty() && working_dir.is_some() {
                existing.working_dir = working_dir.clone();
                changed = true;
            }
            if let Some(args) = launch_args.clone() {
                settings.game_launch_args.entry(id.clone()).or_insert(args);
            }
            if changed { result.enriched += 1; } else { result.skipped_duplicates += 1; }
        } else {
            if let Some(args) = launch_args.clone() {
                settings.game_launch_args.insert(id.clone(), args);
            }
            let install_dir = working_dir.clone().or_else(|| infer_custom_game_install_dir(&exe_path));
            settings.custom_games.push(CustomGame {
                id: id.clone(),
                name: game.name.trim().to_string(),
                exe_path: exe_path.clone(),
                process_path,
                install_dir,
                logo_url: None,
                hero_url: background,
                cover_url: cover,
                last_played,
                playtime_minutes: minutes,
                launch_args,
                working_dir,
                igdb_id: None,
                igdb_summary: None,
                igdb_first_release_date: None,
                igdb_genres: Vec::new(),
                igdb_platforms: Vec::new(),
                igdb_developers: Vec::new(),
                igdb_publishers: Vec::new(),
                igdb_url: None,
            });
            result.imported += 1;
        }
        known_paths.insert(path_key);
        if !title_key.is_empty() { known_titles.insert(title_key); }
    }
    // Keep the one-time action available if some entries could not be imported (for example,
    // because their executable path no longer exists on this machine).
    settings.playnite_import_completed = result.skipped_invalid == 0;
    save_settings_to_disk(&app, &settings)?;
    Ok(result)
}

#[tauri::command]
pub fn set_game_discord_rpc_mode(app: AppHandle, game_id: String, mode: String) -> Result<(), String> {
    let clean_id = game_id.trim();
    if clean_id.is_empty() { return Err("Identifiant de jeu requis.".to_string()); }
    let clean_mode = mode.trim().to_ascii_lowercase();
    if !matches!(clean_mode.as_str(), "native" | "kami" | "custom") {
        return Err("Mode Discord RPC invalide.".to_string());
    }
    let mut settings = load_settings(&app);
    settings.game_discord_rpc_modes.insert(clean_id.to_string(), clean_mode);
    // The watcher applies the new mode on its next cycle. Do not perform Discord IPC
    // on this UI command path: a stalled IPC pipe could otherwise freeze the launcher.
    save_settings_to_disk(&app, &settings)
}

#[tauri::command]
pub fn set_game_discord_rpc_kami_option(
    app: AppHandle,
    game_id: String,
    option: String,
    value: String,
) -> Result<(), String> {
    let clean_id = game_id.trim();
    if clean_id.is_empty() { return Err("Identifiant de jeu requis.".to_string()); }
    let clean_value = value.trim().to_ascii_lowercase();
    let mut settings = load_settings(&app);
    match option.trim() {
        "artwork" => {
            if !matches!(clean_value.as_str(), "launcher" | "cover" | "icon") {
                return Err("Type d’image Discord RPC invalide.".to_string());
            }
            settings.game_discord_rpc_kami_artwork_modes.insert(clean_id.to_string(), clean_value);
        }
        "launcher_theme" => {
            if !matches!(clean_value.as_str(), "dark" | "light") {
                return Err("Thème du logo du lanceur invalide.".to_string());
            }
            settings.game_discord_rpc_launcher_themes.insert(clean_id.to_string(), clean_value);
        }
        "small_image_theme" => {
            if !matches!(clean_value.as_str(), "dark" | "light") {
                return Err("Thème du petit logo Discord invalide.".to_string());
            }
            settings.game_discord_rpc_small_image_themes.insert(clean_id.to_string(), clean_value);
        }
        _ => return Err("Option Discord RPC inconnue.".to_string()),
    }
    save_settings_to_disk(&app, &settings)
}

#[tauri::command]
pub fn remove_game_discord_rpc_appearance_override(app: AppHandle, game_id: String) -> Result<AppSettings, String> {
    let id = game_id.trim();
    if id.is_empty() { return Err("Identifiant de jeu requis.".to_string()); }
    let mut settings = load_settings(&app);
    settings.game_discord_rpc_kami_artwork_modes.remove(id);
    settings.game_discord_rpc_launcher_themes.remove(id);
    settings.game_discord_rpc_small_image_themes.remove(id);
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn reset_all_discord_rpc_appearance_overrides(app: AppHandle) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.game_discord_rpc_kami_artwork_modes.clear();
    settings.game_discord_rpc_launcher_themes.clear();
    settings.game_discord_rpc_small_image_themes.clear();
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn set_game_discord_rpc_profile(app: AppHandle, game_id: String, profile: GameDiscordRpcProfile) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    if game_id.trim().is_empty() { return Err("Identifiant de jeu requis.".to_string()); }
    if !profile.application_id.trim().is_empty() && (!profile.application_id.trim().chars().all(|c| c.is_ascii_digit()) || profile.application_id.trim().len() < 15) { return Err("Application ID Discord du jeu invalide.".to_string()); }
    for (label, value) in [("large image URL", &profile.large_image_url), ("small image URL", &profile.small_image_url)] {
        let value = value.trim();
        if !value.is_empty() && (!value.starts_with("https://") || value.len() > 2048) { return Err(format!("{label} must be a public HTTPS URL (max 2048 characters).")); }
    }
    for (label, value) in [("details", &profile.details), ("state", &profile.state), ("large image hover text", &profile.large_text), ("small image hover text", &profile.small_text)] {
        if value.chars().count() > 128 { return Err(format!("{label} must be 128 characters or fewer.")); }
    }
    settings.game_discord_rpc_profiles.insert(game_id, profile);
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub async fn get_discord_application_name(application_id: String) -> Result<Option<String>, String> {
    static CACHE: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();

    let clean_id = application_id.trim();
    if clean_id.len() < 15
        || clean_id.len() > 24
        || !clean_id.chars().all(|character| character.is_ascii_digit())
    {
        return Err("Application ID Discord invalide.".to_string());
    }

    let cache = CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(entries) = cache.lock() {
        if let Some(cached_name) = entries.get(clean_id) {
            return Ok(cached_name.clone());
        }
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .user_agent("Kami-Launcher")
        .build()
        .map_err(|error| format!("Client HTTP Discord indisponible : {error}"))?;
    let response = client
        .get(format!("https://discord.com/api/v10/applications/{clean_id}/rpc"))
        .send()
        .await
        .map_err(|error| format!("Impossible de contacter Discord : {error}"))?;

    let status = response.status();
    if status == reqwest::StatusCode::NOT_FOUND {
        if let Ok(mut entries) = cache.lock() {
            entries.insert(clean_id.to_string(), None);
        }
        return Ok(None);
    }
    if !status.is_success() {
        return Err(format!("Discord a répondu avec le statut HTTP {status}."));
    }

    let payload = response
        .json::<serde_json::Value>()
        .await
        .map_err(|error| format!("Réponse Discord invalide : {error}"))?;
    let name = payload
        .get("name")
        .and_then(serde_json::Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);

    if let Ok(mut entries) = cache.lock() {
        entries.insert(clean_id.to_string(), name.clone());
    }
    Ok(name)
}

#[tauri::command]
pub fn sync_discord_rpc_cover_urls(
    app: AppHandle,
    cover_urls: HashMap<String, String>,
) -> Result<(), String> {
    if cover_urls.len() > 10_000 {
        return Err("Trop de jaquettes Discord RPC à synchroniser.".to_string());
    }

    let mut resolved = HashMap::with_capacity(cover_urls.len());
    for (game_id, url) in cover_urls {
        let clean_id = game_id.trim();
        let clean_url = url.trim();
        if clean_id.is_empty() || clean_id.len() > 256 {
            return Err("Identifiant de jeu invalide pour la jaquette Discord RPC.".to_string());
        }
        if clean_url.is_empty() {
            continue;
        }
        if clean_url.len() > 2048 {
            return Err("URL de jaquette Discord RPC trop longue.".to_string());
        }
        let parsed = reqwest::Url::parse(clean_url)
            .map_err(|_| "URL de jaquette Discord RPC invalide.".to_string())?;
        if parsed.scheme() != "https" || parsed.host_str().is_none() {
            return Err("Les jaquettes Discord RPC doivent utiliser une URL HTTPS publique.".to_string());
        }
        resolved.insert(clean_id.to_string(), clean_url.to_string());
    }

    let mut settings = load_settings(&app);
    if settings.game_discord_rpc_cover_urls == resolved {
        return Ok(());
    }
    settings.game_discord_rpc_cover_urls = resolved;
    save_settings_to_disk(&app, &settings)
}

#[tauri::command]
pub fn sync_discord_rpc_icon_urls(
    app: AppHandle,
    icon_urls: HashMap<String, String>,
) -> Result<(), String> {
    if icon_urls.len() > 10_000 {
        return Err("Trop d’icônes Discord RPC à synchroniser.".to_string());
    }

    let mut resolved = HashMap::with_capacity(icon_urls.len());
    for (game_id, url) in icon_urls {
        let clean_id = game_id.trim();
        let clean_url = url.trim();
        if clean_id.is_empty() || clean_id.len() > 256 {
            return Err("Identifiant de jeu invalide pour l’icône Discord RPC.".to_string());
        }
        if clean_url.is_empty() {
            continue;
        }
        if clean_url.len() > 2048 {
            return Err("URL d’icône Discord RPC trop longue.".to_string());
        }
        let parsed = reqwest::Url::parse(clean_url)
            .map_err(|_| "URL d’icône Discord RPC invalide.".to_string())?;
        if parsed.scheme() != "https" || parsed.host_str().is_none() {
            return Err("Les icônes Discord RPC doivent utiliser une URL HTTPS publique.".to_string());
        }
        resolved.insert(clean_id.to_string(), clean_url.to_string());
    }

    let mut settings = load_settings(&app);
    if settings.game_discord_rpc_icon_urls == resolved {
        return Ok(());
    }
    settings.game_discord_rpc_icon_urls = resolved;
    save_settings_to_disk(&app, &settings)
}

#[tauri::command]
pub fn remove_custom_game(app: AppHandle, game_id: String) -> Result<(), String> {
    let mut settings = load_settings(&app);
    settings.custom_games.retain(|g| g.id != game_id);
    settings.game_discord_rpc_profiles.remove(&game_id);
    settings.game_discord_rpc_modes.remove(&game_id);
    settings.game_discord_rpc_kami_artwork_modes.remove(&game_id);
    settings.game_discord_rpc_launcher_themes.remove(&game_id);
    settings.game_discord_rpc_small_image_themes.remove(&game_id);
    settings.game_discord_rpc_cover_urls.remove(&game_id);
    settings.game_discord_rpc_icon_urls.remove(&game_id);
    settings.favorites.retain(|id| id != &game_id);
    save_settings_to_disk(&app, &settings)
}

#[tauri::command]
pub fn set_custom_game_logo(
    app: AppHandle,
    game_id: String,
    logo_url: Option<String>,
) -> Result<(), String> {
    let mut settings = load_settings(&app);
    let game = settings.custom_games.iter_mut()
        .find(|game| game.id == game_id)
        .ok_or_else(|| "Jeu personnalisé introuvable.".to_string())?;

    let clean_logo = logo_url
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());

    if let Some(path) = clean_logo.as_deref() {
        let is_remote = path.starts_with("https://")
            || path.starts_with("http://")
            || path.starts_with("data:");
        if !is_remote && !Path::new(path).is_file() {
            return Err("Le fichier du logo sélectionné est introuvable.".to_string());
        }
    }

    game.logo_url = clean_logo;
    save_settings_to_disk(&app, &settings)
}

#[tauri::command]
pub async fn get_steam_social(app: AppHandle) -> Result<Option<SteamSocialData>, String> {
    let settings = load_settings(&app);
    let api_key = settings.steam_api_key.trim().to_string();
    let api_key = (!api_key.is_empty()).then_some(api_key);
    Ok(fetch_auto_steam_social(api_key).await)
}

static HD_BACKDROP_CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();

#[tauri::command]
pub async fn get_hd_backdrop(appid: String) -> Option<String> {
    let key = appid.trim().to_string();
    if key.is_empty() {
        return None;
    }

    let cache = HD_BACKDROP_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(cached) = guard.get(&key) {
            return Some(cached.clone());
        }
    }

    let resolved = if let Some((hero, _)) = curated_external_artwork(&key, &key) {
        Some(hero)
    } else {
        fetch_hd_backdrop(&key).await
    };
    if let Some(ref val) = resolved {
        if let Ok(mut guard) = cache.lock() {
            guard.insert(key, val.clone());
        }
    }
    resolved
}


#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PrismInstalledMod {
    pub file_name: String,
    pub size_bytes: u64,
    pub title: String,
    pub description: Option<String>,
    pub icon_url: Option<String>,
    pub project_url: Option<String>,
    pub version: Option<String>,
    pub project_id: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct PrismManagedPack {
    pub pack_type: String,
    pub name: String,
    pub project_id: Option<String>,
    pub version_id: Option<String>,
    pub version_name: Option<String>,
    pub url: Option<String>,
    pub icon_url: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct PrismModpackVersion {
    pub id: String,
    pub version_number: String,
    pub name: String,
    pub date_published: String,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
}

fn read_prism_instance_cfg_values(instance_dir: &Path) -> HashMap<String, String> {
    fs::read_to_string(instance_dir.join("instance.cfg")).unwrap_or_default().lines()
        .filter_map(|line| {
            let (key, value) = line.split_once('=')?;
            Some((key.trim().to_string(), value.trim().to_string()))
        })
        .collect()
}

fn prism_safe_modpack_relative_path(value: &str) -> Result<PathBuf, String> {
    let normalized = value.replace('\\', "/");
    if normalized.trim().is_empty() || normalized.starts_with('/')
        || normalized.contains('\0') || normalized.contains(':') {
        return Err(format!("Chemin de modpack invalide : {value}"));
    }
    let mut relative = PathBuf::new();
    for component in normalized.split('/') {
        if component.is_empty() { continue; }
        if component == "." || component == ".." {
            return Err(format!("Le chemin sort du dossier Minecraft : {value}"));
        }
        relative.push(component);
    }
    if relative.as_os_str().is_empty() {
        return Err(format!("Chemin de modpack vide : {value}"));
    }
    Ok(relative)
}

fn prism_safe_modpack_target(game_dir: &Path, relative: &Path) -> Result<PathBuf, String> {
    let root = fs::canonicalize(game_dir).map_err(|error| error.to_string())?;
    let parent_relative = relative.parent().unwrap_or_else(|| Path::new(""));
    let mut parent = root.clone();
    for component in parent_relative.components() {
        let std::path::Component::Normal(part) = component else {
            return Err("Composant de chemin de modpack invalide.".to_string());
        };
        parent.push(part);
        match fs::symlink_metadata(&parent) {
            Ok(metadata) if metadata.file_type().is_symlink() => {
                return Err("Les dossiers symboliques ne sont pas autorisés dans une mise à jour de modpack.".to_string());
            }
            Ok(metadata) if !metadata.is_dir() => {
                return Err("Un dossier de destination du modpack est un fichier.".to_string());
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                fs::create_dir(&parent).map_err(|create_error| create_error.to_string())?;
            }
            Err(error) => return Err(error.to_string()),
        }
    }
    let canonical_parent = fs::canonicalize(&parent).map_err(|error| error.to_string())?;
    if !canonical_parent.starts_with(&root) {
        return Err("Un chemin de modpack tente de sortir du dossier Minecraft.".to_string());
    }
    let target = root.join(relative);
    if let Ok(metadata) = fs::symlink_metadata(&target) {
        if metadata.file_type().is_symlink() {
            return Err("Les liens symboliques ne sont pas autorisés dans une mise à jour de modpack.".to_string());
        }
    }
    Ok(target)
}

fn prism_sha512_hex(bytes: &[u8]) -> String {
    let digest = Sha512::digest(bytes);
    let mut output = String::with_capacity(digest.len() * 2);
    for byte in digest.iter() {
        use std::fmt::Write as _;
        write!(&mut output, "{byte:02x}").expect("writing to a String cannot fail");
    }
    output
}

fn prism_modrinth_download_url_is_allowed(raw: &str) -> bool {
    let Ok(url) = url::Url::parse(raw) else { return false; };
    if url.scheme() != "https" { return false; }
    matches!(url.host_str().unwrap_or("").to_ascii_lowercase().as_str(),
        "cdn.modrinth.com" | "github.com" | "raw.githubusercontent.com" | "gitlab.com"
        | "www.curseforge.com" | "edge.forgecdn.net" | "mediafilez.forgecdn.net"
        | "media.forgecdn.net" | "download.nodecdn.net")
}

fn prism_update_ini_value(contents: &str, values: &[(&str, &str)]) -> String {
    let replacements: HashMap<&str, &str> = values.iter().copied().collect();
    let mut seen = HashSet::<String>::new();
    let mut lines = Vec::new();
    for line in contents.lines() {
        if let Some((key, _)) = line.split_once('=') {
            let trimmed = key.trim();
            if let Some(value) = replacements.get(trimmed) {
                lines.push(format!("{trimmed}={value}"));
                seen.insert(trimmed.to_string());
                continue;
            }
        }
        lines.push(line.to_string());
    }
    for (key, value) in values {
        if !seen.contains(*key) {
            lines.push(format!("{key}={value}"));
        }
    }
    lines.join("\n") + "\n"
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct PrismInstanceDetails {
    pub size_on_disk: u64,
    pub minecraft_version: Option<String>,
    pub mod_loader: Option<String>,
    pub mods: Vec<PrismInstalledMod>,
    pub modrinth_matched: usize,
    pub modpack: Option<PrismManagedPack>,
}

fn prism_managed_pack_metadata(instance_dir: &Path) -> Option<PrismManagedPack> {
    let values = read_prism_instance_cfg_values(instance_dir);
    let value = |key: &str| values.get(key).map(|item| item.trim().to_string())
        .filter(|item| !item.is_empty());
    let is_managed = value("ManagedPack").map(|item| item.eq_ignore_ascii_case("true") || item == "1").unwrap_or(false)
        || value("ManagedPackID").is_some()
        || value("ManagedPackVersionID").is_some();
    if !is_managed { return None; }

    Some(PrismManagedPack {
        pack_type: value("ManagedPackType").unwrap_or_else(|| "unknown".to_string()),
        name: value("ManagedPackName").or_else(|| value("ManagedPackID"))
            .unwrap_or_else(|| "Modpack géré".to_string()),
        project_id: value("ManagedPackID"),
        version_id: value("ManagedPackVersionID"),
        version_name: value("ManagedPackVersionName"),
        url: value("ManagedPackURL"),
        icon_url: None,
    })
}

fn prism_modrinth_loader_ids(loader: Option<&str>) -> Vec<&'static str> {
    let lower = loader.unwrap_or("").to_ascii_lowercase();
    if lower.contains("fabric") { vec!["fabric"] }
    else if lower.contains("neoforge") { vec!["neoforge"] }
    else if lower.contains("forge") { vec!["forge"] }
    else if lower.contains("quilt") { vec!["quilt"] }
    else { Vec::new() }
}

fn prism_loader_metadata(instance_dir: &Path) -> (Option<String>, Option<String>) {
    let pack_path = instance_dir.join("mmc-pack.json");
    let Ok(raw) = fs::read_to_string(pack_path) else {
        return (None, None);
    };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return (None, None);
    };
    let mut minecraft = None;
    let mut loader = None;
    if let Some(components) = json.get("components").and_then(|v| v.as_array()) {
        for component in components {
            let uid = component.get("uid").and_then(|v| v.as_str()).unwrap_or("");
            let version = component.get("version")
                .or_else(|| component.get("cachedVersion"))
                .and_then(|v| v.as_str()).unwrap_or("");
            if uid == "net.minecraft" {
                if !version.is_empty() { minecraft = Some(version.to_string()); }
            } else {
                let name = if uid.contains("fabric-loader") { Some("Fabric") }
                    else if uid.contains("neoforge") { Some("NeoForge") }
                    else if uid.contains("forge") { Some("Forge") }
                    else if uid.contains("quilt-loader") { Some("Quilt") }
                    else if uid.contains("liteloader") { Some("LiteLoader") }
                    else { None };
                if let Some(name) = name {
                    loader = Some(if version.is_empty() { name.to_string() } else { format!("{name} {version}") });
                }
            }
        }
    }
    (minecraft, loader)
}


fn prism_instance_section_dir(instance_dir: &Path, section: &str) -> Result<PathBuf, String> {
    let game_dir = [instance_dir.join("minecraft"), instance_dir.join(".minecraft")]
        .into_iter().find(|path| path.is_dir()).unwrap_or_else(|| instance_dir.to_path_buf());
    let relative = match section {
        "mods" => "mods",
        "resourcepacks" => "resourcepacks",
        "shaderpacks" => "shaderpacks",
        "worlds" => "saves",
        "servers" => "servers",
        "screenshots" => "screenshots",
        "notes" => "notes",
        "settings" => "config",
        "logs" => "logs",
        _ => return Err("Section d'instance inconnue.".to_string()),
    };
    Ok(game_dir.join(relative))
}

fn resolve_prism_instance(game_id: &str) -> Result<PathBuf, String> {
    let game = scan_other_launcher_games().into_iter()
        .find(|game| game.id == game_id && game.source == "prism")
        .ok_or_else(|| "Instance Prism introuvable.".to_string())?;
    let instance_dir = PathBuf::from(game.install_dir.ok_or_else(|| "Dossier de l'instance introuvable.".to_string())?);
    if !instance_dir.is_dir() {
        return Err("Le dossier de l'instance n'existe plus.".to_string());
    }
    Ok(instance_dir)
}

#[tauri::command]
pub fn sync_all_prism_instance_screenshots(app: AppHandle) -> Result<Vec<crate::models::CaptureItem>, String> {
    let games = scan_other_launcher_games();
    for game in games.into_iter().filter(|game| game.source == "prism") {
        let Some(instance_path) = game.install_dir.as_deref() else { continue; };
        let instance_dir = PathBuf::from(instance_path);
        if !instance_dir.is_dir() { continue; }
        let screenshots_dir = prism_instance_section_dir(&instance_dir, "screenshots")?;
        if !screenshots_dir.is_dir() { continue; }
        let canonical_dir = fs::canonicalize(&screenshots_dir).map_err(|error| error.to_string())?;
        let entries = fs::read_dir(&canonical_dir).map_err(|error| format!("Impossible de lire les captures de {} : {error}", game.name))?;
        for entry in entries.flatten() {
            let source = entry.path();
            let Ok(canonical_source) = fs::canonicalize(&source) else { continue; };
            if !canonical_source.starts_with(&canonical_dir) || !canonical_source.is_file() { continue; }
            crate::capture::import_instance_screenshot(&app, &canonical_source, &game.name)?;
        }
    }
    Ok(crate::capture::list_captures(&app))
}

#[tauri::command]
pub fn get_prism_instance_screenshot_paths(game_id: String) -> Result<Vec<String>, String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    let dir = prism_instance_section_dir(&instance_dir, "screenshots")?;
    if !dir.is_dir() { return Ok(Vec::new()); }
    let canonical_dir = fs::canonicalize(&dir).map_err(|error| error.to_string())?;
    let mut paths = fs::read_dir(&canonical_dir)
        .map_err(|error| error.to_string())?
        .flatten()
        .filter_map(|entry| {
            let path = fs::canonicalize(entry.path()).ok()?;
            if !path.starts_with(&canonical_dir) || !path.is_file() { return None; }
            let extension = path.extension()?.to_str()?.to_ascii_lowercase();
            matches!(extension.as_str(), "png" | "jpg" | "jpeg" | "webp").then(|| path.to_string_lossy().to_string())
        })
        .collect::<Vec<_>>();
    paths.sort_by_key(|path| path.to_lowercase());
    Ok(paths)
}

#[tauri::command]
pub fn get_prism_instance_files(game_id: String, section: String) -> Result<Vec<String>, String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    let dir = prism_instance_section_dir(&instance_dir, &section)?;
    if !dir.is_dir() { return Ok(Vec::new()); }
    let mut files = fs::read_dir(&dir)
        .map_err(|error| format!("Impossible de lire le dossier: {error}"))?
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().to_string();
            let metadata = entry.metadata().ok()?;
            (metadata.is_file() || metadata.is_dir()).then_some(name)
        })
        .collect::<Vec<_>>();
    files.sort_by_key(|name| name.to_lowercase());
    Ok(files)
}

#[tauri::command]
pub fn read_prism_instance_text_file(game_id: String, section: String, name: String) -> Result<String, String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    if name.is_empty() || name.contains('/') || name.contains('\\') || name == "." || name == ".." {
        return Err("Nom de fichier invalide.".to_string());
    }
    let dir = prism_instance_section_dir(&instance_dir, &section)?;
    let target = dir.join(name);
    let canonical_dir = fs::canonicalize(&dir).map_err(|error| error.to_string())?;
    let canonical_file = fs::canonicalize(&target).map_err(|error| error.to_string())?;
    if !canonical_file.starts_with(&canonical_dir) || !canonical_file.is_file() {
        return Err("Fichier inaccessible.".to_string());
    }
    let extension = canonical_file.extension().and_then(|value| value.to_str()).unwrap_or("").to_ascii_lowercase();
    if !matches!(extension.as_str(), "txt" | "log" | "json" | "toml" | "cfg" | "ini" | "properties" | "dat" | "yaml" | "yml" | "md") {
        return Err("Ce type de fichier ne peut pas être affiché comme texte.".to_string());
    }
    let metadata = fs::metadata(&canonical_file).map_err(|error| error.to_string())?;
    if metadata.len() > 2 * 1024 * 1024 {
        return Err("Fichier trop volumineux pour l'aperçu (limite 2 Mo).".to_string());
    }
    fs::read_to_string(&canonical_file).map_err(|error| format!("Impossible de lire le fichier: {error}"))
}

#[tauri::command]
pub fn open_prism_instance_location(game_id: String, section: String) -> Result<(), String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    let dir = prism_instance_section_dir(&instance_dir, &section)?;
    fs::create_dir_all(&dir).map_err(|error| format!("Impossible de créer le dossier: {error}"))?;
    crate::platform::open_folder(&dir)
}

fn prism_mods_dir(instance_dir: &Path) -> PathBuf {
    let game_dir = [instance_dir.join("minecraft"), instance_dir.join(".minecraft")]
        .into_iter().find(|p| p.is_dir()).unwrap_or_else(|| instance_dir.to_path_buf());
    let mods = game_dir.join("mods");
    if mods.is_dir() { mods } else { instance_dir.join("mods") }
}



#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PrismModrinthProject {
    pub project_id: String,
    pub title: String,
    pub description: Option<String>,
    pub icon_url: Option<String>,
    pub downloads: u64,
    pub latest_version: Option<String>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PrismServerEntry {
    pub name: String,
    pub address: String,
}

fn prism_game_directory(instance_dir: &Path) -> PathBuf {
    [instance_dir.join("minecraft"), instance_dir.join(".minecraft")]
        .into_iter().find(|path| path.is_dir()).unwrap_or_else(|| instance_dir.to_path_buf())
}

fn prism_safe_child(dir: &Path, name: &str) -> Result<PathBuf, String> {
    if name.trim().is_empty() || name == "." || name == ".." ||
        name.contains('/') || name.contains('\\') || name.contains('\0') {
        return Err("Nom de fichier invalide.".to_string());
    }
    let base = fs::canonicalize(dir).map_err(|error| error.to_string())?;
    let target = fs::canonicalize(dir.join(name)).map_err(|error| error.to_string())?;
    if !target.starts_with(&base) || target == base {
        return Err("Chemin inaccessible.".to_string());
    }
    Ok(target)
}

#[tauri::command]
pub fn delete_prism_instance_file(game_id: String, section: String, name: String) -> Result<(), String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    let dir = prism_instance_section_dir(&instance_dir, &section)?;
    let target = prism_safe_child(&dir, &name)?;
    let metadata = fs::symlink_metadata(&target).map_err(|error| error.to_string())?;
    if metadata.is_dir() {
        fs::remove_dir_all(target).map_err(|error| format!("Impossible de supprimer le dossier: {error}"))
    } else {
        fs::remove_file(target).map_err(|error| format!("Impossible de supprimer le fichier: {error}"))
    }
}

#[tauri::command]
pub fn set_prism_instance_mod_enabled(game_id: String, file_name: String, enabled: bool) -> Result<String, String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    let dir = prism_instance_section_dir(&instance_dir, "mods")?;
    let from_name = if enabled {
        file_name.strip_suffix(".disabled").map(str::to_string)
            .ok_or_else(|| "Ce mod n'est pas désactivé.".to_string())?
    } else {
        if !file_name.to_ascii_lowercase().ends_with(".jar") {
            return Err("Seuls les fichiers .jar peuvent être désactivés.".to_string());
        }
        format!("{file_name}.disabled")
    };
    let source = prism_safe_child(&dir, &file_name)?;
    let destination = dir.join(&from_name);
    if destination.exists() {
        return Err("Un fichier portant déjà ce nom existe.".to_string());
    }
    fs::rename(source, &destination).map_err(|error| format!("Impossible de modifier l'état du mod: {error}"))?;
    Ok(from_name)
}

#[tauri::command]
pub async fn search_prism_modrinth_projects(
    game_id: String,
    section: String,
    query: String,
) -> Result<Vec<PrismModrinthProject>, String> {
    if !matches!(section.as_str(), "mods" | "resourcepacks" | "shaderpacks") {
        return Err("Catégorie Modrinth inconnue.".to_string());
    }
    let _instance_dir = resolve_prism_instance(&game_id)?;
    let project_type = match section.as_str() {
        "mods" => "mod",
        "resourcepacks" => "resourcepack",
        _ => "shader",
    };
    let facets = serde_json::json!([[format!("project_type:{project_type}")]]).to_string();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .user_agent("KamiLauncher/2.0.0 (https://kami-launcher.vercel.app)")
        .build().map_err(|error| error.to_string())?;
    let response = client.get("https://api.modrinth.com/v2/search")
        .query(&[("query", query.trim()), ("facets", facets.as_str()), ("limit", "30")])
        .send().await.map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("Modrinth a répondu avec le statut {}.", response.status()));
    }
    let value: serde_json::Value = response.json().await.map_err(|error| error.to_string())?;
    let hits = value.get("hits").and_then(|value| value.as_array()).cloned().unwrap_or_default();
    Ok(hits.into_iter().filter_map(|hit| {
        Some(PrismModrinthProject {
            project_id: hit.get("project_id")?.as_str()?.to_string(),
            title: hit.get("title").and_then(|v| v.as_str()).unwrap_or("Projet sans nom").to_string(),
            description: hit.get("description").and_then(|v| v.as_str()).map(str::to_string),
            icon_url: hit.get("icon_url").and_then(|v| v.as_str()).map(str::to_string),
            downloads: hit.get("downloads").and_then(|v| v.as_u64()).unwrap_or(0),
            latest_version: hit.get("latest_version").and_then(|v| v.as_str()).map(str::to_string),
        })
    }).collect())
}

#[tauri::command]
pub async fn install_prism_modrinth_project(
    game_id: String,
    section: String,
    project_id: String,
) -> Result<String, String> {
    if !matches!(section.as_str(), "mods" | "resourcepacks" | "shaderpacks") {
        return Err("Catégorie d'installation inconnue.".to_string());
    }
    if project_id.trim().is_empty() || project_id.len() > 100 || !project_id.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err("Identifiant Modrinth invalide.".to_string());
    }
    let instance_dir = resolve_prism_instance(&game_id)?;
    let target_dir = prism_instance_section_dir(&instance_dir, &section)?;
    fs::create_dir_all(&target_dir).map_err(|error| error.to_string())?;
    let (minecraft_version, mod_loader) = prism_loader_metadata(&instance_dir);
    let kind = match section.as_str() { "mods" => "mod", "resourcepacks" => "resourcepack", _ => "shader" };
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .user_agent("KamiLauncher/2.0.0 (https://kami-launcher.vercel.app)")
        .build().map_err(|error| error.to_string())?;
    let project_response = client.get(format!("https://api.modrinth.com/v2/project/{project_id}"))
        .send().await.map_err(|error| error.to_string())?;
    if !project_response.status().is_success() {
        return Err(format!("Impossible de vérifier le projet Modrinth ({})", project_response.status()));
    }
    let project: serde_json::Value = project_response.json().await.map_err(|error| error.to_string())?;
    if project.get("project_type").and_then(|v| v.as_str()) != Some(kind) {
        return Err("Le projet Modrinth ne correspond pas à cette catégorie.".to_string());
    }
    let loaders = prism_modrinth_loader_ids(mod_loader.as_deref());
    let mut request = client.get(format!("https://api.modrinth.com/v2/project/{project_id}/version"));
    if let Some(version) = minecraft_version.as_deref() {
        let versions = serde_json::to_string(&vec![version]).map_err(|error| error.to_string())?;
        request = request.query(&[("game_versions", versions)]);
    }
    if section == "mods" && !loaders.is_empty() {
        let loader_json = serde_json::to_string(&loaders).map_err(|error| error.to_string())?;
        request = request.query(&[("loaders", loader_json)]);
    }
    let response = request.send().await.map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("Impossible de récupérer les versions compatibles ({})", response.status()));
    }
    let versions: Vec<serde_json::Value> = response.json().await.map_err(|error| error.to_string())?;
    let version = versions.iter().find(|item| item.get("project_id").and_then(|v| v.as_str()) == Some(project_id.as_str()))
        .or_else(|| versions.first()).ok_or_else(|| "Aucune version compatible trouvée sur Modrinth. Vérifie la version de Minecraft et le chargeur.".to_string())?;
    let files = version.get("files").and_then(|v| v.as_array()).ok_or_else(|| "Aucun fichier téléchargeable dans cette version.".to_string())?;
    let file = files.iter().find(|item| item.get("primary").and_then(|v| v.as_bool()) == Some(true)).or_else(|| files.first())
        .ok_or_else(|| "Aucun fichier téléchargeable dans cette version.".to_string())?;
    let url = file.get("url").and_then(|v| v.as_str()).ok_or_else(|| "URL de téléchargement absente.".to_string())?;
    let file_name = file.get("filename").and_then(|v| v.as_str()).ok_or_else(|| "Nom de fichier absent.".to_string())?;
    if file_name.contains('/') || file_name.contains('\\') || file_name == "." || file_name == ".." {
        return Err("Nom de fichier fourni par Modrinth invalide.".to_string());
    }
    let extension = Path::new(file_name).extension().and_then(|v| v.to_str()).unwrap_or("").to_ascii_lowercase();
    let allowed = match section.as_str() {
        "mods" => extension == "jar",
        "resourcepacks" | "shaderpacks" => extension == "zip" || extension == "jar",
        _ => false,
    };
    if !allowed { return Err("Format de fichier non pris en charge pour cette catégorie.".to_string()); }
    let destination = target_dir.join(file_name);
    if destination.exists() { return Err("Ce fichier est déjà installé.".to_string()); }
    let download = client.get(url).send().await.map_err(|error| error.to_string())?;
    if !download.status().is_success() { return Err(format!("Échec du téléchargement ({})", download.status())); }
    let bytes = download.bytes().await.map_err(|error| error.to_string())?;
    if bytes.is_empty() || bytes.len() > 512 * 1024 * 1024 {
        return Err("Taille du fichier téléchargé invalide (limite 512 Mo).".to_string());
    }
    fs::write(&destination, &bytes).map_err(|error| format!("Impossible d'enregistrer le fichier: {error}"))?;
    Ok(file_name.to_string())
}


#[tauri::command]
pub async fn get_prism_instance_mod_updates(game_id: String, mods: Vec<PrismInstalledMod>) -> Result<Vec<String>, String> {
    if mods.len() > 2_000 {
        return Err("La liste des mods dépasse la limite autorisée.".to_string());
    }
    let instance_dir = resolve_prism_instance(&game_id)?;
    if prism_managed_pack_metadata(&instance_dir).is_some() {
        return Ok(Vec::new());
    }
    let (minecraft_version, mod_loader) = prism_loader_metadata(&instance_dir);
    let loaders = prism_modrinth_loader_ids(mod_loader.as_deref());
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .user_agent("KamiLauncher/2.0.0 (https://kami-launcher.vercel.app)")
        .build().map_err(|error| error.to_string())?;

    let mut checks = tokio::task::JoinSet::new();
    let mut updates = HashSet::<String>::new();
    for installed in mods {
        let (Some(project_id), Some(current_version)) = (installed.project_id, installed.version) else {
            continue;
        };
        // Modrinth project IDs are base62 identifiers; reject anything else before
        // using the value in a request path.
        if project_id.is_empty() || !project_id.chars().all(|character| character.is_ascii_alphanumeric()) {
            continue;
        }
        let client = client.clone();
        let minecraft_version = minecraft_version.clone();
        let loaders = loaders.clone();
        let file_name = installed.file_name;
        checks.spawn(async move {
            let mut request = client.get(format!("https://api.modrinth.com/v2/project/{project_id}/version"));
            if let Some(version) = minecraft_version.as_deref() {
                if let Ok(versions) = serde_json::to_string(&vec![version]) {
                    request = request.query(&[("game_versions", versions)]);
                }
            }
            if !loaders.is_empty() {
                if let Ok(loader_json) = serde_json::to_string(&loaders) {
                    request = request.query(&[("loaders", loader_json)]);
                }
            }
            let response = request.send().await.ok()?;
            if !response.status().is_success() { return None; }
            let versions = response.json::<Vec<serde_json::Value>>().await.ok()?;
            let latest = versions.iter()
                .filter(|version| version.get("project_id").and_then(|value| value.as_str()) == Some(project_id.as_str()))
                .max_by(|left, right| {
                    let left_date = left.get("date_published").and_then(|value| value.as_str()).unwrap_or("");
                    let right_date = right.get("date_published").and_then(|value| value.as_str()).unwrap_or("");
                    left_date.cmp(right_date)
                })
                .and_then(|version| version.get("version_number").and_then(|value| value.as_str()));
            latest.filter(|latest_version| *latest_version != current_version.as_str()).map(|_| file_name)
        });
        if checks.len() >= 8 {
            if let Some(Ok(Some(file_name))) = checks.join_next().await {
                updates.insert(file_name);
            }
        }
    }
    while let Some(result) = checks.join_next().await {
        if let Ok(Some(file_name)) = result {
            updates.insert(file_name);
        }
    }
    let mut result: Vec<String> = updates.into_iter().collect();
    result.sort_by_key(|name| name.to_ascii_lowercase());
    Ok(result)
}

#[tauri::command]
pub async fn get_prism_instance_modpack_versions(game_id: String) -> Result<Vec<PrismModpackVersion>, String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    let pack = prism_managed_pack_metadata(&instance_dir)
        .ok_or_else(|| "Cette instance n'est pas un modpack géré par Prism.".to_string())?;
    if !pack.pack_type.eq_ignore_ascii_case("modrinth") {
        return Err("La gestion complète des versions CurseForge n'est pas encore disponible.".to_string());
    }
    let project_id = pack.project_id.ok_or_else(|| "Identifiant du modpack Modrinth manquant.".to_string())?;
    if project_id.is_empty() || !project_id.chars().all(|character| character.is_ascii_alphanumeric()) {
        return Err("Identifiant Modrinth invalide.".to_string());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .user_agent("KamiLauncher/2.0.0 (https://kami-launcher.vercel.app)")
        .build().map_err(|error| error.to_string())?;
    let response = client.get(format!("https://api.modrinth.com/v2/project/{project_id}/version"))
        .query(&[("limit", "100"), ("offset", "0")])
        .send().await.map_err(|error| error.to_string())?;
    if !response.status().is_success() {
        return Err(format!("Modrinth n'a pas pu lister les versions ({})", response.status()));
    }
    let raw_versions: Vec<serde_json::Value> = response.json().await.map_err(|error| error.to_string())?;
    let mut versions = Vec::new();
    for version in raw_versions {
        let Some(id) = version.get("id").and_then(|value| value.as_str()) else { continue; };
        let version_number = version.get("version_number").and_then(|value| value.as_str()).unwrap_or("").to_string();
        let name = version.get("name").and_then(|value| value.as_str()).unwrap_or(&version_number).to_string();
        if version_number.is_empty() { continue; }
        let date_published = version.get("date_published").and_then(|value| value.as_str()).unwrap_or("").to_string();
        let game_versions = version.get("game_versions").and_then(|value| value.as_array())
            .map(|items| items.iter().filter_map(|item| item.as_str().map(str::to_string)).collect())
            .unwrap_or_default();
        let loaders = version.get("loaders").and_then(|value| value.as_array())
            .map(|items| items.iter().filter_map(|item| item.as_str().map(str::to_string)).collect())
            .unwrap_or_default();
        versions.push(PrismModpackVersion {
            id: id.to_string(), version_number, name, date_published, game_versions, loaders,
        });
    }
    versions.sort_by(|left, right| right.date_published.cmp(&left.date_published));
    Ok(versions)
}

#[tauri::command]
pub async fn update_prism_instance_modpack(game_id: String, version_id: String) -> Result<String, String> {
    if version_id.trim().is_empty() || version_id.len() > 128
        || !version_id.chars().all(|character| character.is_ascii_alphanumeric()) {
        return Err("Identifiant de version du modpack invalide.".to_string());
    }

    let instance_dir = resolve_prism_instance(&game_id)?;
    let pack = prism_managed_pack_metadata(&instance_dir)
        .ok_or_else(|| "Cette instance n'est pas un modpack géré par Prism.".to_string())?;
    if !pack.pack_type.eq_ignore_ascii_case("modrinth") {
        return Err("La mise à jour complète est actuellement prise en charge pour les modpacks Modrinth.".to_string());
    }
    let project_id = pack.project_id.clone().ok_or_else(|| "Identifiant du modpack Modrinth manquant.".to_string())?;
    if project_id.is_empty() || !project_id.chars().all(|character| character.is_ascii_alphanumeric()) {
        return Err("Identifiant Modrinth invalide.".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(90))
        .user_agent("KamiLauncher/2.0.0 (https://kami-launcher.vercel.app)")
        .build().map_err(|error| error.to_string())?;

    let version_response = client.get(format!("https://api.modrinth.com/v2/version/{version_id}"))
        .send().await.map_err(|error| error.to_string())?;
    if !version_response.status().is_success() {
        return Err(format!("Impossible de récupérer cette version Modrinth ({})", version_response.status()));
    }
    let version: serde_json::Value = version_response.json().await.map_err(|error| error.to_string())?;
    if version.get("project_id").and_then(|value| value.as_str()) != Some(project_id.as_str()) {
        return Err("Cette version n'appartient pas au modpack installé.".to_string());
    }
    let version_number = version.get("version_number").and_then(|value| value.as_str())
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| "Numéro de version absent de la réponse Modrinth.".to_string())?.to_string();
    let version_name = version.get("name").and_then(|value| value.as_str())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or(&version_number).to_string();
    if version_name.len() > 255 || version_name.chars().any(char::is_control) {
        return Err("Nom de version de modpack invalide.".to_string());
    }
    let files = version.get("files").and_then(|value| value.as_array())
        .ok_or_else(|| "Aucun fichier de modpack disponible dans cette version.".to_string())?;
    let pack_file = files.iter()
        .find(|file| file.get("primary").and_then(|value| value.as_bool()) == Some(true)
            && file.get("filename").and_then(|value| value.as_str()).map(|name| name.to_ascii_lowercase().ends_with(".mrpack")).unwrap_or(false))
        .or_else(|| files.iter().find(|file|
            file.get("filename").and_then(|value| value.as_str()).map(|name| name.to_ascii_lowercase().ends_with(".mrpack")).unwrap_or(false)))
        .ok_or_else(|| "L'archive .mrpack de cette version n'est pas disponible.".to_string())?;
    let archive_url = pack_file.get("url").and_then(|value| value.as_str())
        .ok_or_else(|| "URL de l'archive modpack absente.".to_string())?;
    if !prism_modrinth_download_url_is_allowed(archive_url) {
        return Err("L'URL de téléchargement du modpack n'est pas autorisée.".to_string());
    }
    let archive_response = client.get(archive_url).send().await.map_err(|error| error.to_string())?;
    if !prism_modrinth_download_url_is_allowed(archive_response.url().as_str()) {
        return Err("Le serveur de téléchargement du modpack a redirigé vers une URL non autorisée.".to_string());
    }
    if !archive_response.status().is_success() {
        return Err(format!("Échec du téléchargement du modpack ({})", archive_response.status()));
    }
    if archive_response.content_length().map(|length| length > 1024 * 1024 * 1024).unwrap_or(false) {
        return Err("L'archive modpack dépasse la limite de 1 Go.".to_string());
    }
    let archive_bytes = archive_response.bytes().await.map_err(|error| error.to_string())?;
    if archive_bytes.is_empty() || archive_bytes.len() > 1024 * 1024 * 1024 {
        return Err("Taille de l'archive modpack invalide (limite 1 Go).".to_string());
    }

    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(archive_bytes))
        .map_err(|error| format!("Archive .mrpack invalide : {error}"))?;
    if archive.len() > 20_000 {
        return Err("L'archive modpack contient trop d'entrées (limite 20 000).".to_string());
    }
    let manifest_bytes = {
        let mut entry = archive.by_name("modrinth.index.json")
            .map_err(|_| "Le manifeste modrinth.index.json est absent de l'archive.".to_string())?;
        if entry.size() > 4 * 1024 * 1024 {
            return Err("Le manifeste du modpack est trop volumineux.".to_string());
        }
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).map_err(|error| error.to_string())?;
        bytes
    };
    let manifest: serde_json::Value = serde_json::from_slice(&manifest_bytes)
        .map_err(|error| format!("Manifeste Modrinth invalide : {error}"))?;
    if manifest.get("formatVersion").and_then(|value| value.as_u64()) != Some(1)
        || manifest.get("game").and_then(|value| value.as_str()) != Some("minecraft") {
        return Err("Format de modpack Modrinth non pris en charge.".to_string());
    }
    let manifest_version_id = manifest.get("versionId").and_then(|value| value.as_str()).unwrap_or("");
    if !manifest_version_id.is_empty() && manifest_version_id != version_id {
        return Err("L'identifiant de version du manifeste ne correspond pas à la version sélectionnée.".to_string());
    }
    let manifest_name = manifest.get("name").and_then(|value| value.as_str())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or(&pack.name).to_string();
    if manifest_name.len() > 255 || manifest_name.chars().any(char::is_control) {
        return Err("Nom de modpack invalide dans le manifeste.".to_string());
    }
    let dependencies = manifest.get("dependencies").and_then(|value| value.as_object())
        .ok_or_else(|| "Le manifeste ne contient pas les dépendances Minecraft.".to_string())?;
    let minecraft_version = dependencies.get("minecraft").and_then(|value| value.as_str())
        .ok_or_else(|| "Le manifeste du modpack ne précise pas la version de Minecraft.".to_string())?.to_string();
    if minecraft_version.trim().is_empty() || minecraft_version.len() > 64
        || minecraft_version.chars().any(char::is_control) {
        return Err("Version Minecraft invalide dans le manifeste.".to_string());
    }

    let loader_uids = [
        ("fabric-loader", "net.fabricmc.fabric-loader"),
        ("quilt-loader", "org.quiltmc.quilt-loader"),
        ("forge", "net.minecraftforge"),
        ("neoforge", "net.neoforged"),
    ];
    let mut desired_loaders = HashMap::<String, String>::new();
    for (dependency, uid) in loader_uids {
        if let Some(loader_version) = dependencies.get(dependency).and_then(|value| value.as_str()) {
            if loader_version.trim().is_empty() || loader_version.len() > 128
                || loader_version.chars().any(|character| character.is_control()) {
                return Err(format!("Version du chargeur {dependency} invalide."));
            }
            desired_loaders.insert(uid.to_string(), loader_version.to_string());
        }
    }
    if desired_loaders.len() > 1 {
        return Err("Le manifeste déclare plusieurs chargeurs Minecraft incompatibles.".to_string());
    }

    // Validate the component manifest before writing any game files.
    let mmc_pack_path = instance_dir.join("mmc-pack.json");
    let mut mmc_pack: serde_json::Value = serde_json::from_slice(
        &fs::read(&mmc_pack_path).map_err(|error| format!("Impossible de lire mmc-pack.json : {error}"))?
    ).map_err(|error| format!("mmc-pack.json invalide : {error}"))?;
    let components = mmc_pack.get_mut("components").and_then(|value| value.as_array_mut())
        .ok_or_else(|| "mmc-pack.json ne contient pas de liste de composants.".to_string())?;
    let known_loader_uids: HashSet<&str> = loader_uids.iter().map(|(_, uid)| *uid).collect();
    let old_loader_versions: HashMap<String, String> = components.iter().filter_map(|component| {
        let uid = component.get("uid")?.as_str()?;
        if !known_loader_uids.contains(uid) { return None; }
        Some((uid.to_string(), component.get("version").and_then(|value| value.as_str()).unwrap_or("").to_string()))
    }).collect();

    components.retain(|component| {
        let uid = component.get("uid").and_then(|value| value.as_str()).unwrap_or("");
        uid == "net.minecraft" || !known_loader_uids.contains(uid) || desired_loaders.contains_key(uid)
    });
    let mut has_minecraft = false;
    for component in components.iter_mut() {
        let uid = component.get("uid").and_then(|value| value.as_str()).unwrap_or("");
        if uid == "net.minecraft" {
            component["version"] = serde_json::Value::String(minecraft_version.clone());
            component["important"] = serde_json::Value::Bool(true);
            component.as_object_mut().map(|fields| {
                fields.remove("cachedVersion");
                fields.remove("cachedName");
                fields.remove("cachedRequires");
                fields.remove("cachedConflicts");
            });
            has_minecraft = true;
        } else if let Some(loader_version) = desired_loaders.get(uid) {
            component["version"] = serde_json::Value::String(loader_version.clone());
            component["important"] = serde_json::Value::Bool(true);
            component.as_object_mut().map(|fields| {
                fields.remove("cachedVersion");
                fields.remove("cachedName");
                fields.remove("cachedRequires");
                fields.remove("cachedConflicts");
            });
        }
    }
    if !has_minecraft {
        components.push(serde_json::json!({"uid":"net.minecraft","version":minecraft_version,"important":true}));
    }
    for (uid, loader_version) in &desired_loaders {
        if !components.iter().any(|component| component.get("uid").and_then(|value| value.as_str()) == Some(uid.as_str())) {
            components.push(serde_json::json!({"uid":uid,"version":loader_version,"important":true}));
        }
    }
    let updated_mmc_pack = serde_json::to_vec_pretty(&mmc_pack).map_err(|error| error.to_string())?;

    let game_dir = prism_game_directory(&instance_dir);
    if !game_dir.is_dir() {
        fs::create_dir_all(&game_dir).map_err(|error| error.to_string())?;
    }
    let canonical_game_dir = fs::canonicalize(&game_dir).map_err(|error| error.to_string())?;
    let timestamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let backup_dir = instance_dir.join("backups").join(format!("modpack-update-{timestamp}"));
    let stage_root = instance_dir.join(".kami-modpack-update-tmp");
    if let Ok(metadata) = fs::symlink_metadata(&stage_root) {
        if metadata.file_type().is_symlink() { return Err("Le dossier temporaire de mise à jour est un lien symbolique.".to_string()); }
        fs::remove_dir_all(&stage_root).map_err(|error| error.to_string())?;
    }
    fs::create_dir_all(&stage_root).map_err(|error| error.to_string())?;

    let mut staged_files = HashMap::<String, String>::new();
    let mut total_staged_bytes = 0u64;
    let manifest_files = manifest.get("files").and_then(|value| value.as_array())
        .ok_or_else(|| "Le manifeste ne contient pas de liste de fichiers.".to_string())?;
    if manifest_files.len() > 5_000 {
        let _ = fs::remove_dir_all(&stage_root);
        return Err("Le modpack contient trop de fichiers (limite 5 000).".to_string());
    }

    for file in manifest_files {
        let Some(relative_raw) = file.get("path").and_then(|value| value.as_str()) else {
            let _ = fs::remove_dir_all(&stage_root);
            return Err("Un chemin de fichier est absent du manifeste.".to_string());
        };
        let relative = match prism_safe_modpack_relative_path(relative_raw) {
            Ok(path) => path,
            Err(error) => { let _ = fs::remove_dir_all(&stage_root); return Err(error); }
        };
        let env_client = file.get("env").and_then(|value| value.get("client")).and_then(|value| value.as_str());
        if env_client == Some("unsupported") { continue; }
        let optional = env_client == Some("optional");
        let target_relative = if optional {
            PathBuf::from(format!("{}.disabled", relative.to_string_lossy()))
        } else {
            relative
        };
        let hashes = file.get("hashes").and_then(|value| value.as_object())
            .ok_or_else(|| "Un fichier du manifeste ne contient pas ses empreintes.".to_string())?;
        let expected_sha512 = hashes.get("sha512").and_then(|value| value.as_str())
            .ok_or_else(|| "Une empreinte SHA-512 est absente du manifeste.".to_string())?.to_ascii_lowercase();
        if expected_sha512.len() != 128 || !expected_sha512.chars().all(|character| character.is_ascii_hexdigit()) {
            let _ = fs::remove_dir_all(&stage_root);
            return Err("Une empreinte SHA-512 du modpack est invalide.".to_string());
        }
        let downloads = file.get("downloads").and_then(|value| value.as_array())
            .ok_or_else(|| "Un fichier du modpack ne possède aucune URL de téléchargement.".to_string())?;
        let mut downloaded: Option<Vec<u8>> = None;
        for candidate in downloads {
            let Some(url) = candidate.as_str() else { continue; };
            if !prism_modrinth_download_url_is_allowed(url) { continue; }
            let response = match client.get(url).send().await { Ok(response) => response, Err(_) => continue };
            if !prism_modrinth_download_url_is_allowed(response.url().as_str()) { continue; }
            if !response.status().is_success()
                || response.content_length().map(|length| length > 512 * 1024 * 1024).unwrap_or(false) {
                continue;
            }
            let bytes = match response.bytes().await { Ok(bytes) => bytes, Err(_) => continue };
            if bytes.is_empty() || bytes.len() > 512 * 1024 * 1024 { continue; }
            if prism_sha512_hex(&bytes) == expected_sha512 {
                downloaded = Some(bytes.to_vec());
                break;
            }
        }
        let Some(bytes) = downloaded else {
            let _ = fs::remove_dir_all(&stage_root);
            return Err(format!("Impossible de télécharger ou vérifier le fichier du modpack : {}", target_relative.display()));
        };
        total_staged_bytes = total_staged_bytes.saturating_add(bytes.len() as u64);
        if total_staged_bytes > 3 * 1024 * 1024 * 1024 {
            let _ = fs::remove_dir_all(&stage_root);
            return Err("Le contenu du modpack dépasse la limite de 3 Go.".to_string());
        }
        let stage_target = stage_root.join(&target_relative);
        if let Some(parent) = stage_target.parent() { fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
        fs::write(&stage_target, &bytes).map_err(|error| error.to_string())?;
        staged_files.insert(target_relative.to_string_lossy().to_string(), expected_sha512);
    }

    // Apply client overrides. Server-only overrides are intentionally ignored by a desktop client.
    for index in 0..archive.len() {
        let (name, is_dir) = {
            let entry = archive.by_index(index).map_err(|error| error.to_string())?;
            (entry.name().to_string(), entry.is_dir())
        };
        if is_dir { continue; }
        let prefix = if name.starts_with("overrides/") { "overrides/" }
            else if name.starts_with("client-overrides/") { "client-overrides/" }
            else { continue; };
        let relative_raw = &name[prefix.len()..];
        let relative = match prism_safe_modpack_relative_path(relative_raw) {
            Ok(path) => path,
            Err(error) => { let _ = fs::remove_dir_all(&stage_root); return Err(error); }
        };
        let mut entry = archive.by_index(index).map_err(|error| error.to_string())?;
        if entry.size() > 128 * 1024 * 1024 {
            let _ = fs::remove_dir_all(&stage_root);
            return Err(format!("Un fichier d'override est trop volumineux : {relative_raw}"));
        }
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).map_err(|error| error.to_string())?;
        total_staged_bytes = total_staged_bytes.saturating_add(bytes.len() as u64);
        if total_staged_bytes > 3 * 1024 * 1024 * 1024 {
            let _ = fs::remove_dir_all(&stage_root);
            return Err("Le contenu du modpack dépasse la limite de 3 Go.".to_string());
        }
        let stage_target = stage_root.join(&relative);
        if let Some(parent) = stage_target.parent() { fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
        fs::write(&stage_target, &bytes).map_err(|error| error.to_string())?;
        staged_files.insert(relative.to_string_lossy().to_string(), prism_sha512_hex(&bytes));
    }

    let managed_files_path = instance_dir.join(".kami-modpack-managed.json");
    let mut previous_managed: HashMap<String, String> = fs::read_to_string(&managed_files_path)
        .ok().and_then(|raw| serde_json::from_str(&raw).ok()).unwrap_or_default();

    // Existing Prism-managed packs predate Kami's ownership index. Rebuild that
    // index from Prism's saved Modrinth manifest and override lists so old pack
    // files can be removed safely without touching user-edited files.
    if previous_managed.is_empty() {
        let mrpack_dir = instance_dir.join("mrpack");
        if let Ok(raw) = fs::read_to_string(mrpack_dir.join("modrinth.index.json")) {
            if let Ok(old_manifest) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(old_files) = old_manifest.get("files").and_then(|value| value.as_array()) {
                    for old_file in old_files {
                        let Some(path) = old_file.get("path").and_then(|value| value.as_str()) else { continue; };
                        let Ok(relative) = prism_safe_modpack_relative_path(path) else { continue; };
                        let client_env = old_file.get("env").and_then(|value| value.get("client")).and_then(|value| value.as_str());
                        if client_env == Some("unsupported") { continue; }
                        let tracked_path = if client_env == Some("optional") {
                            PathBuf::from(format!("{}.disabled", relative.to_string_lossy()))
                        } else {
                            relative
                        };
                        let Some(hash) = old_file.get("hashes").and_then(|value| value.get("sha512")).and_then(|value| value.as_str()) else { continue; };
                        let normalized_hash = hash.to_ascii_lowercase();
                        if normalized_hash.len() == 128 && normalized_hash.chars().all(|character| character.is_ascii_hexdigit()) {
                            previous_managed.insert(tracked_path.to_string_lossy().to_string(), normalized_hash);
                        }
                    }
                }
            }
        }
    }

    // Keep a metadata snapshot so the user can restore the previous pack profile
    // even when a new release changes Minecraft or its loader.
    fs::create_dir_all(&backup_dir).map_err(|error| format!("Impossible de créer la sauvegarde du modpack : {error}"))?;
    let instance_cfg_path = instance_dir.join("instance.cfg");
    let old_manifest_path = instance_dir.join("mrpack").join("modrinth.index.json");
    for (source, relative_backup) in [
        (mmc_pack_path.as_path(), Path::new("mmc-pack.json")),
        (instance_cfg_path.as_path(), Path::new("instance.cfg")),
        (old_manifest_path.as_path(), Path::new("mrpack/modrinth.index.json")),
        (managed_files_path.as_path(), Path::new(".kami-modpack-managed.json")),
    ] {
        if source.is_file() {
            let destination = backup_dir.join(relative_backup);
            if let Some(parent) = destination.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            fs::copy(source, destination).map_err(|error| error.to_string())?;
        }
    }

    // Remove old pack-owned files only when their contents still match the old pack.
    // User-edited or manually added files are kept.
    for (relative_raw, old_hash) in &previous_managed {
        if staged_files.get(relative_raw) == Some(old_hash) { continue; }
        let relative = match prism_safe_modpack_relative_path(relative_raw) {
            Ok(path) => path,
            Err(_) => continue,
        };
        let target = match prism_safe_modpack_target(&game_dir, &relative) {
            Ok(path) => path,
            Err(_) => continue,
        };
        if !target.is_file() { continue; }
        let current = match fs::read(&target) { Ok(bytes) => prism_sha512_hex(&bytes), Err(_) => continue };
        if &current == old_hash {
            fs::remove_file(&target).map_err(|error| format!("Impossible de retirer l'ancien fichier {} : {error}", relative.display()))?;
        }
    }

    // Install staged pack files, backing up any local file that would be replaced.
    for (relative_raw, new_hash) in &staged_files {
        let relative = prism_safe_modpack_relative_path(relative_raw)?;
        let target = prism_safe_modpack_target(&game_dir, &relative)?;
        if target.is_file() {
            let current = fs::read(&target).map(|bytes| prism_sha512_hex(&bytes)).unwrap_or_default();
            if &current == new_hash { continue; }
            let backup_target = backup_dir.join(&relative);
            if let Some(parent) = backup_target.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            fs::copy(&target, &backup_target).map_err(|error| format!("Impossible de sauvegarder {} : {error}", relative.display()))?;
            fs::remove_file(&target).map_err(|error| error.to_string())?;
        } else if target.exists() {
            return Err(format!("La destination n'est pas un fichier ordinaire : {}", relative.display()));
        }
        let staged = stage_root.join(&relative);
        if let Some(parent) = target.parent() {
            let canonical_parent = fs::canonicalize(parent).map_err(|error| error.to_string())?;
            if !canonical_parent.starts_with(&canonical_game_dir) {
                return Err("Un dossier de destination sort du dossier Minecraft.".to_string());
            }
        }
        fs::copy(&staged, &target).map_err(|error| format!("Impossible d'installer {} : {error}", relative.display()))?;
    }

    // Update the launcher component profile from the modpack manifest.
    if let Some(parent) = mmc_pack_path.parent() { fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
    fs::write(&mmc_pack_path, &updated_mmc_pack).map_err(|error| format!("Impossible de mettre à jour mmc-pack.json : {error}"))?;

    // Prism fetches fresh component metadata when a managed loader patch file is absent.
    let patches_dir = instance_dir.join("patches");
    for (uid, old_version) in old_loader_versions {
        let new_version = desired_loaders.get(&uid);
        if new_version.map(String::as_str) != Some(old_version.as_str()) {
            let patch_file = patches_dir.join(format!("{uid}.json"));
            if patch_file.is_file() {
                let backup_target = backup_dir.join("patches").join(format!("{uid}.json"));
                if let Some(parent) = backup_target.parent() { fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
                fs::copy(&patch_file, &backup_target).map_err(|error| error.to_string())?;
                fs::remove_file(&patch_file).map_err(|error| error.to_string())?;
            }
        }
    }

    let mrpack_dir = instance_dir.join("mrpack");
    fs::create_dir_all(&mrpack_dir).map_err(|error| error.to_string())?;
    fs::write(mrpack_dir.join("modrinth.index.json"), &manifest_bytes).map_err(|error| error.to_string())?;
    let managed_json = serde_json::to_vec_pretty(&staged_files).map_err(|error| error.to_string())?;
    fs::write(&managed_files_path, managed_json).map_err(|error| error.to_string())?;

    let cfg_path = instance_dir.join("instance.cfg");
    let cfg_contents = fs::read_to_string(&cfg_path).map_err(|error| error.to_string())?;
    let updated_cfg = prism_update_ini_value(&cfg_contents, &[
        ("ManagedPack", "true"),
        ("ManagedPackType", "modrinth"),
        ("ManagedPackID", &project_id),
        ("ManagedPackName", &manifest_name),
        ("ManagedPackVersionID", &version_id),
        ("ManagedPackVersionName", &version_name),
    ]);
    fs::write(&cfg_path, updated_cfg).map_err(|error| error.to_string())?;

    let _ = fs::remove_dir_all(&stage_root);
    Ok(format!("Modpack mis à jour vers {version_name}. Minecraft est maintenant configuré en {minecraft_version}."))
}

#[tauri::command]
pub async fn update_prism_instance_mod(game_id: String, file_name: String) -> Result<String, String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    if prism_managed_pack_metadata(&instance_dir).is_some() {
        return Err("Les mods d'un modpack géré ne peuvent pas être mis à jour individuellement. Mets à jour le modpack complet.".to_string());
    }
    let details = get_prism_instance_details(game_id.clone()).await
        .ok_or_else(|| "Impossible de lire les mods de cette instance.".to_string())?;
    let installed = details.mods.iter().find(|item| item.file_name == file_name)
        .ok_or_else(|| "Ce mod n'est plus installé ou n'est pas reconnu par Modrinth.".to_string())?;
    let project_id = installed.project_id.as_deref()
        .ok_or_else(|| "Ce fichier n'est pas associé à un projet Modrinth.".to_string())?;
    let current_version = installed.version.clone();
    let target_dir = prism_instance_section_dir(&instance_dir, "mods")?;
    let (minecraft_version, mod_loader) = prism_loader_metadata(&instance_dir);
    let loaders: Vec<&str> = mod_loader.as_deref().map(|loader| {
        let lower = loader.to_ascii_lowercase();
        if lower.contains("fabric") { vec!["fabric"] }
        else if lower.contains("neoforge") { vec!["neoforge"] }
        else if lower.contains("forge") { vec!["forge"] }
        else if lower.contains("quilt") { vec!["quilt"] }
        else { Vec::new() }
    }).unwrap_or_default();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .user_agent("KamiLauncher/2.0.0 (https://kami-launcher.vercel.app)")
        .build().map_err(|error| error.to_string())?;
    let mut request = client.get(format!("https://api.modrinth.com/v2/project/{project_id}/version"));
    if let Some(version) = minecraft_version.as_deref() {
        let versions = serde_json::to_string(&vec![version]).map_err(|error| error.to_string())?;
        request = request.query(&[("game_versions", versions)]);
    }
    if !loaders.is_empty() {
        let loader_json = serde_json::to_string(&loaders).map_err(|error| error.to_string())?;
        request = request.query(&[("loaders", loader_json)]);
    }
    let response = request.send().await.map_err(|error| error.to_string())?;
    if !response.status().is_success() { return Err(format!("Modrinth a répondu avec le statut {}.", response.status())); }
    let versions: Vec<serde_json::Value> = response.json().await.map_err(|error| error.to_string())?;
    let version = versions.first().ok_or_else(|| "Aucune mise à jour compatible disponible.".to_string())?;
    let version_number = version.get("version_number").and_then(|v| v.as_str()).unwrap_or("unknown");
    if current_version.as_deref() == Some(version_number) {
        return Ok("Ce mod est déjà à jour.".to_string());
    }
    let file = version.get("files").and_then(|v| v.as_array())
        .and_then(|files| files.iter().find(|file| file.get("primary").and_then(|v| v.as_bool()) == Some(true)).or_else(|| files.first()))
        .ok_or_else(|| "Aucun fichier disponible pour cette mise à jour.".to_string())?;
    let url = file.get("url").and_then(|v| v.as_str()).ok_or_else(|| "URL de téléchargement absente.".to_string())?;
    let new_name = file.get("filename").and_then(|v| v.as_str()).ok_or_else(|| "Nom de fichier absent.".to_string())?;
    if new_name.contains('/') || new_name.contains('\\') || !new_name.to_ascii_lowercase().ends_with(".jar") {
        return Err("Nom de fichier de mise à jour invalide.".to_string());
    }
    let current_path = prism_safe_child(&target_dir, &file_name)?;
    let destination = target_dir.join(new_name);
    if destination.exists() && destination != current_path {
        return Err("Le fichier de destination existe déjà; il ne sera pas écrasé.".to_string());
    }
    let download = client.get(url).send().await.map_err(|error| error.to_string())?;
    if !download.status().is_success() { return Err(format!("Échec du téléchargement ({})", download.status())); }
    let bytes = download.bytes().await.map_err(|error| error.to_string())?;
    if bytes.is_empty() || bytes.len() > 512 * 1024 * 1024 { return Err("Taille de mise à jour invalide.".to_string()); }
    let temporary = target_dir.join(format!(".{new_name}.kami-update"));
    let backup = target_dir.join(format!(".{file_name}.kami-backup"));
    fs::write(&temporary, &bytes).map_err(|error| error.to_string())?;
    if let Err(error) = fs::rename(&current_path, &backup) {
        let _ = fs::remove_file(&temporary);
        return Err(format!("Impossible de préparer le remplacement du mod: {error}"));
    }
    if let Err(error) = fs::rename(&temporary, &destination) {
        let _ = fs::rename(&backup, &current_path);
        let _ = fs::remove_file(&temporary);
        return Err(format!("Impossible d'installer la mise à jour: {error}"));
    }
    let _ = fs::remove_file(&backup);
    Ok(format!("Mod mis à jour vers {version_number}."))
}

#[tauri::command]
pub fn read_prism_instance_config(game_id: String) -> Result<String, String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    let path = instance_dir.join("instance.cfg");
    match fs::read_to_string(path) {
        Ok(contents) if contents.len() <= 1024 * 1024 => Ok(contents),
        Ok(_) => Err("Le fichier instance.cfg dépasse la limite de 1 Mo.".to_string()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn save_prism_instance_config(game_id: String, contents: String) -> Result<(), String> {
    if contents.len() > 1024 * 1024 { return Err("Le fichier de configuration dépasse la limite de 1 Mo.".to_string()); }
    let instance_dir = resolve_prism_instance(&game_id)?;
    fs::write(instance_dir.join("instance.cfg"), contents)
        .map_err(|error| format!("Impossible d'enregistrer instance.cfg: {error}"))
}

#[tauri::command]
pub fn import_prism_instance_file(game_id: String, section: String, source_path: String) -> Result<String, String> {
    if !matches!(section.as_str(), "mods" | "resourcepacks" | "shaderpacks") {
        return Err("Import non disponible dans cette section.".to_string());
    }
    let source = PathBuf::from(source_path);
    if !source.is_file() { return Err("Le fichier sélectionné est introuvable.".to_string()); }
    let extension = source.extension().and_then(|v| v.to_str()).unwrap_or("").to_ascii_lowercase();
    let allowed = match section.as_str() { "mods" => extension == "jar", _ => extension == "zip" || extension == "jar" };
    if !allowed { return Err("Extension de fichier non prise en charge.".to_string()); }
    let file_name = source.file_name().ok_or_else(|| "Nom de fichier invalide.".to_string())?.to_string_lossy().to_string();
    let instance_dir = resolve_prism_instance(&game_id)?;
    let target_dir = prism_instance_section_dir(&instance_dir, &section)?;
    fs::create_dir_all(&target_dir).map_err(|error| error.to_string())?;
    let destination = target_dir.join(&file_name);
    if destination.exists() { return Err("Un fichier portant déjà ce nom existe.".to_string()); }
    fs::copy(&source, &destination).map_err(|error| format!("Impossible d'importer le fichier: {error}"))?;
    Ok(file_name)
}

fn copy_prism_world_tree(source: &Path, destination: &Path) -> Result<(), String> {
    let metadata = fs::symlink_metadata(source).map_err(|error| error.to_string())?;
    if metadata.file_type().is_symlink() { return Err("Les liens symboliques ne sont pas autorisés dans un monde importé.".to_string()); }
    if metadata.is_dir() {
        fs::create_dir_all(destination).map_err(|error| error.to_string())?;
        for entry in fs::read_dir(source).map_err(|error| error.to_string())? {
            let entry = entry.map_err(|error| error.to_string())?;
            copy_prism_world_tree(&entry.path(), &destination.join(entry.file_name()))?;
        }
    } else if metadata.is_file() {
        if let Some(parent) = destination.parent() { fs::create_dir_all(parent).map_err(|error| error.to_string())?; }
        fs::copy(source, destination).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn import_prism_instance_world(game_id: String, source_path: String) -> Result<String, String> {
    let source = PathBuf::from(source_path);
    if !source.is_dir() { return Err("Sélectionne le dossier décompressé d'un monde Minecraft.".to_string()); }
    let name = source.file_name().ok_or_else(|| "Nom du monde invalide.".to_string())?.to_string_lossy().to_string();
    if name.trim().is_empty() || name == "." || name == ".." || name.contains('/') || name.contains('\\') {
        return Err("Nom du monde invalide.".to_string());
    }
    let instance_dir = resolve_prism_instance(&game_id)?;
    let saves = prism_instance_section_dir(&instance_dir, "worlds")?;
    fs::create_dir_all(&saves).map_err(|error| error.to_string())?;
    let destination = saves.join(&name);
    if destination.exists() { return Err("Un monde portant déjà ce nom existe.".to_string()); }
    copy_prism_world_tree(&source, &destination)?;
    Ok(name)
}

fn add_prism_world_to_zip<W: std::io::Write + std::io::Seek>(
    archive: &mut zip::ZipWriter<W>,
    root: &Path,
    current: &Path,
) -> Result<(), String> {
    let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let entries = fs::read_dir(current).map_err(|error| error.to_string())?;
    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        let metadata = fs::symlink_metadata(&path).map_err(|error| error.to_string())?;
        if metadata.file_type().is_symlink() { continue; }
        let relative = path.strip_prefix(root).map_err(|error| error.to_string())?.to_string_lossy().replace('\\', "/");
        if metadata.is_dir() {
            archive.add_directory(format!("{relative}/"), options).map_err(|error| error.to_string())?;
            add_prism_world_to_zip(archive, root, &path)?;
        } else if metadata.is_file() {
            archive.start_file(relative, options).map_err(|error| error.to_string())?;
            let mut file = fs::File::open(&path).map_err(|error| error.to_string())?;
            std::io::copy(&mut file, archive).map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn backup_prism_instance_world(game_id: String, world_name: String) -> Result<String, String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    let saves = prism_instance_section_dir(&instance_dir, "worlds")?;
    let world_dir = prism_safe_child(&saves, &world_name)?;
    if !world_dir.is_dir() { return Err("Le monde sélectionné est introuvable.".to_string()); }
    let backups = instance_dir.join("backups");
    fs::create_dir_all(&backups).map_err(|error| error.to_string())?;
    let timestamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let archive_name = format!("{}-{timestamp}.zip", world_name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect::<String>());
    let output = fs::File::create(backups.join(&archive_name)).map_err(|error| error.to_string())?;
    let mut archive = zip::ZipWriter::new(output);
    add_prism_world_to_zip(&mut archive, &world_dir, &world_dir)?;
    archive.finish().map_err(|error| error.to_string())?;
    Ok(archive_name)
}

#[tauri::command]
pub fn read_prism_instance_options(game_id: String) -> Result<String, String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    let path = prism_game_directory(&instance_dir).join("options.txt");
    match fs::read_to_string(path) {
        Ok(contents) if contents.len() <= 1024 * 1024 => Ok(contents),
        Ok(_) => Err("Le fichier options.txt dépasse la limite de 1 Mo.".to_string()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn save_prism_instance_options(game_id: String, contents: String) -> Result<(), String> {
    if contents.len() > 1024 * 1024 { return Err("Le fichier de paramètres dépasse la limite de 1 Mo.".to_string()); }
    let instance_dir = resolve_prism_instance(&game_id)?;
    let path = prism_game_directory(&instance_dir).join("options.txt");
    fs::write(path, contents).map_err(|error| format!("Impossible d'enregistrer options.txt: {error}"))
}

#[tauri::command]
pub fn get_prism_instance_console_log(game_id: String) -> Result<String, String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    let path = prism_instance_section_dir(&instance_dir, "logs")?.join("latest.log");
    match fs::read_to_string(path) {
        Ok(contents) => {
            const MAX_TAIL: usize = 350_000;
            if contents.len() <= MAX_TAIL { Ok(contents) }
            else {
                let start = contents.len() - MAX_TAIL;
                let boundary = contents.char_indices().find(|(index, _)| *index >= start).map(|(index, _)| index).unwrap_or(start);
                Ok(contents[boundary..].to_string())
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub async fn upload_prism_instance_console_log(game_id: String) -> Result<String, String> {
    let contents = get_prism_instance_console_log(game_id)?;
    if contents.trim().is_empty() { return Err("La console ne contient aucun journal à envoyer.".to_string()); }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .user_agent("KamiLauncher/2.0.0")
        .build().map_err(|error| error.to_string())?;
    let response = client.post("https://api.mclo.gs/1/log")
        .form(&[("content", contents.as_str())])
        .send().await.map_err(|error| error.to_string())?;
    if !response.status().is_success() { return Err(format!("Échec de l'envoi du journal ({})", response.status())); }
    let value: serde_json::Value = response.json().await.map_err(|error| error.to_string())?;
    if value.get("success").and_then(|v| v.as_bool()) != Some(true) {
        return Err(value.get("error").and_then(|v| v.as_str()).unwrap_or("Le service de partage a refusé le journal.").to_string());
    }
    value.get("url").and_then(|v| v.as_str()).map(str::to_string)
        .ok_or_else(|| "Le service n'a pas retourné de lien.".to_string())
}

/* A small NBT reader/writer keeps servers.dat compatible with vanilla Minecraft. */
#[derive(Clone)]
enum PrismNbtValue {
    End, Byte(i8), Short(i16), Int(i32), Long(i64), Float(u32), Double(u64),
    ByteArray(Vec<i8>), String(String), List(u8, Vec<PrismNbtValue>),
    Compound(Vec<PrismNbtTag>), IntArray(Vec<i32>), LongArray(Vec<i64>),
}
#[derive(Clone)]
struct PrismNbtTag { id: u8, name: String, value: PrismNbtValue }

fn prism_nbt_string_read(reader: &mut impl std::io::Read) -> Result<String, String> {
    let mut length = [0u8; 2];
    reader.read_exact(&mut length).map_err(|error| error.to_string())?;
    let length = u16::from_be_bytes(length) as usize;
    let mut bytes = vec![0u8; length];
    reader.read_exact(&mut bytes).map_err(|error| error.to_string())?;
    String::from_utf8(bytes).map_err(|error| error.to_string())
}
fn prism_nbt_string_write(writer: &mut impl std::io::Write, value: &str) -> Result<(), String> {
    let bytes = value.as_bytes();
    if bytes.len() > u16::MAX as usize { return Err("Chaîne NBT trop longue.".to_string()); }
    writer.write_all(&(bytes.len() as u16).to_be_bytes()).map_err(|error| error.to_string())?;
    writer.write_all(bytes).map_err(|error| error.to_string())
}
fn prism_nbt_read_value(reader: &mut impl std::io::Read, id: u8, depth: usize) -> Result<PrismNbtValue, String> {
    if depth > 64 { return Err("Structure NBT trop profonde.".to_string()); }
    fn bytes<const N: usize>(reader: &mut impl std::io::Read) -> Result<[u8; N], String> {
        let mut bytes = [0u8; N];
        std::io::Read::read_exact(reader, &mut bytes).map_err(|error| error.to_string())?;
        Ok(bytes)
    }
    let length = |reader: &mut dyn std::io::Read| -> Result<usize, String> {
        let mut raw = [0u8; 4]; reader.read_exact(&mut raw).map_err(|error| error.to_string())?;
        let value = i32::from_be_bytes(raw);
        if value < 0 || value as usize > 32 * 1024 * 1024 { return Err("Longueur NBT invalide.".to_string()); }
        Ok(value as usize)
    };
    Ok(match id {
        0 => PrismNbtValue::End,
        1 => PrismNbtValue::Byte(i8::from_be_bytes(bytes::<1>(reader)?)),
        2 => PrismNbtValue::Short(i16::from_be_bytes(bytes::<2>(reader)?)),
        3 => PrismNbtValue::Int(i32::from_be_bytes(bytes::<4>(reader)?)),
        4 => PrismNbtValue::Long(i64::from_be_bytes(bytes::<8>(reader)?)),
        5 => PrismNbtValue::Float(u32::from_be_bytes(bytes::<4>(reader)?)),
        6 => PrismNbtValue::Double(u64::from_be_bytes(bytes::<8>(reader)?)),
        7 => { let n = length(reader)?; let mut data = vec![0u8; n]; reader.read_exact(&mut data).map_err(|error| error.to_string())?; PrismNbtValue::ByteArray(data.into_iter().map(|v| v as i8).collect()) },
        8 => PrismNbtValue::String(prism_nbt_string_read(reader)?),
        9 => {
            let element_id = bytes::<1>(reader)?[0]; let n = length(reader)?;
            if element_id == 0 && n > 0 { return Err("Liste NBT invalide.".to_string()); }
            let mut values = Vec::with_capacity(n);
            for _ in 0..n { values.push(prism_nbt_read_value(reader, element_id, depth + 1)?); }
            PrismNbtValue::List(element_id, values)
        }
        10 => {
            let mut tags = Vec::new();
            loop {
                let child_id = bytes::<1>(reader)?[0];
                if child_id == 0 { break; }
                let name = prism_nbt_string_read(reader)?;
                let value = prism_nbt_read_value(reader, child_id, depth + 1)?;
                tags.push(PrismNbtTag { id: child_id, name, value });
                if tags.len() > 100_000 { return Err("Compound NBT trop volumineux.".to_string()); }
            }
            PrismNbtValue::Compound(tags)
        }
        11 => { let n = length(reader)?; let mut values = Vec::with_capacity(n); for _ in 0..n { values.push(i32::from_be_bytes(bytes::<4>(reader)?)); } PrismNbtValue::IntArray(values) },
        12 => { let n = length(reader)?; let mut values = Vec::with_capacity(n); for _ in 0..n { values.push(i64::from_be_bytes(bytes::<8>(reader)?)); } PrismNbtValue::LongArray(values) },
        _ => return Err(format!("Type NBT inconnu: {id}")),
    })
}
fn prism_nbt_write_value(writer: &mut impl std::io::Write, id: u8, value: &PrismNbtValue) -> Result<(), String> {
    fn write_len(writer: &mut impl std::io::Write, len: usize) -> Result<(), String> {
        if len > i32::MAX as usize { return Err("Tableau NBT trop volumineux.".to_string()); }
        std::io::Write::write_all(writer, &(len as i32).to_be_bytes()).map_err(|error| error.to_string())
    }
    match (id, value) {
        (0, PrismNbtValue::End) => {},
        (1, PrismNbtValue::Byte(v)) => writer.write_all(&v.to_be_bytes()).map_err(|error| error.to_string())?,
        (2, PrismNbtValue::Short(v)) => writer.write_all(&v.to_be_bytes()).map_err(|error| error.to_string())?,
        (3, PrismNbtValue::Int(v)) => writer.write_all(&v.to_be_bytes()).map_err(|error| error.to_string())?,
        (4, PrismNbtValue::Long(v)) => writer.write_all(&v.to_be_bytes()).map_err(|error| error.to_string())?,
        (5, PrismNbtValue::Float(v)) => writer.write_all(&v.to_be_bytes()).map_err(|error| error.to_string())?,
        (6, PrismNbtValue::Double(v)) => writer.write_all(&v.to_be_bytes()).map_err(|error| error.to_string())?,
        (7, PrismNbtValue::ByteArray(values)) => { write_len(writer, values.len())?; for value in values { writer.write_all(&value.to_be_bytes()).map_err(|error| error.to_string())?; } },
        (8, PrismNbtValue::String(value)) => prism_nbt_string_write(writer, value)?,
        (9, PrismNbtValue::List(element_id, values)) => { writer.write_all(&[*element_id]).map_err(|error| error.to_string())?; write_len(writer, values.len())?; for value in values { prism_nbt_write_value(writer, *element_id, value)?; } },
        (10, PrismNbtValue::Compound(tags)) => { for tag in tags { writer.write_all(&[tag.id]).map_err(|error| error.to_string())?; prism_nbt_string_write(writer, &tag.name)?; prism_nbt_write_value(writer, tag.id, &tag.value)?; } writer.write_all(&[0]).map_err(|error| error.to_string())?; },
        (11, PrismNbtValue::IntArray(values)) => { write_len(writer, values.len())?; for value in values { writer.write_all(&value.to_be_bytes()).map_err(|error| error.to_string())?; } },
        (12, PrismNbtValue::LongArray(values)) => { write_len(writer, values.len())?; for value in values { writer.write_all(&value.to_be_bytes()).map_err(|error| error.to_string())?; } },
        _ => return Err("Structure NBT incompatible.".to_string()),
    }
    Ok(())
}
fn prism_nbt_find_string<'a>(tags: &'a [PrismNbtTag], key: &str) -> Option<&'a str> {
    tags.iter().find(|tag| tag.name == key).and_then(|tag| if let PrismNbtValue::String(value) = &tag.value { Some(value.as_str()) } else { None })
}
fn prism_nbt_set_string(tags: &mut Vec<PrismNbtTag>, key: &str, value: String) {
    if let Some(tag) = tags.iter_mut().find(|tag| tag.name == key) {
        tag.id = 8; tag.value = PrismNbtValue::String(value);
    } else { tags.push(PrismNbtTag { id: 8, name: key.to_string(), value: PrismNbtValue::String(value) }); }
}
fn read_prism_servers(path: &Path) -> Result<(String, Vec<PrismNbtTag>), String> {
    if !path.exists() { return Ok((String::new(), Vec::new())); }
    let bytes = fs::read(path).map_err(|error| error.to_string())?;
    let mut decoder = flate2::read::GzDecoder::new(bytes.as_slice());
    let mut decoded = Vec::new();
    use std::io::Read;
    decoder.read_to_end(&mut decoded).map_err(|error| format!("servers.dat invalide: {error}"))?;
    if decoded.len() > 32 * 1024 * 1024 { return Err("servers.dat est trop volumineux.".to_string()); }
    let mut cursor = std::io::Cursor::new(decoded);
    let mut id = [0u8; 1]; cursor.read_exact(&mut id).map_err(|error| error.to_string())?;
    if id[0] != 10 { return Err("Le fichier servers.dat n'est pas un compound NBT.".to_string()); }
    let root_name = prism_nbt_string_read(&mut cursor)?;
    let value = prism_nbt_read_value(&mut cursor, 10, 0)?;
    match value { PrismNbtValue::Compound(tags) => Ok((root_name, tags)), _ => Err("Racine NBT invalide.".to_string()) }
}
fn write_prism_servers(path: &Path, root_name: &str, tags: &[PrismNbtTag]) -> Result<(), String> {
    use std::io::Write;
    let mut raw = Vec::new();
    raw.write_all(&[10]).map_err(|error| error.to_string())?;
    prism_nbt_string_write(&mut raw, root_name)?;
    prism_nbt_write_value(&mut raw, 10, &PrismNbtValue::Compound(tags.to_vec()))?;
    let file = fs::File::create(path).map_err(|error| error.to_string())?;
    let mut encoder = flate2::write::GzEncoder::new(file, flate2::Compression::default());
    encoder.write_all(&raw).map_err(|error| error.to_string())?;
    encoder.finish().map_err(|error| error.to_string())?;
    Ok(())
}
fn prism_server_list(tags: &[PrismNbtTag]) -> Vec<PrismServerEntry> {
    let Some(tag) = tags.iter().find(|tag| tag.name == "servers") else { return Vec::new(); };
    let PrismNbtValue::List(10, items) = &tag.value else { return Vec::new(); };
    items.iter().filter_map(|item| {
        let PrismNbtValue::Compound(fields) = item else { return None; };
        Some(PrismServerEntry { name: prism_nbt_find_string(fields, "name").unwrap_or("Minecraft Server").to_string(), address: prism_nbt_find_string(fields, "ip")?.to_string() })
    }).collect()
}

#[tauri::command]
pub fn get_prism_instance_servers(game_id: String) -> Result<Vec<PrismServerEntry>, String> {
    let instance_dir = resolve_prism_instance(&game_id)?;
    let path = prism_game_directory(&instance_dir).join("servers.dat");
    let (_root_name, tags) = read_prism_servers(&path)?;
    Ok(prism_server_list(&tags))
}

#[tauri::command]
pub fn save_prism_instance_servers(game_id: String, servers: Vec<PrismServerEntry>) -> Result<(), String> {
    if servers.len() > 500 { return Err("Trop de serveurs (maximum 500).".to_string()); }
    for server in &servers {
        if server.name.trim().is_empty() || server.name.len() > 128 || server.address.trim().is_empty() || server.address.len() > 255 ||
            server.name.contains('\0') || server.address.contains('\0') || server.address.chars().any(char::is_whitespace) {
            return Err("Chaque serveur doit avoir un nom et une adresse valides.".to_string());
        }
    }
    let instance_dir = resolve_prism_instance(&game_id)?;
    let path = prism_game_directory(&instance_dir).join("servers.dat");
    let (root_name, mut tags) = read_prism_servers(&path)?;
    let old_entries = tags.iter().find(|tag| tag.name == "servers").and_then(|tag| {
        if let PrismNbtValue::List(10, values) = &tag.value { Some(values.clone()) } else { None }
    }).unwrap_or_default();
    let mut new_entries = Vec::new();
    for server in servers {
        let existing = old_entries.iter().find_map(|value| {
            let PrismNbtValue::Compound(fields) = value else { return None; };
            (prism_nbt_find_string(fields, "ip") == Some(server.address.as_str())).then_some(fields.clone())
        });
        let mut fields = existing.unwrap_or_else(|| vec![
            PrismNbtTag { id: 1, name: "hideAddress".to_string(), value: PrismNbtValue::Byte(0) }
        ]);
        prism_nbt_set_string(&mut fields, "name", server.name);
        prism_nbt_set_string(&mut fields, "ip", server.address);
        new_entries.push(PrismNbtValue::Compound(fields));
    }
    tags.retain(|tag| tag.name != "servers");
    tags.push(PrismNbtTag { id: 9, name: "servers".to_string(), value: PrismNbtValue::List(10, new_entries) });
    write_prism_servers(&path, &root_name, &tags)
}

#[tauri::command]
pub async fn get_prism_instance_details(game_id: String) -> Option<PrismInstanceDetails> {
    let game = scan_other_launcher_games().into_iter()
        .find(|game| game.id == game_id && game.source == "prism")?;
    let instance_dir = PathBuf::from(game.install_dir.as_deref()?);
    if !instance_dir.is_dir() { return None; }

    let (minecraft_version, mod_loader) = prism_loader_metadata(&instance_dir);
    let mods_dir = prism_mods_dir(&instance_dir);
    let mut local_mods: Vec<(String, u64, String)> = Vec::new();
    if let Ok(entries) = fs::read_dir(&mods_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() || !path.extension().and_then(|v| v.to_str())
                .map(|v| v.eq_ignore_ascii_case("jar")).unwrap_or(false) {
                continue;
            }
            let Ok(bytes) = fs::read(&path) else { continue };
            let size = bytes.len() as u64;
            let hash = format!("{:x}", sha1::Sha1::digest(&bytes));
            let file_name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
            local_mods.push((file_name, size, hash));
        }
    }
    local_mods.sort_by(|a, b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));

    let mut version_by_hash: HashMap<String, (String, Option<String>)> = HashMap::new();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .user_agent("KamiLauncher/2.0.0 (https://kami-launcher.vercel.app)")
        .build().ok();

    if let Some(client) = client.as_ref() {
        let hashes: Vec<String> = local_mods.iter().map(|item| item.2.clone()).collect();
        for batch in hashes.chunks(100) {
            if batch.is_empty() { continue; }
            let response = client.post("https://api.modrinth.com/v2/version_files")
                .json(&serde_json::json!({ "hashes": batch, "algorithm": "sha1" }))
                .send().await;
            let Ok(response) = response else { continue };
            if !response.status().is_success() { continue; }
            let Ok(value) = response.json::<serde_json::Value>().await else { continue };
            if let Some(map) = value.as_object() {
                for (hash, version) in map {
                    let Some(project_id) = version.get("project_id").and_then(|v| v.as_str()) else { continue };
                    let version_number = version.get("version_number").and_then(|v| v.as_str()).map(str::to_string);
                    version_by_hash.insert(hash.clone(), (project_id.to_string(), version_number));
                }
            }
        }
    }

    let mut projects: HashMap<String, (String, Option<String>, Option<String>, Option<String>)> = HashMap::new();
    if let Some(client) = client.as_ref() {
        let mut ids: Vec<String> = version_by_hash.values().map(|v| v.0.clone()).collect();
        ids.sort();
        ids.dedup();
        for batch in ids.chunks(100) {
            if let Ok(ids_json) = serde_json::to_string(batch) {
                if let Ok(response) = client.get("https://api.modrinth.com/v2/projects")
                    .query(&[("ids", ids_json)])
                    .send().await {
                    if response.status().is_success() {
                        if let Ok(value) = response.json::<serde_json::Value>().await {
                            if let Some(items) = value.as_array() {
                                for project in items {
                                    let Some(id) = project.get("id").and_then(|v| v.as_str()) else { continue };
                                    let title = project.get("title").and_then(|v| v.as_str()).unwrap_or(id).to_string();
                                    let description = project.get("description").and_then(|v| v.as_str()).map(str::to_string);
                                    let icon = project.get("icon_url").and_then(|v| v.as_str()).map(str::to_string);
                                    let slug = project.get("slug").and_then(|v| v.as_str()).map(str::to_string);
                                    projects.insert(id.to_string(), (title, description, icon, slug));
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let mut mods = Vec::with_capacity(local_mods.len());
    let mut modrinth_matched = 0usize;
    for (file_name, size_bytes, hash) in local_mods {
        let lookup = version_by_hash.get(&hash);
        let project_id = lookup.map(|v| v.0.clone());
        let version = lookup.and_then(|v| v.1.clone());
        let metadata = project_id.as_ref().and_then(|id| projects.get(id));
        if metadata.is_some() { modrinth_matched += 1; }
        let fallback = Path::new(&file_name).file_stem().unwrap_or_default().to_string_lossy().to_string();
        let (title, description, icon_url, project_url) = if let Some((title, description, icon, slug)) = metadata {
            (title.clone(), description.clone(), icon.clone(), slug.as_ref().map(|s| format!("https://modrinth.com/mod/{s}")))
        } else {
            (fallback, None, None, None)
        };
        mods.push(PrismInstalledMod {
            file_name, size_bytes, title, description, icon_url, project_url, version, project_id,
        });
    }

    let mut modpack = prism_managed_pack_metadata(&instance_dir);
    if let (Some(client), Some(pack)) = (client.as_ref(), modpack.as_mut()) {
        if pack.pack_type.eq_ignore_ascii_case("modrinth") {
            if let Some(project_id) = pack.project_id.as_deref()
                .filter(|id| !id.is_empty() && id.len() <= 100 && id.chars().all(|c| c.is_ascii_alphanumeric())) {
                if let Ok(response) = client.get(format!("https://api.modrinth.com/v2/project/{project_id}")).send().await {
                    if response.status().is_success() {
                        if let Ok(project) = response.json::<serde_json::Value>().await {
                            pack.icon_url = project.get("icon_url").and_then(|value| value.as_str()).map(str::to_string);
                            if let Some(title) = project.get("title").and_then(|value| value.as_str()) {
                                if !title.trim().is_empty() {
                                    pack.name = title.to_string();
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    Some(PrismInstanceDetails {
        size_on_disk: game.size_on_disk,
        minecraft_version,
        mod_loader,
        mods,
        modrinth_matched,
        modpack,
    })
}



#[derive(Debug, Clone, serde::Serialize)]
pub struct PrismInstanceAsset {
    pub file_name: String,
    pub size_bytes: u64,
    pub title: String,
    pub description: Option<String>,
    pub icon_url: Option<String>,
    pub project_url: Option<String>,
    pub version: Option<String>,
    pub project_id: Option<String>,
}

#[derive(Debug, Clone)]
struct CachedPrismAssetMetadata {
    project_id: String,
    version: Option<String>,
    title: String,
    description: Option<String>,
    icon_url: Option<String>,
    slug: Option<String>,
}

static PRISM_ASSET_METADATA_CACHE: OnceLock<Mutex<HashMap<String, Option<CachedPrismAssetMetadata>>>> = OnceLock::new();

#[tauri::command]
pub async fn get_prism_instance_asset_metadata(game_id: String, section: String) -> Result<Vec<PrismInstanceAsset>, String> {
    if !matches!(section.as_str(), "resourcepacks" | "shaderpacks") {
        return Err("Cette section ne prend pas en charge les métadonnées Modrinth.".to_string());
    }
    let instance_dir = resolve_prism_instance(&game_id)?;
    let dir = prism_instance_section_dir(&instance_dir, &section)?;
    if !dir.is_dir() { return Ok(Vec::new()); }

    let mut local = Vec::<(String, u64, String)>::new();
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        if !path.is_file() { continue; }
        let ext = path.extension().and_then(|v| v.to_str()).unwrap_or("").to_ascii_lowercase();
        if !matches!(ext.as_str(), "zip" | "jar") { continue; }
        let bytes = match fs::read(&path) { Ok(v) => v, Err(_) => continue };
        let hash = format!("{:x}", sha1::Sha1::digest(&bytes));
        let name = path.file_name().unwrap_or_default().to_string_lossy().to_string();
        local.push((name, bytes.len() as u64, hash));
    }
    local.sort_by(|a,b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));
    if local.is_empty() { return Ok(Vec::new()); }

    // One shared cache for resource packs and shaders: identical SHA1 hashes
    // reuse the same Modrinth project/version metadata across both tabs.
    let cache = PRISM_ASSET_METADATA_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let mut metadata_by_hash = HashMap::<String, Option<CachedPrismAssetMetadata>>::new();
    if let Ok(guard) = cache.lock() {
        for (_, _, hash) in &local {
            if let Some(cached) = guard.get(hash) {
                metadata_by_hash.insert(hash.clone(), cached.clone());
            }
        }
    }

    let missing_hashes: Vec<String> = local.iter()
        .map(|(_, _, hash)| hash.clone())
        .filter(|hash| !metadata_by_hash.contains_key(hash))
        .collect();

    if !missing_hashes.is_empty() {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(12))
            .user_agent("KamiLauncher/2.0.0 (https://kami-launcher.vercel.app)")
            .build().map_err(|e| e.to_string())?;

        let mut versions = HashMap::<String, (String, Option<String>)>::new();
        for batch in missing_hashes.chunks(100) {
            let response = client.post("https://api.modrinth.com/v2/version_files")
                .json(&serde_json::json!({"hashes": batch, "algorithm": "sha1"}))
                .send().await.map_err(|e| e.to_string())?;
            if !response.status().is_success() { continue; }
            let value: serde_json::Value = response.json().await.map_err(|e| e.to_string())?;
            if let Some(map) = value.as_object() {
                for (hash, version) in map {
                    let Some(project_id) = version.get("project_id").and_then(|v| v.as_str()) else { continue };
                    let version_number = version.get("version_number").and_then(|v| v.as_str()).map(str::to_string);
                    versions.insert(hash.clone(), (project_id.to_string(), version_number));
                }
            }
        }

        let mut ids: Vec<String> = versions.values().map(|v| v.0.clone()).collect();
        ids.sort(); ids.dedup();
        let mut projects = HashMap::<String, (String, Option<String>, Option<String>, Option<String>)>::new();
        for batch in ids.chunks(100) {
            let ids_json = serde_json::to_string(batch).map_err(|e| e.to_string())?;
            let response = client.get("https://api.modrinth.com/v2/projects")
                .query(&[("ids", ids_json)])
                .send().await.map_err(|e| e.to_string())?;
            if !response.status().is_success() { continue; }
            let values: serde_json::Value = response.json().await.map_err(|e| e.to_string())?;
            if let Some(items) = values.as_array() {
                for project in items {
                    let Some(id) = project.get("id").and_then(|v| v.as_str()) else { continue };
                    let title = project.get("title").and_then(|v| v.as_str()).unwrap_or(id).to_string();
                    let description = project.get("description").and_then(|v| v.as_str()).map(str::to_string);
                    let icon = project.get("icon_url").and_then(|v| v.as_str()).map(str::to_string);
                    let slug = project.get("slug").and_then(|v| v.as_str()).map(str::to_string);
                    projects.insert(id.to_string(), (title, description, icon, slug));
                }
            }
        }

        for hash in &missing_hashes {
            let resolved = versions.get(hash).and_then(|(project_id, version)| {
                projects.get(project_id).map(|(title, description, icon, slug)| CachedPrismAssetMetadata {
                    project_id: project_id.clone(),
                    version: version.clone(),
                    title: title.clone(),
                    description: description.clone(),
                    icon_url: icon.clone(),
                    slug: slug.clone(),
                })
            });
            metadata_by_hash.insert(hash.clone(), resolved);
        }

        if let Ok(mut guard) = cache.lock() {
            for (hash, metadata) in &metadata_by_hash {
                guard.insert(hash.clone(), metadata.clone());
            }
        }
    }

    let kind = if section == "resourcepacks" { "resourcepack" } else { "shader" };
    Ok(local.into_iter().map(|(file_name, size_bytes, hash)| {
        let metadata = metadata_by_hash.get(&hash).and_then(|value| value.as_ref());
        let fallback = Path::new(&file_name).file_stem().unwrap_or_default().to_string_lossy().to_string();
        let (title, description, icon_url, project_url, version, project_id) = match metadata {
            Some(data) => (
                data.title.clone(),
                data.description.clone(),
                data.icon_url.clone(),
                data.slug.as_ref().map(|slug| format!("https://modrinth.com/{kind}/{slug}")),
                data.version.clone(),
                Some(data.project_id.clone()),
            ),
            None => (fallback, None, None, None, None, None),
        };
        PrismInstanceAsset { file_name, size_bytes, title, description, icon_url, project_url, version, project_id }
    }).collect())
}

static GAME_DETAILS_CACHE: OnceLock<Mutex<HashMap<String, GameDetails>>> = OnceLock::new();

#[tauri::command]
pub async fn get_game_details(app: AppHandle, appid: String) -> Option<GameDetails> {
    let key = appid.trim().to_string();
    if key.is_empty() {
        return None;
    }

    let language = load_settings(&app).language;
    let cache_key = format!("{language}:{key}");
    let cache = GAME_DETAILS_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(cached) = guard.get(&cache_key) {
            return Some(cached.clone());
        }
    }

    let resolved = if let Some(ext) = get_external_game_details(&key, &language) {
        Some(ext)
    } else if key.contains(':') || key.starts_with("epic_") {
        get_epic_game_details(&key)
    } else {
        fetch_game_details(&key).await
    };
    if let Some(ref val) = resolved {
        if let Ok(mut guard) = cache.lock() {
            guard.insert(cache_key, val.clone());
        }
    }
    resolved
}

static ACHIEVEMENTS_CACHE: OnceLock<Mutex<HashMap<String, GameAchievementsSummary>>> =
    OnceLock::new();

#[tauri::command]
pub async fn get_game_achievements(
    app: AppHandle,
    appid: String,
) -> Option<GameAchievementsSummary> {
    let key = appid.trim().to_string();
    if key.is_empty() {
        return None;
    }

    let cache = ACHIEVEMENTS_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(cached) = guard.get(&key) {
            return Some(cached.clone());
        }
    }

    let api_key = load_settings(&app).steam_api_key;
    let resolved = fetch_game_achievements(&key, &api_key).await;
    if let Some(ref val) = resolved {
        if let Ok(mut guard) = cache.lock() {
            guard.insert(key, val.clone());
        }
    }
    resolved
}

#[tauri::command]
pub fn update_discord_settings(
    app: AppHandle,
    enabled: bool,
    client_id: String,
    webhook_url: String,
    show_idle: bool,
    only_selected_games: bool,
    selected_game_ids: Vec<String>,
) -> Result<AppSettings, String> {
    let clean_webhook = webhook_url.trim().to_string();
    if !clean_webhook.is_empty() {
        let parsed = reqwest::Url::parse(&clean_webhook)
            .map_err(|_| "URL Webhook invalide.".to_string())?;
        let valid_host = matches!(
            parsed.host_str(),
            Some("discord.com") | Some("discordapp.com")
        );
        if parsed.scheme() != "https"
            || !valid_host
            || !parsed.path().starts_with("/api/webhooks/")
            || !parsed.username().is_empty()
            || parsed.password().is_some()
        {
            return Err(
                "L'URL Webhook doit être une URL HTTPS Discord valide.".to_string(),
            );
        }
    }

    let clean_client_id = client_id.trim().to_string();
    if !clean_client_id.is_empty()
        && (!clean_client_id.chars().all(|c| c.is_ascii_digit())
            || clean_client_id.len() < 15)
    {
        return Err("Application ID Discord invalide.".to_string());
    }

    let mut settings = load_settings(&app);
    settings.discord_rpc_enabled = enabled;
    settings.discord_client_id = clean_client_id;
    settings.discord_rpc_show_idle = show_idle;
    settings.discord_rpc_only_selected_games = only_selected_games;
    settings.discord_rpc_selected_games = selected_game_ids;
    settings.discord_webhook_url = clean_webhook;
    save_settings_to_disk(&app, &settings)?;

    // Let the background watcher re-apply the correct per-game profile and Application ID.
    // This avoids briefly replacing a custom game's RPC with the global launcher identity.
    discord_rpc::disconnect_discord_rpc();

    Ok(settings)
}

/// Updates the theme variants used by Kami's built-in Discord Rich Presence.
#[tauri::command]
pub fn update_discord_rpc_assets(
    app: AppHandle,
    launcher_theme: String,
    small_image_theme: String,
    artwork: String,
) -> Result<AppSettings, String> {
    let normalize_theme = |value: String, label: &str| -> Result<String, String> {
        let theme = value.trim().to_ascii_lowercase();
        if theme == "dark" || theme == "light" {
            Ok(theme)
        } else {
            Err(format!("{label} doit être « dark » ou « light »."))
        }
    };

    let launcher_theme = normalize_theme(launcher_theme, "Le thème de l'image principale")?;
    let small_image_theme = normalize_theme(small_image_theme, "Le thème de la petite image")?;
    let mut settings = load_settings(&app);
    settings.discord_rpc_launcher_theme = launcher_theme;
    settings.discord_rpc_small_image_theme = small_image_theme;
    // Clear legacy custom URLs so the theme's GitHub-hosted artwork is used consistently.
    settings.discord_rpc_launcher_image_url.clear();
    settings.discord_rpc_shortcut_image_url.clear();
    let artwork = artwork.trim().to_ascii_lowercase();
    if !matches!(artwork.as_str(), "launcher" | "cover" | "icon") {
        return Err("Type d’image Discord RPC invalide.".to_string());
    }
    settings.discord_rpc_kami_artwork = artwork.clone();
    settings.discord_rpc_use_game_cover = artwork == "cover";
    save_settings_to_disk(&app, &settings)?;
    // The watcher will reconnect and publish the new assets on its next cycle.
    discord_rpc::disconnect_discord_rpc();
    Ok(settings)
}

#[tauri::command]
pub fn get_boost_status() -> BoostStatus {
    optimizer::get_boost_status()
}

#[tauri::command]
pub fn update_boost_settings(
    app: AppHandle,
    boost_settings: BoostSettings,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.boost = boost_settings;
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn run_manual_boost(app: AppHandle) -> BoostStatus {
    let settings = load_settings(&app);
    let label = detect_active_game_name(&app).unwrap_or_else(|| "Game Launcher".to_string());
    optimizer::activate_boost_for_launch(&settings.boost, &label, None)
}

#[tauri::command]
pub fn apply_boost_preset(app: AppHandle, preset: String) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.boost = optimizer::preset_to_settings(&preset);
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn set_game_boost_config(
    app: AppHandle,
    game_id: String,
    profile: String,
    launch_args: String,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    let clean_profile = profile.trim().to_ascii_lowercase();
    if clean_profile.is_empty() || clean_profile == "inherit" {
        settings.game_boost_profiles.remove(&game_id);
    } else {
        settings.game_boost_profiles.insert(game_id.clone(), clean_profile);
    }
    let clean_args = launch_args.trim().to_string();
    if clean_args.is_empty() {
        settings.game_launch_args.remove(&game_id);
    } else {
        settings.game_launch_args.insert(game_id, clean_args);
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn apply_windows_gaming_baseline(app: AppHandle) -> BoostStatus {
    let settings = load_settings(&app);
    optimizer::apply_windows_baseline_tweaks(&settings.boost)
}

#[tauri::command]
pub fn restore_boost() -> BoostStatus {
    optimizer::restore_after_game()
}

#[tauri::command]
pub fn clean_shader_and_temp_cache() -> CacheCleanResult {
    optimizer::clean_shader_and_temp_cache()
}

#[tauri::command]
pub fn get_discord_rpc_status() -> DiscordRpcStatus {
    discord_rpc::get_discord_rpc_status()
}

#[tauri::command]
pub async fn send_capture_to_discord_webhook(
    app: AppHandle,
    path: String,
) -> Result<String, String> {
    capture::send_capture_to_discord_webhook(&app, path).await
}

#[tauri::command]
pub fn set_custom_hero(
    app: AppHandle,
    game_id: String,
    hero_url: String,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    let clean = hero_url.trim().to_string();
    if clean.is_empty() {
        settings.custom_heroes.remove(&game_id);
    } else {
        settings.custom_heroes.insert(game_id, clean);
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

/// Sets or clears one of a game's custom pictures. `kind` is "cover", "logo" or "icon";
/// an empty `path` restores the launcher's own artwork.
#[tauri::command]
pub fn set_custom_art(
    app: AppHandle,
    game_id: String,
    kind: String,
    path: String,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    let clean = path.trim().to_string();
    {
        let map = match kind.as_str() {
            "cover" => &mut settings.custom_covers,
            "logo" => &mut settings.custom_logos,
            "icon" => &mut settings.custom_icons,
            other => return Err(format!("Type d'image inconnu : {other}")),
        };
        if clean.is_empty() {
            map.remove(&game_id);
        } else {
            map.insert(game_id.clone(), clean.clone());
        }
    }

    // Keep the Discord watcher in sync at the same time as a custom cover is saved.
    // SteamGridDB image URLs are already public CDN URLs; preserve the exact selected URL.
    if kind == "cover" {
        let public_url = reqwest::Url::parse(&clean)
            .ok()
            .filter(|url| url.scheme() == "https" && url.host_str().is_some())
            .map(|_| clean.clone());
        if let Some(url) = public_url {
            settings.game_discord_rpc_cover_urls.insert(game_id, url);
        } else {
            settings.game_discord_rpc_cover_urls.remove(&game_id);
        }
    }

    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn set_playtime_offset(
    app: AppHandle,
    game_id: String,
    minutes: u64,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    // Cap at 1,000,000 hours-ish nonsense; 0 removes the offset.
    let minutes = minutes.min(60 * 100_000);
    if minutes == 0 {
        settings.playtime_offsets.remove(&game_id);
    } else {
        settings.playtime_offsets.insert(game_id, minutes);
    }
    save_settings_to_disk(&app, &settings)?;
    let _ = app.emit("playtime-updated", ());
    Ok(settings)
}

#[tauri::command]
pub fn open_game_folder(
    app: AppHandle,
    id: String,
    source: String,
    exe_path: Option<String>,
) -> Result<(), String> {
    let target_dir = if source == "steam" {
        scan_steam_games()
            .into_iter()
            .find(|g| g.id == id)
            .and_then(|g| g.install_dir)
            .ok_or_else(|| "Dossier d'installation Steam introuvable".to_string())?
    } else if source == "epic" {
        let epic_game = scan_epic_games().into_iter().find(|g| g.id == id);
        epic_game
            .as_ref()
            .and_then(|g| g.install_dir.clone())
            .or_else(|| {
                exe_path
                    .as_deref()
                    .or_else(|| epic_game.as_ref().and_then(|g| g.exe_path.as_deref()))
                    .and_then(|p| Path::new(p).parent())
                    .map(|p| p.to_string_lossy().to_string())
            })
            .ok_or_else(|| "Dossier d'installation Epic Games introuvable".to_string())?
    } else {
        let settings = load_settings(&app);
        let resolved_exe = exe_path.or_else(|| {
            settings
                .custom_games
                .into_iter()
                .find(|g| g.id == id)
                .map(|g| g.exe_path)
        });
        let path_str = resolved_exe.ok_or_else(|| "Chemin .exe introuvable".to_string())?;
        Path::new(&path_str)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .ok_or_else(|| "Dossier parent introuvable".to_string())?
    };

    if !Path::new(&target_dir).exists() {
        return Err(format!("Dossier introuvable: {target_dir}"));
    }

    crate::platform::open_folder(Path::new(&target_dir))?;

    Ok(())
}

#[tauri::command]
pub fn get_replay_status(app: AppHandle) -> ReplayStatus {
    capture::get_replay_status(&app)
}

#[tauri::command]
pub fn start_replay_buffer(app: AppHandle) -> Result<ReplayStatus, String> {
    capture::start_replay_buffer(&app)
}

#[tauri::command]
pub fn stop_replay_buffer(app: AppHandle) -> ReplayStatus {
    capture::stop_replay_buffer(&app)
}

#[tauri::command]
pub fn save_replay_clip(app: AppHandle) -> Result<CaptureItem, String> {
    capture::save_replay_clip(&app)
}

#[tauri::command]
pub fn trim_clip(
    app: AppHandle,
    path: String,
    start_sec: f64,
    end_sec: f64,
) -> Result<CaptureItem, String> {
    capture::trim_clip(&app, path, start_sec, end_sec)
}

#[tauri::command]
pub fn apply_clip_audio_volumes(
    app: AppHandle,
    path: String,
    system_volume: f64,
    microphone_volume: f64,
) -> Result<CaptureItem, String> {
    capture::apply_clip_audio_volumes(&app, path, system_volume, microphone_volume)
}

#[tauri::command]
pub async fn extract_clip_audio_tracks(
    app: AppHandle,
    path: String,
) -> Result<capture::ClipAudioPreview, String> {
    // ffmpeg stream copies are quick, but keep them off the main thread.
    tauri::async_runtime::spawn_blocking(move || capture::extract_clip_audio_tracks(&app, path))
        .await
        .map_err(|error| format!("Extraction audio interrompue : {error}"))?
}

#[tauri::command]
pub async fn read_clip_audio_preview(
    app: AppHandle,
    path: String,
) -> Result<tauri::ipc::Response, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || capture::read_clip_audio_preview(&app, path))
        .await
        .map_err(|error| format!("Lecture audio interrompue : {error}"))??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn take_screenshot(app: AppHandle) -> Result<CaptureItem, String> {
    capture::take_screenshot(&app)
}

#[tauri::command]
pub fn list_captures(app: AppHandle) -> Vec<CaptureItem> {
    capture::list_captures(&app)
}

#[tauri::command]
pub fn delete_capture(app: AppHandle, path: String) -> Result<(), String> {
    capture::delete_capture(&app, path)
}

#[tauri::command]
pub fn open_captures_folder(app: AppHandle) -> Result<(), String> {
    capture::open_captures_folder(&app)
}

#[tauri::command]
pub async fn get_microphone_input_level(device_name: String) -> Result<f32, String> {
    // The probe opens an audio stream and waits for samples: keep it off the
    // main thread so the settings UI never stalls while polling.
    tauri::async_runtime::spawn_blocking(move || -> Result<f32, String> {
        #[cfg(target_os = "macos")]
        {
            return crate::macos_capture::microphone_input_level(&device_name);
        }
        #[cfg(target_os = "windows")]
        {
            return capture::microphone_input_level(&device_name);
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            let _ = device_name;
            Err("Le vumètre microphone est disponible uniquement sur macOS et Windows.".to_string())
        }
    })
    .await
    .map_err(|error| format!("Sonde microphone interrompue : {error}"))?
}

#[tauri::command]
pub async fn start_microphone_test(device_name: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        return tauri::async_runtime::spawn_blocking(move || {
            crate::macos_capture::start_microphone_test(&device_name)
        })
        .await
        .map_err(|error| format!("Démarrage du test microphone interrompu : {error}"))?;
    }
    #[cfg(target_os = "windows")]
    {
        return tauri::async_runtime::spawn_blocking(move || {
            crate::capture::start_microphone_test(&device_name)
        })
        .await
        .map_err(|error| format!("Démarrage du test microphone interrompu : {error}"))?;
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = device_name;
        Err("Le test microphone continu est disponible uniquement sur macOS et Windows.".to_string())
    }
}

#[tauri::command]
pub fn get_microphone_test_level() -> Option<f32> {
    #[cfg(target_os = "macos")]
    {
        return crate::macos_capture::microphone_test_level();
    }
    #[cfg(target_os = "windows")]
    {
        return crate::capture::microphone_test_level();
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

#[tauri::command]
pub fn stop_microphone_test() {
    #[cfg(target_os = "macos")]
    crate::macos_capture::stop_microphone_test();
    #[cfg(target_os = "windows")]
    crate::capture::stop_microphone_test();
}

/// Playback devices that can be recorded in loopback (Windows only).
#[tauri::command(async)]
pub fn list_output_devices() -> Vec<String> {
    #[cfg(target_os = "windows")]
    {
        return crate::windows_capture::list_outputs();
    }
    #[cfg(not(target_os = "windows"))]
    Vec::new()
}

#[tauri::command]
pub fn list_audio_devices() -> Vec<String> {
    capture::list_audio_devices()
}

#[tauri::command]
pub fn toggle_pin_capture(app: AppHandle, filename: String) -> Result<bool, String> {
    capture::toggle_pin_capture(&app, filename)
}

#[tauri::command]
pub fn copy_capture_to_clipboard(app: AppHandle, path: String) -> Result<(), String> {
    capture::copy_capture_to_clipboard(&app, path)
}

#[tauri::command]
pub fn compress_for_discord(app: AppHandle, path: String) -> Result<CaptureItem, String> {
    capture::compress_for_discord(&app, path)
}

#[tauri::command]
pub async fn share_clip_link(
    app: AppHandle,
    path: String,
    expire_minutes: u32,
) -> Result<ShareLinkResult, String> {
    capture::share_clip_link(&app, path, expire_minutes).await
}

#[tauri::command]
pub fn get_clip_waveform(app: AppHandle, path: String) -> Result<Vec<f32>, String> {
    capture::get_clip_waveform(&app, path)
}

#[tauri::command]
pub fn capture_clip_frame(
    app: AppHandle,
    path: String,
    time_sec: f64,
) -> Result<CaptureItem, String> {
    capture::capture_clip_frame(&app, path, time_sec)
}

#[tauri::command]
pub fn rename_capture(
    app: AppHandle,
    filename: String,
    title: String,
) -> Result<Option<String>, String> {
    capture::rename_capture(&app, filename, title)
}

#[tauri::command]
pub fn add_timeline_bookmark(app: AppHandle, label: Option<String>) {
    capture::add_timeline_bookmark(&app, label, "bookmark");
}

#[tauri::command]
pub fn get_latest_overlay_toast() -> Option<OverlayToastPayload> {
    overlay::get_latest_overlay_toast()
}

#[tauri::command]
pub fn test_overlay_notification(app: AppHandle) {
    overlay::show_overlay_notification_force(
        &app,
        "autoclip",
        "Auto-Clip · ACE".to_string(),
        "Aperçu de l'overlay en jeu".to_string(),
    );
}

#[tauri::command]
pub fn update_capture_settings(
    app: AppHandle,
    capture_settings: CaptureSettings,
) -> Result<AppSettings, String> {
    let prev = load_settings(&app);
    let was_active = capture::get_replay_status(&app).active;
    let need_restart = was_active
        && (prev.capture.replay_duration != capture_settings.replay_duration
            || prev.capture.fps != capture_settings.fps
            || prev.capture.codec != capture_settings.codec
            || prev.capture.quality != capture_settings.quality
            || prev.capture.resolution != capture_settings.resolution
            || prev.capture.include_cursor != capture_settings.include_cursor
            || prev.capture.custom_captures_dir != capture_settings.custom_captures_dir
            || prev.capture.audio_device != capture_settings.audio_device
            || prev.capture.mic_device != capture_settings.mic_device
            || prev.capture.mic_noise_suppression != capture_settings.mic_noise_suppression);

    capture::sync_global_shortcuts(&app, &capture_settings)?;

    let capture_is_enabled = capture_settings.enabled;
    let mut next = prev;
    next.capture = capture_settings;
    save_settings_to_disk(&app, &next)?;
    capture::enforce_storage_limit(&app);

    if !capture_is_enabled {
        // A disabled master switch must stop an existing buffer immediately.
        capture::stop_replay_buffer_process();
    } else if need_restart {
        capture::stop_replay_buffer_process();
        let _ = capture::start_replay_buffer(&app);
    }

    Ok(next)
}

pub fn detect_active_game_name(app: &AppHandle) -> Option<String> {
    let running = get_running_games(app.clone());
    if let Some(first_id) = running.first() {
        if let Some(name) = tauri::async_runtime::block_on(get_games(app.clone())).ok()?.into_iter()
            .find(|g| &g.id == first_id)
            .map(|g| g.name)
        {
            return Some(name);
        }
    }
    watcher::detect_active_external_game()
}

#[tauri::command]
pub fn install_cs2_gsi() -> Result<String, String> {
    watcher::install_cs2_gsi_config()
}

#[tauri::command]
pub fn install_dota2_gsi() -> Result<String, String> {
    watcher::install_dota2_gsi_config()
}

fn record_longest_session_by_month(
    sessions: &mut HashMap<String, PlaySession>,
    session: &PlaySession,
) {
    let Some(month) = session.date.get(0..7) else { return; };
    let entry = sessions.entry(month.to_string()).or_insert_with(|| session.clone());
    if session.duration_mins > entry.duration_mins {
        *entry = session.clone();
    }
}

fn parse_session_slot_weekday(date: &str, start_time: &str) -> Option<(usize, usize)> {
    let mut dp = date.trim().split('-');
    let y: i64 = dp.next()?.parse().ok()?;
    let m: i64 = dp.next()?.parse().ok()?;
    let d: i64 = dp.next()?.parse().ok()?;
    let y_adj = y - if m <= 2 { 1 } else { 0 };
    let era = if y_adj >= 0 { y_adj } else { y_adj - 399 } / 400;
    let yoe = y_adj - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    let weekday = ((days + 3).rem_euclid(7)) as usize;

    let hh: u32 = start_time.trim().split(':').next()?.parse().ok()?;
    let slot = match hh {
        0..=7 => 0,
        8..=11 => 1,
        12..=17 => 2,
        _ => 3,
    };
    Some((slot, weekday))
}

fn csv_escape(value: &str) -> String {
    format!("\"{}\"", value.replace('"', "\"\""))
}

#[tauri::command]
pub async fn export_playtime_csv(app: AppHandle, output_path: String) -> Result<String, String> {
    let output = PathBuf::from(output_path);
    if output.file_name().is_none() {
        return Err("Chemin d'export invalide.".to_string());
    }

    let settings = load_settings(&app);
    let games = get_games(app.clone()).await?;
    let names: HashMap<String, String> = games
        .into_iter()
        .map(|game| (game.id, game.name))
        .collect();

    let mut csv = String::from(
        "type,game_id,game_name,date,start_time,duration_minutes,started_at_unix\r\n",
    );

    let mut session_daily = HashMap::<String, HashMap<String, u32>>::new();
    let mut sessions: Vec<_> = settings.tracked_sessions.into_iter()
        .filter(|session| session.session_id.starts_with("gl_") && session.duration_mins > 0)
        .collect();
    sessions.sort_by_key(|session| session.started_at);

    // Export daily totals reconstructed from Game Launcher watcher sessions only.
    for session in &sessions {
        let minutes = session_daily.entry(session.game_id.clone()).or_default()
            .entry(session.date.clone()).or_insert(0);
        *minutes = minutes.saturating_add(session.duration_mins);
    }
    for (game_id, days) in &session_daily {
        let game_name = names.get(game_id).map(String::as_str).unwrap_or("");
        for (date, minutes) in days {
            csv.push_str(&format!(
                "daily,{},{},{},,{},\r\n",
                csv_escape(game_id),
                csv_escape(game_name),
                csv_escape(date),
                minutes
            ));
        }
    }

    for session in sessions {
        if session.duration_mins == 0 {
            continue;
        }
        let game_name = names
            .get(&session.game_id)
            .map(String::as_str)
            .unwrap_or(&session.game_name);
        csv.push_str(&format!(
            "session,{},{},{},{},{},{}\r\n",
            csv_escape(&session.game_id),
            csv_escape(game_name),
            csv_escape(&session.date),
            csv_escape(&session.start_time),
            session.duration_mins,
            session.started_at
        ));
    }

    if let Some(parent) = output.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Impossible de créer le dossier d'export: {e}"))?;
    }
    fs::write(&output, csv)
        .map_err(|e| format!("Écriture CSV impossible: {e}"))?;
    Ok(output.to_string_lossy().to_string())
}

fn is_placeholder_steam_app_name(name: &str) -> bool {
    let name = name.trim();
    name.is_empty() || name.starts_with("AppID ") || name.starts_with("Jeu ")
}

#[tauri::command]
pub async fn get_playtime_analytics(app: AppHandle) -> PlaytimeAnalytics {
    let mut settings = load_settings(&app);
    let (current_device_id, current_device_name) =
        watcher::local_device_identity(&settings.device_name);

    // One-time cleanup of the previous mixed local/cloud session store.
    if crate::auth::migrate_legacy_session_ownership(
        &mut settings,
        &current_device_id,
        &current_device_name,
    ) {
        let _ = save_settings_to_disk(&app, &settings);
    }

    let games = get_games(app.clone()).await.unwrap_or_default();
    let mut name_lookup: HashMap<String, String> = HashMap::new();

    // Prefer real titles from the installed catalogue, then reuse the persistent
    // AppID cache. Generic labels such as "AppID 730" are never considered resolved.
    for game in &games {
        if !is_placeholder_steam_app_name(&game.name) {
            name_lookup.insert(game.id.clone(), game.name.clone());
        }
    }
    for (appid, name) in &settings.steam_app_name_cache {
        if !is_placeholder_steam_app_name(name) {
            name_lookup.entry(appid.clone()).or_insert_with(|| name.clone());
        }
    }

    // Resolve every Steam ID present in any device's data, not just this PC's Steam
    // logs/localconfig. This gives remote-only snapshots a proper game title as well.
    let mut candidate_appids = HashSet::<String>::new();
    for game in &games {
        if game.id.parse::<u32>().is_ok() { candidate_appids.insert(game.id.clone()); }
    }
    for session in settings.tracked_sessions.iter().chain(settings.synced_sessions.iter()) {
        if session.game_id.parse::<u32>().is_ok() {
            candidate_appids.insert(session.game_id.clone());
        }
    }
    for stat in &settings.synced_game_stats {
        if stat.game_id.parse::<u32>().is_ok() {
            candidate_appids.insert(stat.game_id.clone());
        }
    }

    let steam_path = detect_steam_path();
    if let Some(path) = steam_path.as_ref() {
        candidate_appids.extend(read_steam_log_appids(path));
        if let Some(account) = detect_active_steam_account() {
            candidate_appids.extend(read_local_playtime(path, account.account_id).keys().cloned());
        }
    }

    let mut unresolved: Vec<String> = candidate_appids.into_iter()
        .filter(|appid| !name_lookup.contains_key(appid))
        .collect();
    unresolved.sort();
    if !unresolved.is_empty() {
        let fetched = fetch_steam_app_names(&unresolved).await;
        if !fetched.is_empty() {
            name_lookup.extend(fetched.clone());

            // Persist only the lookup cache. Reload first so a watcher/settings write
            // occurring during the HTTP request is not overwritten by this command.
            let mut latest_settings = load_settings(&app);
            latest_settings.steam_app_name_cache.extend(fetched);
            let _ = save_settings_to_disk(&app, &latest_settings);
        }
    }

    let mut devices: HashMap<String, DevicePlaytimeAnalytics> = HashMap::new();

    // Local sessions and cloud-cached sessions are intentionally different collections.
    // The local PC is authoritative for tracked_sessions; all other device IDs are pulled.
    for mut session in settings.tracked_sessions.iter()
        .chain(settings.synced_sessions.iter())
        .filter(|session| session.session_id.starts_with("gl_"))
        .cloned()
    {
        if session.duration_mins == 0 { continue; }
        if session.device_id.trim().is_empty() {
            session.device_id = current_device_id.clone();
        }
        if session.device_name.trim().is_empty() {
            session.device_name = if session.device_id == current_device_id {
                current_device_name.clone()
            } else {
                session.device_id.clone()
            };
        }
        if let Some(name) = name_lookup.get(&session.game_id) {
            if is_placeholder_steam_app_name(&session.game_name) {
                session.game_name = name.clone();
            }
        }

        let device = devices.entry(session.device_id.clone())
            .or_insert_with(|| DevicePlaytimeAnalytics {
                device_id: session.device_id.clone(),
                device_name: session.device_name.clone(),
                ..Default::default()
            });
        if !session.device_name.trim().is_empty() {
            device.device_name = session.device_name.clone();
        }
        device.total_sessions += 1;
        let session_count = device.daily_session_counts
            .entry(session.date.clone()).or_insert(0);
        *session_count = session_count.saturating_add(1);

        let metadata = device.game_metadata.entry(session.game_id.clone()).or_default();
        let name = session.game_name.trim();
        if !name.is_empty() && (metadata.game_name.is_empty()
            || metadata.game_name.starts_with("Jeu ")
            || metadata.game_name.starts_with("AppID ")) {
            metadata.game_name = name.to_string();
        }
        if metadata.source.is_empty() {
            metadata.source = if session.game_id.parse::<u32>().is_ok() {
                "steam".to_string()
            } else if session.game_id.starts_with("playnite_") {
                "playnite".to_string()
            } else {
                "local".to_string()
            };
        }
        if metadata.hero_url.is_empty() { metadata.hero_url = session.hero_url.clone(); }
        if metadata.logo_url.is_empty() { metadata.logo_url = session.logo_url.clone(); }
        if metadata.cover_url.is_empty() { metadata.cover_url = session.cover_url.clone(); }
        if metadata.icon_url.is_empty() { metadata.icon_url = session.icon_url.clone(); }
        metadata.last_played = metadata.last_played.max(
            session.started_at.saturating_add((session.duration_mins as u64).saturating_mul(60))
        );

        let day = device.game_daily_minutes.entry(session.game_id.clone())
            .or_default().entry(session.date.clone()).or_insert(0);
        *day = day.saturating_add(session.duration_mins);

        if let Some((slot, weekday)) =
            parse_session_slot_weekday(&session.date, &session.start_time)
        {
            device.hourly_matrix[slot][weekday] =
                device.hourly_matrix[slot][weekday].saturating_add(session.duration_mins);
        }
        record_longest_session_by_month(&mut device.longest_session_by_month, &session);
        device.recent_sessions.push(session);
    }

    // Other computers' lifetime counters come exclusively from their cloud snapshots.
    for stat in &settings.synced_game_stats {
        if stat.device_id == current_device_id { continue; }
        let device = devices.entry(stat.device_id.clone())
            .or_insert_with(|| DevicePlaytimeAnalytics {
                device_id: stat.device_id.clone(),
                device_name: stat.device_name.clone(),
                ..Default::default()
            });
        if !stat.device_name.trim().is_empty() {
            device.device_name = stat.device_name.clone();
        }
        device.game_lifetime_minutes.insert(stat.game_id.clone(), stat.playtime_minutes);
        let metadata = device.game_metadata.entry(stat.game_id.clone()).or_default();
        if let Some(name) = name_lookup.get(&stat.game_id) {
            metadata.game_name = name.clone();
        } else if !stat.game_name.is_empty() {
            metadata.game_name = stat.game_name.clone();
        }
        if metadata.source.is_empty() { metadata.source = stat.source.clone(); }
        if metadata.hero_url.is_empty() { metadata.hero_url = stat.hero_url.clone(); }
        if metadata.logo_url.is_empty() { metadata.logo_url = stat.logo_url.clone(); }
        if metadata.cover_url.is_empty() { metadata.cover_url = stat.cover_url.clone(); }
        if metadata.icon_url.is_empty() { metadata.icon_url = stat.icon_url.clone(); }
        metadata.last_played = metadata.last_played.max(stat.last_played);
    }

    // Always include this machine, including before its first tracked session.
    let current_device = devices.entry(current_device_id.clone())
        .or_insert_with(|| DevicePlaytimeAnalytics {
            device_id: current_device_id.clone(),
            device_name: current_device_name.clone(),
            ..Default::default()
        });
    current_device.device_name = current_device_name.clone();

    // Lifetime counters are snapshots owned by one device. For the current device,
    // get_games reads this installation's Steam localconfig and local non-Steam history.
    for game in &games {
        current_device.game_lifetime_minutes.insert(
            game.id.clone(),
            game.playtime_minutes,
        );
        let metadata = current_device.game_metadata.entry(game.id.clone()).or_default();
        if is_placeholder_steam_app_name(&metadata.game_name) {
            metadata.game_name = name_lookup.get(&game.id).cloned().unwrap_or_else(|| game.name.clone());
        }
        // The game catalogue is the authoritative platform source; a watcher
        // session for a Playnite game would otherwise have labelled it "local".
        metadata.source = game.source.clone();
        if metadata.hero_url.is_empty() { metadata.hero_url = game.hero_url.clone(); }
        if metadata.logo_url.is_empty() { metadata.logo_url = game.logo_url.clone(); }
        if metadata.cover_url.is_empty() { metadata.cover_url = game.cover_url.clone(); }
        if metadata.icon_url.is_empty() { metadata.icon_url = game.icon_url.clone(); }
        metadata.last_played = metadata.last_played.max(game.last_played);
    }

    // Include Steam localconfig entries even when the games are no longer installed.
    if let (Some(path), Some(account)) = (steam_path.as_ref(), detect_active_steam_account()) {
        for (game_id, playtime) in read_local_playtime(path, account.account_id) {
            current_device.game_lifetime_minutes.insert(game_id.clone(), playtime.playtime_minutes);
            let metadata = current_device.game_metadata.entry(game_id.clone()).or_default();
            if is_placeholder_steam_app_name(&metadata.game_name) {
                metadata.game_name = name_lookup.get(&game_id).cloned()
                    .unwrap_or_else(|| format!("AppID {game_id}"));
            }
            if metadata.source.is_empty() { metadata.source = "steam".to_string(); }
            metadata.last_played = metadata.last_played.max(playtime.last_played);
            if game_id.parse::<u32>().is_ok() {
                let (hero, logo, cover, icon) = crate::steam_local::steam_cdn_urls(&game_id);
                if metadata.hero_url.is_empty() { metadata.hero_url = hero; }
                if metadata.logo_url.is_empty() { metadata.logo_url = logo; }
                if metadata.cover_url.is_empty() { metadata.cover_url = cover; }
                if metadata.icon_url.is_empty() { metadata.icon_url = icon; }
            }
        }
    }

    // Dated analytics intentionally use only finalized Game Launcher watcher sessions.
    // Steam localconfig contributes lifetime totals only, never historical daily activity.

    let mut device_analytics: Vec<DevicePlaytimeAnalytics> = devices.into_values().collect();
    for device in &mut device_analytics {
        // Device totals and heatmaps use dated sessions; lifetime counters use snapshots.
        device.daily_totals.clear();
        let mut session_minutes_by_game = HashMap::<String, u64>::new();
        let mut total_session_minutes = 0u64;
        for (game_id, days) in &device.game_daily_minutes {
            for (date, minutes) in days {
                let day = device.daily_totals.entry(date.clone()).or_insert(0);
                *day = day.saturating_add(*minutes);
                let game_total = session_minutes_by_game.entry(game_id.clone()).or_insert(0);
                *game_total = game_total.saturating_add(*minutes as u64);
                total_session_minutes = total_session_minutes.saturating_add(*minutes as u64);
            }
        }
        for (game_id, minutes) in session_minutes_by_game {
            // Steam lifetime totals must remain the localconfig/cloud snapshot value.
            // Session totals are a lifetime fallback only for non-Steam launchers.
            let is_shared_total = is_shared_lifetime_total(
                &game_id,
                device.game_metadata.get(&game_id).map(|metadata| metadata.source.as_str()),
            );
            if !is_shared_total {
                let lifetime = device.game_lifetime_minutes.entry(game_id).or_insert(0);
                *lifetime = (*lifetime).max(minutes);
            }
        }
        if device.total_sessions > 0 {
            device.avg_session_mins =
                (total_session_minutes / device.total_sessions as u64) as u32;
        }

        let ids: Vec<String> = device.game_lifetime_minutes.keys().cloned().collect();
        for game_id in ids {
            let metadata = device.game_metadata.entry(game_id.clone()).or_default();
            if metadata.game_name.is_empty() {
                metadata.game_name = name_lookup.get(&game_id).cloned()
                    .unwrap_or_else(|| format!("Jeu {game_id}"));
            }
            if game_id.parse::<u32>().is_ok() {
                let (hero, logo, cover, icon) = crate::steam_local::steam_cdn_urls(&game_id);
                if metadata.hero_url.is_empty() { metadata.hero_url = hero; }
                if metadata.logo_url.is_empty() { metadata.logo_url = logo; }
                if metadata.cover_url.is_empty() { metadata.cover_url = cover; }
                if metadata.icon_url.is_empty() { metadata.icon_url = icon; }
            }
        }

        device.recent_sessions.sort_by(|a, b| b.started_at.cmp(&a.started_at));
        device.recent_sessions.truncate(100);
    }
    device_analytics.sort_by(|a, b| a.device_name.to_lowercase().cmp(&b.device_name.to_lowercase()));

    // Global dated activity is the sum of each device's Game Launcher sessions.
    // Lifetime Steam counters are account-wide and are deduplicated per AppID below.
    let mut analytics = PlaytimeAnalytics {
        current_device_id,
        current_device_name,
        device_analytics,
        ..Default::default()
    };
    for device in &analytics.device_analytics {
        analytics.total_sessions = analytics.total_sessions.saturating_add(device.total_sessions);
        for (game_id, days) in &device.game_daily_minutes {
            let target = analytics.game_daily_minutes.entry(game_id.clone()).or_default();
            for (date, minutes) in days {
                let current = target.entry(date.clone()).or_insert(0);
                *current = (*current).saturating_add(*minutes);
            }
        }
        for (game_id, minutes) in &device.game_lifetime_minutes {
            let current = analytics.game_lifetime_minutes.entry(game_id.clone()).or_insert(0);
            let is_shared_total = is_shared_lifetime_total(
                game_id,
                device.game_metadata.get(game_id).map(|metadata| metadata.source.as_str()),
            );

            if is_shared_total {
                // Steam counters and imported Playnite library totals are already
                // synchronized between PCs. Keep one cumulative value per shared game ID.
                *current = (*current).max(*minutes);
            } else {
                // Device-owned local launchers add up; Steam and Playnite do not.
                *current = current.saturating_add(*minutes);
            }
        }
        for (date, count) in &device.daily_session_counts {
            let current = analytics.daily_session_counts.entry(date.clone()).or_insert(0);
            *current = current.saturating_add(*count);
        }
        for row in 0..4 {
            for col in 0..7 {
                analytics.hourly_matrix[row][col] =
                    analytics.hourly_matrix[row][col].saturating_add(device.hourly_matrix[row][col]);
            }
        }
        analytics.recent_sessions.extend(device.recent_sessions.iter().cloned());

        for (month, session) in &device.longest_session_by_month {
            let current = analytics.longest_session_by_month.entry(month.clone())
                .or_insert_with(|| session.clone());
            if session.duration_mins > current.duration_mins {
                *current = session.clone();
            }
        }
        for (game_id, metadata) in &device.game_metadata {
            let target = analytics.game_metadata.entry(game_id.clone())
                .or_insert_with(|| metadata.clone());
            if (target.game_name.is_empty() || target.game_name.starts_with("Jeu ")
                || target.game_name.starts_with("AppID ")) && !metadata.game_name.is_empty() {
                target.game_name = metadata.game_name.clone();
            }
            if target.source.is_empty() { target.source = metadata.source.clone(); }
            if target.hero_url.is_empty() { target.hero_url = metadata.hero_url.clone(); }
            if target.logo_url.is_empty() { target.logo_url = metadata.logo_url.clone(); }
            if target.cover_url.is_empty() { target.cover_url = metadata.cover_url.clone(); }
            if target.icon_url.is_empty() { target.icon_url = metadata.icon_url.clone(); }
            target.last_played = target.last_played.max(metadata.last_played);
        }
    }

    for days in analytics.game_daily_minutes.values() {
        for (date, minutes) in days {
            let day = analytics.daily_totals.entry(date.clone()).or_insert(0);
            *day = day.saturating_add(*minutes);
        }
    }

    let total_session_minutes: u64 = analytics.game_daily_minutes.values()
        .flat_map(|days| days.values()).map(|minutes| *minutes as u64).sum();
    if analytics.total_sessions > 0 {
        analytics.avg_session_mins =
            (total_session_minutes / analytics.total_sessions as u64) as u32;
    }

    analytics.recent_sessions.sort_by(|a, b| b.started_at.cmp(&a.started_at));
    analytics.recent_sessions.truncate(100);
    analytics
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub notes: String,
}

#[derive(Debug, serde::Deserialize, Default)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Debug, serde::Deserialize, Default)]
struct GithubRelease {
    tag_name: String,
    html_url: String,
    body: Option<String>,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

fn parse_semver_tuple(raw: &str) -> (u64, u64, u64) {
    let clean = raw
        .trim()
        .trim_start_matches(['v', 'V'])
        .split(['-', '+'])
        .next()
        .unwrap_or("0.0.0");
    let mut parts = clean.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

/// Select the preferred installer for one platform. New KamiLauncher-* names
/// are preferred, while the suffix-only fallback keeps older published releases
/// compatible during the asset-name migration.
fn pick_platform_asset_for<'a>(
    assets: &'a [GithubAsset],
    platform: &str,
    exts: &[&str],
) -> Option<&'a GithubAsset> {
    let platform_marker = format!("-{platform}-");

    for ext in exts {
        if let Some(found) = assets.iter().find(|asset| {
            let name = asset.name.to_ascii_lowercase();
            asset.name.starts_with("KamiLauncher-")
                && asset.name.contains(&platform_marker)
                && name.ends_with(&ext.to_ascii_lowercase())
        }) {
            return Some(found);
        }
    }

    // Backward compatibility for existing release assets such as
    // Kami.Launcher_1.0.0_x64-setup.exe.
    for ext in exts {
        if let Some(found) = assets.iter().find(|asset| {
            asset
                .name
                .to_ascii_lowercase()
                .ends_with(&ext.to_ascii_lowercase())
        }) {
            return Some(found);
        }
    }

    None
}

fn pick_platform_asset(assets: &[GithubAsset]) -> Option<&GithubAsset> {
    #[cfg(target_os = "windows")]
    {
        pick_platform_asset_for(assets, "Windows", &[".exe", ".msi"])
    }
    #[cfg(target_os = "macos")]
    {
        pick_platform_asset_for(assets, "macOS", &[".dmg", ".app.tar.gz"])
    }
    #[cfg(target_os = "linux")]
    {
        pick_platform_asset_for(assets, "Linux", &[".AppImage", ".deb", ".rpm"])
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        None
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppBuildInfo {
    pub display_version: String,
    pub build_type: String,
    pub commit_short: String,
    pub commit_full: String,
}

#[tauri::command]
pub fn get_app_build_info() -> AppBuildInfo {
    AppBuildInfo {
        display_version: env!("KAMI_BUILD_VERSION").to_string(),
        build_type: env!("KAMI_BUILD_KIND").to_string(),
        commit_short: env!("KAMI_BUILD_COMMIT_SHORT").to_string(),
        commit_full: env!("KAMI_BUILD_COMMIT").to_string(),
    }
}

#[tauri::command]
pub fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
pub async fn check_for_update() -> Result<UpdateCheckResult, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Client HTTP erreur: {e}"))?;

    let resp = client
        .get("https://api.github.com/repos/Kami-Launcher/Kami-Launcher/releases/latest")
        .header("User-Agent", format!("KamiLauncher/{current_version}"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Vérification mise à jour impossible: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("GitHub API HTTP {}", resp.status()));
    }

    let release: GithubRelease = resp
        .json()
        .await
        .map_err(|e| format!("Réponse release invalide: {e}"))?;

    let latest_version = release
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();

    let update_available =
        parse_semver_tuple(&latest_version) > parse_semver_tuple(&current_version);
    let asset = pick_platform_asset(&release.assets);

    Ok(UpdateCheckResult {
        current_version,
        latest_version,
        update_available,
        release_url: release.html_url,
        download_url: asset.map(|a| a.browser_download_url.clone()),
        asset_name: asset.map(|a| a.name.clone()),
        notes: release.body.unwrap_or_default(),
    })
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct ReleaseNoteEntry {
    pub tag_name: String,
    pub name: String,
    pub published_at: Option<String>,
    pub html_url: String,
    pub body: String,
}

#[tauri::command]
pub async fn get_release_notes() -> Result<Vec<ReleaseNoteEntry>, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|error| format!("Client HTTP erreur: {error}"))?;

    let response = client
        .get("https://api.github.com/repos/Kami-Launcher/Kami-Launcher/releases?per_page=30")
        .header("User-Agent", "KamiLauncher-ReleaseNotes")
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|error| format!("Chargement des notes de version impossible: {error}"))?;

    if !response.status().is_success() {
        return Err(format!("GitHub API HTTP {}", response.status()));
    }

    let releases: Vec<serde_json::Value> = response
        .json()
        .await
        .map_err(|error| format!("Réponse des versions invalide: {error}"))?;

    Ok(releases.into_iter().filter_map(|release| {
        // Draft and prerelease entries are not part of the public stable release history.
        if release.get("draft").and_then(serde_json::Value::as_bool).unwrap_or(true)
            || release.get("prerelease").and_then(serde_json::Value::as_bool).unwrap_or(false) {
            return None;
        }
        Some(ReleaseNoteEntry {
            tag_name: release.get("tag_name")?.as_str()?.to_string(),
            name: release.get("name").and_then(serde_json::Value::as_str)
                .filter(|name| !name.trim().is_empty())
                .unwrap_or_else(|| release.get("tag_name").and_then(serde_json::Value::as_str).unwrap_or("Release"))
                .to_string(),
            published_at: release.get("published_at").and_then(serde_json::Value::as_str).map(str::to_string),
            html_url: release.get("html_url")?.as_str()?.to_string(),
            body: release.get("body").and_then(serde_json::Value::as_str).unwrap_or("").to_string(),
        })
    }).collect())
}

#[tauri::command]
pub async fn download_and_install_update(app: AppHandle, url: String, filename: String) -> Result<String, String> {
    let parsed_url = reqwest::Url::parse(&url)
        .map_err(|_| "URL de mise à jour invalide.".to_string())?;
    let allowed_initial_url = parsed_url.scheme() == "https"
        && parsed_url.host_str() == Some("github.com")
        && parsed_url.path().starts_with("/Kami-Launcher/Kami-Launcher/releases/download/");
    if !allowed_initial_url {
        return Err("La mise à jour doit provenir des releases HTTPS officielles de Kami Launcher.".to_string());
    }

    let safe_name: String = filename
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let safe_name = if safe_name.trim_matches('.').is_empty() {
        "KamiLauncher-Update.exe".to_string()
    } else {
        safe_name
    };

    let update_dir = std::env::temp_dir().join("kami-launcher-updates");
    fs::create_dir_all(&update_dir).map_err(|e| format!("Dossier temp erreur: {e}"))?;
    let target_path = update_dir.join(&safe_name);

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(180))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            let next = attempt.url();
            let host_ok = matches!(
                next.host_str(),
                Some("github.com")
                    | Some("objects.githubusercontent.com")
                    | Some("release-assets.githubusercontent.com")
                    | Some("github-releases.githubusercontent.com")
            );
            if next.scheme() == "https" && host_ok && attempt.previous().len() < 5 {
                attempt.follow()
            } else {
                attempt.stop()
            }
        }))
        .build()
        .map_err(|e| format!("Client HTTP erreur: {e}"))?;

    let resp = client
        .get(&url)
        .header("User-Agent", "KamiLauncher-Updater")
        .send()
        .await
        .map_err(|e| format!("Téléchargement échoué: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Téléchargement HTTP {}", resp.status()));
    }
    const MAX_UPDATE_BYTES: u64 = 1024 * 1024 * 1024;
    if resp.content_length().is_some_and(|len| len > MAX_UPDATE_BYTES) {
        return Err("Fichier de mise à jour trop volumineux.".to_string());
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Lecture téléchargement échouée: {e}"))?;
    if bytes.is_empty() || bytes.len() as u64 > MAX_UPDATE_BYTES {
        return Err("Fichier de mise à jour vide ou trop volumineux.".to_string());
    }
    fs::write(&target_path, &bytes).map_err(|e| format!("Écriture fichier échouée: {e}"))?;

    // Start a tiny detached helper which waits for this process to exit before
    // opening the installer. The installer therefore never needs permission to
    // terminate Game Launcher or replace files while they are still in use.
    let launcher_pid = std::process::id();

    #[cfg(target_os = "windows")]
    {
        let helper_path = update_dir.join(format!("install-update-after-exit-{launcher_pid}.ps1"));
        let installer_path = target_path.to_string_lossy().replace('\'', "''");
        let script = format!(
            "$launcherPid = {launcher_pid}\n$installerPath = '{installer_path}'\nwhile (Get-Process -Id $launcherPid -ErrorAction SilentlyContinue) {{ Start-Sleep -Milliseconds 250 }}\nStart-Process -FilePath $installerPath\nRemove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue\n"
        );
        fs::write(&helper_path, script)
            .map_err(|e| format!("Écriture du programme de mise à jour impossible: {e}"))?;
        std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
            ])
            .arg(&helper_path)
            .spawn()
            .map_err(|e| format!("Démarrage du programme de mise à jour impossible: {e}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        let helper_path = update_dir.join(format!("install-update-after-exit-{launcher_pid}.sh"));
        let installer_path = target_path.to_string_lossy().replace('\'', "'\\''");
        let script = format!(
            "#!/bin/sh\nlauncher_pid={launcher_pid}\ninstaller_path='{installer_path}'\nwhile kill -0 \"$launcher_pid\" 2>/dev/null; do sleep 0.25; done\nopen \"$installer_path\" >/dev/null 2>&1 || true\nrm -f -- \"$0\"\n"
        );
        fs::write(&helper_path, script)
            .map_err(|e| format!("Écriture du programme de mise à jour impossible: {e}"))?;
        std::process::Command::new("sh")
            .arg(&helper_path)
            .spawn()
            .map_err(|e| format!("Démarrage du programme de mise à jour impossible: {e}"))?;
    }

    #[cfg(target_os = "linux")]
    {
        let helper_path = update_dir.join(format!("install-update-after-exit-{launcher_pid}.sh"));
        let installer_path = target_path.to_string_lossy().replace('\'', "'\\''");
        let script = format!(
            "#!/bin/sh\nlauncher_pid={launcher_pid}\ninstaller_path='{installer_path}'\nwhile kill -0 \"$launcher_pid\" 2>/dev/null; do sleep 0.25; done\nxdg-open \"$installer_path\" >/dev/null 2>&1 || true\nrm -f -- \"$0\"\n"
        );
        fs::write(&helper_path, script)
            .map_err(|e| format!("Écriture du programme de mise à jour impossible: {e}"))?;
        std::process::Command::new("sh")
            .arg(&helper_path)
            .spawn()
            .map_err(|e| format!("Démarrage du programme de mise à jour impossible: {e}"))?;
    }

    let app_to_exit = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(450));
        app_to_exit.exit(0);
    });

    Ok(target_path.to_string_lossy().to_string())
}

#[cfg(test)]
mod prism_process_tests {
    use super::process_command_matches_prism_instance;
    use std::ffi::OsString;

    #[test]
    fn prism_instance_process_matches_game_dir_only_inside_instance() {
        let command = vec![
            OsString::from("java"),
            OsString::from("--gameDir"),
            OsString::from("/home/user/PrismLauncher/instances/Survival/minecraft"),
        ];
        assert!(process_command_matches_prism_instance(
            &command,
            "/home/user/PrismLauncher/instances/Survival"
        ));
        assert!(!process_command_matches_prism_instance(
            &command,
            "/home/user/PrismLauncher/instances/Creative"
        ));
    }
}

#[cfg(test)]
mod update_asset_tests {
    use super::{pick_platform_asset_for, GithubAsset};

    fn asset(name: &str) -> GithubAsset {
        GithubAsset {
            name: name.to_string(),
            browser_download_url: String::new(),
        }
    }

    #[test]
    fn prefers_new_asset_names_for_the_requested_platform() {
        let assets = vec![
            asset("KamiLauncher-2.1.0-Linux-amd64.AppImage"),
            asset("KamiLauncher-2.1.0-Windows-x64-setup.exe"),
            asset("KamiLauncher-2.1.0-macOS-universal.dmg"),
        ];

        let selected = pick_platform_asset_for(&assets, "Windows", &[".exe", ".msi"]).unwrap();
        assert_eq!(selected.name, "KamiLauncher-2.1.0-Windows-x64-setup.exe");
    }

    #[test]
    fn prefers_appimage_then_deb_then_rpm_on_linux() {
        let assets = vec![
            asset("KamiLauncher-2.1.0-Linux-amd64.rpm"),
            asset("KamiLauncher-2.1.0-Linux-amd64.deb"),
            asset("KamiLauncher-2.1.0-Linux-amd64.AppImage"),
        ];

        let selected = pick_platform_asset_for(
            &assets,
            "Linux",
            &[".AppImage", ".deb", ".rpm"],
        )
        .unwrap();
        assert_eq!(selected.name, "KamiLauncher-2.1.0-Linux-amd64.AppImage");
    }

    #[test]
    fn keeps_compatibility_with_legacy_release_asset_names() {
        let assets = vec![asset("Kami.Launcher_1.0.0_x64-setup.exe")];

        let selected = pick_platform_asset_for(&assets, "Windows", &[".exe", ".msi"]).unwrap();
        assert_eq!(selected.name, "Kami.Launcher_1.0.0_x64-setup.exe");
    }
}

mod secure_store;
mod auth;
mod desktop_shortcut;
mod igdb;
mod sgdb;
mod capture;
#[cfg(any(target_os = "windows", test))]
mod audio_timeline;
#[cfg(target_os = "windows")]
mod windows_capture;
#[cfg(target_os = "macos")]
mod macos_capture;
mod commands;
mod fps_benchmark;
mod fps_overlay;
mod fps_hardware;
mod ffmpeg;
mod diagnostics;
mod discord_rpc;
mod egdata;
#[cfg(any(target_os = "windows", test))]
mod epic_egstore;
mod epic_local;
mod epic_log;
#[cfg(target_os = "linux")]
mod heroic_local;
mod launchers_local;
mod medal;
mod models;
mod ocr;
mod optimizer;
mod overlay;
mod platform;
mod plugins;
mod proc_scan;
mod save_manager;
mod steam_api;
mod steam_local;
mod storage;
mod thumbs;
mod valorant;
mod vdf;
mod watcher;

use fps_benchmark::{cancel_fps_benchmark, export_fps_benchmark_csv, delete_fps_benchmark_record, get_fps_benchmark_environment, get_fps_benchmark_history, get_fps_benchmark_processes, get_fps_benchmark_status, get_fps_recording_config, install_fps_benchmark_tool, save_fps_recording_config, set_fps_benchmark_tool_path, start_fps_benchmark, stop_fps_session_recording};
use commands::{
    add_custom_game, add_timeline_bookmark, apply_boost_preset, apply_windows_gaming_baseline,
    capture_clip_frame, check_for_update, clean_shader_and_temp_cache, compress_for_discord,
    copy_capture_to_clipboard, delete_capture, download_and_install_update, get_boost_status, get_clip_waveform,
    get_app_build_info, get_app_version, get_discord_application_name, get_discord_rpc_status, get_epic_path, get_launcher_diagnostics, export_launcher_diagnostics, get_game_achievements, get_game_details, get_games,
    get_hd_backdrop, get_latest_overlay_toast, get_playtime_analytics, get_prism_instance_details, get_prism_instance_mod_updates, get_prism_instance_modpack_versions, update_prism_instance_modpack, get_prism_instance_asset_metadata, get_prism_instance_files, sync_all_prism_instance_screenshots, get_prism_instance_screenshot_paths, read_prism_instance_text_file, open_prism_instance_location, delete_prism_instance_file, set_prism_instance_mod_enabled, search_prism_modrinth_projects, install_prism_modrinth_project, import_prism_instance_file, import_prism_instance_world, backup_prism_instance_world, read_prism_instance_options, save_prism_instance_options, get_prism_instance_console_log, upload_prism_instance_console_log, get_prism_instance_servers, save_prism_instance_servers, update_prism_instance_mod, read_prism_instance_config, save_prism_instance_config, export_playtime_csv, get_replay_status, get_storage_overview,
    get_running_games, get_plugins, set_plugin_enabled, get_settings, get_steam_path, get_steam_social, get_uninstalled_steam_games, install_steam_game, import_playnite_custom_games, install_cs2_gsi,
    debug_log, get_debug_log_path, get_platform_info, get_microphone_input_level, get_microphone_test_level, start_microphone_test, stop_microphone_test, install_dota2_gsi, launch_game, list_audio_devices, list_captures, open_app_data_folder,
    open_captures_folder, open_game_folder, remove_custom_game, update_custom_game, set_custom_game_logo, set_game_discord_rpc_profile, set_game_discord_rpc_mode, set_game_discord_rpc_kami_option, sync_discord_rpc_cover_urls, remove_game_discord_rpc_appearance_override, reset_all_discord_rpc_appearance_overrides, rename_capture,
    reset_custom_heroes, reset_local_playtime_data, restore_boost, run_manual_boost, save_replay_clip, save_settings,
    send_capture_to_discord_webhook, set_custom_art, set_custom_hero, set_playtime_offset, set_game_boost_config, share_clip_link,
    start_replay_buffer, stop_game, stop_replay_buffer, take_screenshot,
    test_overlay_notification, toggle_favorite, set_favorite_order, set_custom_collections, set_game_visibility, toggle_pin_capture, trim_clip, uninstall_app,
    update_boost_settings, update_capture_settings, update_discord_settings, update_preferences,
    set_game_fps_overlay_preferences, reset_game_fps_overlay_preferences,
    update_profile_customization, update_cloud_sync_settings, update_steam_api_key, test_supabase_connection,
    update_discord_rpc_assets,
    apply_clip_audio_volumes,
    extract_clip_audio_tracks,
    read_clip_audio_preview,
};
use tauri_plugin_global_shortcut::ShortcutState;
use tauri_plugin_deep_link::DeepLinkExt;
use std::collections::HashMap;
use std::sync::Mutex;
use crate::models::Game;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};


fn build_tray_menu(
    app: &AppHandle,
    settings: &models::AppSettings,
    favorite_games: &[Game],
) -> tauri::Result<(Menu<tauri::Wry>, HashMap<String, Game>)> {
    let has_pinned_favorites = settings
        .tray_pinned_favorites
        .iter()
        .any(|id| favorite_games.iter().any(|game| &game.id == id));

    let (open_label, favorites_label, no_favorites_label, screenshot_label, replay_label, captures_label, quit_label) =
        match (settings.language.as_str(), has_pinned_favorites) {
            ("fr", true) => ("Ouvrir Kami Launcher", "Autres favoris", "Aucun jeu favori", "Faire une capture d’écran", "Enregistrer le replay", "Ouvrir les captures", "Quitter Kami Launcher"),
            ("fr", false) => ("Ouvrir Kami Launcher", "Lancer un jeu favori", "Aucun jeu favori", "Faire une capture d’écran", "Enregistrer le replay", "Ouvrir les captures", "Quitter Kami Launcher"),
            ("es", true) => ("Abrir Kami Launcher", "Otros favoritos", "No hay juegos favoritos", "Hacer una captura", "Guardar la repetición", "Abrir capturas", "Salir de Kami Launcher"),
            ("es", false) => ("Abrir Kami Launcher", "Jugar a un favorito", "No hay juegos favoritos", "Hacer una captura", "Guardar la repetición", "Abrir capturas", "Salir de Kami Launcher"),
            ("de", true) => ("Kami Launcher öffnen", "Weitere Favoriten", "Keine Favoriten", "Screenshot aufnehmen", "Replay speichern", "Aufnahmen öffnen", "Kami Launcher beenden"),
            ("de", false) => ("Kami Launcher öffnen", "Favorit starten", "Keine Favoriten", "Screenshot aufnehmen", "Replay speichern", "Aufnahmen öffnen", "Kami Launcher beenden"),
            (_, true) => ("Open Kami Launcher", "Other favorites", "No favorite games", "Take screenshot", "Save replay clip", "Open captures", "Quit Kami Launcher"),
            (_, false) => ("Open Kami Launcher", "Launch a favorite game", "No favorite games", "Take screenshot", "Save replay clip", "Open captures", "Quit Kami Launcher"),
        };

    let menu = Menu::new(app)?;
    let open_item = MenuItem::with_id(app, "show", open_label, true, None::<&str>)?;
    let separator_top = PredefinedMenuItem::separator(app)?;
    menu.append(&open_item)?;
    menu.append(&separator_top)?;

    let mut favorite_map = HashMap::new();
    let mut pinned_ids = Vec::new();

    // Pinned favorites are promoted to top-level tray entries for one-click launch.
    for game_id in &settings.tray_pinned_favorites {
        if let Some(game) = favorite_games.iter().find(|game| &game.id == game_id) {
            let item_id = format!("favorite_launch_{}", game.id);
            let item = MenuItem::with_id(app, item_id, game.name.as_str(), true, None::<&str>)?;
            menu.append(&item)?;
            pinned_ids.push(game.id.clone());
            favorite_map.insert(game.id.clone(), game.clone());
        }
    }

    let other_favorites: Vec<&Game> = favorite_games
        .iter()
        .filter(|game| !pinned_ids.iter().any(|id| id == &game.id))
        .collect();

    // Keep unpinned favorites grouped; pinned games stay directly accessible above.
    if !other_favorites.is_empty() || favorite_games.is_empty() {
        if !pinned_ids.is_empty() {
            let separator_favorites = PredefinedMenuItem::separator(app)?;
            menu.append(&separator_favorites)?;
        }

        let favorites_submenu = Submenu::new(app, favorites_label, true)?;
        for game in other_favorites {
            let item_id = format!("favorite_launch_{}", game.id);
            let item = MenuItem::with_id(app, item_id, game.name.as_str(), true, None::<&str>)?;
            favorites_submenu.append(&item)?;
            favorite_map.insert(game.id.clone(), game.clone());
        }

        if favorite_games.is_empty() {
            let empty_item = MenuItem::with_id(
                app,
                "favorites_empty",
                no_favorites_label,
                false,
                None::<&str>,
            )?;
            favorites_submenu.append(&empty_item)?;
        }

        menu.append(&favorites_submenu)?;
    }

    let separator_middle = PredefinedMenuItem::separator(app)?;
    let screenshot_item = MenuItem::with_id(
        app, "screenshot", screenshot_label, settings.capture.enabled, None::<&str>,
    )?;
    let replay_active = commands::get_replay_status(app.clone()).active;
    let replay_item = MenuItem::with_id(
        app, "save_replay", replay_label, settings.capture.enabled && replay_active, None::<&str>,
    )?;
    let captures_item = MenuItem::with_id(app, "captures", captures_label, true, None::<&str>)?;
    let separator_bottom = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", quit_label, true, None::<&str>)?;

    menu.append(&separator_middle)?;
    menu.append(&screenshot_item)?;
    menu.append(&replay_item)?;
    menu.append(&captures_item)?;
    menu.append(&separator_bottom)?;
    menu.append(&quit_item)?;

    Ok((menu, favorite_map))
}

#[tauri::command]
fn sync_tray_favorites(app: AppHandle, games: Vec<Game>) -> Result<(), String> {
    let mut settings = storage::load_settings(&app);
    let mut favorites: Vec<Game> = games
        .into_iter()
        .filter(|game| game.is_favorite)
        .collect();
    favorites.sort_by_key(|game| {
        settings
            .favorites
            .iter()
            .position(|favorite_id| favorite_id == &game.id)
            .unwrap_or(usize::MAX)
    });

    let previous_pins = settings.tray_pinned_favorites.clone();
    settings
        .tray_pinned_favorites
        .retain(|game_id| favorites.iter().any(|game| &game.id == game_id));

    let (menu, favorite_map) =
        build_tray_menu(&app, &settings, &favorites)
            .map_err(|error| error.to_string())?;

    {
        let state = app.state::<Mutex<HashMap<String, Game>>>();
        let mut current = state
            .lock()
            .map_err(|_| "Impossible d’actualiser les favoris du menu tray.".to_string())?;
        *current = favorite_map;
    }

    let tray = app.state::<tauri::tray::TrayIcon>();
    tray.set_menu(Some(menu))
        .map_err(|error| error.to_string())?;

    if settings.tray_pinned_favorites != previous_pins {
        storage::save_settings_to_disk(&app, &settings)?;
    }

    Ok(())
}

#[tauri::command]
fn toggle_tray_favorite_pin(app: AppHandle, game_id: String) -> Result<Vec<String>, String> {
    let mut settings = storage::load_settings(&app);

    if !settings.favorites.iter().any(|favorite_id| favorite_id == &game_id) {
        return Err("Seuls les jeux favoris peuvent être épinglés dans le menu tray.".to_string());
    }

    if let Some(position) = settings
        .tray_pinned_favorites
        .iter()
        .position(|pinned_id| pinned_id == &game_id)
    {
        settings.tray_pinned_favorites.remove(position);
    } else {
        settings.tray_pinned_favorites.push(game_id);
    }

    let updated = settings.tray_pinned_favorites.clone();
    storage::save_settings_to_disk(&app, &settings)?;
    Ok(updated)
}


#[cfg(target_os = "macos")]
fn update_macos_dock_icon(app: AppHandle, png: Vec<u8>) -> Result<(), String> {
    let (sender, receiver) = std::sync::mpsc::channel();

    app.run_on_main_thread(move || {
        use objc2::{AnyThread, MainThreadMarker};
        use objc2_app_kit::{NSApplication, NSImage};
        use objc2_foundation::NSData;

        let result = (|| {
            let marker = MainThreadMarker::new()
                .ok_or("Thread principal AppKit indisponible")?;
            let data = NSData::with_bytes(&png);
            let image = NSImage::initWithData(NSImage::alloc(), &data)
                .ok_or("Impossible de décoder l’icône du Dock")?;

            unsafe {
                NSApplication::sharedApplication(marker)
                    .setApplicationIconImage(Some(&image));
            }

            Ok::<(), String>(())
        })();

        let _ = sender.send(result);
    }).map_err(|error| error.to_string())?;

    receiver.recv()
        .map_err(|error| error.to_string())?
}

#[tauri::command]
fn update_tray_icon(app: AppHandle, png: Vec<u8>, template: bool) -> Result<(), String> {
    if png.len() < 8 || &png[..8] != b"\x89PNG\r\n\x1a\n" {
        return Err("Image d’icône PNG invalide.".into());
    }

    let tray_icon = tauri::image::Image::from_bytes(&png)
        .map_err(|error| format!("Impossible de décoder l’icône : {error}"))?;
    let tray = app.state::<tauri::tray::TrayIcon>();
    tray.set_icon(Some(tray_icon))
        .map_err(|error| format!("Impossible de mettre à jour le Tray : {error}"))?;

    #[cfg(target_os = "macos")]
    tray.set_icon_as_template(template)
        .map_err(|error| format!("Impossible de configurer l’icône de la barre des menus : {error}"))?;


    #[cfg(not(target_os = "macos"))]
    let _ = template;


    Ok(())
}

#[tauri::command]
fn update_app_icon(app: AppHandle, png: Vec<u8>) -> Result<(), String> {
    if png.len() < 8 || &png[..8] != b"\x89PNG\r\n\x1a\n" {
        return Err("Image d’icône PNG invalide.".into());
    }

    #[cfg(target_os = "macos")]
    update_macos_dock_icon(app.clone(), png.clone())?;

    #[cfg(target_os = "windows")]
    if let Some(window) = app.get_webview_window("main") {
        let window_icon = tauri::image::Image::from_bytes(&png)
            .map_err(|error| format!("Impossible de décoder l’icône de fenêtre : {error}"))?;
        window.set_icon(window_icon)
            .map_err(|error| format!("Impossible de mettre à jour l’icône de fenêtre : {error}"))?;
    }

    Ok(())
}

fn show_main_window(app: &tauri::AppHandle) {
    #[cfg(target_os = "macos")]
    {
        // A visible main window should behave like a regular macOS app and
        // appear in the Dock. Switch back to accessory mode when it is hidden.
        if let Err(error) = app.set_activation_policy(tauri::ActivationPolicy::Regular) {
            eprintln!("Could not restore regular macOS activation policy: {error}");
        }
        if let Err(error) = app.set_dock_visibility(true) {
            eprintln!("Could not show Kami Launcher in the macOS Dock: {error}");
        }
    }

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// True when the launcher was started in the background (login autostart): the window stays hidden.
static STARTED_HIDDEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The main window starts invisible so the user never sees a blank frame. The interface
/// calls this once its loading screen is painted.
#[tauri::command]
fn reveal_main_window(app: tauri::AppHandle) {
    if STARTED_HIDDEN.load(std::sync::atomic::Ordering::Relaxed) {
        return;
    }

    // Always activate and focus the main window. On macOS, is_visible() can be
    // true while the app still needs an explicit activation after startup.
    show_main_window(&app);
}

#[cfg(target_os = "windows")]
pub fn run_fps_capture_helper(config: &str) -> i32 {
    fps_benchmark::run_fps_capture_helper(config)
}

#[cfg(not(target_os = "windows"))]
pub fn run_fps_capture_helper(_config: &str) -> i32 {
    2
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // Register first so a second process is forwarded before other plugins initialize.
    #[cfg(any(target_os = "windows", target_os = "linux", target_os = "macos"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(
        |app, _args, _cwd| show_main_window(app),
    ));

    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        capture::handle_global_shortcut(app, shortcut);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--background"]),
        ));

    let app = builder
        .setup(|app| {
            // Login autostart must remain hidden; regular launches should reveal
            // the native macOS window before any potentially slow startup work.
            let started_hidden = std::env::args().any(|arg| arg == "--background");
            if started_hidden {
                STARTED_HIDDEN.store(true, std::sync::atomic::Ordering::Relaxed);
            }

            #[cfg(target_os = "macos")]
            {
                let handle = app.handle();
                if let Err(error) = handle.set_activation_policy(tauri::ActivationPolicy::Regular) {
                    eprintln!("Could not set regular macOS activation policy: {error}");
                }
                if let Err(error) = handle.set_dock_visibility(true) {
                    eprintln!("Could not show Kami Launcher in the macOS Dock: {error}");
                }

            }

            let deep_link_handle = app.handle().clone();
            if let Some(urls) = app.deep_link().get_current()? {
                for url in urls {
                    let handle = deep_link_handle.clone();
                    tauri::async_runtime::spawn(auth::handle_deep_link(handle, url.to_string()));
                }
            }
            let event_handle = deep_link_handle.clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    let handle = event_handle.clone();
                    tauri::async_runtime::spawn(auth::handle_deep_link(handle, url.to_string()));
                }
            });
            let handle = app.handle().clone();

            // Reset the app's Screen Recording TCC entry once per installed app
            // version. This runs on first launch after install/update, not on every
            // normal launch, and leaves other applications' permissions untouched.
            #[cfg(target_os = "macos")]
            {
                let permission_handle = handle.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    use std::process::Command;
                    let version = env!("CARGO_PKG_VERSION");
                    let marker = permission_handle
                        .path()
                        .app_config_dir()
                        .ok()
                        .map(|dir| dir.join("screen-capture-tcc-reset-version"));
                    let Some(marker) = marker else { return; };
                    if std::fs::read_to_string(&marker).ok().as_deref() == Some(version) {
                        return;
                    }
                    let result = Command::new("/usr/bin/tccutil")
                        .args(["reset", "ScreenCapture", "com.personal.steamlauncher"])
                        .status();
                    if matches!(result, Ok(status) if status.success()) {
                        if let Some(parent) = marker.parent() {
                            let _ = std::fs::create_dir_all(parent);
                        }
                        let _ = std::fs::write(marker, version);
                    }
                });
            }

            let settings = storage::load_settings(&handle);
            app.manage(Mutex::new(HashMap::<String, Game>::new()));

            // Keep the process alive when the main window is closed. On macOS,
            // Info.plist marks the app as an agent so it lives in the menu bar, not the Dock.
            let tray_menu = build_tray_menu(app.handle(), &settings, &[])?.0;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&tray_menu)
                .tooltip("Kami Launcher")
                .show_menu_on_left_click(cfg!(target_os = "macos"))
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "screenshot" => {
                        if let Err(error) = commands::take_screenshot(app.clone()) {
                            eprintln!("Tray screenshot failed: {error}");
                        }
                    }
                    "save_replay" => {
                        if let Err(error) = commands::save_replay_clip(app.clone()) {
                            eprintln!("Tray replay save failed: {error}");
                        }
                    }
                    "captures" => {
                        if let Err(error) = commands::open_captures_folder(app.clone()) {
                            eprintln!("Could not open captures folder: {error}");
                        }
                    }
                    "quit" => app.exit(0),
                    id => {
                        if let Some(game_id) = id.strip_prefix("favorite_launch_") {
                            let game = {
                                let state = app.state::<Mutex<HashMap<String, Game>>>();
                                state.lock().ok().and_then(|games| games.get(game_id).cloned())
                            };

                            if let Some(game) = game {
                                if game.source == "steam" && game.install_dir.is_none() {
                                    if let Some(appid) = game.appid.clone() {
                                        if let Err(error) = commands::install_steam_game(appid) {
                                            eprintln!("Could not open Steam install for {}: {error}", game.name);
                                        }
                                        return;
                                    }
                                }

                                if let Err(error) = commands::launch_game(
                                    app.clone(),
                                    game.id.clone(),
                                    game.source.clone(),
                                    game.exe_path.clone(),
                                ) {
                                    eprintln!("Could not launch favorite {}: {error}", game.name);
                                }
                            }
                        }
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        #[cfg(not(target_os = "macos"))]
                        show_main_window(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let tray = tray_builder.build(app)?;
            app.manage(tray);

            if let Some(window) = app.get_webview_window("main") {
                let close_window = window.clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = close_window.hide();

                        #[cfg(target_os = "macos")]
                        {
                            let app = close_window.app_handle();
                            if let Err(error) = app.set_activation_policy(tauri::ActivationPolicy::Accessory) {
                                eprintln!("Could not switch to macOS accessory activation policy: {error}");
                            }
                            if let Err(error) = app.set_dock_visibility(false) {
                                eprintln!("Could not hide Kami Launcher from the macOS Dock: {error}");
                            }
                        }
                    }
                });

                // The autostart plugin registers --background so login launches
                // keep the UI hidden until the user clicks the tray/menu-bar icon.
                if started_hidden {
                    let _ = window.hide();
                } else {
                    // macOS is revealed by the frontend only after the startup
                    // logo and progress bar have been painted. Keep the legacy
                    // fallback on other platforms only.
                    #[cfg(not(target_os = "macos"))]
                    {
                        let fallback = window.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_secs(5));
                            if !STARTED_HIDDEN.load(std::sync::atomic::Ordering::Relaxed)
                                && !fallback.is_visible().unwrap_or(true)
                            {
                                let _ = fallback.show();
                            }
                        });
                    }
                }
            }

            let _ = capture::sync_global_shortcuts(&handle, &settings.capture);
            // Do not touch the Keychain during startup. The account session is
            // restored lazily when an account operation actually needs it; this
            // avoids an unsolicited macOS authorization prompt on first launch.
            if settings.capture.auto_start_replay {
                let bg = handle.clone();
                std::thread::spawn(move || {
                    let _ = capture::start_replay_buffer(&bg);
                });
            }
            if settings.discord_rpc_enabled && settings.discord_rpc_show_idle && !settings.discord_rpc_only_selected_games {
                let discord_enabled = settings.discord_rpc_enabled;
                let discord_client_id = settings.discord_client_id.clone();
                let discord_launcher_image_url = discord_rpc::launcher_image_url(&settings.discord_rpc_launcher_theme).to_string();
                let discord_shortcut_image_url = discord_rpc::small_image_url(&settings.discord_rpc_small_image_theme).to_string();
                std::thread::spawn(move || {
                    discord_rpc::sync_discord_presence_with_assets(
                        discord_enabled,
                        &discord_client_id,
                        None,
                        None,
                        &discord_launcher_image_url,
                        &discord_shortcut_image_url,
                        None,
                        false,
                    );
                });
            }
            // Remove stale dedicated-GPU preferences left by earlier Kuro builds.
            std::thread::spawn(optimizer::repair_gpu_preferences_once);
            let rt_app = handle.clone();
            optimizer::start_realtime_boost_daemon(rt_app);
            watcher::start_background_watcher(handle);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_steam_path,
            get_epic_path,
            get_launcher_diagnostics,
            export_launcher_diagnostics,
            get_games,
            sync_tray_favorites,
            toggle_tray_favorite_pin,
            update_tray_icon,
            update_app_icon,
            get_plugins,
            set_plugin_enabled,
            get_uninstalled_steam_games,
            install_steam_game,
            get_storage_overview,
            get_playtime_analytics,
            reset_local_playtime_data,
            export_playtime_csv,
            launch_game,
            get_running_games,
            get_fps_benchmark_environment,
            fps_overlay::toggle_fps_stats_overlay,
            fps_overlay::is_fps_stats_overlay_visible,
            fps_overlay::resize_fps_stats_overlay,
            fps_overlay::begin_fps_stats_overlay_drag,
            fps_overlay::move_fps_stats_overlay_from_drag_handle,
            fps_overlay::preview_fps_stats_overlay_scale,
            fps_overlay::save_fps_stats_overlay_position,
            fps_overlay::save_fps_stats_overlay_scale,
            fps_overlay::get_fps_stats_overlay_geometry,
            install_fps_benchmark_tool,
            set_fps_benchmark_tool_path,
            get_fps_recording_config,
            save_fps_recording_config,
            stop_fps_session_recording,
            get_fps_benchmark_processes,
            start_fps_benchmark,
            cancel_fps_benchmark,
            get_fps_benchmark_status,
            get_fps_benchmark_history,
            delete_fps_benchmark_record,
            export_fps_benchmark_csv,
            stop_game,
            get_settings,
            save_settings,
            update_preferences,
            set_game_fps_overlay_preferences,
            reset_game_fps_overlay_preferences,
            update_cloud_sync_settings,
            update_steam_api_key,
            test_supabase_connection,
            auth::game_launcher_sign_up,
            auth::game_launcher_sync_now,
            auth::game_launcher_reset_cloud_playtime_data,
            auth::game_launcher_resend_confirmation,
            auth::game_launcher_sign_in,
            auth::game_launcher_restore_session,
            auth::game_launcher_auth_status,
            auth::game_launcher_sign_out,
            update_profile_customization,
            update_discord_settings,
            update_discord_rpc_assets,
            remove_game_discord_rpc_appearance_override,
            reset_all_discord_rpc_appearance_overrides,
            get_discord_rpc_status,
            get_discord_application_name,
            send_capture_to_discord_webhook,
            get_boost_status,
            update_boost_settings,
            apply_boost_preset,
            set_game_boost_config,
            apply_windows_gaming_baseline,
            run_manual_boost,
            restore_boost,
            clean_shader_and_temp_cache,
            get_game_achievements,
            update_capture_settings,
            toggle_favorite,
            set_favorite_order,
            set_custom_collections,
            set_game_visibility,
            add_custom_game,
            import_playnite_custom_games,
            remove_custom_game,
            update_custom_game,
            set_custom_game_logo,
            set_game_discord_rpc_profile,
            set_game_discord_rpc_mode,
            set_game_discord_rpc_kami_option,
            sync_discord_rpc_cover_urls,
            get_steam_social,
            get_hd_backdrop,
            get_game_details,
            get_prism_instance_details,
            get_prism_instance_mod_updates,
            get_prism_instance_modpack_versions,
            update_prism_instance_modpack,
            get_prism_instance_asset_metadata,
            get_prism_instance_files,
            sync_all_prism_instance_screenshots,
            get_prism_instance_screenshot_paths,
            read_prism_instance_text_file,
            open_prism_instance_location,
            delete_prism_instance_file,
            set_prism_instance_mod_enabled,
            search_prism_modrinth_projects,
            install_prism_modrinth_project,
            import_prism_instance_file,
            import_prism_instance_world,
            backup_prism_instance_world,
            read_prism_instance_options,
            save_prism_instance_options,
            get_prism_instance_console_log,
            upload_prism_instance_console_log,
            get_prism_instance_servers,
            save_prism_instance_servers,
            update_prism_instance_mod,
            read_prism_instance_config,
            save_prism_instance_config,
            set_custom_hero,
            set_custom_art,
            set_playtime_offset,
            open_game_folder,
            open_app_data_folder,
            uninstall_app,
            reset_custom_heroes,
            install_cs2_gsi,
            install_dota2_gsi,
            list_audio_devices,
            commands::list_output_devices,
            get_microphone_input_level,
            get_microphone_test_level,
            start_microphone_test,
            stop_microphone_test,
            get_platform_info,
            ffmpeg::install_ffmpeg,
            igdb::get_igdb_status,
            igdb::get_igdb_client_secret,
            igdb::set_igdb_credentials,
            igdb::clear_igdb_credentials,
            igdb::test_igdb_connection,
            igdb::search_igdb_games,
            egdata::get_egdata_status,
            egdata::get_egdata_key,
            egdata::set_egdata_key,
            egdata::clear_egdata_key,
            egdata::get_epic_metadata,
            sgdb::get_sgdb_status,
            sgdb::get_sgdb_key,
            sgdb::set_sgdb_key,
            sgdb::clear_sgdb_key,
            sgdb::search_sgdb_games,
            sgdb::get_sgdb_images,
            reveal_main_window,
            desktop_shortcut::apply_desktop_shortcut,
            desktop_shortcut::remove_desktop_shortcut,
            commands::get_autostart_enabled,
            commands::set_autostart_enabled,
            debug_log,
            get_debug_log_path,
            get_replay_status,
            start_replay_buffer,
            stop_replay_buffer,
            save_replay_clip,
            trim_clip,
            apply_clip_audio_volumes,
            extract_clip_audio_tracks,
            read_clip_audio_preview,
            compress_for_discord,
            share_clip_link,
            get_clip_waveform,
            capture_clip_frame,
            rename_capture,
            add_timeline_bookmark,
            get_latest_overlay_toast,
            test_overlay_notification,
            copy_capture_to_clipboard,
            toggle_pin_capture,
            take_screenshot,
            list_captures,
            delete_capture,
            open_captures_folder,
            medal::medal_open_login,
            medal::medal_list_clips,
            medal::medal_sync_recent_clips,
            medal::medal_cached_clips,
            medal::medal_toggle_pin,
            medal::medal_clip_stream,
            get_app_version,
            get_app_build_info,
            check_for_update,
            download_and_install_update,
            save_manager::save_manager_status,
            save_manager::save_manager_set_ludusavi_path,
            save_manager::save_manager_install_ludusavi,
            save_manager::download_playnite_exporter,
            save_manager::save_manager_launch_gui,
            save_manager::save_manager_run,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| match event {
        // Finder activation of an already-running LSUIElement app arrives here.
        // Reuse the existing webview instead of trying to spawn another process.
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => show_main_window(app_handle),
        tauri::RunEvent::Exit => {
            fps_benchmark::stop_active_capture(app_handle);
            capture::stop_replay_buffer_process();
            discord_rpc::disconnect_discord_rpc();
            let _ = optimizer::restore_after_game();
        }
        _ => {}
    });
}

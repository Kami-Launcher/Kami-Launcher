use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const WINDOW_LABEL: &str = "fps-stats-overlay";
const INITIAL_INITIAL_OVERLAY_WIDTH: f64 = 320.0;
const INITIAL_INITIAL_OVERLAY_HEIGHT: f64 = 104.0;
const MIN_INITIAL_OVERLAY_WIDTH: f64 = 120.0;
const MIN_INITIAL_OVERLAY_HEIGHT: f64 = 72.0;
const MAX_INITIAL_OVERLAY_WIDTH: f64 = 1600.0;
const MAX_INITIAL_OVERLAY_HEIGHT: f64 = 1000.0;
const SCREEN_MARGIN: f64 = 18.0;

fn place_overlay(app: &AppHandle, window: &WebviewWindow, overlay_width: f64) {
    if let Ok(Some(monitor)) = app.primary_monitor() {
        let scale = monitor.scale_factor().max(0.1);
        let width = monitor.size().width as f64 / scale;
        let x = (width - overlay_width - SCREEN_MARGIN).max(SCREEN_MARGIN);
        let _ = window.set_position(tauri::Position::Logical(
            tauri::LogicalPosition::new(x, SCREEN_MARGIN),
        ));
    }
}

fn create_overlay(app: &AppHandle) -> Result<WebviewWindow, String> {
    let builder = WebviewWindowBuilder::new(
        app,
        WINDOW_LABEL,
        WebviewUrl::App("index.html?fps-overlay=1".into()),
    )
    .title("Kami FPS Overlay")
    .inner_size(INITIAL_OVERLAY_WIDTH, INITIAL_OVERLAY_HEIGHT)
    .decorations(false)
    .transparent(true);

    // Use WebView2's DirectComposition path for transparent overlay windows.
    // This avoids the opaque/black redirection surface seen on some Windows builds.
    #[cfg(target_os = "windows")]
    let builder = builder
        .no_redirection_bitmap(true)
        // WebView2 must receive an alpha-zero background for real transparency.
        .background_color(tauri::window::Color(0, 0, 0, 0));

    let window = builder
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .shadow(false)
        .visible(false)
        .build()
        .map_err(|error| format!("Création de l’overlay FPS impossible : {error}"))?;

    // The overlay must never steal mouse clicks from the game underneath it.
    window
        .set_ignore_cursor_events(true)
        .map_err(|error| format!("Activation du mode clic traversant impossible : {error}"))?;
    place_overlay(app, &window, INITIAL_OVERLAY_WIDTH);
    window
        .show()
        .map_err(|error| format!("Affichage de l’overlay FPS impossible : {error}"))?;
    Ok(window)
}

fn set_fps_stats_overlay_visible_on_main(app: &AppHandle, visible: bool) -> Result<bool, String> {
    if !visible {
        if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
            window
                .hide()
                .map_err(|error| format!("Masquage de l’overlay FPS impossible : {error}"))?;
        }
        return Ok(false);
    }

    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        window
            .set_always_on_top(true)
            .map_err(|error| format!("Activation du mode toujours au premier plan impossible : {error}"))?;
        window
            .set_ignore_cursor_events(true)
            .map_err(|error| format!("Activation du mode clic traversant impossible : {error}"))?;
        place_overlay(app, &window, INITIAL_OVERLAY_WIDTH);
        window
            .show()
            .map_err(|error| format!("Affichage de l’overlay FPS impossible : {error}"))?;
        return Ok(true);
    }

    create_overlay(app)?;
    Ok(true)
}

/// Apply an overlay visibility change on Tauri's main thread.
pub fn set_fps_stats_overlay_visible(app: &AppHandle, visible: bool) -> Result<bool, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    let callback_app = app.clone();
    app.run_on_main_thread(move || {
        let result = set_fps_stats_overlay_visible_on_main(&callback_app, visible);
        let _ = sender.send(result);
    })
    .map_err(|error| format!("Planification de l’overlay FPS impossible : {error}"))?;

    receiver
        .recv_timeout(std::time::Duration::from_secs(8))
        .map_err(|error| format!("Aucune réponse du thread principal pour l’overlay FPS : {error}"))?
}

#[tauri::command]
pub async fn toggle_fps_stats_overlay(app: AppHandle) -> Result<bool, String> {
    let visible = app.get_webview_window(WINDOW_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false);
    set_fps_stats_overlay_visible(&app, !visible)
}


/// Resize the transparent overlay to the measured dimensions of its rendered content.
#[tauri::command]
pub fn resize_fps_stats_overlay(app: AppHandle, width: f64, height: f64) -> Result<(), String> {
    let requested_width = width.max(MIN_OVERLAY_WIDTH);
    let requested_height = height.max(MIN_OVERLAY_HEIGHT);
    let (sender, receiver) = std::sync::mpsc::channel();
    let callback_app = app.clone();

    app.run_on_main_thread(move || {
        let result = if let Some(window) = callback_app.get_webview_window(WINDOW_LABEL) {
            let (max_width, max_height) = callback_app
                .primary_monitor()
                .ok()
                .flatten()
                .map(|monitor| {
                    let scale = monitor.scale_factor().max(0.1);
                    let size = monitor.size();
                    (
                        (size.width as f64 / scale - SCREEN_MARGIN * 2.0)
                            .max(MIN_OVERLAY_WIDTH)
                            .min(MAX_OVERLAY_WIDTH),
                        (size.height as f64 / scale - SCREEN_MARGIN * 2.0)
                            .max(MIN_OVERLAY_HEIGHT)
                            .min(MAX_OVERLAY_HEIGHT),
                    )
                })
                .unwrap_or((MAX_OVERLAY_WIDTH, MAX_OVERLAY_HEIGHT));

            let width = requested_width.min(max_width);
            let height = requested_height.min(max_height);

            window
                .set_size(tauri::Size::Logical(tauri::LogicalSize::new(width, height)))
                .map_err(|error| format!("Redimensionnement de l’overlay FPS impossible : {error}"))
                .map(|_| place_overlay(&callback_app, &window, width))
        } else {
            Ok(())
        };
        let _ = sender.send(result);
    })
    .map_err(|error| format!("Planification du redimensionnement de l’overlay impossible : {error}"))?;

    receiver
        .recv_timeout(std::time::Duration::from_secs(8))
        .map_err(|error| format!("Aucune réponse du thread principal pour le redimensionnement : {error}"))?
}

#[tauri::command]
pub fn is_fps_stats_overlay_visible(app: AppHandle) -> bool {
    app.get_webview_window(WINDOW_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false)
}

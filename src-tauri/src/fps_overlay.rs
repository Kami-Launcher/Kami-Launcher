use serde::Serialize;
use std::sync::Mutex;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

const WINDOW_LABEL: &str = "fps-stats-overlay";
const DRAG_HANDLE_LABEL: &str = "fps-overlay-drag-handle";
const RESIZE_HANDLE_LABEL: &str = "fps-overlay-resize-handle";

const INITIAL_OVERLAY_WIDTH: f64 = 320.0;
const INITIAL_OVERLAY_HEIGHT: f64 = 104.0;
const MIN_OVERLAY_WIDTH: f64 = 120.0;
const MIN_OVERLAY_HEIGHT: f64 = 72.0;
const MAX_OVERLAY_WIDTH: f64 = 1600.0;
const MAX_OVERLAY_HEIGHT: f64 = 1000.0;
const MIN_OVERLAY_SCALE: f64 = 0.50;
const MAX_OVERLAY_SCALE: f64 = 2.00;
const DRAG_HANDLE_WIDTH: f64 = 24.0;
const DRAG_HANDLE_HEIGHT: f64 = 24.0;
const RESIZE_HANDLE_WIDTH: f64 = 22.0;
const RESIZE_HANDLE_HEIGHT: f64 = 22.0;
const SCREEN_MARGIN: f64 = 18.0;

static BASE_CONTENT_SIZE: Mutex<(f64, f64)> =
    Mutex::new((INITIAL_OVERLAY_WIDTH, INITIAL_OVERLAY_HEIGHT));
static CURRENT_OVERLAY_SCALE: Mutex<f64> = Mutex::new(1.0);
static USER_POSITIONED_THIS_RUN: Mutex<bool> = Mutex::new(false);
static DRAG_HANDLE_ACTIVE: Mutex<bool> = Mutex::new(false);
static RESIZE_DRAG_ACTIVE: Mutex<bool> = Mutex::new(false);

#[derive(Debug, Clone, Serialize)]
pub struct FpsOverlayGeometry {
    pub overlay_x: i32,
    pub overlay_y: i32,
    /// Base content dimensions in physical pixels at a scale of 1.0.
    pub base_width_px: f64,
    pub base_height_px: f64,
    pub resize_handle_width_px: f64,
    pub resize_handle_height_px: f64,
    pub scale: f64,
}

fn current_scale() -> f64 {
    CURRENT_OVERLAY_SCALE
        .lock()
        .map(|scale| *scale)
        .unwrap_or(1.0)
        .clamp(MIN_OVERLAY_SCALE, MAX_OVERLAY_SCALE)
}

fn set_current_scale(scale: f64) {
    if let Ok(mut current) = CURRENT_OVERLAY_SCALE.lock() {
        *current = scale.clamp(MIN_OVERLAY_SCALE, MAX_OVERLAY_SCALE);
    }
}

fn set_user_positioned_this_run(value: bool) {
    if let Ok(mut positioned) = USER_POSITIONED_THIS_RUN.lock() {
        *positioned = value;
    }
}

fn was_user_positioned_this_run() -> bool {
    USER_POSITIONED_THIS_RUN
        .lock()
        .map(|positioned| *positioned)
        .unwrap_or(false)
}

fn set_drag_handle_active(value: bool) {
    if let Ok(mut active) = DRAG_HANDLE_ACTIVE.lock() {
        *active = value;
    }
}

fn is_drag_handle_active() -> bool {
    DRAG_HANDLE_ACTIVE
        .lock()
        .map(|active| *active)
        .unwrap_or(false)
}

fn set_resize_drag_active(value: bool) {
    if let Ok(mut active) = RESIZE_DRAG_ACTIVE.lock() {
        *active = value;
    }
}

fn is_resize_drag_active() -> bool {
    RESIZE_DRAG_ACTIVE
        .lock()
        .map(|active| *active)
        .unwrap_or(false)
}

fn base_content_size() -> (f64, f64) {
    BASE_CONTENT_SIZE
        .lock()
        .map(|size| *size)
        .unwrap_or((INITIAL_OVERLAY_WIDTH, INITIAL_OVERLAY_HEIGHT))
}

fn set_base_content_size(width: f64, height: f64) {
    if let Ok(mut size) = BASE_CONTENT_SIZE.lock() {
        *size = (
            width.clamp(MIN_OVERLAY_WIDTH, MAX_OVERLAY_WIDTH),
            height.clamp(MIN_OVERLAY_HEIGHT, MAX_OVERLAY_HEIGHT),
        );
    }
}

fn set_physical_position(window: &WebviewWindow, x: i32, y: i32) {
    let _ = window.set_position(tauri::Position::Physical(PhysicalPosition::new(x, y)));
}

fn place_overlay(app: &AppHandle, window: &WebviewWindow, overlay_width: f64) {
    let settings = crate::storage::load_settings(app);
    if let (Some(x), Some(y)) = (
        settings.fps_overlay_position_x,
        settings.fps_overlay_position_y,
    ) {
        set_physical_position(window, x, y);
        return;
    }

    if let Ok(Some(monitor)) = app.primary_monitor() {
        let scale = monitor.scale_factor().max(0.1);
        let monitor_position = monitor.position();
        let monitor_size = monitor.size();
        let width_px = (overlay_width * scale).round() as i32;
        let margin_px = (SCREEN_MARGIN * scale).round() as i32;
        let x = monitor_position.x + monitor_size.width as i32 - width_px - margin_px;
        let y = monitor_position.y + margin_px;
        set_physical_position(window, x.max(monitor_position.x + margin_px), y);
    }
}

fn create_transparent_auxiliary_window(
    app: &AppHandle,
    label: &'static str,
    route: &'static str,
    title: &'static str,
    width: f64,
    height: f64,
) -> Result<WebviewWindow, String> {
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App(route.into()))
        .title(title)
        .inner_size(width, height)
        .decorations(false)
        .transparent(true);

    #[cfg(target_os = "windows")]
    let builder = builder
        .no_redirection_bitmap(true)
        .background_color(tauri::window::Color(0, 0, 0, 0));

    let window = builder
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .shadow(false)
        .visible(false)
        .build()
        .map_err(|error| format!("Création d’une poignée de l’overlay FPS impossible : {error}"))?;

    // Only these tiny control windows receive mouse input. The large stats
    // window remains click-through so games underneath keep receiving input.
    window
        .set_ignore_cursor_events(false)
        .map_err(|error| format!("Activation de la poignée interactive impossible : {error}"))?;

    Ok(window)
}

fn ensure_control_windows(app: &AppHandle) -> Result<(), String> {
    if app.get_webview_window(DRAG_HANDLE_LABEL).is_none() {
        create_transparent_auxiliary_window(
            app,
            DRAG_HANDLE_LABEL,
            "index.html?fps-overlay-drag=1",
            "Déplacer l’overlay FPS",
            DRAG_HANDLE_WIDTH,
            DRAG_HANDLE_HEIGHT,
        )?;
    }

    if app.get_webview_window(RESIZE_HANDLE_LABEL).is_none() {
        create_transparent_auxiliary_window(
            app,
            RESIZE_HANDLE_LABEL,
            "index.html?fps-overlay-resize=1",
            "Redimensionner l’overlay FPS",
            RESIZE_HANDLE_WIDTH,
            RESIZE_HANDLE_HEIGHT,
        )?;
    }

    Ok(())
}

fn sync_resize_handle_position(app: &AppHandle, overlay: &WebviewWindow) {
    let Ok(position) = overlay.outer_position() else {
        return;
    };
    let scale_factor = overlay.scale_factor().unwrap_or(1.0).max(0.1);
    let (base_width, base_height) = base_content_size();
    let width_px = (base_width * current_scale() * scale_factor).round() as i32;
    let height_px = (base_height * current_scale() * scale_factor).round() as i32;

    if let Some(handle) = app.get_webview_window(RESIZE_HANDLE_LABEL) {
        let handle_size = handle.outer_size().ok();
        let handle_width = handle_size
            .map(|value| value.width as i32)
            .unwrap_or_else(|| RESIZE_HANDLE_WIDTH as i32);
        let handle_height = handle_size
            .map(|value| value.height as i32)
            .unwrap_or_else(|| RESIZE_HANDLE_HEIGHT as i32);
        let x = position.x + width_px - handle_width;
        let y = position.y + height_px - handle_height;
        set_physical_position(&handle, x, y);
    }
}

fn sync_control_window_positions(app: &AppHandle, overlay: &WebviewWindow) {
    let Ok(position) = overlay.outer_position() else {
        return;
    };

    // Never reposition the window currently being dragged by the OS. Doing so
    // feeds its own Moved event back into startDragging and causes snapping/jitter.
    if !is_drag_handle_active() {
        if let Some(handle) = app.get_webview_window(DRAG_HANDLE_LABEL) {
            set_physical_position(&handle, position.x, position.y);
        }
    }

    sync_resize_handle_position(app, overlay);
}

fn show_control_windows(app: &AppHandle) {
    for label in [DRAG_HANDLE_LABEL, RESIZE_HANDLE_LABEL] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.set_always_on_top(true);
            let _ = window.set_ignore_cursor_events(false);
            let _ = window.show();
        }
    }

    ensure_overlay_control_z_order_monitor(app);
}

static OVERLAY_CONTROL_Z_ORDER_MONITOR_STARTED: std::sync::OnceLock<()> =
    std::sync::OnceLock::new();

/// Games can change the foreground window's z-order when they start. Keep the
/// two small interactive controls above the transparent stats window and
/// restore them if a game or another fullscreen surface pushes them behind.
fn ensure_overlay_control_z_order_monitor(app: &AppHandle) {
    let app = app.clone();
    let _ = OVERLAY_CONTROL_Z_ORDER_MONITOR_STARTED.get_or_init(|| {
        std::thread::spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_secs(1));

            let callback_app = app.clone();
            if app.run_on_main_thread(move || {
                let Some(overlay) = callback_app.get_webview_window(WINDOW_LABEL) else {
                    return;
                };

                if !overlay.is_visible().unwrap_or(false) {
                    hide_control_windows(&callback_app);
                    return;
                }

                // Do not touch the native handles during an active gesture:
                // even an identical z-order update can interrupt native dragging.
                if is_drag_handle_active() || is_resize_drag_active() {
                    return;
                }

                // Re-assert the handles last so they stay above the large
                // click-through window, while the game keeps receiving input
                // everywhere else on the screen.
                for label in [DRAG_HANDLE_LABEL, RESIZE_HANDLE_LABEL] {
                    if let Some(handle) = callback_app.get_webview_window(label) {
                        let _ = handle.set_ignore_cursor_events(false);
                        let _ = handle.set_always_on_top(true);
                        if !handle.is_visible().unwrap_or(false) {
                            let _ = handle.show();
                        }
                    }
                }
            }).is_err() {
                break;
            }
        });
    });
}

fn hide_control_windows(app: &AppHandle) {
    for label in [DRAG_HANDLE_LABEL, RESIZE_HANDLE_LABEL] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.hide();
        }
    }
}

fn apply_overlay_size_on_main(app: &AppHandle, sync_handles: bool) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        let (base_width, base_height) = base_content_size();
        let scale = current_scale();
        let width = (base_width * scale).clamp(MIN_OVERLAY_WIDTH, MAX_OVERLAY_WIDTH);
        let height = (base_height * scale).clamp(MIN_OVERLAY_HEIGHT, MAX_OVERLAY_HEIGHT);

        window
            .set_size(tauri::Size::Logical(tauri::LogicalSize::new(width, height)))
            .map_err(|error| format!("Redimensionnement de l’overlay FPS impossible : {error}"))?;

        let settings = crate::storage::load_settings(app);
        if settings.fps_overlay_position_x.is_none()
            && settings.fps_overlay_position_y.is_none()
            && !was_user_positioned_this_run()
        {
            // Keep the default top-right anchor while content dimensions change.
            place_overlay(app, &window, width);
        }
        if sync_handles && !is_resize_drag_active() {
            sync_control_window_positions(app, &window);
        }
    }

    Ok(())
}

fn create_overlay(app: &AppHandle) -> Result<WebviewWindow, String> {
    let settings = crate::storage::load_settings(app);
    set_current_scale(settings.fps_overlay_scale);

    let builder = WebviewWindowBuilder::new(
        app,
        WINDOW_LABEL,
        WebviewUrl::App("index.html?fps-overlay=1".into()),
    )
    .title("Kami FPS Overlay")
    .inner_size(INITIAL_OVERLAY_WIDTH * current_scale(), INITIAL_OVERLAY_HEIGHT * current_scale())
    .decorations(false)
    .transparent(true);

    // Use WebView2's DirectComposition path for transparent overlay windows.
    #[cfg(target_os = "windows")]
    let builder = builder
        .no_redirection_bitmap(true)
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

    window
        .set_ignore_cursor_events(true)
        .map_err(|error| format!("Activation du mode clic traversant impossible : {error}"))?;

    place_overlay(app, &window, INITIAL_OVERLAY_WIDTH * current_scale());
    ensure_control_windows(app)?;
    sync_control_window_positions(app, &window);
    window
        .show()
        .map_err(|error| format!("Affichage de l’overlay FPS impossible : {error}"))?;
    show_control_windows(app);

    Ok(window)
}

fn set_fps_stats_overlay_visible_on_main(app: &AppHandle, visible: bool) -> Result<bool, String> {
    if !visible {
        if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
            window
                .hide()
                .map_err(|error| format!("Masquage de l’overlay FPS impossible : {error}"))?;
        }
        hide_control_windows(app);
        set_drag_handle_active(false);
        set_resize_drag_active(false);
        return Ok(false);
    }

    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        let settings = crate::storage::load_settings(app);
        set_current_scale(settings.fps_overlay_scale);
        window
            .set_always_on_top(true)
            .map_err(|error| format!("Activation du mode toujours au premier plan impossible : {error}"))?;
        window
            .set_ignore_cursor_events(true)
            .map_err(|error| format!("Activation du mode clic traversant impossible : {error}"))?;
        ensure_control_windows(app)?;
        let (base_width, _) = base_content_size();
        place_overlay(app, &window, base_width * current_scale());
        sync_control_window_positions(app, &window);
        window
            .show()
            .map_err(|error| format!("Affichage de l’overlay FPS impossible : {error}"))?;
        show_control_windows(app);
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

/// The DOM reports its natural (unscaled) size. Tauri applies the current
/// visual scale to the native window so its transparent bounds always match.
#[tauri::command]
pub fn resize_fps_stats_overlay(
    app: AppHandle,
    width: f64,
    height: f64,
    scale: f64,
) -> Result<(), String> {
    set_base_content_size(width, height);
    set_current_scale(scale);

    let (sender, receiver) = std::sync::mpsc::channel();
    let callback_app = app.clone();
    app.run_on_main_thread(move || {
        let result = apply_overlay_size_on_main(&callback_app, true);
        let _ = sender.send(result);
    })
    .map_err(|error| format!("Planification du redimensionnement de l’overlay impossible : {error}"))?;

    receiver
        .recv_timeout(std::time::Duration::from_secs(8))
        .map_err(|error| format!("Aucune réponse du thread principal pour le redimensionnement : {error}"))?
}

#[tauri::command]
pub fn begin_fps_stats_overlay_drag() {
    set_drag_handle_active(true);
}

#[tauri::command]
pub fn move_fps_stats_overlay_from_drag_handle(
    app: AppHandle,
    x: i32,
    y: i32,
) -> Result<(), String> {
    set_user_positioned_this_run(true);
    set_drag_handle_active(true);
    let (sender, receiver) = std::sync::mpsc::channel();
    let callback_app = app.clone();
    app.run_on_main_thread(move || {
        let result = if let Some(window) = callback_app.get_webview_window(WINDOW_LABEL) {
            // Move the stats window and its opposite resize grip, but never move
            // the drag grip itself while Windows is natively dragging that grip.
            window
                .set_position(tauri::Position::Physical(PhysicalPosition::new(x, y)))
                .map_err(|error| format!("Déplacement de l’overlay FPS impossible : {error}"))
                .map(|_| sync_resize_handle_position(&callback_app, &window))
        } else {
            Ok(())
        };
        let _ = sender.send(result);
    })
    .map_err(|error| format!("Planification du déplacement de l’overlay impossible : {error}"))?;

    receiver
        .recv_timeout(std::time::Duration::from_secs(8))
        .map_err(|error| format!("Aucune réponse du thread principal pour le déplacement : {error}"))?
}

#[tauri::command]
pub fn preview_fps_stats_overlay_scale(app: AppHandle, scale: f64) -> Result<(), String> {
    // When the user grabs the corner, preserve the current top-left position
    // while the window grows or shrinks around it.
    set_user_positioned_this_run(true);
    set_resize_drag_active(true);
    set_current_scale(scale);
    let (sender, receiver) = std::sync::mpsc::channel();
    let callback_app = app.clone();
    app.run_on_main_thread(move || {
        let result = apply_overlay_size_on_main(&callback_app, false).and_then(|_| {
            callback_app
                .emit_to(WINDOW_LABEL, "fps-overlay-scale-preview", current_scale())
                .map_err(|error| format!("Mise à jour de l’échelle de l’overlay impossible : {error}"))
        });
        let _ = sender.send(result);
    })
    .map_err(|error| format!("Planification de l’échelle de l’overlay impossible : {error}"))?;

    receiver
        .recv_timeout(std::time::Duration::from_secs(8))
        .map_err(|error| format!("Aucune réponse du thread principal pour l’échelle : {error}"))?
}

#[tauri::command]
pub fn save_fps_stats_overlay_position(app: AppHandle) -> Result<(), String> {
    set_user_positioned_this_run(true);
    let Some(window) = app.get_webview_window(WINDOW_LABEL) else {
        set_drag_handle_active(false);
        return Ok(());
    };
    let position = window
        .outer_position()
        .map_err(|error| format!("Lecture de la position de l’overlay impossible : {error}"))?;

    let mut settings = crate::storage::load_settings(&app);
    settings.fps_overlay_position_x = Some(position.x);
    settings.fps_overlay_position_y = Some(position.y);
    let save_result = crate::storage::save_settings_to_disk(&app, &settings);

    // The native handle is already at the overlay's new top-left position.
    // Do not move it again here: a final SetPosition would cause a visible snap.
    set_drag_handle_active(false);
    save_result
}

#[tauri::command]
pub fn save_fps_stats_overlay_scale(app: AppHandle, scale: f64) -> Result<(), String> {
    let scale = scale.clamp(MIN_OVERLAY_SCALE, MAX_OVERLAY_SCALE);
    let mut settings = crate::storage::load_settings(&app);
    settings.fps_overlay_scale = scale;
    crate::storage::save_settings_to_disk(&app, &settings)?;
    set_current_scale(scale);
    set_resize_drag_active(false);

    let (sender, receiver) = std::sync::mpsc::channel();
    let callback_app = app.clone();
    app.run_on_main_thread(move || {
        let result = if let Some(window) = callback_app.get_webview_window(WINDOW_LABEL) {
            sync_control_window_positions(&callback_app, &window);
            callback_app
                .emit_to(WINDOW_LABEL, "fps-overlay-scale-preview", scale)
                .map_err(|error| format!("Enregistrement de l’échelle de l’overlay impossible : {error}"))
        } else {
            Ok(())
        };
        let _ = sender.send(result);
    })
    .map_err(|error| format!("Planification de la fin du redimensionnement impossible : {error}"))?;

    receiver
        .recv_timeout(std::time::Duration::from_secs(8))
        .map_err(|error| format!("Aucune réponse du thread principal pour la fin du redimensionnement : {error}"))?
}

#[tauri::command]
pub fn get_fps_stats_overlay_geometry(app: AppHandle) -> Result<FpsOverlayGeometry, String> {
    let Some(overlay) = app.get_webview_window(WINDOW_LABEL) else {
        return Err("L’overlay FPS n’est pas ouvert".to_string());
    };
    let Some(resize_handle) = app.get_webview_window(RESIZE_HANDLE_LABEL) else {
        return Err("La poignée de redimensionnement n’est pas disponible".to_string());
    };

    let position = overlay
        .outer_position()
        .map_err(|error| format!("Lecture de la position de l’overlay impossible : {error}"))?;
    let scale_factor = overlay
        .scale_factor()
        .map_err(|error| format!("Lecture du facteur DPI impossible : {error}"))?;
    let handle_size = resize_handle
        .outer_size()
        .map_err(|error| format!("Lecture de la poignée de redimensionnement impossible : {error}"))?;
    let (base_width, base_height) = base_content_size();

    Ok(FpsOverlayGeometry {
        overlay_x: position.x,
        overlay_y: position.y,
        base_width_px: base_width * scale_factor,
        base_height_px: base_height * scale_factor,
        resize_handle_width_px: handle_size.width as f64,
        resize_handle_height_px: handle_size.height as f64,
        scale: current_scale(),
    })
}

#[tauri::command]
pub fn is_fps_stats_overlay_visible(app: AppHandle) -> bool {
    app.get_webview_window(WINDOW_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false)
}

use std::sync::{Mutex, OnceLock};
use tauri::{
    AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

const WINDOW_LABEL: &str = "fps-stats-overlay";

const INITIAL_OVERLAY_WIDTH: f64 = 320.0;
const INITIAL_OVERLAY_HEIGHT: f64 = 104.0;
const MIN_OVERLAY_WIDTH: f64 = 190.0;
const MIN_OVERLAY_HEIGHT: f64 = 90.0;
const MAX_OVERLAY_WIDTH: f64 = 1600.0;
const MAX_OVERLAY_HEIGHT: f64 = 1000.0;
const SCREEN_MARGIN: f64 = 18.0;

static BASE_CONTENT_SIZE: Mutex<(f64, f64)> =
    Mutex::new((INITIAL_OVERLAY_WIDTH, INITIAL_OVERLAY_HEIGHT));
static INTERACTION_ACTIVE: Mutex<bool> = Mutex::new(false);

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

fn set_interaction_active(value: bool) {
    if let Ok(mut active) = INTERACTION_ACTIVE.lock() {
        *active = value;
    }
}

fn is_interaction_active() -> bool {
    INTERACTION_ACTIVE
        .lock()
        .map(|active| *active)
        .unwrap_or(false)
}

#[cfg(target_os = "windows")]
fn is_control_pressed() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_CONTROL};

    unsafe { (GetAsyncKeyState(VK_CONTROL.0 as i32) as u16 & 0x8000) != 0 }
}

#[cfg(target_os = "macos")]
#[link(name = "ApplicationServices", kind = "framework")]
extern "C" {
    fn CGEventSourceKeyState(state_id: u32, key_code: u16) -> bool;
}

#[cfg(target_os = "macos")]
fn is_control_pressed() -> bool {
    // CombinedSessionState sees the modifier even when a game owns keyboard focus.
    unsafe { CGEventSourceKeyState(0, 0x3B) || CGEventSourceKeyState(0, 0x3E) }
}

#[cfg(target_os = "linux")]
struct X11KeyboardApi {
    _library: usize,
    display: usize,
    query_keymap:
        unsafe extern "C" fn(*mut libc::c_void, *mut libc::c_char) -> libc::c_int,
    keysym_to_keycode:
        unsafe extern "C" fn(*mut libc::c_void, libc::c_ulong) -> u8,
}

#[cfg(target_os = "linux")]
unsafe impl Send for X11KeyboardApi {}
#[cfg(target_os = "linux")]
unsafe impl Sync for X11KeyboardApi {}

#[cfg(target_os = "linux")]
fn x11_keyboard_api() -> Option<&'static X11KeyboardApi> {
    static API: OnceLock<Option<X11KeyboardApi>> = OnceLock::new();

    API.get_or_init(|| unsafe {
        let library = libc::dlopen(
            b"libX11.so.6\0".as_ptr().cast(),
            libc::RTLD_NOW,
        );
        if library.is_null() {
            return None;
        }

        let open_display_symbol = libc::dlsym(library, b"XOpenDisplay\0".as_ptr().cast());
        let query_keymap_symbol = libc::dlsym(library, b"XQueryKeymap\0".as_ptr().cast());
        let keysym_to_keycode_symbol =
            libc::dlsym(library, b"XKeysymToKeycode\0".as_ptr().cast());

        if open_display_symbol.is_null()
            || query_keymap_symbol.is_null()
            || keysym_to_keycode_symbol.is_null()
        {
            libc::dlclose(library);
            return None;
        }

        let open_display: unsafe extern "C" fn(
            *const libc::c_char,
        ) -> *mut libc::c_void = std::mem::transmute(open_display_symbol);
        let query_keymap: unsafe extern "C" fn(
            *mut libc::c_void,
            *mut libc::c_char,
        ) -> libc::c_int = std::mem::transmute(query_keymap_symbol);
        let keysym_to_keycode: unsafe extern "C" fn(
            *mut libc::c_void,
            libc::c_ulong,
        ) -> u8 = std::mem::transmute(keysym_to_keycode_symbol);

        let display = open_display(std::ptr::null());
        if display.is_null() {
            libc::dlclose(library);
            return None;
        }

        Some(X11KeyboardApi {
            _library: library as usize,
            display: display as usize,
            query_keymap,
            keysym_to_keycode,
        })
    })
    .as_ref()
}

#[cfg(target_os = "linux")]
fn is_control_pressed() -> bool {
    let Some(api) = x11_keyboard_api() else {
        return false;
    };

    let display = api.display as *mut libc::c_void;
    let mut keys = [0 as libc::c_char; 32];
    unsafe {
        (api.query_keymap)(display, keys.as_mut_ptr());
        [0xFFE3_u64, 0xFFE4_u64].iter().any(|keysym| {
            let code = (api.keysym_to_keycode)(display, *keysym as libc::c_ulong) as usize;
            code > 0 && (keys[code / 8] as u8 & (1 << (code % 8))) != 0
        })
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
fn is_control_pressed() -> bool {
    false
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

/// While Ctrl is held, the single overlay window becomes hit-testable. Otherwise it
/// remains click-through so games continue to receive all normal mouse input.
fn ensure_overlay_interaction_monitor(app: &AppHandle) {
    static MONITOR_STARTED: OnceLock<()> = OnceLock::new();
    let app = app.clone();

    let _ = MONITOR_STARTED.get_or_init(|| {
        std::thread::spawn(move || {
            let mut last_capture_state: Option<bool> = None;

            loop {
                std::thread::sleep(std::time::Duration::from_millis(12));

                let capture_input = is_control_pressed() || is_interaction_active();
                if last_capture_state == Some(capture_input) {
                    continue;
                }
                last_capture_state = Some(capture_input);

                let callback_app = app.clone();
                if app
                    .run_on_main_thread(move || {
                        if let Some(window) =
                            callback_app.get_webview_window(WINDOW_LABEL)
                        {
                            if window.is_visible().unwrap_or(false) {
                                let _ = window.set_ignore_cursor_events(!capture_input);
                            }
                        }
                    })
                    .is_err()
                {
                    break;
                }
            }
        });
    });
}

fn create_overlay(app: &AppHandle) -> Result<WebviewWindow, String> {
    let settings = crate::storage::load_settings(app);
    let width = settings
        .fps_overlay_width
        .unwrap_or(INITIAL_OVERLAY_WIDTH * settings.fps_overlay_scale.clamp(0.5, 2.0));
    let height = settings
        .fps_overlay_height
        .unwrap_or(INITIAL_OVERLAY_HEIGHT * settings.fps_overlay_scale.clamp(0.5, 2.0));
    set_base_content_size(width, height);
    set_interaction_active(false);

    let (width, height) = base_content_size();
    let builder = WebviewWindowBuilder::new(
        app,
        WINDOW_LABEL,
        WebviewUrl::App("index.html?fps-overlay=1".into()),
    )
    .title("Kami FPS Overlay")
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
        .map_err(|error| format!("Création de l’overlay FPS impossible : {error}"))?;

    window
        .set_ignore_cursor_events(true)
        .map_err(|error| format!("Activation du mode clic traversant impossible : {error}"))?;

    place_overlay(app, &window, width);
    window
        .show()
        .map_err(|error| format!("Affichage de l’overlay FPS impossible : {error}"))?;
    ensure_overlay_interaction_monitor(app);

    Ok(window)
}

fn set_fps_stats_overlay_visible_on_main(
    app: &AppHandle,
    visible: bool,
) -> Result<bool, String> {
    if !visible {
        set_interaction_active(false);
        if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
            window
                .set_ignore_cursor_events(true)
                .map_err(|error| format!("Activation du mode clic traversant impossible : {error}"))?;
            window
                .hide()
                .map_err(|error| format!("Masquage de l’overlay FPS impossible : {error}"))?;
        }
        return Ok(false);
    }

    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        let settings = crate::storage::load_settings(app);
        let width = settings
            .fps_overlay_width
            .unwrap_or(INITIAL_OVERLAY_WIDTH * settings.fps_overlay_scale.clamp(0.5, 2.0));
        let height = settings
            .fps_overlay_height
            .unwrap_or(INITIAL_OVERLAY_HEIGHT * settings.fps_overlay_scale.clamp(0.5, 2.0));
        set_base_content_size(width, height);
        let (width, height) = base_content_size();

        window
            .set_size(tauri::Size::Logical(tauri::LogicalSize::new(width, height)))
            .map_err(|error| format!("Redimensionnement de l’overlay FPS impossible : {error}"))?;
        window
            .set_always_on_top(true)
            .map_err(|error| format!("Activation du mode toujours au premier plan impossible : {error}"))?;

        place_overlay(app, &window, width);

        window
            .set_ignore_cursor_events(!(is_control_pressed() || is_interaction_active()))
            .map_err(|error| format!("Activation du mode clic traversant impossible : {error}"))?;
        window
            .show()
            .map_err(|error| format!("Affichage de l’overlay FPS impossible : {error}"))?;
        ensure_overlay_interaction_monitor(app);
        return Ok(true);
    }

    create_overlay(app)?;
    Ok(true)
}

/// Apply an overlay visibility change on Tauri's main thread.
pub fn set_fps_stats_overlay_visible(app: &AppHandle, visible: bool) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        let _ = (app, visible);\n        return Ok(false);
    }
    #[cfg(not(target_os = "macos"))]
    {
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
}

#[tauri::command]
pub async fn toggle_fps_stats_overlay(app: AppHandle) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        let _ = app;\n        return Ok(false);
    }
    #[cfg(not(target_os = "macos"))]
    {
        let visible = app
        .get_webview_window(WINDOW_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false);
    set_fps_stats_overlay_visible(&app, !visible)
    }
}

#[tauri::command]
pub fn set_fps_stats_overlay_interaction_active(
    app: AppHandle,
    active: bool,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let _ = (app, active);\n        return Ok(());
    }
    #[cfg(not(target_os = "macos"))]
    {
        set_interaction_active(active);
    let capture_input = active || is_control_pressed();

    let (sender, receiver) = std::sync::mpsc::channel();
    let callback_app = app.clone();
    app.run_on_main_thread(move || {
        let result = if let Some(window) = callback_app.get_webview_window(WINDOW_LABEL) {
            window
                .set_ignore_cursor_events(!capture_input)
                .map_err(|error| format!("Activation de l’interaction avec l’overlay impossible : {error}"))
        } else {
            Ok(())
        };
        let _ = sender.send(result);
    })
    .map_err(|error| format!("Planification de l’interaction avec l’overlay impossible : {error}"))?;

    receiver
        .recv_timeout(std::time::Duration::from_secs(8))
        .map_err(|error| format!("Aucune réponse du thread principal pour l’interaction : {error}"))?
    }
}

#[tauri::command]
pub fn update_fps_stats_overlay_bounds(
    app: AppHandle,
    x: i32,
    y: i32,
    width: f64,
    height: f64,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let _ = (app, x, y, width, height);\n        return Ok(());
    }
    #[cfg(not(target_os = "macos"))]
    {
        set_base_content_size(width, height);
    let (width, height) = base_content_size();

    let (sender, receiver) = std::sync::mpsc::channel();
    let callback_app = app.clone();
    app.run_on_main_thread(move || {
        let result = if let Some(window) = callback_app.get_webview_window(WINDOW_LABEL) {
            window
                .set_size(tauri::Size::Logical(tauri::LogicalSize::new(width, height)))
                .map_err(|error| format!("Redimensionnement de l’overlay FPS impossible : {error}"))
                .and_then(|_| {
                    window
                        .set_position(tauri::Position::Physical(PhysicalPosition::new(x, y)))
                        .map_err(|error| format!("Déplacement de l’overlay FPS impossible : {error}"))
                })
                .and_then(|_| {
                    window
                        .set_ignore_cursor_events(false)
                        .map_err(|error| format!("Maintien de l’interaction avec l’overlay impossible : {error}"))
                })
        } else {
            Ok(())
        };
        let _ = sender.send(result);
    })
    .map_err(|error| format!("Planification de la géométrie de l’overlay impossible : {error}"))?;

    receiver
        .recv_timeout(std::time::Duration::from_secs(8))
        .map_err(|error| format!("Aucune réponse du thread principal pour la géométrie : {error}"))?
    }
}

#[tauri::command]
pub fn save_fps_stats_overlay_bounds(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let _ = app;\n        return Ok(());
    }
    #[cfg(not(target_os = "macos"))]
    {
        let Some(window) = app.get_webview_window(WINDOW_LABEL) else {
        set_interaction_active(false);
        return Ok(());
    };

    let position = window
        .outer_position()
        .map_err(|error| format!("Lecture de la position de l’overlay impossible : {error}"))?;
    let (width, height) = base_content_size();

    let mut settings = crate::storage::load_settings(&app);
    settings.fps_overlay_position_x = Some(position.x);
    settings.fps_overlay_position_y = Some(position.y);
    settings.fps_overlay_width = Some(width);
    settings.fps_overlay_height = Some(height);
    let save_result = crate::storage::save_settings_to_disk(&app, &settings);

    set_interaction_active(false);
    let capture_input = is_control_pressed();
    let callback_app = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(window) = callback_app.get_webview_window(WINDOW_LABEL) {
            let _ = window.set_ignore_cursor_events(!capture_input);
        }
    });

    save_result
    }
}

#[tauri::command]
pub fn is_fps_stats_overlay_visible(app: AppHandle) -> bool {
    #[cfg(target_os = "macos")]
    {
        let _ = app;\n        return false;
    }
    #[cfg(not(target_os = "macos"))]
    {
        app.get_webview_window(WINDOW_LABEL)
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false)
    }
}

//! Native per-process FPS benchmarks powered by the official PresentMon CLI.
//! Measurements and history are kept in app-local storage and are not cloud-synced.

use serde::{Deserialize, Serialize};
#[cfg(target_os = "windows")]
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

const PRESENTMON_VERSION: &str = "2.6.1";
const PRESENTMON_LICENSE: &str = include_str!("../../licenses/PresentMon-LICENSE.txt");
const PRESENTMON_URL: &str = "https://github.com/GameTechDev/PresentMon/releases/download/v2.6.1/PresentMon-2.6.1-x64.exe";
const PRESENTMON_SHA256: &str = "809c339627136cb618b1c702a330045614d90bed42a9a4c74f0d817d8142845a";
const MAX_TOOL_BYTES: usize = 5 * 1024 * 1024;
const MAX_CAPTURE_BYTES: u64 = 512 * 1024 * 1024;
const MAX_HISTORY_RECORDS: usize = 250;
const MAX_CHART_SAMPLES: usize = 900;

macro_rules! fps_log {
    ($event:expr, $($arg:tt)*) => {
        eprintln!(
            "[KAMI-FPS][{}][{}] {}",
            now_ms(),
            $event,
            format_args!($($arg)*)
        );
    };
}

#[derive(Debug, Clone, Serialize)]
pub struct FpsBenchmarkEnvironment {
    pub supported: bool,
    pub presentmon_installed: bool,
    pub presentmon_version: Option<String>,
    pub presentmon_path: Option<String>,
    pub installable: bool,
    pub active: Option<FpsBenchmarkActive>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FpsRecordingConfig {
    pub game_id: String,
    pub mode: String,
    pub start_hotkey: String,
    pub stop_hotkey: String,
    pub armed: bool,
    #[serde(default)]
    pub wait_for_exit: bool,
}

impl Default for FpsRecordingConfig {
    fn default() -> Self {
        Self {
            game_id: String::new(),
            mode: "full_session".to_string(),
            start_hotkey: "CTRL+SHIFT+F9".to_string(),
            stop_hotkey: "CTRL+SHIFT+F10".to_string(),
            armed: false,
            wait_for_exit: false,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct FpsBenchmarkConfig {
    presentmon_path: Option<String>,
    #[serde(default)]
    recording: FpsRecordingConfig,
}

#[derive(Debug, Clone, Serialize)]
pub struct FpsBenchmarkProcess {
    pub pid: u32,
    pub name: String,
    pub executable_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FpsBenchmarkRecord {
    pub id: String,
    pub comparison_id: String,
    pub game_id: String,
    pub game_name: String,
    pub phase: String,
    pub created_at_ms: u64,
    pub duration_secs: u32,
    pub warmup_secs: u32,
    pub process_id: u32,
    pub process_name: String,
    pub sample_count: usize,
    pub average_fps: f64,
    pub one_percent_low_fps: f64,
    pub p99_frame_time_ms: f64,
    pub average_frame_time_ms: f64,
    pub frame_time_source: String,
    pub frame_times_ms: Vec<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct FpsBenchmarkActive {
    pub id: String,
    pub comparison_id: String,
    pub game_id: String,
    pub game_name: String,
    pub phase: String,
    pub process_id: u32,
    pub process_name: String,
    pub started_at_ms: u64,
    pub duration_secs: u32,
    pub warmup_secs: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct FpsBenchmarkHistory {
    version: u32,
    records: Vec<FpsBenchmarkRecord>,
}

struct ActiveCapture {
    active: FpsBenchmarkActive,
    child: Child,
    csv_path: PathBuf,
    diagnostics_path: PathBuf,
    executable_path: PathBuf,
    session_name: String,
    diagnostics_chars_logged: usize,
    game_missing_since: Option<Instant>,
}

static ACTIVE: OnceLock<Mutex<Option<ActiveCapture>>> = OnceLock::new();

fn active_slot() -> &'static Mutex<Option<ActiveCapture>> {
    ACTIVE.get_or_init(|| Mutex::new(None))
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

fn new_id() -> String {
    format!("fps-{}-{}", now_ms(), std::process::id())
}

fn log_diagnostics_file(path: &Path, context: &str) {
    match fs::read(path) {
        Ok(bytes) => {
            let text = decode_presentmon_output(&bytes);
            if text.trim().is_empty() {
                fps_log!("presentmon.output", "{context}: fichier présent mais vide ({})", path.display());
            } else {
                fps_log!("presentmon.output", "===== début sortie PresentMon ({context}) =====");
                let truncated: String = text.chars().take(30_000).collect();
                for line in truncated.lines() {
                    fps_log!("presentmon.output", "{line}");
                }
                if text.chars().count() > 30_000 {
                    fps_log!("presentmon.output", "Sortie tronquée à 30000 caractères.");
                }
                fps_log!("presentmon.output", "===== fin sortie PresentMon ({context}) =====");
            }
        }
        Err(error) => {
            fps_log!("presentmon.output", "Impossible de lire {} : {error}", path.display());
        }
    }
}

fn log_raw_directory(path: &Path, context: &str) {
    fps_log!("filesystem", "Inventaire dossier raw ({context}): {}", path.display());
    match fs::read_dir(path) {
        Ok(entries) => {
            for entry in entries.flatten().take(100) {
                let entry_path = entry.path();
                match entry.metadata() {
                    Ok(metadata) => fps_log!(
                        "filesystem",
                        "  {} | {} octets | fichier={} | modifié={:?}",
                        entry_path.display(),
                        metadata.len(),
                        metadata.is_file(),
                        metadata.modified().ok()
                    ),
                    Err(error) => fps_log!("filesystem", "  {} | metadata error: {error}", entry_path.display()),
                }
            }
        }
        Err(error) => fps_log!("filesystem", "read_dir {} impossible: {error}", path.display()),
    }
}

fn log_new_presentmon_diagnostics(capture: &mut ActiveCapture) {
    let bytes = match fs::read(&capture.diagnostics_path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return,
        Err(error) => {
            fps_log!(
                "presentmon.live",
                "Lecture live du journal impossible {}: {error}",
                capture.diagnostics_path.display()
            );
            return;
        }
    };
    let text = decode_presentmon_output(&bytes);
    let total_chars = text.chars().count();
    if total_chars <= capture.diagnostics_chars_logged {
        return;
    }
    let new_text: String = text
        .chars()
        .skip(capture.diagnostics_chars_logged)
        .take(20_000)
        .collect();
    capture.diagnostics_chars_logged = total_chars;
    fps_log!(
        "presentmon.live",
        "Nouvelles sorties PresentMon pour capture={} session={} ({} caractères au total):",
        capture.active.id,
        capture.session_name,
        total_chars
    );
    for line in new_text.lines() {
        fps_log!("presentmon.live", "{line}");
    }
    if new_text.is_empty() {
        fps_log!("presentmon.live", "(sortie ajoutée sans saut de ligne)");
    }
}

fn log_capture_file_state(csv_path: &Path, diagnostics_path: &Path, context: &str) {
    fps_log!("filesystem", "État fichiers capture ({context})");
    for path in [csv_path, diagnostics_path] {
        match fs::metadata(path) {
            Ok(metadata) => fps_log!(
                "filesystem",
                "  {} | exists=true | {} octets | fichier={} | modifié={:?}",
                path.display(),
                metadata.len(),
                metadata.is_file(),
                metadata.modified().ok()
            ),
            Err(error) => fps_log!(
                "filesystem",
                "  {} | exists=false | kind={:?} | raw_os_error={:?} | {error}",
                path.display(),
                error.kind(),
                error.raw_os_error()
            ),
        }
    }
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|path| path.join("fps-benchmarks"))
        .map_err(|error| format!("Dossier local des benchmarks inaccessible : {error}"))
}

fn history_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("history.json"))
}

fn config_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|path| path.join("fps-benchmark.json"))
        .map_err(|error| format!("Dossier de configuration FPS inaccessible : {error}"))
}

fn read_config(app: &AppHandle) -> FpsBenchmarkConfig {
    config_path(app)
        .ok()
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

fn write_config(app: &AppHandle, config: &FpsBenchmarkConfig) -> Result<(), String> {
    let path = config_path(app)?;
    let parent = path.parent().ok_or("Dossier de configuration FPS invalide")?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let bytes = serde_json::to_vec_pretty(config).map_err(|error| error.to_string())?;
    let temporary = path.with_extension("json.tmp");
    fs::write(&temporary, bytes).map_err(|error| error.to_string())?;
    fs::rename(&temporary, &path).map_err(|error| error.to_string())?;
    Ok(())
}

pub fn load_recording_config(app: &AppHandle) -> FpsRecordingConfig {
    read_config(app).recording
}

#[tauri::command]
pub fn get_fps_recording_config(app: AppHandle) -> FpsRecordingConfig {
    read_config(&app).recording
}

#[tauri::command]
pub fn save_fps_recording_config(
    app: AppHandle,
    config: FpsRecordingConfig,
) -> Result<FpsRecordingConfig, String> {
    if !matches!(config.mode.as_str(), "full_session" | "hotkeys") {
        return Err("Mode d'enregistrement FPS invalide.".to_string());
    }
    if config.game_id.trim().is_empty() {
        return Err("Sélectionne un jeu avant d'armer son enregistrement FPS.".to_string());
    }
    if config.mode == "hotkeys" {
        if config.start_hotkey.trim().is_empty() || config.stop_hotkey.trim().is_empty() {
            return Err("Définis un raccourci de début et un raccourci de fin.".to_string());
        }
        if config.start_hotkey.eq_ignore_ascii_case(&config.stop_hotkey) {
            return Err("Les raccourcis de début et de fin doivent être différents.".to_string());
        }
    }
    let mut next = config;
    if next.armed {
        let (running_ids, _) = crate::commands::collect_running_games_and_pids(&app);
        next.wait_for_exit = running_ids.iter().any(|id| id == &next.game_id);
    } else {
        next.wait_for_exit = false;
    }
    let previous = read_config(&app);
    let mut stored = previous.clone();
    stored.recording = next.clone();
    write_config(&app, &stored)?;
    let capture_settings = crate::storage::load_settings(&app).capture;
    if let Err(error) = crate::capture::sync_global_shortcuts(&app, &capture_settings) {
        let _ = write_config(&app, &previous);
        let _ = crate::capture::sync_global_shortcuts(&app, &capture_settings);
        return Err(error);
    }
    Ok(next)
}

fn read_history(app: &AppHandle) -> Result<FpsBenchmarkHistory, String> {
    let path = history_path(app)?;
    if !path.exists() {
        return Ok(FpsBenchmarkHistory { version: 1, records: Vec::new() });
    }
    let bytes = fs::read(&path).map_err(|error| format!("Lecture de l'historique FPS impossible : {error}"))?;
    let mut history: FpsBenchmarkHistory = serde_json::from_slice(&bytes)
        .map_err(|error| format!("Historique FPS illisible : {error}"))?;
    history.version = 1;
    Ok(history)
}

fn write_history(app: &AppHandle, history: &FpsBenchmarkHistory) -> Result<(), String> {
    let path = history_path(app)?;
    let parent = path.parent().ok_or("Dossier d'historique invalide")?;
    fs::create_dir_all(parent).map_err(|error| format!("Création du dossier FPS impossible : {error}"))?;
    let json = serde_json::to_vec_pretty(history).map_err(|error| error.to_string())?;
    let temporary = path.with_extension("json.tmp");
    fs::write(&temporary, json).map_err(|error| format!("Écriture de l'historique FPS impossible : {error}"))?;
    fs::rename(&temporary, &path).map_err(|error| format!("Validation de l'historique FPS impossible : {error}"))?;
    Ok(())
}

fn append_record(app: &AppHandle, record: FpsBenchmarkRecord) -> Result<(), String> {
    let mut history = read_history(app)?;
    history.records.push(record);
    if history.records.len() > MAX_HISTORY_RECORDS {
        let remove = history.records.len() - MAX_HISTORY_RECORDS;
        history.records.drain(0..remove);
    }
    write_history(app, &history)
}

#[cfg(target_os = "windows")]
fn quiet_command(path: &Path) -> Command {
    use std::os::windows::process::CommandExt;
    let mut command = Command::new(path);
    command.creation_flags(0x08000000);
    command
}

#[cfg(not(target_os = "windows"))]
fn quiet_command(path: &Path) -> Command {
    Command::new(path)
}

fn decode_presentmon_output(bytes: &[u8]) -> String {
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let words: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&words);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let words: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&words);
    }

    // PresentMon can write wide-character console output. Detect UTF-16LE
    // even when a pipe omits the BOM so ASCII option names remain readable.
    let pairs: Vec<&[u8]> = bytes.chunks_exact(2).collect();
    let odd_zeroes = pairs.iter().filter(|pair| pair[1] == 0).count();
    let even_zeroes = pairs.iter().filter(|pair| pair[0] == 0).count();
    if pairs.len() >= 8 && odd_zeroes * 5 >= pairs.len() * 3 && even_zeroes * 5 < pairs.len() {
        let words: Vec<u16> = pairs
            .iter()
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&words);
    }

    String::from_utf8_lossy(bytes).into_owned()
}

fn presentmon_help(path: &Path) -> Result<String, String> {
    if !path.is_file() {
        return Err("Le fichier PresentMon sélectionné n'existe pas.".to_string());
    }
    let output = quiet_command(path)
        .arg("--help")
        .output()
        .map_err(|error| format!("Impossible de lancer PresentMon : {error}"))?;
    let help = format!(
        "{}{}",
        decode_presentmon_output(&output.stdout),
        decode_presentmon_output(&output.stderr)
    );
    // PresentMon v2.6.1 prints its help and deliberately returns false from
    // ParseCommandLine for --help. Its non-zero exit status is therefore not
    // evidence that the executable is broken; validate the documented CLI.
    if has_presentmon_cli_help(&help) {
        Ok(help)
    } else {
        let exit_code = output.status.code()
            .map(|code| code.to_string())
            .unwrap_or_else(|| "inconnu".to_string());
        let details = help.trim();
        Err(if details.is_empty() {
            format!("PresentMon a démarré mais son aide est incomplète (code {exit_code}). Vérifie que le fichier sélectionné est bien la version console x64.")
        } else {
            format!("Le fichier lancé ne présente pas l'interface console PresentMon attendue (code {exit_code}) : {}", details.chars().take(900).collect::<String>())
        })
    }
}

fn has_presentmon_cli_help(help: &str) -> bool {
    let lower = help.to_ascii_lowercase();
    lower.contains("presentmon") && lower.contains("--process_id")
}

fn is_presentmon_executable(path: &Path) -> bool {
    presentmon_help(path).is_ok()
}

fn presentmon_path(app: &AppHandle) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        let bundled = app.path().app_local_data_dir().ok()
            .map(|local| local.join("tools").join("presentmon").join("PresentMon.exe"));
        let config = read_config(app);
        if let Some(path) = config.presentmon_path {
            let selected = PathBuf::from(path);
            // The managed copy remains pinned to the official release digest,
            // even when its path is also explicitly selected by the user.
            if bundled.as_ref().is_some_and(|managed| managed == &selected) {
                let verified = fs::read(&selected)
                    .map(|bytes| Sha256::digest(&bytes).iter().map(|byte| format!("{byte:02x}")).collect::<String>() == PRESENTMON_SHA256)
                    .unwrap_or(false);
                if verified && is_presentmon_executable(&selected) {
                    return Some(selected);
                }
            } else if is_presentmon_executable(&selected) {
                return Some(selected);
            }
        }
        if let Some(bundled) = bundled {
            let verified = fs::read(&bundled)
                .map(|bytes| Sha256::digest(&bytes).iter().map(|byte| format!("{byte:02x}")).collect::<String>() == PRESENTMON_SHA256)
                .unwrap_or(false);
            if verified && is_presentmon_executable(&bundled) {
                return Some(bundled);
            }
        }
    }
    let _ = app;
    None
}

#[tauri::command]
pub fn get_fps_benchmark_environment(app: AppHandle) -> Result<FpsBenchmarkEnvironment, String> {
    finalize_if_finished(&app)?;
    #[cfg(target_os = "windows")]
    {
        let executable = presentmon_path(&app);
        let installed = executable.is_some();
        let active = active_slot().lock().map_err(|_| "État benchmark verrouillé")?
            .as_ref().map(|capture| capture.active.clone());
        return Ok(FpsBenchmarkEnvironment {
            supported: true,
            presentmon_installed: installed,
            presentmon_version: installed.then(|| format!("PresentMon {PRESENTMON_VERSION}")),
            presentmon_path: executable.map(|path| path.to_string_lossy().to_string()),
            installable: true,
            active,
            message: None,
        });
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(FpsBenchmarkEnvironment {
            supported: false,
            presentmon_installed: false,
            presentmon_version: None,
            presentmon_path: None,
            installable: false,
            active: None,
            message: Some("La mesure native des frametimes est actuellement disponible sur Windows uniquement.".to_string()),
        })
    }
}

#[tauri::command]
pub fn set_fps_benchmark_tool_path(app: AppHandle, path: String) -> Result<FpsBenchmarkEnvironment, String> {
    #[cfg(target_os = "windows")]
    {
        let candidate = PathBuf::from(path.trim().trim_matches('"'));
        if !is_presentmon_executable(&candidate) {
            return Err("Le fichier sélectionné ne semble pas être l'exécutable console PresentMon. Choisis PresentMon-2.x-x64.exe.".to_string());
        }
        let mut config = read_config(&app);
        config.presentmon_path = Some(candidate.to_string_lossy().to_string());
        write_config(&app, &config)?;
        return get_fps_benchmark_environment(app);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, path);
        Err("PresentMon est actuellement pris en charge uniquement sur Windows.".to_string())
    }
}

#[tauri::command]
pub async fn install_fps_benchmark_tool(app: AppHandle) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let response = reqwest::Client::builder()
            .user_agent(concat!("KamiLauncher/", env!("CARGO_PKG_VERSION")))
            .timeout(std::time::Duration::from_secs(90))
            .build().map_err(|error| error.to_string())?
            .get(PRESENTMON_URL)
            .send().await.map_err(|error| format!("Téléchargement de PresentMon impossible : {error}"))?
            .error_for_status().map_err(|error| format!("Téléchargement de PresentMon refusé : {error}"))?;
        if response.content_length().is_some_and(|size| size > MAX_TOOL_BYTES as u64) {
            return Err("Le binaire PresentMon dépasse la taille autorisée.".to_string());
        }
        let bytes = response.bytes().await.map_err(|error| error.to_string())?;
        if bytes.is_empty() || bytes.len() > MAX_TOOL_BYTES || !bytes.starts_with(b"MZ") {
            return Err("Le fichier téléchargé n'est pas un exécutable Windows valide.".to_string());
        }
        let digest = Sha256::digest(&bytes).iter().map(|byte| format!("{byte:02x}")).collect::<String>();
        if digest != PRESENTMON_SHA256 {
            return Err("La vérification SHA-256 de PresentMon a échoué. Aucun fichier n'a été installé.".to_string());
        }
        let install_dir = app.path().app_local_data_dir()
            .map_err(|error| error.to_string())?
            .join("tools").join("presentmon");
        fs::create_dir_all(&install_dir).map_err(|error| error.to_string())?;
        let executable = install_dir.join("PresentMon.exe");
        let temporary = install_dir.join("PresentMon.exe.download");
        fs::write(&temporary, &bytes).map_err(|error| error.to_string())?;
        if executable.exists() {
            fs::remove_file(&executable).map_err(|error| format!("Remplacement de l'ancien PresentMon impossible : {error}"))?;
        }
        fs::rename(&temporary, &executable).map_err(|error| error.to_string())?;
        if let Err(error) = presentmon_help(&executable) {
            let _ = fs::remove_file(&executable);
            return Err(format!("PresentMon a été téléchargé et son SHA-256 est valide, mais le contrôle de son interface console a échoué : {error}"));
        }
        fs::write(install_dir.join("LICENSE.txt"), PRESENTMON_LICENSE)
            .map_err(|error| format!("Écriture de la licence PresentMon impossible : {error}"))?;
        let mut config = read_config(&app);
        config.presentmon_path = Some(executable.to_string_lossy().to_string());
        write_config(&app, &config)?;
        return Ok(format!("PresentMon {PRESENTMON_VERSION} est installé et vérifié dans {}", install_dir.display()));
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("L'installation de PresentMon est disponible uniquement sur Windows.".to_string())
    }
}

fn normalize_path(value: &str) -> String {
    let trimmed = value.trim().trim_matches('"').replace('\\', "/");
    #[cfg(target_os = "windows")]
    { trimmed.to_ascii_lowercase() }
    #[cfg(not(target_os = "windows"))]
    { trimmed }
}

fn path_is_inside(candidate: &str, root: &str) -> bool {
    let root = root.trim_end_matches('/');
    candidate == root || candidate.starts_with(&format!("{root}/"))
}

#[cfg(target_os = "windows")]
async fn matching_processes_for_game(
    app: &AppHandle,
    game_id: &str,
) -> Result<(crate::models::Game, Vec<FpsBenchmarkProcess>), String> {
    fps_log!("process.match", "Recherche processus jeu game_id={game_id}");
    let games = crate::commands::get_games(app.clone()).await?;
    let game = games.into_iter().find(|game| game.id == game_id)
        .ok_or_else(|| {
            fps_log!("process.match", "ERREUR: jeu game_id={game_id} absent de get_games()");
            "Ce jeu n'existe plus dans la bibliothèque.".to_string()
        })?;
    fps_log!(
        "process.match",
        "Jeu trouvé: name={:?} id={:?} source={:?} exe={:?} install_dir={:?}",
        game.name, game.id, game.source, game.exe_path, game.install_dir
    );
    let snapshot = crate::proc_scan::ProcSnapshot::capture();
    fps_log!("process.match", "Snapshot système contient {} processus", snapshot.entries.len());
    let mut pids = Vec::new();
    if crate::plugins::is_plugin_source(&game.source) {
        pids.extend(crate::plugins::plugin_game_pids(&game, &snapshot));
    } else {
        let expected_exe = game.exe_path.as_deref().map(normalize_path);
        let install_root = game.install_dir.as_deref().map(normalize_path);
        for process in &snapshot.entries {
            if crate::proc_scan::is_launcher_frontend(process) { continue; }
            let process_exe = process.haystacks.first();
            let process_cwd = process.haystacks.get(1);
            let exe_match = expected_exe.as_ref().is_some_and(|expected| {
                process_exe.is_some_and(|actual| actual == expected)
            });
            let root_match = install_root.as_ref().is_some_and(|root| {
                process_exe.is_some_and(|path| path_is_inside(path, root))
                    || process_cwd.is_some_and(|path| path_is_inside(path, root))
            });
            if exe_match || root_match {
                pids.push(process.pid);
            }
        }
    }
    pids.sort_unstable();
    pids.dedup();
    fps_log!("process.match", "PIDs de jeu retenus game_id={game_id}: {pids:?}");
    let processes = pids.into_iter().filter_map(|pid| {
        snapshot.entries.iter().find(|entry| entry.pid == pid).map(|entry| FpsBenchmarkProcess {
            pid,
            name: entry.name.clone(),
            executable_path: entry.haystacks.first().cloned(),
        })
    }).collect::<Vec<_>>();
    fps_log!(
        "process.match",
        "Processus FPS candidats: {:?}",
        processes.iter().map(|p| (p.pid, p.name.as_str(), p.executable_path.as_deref())).collect::<Vec<_>>()
    );
    Ok((game, processes))
}

#[tauri::command]
pub async fn get_fps_benchmark_processes(
    app: AppHandle,
    game_id: String,
) -> Result<Vec<FpsBenchmarkProcess>, String> {
    #[cfg(target_os = "windows")]
    {
        return Ok(matching_processes_for_game(&app, &game_id).await?.1);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, game_id);
        Ok(Vec::new())
    }
}

#[cfg(target_os = "windows")]
fn spawn_capture(
    app: &AppHandle,
    game: &crate::models::Game,
    process: &FpsBenchmarkProcess,
    phase: String,
    comparison_id: String,
    duration_secs: u32,
    warmup_secs: u32,
) -> Result<FpsBenchmarkActive, String> {
    fps_log!(
        "capture.start",
        "Demande capture game={:?} game_id={:?} source={:?} phase={phase:?} pid={} process={:?} exe={:?} duration={} warmup={} comparison_id={:?}",
        game.name, game.id, game.source, process.pid, process.name, process.executable_path,
        duration_secs, warmup_secs, comparison_id
    );
    let mut slot = active_slot().lock().map_err(|error| {
        fps_log!("capture.start", "ERREUR verrouillage active_slot: {error}");
        "État benchmark verrouillé"
    })?;
    if slot.is_some() {
        fps_log!("capture.start", "REFUS: une capture est déjà active");
        return Err("Un enregistrement ou benchmark FPS est déjà en cours.".to_string());
    }
    let executable = presentmon_path(app)
        .ok_or_else(|| {
            fps_log!("capture.start", "ERREUR: présentmon introuvable/invalide dans presentmon_path()");
            "PresentMon n'est pas installé. Installe-le ou indique son chemin dans Performance.".to_string()
        })?;
    fps_log!(
        "capture.start",
        "PresentMon executable={} exists={} current_dir={:?}",
        executable.display(), executable.is_file(), std::env::current_dir().ok()
    );
    let capture_id = new_id();
    let output_dir = data_dir(app)?.join("raw");
    fps_log!("capture.start", "capture_id={capture_id} raw_dir={}", output_dir.display());
    fs::create_dir_all(&output_dir).map_err(|error| {
        fps_log!("capture.start", "ERREUR create_dir_all {}: {error}", output_dir.display());
        error.to_string()
    })?;
    let csv_path = output_dir.join(format!("{capture_id}.csv"));
    let diagnostics_path = output_dir.join(format!("{capture_id}.presentmon.log"));
    fps_log!(
        "capture.start",
        "Fichiers prévus: CSV={} diagnostics={}",
        csv_path.display(), diagnostics_path.display()
    );
    let diagnostics_file = fs::File::create(&diagnostics_path).map_err(|error| {
        fps_log!("capture.start", "ERREUR création log {}: {error}", diagnostics_path.display());
        error.to_string()
    })?;
    let stdout_file = diagnostics_file.try_clone().map_err(|error| {
        fps_log!("capture.start", "ERREUR duplication handle log: {error}");
        error.to_string()
    })?;
    let session_name = format!("KamiFPS-{}-{}", now_ms(), process.pid);
    let mut command = quiet_command(&executable);
    command.args([
        "--process_id".to_string(), process.pid.to_string(),
        "--output_file".to_string(), csv_path.to_string_lossy().to_string(),
        "--session_name".to_string(), session_name.clone(),
        "--stop_existing_session".to_string(),
        "--restart_as_admin".to_string(),
    ]);
    if duration_secs > 0 {
        command.args(["--timed".to_string(), duration_secs.to_string()]);
        command.arg("--terminate_after_timed");
    }
    if warmup_secs > 0 {
        command.args(["--delay".to_string(), warmup_secs.to_string()]);
    }
    command.args([
        "--terminate_on_proc_exit".to_string(),
        "--no_console_stats".to_string(),
        "--exclude_dropped".to_string(),
    ]);
    command.stdout(Stdio::from(stdout_file)).stderr(Stdio::from(diagnostics_file));
    let args = command.get_args().map(|arg| arg.to_string_lossy().into_owned()).collect::<Vec<_>>();
    fps_log!(
        "capture.spawn",
        "Lancement: program={} args={args:?}",
        command.get_program().to_string_lossy()
    );
    let child = match command.spawn() {
        Ok(child) => {
            fps_log!("capture.spawn", "PresentMon wrapper démarré PID={} session={session_name}", child.id());
            child
        }
        Err(error) => {
            fps_log!("capture.spawn", "ERREUR spawn PresentMon: {error:?}");
            let _ = fs::remove_file(&csv_path);
            let _ = fs::remove_file(&diagnostics_path);
            return Err(format!("Démarrage de PresentMon impossible : {error}"));
        }
    };
    log_capture_file_state(&csv_path, &diagnostics_path, "juste après spawn");
    log_diagnostics_file(&diagnostics_path, "juste après spawn");
    let active = FpsBenchmarkActive {
        id: capture_id,
        comparison_id,
        game_id: game.id.clone(),
        game_name: game.name.clone(),
        phase,
        process_id: process.pid,
        process_name: process.name.clone(),
        started_at_ms: now_ms(),
        duration_secs,
        warmup_secs,
    };
    fps_log!(
        "capture.spawn",
        "Capture active id={} game={:?} game_id={} pid={} process={:?} wrapper_pid={} session={} csv={}",
        active.id, active.game_name, active.game_id, active.process_id, active.process_name,
        child.id(), session_name, csv_path.display()
    );
    *slot = Some(ActiveCapture {
        active: active.clone(),
        child,
        csv_path,
        diagnostics_path,
        executable_path: executable.clone(),
        session_name,
        diagnostics_chars_logged: 0,
        game_missing_since: None,
    });
    drop(slot);
    fps_log!("capture.spawn", "ActiveCapture stocké en mémoire id={}", active.id);
    Ok(active)
}

#[tauri::command]
pub async fn start_fps_benchmark(
    app: AppHandle,
    game_id: String,
    process_id: u32,
    phase: String,
    comparison_id: String,
    duration_secs: u32,
    warmup_secs: u32,
) -> Result<FpsBenchmarkActive, String> {
    #[cfg(target_os = "windows")]
    {
        if !matches!(phase.as_str(), "before" | "after") {
            return Err("Phase de benchmark invalide.".to_string());
        }
        if !(15..=900).contains(&duration_secs) {
            return Err("La durée doit être comprise entre 15 et 900 secondes.".to_string());
        }
        if warmup_secs > 30 {
            return Err("La préparation ne peut pas dépasser 30 secondes.".to_string());
        }
        if comparison_id.trim().is_empty() || comparison_id.len() > 128 {
            return Err("Identifiant de comparaison invalide.".to_string());
        }
        let (game, processes) = matching_processes_for_game(&app, &game_id).await?;
        let process = processes.into_iter().find(|process| process.pid == process_id)
            .ok_or_else(|| "Ce processus ne correspond plus au jeu sélectionné. Actualise la liste des processus.".to_string())?;
        spawn_capture(&app, &game, &process, phase, comparison_id, duration_secs, warmup_secs)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, game_id, process_id, phase, comparison_id, duration_secs, warmup_secs);
        Err("La mesure FPS native est actuellement disponible sur Windows uniquement.".to_string())
    }
}

#[cfg(target_os = "windows")]
async fn start_armed_session(app: &AppHandle, config: &FpsRecordingConfig) -> Result<FpsBenchmarkActive, String> {
    let (game, processes) = matching_processes_for_game(app, &config.game_id).await?;
    let expected_exe = game.exe_path.as_deref().map(normalize_path);
    let process = expected_exe
        .as_ref()
        .and_then(|expected| processes.iter().find(|process| {
            process.executable_path.as_deref().map(normalize_path).as_ref() == Some(expected)
        }).cloned())
        .or_else(|| processes.into_iter().next())
        .ok_or_else(|| "Le jeu est lancé, mais aucun processus de rendu correspondant n'a été détecté. Vérifie le chemin de son exécutable.".to_string())?;
    spawn_capture(
        app,
        &game,
        &process,
        "session".to_string(),
        new_id(),
        0,
        0,
    )
}

#[tauri::command]
pub fn stop_fps_session_recording(app: AppHandle) -> Result<Option<FpsBenchmarkRecord>, String> {
    #[cfg(target_os = "windows")]
    {
        let capture = {
            let mut slot = active_slot().lock().map_err(|_| "État benchmark verrouillé")?;
            match slot.take() {
                Some(capture) if capture.active.phase == "session" => Some(capture),
                Some(capture) => {
                    *slot = Some(capture);
                    return Err("Une mesure comparative est en cours ; elle ne peut pas être arrêtée par ce raccourci.".to_string());
                }
                None => return Ok(None),
            }
        };
        if let Some(mut capture) = capture {
            let _ = capture.child.kill();
            let _ = capture.child.wait();
            let result = build_record(&capture.active, &capture.csv_path);
            let _ = fs::remove_file(&capture.csv_path);
            let _ = fs::remove_file(&capture.diagnostics_path);
            disarm_recording(&app)?;
            match result {
                Ok(record) => {
                    append_record(&app, record.clone())?;
                    let _ = app.emit("fps-recording-finished", record.clone());
                    return Ok(Some(record));
                }
                Err(error) => {
                    let _ = app.emit("fps-recording-error", error.clone());
                    return Err(error);
                }
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    { let _ = app; }
    Ok(None)
}

pub fn handle_recording_hotkey(app: &AppHandle, start: bool) {
    let app = app.clone();
    std::thread::spawn(move || {
        if start {
            let config = read_config(&app).recording;
            if !config.armed || config.mode != "hotkeys" {
                return;
            }
            #[cfg(target_os = "windows")]
            {
                let result = tauri::async_runtime::block_on(start_armed_session(&app, &config));
                match result {
                    Ok(active) => { let _ = app.emit("fps-recording-started", active); }
                    Err(error) => { let _ = app.emit("fps-recording-error", error); }
                }
            }
        } else {
            if let Err(error) = stop_fps_session_recording(app.clone()) {
                let _ = app.emit("fps-recording-error", error);
            }
        }
    });
}

#[cfg(target_os = "windows")]
fn find_presentmon_pids_for_session(session_name: &str, wrapper_pid: u32) -> Vec<u32> {
    let session_key = session_name.to_ascii_lowercase();
    fps_log!(
        "process.find",
        "Recherche instance élevée PresentMon session={session_name:?} wrapper_pid={wrapper_pid}"
    );
    let snapshot = crate::proc_scan::ProcSnapshot::capture();
    fps_log!("process.find", "Snapshot process_scan = {} processus", snapshot.entries.len());
    for entry in snapshot.entries.iter().filter(|entry| entry.name.contains("presentmon")) {
        fps_log!(
            "process.find",
            "Candidat PresentMon pid={} name={:?} haystacks={:?} exact_session_match={}",
            entry.pid,
            entry.name,
            entry.haystacks,
            entry.haystacks.iter().any(|value| value.contains(&session_key))
        );
    }
    let mut pids: Vec<u32> = snapshot.entries
        .into_iter()
        .filter(|entry| entry.pid != wrapper_pid)
        .filter(|entry| entry.name.contains("presentmon"))
        .filter(|entry| entry.haystacks.iter().any(|value| value.contains(&session_key)))
        .map(|entry| entry.pid)
        .collect();
    fps_log!("process.find", "PIDs trouvés via sysinfo={pids:?}");

    // sysinfo may be unable to read the command line of the elevated worker.
    // Use WMI as a second, read-only lookup, constrained by our unique session.
    if pids.is_empty() {
        let script = format!(
            r#"[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; $session = '{}'; Get-CimInstance Win32_Process | Where-Object {{ $_.Name -match '(?i)presentmon' -and $_.CommandLine -and $_.CommandLine.IndexOf($session, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 }} | ForEach-Object {{ [Console]::WriteLine([string]$_.ProcessId) }}"#,
            session_key
        );
        fps_log!("process.find", "Fallback WMI lancé avec PowerShell");
        match quiet_command(Path::new("powershell.exe"))
            .args(["-NoProfile", "-NonInteractive", "-Command", script.as_str()])
            .output()
        {
            Ok(output) => {
                let stdout = String::from_utf8_lossy(&output.stdout);
                let stderr = String::from_utf8_lossy(&output.stderr);
                fps_log!(
                    "process.find",
                    "WMI exit={:?} success={} stdout={:?} stderr={:?}",
                    output.status.code(), output.status.success(), stdout, stderr
                );
                if output.status.success() {
                    pids.extend(
                        stdout.lines()
                            .filter_map(|line| line.trim().parse::<u32>().ok())
                            .filter(|pid| *pid != wrapper_pid)
                    );
                }
            }
            Err(error) => fps_log!("process.find", "ERREUR lancement PowerShell/WMI: {error:?}"),
        }
    }

    pids.sort_unstable();
    pids.dedup();
    fps_log!("process.find", "PIDs PresentMon retenus pour session={session_name}: {pids:?}");
    pids
}

#[cfg(target_os = "windows")]
fn send_ctrl_break_to_console(process_id: u32) -> Result<(), String> {
    fps_log!("stop.ctrl_break", "Tentative Ctrl+Break pour PID PresentMon élevé={process_id}");
    // PresentMon's own Ctrl handler stops recording, posts WM_QUIT, flushes
    // the CSV, closes ETW and exits the elevated console process cleanly.
    let script = format!(
        r#"
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class KamiFpsConsoleSignal {{
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool FreeConsole();
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool AttachConsole(uint processId);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool GenerateConsoleCtrlEvent(uint controlEvent, uint processGroupId);
}}
'@
[KamiFpsConsoleSignal]::FreeConsole() | Out-Null
if (-not [KamiFpsConsoleSignal]::AttachConsole([uint32]{process_id})) {{
    [Console]::Error.WriteLine("AttachConsole failed: " + [Runtime.InteropServices.Marshal]::GetLastWin32Error())
    exit 10
}}
if (-not [KamiFpsConsoleSignal]::GenerateConsoleCtrlEvent(1, [uint32]{process_id})) {{
    [Console]::Error.WriteLine("GenerateConsoleCtrlEvent failed: " + [Runtime.InteropServices.Marshal]::GetLastWin32Error())
    [KamiFpsConsoleSignal]::FreeConsole() | Out-Null
    exit 11
}}
Start-Sleep -Milliseconds 250
[KamiFpsConsoleSignal]::FreeConsole() | Out-Null
exit 0
"#
    );
    let output = quiet_command(Path::new("powershell.exe"))
        .args(["-NoProfile", "-NonInteractive", "-Command", script.as_str()])
        .output()
        .map_err(|error| {
            fps_log!("stop.ctrl_break", "ERREUR lancement powershell: {error:?}");
            format!("Impossible d'envoyer Ctrl+Break à PresentMon : {error}")
        })?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    fps_log!(
        "stop.ctrl_break",
        "Ctrl+Break PowerShell PID={process_id}: exit={:?} success={} stdout={:?} stderr={:?}",
        output.status.code(), output.status.success(), stdout, stderr
    );
    if output.status.success() {
        Ok(())
    } else {
        let details = format!(
            "{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        fps_log!("stop.ctrl_break", "ÉCHEC Ctrl+Break PID={process_id}: {}", details.trim());
        Err(format!(
            "Ctrl+Break vers PresentMon (PID {process_id}) a échoué : {}",
            details.trim()
        ))
    }
}

#[cfg(target_os = "windows")]
fn stop_capture_after_game_exit(app: &AppHandle, capture_id: &str) {
    fps_log!("stop.begin", "========== ARRÊT CAPTURE DEMANDÉ capture_id={capture_id} ==========");
    let capture = {
        let Ok(mut slot) = active_slot().lock() else {
            fps_log!("stop.begin", "ERREUR: active_slot verrouillé");
            return;
        };
        match slot.as_ref() {
            Some(active) if active.active.id == capture_id => {
                fps_log!(
                    "stop.begin",
                    "Capture trouvée: game={:?} game_id={} phase={} pid={} process={:?} session={} csv={} wrapper_pid={}",
                    active.active.game_name, active.active.game_id, active.active.phase,
                    active.active.process_id, active.active.process_name, active.session_name,
                    active.csv_path.display(), active.child.id()
                );
            }
            Some(active) => {
                fps_log!(
                    "stop.begin",
                    "ABANDON: capture_id demandé différent: demandé={} active={}",
                    capture_id, active.active.id
                );
                return;
            }
            None => {
                fps_log!("stop.begin", "ABANDON: aucune capture dans active_slot");
                return;
            }
        }
        slot.take()
    };
    let Some(mut capture) = capture else {
        fps_log!("stop.begin", "ABANDON: capture a disparu avant extraction");
        return;
    };

    let wrapper_pid = capture.child.id();
    fps_log!(
        "stop.begin",
        "Chemins: exe={} csv={} diagnostics={} session={}",
        capture.executable_path.display(),
        capture.csv_path.display(),
        capture.diagnostics_path.display(),
        capture.session_name
    );
    log_capture_file_state(&capture.csv_path, &capture.diagnostics_path, "à l'entrée stop");
    log_diagnostics_file(&capture.diagnostics_path, "avant arrêt");
    log_raw_directory(
        capture.csv_path.parent().unwrap_or_else(|| Path::new(".")),
        "avant arrêt",
    );

    let elevated_pids = find_presentmon_pids_for_session(&capture.session_name, wrapper_pid);
    fps_log!(
        "stop.process",
        "Wrapper PID={} | PID PresentMon élevé(s) trouvé(s)={elevated_pids:?}",
        wrapper_pid
    );

    // First request a graceful shutdown through the console control handler.
    for pid in &elevated_pids {
        fps_log!("stop.ctrl_break", "Envoi Ctrl+Break au PID={pid}");
        match send_ctrl_break_to_console(*pid) {
            Ok(()) => fps_log!("stop.ctrl_break", "Ctrl+Break envoyé avec succès au PID={pid}"),
            Err(error) => {
                fps_log!("stop.ctrl_break", "ÉCHEC PID={pid}: {error}");
                if let Ok(mut log) = fs::OpenOptions::new().create(true).append(true).open(&capture.diagnostics_path) {
                    use std::io::Write;
                    let _ = writeln!(log, "{error}");
                }
            }
        }
    }
    if elevated_pids.is_empty() {
        fps_log!(
            "stop.ctrl_break",
            "Aucun processus élevé associé à la session trouvé: impossible d'envoyer Ctrl+Break"
        );
    }

    let mut exited = false;
    for attempt in 0..50 {
        match capture.child.try_wait() {
            Ok(Some(status)) => {
                exited = true;
                fps_log!(
                    "stop.wait_wrapper",
                    "Wrapper terminé après {} ms: exit={:?} success={}",
                    (attempt + 1) * 100, status.code(), status.success()
                );
                break;
            }
            Ok(None) => {
                if attempt % 10 == 0 {
                    fps_log!(
                        "stop.wait_wrapper",
                        "Wrapper PID={} toujours actif après {} ms",
                        wrapper_pid, attempt * 100
                    );
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(error) => {
                fps_log!("stop.wait_wrapper", "ERREUR try_wait wrapper PID={wrapper_pid}: {error:?}");
                break;
            }
        }
    }

    // If graceful console shutdown failed, stop the ETW session explicitly.
    let stop_result = if !exited {
        fps_log!(
            "stop.etw",
            "Le wrapper tourne encore. Tentative --terminate_existing_session exe={} session={}",
            capture.executable_path.display(),
            capture.session_name
        );
        let result = quiet_command(&capture.executable_path)
            .args([
                "--session_name",
                capture.session_name.as_str(),
                "--terminate_existing_session",
            ])
            .output();
        match &result {
            Ok(output) => {
                fps_log!(
                    "stop.etw",
                    "Stop ETW command: exit={:?} success={} stdout={:?} stderr={:?}",
                    output.status.code(),
                    output.status.success(),
                    decode_presentmon_output(&output.stdout),
                    decode_presentmon_output(&output.stderr)
                );
            }
            Err(error) => {
                fps_log!("stop.etw", "ERREUR spawn commande terminate_existing_session: {error:?}");
            }
        }
        Some(result)
    } else {
        fps_log!("stop.etw", "Wrapper déjà terminé après Ctrl+Break; pas de commande ETW supplémentaire");
        None
    };

    if !exited {
        for attempt in 0..30 {
            match capture.child.try_wait() {
                Ok(Some(status)) => {
                    exited = true;
                    fps_log!(
                        "stop.wait_after_etw",
                        "Wrapper terminé après commande ETW ({} ms): exit={:?} success={}",
                        (attempt + 1) * 100, status.code(), status.success()
                    );
                    break;
                }
                Ok(None) => {
                    if attempt % 10 == 0 {
                        fps_log!("stop.wait_after_etw", "Wrapper toujours actif après {} ms", attempt * 100);
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
                Err(error) => {
                    fps_log!("stop.wait_after_etw", "ERREUR try_wait: {error:?}");
                    break;
                }
            }
        }
    }

    if !exited {
        fps_log!(
            "stop.taskkill",
            "Graceful stop non terminé. Recherche à nouveau PresentMon pour la session {}",
            capture.session_name
        );
        let pids = if elevated_pids.is_empty() {
            find_presentmon_pids_for_session(&capture.session_name, wrapper_pid)
        } else {
            elevated_pids.clone()
        };
        fps_log!("stop.taskkill", "PIDs ciblés taskkill={pids:?}");
        for pid in pids {
            let pid_arg = pid.to_string();
            fps_log!("stop.taskkill", "taskkill /PID {pid} /T /F");
            match quiet_command(Path::new("taskkill.exe"))
                .args(["/PID", pid_arg.as_str(), "/T", "/F"])
                .output()
            {
                Ok(output) => fps_log!(
                    "stop.taskkill",
                    "taskkill PID={pid}: exit={:?} success={} stdout={:?} stderr={:?}",
                    output.status.code(), output.status.success(),
                    String::from_utf8_lossy(&output.stdout),
                    String::from_utf8_lossy(&output.stderr)
                ),
                Err(error) => fps_log!("stop.taskkill", "ERREUR spawn taskkill PID={pid}: {error:?}"),
            }
        }

        for attempt in 0..50 {
            match capture.child.try_wait() {
                Ok(Some(status)) => {
                    exited = true;
                    fps_log!(
                        "stop.wait_after_taskkill",
                        "Wrapper terminé après taskkill ({} ms): exit={:?} success={}",
                        (attempt + 1) * 100, status.code(), status.success()
                    );
                    break;
                }
                Ok(None) => {
                    if attempt % 10 == 0 {
                        fps_log!("stop.wait_after_taskkill", "Wrapper toujours actif après {} ms", attempt * 100);
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
                Err(error) => {
                    fps_log!("stop.wait_after_taskkill", "ERREUR try_wait: {error:?}");
                    break;
                }
            }
        }
    }

    if !exited {
        fps_log!(
            "stop.force_wrapper",
            "ATTENTION: wrapper PID={wrapper_pid} ne s'est toujours pas arrêté; appel Child::kill()"
        );
        match capture.child.kill() {
            Ok(()) => fps_log!("stop.force_wrapper", "Child::kill wrapper OK"),
            Err(error) => fps_log!("stop.force_wrapper", "Child::kill wrapper ERREUR: {error:?}"),
        }
    }

    match capture.child.wait() {
        Ok(status) => fps_log!(
            "stop.wait_final",
            "Child::wait terminé: exit={:?} success={}",
            status.code(), status.success()
        ),
        Err(error) => fps_log!("stop.wait_final", "Child::wait ERREUR: {error:?}"),
    }

    if let Some(result) = stop_result {
        match result {
            Ok(output) => {
                fps_log!(
                    "stop.etw.result",
                    "Commande ETW finale: exit={:?} success={} stdout={:?} stderr={:?}",
                    output.status.code(), output.status.success(),
                    decode_presentmon_output(&output.stdout),
                    decode_presentmon_output(&output.stderr)
                );
            }
            Err(error) => fps_log!("stop.etw.result", "Commande ETW impossible: {error:?}"),
        }
    }

    if capture.active.phase == "session" {
        fps_log!("stop.config", "Désarmement de l'enregistrement de session");
        match disarm_recording(app) {
            Ok(()) => fps_log!("stop.config", "Enregistrement désarmé"),
            Err(error) => {
                fps_log!("stop.config", "ERREUR désarmement: {error}");
                let _ = app.emit("fps-recording-error", error);
            }
        }
    }

    log_capture_file_state(&capture.csv_path, &capture.diagnostics_path, "après arrêt processus");
    log_diagnostics_file(&capture.diagnostics_path, "après arrêt processus");

    fps_log!("stop.csv", "Début lecture CSV={}", capture.csv_path.display());
    let result = build_record(&capture.active, &capture.csv_path);
    match result {
        Ok(record) => {
            fps_log!(
                "stop.csv",
                "CSV analysé avec succès: samples={} duration={}s avg_fps={:.2} one_percent_low={:.2} source={}",
                record.sample_count, record.duration_secs, record.average_fps,
                record.one_percent_low_fps, record.frame_time_source
            );
            match append_record(app, record.clone()) {
                Ok(()) => {
                    fps_log!("stop.history", "Historique sauvegardé record_id={}", record.id);
                    let _ = app.emit("fps-recording-finished", record);
                    if let Err(error) = fs::remove_file(&capture.csv_path) {
                        fps_log!("stop.cleanup", "CSV non supprimé {}: {error}", capture.csv_path.display());
                    } else {
                        fps_log!("stop.cleanup", "CSV temporaire supprimé");
                    }
                    if let Err(error) = fs::remove_file(&capture.diagnostics_path) {
                        fps_log!("stop.cleanup", "Log PresentMon non supprimé {}: {error}", capture.diagnostics_path.display());
                    } else {
                        fps_log!("stop.cleanup", "Log PresentMon temporaire supprimé après succès");
                    }
                }
                Err(error) => {
                    fps_log!("stop.history", "ERREUR sauvegarde historique: {error}");
                    log_raw_directory(
                        capture.csv_path.parent().unwrap_or_else(|| Path::new(".")),
                        "échec sauvegarde historique",
                    );
                    let _ = app.emit("fps-recording-error", error);
                }
            }
        }
        Err(error) => {
            fps_log!("stop.csv", "ÉCHEC analyse CSV: {error}");
            log_capture_file_state(&capture.csv_path, &capture.diagnostics_path, "échec lecture CSV");
            log_diagnostics_file(&capture.diagnostics_path, "échec lecture CSV (conservé)");
            log_raw_directory(
                capture.csv_path.parent().unwrap_or_else(|| Path::new(".")),
                "échec lecture CSV",
            );
            let _ = app.emit("fps-recording-error", error);
            // Keep the diagnostics file and any partial CSV for investigation.
            fps_log!(
                "stop.cleanup",
                "Conservation des fichiers de diagnostic pour analyse: csv={} log={}",
                capture.csv_path.display(), capture.diagnostics_path.display()
            );
        }
    }

    fps_log!("stop.end", "========== FIN ARRÊT CAPTURE capture_id={} ==========", capture_id);
}

#[cfg(not(target_os = "windows"))]
fn stop_capture_after_game_exit(_app: &AppHandle, _capture_id: &str) {}

fn launcher_reports_capture_target_running(
    game_id: &str,
    process_id: u32,
    running_ids: &[String],
    running_pids: &[u32],
) -> bool {
    // A non-zero Steam RunningAppID can remain stale in the registry. Require
    // both the launcher's game ID and its process scanner to still see the
    // exact process that PresentMon was attached to.
    running_ids.iter().any(|id| id == game_id)
        && running_pids.contains(&process_id)
}

fn update_game_presence(is_running: bool, missing_since: &mut Option<Instant>, now: Instant) -> bool {
    if is_running {
        *missing_since = None;
        return false;
    }
    let missing_at = missing_since.get_or_insert(now);
    now.duration_since(*missing_at) >= Duration::from_secs(5)
}

pub fn watch_running_games(app: &AppHandle, running_ids: &[String], running_pids: &[u32]) {
    if let Err(error) = finalize_if_finished(app) {
        fps_log!("watch.finalize", "ERREUR finalisation automatique: {error}");
        let _ = app.emit("fps-recording-error", error);
    }

    let config = read_config(app).recording;
    let active_snapshot = active_slot()
        .lock()
        .ok()
        .and_then(|slot| slot.as_ref().map(|capture| capture.active.clone()));

    if active_snapshot.is_some() || config.armed {
        fps_log!(
            "watch.tick",
            "running_ids={running_ids:?} running_pids={running_pids:?} armed={} wait_for_exit={} config_game_id={:?} active={:?}",
            config.armed,
            config.wait_for_exit,
            config.game_id,
            active_snapshot.as_ref().map(|active| (
                active.id.as_str(),
                active.game_id.as_str(),
                active.game_name.as_str(),
                active.process_id,
                active.process_name.as_str(),
                active.phase.as_str()
            ))
        );
    }

    // Follow the launcher's canonical game-running result, paired with the
    // exact PID selected for this capture. Confirm disappearance on two
    // consecutive watcher ticks to tolerate transient detection gaps.
    #[cfg(target_os = "windows")]
    {
        let should_stop = {
            let Ok(mut slot) = active_slot().lock() else {
                fps_log!("watch.tick", "ERREUR verrouillage active_slot dans watcher");
                return;
            };
            match slot.as_mut() {
                Some(capture) if capture.active.phase == "session" => {
                    log_new_presentmon_diagnostics(capture);
                    let id_running = running_ids.iter().any(|id| id == &capture.active.game_id);
                    let pid_running = running_pids.contains(&capture.active.process_id);
                    let is_running = launcher_reports_capture_target_running(
                        &capture.active.game_id,
                        capture.active.process_id,
                        running_ids,
                        running_pids,
                    );
                    let previous_missing_secs = capture.game_missing_since.map(|since| since.elapsed().as_secs_f64());
                    let should_stop = update_game_presence(is_running, &mut capture.game_missing_since, Instant::now());
                    fps_log!(
                        "watch.presence",
                        "game={:?} game_id={} target_pid={} id_running={} pid_running={} combined_running={} previous_missing_secs={:?} should_stop={} next_missing_secs={:?}",
                        capture.active.game_name,
                        capture.active.game_id,
                        capture.active.process_id,
                        id_running,
                        pid_running,
                        is_running,
                        previous_missing_secs,
                        should_stop,
                        capture.game_missing_since.map(|since| since.elapsed().as_secs_f64())
                    );
                    if should_stop {
                        Some(capture.active.id.clone())
                    } else {
                        None
                    }
                }
                Some(capture) => {
                    log_new_presentmon_diagnostics(capture);
                    fps_log!(
                        "watch.presence",
                        "Capture active phase={} id={} : le watcher running_ids n'arrête que les phases session",
                        capture.active.phase, capture.active.id
                    );
                    None
                }
                None => None,
            }
        };
        if let Some(capture_id) = should_stop {
            fps_log!("watch.presence", "Seuil absence atteint, arrêt capture_id={capture_id}");
            stop_capture_after_game_exit(app, &capture_id);
        }
    }
    if !config.armed {
        return;
    }
    let game_is_running = running_ids.iter().any(|id| id == &config.game_id);
    if config.wait_for_exit {
        if !game_is_running {
            let mut stored = read_config(app);
            if stored.recording.armed && stored.recording.wait_for_exit {
                stored.recording.wait_for_exit = false;
                if write_config(app, &stored).is_ok() {
                    let settings = crate::storage::load_settings(app).capture;
                    let _ = crate::capture::sync_global_shortcuts(app, &settings);
                }
            }
        }
        return;
    }
    if config.mode != "full_session" || !game_is_running {
        return;
    }
    #[cfg(target_os = "windows")]
    {
        let result = tauri::async_runtime::block_on(start_armed_session(app, &config));
        match result {
            Ok(active) => {
                let mut stored = read_config(app);
                stored.recording.armed = false;
                let _ = write_config(app, &stored);
                let _ = app.emit("fps-recording-started", active);
            }
            Err(error) => {
                // Keep the one-shot armed; the process may become visible on a later watcher tick.
                let _ = app.emit("fps-recording-error", error);
            }
        }
    }
}

#[tauri::command]
pub fn cancel_fps_benchmark(app: AppHandle) -> Result<(), String> {
    let capture = active_slot().lock().map_err(|_| "État benchmark verrouillé")?.take();
    if let Some(mut capture) = capture {
        let _ = capture.child.kill();
        let _ = capture.child.wait();
        let _ = fs::remove_file(capture.csv_path);
        let _ = fs::remove_file(capture.diagnostics_path);
        let _ = app;
    }
    Ok(())
}

fn disarm_recording(app: &AppHandle) -> Result<(), String> {
    let mut config = read_config(app);
    config.recording.armed = false;
    write_config(app, &config)?;
    let settings = crate::storage::load_settings(app).capture;
    let _ = crate::capture::sync_global_shortcuts(app, &settings);
    Ok(())
}

fn finalize_if_finished(app: &AppHandle) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let mut slot = active_slot().lock().map_err(|error| {
            fps_log!("finalize", "ERREUR verrouillage active_slot: {error}");
            "État benchmark verrouillé"
        })?;
        let status = match slot.as_mut() {
            Some(capture) => {
                match capture.child.try_wait() {
                    Ok(status) => status,
                    Err(error) => {
                        fps_log!(
                            "finalize",
                            "try_wait erreur pour capture={} wrapper_pid={} csv={}: {error:?}",
                            capture.active.id, capture.child.id(), capture.csv_path.display()
                        );
                        return Err(error.to_string());
                    }
                }
            }
            None => None,
        };
        let Some(status) = status else { return Ok(()); };
        let capture = slot.take().expect("status checked above");
        drop(slot);

        fps_log!(
            "finalize",
            "Processus PresentMon terminé: capture={} code={:?} success={} game={:?} pid={} phase={}",
            capture.active.id, status.code(), status.success(),
            capture.active.game_name, capture.active.process_id, capture.active.phase
        );
        log_capture_file_state(&capture.csv_path, &capture.diagnostics_path, "finalize_if_finished après sortie");
        log_diagnostics_file(&capture.diagnostics_path, "finalize_if_finished");

        if !status.success() {
            let details = fs::read_to_string(&capture.diagnostics_path).unwrap_or_default();
            let exit_code = status.code().map(|code| code.to_string()).unwrap_or_else(|| "inconnu".to_string());
            fps_log!("finalize", "PresentMon code non nul={exit_code}, diagnostic={details:?}");
            if capture.active.phase == "session" {
                let partial = if capture.csv_path.exists() {
                    match build_record(&capture.active, &capture.csv_path) {
                        Ok(record) => Some(record),
                        Err(error) => {
                            fps_log!("finalize", "Capture partielle non exploitable: {error}");
                            None
                        }
                    }
                } else {
                    fps_log!("finalize", "CSV absent après sortie non nulle: {}", capture.csv_path.display());
                    None
                };
                disarm_recording(app)?;
                if let Some(record) = partial {
                    append_record(app, record.clone())?;
                    let _ = app.emit("fps-recording-finished", record);
                    let _ = fs::remove_file(&capture.csv_path);
                    let _ = fs::remove_file(&capture.diagnostics_path);
                    return Ok(());
                }
            }
            log_raw_directory(
                capture.csv_path.parent().unwrap_or_else(|| Path::new(".")),
                "PresentMon code non nul; fichiers conservés",
            );
            return Err(if details.trim().is_empty() {
                format!("PresentMon s'est arrêté (code {exit_code}) sans diagnostic. Fichier log: {}", capture.diagnostics_path.display())
            } else {
                format!("PresentMon s'est arrêté (code {exit_code}) : {}", details.chars().take(1800).collect::<String>())
            });
        }

        let metadata = match fs::metadata(&capture.csv_path) {
            Ok(metadata) => metadata,
            Err(error) => {
                fps_log!(
                    "finalize",
                    "CSV introuvable après sortie normale: path={} kind={:?} raw_os_error={:?} error={error:?}",
                    capture.csv_path.display(), error.kind(), error.raw_os_error()
                );
                log_raw_directory(
                    capture.csv_path.parent().unwrap_or_else(|| Path::new(".")),
                    "CSV absent après exit success",
                );
                log_diagnostics_file(&capture.diagnostics_path, "CSV absent après exit success; log conservé");
                if capture.active.phase == "session" {
                    disarm_recording(app)?;
                }
                return Err(format!(
                    "PresentMon s'est terminé sans créer le CSV attendu : {} : {}. Diagnostic: {}",
                    capture.csv_path.display(), error, capture.diagnostics_path.display()
                ));
            }
        };
        fps_log!(
            "finalize",
            "CSV metadata OK: path={} bytes={}",
            capture.csv_path.display(), metadata.len()
        );
        if metadata.len() > MAX_CAPTURE_BYTES {
            fps_log!("finalize", "CSV dépasse limite: {} > {}", metadata.len(), MAX_CAPTURE_BYTES);
            return Err("Le CSV du benchmark dépasse la taille maximale autorisée.".to_string());
        }
        let result = build_record(&capture.active, &capture.csv_path);
        if capture.active.phase == "session" {
            disarm_recording(app)?;
        }
        match result {
            Ok(record) => {
                fps_log!(
                    "finalize",
                    "Record finalisé sample_count={} avg_fps={:.2} low_1%={:.2}",
                    record.sample_count, record.average_fps, record.one_percent_low_fps
                );
                append_record(app, record.clone())?;
                if capture.active.phase == "session" {
                    let _ = app.emit("fps-recording-finished", record);
                }
                let _ = fs::remove_file(&capture.csv_path);
                let _ = fs::remove_file(&capture.diagnostics_path);
            }
            Err(error) => {
                fps_log!("finalize", "ERREUR build_record: {error}; fichiers conservés");
                log_capture_file_state(&capture.csv_path, &capture.diagnostics_path, "finalize build_record failure");
                log_diagnostics_file(&capture.diagnostics_path, "finalize build_record failure");
                log_raw_directory(
                    capture.csv_path.parent().unwrap_or_else(|| Path::new(".")),
                    "finalize build_record failure",
                );
                return Err(error);
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    { let _ = app; }
    Ok(())
}

pub fn stop_active_capture(app: &AppHandle) {
    #[cfg(target_os = "windows")]
    {
        let capture = active_slot().lock().ok().and_then(|mut slot| slot.take());
        if let Some(mut capture) = capture {
            let _ = capture.child.kill();
            let _ = capture.child.wait();
            if capture.active.phase == "session" {
                if let Ok(record) = build_record(&capture.active, &capture.csv_path) {
                    let _ = append_record(app, record);
                }
                let mut config = read_config(app);
                config.recording.armed = false;
                let _ = write_config(app, &config);
            }
            let _ = fs::remove_file(capture.csv_path);
            let _ = fs::remove_file(capture.diagnostics_path);
        }
    }
    #[cfg(not(target_os = "windows"))]
    { let _ = app; }
}

#[tauri::command]
pub fn get_fps_benchmark_status(app: AppHandle) -> Result<Option<FpsBenchmarkActive>, String> {
    finalize_if_finished(&app)?;
    let active = active_slot().lock().map_err(|_| "État benchmark verrouillé")?
        .as_ref().map(|capture| capture.active.clone());
    Ok(active)
}

#[tauri::command]
pub fn get_fps_benchmark_history(
    app: AppHandle,
    game_id: Option<String>,
) -> Result<Vec<FpsBenchmarkRecord>, String> {
    finalize_if_finished(&app)?;
    let history = read_history(&app)?;
    let mut records: Vec<_> = history.records.into_iter()
        .filter(|record| game_id.as_ref().is_none_or(|id| &record.game_id == id))
        .collect();
    records.sort_by(|left, right| right.created_at_ms.cmp(&left.created_at_ms));
    Ok(records)
}

#[tauri::command]
pub fn delete_fps_benchmark_record(app: AppHandle, record_id: String) -> Result<(), String> {
    let mut history = read_history(&app)?;
    let previous = history.records.len();
    history.records.retain(|record| record.id != record_id);
    if history.records.len() == previous {
        return Err("Mesure introuvable.".to_string());
    }
    write_history(&app, &history)
}

fn calculate_metrics(frame_times: &[f64]) -> Result<(f64, f64, f64, f64), String> {
    if frame_times.is_empty() || frame_times.iter().any(|value| !value.is_finite() || *value <= 0.0) {
        return Err("Échantillon de frametimes vide ou invalide.".to_string());
    }
    let average_frame_time_ms = frame_times.iter().sum::<f64>() / frame_times.len() as f64;
    let average_fps = 1000.0 / average_frame_time_ms;
    let mut slowest = frame_times.to_vec();
    slowest.sort_by(|left, right| right.total_cmp(left));
    let slow_count = ((slowest.len() as f64 * 0.01).ceil() as usize).max(1);
    let slowest_average = slowest.iter().take(slow_count).sum::<f64>() / slow_count as f64;
    let one_percent_low_fps = 1000.0 / slowest_average;
    let mut ascending = frame_times.to_vec();
    ascending.sort_by(|left, right| left.total_cmp(right));
    let p99_index = ((ascending.len() as f64 * 0.99).ceil() as usize)
        .saturating_sub(1).min(ascending.len() - 1);
    Ok((average_fps, one_percent_low_fps, ascending[p99_index], average_frame_time_ms))
}

fn read_presentmon_csv_with_retry(path: &Path) -> Result<String, String> {
    fps_log!("csv.read", "Lecture CSV demandée: path={}", path.display());
    match fs::metadata(path) {
        Ok(metadata) => fps_log!(
            "csv.read",
            "Metadata avant lecture: {} octets, fichier={}, modifié={:?}",
            metadata.len(), metadata.is_file(), metadata.modified().ok()
        ),
        Err(error) => {
            fps_log!(
                "csv.read",
                "CSV absent/inaccessible avant lecture: path={} kind={:?} raw_os_error={:?} error={error:?}",
                path.display(), error.kind(), error.raw_os_error()
            );
            if let Some(parent) = path.parent() {
                log_raw_directory(parent, "CSV manquant avant lecture");
            }
        }
    }

    let mut last_error = None;
    for attempt in 0..50 {
        match fs::read_to_string(path) {
            Ok(csv) => {
                fps_log!("csv.read", "Lecture réussie: path={} bytes={} tentative={}", path.display(), csv.len(), attempt + 1);
                return Ok(csv);
            }
            Err(error) if error.raw_os_error() == Some(32) || error.raw_os_error() == Some(33) => {
                if attempt == 0 || attempt % 10 == 9 {
                    fps_log!(
                        "csv.read",
                        "CSV encore verrouillé: tentative={} path={} raw_os_error={:?} error={error:?}",
                        attempt + 1, path.display(), error.raw_os_error()
                    );
                }
                last_error = Some(error);
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(error) => {
                fps_log!(
                    "csv.read",
                    "ERREUR lecture immédiate: path={} kind={:?} raw_os_error={:?} error={error:?}",
                    path.display(), error.kind(), error.raw_os_error()
                );
                if let Some(parent) = path.parent() {
                    log_raw_directory(parent, "CSV absent après erreur de lecture");
                }
                return Err(format!(
                    "Lecture de la capture PresentMon impossible : {} : {}",
                    path.display(), error
                ));
            }
        }
        if attempt == 49 {
            break;
        }
    }
    let error = last_error.unwrap_or_else(|| std::io::Error::other("erreur de partage inconnue"));
    fps_log!(
        "csv.read",
        "ÉCHEC après 50 tentatives: path={} kind={:?} raw_os_error={:?} error={error:?}",
        path.display(), error.kind(), error.raw_os_error()
    );
    Err(format!(
        "Le CSV PresentMon est toujours verrouillé après l'arrêt de la capture : {} : {}",
        path.display(), error
    ))
}

fn build_record(active: &FpsBenchmarkActive, csv_path: &Path) -> Result<FpsBenchmarkRecord, String> {
    fps_log!(
        "record.build",
        "Début build_record id={} game={:?} game_id={} phase={} target_pid={} csv={}",
        active.id, active.game_name, active.game_id, active.phase, active.process_id, csv_path.display()
    );
    let csv = read_presentmon_csv_with_retry(csv_path)?;
    fps_log!("record.build", "CSV chargé: {} octets", csv.len());
    let (frame_times, source) = parse_presentmon_csv(&csv).map_err(|error| {
        fps_log!("record.build", "ERREUR parse_presentmon_csv: {error}");
        error
    })?;
    fps_log!("record.build", "CSV parsé: frames={} source={source}", frame_times.len());
    if frame_times.len() < 30 {
        fps_log!("record.build", "Capture insuffisante: seulement {} frames", frame_times.len());
        return Err(format!("Capture insuffisante : seulement {} frames valides. Vérifie que le jeu affichait bien une scène 3D pendant la mesure.", frame_times.len()));
    }
    let measured_duration_secs = frame_times.iter().sum::<f64>() / 1000.0;
    let minimum_duration_secs = active.duration_secs as f64 * 0.85;
    if active.phase != "session" && measured_duration_secs < minimum_duration_secs {
        return Err(format!("Capture interrompue après {:.1} s sur {} s prévues. Le jeu a pu se fermer ou PresentMon a perdu la session.", measured_duration_secs, active.duration_secs));
    }
    let (average_fps, one_percent_low_fps, p99_frame_time_ms, average_frame_time_ms) =
        calculate_metrics(&frame_times).map_err(|error| {
            fps_log!("record.build", "ERREUR calcul metrics: {error}");
            error
        })?;
    fps_log!(
        "record.build",
        "Metrics OK avg_fps={average_fps:.2} 1%low={one_percent_low_fps:.2} p99_ms={p99_frame_time_ms:.3} avg_frame_ms={average_frame_time_ms:.3}"
    );
    Ok(FpsBenchmarkRecord {
        id: active.id.clone(),
        comparison_id: active.comparison_id.clone(),
        game_id: active.game_id.clone(),
        game_name: active.game_name.clone(),
        phase: active.phase.clone(),
        created_at_ms: now_ms(),
        duration_secs: measured_duration_secs.round() as u32,
        warmup_secs: active.warmup_secs,
        process_id: active.process_id,
        process_name: active.process_name.clone(),
        sample_count: frame_times.len(),
        average_fps,
        one_percent_low_fps,
        p99_frame_time_ms,
        average_frame_time_ms,
        frame_time_source: source,
        frame_times_ms: downsample(&frame_times, MAX_CHART_SAMPLES),
    })
}

fn downsample(values: &[f64], max: usize) -> Vec<f64> {
    if values.len() <= max { return values.to_vec(); }
    let step = values.len() as f64 / max as f64;
    (0..max).map(|index| {
        let start = (index as f64 * step).floor() as usize;
        let end = (((index + 1) as f64 * step).floor() as usize).max(start + 1).min(values.len());
        values[start..end].iter().copied().fold(0.0_f64, f64::max)
    }).collect()
}

fn parse_csv_line(line: &str) -> Vec<String> {
    let mut fields = Vec::new();
    let mut value = String::new();
    let mut quoted = false;
    let mut chars = line.chars().peekable();
    while let Some(character) = chars.next() {
        match character {
            '"' if quoted && chars.peek() == Some(&'"') => { value.push('"'); chars.next(); }
            '"' => quoted = !quoted,
            ',' if !quoted => { fields.push(value.trim().to_string()); value.clear(); }
            _ => value.push(character),
        }
    }
    fields.push(value.trim().to_string());
    fields
}

fn parse_presentmon_csv(content: &str) -> Result<(Vec<f64>, String), String> {
    let mut lines = content.lines().filter(|line| !line.trim().is_empty());
    let header = lines.next().ok_or("La capture PresentMon ne contient aucune donnée.")?
        .trim_start_matches('\u{feff}');
    let columns = parse_csv_line(header);
    let find_column = |name: &str| columns.iter().position(|column| column.eq_ignore_ascii_case(name));
    let (frame_index, source) = if let Some(index) = find_column("MsBetweenDisplayChange") {
        (index, "display".to_string())
    } else if let Some(index) = find_column("MsBetweenPresents") {
        (index, "present".to_string())
    } else {
        return Err("PresentMon n'a pas fourni de colonne de temps entre les frames.".to_string());
    };
    let swap_index = find_column("SwapChainAddress");
    let mut by_swapchain: HashMap<String, Vec<f64>> = HashMap::new();
    let mut all = Vec::new();
    for line in lines {
        let fields = parse_csv_line(line);
        let Some(raw) = fields.get(frame_index) else { continue; };
        let Ok(value) = raw.parse::<f64>() else { continue; };
        if !value.is_finite() || value <= 0.0 || value > 10_000.0 { continue; }
        all.push(value);
        let key = swap_index.and_then(|index| fields.get(index)).cloned().unwrap_or_default();
        by_swapchain.entry(key).or_default().push(value);
    }
    let selected = by_swapchain.into_values().max_by_key(Vec::len)
        .filter(|values| values.len() >= 30).unwrap_or(all);
    if selected.is_empty() {
        return Err("Aucune durée de frame exploitable n'a été enregistrée.".to_string());
    }
    Ok((selected, source))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn presentmon_help_signature_is_valid_even_when_help_returns_nonzero() {
        // PresentMon 2.6.1's --help path prints the complete usage then returns
        // false from ParseCommandLine by design; do not gate validation on exit status.
        let help = "PresentMon 2.6.1\\n--process_id id\\nOnly record the process with the specified process ID.";
        assert!(has_presentmon_cli_help(help));
        assert!(!has_presentmon_cli_help("some unrelated executable"));
    }

    #[test]
    fn presentmon_help_output_decodes_utf16le_bom() {
        let bytes = [0xFF, 0xFE, b'P', 0, b'M', 0, b' ', 0, b'2', 0];
        assert_eq!(decode_presentmon_output(&bytes), "PM 2");
    }

    #[test]
    fn launcher_running_detection_rejects_stale_game_id_without_target_pid() {
        let game_id = "steam-123";
        let running_ids = vec![game_id.to_string()];
        let running_pids = vec![42, 43];

        assert!(launcher_reports_capture_target_running(game_id, 42, &running_ids, &running_pids));
        assert!(!launcher_reports_capture_target_running(game_id, 99, &running_ids, &running_pids));
        assert!(!launcher_reports_capture_target_running("steam-456", 42, &running_ids, &running_pids));
    }

    #[test]
    fn launcher_running_detection_requires_two_missing_ticks_and_resets_on_reappearance() {
        let start = Instant::now();
        let mut missing_since = None;

        assert!(!update_game_presence(true, &mut missing_since, start));
        assert!(missing_since.is_none());

        assert!(!update_game_presence(false, &mut missing_since, start));
        assert!(missing_since.is_some());
        assert!(!update_game_presence(true, &mut missing_since, start + Duration::from_secs(4)));
        assert!(missing_since.is_none());

        assert!(!update_game_presence(false, &mut missing_since, start + Duration::from_secs(5)));
        assert!(!update_game_presence(false, &mut missing_since, start + Duration::from_secs(9)));
        assert!(update_game_presence(false, &mut missing_since, start + Duration::from_secs(10)));
    }

    #[test]
    fn csv_parser_supports_quoted_commas_and_escaped_quotes() {
        assert_eq!(
            parse_csv_line(r#""Game, Inc","0x01","a ""quoted"" value",16.5"#),
            vec!["Game, Inc", "0x01", "a \"quoted\" value", "16.5"]
        );
    }

    #[test]
    fn metrics_calculate_average_and_slowest_one_percent() {
        let mut frame_times = vec![10.0; 990];
        frame_times.extend(vec![20.0; 10]);
        let (average, low, p99, average_frame_time) = calculate_metrics(&frame_times).unwrap();
        assert!((average - (1000.0 / 10.1)).abs() < 0.001);
        assert!((low - 50.0).abs() < 0.001);
        assert!((p99 - 10.0).abs() < 0.001);
        assert!((average_frame_time - 10.1).abs() < 0.001);
    }

    #[test]
    fn metrics_reject_empty_or_invalid_frame_times() {
        assert!(calculate_metrics(&[]).is_err());
        assert!(calculate_metrics(&[16.0, f64::NAN]).is_err());
    }

    #[test]
    fn csv_prefers_display_frame_time_and_largest_swapchain() {
        let csv = "SwapChainAddress,MsBetweenPresents,MsBetweenDisplayChange\n\
                   0x1,16,16\n0x1,16,16\n0x1,16,16\n\
                   0x2,33,33\n0x2,33,33\n";
        let (values, source) = parse_presentmon_csv(csv).unwrap();
        assert_eq!(source, "display");
        assert_eq!(values, vec![16.0, 16.0, 16.0]);
    }

    #[test]
    fn zero_nan_and_etw_gaps_are_excluded() {
        let csv = "MsBetweenDisplayChange\n0\nNaN\ninf\n10001\n16.6\n";
        let (values, _) = parse_presentmon_csv(csv).unwrap();
        assert_eq!(values, vec![16.6]);
    }
}

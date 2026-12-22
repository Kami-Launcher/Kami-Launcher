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
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const PRESENTMON_VERSION: &str = "2.6.1";
const PRESENTMON_LICENSE: &str = include_str!("../../licenses/PresentMon-LICENSE.txt");
const PRESENTMON_URL: &str = "https://github.com/GameTechDev/PresentMon/releases/download/v2.6.1/PresentMon-2.6.1-x64.exe";
const PRESENTMON_SHA256: &str = "809c339627136cb618b1c702a330045614d90bed42a9a4c74f0d817d8142845a";
const MAX_TOOL_BYTES: usize = 5 * 1024 * 1024;
const MAX_CAPTURE_BYTES: u64 = 120 * 1024 * 1024;
const MAX_HISTORY_RECORDS: usize = 250;
const MAX_CHART_SAMPLES: usize = 900;

#[derive(Debug, Clone, Serialize)]
pub struct FpsBenchmarkEnvironment {
    pub supported: bool,
    pub presentmon_installed: bool,
    pub presentmon_version: Option<String>,
    pub installable: bool,
    pub active: Option<FpsBenchmarkActive>,
    pub message: Option<String>,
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
    stderr_path: PathBuf,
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

fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|path| path.join("fps-benchmarks"))
        .map_err(|error| format!("Dossier local des benchmarks inaccessible : {error}"))
}

fn history_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(data_dir(app)?.join("history.json"))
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

fn presentmon_path(app: &AppHandle) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        if let Ok(local) = app.path().app_local_data_dir() {
            let bundled = local.join("tools").join("presentmon").join("PresentMon.exe");
            if bundled.is_file() {
                let verified = fs::read(&bundled)
                    .map(|bytes| Sha256::digest(&bytes).iter().map(|byte| format!("{byte:02x}")).collect::<String>() == PRESENTMON_SHA256)
                    .unwrap_or(false);
                if verified {
                    return Some(bundled);
                }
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
            installable: false,
            active: None,
            message: Some("La mesure native des frametimes est actuellement disponible sur Windows uniquement.".to_string()),
        })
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
        let output = quiet_command(&executable).arg("--help").output()
            .map_err(|error| format!("PresentMon téléchargé mais son lancement a échoué : {error}"))?;
        let help = format!("{}{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
        if !output.status.success() || !help.to_ascii_lowercase().contains("process_id") {
            let _ = fs::remove_file(&executable);
            return Err("PresentMon a été téléchargé, mais sa vérification de fonctionnement a échoué.".to_string());
        }
        fs::write(install_dir.join("LICENSE.txt"), PRESENTMON_LICENSE)
            .map_err(|error| format!("Écriture de la licence PresentMon impossible : {error}"))?;
        return Ok(format!("PresentMon {PRESENTMON_VERSION} est installé et vérifié."));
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
    let games = crate::commands::get_games(app.clone()).await?;
    let game = games.into_iter().find(|game| game.id == game_id)
        .ok_or_else(|| "Ce jeu n'existe plus dans la bibliothèque.".to_string())?;
    let snapshot = crate::proc_scan::ProcSnapshot::capture();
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
    let processes = pids.into_iter().filter_map(|pid| {
        snapshot.entries.iter().find(|entry| entry.pid == pid).map(|entry| FpsBenchmarkProcess {
            pid,
            name: entry.name.clone(),
            executable_path: entry.haystacks.first().cloned(),
        })
    }).collect();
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
        let mut slot = active_slot().lock().map_err(|_| "État benchmark verrouillé")?;
        if slot.is_some() {
            return Err("Un benchmark est déjà en cours.".to_string());
        }
        let executable = presentmon_path(&app)
            .ok_or_else(|| "PresentMon n'est pas installé. Installe-le depuis le panneau Benchmark.".to_string())?;
        let capture_id = new_id();
        let output_dir = data_dir(&app)?.join("raw");
        fs::create_dir_all(&output_dir).map_err(|error| error.to_string())?;
        let csv_path = output_dir.join(format!("{capture_id}.csv"));
        let stderr_path = output_dir.join(format!("{capture_id}.stderr.log"));
        let stderr_file = fs::File::create(&stderr_path).map_err(|error| error.to_string())?;
        let mut command = quiet_command(&executable);
        command.args([
            "--process_id".to_string(), process_id.to_string(),
            "--output_file".to_string(), csv_path.to_string_lossy().to_string(),
            "--timed".to_string(), duration_secs.to_string(),
            "--delay".to_string(), warmup_secs.to_string(),
            "--terminate_after_timed".to_string(),
            "--terminate_on_proc_exit".to_string(),
            "--no_console_stats".to_string(),
            "--exclude_dropped".to_string(),
        ]);
        command.stdout(Stdio::null()).stderr(Stdio::from(stderr_file));
        let child = match command.spawn() {
            Ok(child) => child,
            Err(error) => {
                let _ = fs::remove_file(&csv_path);
                let _ = fs::remove_file(&stderr_path);
                return Err(format!("Démarrage de PresentMon impossible : {error}"));
            }
        };
        let active = FpsBenchmarkActive {
            id: capture_id,
            comparison_id,
            game_id: game.id,
            game_name: game.name,
            phase,
            process_id,
            process_name: process.name,
            started_at_ms: now_ms(),
            duration_secs,
            warmup_secs,
        };
        *slot = Some(ActiveCapture { active: active.clone(), child, csv_path, stderr_path });
        Ok(active)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, game_id, process_id, phase, comparison_id, duration_secs, warmup_secs);
        Err("La mesure FPS native est actuellement disponible sur Windows uniquement.".to_string())
    }
}

#[tauri::command]
pub fn cancel_fps_benchmark(app: AppHandle) -> Result<(), String> {
    let capture = active_slot().lock().map_err(|_| "État benchmark verrouillé")?.take();
    if let Some(mut capture) = capture {
        let _ = capture.child.kill();
        let _ = capture.child.wait();
        let _ = fs::remove_file(capture.csv_path);
        let _ = fs::remove_file(capture.stderr_path);
        let _ = app;
    }
    Ok(())
}

fn finalize_if_finished(app: &AppHandle) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let mut slot = active_slot().lock().map_err(|_| "État benchmark verrouillé")?;
        let status = match slot.as_mut() {
            Some(capture) => capture.child.try_wait().map_err(|error| error.to_string())?,
            None => None,
        };
        let Some(status) = status else { return Ok(()); };
        let capture = slot.take().expect("status checked above");
        drop(slot);
        if !status.success() {
            let details = fs::read_to_string(&capture.stderr_path).unwrap_or_default();
            let _ = fs::remove_file(&capture.csv_path);
            let _ = fs::remove_file(&capture.stderr_path);
            let details = details.trim();
            return Err(if details.is_empty() {
                "PresentMon s'est arrêté avec une erreur. Vérifie les droits Windows et le journal ETW.".to_string()
            } else {
                format!("PresentMon a échoué : {}", details.chars().take(500).collect::<String>())
            });
        }
        let metadata = fs::metadata(&capture.csv_path)
            .map_err(|error| format!("CSV PresentMon introuvable : {error}"))?;
        if metadata.len() > MAX_CAPTURE_BYTES {
            let _ = fs::remove_file(&capture.csv_path);
            let _ = fs::remove_file(&capture.stderr_path);
            return Err("Le CSV du benchmark dépasse la taille maximale autorisée.".to_string());
        }
        let result = build_record(&capture.active, &capture.csv_path);
        let _ = fs::remove_file(&capture.csv_path);
        let _ = fs::remove_file(&capture.stderr_path);
        let record = result?;
        append_record(app, record)?;
    }
    #[cfg(not(target_os = "windows"))]
    { let _ = app; }
    Ok(())
}

pub fn stop_active_capture(_app: &AppHandle) {
    #[cfg(target_os = "windows")]
    {
        let capture = active_slot().lock().ok().and_then(|mut slot| slot.take());
        if let Some(mut capture) = capture {
            let _ = capture.child.kill();
            let _ = capture.child.wait();
            let _ = fs::remove_file(capture.csv_path);
            let _ = fs::remove_file(capture.stderr_path);
        }
    }
    #[cfg(not(target_os = "windows"))]
    { let _ = _app; }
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

fn build_record(active: &FpsBenchmarkActive, csv_path: &Path) -> Result<FpsBenchmarkRecord, String> {
    let csv = fs::read_to_string(csv_path)
        .map_err(|error| format!("Lecture de la capture PresentMon impossible : {error}"))?;
    let (frame_times, source) = parse_presentmon_csv(&csv)?;
    if frame_times.len() < 30 {
        return Err(format!("Capture insuffisante : seulement {} frames valides. Vérifie que le jeu affichait bien une scène 3D pendant la mesure.", frame_times.len()));
    }
    let measured_duration_secs = frame_times.iter().sum::<f64>() / 1000.0;
    let minimum_duration_secs = active.duration_secs as f64 * 0.85;
    if measured_duration_secs < minimum_duration_secs {
        return Err(format!("Capture interrompue après {:.1} s sur {} s prévues. Le jeu a pu se fermer ou PresentMon a perdu la session.", measured_duration_secs, active.duration_secs));
    }
    let (average_fps, one_percent_low_fps, p99_frame_time_ms, average_frame_time_ms) =
        calculate_metrics(&frame_times)?;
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

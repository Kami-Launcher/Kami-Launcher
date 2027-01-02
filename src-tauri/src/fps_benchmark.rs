//! Native per-process FPS benchmarks powered by the official PresentMon CLI.
//! Measurements and history are kept in app-local storage and are not cloud-synced.

use serde::{Deserialize, Serialize};
#[cfg(target_os = "windows")]
use serde_json::Value;
use sysinfo::System;
#[cfg(target_os = "windows")]
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
#[cfg(target_os = "windows")]
use std::io::Write;
use std::net::TcpStream;
#[cfg(target_os = "windows")]
use std::net::{Ipv4Addr, SocketAddrV4, TcpListener};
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
        )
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
    #[serde(default)]
    pub preset_name: String,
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
            preset_name: String::new(),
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

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FpsBenchmarkGpuInfo {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub driver_version: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FpsBenchmarkSystemInfo {
    #[serde(default)]
    pub os_name: Option<String>,
    #[serde(default)]
    pub os_version: Option<String>,
    #[serde(default)]
    pub os_build: Option<String>,
    #[serde(default)]
    pub cpu_name: Option<String>,
    #[serde(default)]
    pub total_ram_bytes: Option<u64>,
    #[serde(default)]
    pub gpus: Vec<FpsBenchmarkGpuInfo>,
    #[serde(default)]
    pub motherboard: Option<String>,
    #[serde(default)]
    pub resolution: Option<String>,
    #[serde(default)]
    pub battery_percentage: Option<u8>,
}

/// Min/average/max summary for a hardware metric sampled once per second.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FpsHardwareMetricStats {
    pub sample_count: usize,
    pub min: f64,
    pub average: f64,
    pub max: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FpsHardwareGpuSummary {
    pub index: u32,
    pub name: Option<String>,
    pub provider: Option<String>,
    pub usage_percent: Option<FpsHardwareMetricStats>,
    pub temperature_celsius: Option<FpsHardwareMetricStats>,
    pub power_watts: Option<FpsHardwareMetricStats>,
    pub core_clock_mhz: Option<FpsHardwareMetricStats>,
    pub memory_clock_mhz: Option<FpsHardwareMetricStats>,
    pub memory_used_bytes: Option<FpsHardwareMetricStats>,
    pub memory_total_bytes: Option<u64>,
    pub fan_percent: Option<FpsHardwareMetricStats>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FpsHardwareTelemetrySummary {
    pub sample_count: usize,
    pub cpu_usage_percent: Option<FpsHardwareMetricStats>,
    pub cpu_frequency_mhz: Option<FpsHardwareMetricStats>,
    pub cpu_temperature_celsius: Option<FpsHardwareMetricStats>,
    pub ram_used_bytes: Option<FpsHardwareMetricStats>,
    pub ram_total_bytes: Option<u64>,
    pub gpus: Vec<FpsHardwareGpuSummary>,
    pub providers: Vec<String>,
}

#[derive(Default)]
struct HardwareGpuSamples {
    name: Option<String>,
    provider: Option<String>,
    usage_percent: Vec<f64>,
    temperature_celsius: Vec<f64>,
    power_watts: Vec<f64>,
    core_clock_mhz: Vec<f64>,
    memory_clock_mhz: Vec<f64>,
    memory_used_bytes: Vec<f64>,
    memory_total_bytes: Option<u64>,
    fan_percent: Vec<f64>,
}

fn hardware_metric_stats(mut values: Vec<f64>) -> Option<FpsHardwareMetricStats> {
    values.retain(|value| value.is_finite());
    if values.is_empty() {
        return None;
    }
    values.sort_by(f64::total_cmp);
    Some(FpsHardwareMetricStats {
        sample_count: values.len(),
        min: values[0],
        average: values.iter().sum::<f64>() / values.len() as f64,
        max: values[values.len() - 1],
    })
}

fn parse_hardware_telemetry_summary(csv: &str) -> Option<FpsHardwareTelemetrySummary> {
    let mut lines = csv.lines().filter(|line| !line.trim().is_empty());
    let header = lines.next()?.trim_start_matches('\u{feff}');
    let columns = parse_csv_line(header);
    let index_of = |name: &str| columns.iter().position(|column| column.eq_ignore_ascii_case(name));
    let timestamp_index = index_of("timestamp_ms")?;
    let cpu_usage_index = index_of("cpu_usage_percent");
    let cpu_frequency_index = index_of("cpu_frequency_mhz");
    let cpu_temperature_index = index_of("cpu_temperature_celsius");
    let ram_used_index = index_of("ram_used_bytes");
    let ram_total_index = index_of("ram_total_bytes");
    let gpu_index = index_of("gpu_index");
    let gpu_name_index = index_of("gpu_name");
    let gpu_provider_index = index_of("gpu_provider");
    let gpu_usage_index = index_of("gpu_usage_percent");
    let gpu_temperature_index = index_of("gpu_temperature_celsius");
    let gpu_power_index = index_of("gpu_power_watts");
    let gpu_core_clock_index = index_of("gpu_core_clock_mhz");
    let gpu_memory_clock_index = index_of("gpu_memory_clock_mhz");
    let gpu_memory_used_index = index_of("gpu_memory_used_bytes");
    let gpu_memory_total_index = index_of("gpu_memory_total_bytes");
    let gpu_fan_index = index_of("gpu_fan_percent");

    let read_number = |fields: &[String], index: Option<usize>| {
        index.and_then(|column| fields.get(column))
            .and_then(|value| value.trim().parse::<f64>().ok())
            .filter(|value| value.is_finite())
    };
    let read_text = |fields: &[String], index: Option<usize>| {
        index.and_then(|column| fields.get(column))
            .map(|value| value.trim())
            .filter(|value| !value.is_empty())
            .map(str::to_string)
    };

    let mut seen_timestamps = HashSet::<u64>::new();
    let mut cpu_usage = Vec::new();
    let mut cpu_frequency = Vec::new();
    let mut cpu_temperature = Vec::new();
    let mut ram_used = Vec::new();
    let mut ram_total = None;
    let mut gpu_samples = HashMap::<u32, HardwareGpuSamples>::new();
    let mut providers = HashSet::<String>::new();

    for line in lines {
        let fields = parse_csv_line(line);
        let Some(timestamp) = read_number(&fields, Some(timestamp_index))
            .and_then(|value| (value >= 0.0 && value <= u64::MAX as f64).then_some(value as u64))
        else { continue; };

        if seen_timestamps.insert(timestamp) {
            if let Some(value) = read_number(&fields, cpu_usage_index) { cpu_usage.push(value); }
            if let Some(value) = read_number(&fields, cpu_frequency_index) { cpu_frequency.push(value); }
            if let Some(value) = read_number(&fields, cpu_temperature_index) { cpu_temperature.push(value); }
            if let Some(value) = read_number(&fields, ram_used_index) { ram_used.push(value); }
            if let Some(value) = read_number(&fields, ram_total_index) {
                if value >= 0.0 && value <= u64::MAX as f64 { ram_total = Some(value as u64); }
            }
        }

        let Some(index) = read_number(&fields, gpu_index)
            .and_then(|value| (value >= 0.0 && value <= u32::MAX as f64).then_some(value as u32))
        else { continue; };
        let gpu = gpu_samples.entry(index).or_default();
        gpu.name = read_text(&fields, gpu_name_index).or(gpu.name.take());
        gpu.provider = read_text(&fields, gpu_provider_index).or(gpu.provider.take());
        if let Some(value) = read_number(&fields, gpu_usage_index) { gpu.usage_percent.push(value); }
        if let Some(value) = read_number(&fields, gpu_temperature_index) { gpu.temperature_celsius.push(value); }
        if let Some(value) = read_number(&fields, gpu_power_index) { gpu.power_watts.push(value); }
        if let Some(value) = read_number(&fields, gpu_core_clock_index) { gpu.core_clock_mhz.push(value); }
        if let Some(value) = read_number(&fields, gpu_memory_clock_index) { gpu.memory_clock_mhz.push(value); }
        if let Some(value) = read_number(&fields, gpu_memory_used_index) { gpu.memory_used_bytes.push(value); }
        if let Some(value) = read_number(&fields, gpu_memory_total_index) {
            if value >= 0.0 && value <= u64::MAX as f64 { gpu.memory_total_bytes = Some(value as u64); }
        }
        if let Some(value) = read_number(&fields, gpu_fan_index) { gpu.fan_percent.push(value); }
        if let Some(provider) = gpu.provider.as_ref() { providers.insert(provider.clone()); }
    }

    if seen_timestamps.is_empty() {
        return None;
    }
    let mut gpus = gpu_samples.into_iter().map(|(index, values)| FpsHardwareGpuSummary {
        index,
        name: values.name,
        provider: values.provider,
        usage_percent: hardware_metric_stats(values.usage_percent),
        temperature_celsius: hardware_metric_stats(values.temperature_celsius),
        power_watts: hardware_metric_stats(values.power_watts),
        core_clock_mhz: hardware_metric_stats(values.core_clock_mhz),
        memory_clock_mhz: hardware_metric_stats(values.memory_clock_mhz),
        memory_used_bytes: hardware_metric_stats(values.memory_used_bytes),
        memory_total_bytes: values.memory_total_bytes,
        fan_percent: hardware_metric_stats(values.fan_percent),
    }).collect::<Vec<_>>();
    gpus.sort_by_key(|gpu| gpu.index);

    Some(FpsHardwareTelemetrySummary {
        sample_count: seen_timestamps.len(),
        cpu_usage_percent: hardware_metric_stats(cpu_usage),
        cpu_frequency_mhz: hardware_metric_stats(cpu_frequency),
        cpu_temperature_celsius: hardware_metric_stats(cpu_temperature),
        ram_used_bytes: hardware_metric_stats(ram_used),
        ram_total_bytes: ram_total,
        gpus,
        providers: {
            let mut list = providers.into_iter().collect::<Vec<_>>();
            list.sort();
            list
        },
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FpsTelemetryPoint {
    pub elapsed_ms: f64,
    pub value: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FpsTelemetrySeries {
    pub name: String,
    pub points: Vec<FpsTelemetryPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FpsBenchmarkRecord {
    pub id: String,
    pub comparison_id: String,
    pub game_id: String,
    pub game_name: String,
    #[serde(default)]
    pub preset_name: String,
    pub phase: String,
    pub created_at_ms: u64,
    pub duration_secs: u32,
    pub warmup_secs: u32,
    pub process_id: u32,
    pub process_name: String,
    #[serde(default)]
    pub system_info: FpsBenchmarkSystemInfo,
    #[serde(default)]
    pub hardware_telemetry: Option<FpsHardwareTelemetrySummary>,
    #[serde(default)]
    pub presentmon_metrics: Vec<NumericColumnStatistics>,
    #[serde(default)]
    pub telemetry_series: Vec<FpsTelemetrySeries>,
    pub sample_count: usize,
    pub average_fps: f64,
    pub one_percent_low_fps: f64,
    #[serde(default)]
    pub one_tenth_percent_low_fps: Option<f64>,
    #[serde(default)]
    pub min_fps: Option<f64>,
    #[serde(default)]
    pub max_fps: Option<f64>,
    pub p99_frame_time_ms: f64,
    pub average_frame_time_ms: f64,
    pub frame_time_source: String,
    pub frame_times_ms: Vec<f64>,
    #[serde(default)]
    pub frame_time_bucket_durations_ms: Vec<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct FpsBenchmarkActive {
    pub id: String,
    pub comparison_id: String,
    pub game_id: String,
    pub game_name: String,
    pub preset_name: String,
    pub phase: String,
    pub process_id: u32,
    pub process_name: String,
    pub system_info: FpsBenchmarkSystemInfo,
    pub live_hardware_telemetry: Option<FpsHardwareTelemetrySummary>,
    pub started_at_ms: u64,
    pub duration_secs: u32,
    pub warmup_secs: u32,
    pub live_sample_count: usize,
    pub live_current_fps: Option<f64>,
    pub live_average_fps: Option<f64>,
    pub live_one_percent_low_fps: Option<f64>,
    pub live_one_tenth_percent_low_fps: Option<f64>,
    pub live_min_fps: Option<f64>,
    pub live_max_fps: Option<f64>,
    pub live_frame_times_ms: Vec<f64>,
    pub live_frame_time_bucket_durations_ms: Vec<f64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct FpsBenchmarkHistory {
    version: u32,
    records: Vec<FpsBenchmarkRecord>,
}

struct ActiveCapture {
    active: FpsBenchmarkActive,
    helper_stream: TcpStream,
    helper_buffer: String,
    helper_exit_code: Option<i32>,
    helper_error: Option<String>,
    helper_disconnected: bool,
    helper_disconnected_since: Option<Instant>,
    helper_stop_requested: bool,
    csv_path: PathBuf,
    hardware_csv_path: PathBuf,
    hardware_sampler: crate::fps_hardware::HardwareSamplerHandle,
    diagnostics_path: PathBuf,
    executable_path: PathBuf,
    session_name: String,
    diagnostics_chars_logged: usize,
    last_live_metrics_diagnostic_ms: u64,
    game_missing_since: Option<Instant>,
}

static ACTIVE: OnceLock<Mutex<Option<ActiveCapture>>> = OnceLock::new();
static OVERLAY_CAPTURE_ATTEMPTS: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();

fn overlay_capture_attempts() -> &'static Mutex<HashSet<String>> {
    OVERLAY_CAPTURE_ATTEMPTS.get_or_init(|| Mutex::new(HashSet::new()))
}

fn mark_overlay_capture_attempted(game_id: &str) {
    if let Ok(mut attempts) = overlay_capture_attempts().lock() {
        attempts.insert(game_id.to_string());
    }
}

fn overlay_capture_was_attempted(game_id: &str) -> bool {
    overlay_capture_attempts()
        .lock()
        .map(|attempts| attempts.contains(game_id))
        .unwrap_or(false)
}

fn prune_overlay_capture_attempts(running_ids: &[String]) {
    if let Ok(mut attempts) = overlay_capture_attempts().lock() {
        attempts.retain(|game_id| running_ids.iter().any(|running| running == game_id));
    }
}

fn discard_temporary_overlay_capture(mut capture: ActiveCapture) {
    capture.hardware_sampler.stop_and_join();
    for path in [&capture.csv_path, &capture.hardware_csv_path, &capture.diagnostics_path] {
        let _ = fs::remove_file(path);
    }
    fps_log!("overlay.temporary", "Mesure temporaire supprimée game={:?} id={}", capture.active.game_name, capture.active.id);
}

fn collect_system_info() -> FpsBenchmarkSystemInfo {
    let system = System::new_all();
    let cpu_name = system.cpus().first()
        .map(|cpu| cpu.brand().trim().to_string())
        .filter(|value| !value.is_empty());
    let mut info = FpsBenchmarkSystemInfo {
        os_name: System::long_os_version(),
        os_version: System::os_version(),
        os_build: System::kernel_version(),
        cpu_name,
        total_ram_bytes: Some(system.total_memory()),
        ..FpsBenchmarkSystemInfo::default()
    };

    #[cfg(target_os = "windows")]
    enrich_windows_system_info(&mut info);

    info
}

#[cfg(target_os = "windows")]
fn enrich_windows_system_info(info: &mut FpsBenchmarkSystemInfo) {
    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object {
    [pscustomobject]@{
        name = [string]$_.Name
        driver_version = [string]$_.DriverVersion
    }
})
$board = Get-CimInstance Win32_BaseBoard | Select-Object -First 1
$os = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1
$battery = Get-CimInstance Win32_Battery | Select-Object -First 1
$resolution = $null
try {
    Add-Type -AssemblyName System.Windows.Forms
    $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $resolution = "$($bounds.Width)x$($bounds.Height)"
} catch {}
[pscustomobject]@{
    gpus = $gpus
    motherboard = if ($board) { "$($board.Manufacturer) $($board.Product)".Trim() } else { $null }
    os_name = if ($os) { [string]$os.Caption } else { $null }
    os_version = if ($os) { [string]$os.Version } else { $null }
    os_build = if ($os) { [string]$os.BuildNumber } else { $null }
    resolution = $resolution
    battery_percentage = if ($battery -and $null -ne $battery.EstimatedChargeRemaining) { [int]$battery.EstimatedChargeRemaining } else { $null }
} | ConvertTo-Json -Compress -Depth 4
"#;
    let output = quiet_command(Path::new("powershell.exe"))
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ])
        .output();

    let Ok(output) = output else { return; };
    if !output.status.success() {
        return;
    }
    let raw = decode_presentmon_output(&output.stdout);
    let Ok(value) = serde_json::from_str::<Value>(raw.trim()) else { return; };

    let string_value = |key: &str| {
        value.get(key)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
    };
    info.os_name = string_value("os_name").or_else(|| info.os_name.clone());
    info.os_version = string_value("os_version").or_else(|| info.os_version.clone());
    info.os_build = string_value("os_build").or_else(|| info.os_build.clone());
    info.motherboard = string_value("motherboard");
    info.resolution = string_value("resolution");
    info.battery_percentage = value.get("battery_percentage")
        .and_then(Value::as_u64)
        .and_then(|value| u8::try_from(value).ok());

    info.gpus = value.get("gpus")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|gpu| FpsBenchmarkGpuInfo {
            name: gpu.get("name").and_then(Value::as_str)
                .map(str::trim).filter(|value| !value.is_empty()).map(str::to_string),
            driver_version: gpu.get("driver_version").and_then(Value::as_str)
                .map(str::trim).filter(|value| !value.is_empty()).map(str::to_string),
        })
        .filter(|gpu| gpu.name.is_some())
        .collect();
}

fn active_slot() -> &'static Mutex<Option<ActiveCapture>> {
    ACTIVE.get_or_init(|| Mutex::new(None))
}

/// Returns whether a PresentMon FPS capture/benchmark is currently running.
/// This deliberately avoids refreshing or parsing telemetry from the watcher thread.
pub fn has_active_capture() -> bool {
    active_slot()
        .lock()
        .map(|slot| slot.is_some())
        .unwrap_or(false)
}


fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

fn new_id() -> String {
    format!("fps-{}-{}", now_ms(), std::process::id())
}

fn is_presentmon_recording_notice(line: &str) -> bool {
    matches!(
        line.trim().to_ascii_lowercase().as_str(),
        "started recording." | "stopped recording."
    )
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
                    if !is_presentmon_recording_notice(line) {
                        fps_log!("presentmon.output", "{line}");
                    }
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
        if !is_presentmon_recording_notice(line) {
            fps_log!("presentmon.live", "{line}");
        }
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

#[cfg(target_os = "macos")]
pub fn load_recording_config(_app: &AppHandle) -> FpsRecordingConfig {
    FpsRecordingConfig::default()
}

#[cfg(not(target_os = "macos"))]
pub fn load_recording_config(app: &AppHandle) -> FpsRecordingConfig {
    read_config(app).recording
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub fn get_fps_recording_config(_app: AppHandle) -> FpsRecordingConfig {
    FpsRecordingConfig::default()
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn get_fps_recording_config(app: AppHandle) -> FpsRecordingConfig {
    read_config(&app).recording
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub fn save_fps_recording_config(
    _app: AppHandle,
    _config: FpsRecordingConfig,
) -> Result<FpsRecordingConfig, String> {
    Err("Le benchmark FPS est temporairement désactivé sur macOS.".to_string())
}

#[cfg(not(target_os = "macos"))]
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
    next.preset_name = next.preset_name.trim().chars().take(48).collect();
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

fn raw_csv_path_for_record(app: &AppHandle, record_id: &str) -> Result<PathBuf, String> {
    if record_id.is_empty() || !record_id.chars().all(|character| {
        character.is_ascii_alphanumeric() || character == '-' || character == '_'
    }) {
        return Err("Identifiant de capture invalide.".to_string());
    }
    Ok(data_dir(app)?.join("raw").join(format!("{record_id}.csv")))
}

fn raw_hardware_csv_path_for_record(app: &AppHandle, record_id: &str) -> Result<PathBuf, String> {
    let raw_path = raw_csv_path_for_record(app, record_id)?;
    Ok(raw_path.with_file_name(format!("{record_id}_hardware.csv")))
}

fn append_record(app: &AppHandle, record: FpsBenchmarkRecord) -> Result<(), String> {
    let mut history = read_history(app)?;
    history.records.push(record);
    let mut removed_ids = Vec::new();
    if history.records.len() > MAX_HISTORY_RECORDS {
        let remove = history.records.len() - MAX_HISTORY_RECORDS;
        removed_ids.extend(history.records.drain(0..remove).map(|record| record.id));
    }
    write_history(app, &history)?;
    for record_id in removed_ids {
        if let Ok(path) = raw_csv_path_for_record(app, &record_id) {
            let _ = fs::remove_file(path);
        }
        if let Ok(path) = raw_hardware_csv_path_for_record(app, &record_id) {
            let _ = fs::remove_file(path);
        }
    }
    Ok(())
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

fn live_current_fps(frame_times_ms: &[f64]) -> Option<f64> {
    frame_times_ms.last().copied()
        .filter(|frame_time| frame_time.is_finite() && *frame_time > 0.0)
        .map(|frame_time| 1_000.0 / frame_time)
}

#[cfg(target_os = "windows")]
fn refresh_live_metrics(capture: &mut ActiveCapture) {
    // Prefer the small tail for normal polling. If the file is temporarily
    // truncated mid-write or its tail cannot be decoded, retry against the
    // complete byte stream before giving up on live metrics.
    let parsed = read_presentmon_csv_tail(&capture.csv_path, 8 * 1024 * 1024)
        .and_then(|csv| parse_presentmon_csv(&csv));

    let (frames, _source) = match parsed {
        Ok(parsed) => parsed,
        Err(tail_error) => match fs::read(&capture.csv_path) {
            Ok(bytes) => {
                let full_csv = decode_presentmon_output(&bytes);
                match parse_presentmon_csv(&full_csv) {
                    Ok(parsed) => {
                        fps_log!("live.metrics", "Lecture complète de secours utilisée après erreur du tail CSV: {tail_error}");
                        parsed
                    }
                    Err(full_error) => {
                        let now = now_ms();
                        if now.saturating_sub(capture.last_live_metrics_diagnostic_ms) >= 5_000 {
                            fps_log!("live.metrics", "CSV PresentMon pas encore exploitable: tail={tail_error}; lecture complète={full_error}");
                            capture.last_live_metrics_diagnostic_ms = now;
                        }
                        return;
                    }
                }
            }
            Err(full_error) => {
                let now = now_ms();
                if now.saturating_sub(capture.last_live_metrics_diagnostic_ms) >= 5_000 {
                    fps_log!("live.metrics", "Impossible de lire le flux CSV PresentMon: tail={tail_error}; lecture complète={full_error}");
                    capture.last_live_metrics_diagnostic_ms = now;
                }
                return;
            }
        },
    };

    // Publish provisional metrics from the first valid frame intervals.
    if frames.is_empty() {
        return;
    }
    capture.active.live_current_fps = live_current_fps(&frames);
    if let Ok(metrics) = calculate_metrics(&frames) {
        capture.active.live_sample_count = frames.len();
        capture.active.live_average_fps = Some(metrics.average_fps);
        capture.active.live_one_percent_low_fps = Some(metrics.one_percent_low_fps);
        capture.active.live_one_tenth_percent_low_fps = metrics.one_tenth_percent_low_fps;
        capture.active.live_min_fps = Some(metrics.min_fps);
        capture.active.live_max_fps = Some(metrics.max_fps);
        let (frame_times, bucket_durations) = downsample_frame_times(&frames, MAX_CHART_SAMPLES);
        capture.active.live_frame_times_ms = frame_times;
        capture.active.live_frame_time_bucket_durations_ms = bucket_durations;
    }
}

#[cfg(target_os = "windows")]
fn read_presentmon_csv_tail(path: &Path, max_tail_bytes: u64) -> Result<String, String> {
    let mut file = fs::File::open(path)
        .map_err(|error| format!("Ouverture du CSV PresentMon impossible : {error}"))?;
    let length = file.metadata().map_err(|error| error.to_string())?.len();
    if length == 0 {
        return Err("CSV PresentMon encore vide.".to_string());
    }

    let header_len = length.min(16 * 1024) as usize;
    let mut header_bytes = vec![0u8; header_len];
    file.read_exact(&mut header_bytes).map_err(|error| error.to_string())?;
    let header_text = decode_presentmon_output(&header_bytes);
    let header = header_text.lines().find(|line| !line.trim().is_empty())
        .ok_or("En-tête CSV PresentMon absent.")?
        .trim_start_matches('\u{feff}')
        .to_string();

    let mut start = length.saturating_sub(max_tail_bytes);
    if start % 2 == 1 {
        start += 1;
    }
    file.seek(SeekFrom::Start(start)).map_err(|error| error.to_string())?;
    let mut tail_bytes = Vec::new();
    file.read_to_end(&mut tail_bytes).map_err(|error| error.to_string())?;
    let tail_text = decode_presentmon_output(&tail_bytes);
    let mut lines = tail_text.lines();
    let _first_line_may_be_partial_or_the_header = lines.next();
    let mut snapshot = String::with_capacity(header.len() + tail_text.len() + 2);
    snapshot.push_str(&header);
    snapshot.push('\n');
    for line in lines {
        if !line.trim().is_empty() {
            snapshot.push_str(line);
            snapshot.push('\n');
        }
    }
    Ok(snapshot)
}


#[cfg(target_os = "windows")]
fn spawn_capture(
    app: &AppHandle,
    game: &crate::models::Game,
    process: &FpsBenchmarkProcess,
    phase: String,
    comparison_id: String,
    preset_name: String,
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
    let session_name = format!("KamiFPS-{}-{}", now_ms(), process.pid);
    fps_log!("capture.helper",
        "Demande du Helper élevé: executable={} session={} game_pid={} csv={}",
        executable.display(), session_name, process.pid, csv_path.display());
    let helper_stream = match start_elevated_presentmon_helper(
        &executable, process.pid, &csv_path, &diagnostics_path,
        &session_name, duration_secs, warmup_secs,
    ) {
        Ok(stream) => stream,
        Err(error) => {
            fps_log!("capture.helper", "Démarrage Helper FPS impossible: {error}");
            let _ = fs::remove_file(&csv_path);
            let _ = fs::remove_file(&diagnostics_path);
            return Err(error);
        }
    };
    log_capture_file_state(&csv_path, &diagnostics_path, "Helper administrateur prêt");
    log_diagnostics_file(&diagnostics_path, "Helper administrateur prêt");
    let active = FpsBenchmarkActive {
        id: capture_id.clone(),
        comparison_id,
        game_id: game.id.clone(),
        game_name: game.name.clone(),
        preset_name: preset_name.trim().chars().take(48).collect(),
        phase,
        process_id: process.pid,
        process_name: process.name.clone(),
        system_info: collect_system_info(),
        live_hardware_telemetry: None,
        started_at_ms: now_ms(),
        duration_secs,
        warmup_secs,
        live_sample_count: 0,
        live_current_fps: None,
        live_average_fps: None,
        live_one_percent_low_fps: None,
        live_one_tenth_percent_low_fps: None,
        live_min_fps: None,
        live_max_fps: None,
        live_frame_times_ms: Vec::new(),
        live_frame_time_bucket_durations_ms: Vec::new(),
    };
    fps_log!(
        "capture.spawn",
        "Capture active id={} game={:?} game_id={} pid={} process={:?} helper=admin session={} csv={}",
        active.id, active.game_name, active.game_id, active.process_id, active.process_name,
        session_name, csv_path.display()
    );
    let hardware_csv_path = output_dir.join(format!("{capture_id}_hardware.csv"));
    let hardware_sampler = crate::fps_hardware::start_hardware_sampler(hardware_csv_path.clone());
    *slot = Some(ActiveCapture {
        active: active.clone(),
        helper_stream,
        helper_buffer: String::new(),
        helper_exit_code: None,
        helper_error: None,
        helper_disconnected: false,
        helper_disconnected_since: None,
        helper_stop_requested: false,
        csv_path,
        hardware_csv_path,
        hardware_sampler,
        diagnostics_path,
        executable_path: executable.clone(),
        session_name,
        diagnostics_chars_logged: 0,
        last_live_metrics_diagnostic_ms: 0,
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
    preset_name: Option<String>,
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
        spawn_capture(
            &app, &game, &process, phase, comparison_id,
            preset_name.unwrap_or_default(), duration_secs, warmup_secs
        )
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, game_id, process_id, phase, comparison_id, preset_name, duration_secs, warmup_secs);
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
    let active = spawn_capture(
        app,
        &game,
        &process,
        "session".to_string(),
        new_id(),
        config.preset_name.clone(),
        0,
        0,
    )?;
    mark_overlay_capture_attempted(&config.game_id);
    Ok(active)
}

#[cfg(target_os = "windows")]
async fn start_overlay_session(app: &AppHandle, game_id: &str) -> Result<FpsBenchmarkActive, String> {
    let (game, processes) = matching_processes_for_game(app, game_id).await?;
    let expected_exe = game.exe_path.as_deref().map(normalize_path);
    let process = expected_exe
        .as_ref()
        .and_then(|expected| processes.iter().find(|process| {
            process.executable_path.as_deref().map(normalize_path).as_ref() == Some(expected)
        }).cloned())
        .or_else(|| processes.into_iter().next())
        .ok_or_else(|| "Le jeu est lancé, mais aucun processus de rendu correspondant n'a été détecté.".to_string())?;

    let active = spawn_capture(
        app,
        &game,
        &process,
        "overlay".to_string(),
        new_id(),
        "Mesure temporaire".to_string(),
        0,
        0,
    )?;
    mark_overlay_capture_attempted(game_id);
    fps_log!("overlay.temporary", "Mesure temporaire démarrée game={:?} game_id={} pid={}", active.game_name, active.game_id, active.process_id);
    Ok(active)
}

#[cfg(target_os = "windows")]
#[derive(Debug, Serialize, Deserialize)]
struct FpsCaptureHelperConfig {
    port: u16,
    token: String,
    executable_path: String,
    process_id: u32,
    csv_path: String,
    diagnostics_path: String,
    session_name: String,
    duration_secs: u32,
    warmup_secs: u32,
}

#[cfg(target_os = "windows")]
fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut encoded = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        encoded.push(HEX[(byte >> 4) as usize] as char);
        encoded.push(HEX[(byte & 0x0f) as usize] as char);
    }
    encoded
}

#[cfg(target_os = "windows")]
fn hex_decode(value: &str) -> Result<Vec<u8>, String> {
    if value.len() % 2 != 0 {
        return Err("Configuration helper hexadécimale invalide.".to_string());
    }
    let mut bytes = Vec::with_capacity(value.len() / 2);
    for pair in value.as_bytes().chunks_exact(2) {
        let digit = |byte: u8| -> Option<u8> {
            match byte {
                b'0'..=b'9' => Some(byte - b'0'),
                b'a'..=b'f' => Some(byte - b'a' + 10),
                b'A'..=b'F' => Some(byte - b'A' + 10),
                _ => None,
            }
        };
        let high = digit(pair[0]).ok_or("Configuration helper hexadécimale invalide.")?;
        let low = digit(pair[1]).ok_or("Configuration helper hexadécimale invalide.")?;
        bytes.push((high << 4) | low);
    }
    Ok(bytes)
}

#[cfg(target_os = "windows")]
fn powershell_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

#[cfg(target_os = "windows")]
#[link(name = "bcrypt")]
extern "system" {
    fn BCryptGenRandom(
        algorithm: *mut std::ffi::c_void,
        buffer: *mut u8,
        buffer_length: u32,
        flags: u32,
    ) -> i32;
}

#[cfg(target_os = "windows")]
fn secure_helper_token() -> Result<String, String> {
    const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 0x0000_0002;
    let mut random = [0u8; 32];
    let status = unsafe {
        BCryptGenRandom(
            std::ptr::null_mut(),
            random.as_mut_ptr(),
            random.len() as u32,
            BCRYPT_USE_SYSTEM_PREFERRED_RNG,
        )
    };
    if status < 0 {
        return Err(format!(
            "BCryptGenRandom a échoué (NTSTATUS 0x{:08X}).",
            status as u32
        ));
    }
    Ok(hex_encode(&random))
}

#[cfg(target_os = "windows")]
fn helper_send_line(stream: &mut TcpStream, line: &str) {
    let _ = stream.write_all(line.as_bytes());
    let _ = stream.write_all(b"\n");
    let _ = stream.flush();
}

#[cfg(target_os = "windows")]
struct PresentMonChildJob(*mut std::ffi::c_void);

#[cfg(target_os = "windows")]
impl Drop for PresentMonChildJob {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct JobObjectBasicLimitInformation {
    per_process_user_time_limit: i64,
    per_job_user_time_limit: i64,
    limit_flags: u32,
    minimum_working_set_size: usize,
    maximum_working_set_size: usize,
    active_process_limit: u32,
    affinity: usize,
    priority_class: u32,
    scheduling_class: u32,
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct JobObjectIoCounters {
    read_operation_count: u64,
    write_operation_count: u64,
    other_operation_count: u64,
    read_transfer_count: u64,
    write_transfer_count: u64,
    other_transfer_count: u64,
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct JobObjectExtendedLimitInformation {
    basic_limit_information: JobObjectBasicLimitInformation,
    io_info: JobObjectIoCounters,
    process_memory_limit: usize,
    job_memory_limit: usize,
    peak_process_memory_used: usize,
    peak_job_memory_used: usize,
}

#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
extern "system" {
    fn CreateJobObjectW(
        job_attributes: *const std::ffi::c_void,
        name: *const u16,
    ) -> *mut std::ffi::c_void;
    fn SetInformationJobObject(
        job: *mut std::ffi::c_void,
        information_class: i32,
        information: *const std::ffi::c_void,
        information_length: u32,
    ) -> i32;
    fn AssignProcessToJobObject(
        job: *mut std::ffi::c_void,
        process: *mut std::ffi::c_void,
    ) -> i32;
    fn CloseHandle(handle: *mut std::ffi::c_void) -> i32;
}

#[cfg(target_os = "windows")]
fn attach_presentmon_child_job(child: &Child) -> Result<PresentMonChildJob, String> {
    use std::os::windows::io::AsRawHandle;

    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;
    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS: i32 = 9;

    let job = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
    if job.is_null() {
        return Err(format!("CreateJobObjectW a échoué : {}", std::io::Error::last_os_error()));
    }

    let information = JobObjectExtendedLimitInformation {
        basic_limit_information: JobObjectBasicLimitInformation {
            per_process_user_time_limit: 0,
            per_job_user_time_limit: 0,
            limit_flags: JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            minimum_working_set_size: 0,
            maximum_working_set_size: 0,
            active_process_limit: 0,
            affinity: 0,
            priority_class: 0,
            scheduling_class: 0,
        },
        io_info: JobObjectIoCounters {
            read_operation_count: 0,
            write_operation_count: 0,
            other_operation_count: 0,
            read_transfer_count: 0,
            write_transfer_count: 0,
            other_transfer_count: 0,
        },
        process_memory_limit: 0,
        job_memory_limit: 0,
        peak_process_memory_used: 0,
        peak_job_memory_used: 0,
    };

    let information_size = u32::try_from(std::mem::size_of::<JobObjectExtendedLimitInformation>())
        .map_err(|error| format!("Taille Job Object invalide : {error}"))?;
    let configured = unsafe {
        SetInformationJobObject(
            job,
            JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
            &information as *const _ as *const std::ffi::c_void,
            information_size,
        )
    };
    if configured == 0 {
        let error = std::io::Error::last_os_error();
        unsafe { let _ = CloseHandle(job); }
        return Err(format!("Configuration du Job Object impossible : {error}"));
    }

    let assigned = unsafe {
        AssignProcessToJobObject(job, child.as_raw_handle() as *mut std::ffi::c_void)
    };
    if assigned == 0 {
        let error = std::io::Error::last_os_error();
        unsafe { let _ = CloseHandle(job); }
        return Err(format!("Association de PresentMon au Job Object impossible : {error}"));
    }

    Ok(PresentMonChildJob(job))
}

#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
extern "system" {
    fn FreeConsole() -> i32;
    fn AttachConsole(process_id: u32) -> i32;
    fn GetConsoleWindow() -> *mut std::ffi::c_void;
}

#[cfg(target_os = "windows")]
#[link(name = "user32")]
extern "system" {
    fn PostMessageW(window: *mut std::ffi::c_void, message: u32, w_param: usize, l_param: isize) -> i32;
}

#[cfg(target_os = "windows")]
fn helper_request_presentmon_console_close(process_id: u32) -> Result<(), String> {
    // Attach to the exact child console and close it through the Windows
    // console host. PresentMon receives CTRL_CLOSE_EVENT and can flush its CSV.
    unsafe { let _ = FreeConsole(); }
    if unsafe { AttachConsole(process_id) } == 0 {
        return Err(format!("AttachConsole({process_id}) a échoué : {}", std::io::Error::last_os_error()));
    }
    let window = unsafe { GetConsoleWindow() };
    if window.is_null() {
        let error = std::io::Error::last_os_error();
        unsafe { let _ = FreeConsole(); }
        return Err(format!("GetConsoleWindow a échoué : {error}"));
    }
    let posted = unsafe { PostMessageW(window, 0x0010, 0, 0) };
    let post_error = if posted == 0 { Some(std::io::Error::last_os_error()) } else { None };
    unsafe { let _ = FreeConsole(); }
    match post_error {
        Some(error) => Err(format!("PostMessage(WM_CLOSE) a échoué : {error}")),
        None => Ok(()),
    }
}

#[cfg(target_os = "windows")]
fn helper_stop_presentmon(
    child: &mut Child,
    executable: &Path,
    session_name: &str,
) -> Result<std::process::ExitStatus, String> {
    match child.try_wait() {
        Ok(Some(status)) => return Ok(status),
        Ok(None) => {}
        Err(error) => return Err(format!("Vérification du processus PresentMon impossible : {error}")),
    }
    match helper_request_presentmon_console_close(child.id()) {
        Ok(()) => fps_log!("helper.stop", "WM_CLOSE envoyé à PresentMon PID={} session={}", child.id(), session_name),
        Err(error) => fps_log!("helper.stop", "WM_CLOSE impossible PID={}: {error}; tentative ETW", child.id()),
    }
    for _ in 0..70 {
        match child.try_wait() {
            Ok(Some(status)) => return Ok(status),
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(error) => return Err(format!("Attente de fermeture PresentMon impossible : {error}")),
        }
    }
    let stop = quiet_command(executable)
        .args(["--session_name", session_name, "--terminate_existing_session"])
        .output()
        .map_err(|error| format!("Impossible de demander l'arrêt ETW de PresentMon : {error}"))?;
    fps_log!("helper.stop", "Fallback ETW session={} exit={:?} success={} stdout={:?} stderr={:?}",
        session_name, stop.status.code(), stop.status.success(),
        decode_presentmon_output(&stop.stdout), decode_presentmon_output(&stop.stderr));
    for _ in 0..30 {
        match child.try_wait() {
            Ok(Some(status)) => return Ok(status),
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(error) => return Err(format!("Attente après arrêt ETW impossible : {error}")),
        }
    }
    fps_log!("helper.stop", "Arrêt de dernier recours du seul enfant PresentMon PID={}", child.id());
    child.kill().map_err(|error| format!("Arrêt de dernier recours de PresentMon impossible : {error}"))?;
    child.wait().map_err(|error| format!("Attente après arrêt de PresentMon impossible : {error}"))
}

#[cfg(target_os = "windows")]
fn join_presentmon_csv_writer(
    writer: std::thread::JoinHandle<std::io::Result<()>>,
) -> Result<(), String> {
    match writer.join() {
        Ok(Ok(())) => Ok(()),
        Ok(Err(error)) => Err(format!("Écriture du flux CSV PresentMon impossible : {error}")),
        Err(_) => Err("Le thread de copie du flux CSV PresentMon s'est arrêté anormalement.".to_string()),
    }
}

#[cfg(target_os = "windows")]
fn run_fps_capture_helper_inner(encoded_config: &str) -> Result<i32, String> {
    let config_bytes = hex_decode(encoded_config)?;
    let config: FpsCaptureHelperConfig = serde_json::from_slice(&config_bytes)
        .map_err(|error| format!("Configuration du helper FPS invalide : {error}"))?;
    let address = SocketAddrV4::new(Ipv4Addr::LOCALHOST, config.port);
    let mut stream = TcpStream::connect_timeout(
        &std::net::SocketAddr::V4(address),
        Duration::from_secs(10),
    ).map_err(|error| format!("Connexion IPC au launcher impossible : {error}"))?;
    stream.set_nodelay(true).map_err(|error| error.to_string())?;
    stream.set_read_timeout(Some(Duration::from_secs(20))).map_err(|error| error.to_string())?;
    helper_send_line(&mut stream, &format!("HELLO|{}", config.token));

    fn read_protocol_line(stream: &mut TcpStream) -> Result<String, String> {
        let mut bytes = Vec::new();
        loop {
            let mut byte = [0u8; 1];
            let count = stream.read(&mut byte)
                .map_err(|error| format!("Réponse IPC du launcher impossible : {error}"))?;
            if count == 0 {
                return Err("Le launcher a fermé le canal IPC pendant le démarrage du helper.".to_string());
            }
            if byte[0] == b'\n' {
                break;
            }
            if byte[0] != b'\r' {
                bytes.push(byte[0]);
            }
            if bytes.len() > 1024 {
                return Err("Commande IPC de démarrage trop volumineuse.".to_string());
            }
        }
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }
    if read_protocol_line(&mut stream)? != "GO" {
        return Err("Le launcher a refusé la connexion IPC du helper FPS.".to_string());
    }

    let executable = PathBuf::from(&config.executable_path);
    let diagnostics_path = PathBuf::from(&config.diagnostics_path);
    let csv_path = PathBuf::from(&config.csv_path);
    if !executable.is_file() {
        let message = format!("Exécutable PresentMon introuvable : {}", executable.display());
        helper_send_line(&mut stream, &format!("ERROR|{}", hex_encode(message.as_bytes())));
        return Ok(2);
    }

    let diagnostics_file = fs::File::create(&diagnostics_path)
        .map_err(|error| format!("Création du journal PresentMon impossible : {error}"))?;
    let csv_output_file = fs::File::create(&csv_path)
        .map_err(|error| format!("Création du flux CSV PresentMon impossible : {error}"))?;
    let mut command = Command::new(&executable);
    command.args([
        "--process_id".to_string(), config.process_id.to_string(),
        "--output_stdout".to_string(),
        "--session_name".to_string(), config.session_name.clone(),
        "--stop_existing_session".to_string(),
    ]);
    if config.duration_secs > 0 {
        command.args(["--timed".to_string(), config.duration_secs.to_string()]);
        command.arg("--terminate_after_timed");
    }
    if config.warmup_secs > 0 {
        command.args(["--delay".to_string(), config.warmup_secs.to_string()]);
    }
    command.args([
        "--terminate_on_proc_exit".to_string(),
        "--no_console_stats".to_string(),
        "--exclude_dropped".to_string(),
        "--track_pc_latency".to_string(),
        "--track_hw_measurements".to_string(),
        "--track_frame_type".to_string(),
        "--track_app_timing".to_string(),
        "--track_gpu_video".to_string(),
        "--track_hybrid_present".to_string(),
        "--write_display_metadata".to_string(),
    ]);
    // PresentMon flushes stdout after each CSV row. Stream it into the shared
    // capture file so the UI can read fresh frame intervals while the game runs.
    command.stdout(Stdio::piped()).stderr(Stdio::from(diagnostics_file));

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            let message = format!("Démarrage de PresentMon élevé impossible : {error}");
            helper_send_line(&mut stream, &format!("ERROR|{}", hex_encode(message.as_bytes())));
            return Ok(2);
        }
    };
    let mut presentmon_stdout = child.stdout.take()
        .ok_or_else(|| "Le flux CSV stdout de PresentMon est indisponible.".to_string())?;
    let csv_writer = std::thread::spawn(move || -> std::io::Result<()> {
        let mut output = csv_output_file;
        let mut buffer = [0u8; 64 * 1024];
        loop {
            let count = presentmon_stdout.read(&mut buffer)?;
            if count == 0 {
                break;
            }
            output.write_all(&buffer[..count])?;
            output.flush()?;
        }
        Ok(())
    });

    // A closed Job Object terminates its assigned PresentMon process. This
    // mirrors CapFrameX's KILL_ON_JOB_CLOSE protection against orphan captures.
    let _presentmon_job = match attach_presentmon_child_job(&child) {
        Ok(job) => {
            fps_log!("helper.job", "PresentMon PID={} associé au Job Object de sécurité", child.id());
            Some(job)
        }
        Err(error) => {
            fps_log!("helper.job", "Job Object indisponible; le canal IPC reste le mécanisme de nettoyage : {error}");
            None
        }
    };

    // PresentMon exits within milliseconds when ETW access is denied. Like
    // CapFrameX, require it to survive a short settle window before reporting ready.
    for _ in 0..20 {
        match child.try_wait() {
            Ok(Some(status)) => {
                let _ = join_presentmon_csv_writer(csv_writer);
                let details = fs::read(&diagnostics_path)
                    .map(|bytes| decode_presentmon_output(&bytes))
                    .unwrap_or_default();
                let message = format!(
                    "PresentMon a quitté pendant son démarrage (code {:?}). {}",
                    status.code(),
                    details.trim()
                );
                helper_send_line(&mut stream, &format!("ERROR|{}", hex_encode(message.as_bytes())));
                return Ok(status.code().unwrap_or(2));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = join_presentmon_csv_writer(csv_writer);
                let message = format!("Surveillance du démarrage PresentMon impossible : {error}");
                helper_send_line(&mut stream, &format!("ERROR|{}", hex_encode(message.as_bytes())));
                return Ok(2);
            }
        }
    }

    helper_send_line(&mut stream, &format!("READY|{}", child.id()));
    stream.set_nonblocking(true).map_err(|error| error.to_string())?;
    let mut command_buffer = Vec::new();
    let mut stop_requested = false;

    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                if let Err(error) = join_presentmon_csv_writer(csv_writer) {
                    helper_send_line(&mut stream, &format!("ERROR|{}", hex_encode(error.as_bytes())));
                    return Err(error);
                }
                helper_send_line(&mut stream, &format!("EXIT|{}", status.code().unwrap_or(-1)));
                return Ok(status.code().unwrap_or(0));
            }
            Ok(None) => {}
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = join_presentmon_csv_writer(csv_writer);
                helper_send_line(&mut stream, &format!("ERROR|{}", hex_encode(
                    format!("Surveillance PresentMon impossible : {error}").as_bytes()
                )));
                return Err(error.to_string());
            }
        }

        let mut incoming = [0u8; 512];
        match stream.read(&mut incoming) {
            Ok(0) => {
                // Launcher disappeared: do not leave ETW recording in the background.
                stop_requested = true;
            }
            Ok(count) => {
                command_buffer.extend_from_slice(&incoming[..count]);
                if command_buffer.len() > 4096 {
                    fps_log!("helper.ipc", "Buffer de commande IPC trop volumineux; arrêt de sécurité.");
                    stop_requested = true;
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {}
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => {}
            Err(error) => {
                fps_log!("helper.ipc", "Lecture IPC interrompue, arrêt de sécurité : {error}");
                stop_requested = true;
            }
        }

        while let Some(newline) = command_buffer.iter().position(|byte| *byte == b'\n') {
            let command = String::from_utf8_lossy(&command_buffer[..newline]).into_owned();
            command_buffer.drain(..=newline);
            if command.trim().eq_ignore_ascii_case("STOP") {
                stop_requested = true;
            }
        }

        if stop_requested {
            let status = match helper_stop_presentmon(
                &mut child,
                &executable,
                &config.session_name,
            ) {
                Ok(status) => status,
                Err(error) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    let _ = join_presentmon_csv_writer(csv_writer);
                    return Err(error);
                }
            };
            if let Err(error) = join_presentmon_csv_writer(csv_writer) {
                helper_send_line(&mut stream, &format!("ERROR|{}", hex_encode(error.as_bytes())));
                return Err(error);
            }
            helper_send_line(&mut stream, &format!("EXIT|{}", status.code().unwrap_or(-1)));
            return Ok(status.code().unwrap_or(0));
        }

        // Avoid busy-spinning while the parent is idle; check the elevated child
        // frequently enough to report natural PresentMon exits promptly.
        std::thread::sleep(Duration::from_millis(100));
    }
}

#[cfg(target_os = "windows")]
pub fn run_fps_capture_helper(encoded_config: &str) -> i32 {
    match run_fps_capture_helper_inner(encoded_config) {
        Ok(code) => code,
        Err(error) => {
            eprintln!("[KAMI-FPS-HELPER] {error}");
            2
        }
    }
}

#[cfg(target_os = "windows")]
fn start_elevated_presentmon_helper(
    executable: &Path,
    process_id: u32,
    csv_path: &Path,
    diagnostics_path: &Path,
    session_name: &str,
    duration_secs: u32,
    warmup_secs: u32,
) -> Result<TcpStream, String> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .map_err(|error| format!("Création du canal IPC FPS impossible : {error}"))?;
    listener.set_nonblocking(true)
        .map_err(|error| format!("Configuration du canal IPC FPS impossible : {error}"))?;
    let port = listener.local_addr()
        .map_err(|error| error.to_string())?
        .port();

    let token = secure_helper_token()?;
    let config = FpsCaptureHelperConfig {
        port,
        token: token.clone(),
        executable_path: executable.to_string_lossy().to_string(),
        process_id,
        csv_path: csv_path.to_string_lossy().to_string(),
        diagnostics_path: diagnostics_path.to_string_lossy().to_string(),
        session_name: session_name.to_string(),
        duration_secs,
        warmup_secs,
    };
    let config_bytes = serde_json::to_vec(&config)
        .map_err(|error| format!("Sérialisation de la configuration helper impossible : {error}"))?;
    let config_hex = hex_encode(&config_bytes);
    let current_exe = std::env::current_exe()
        .map_err(|error| format!("Chemin du launcher introuvable pour l'élévation : {error}"))?;
    let script = format!(
        "$ErrorActionPreference = 'Stop'; Start-Process -FilePath {} -ArgumentList @('--fps-capture-helper', {}) -Verb RunAs -WindowStyle Hidden",
        powershell_quote(&current_exe.to_string_lossy()),
        powershell_quote(&config_hex),
    );
    let launch = quiet_command(Path::new("powershell.exe"))
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script.as_str()])
        .output()
        .map_err(|error| format!("Impossible d'afficher la demande UAC pour PresentMon : {error}"))?;
    if !launch.status.success() {
        let details = format!(
            "{}{}",
            String::from_utf8_lossy(&launch.stdout),
            String::from_utf8_lossy(&launch.stderr)
        );
        return Err(format!(
            "Le lancement du helper administrateur a échoué. Vérifie que la demande UAC a été acceptée. {}",
            details.trim()
        ));
    }

    let mut stream = None;
    for _ in 0..300 {
        match listener.accept() {
            Ok((connection, _)) => {
                stream = Some(connection);
                break;
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(100));
            }
            Err(error) => {
                return Err(format!("Acceptation de la connexion helper impossible : {error}"));
            }
        }
    }
    let mut stream = stream.ok_or_else(|| {
        "Le helper FPS élevé ne s'est pas connecté. La demande UAC a peut-être été refusée ou annulée.".to_string()
    })?;

    // The listener is nonblocking so we can poll for an elevated helper while
    // the UAC prompt is open. On Windows, an accepted socket may retain that
    // mode; explicitly switch it back before doing the blocking HELLO/READY
    // handshake (the read timeout below is only effective in blocking mode).
    stream.set_nonblocking(false)
        .map_err(|error| format!("Configuration du canal IPC helper en mode bloquant impossible : {error}"))?;
    stream.set_read_timeout(Some(Duration::from_secs(8)))
        .map_err(|error| error.to_string())?;
    stream.set_write_timeout(Some(Duration::from_secs(8)))
        .map_err(|error| error.to_string())?;

    fn read_protocol_line(stream: &mut TcpStream) -> Result<String, String> {
        let mut bytes = Vec::new();
        loop {
            let mut byte = [0u8; 1];
            let count = stream.read(&mut byte)
                .map_err(|error| format!("Lecture du protocole helper impossible : {error}"))?;
            if count == 0 {
                return Err("Le helper FPS a fermé la connexion pendant le handshake.".to_string());
            }
            if byte[0] == b'\n' {
                break;
            }
            if byte[0] != b'\r' {
                bytes.push(byte[0]);
            }
            if bytes.len() > 32 * 1024 {
                return Err("Message de handshake helper trop volumineux.".to_string());
            }
        }
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }
    let hello = read_protocol_line(&mut stream)?;
    if hello != format!("HELLO|{token}") {
        return Err("Le jeton de sécurité IPC du helper FPS ne correspond pas.".to_string());
    }
    stream.write_all(b"GO\n").map_err(|error| error.to_string())?;
    let ready = read_protocol_line(&mut stream)?;

    if let Some(encoded_error) = ready.strip_prefix("ERROR|") {
        let details = hex_decode(encoded_error)
            .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
            .unwrap_or_else(|_| "Diagnostic helper illisible.".to_string());
        return Err(details);
    }
    if !ready.starts_with("READY|") {
        return Err(format!("Réponse de démarrage helper inattendue : {ready}"));
    }

    stream.set_nonblocking(true).map_err(|error| error.to_string())?;
    fps_log!("capture.helper", "Helper FPS administrateur prêt: {ready}, session={session_name}");
    Ok(stream)
}

#[cfg(target_os = "windows")]
fn poll_helper_messages(capture: &mut ActiveCapture) {
    let mut bytes = [0u8; 4096];
    loop {
        match capture.helper_stream.read(&mut bytes) {
            Ok(0) => {
                capture.helper_disconnected = true;
                capture.helper_disconnected_since.get_or_insert_with(Instant::now);
                break;
            }
            Ok(count) => {
                capture.helper_buffer.push_str(&String::from_utf8_lossy(&bytes[..count]));
            }
            Err(error) if matches!(
                error.kind(),
                std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut | std::io::ErrorKind::Interrupted
            ) => break,
            Err(error) => {
                fps_log!("capture.helper", "Lecture du canal helper impossible : {error}");
                capture.helper_disconnected = true;
                capture.helper_disconnected_since.get_or_insert_with(Instant::now);
                break;
            }
        }
    }

    while let Some(newline) = capture.helper_buffer.find('\n') {
        let line = capture.helper_buffer[..newline].trim().to_string();
        capture.helper_buffer.drain(..=newline);
        if let Some(code) = line.strip_prefix("EXIT|").and_then(|value| value.parse::<i32>().ok()) {
            capture.helper_exit_code = Some(code);
            fps_log!("capture.helper", "Helper FPS terminé: exit={code}, session={}", capture.session_name);
        } else if let Some(encoded_error) = line.strip_prefix("ERROR|") {
            if let Ok(bytes) = hex_decode(encoded_error) {
                let message = String::from_utf8_lossy(&bytes).into_owned();
                fps_log!("capture.helper", "Erreur helper FPS: {message}");
                capture.helper_error = Some(message);
            }
        }
    }
}

#[cfg(target_os = "windows")]
fn stop_presentmon_process(capture: &mut ActiveCapture) -> Result<(), String> {
    poll_helper_messages(capture);
    if capture.helper_exit_code.is_some() {
        return Ok(());
    }
    if capture.helper_disconnected {
        return Err("La connexion au helper FPS élevé est perdue ; impossible de confirmer l'arrêt de PresentMon.".to_string());
    }

    if !capture.helper_stop_requested {
        capture.helper_stream.write_all(b"STOP\n")
            .map_err(|error| format!("Envoi de la commande d'arrêt au helper impossible : {error}"))?;
        capture.helper_stop_requested = true;
    }

    for _ in 0..120 {
        poll_helper_messages(capture);
        if capture.helper_exit_code.is_some() {
            return Ok(());
        }
        if capture.helper_disconnected {
            return Err("Le helper FPS s'est déconnecté avant de confirmer l'arrêt de PresentMon.".to_string());
        }
        std::thread::sleep(Duration::from_millis(100));
    }

    Err(format!(
        "Le helper FPS n'a pas confirmé l'arrêt de PresentMon après 12 secondes (session {}).",
        capture.session_name
    ))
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
            if let Err(error) = stop_presentmon_process(&mut capture) {
                if capture.helper_exit_code.is_none() {
                    fps_log!("stop.session", "Capture conservée active: {error}");
                    *active_slot().lock().map_err(|_| "État benchmark verrouillé")? = Some(capture);
                    return Err(error);
                }
                fps_log!("stop.session", "Le wrapper s'est terminé malgré l'avertissement: {error}");
            }
            let result = build_record(&capture.active, &capture.csv_path, &capture.hardware_csv_path, &mut capture.hardware_sampler);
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
                    "Capture trouvée: game={:?} game_id={} phase={} pid={} process={:?} session={} csv={} helper_exit={:?}",
                    active.active.game_name, active.active.game_id, active.active.phase,
                    active.active.process_id, active.active.process_name, active.session_name,
                    active.csv_path.display(), active.helper_exit_code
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

    log_capture_file_state(&capture.csv_path, &capture.diagnostics_path, "avant arrêt");
    log_diagnostics_file(&capture.diagnostics_path, "avant arrêt");

    if let Err(error) = stop_presentmon_process(&mut capture) {
        if capture.helper_exit_code.is_none() {
            fps_log!("stop.process", "Capture conservée active pour nouvel essai: {error}");
            if let Ok(mut slot) = active_slot().lock() {
                *slot = Some(capture);
            }
            return;
        }
        fps_log!("stop.process", "Le wrapper s'est terminé malgré l'avertissement: {error}");
    }

    if capture.active.phase == "overlay" {
        discard_temporary_overlay_capture(capture);
        fps_log!("stop.end", "Mesure temporaire terminée sans entrée dans l'historique capture_id={capture_id}");
        return;
    }

    if capture.active.phase == "session" {
        if let Err(error) = disarm_recording(app) {
            fps_log!("stop.config", "ERREUR désarmement: {error}");
            let _ = app.emit("fps-recording-error", error);
        }
    }

    log_capture_file_state(&capture.csv_path, &capture.diagnostics_path, "après arrêt processus");
    log_diagnostics_file(&capture.diagnostics_path, "après arrêt processus");

    match build_record(&capture.active, &capture.csv_path, &capture.hardware_csv_path, &mut capture.hardware_sampler) {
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
                    let _ = fs::remove_file(&capture.diagnostics_path);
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

#[cfg(target_os = "macos")]
pub fn watch_running_games(_app: &AppHandle, _running_ids: &[String], _running_pids: &[u32]) {
    // FPS capture and automatic recording are paused on macOS until a native implementation exists.
}

#[cfg(not(target_os = "macos"))]
pub fn watch_running_games(app: &AppHandle, running_ids: &[String], running_pids: &[u32]) {
    if let Err(error) = finalize_if_finished(app) {
        fps_log!("watch.finalize", "ERREUR finalisation automatique: {error}");
        let _ = app.emit("fps-recording-error", error);
    }

    let config = read_config(app).recording;
    let settings = crate::storage::load_settings(app);

    prune_overlay_capture_attempts(running_ids);
    let active_snapshot = active_slot()
        .lock()
        .ok()
        .and_then(|slot| slot.as_ref().map(|capture| capture.active.clone()));

    if config.armed && running_ids.iter().any(|id| id == &config.game_id) {
        mark_overlay_capture_attempted(&config.game_id);
    }
    if let Some(active) = active_snapshot.as_ref().filter(|active| active.phase == "session") {
        mark_overlay_capture_attempted(&active.game_id);
    }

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
                Some(capture) if capture.active.phase == "session" || capture.active.phase == "overlay" => {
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
                    let temporary_overlay_enabled = settings
                        .fps_overlay_game_overrides
                        .get(&capture.active.game_id)
                        .map(|preferences| preferences.fps_overlay_show_on_game_launch)
                        .unwrap_or(settings.fps_overlay_show_on_game_launch);
                    let should_override_temporary = capture.active.phase == "overlay"
                        && (config.armed || !temporary_overlay_enabled);
                    let should_stop = should_override_temporary
                        || update_game_presence(is_running, &mut capture.game_missing_since, Instant::now());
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
        if running_ids.is_empty() || has_active_capture() {
            return;
        }

        // Each game's launch overlay setting overrides the global default.
        // Games without an override continue to inherit Performance settings.
        #[cfg(target_os = "windows")]
        for game_id in running_ids {
            let temporary_overlay_enabled = settings
                .fps_overlay_game_overrides
                .get(game_id)
                .map(|preferences| preferences.fps_overlay_show_on_game_launch)
                .unwrap_or(settings.fps_overlay_show_on_game_launch);
            if !temporary_overlay_enabled || overlay_capture_was_attempted(game_id) {
                continue;
            }
            mark_overlay_capture_attempted(game_id);
            match tauri::async_runtime::block_on(start_overlay_session(app, game_id)) {
                Ok(_) => return,
                Err(error) => {
                    fps_log!("overlay.temporary", "Démarrage temporaire impossible game_id={game_id}: {error}");
                }
            }
        }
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
                // A full-session start is a one-shot operation. Do not retry on
                // every watcher tick after a failed PresentMon launch.
                if let Err(disarm_error) = disarm_recording(app) {
                    fps_log!(
                        "watch.auto_start",
                        "Échec du désarmement après erreur de démarrage ({error}): {disarm_error}"
                    );
                } else {
                    fps_log!(
                        "watch.auto_start",
                        "Tentative automatique consommée et désarmée après échec; nouvelle demande uniquement après réarmement manuel. Erreur: {error}"
                    );
                }
                let _ = app.emit("fps-recording-error", error);
            }
        }
    }
}

#[tauri::command]
pub fn cancel_fps_benchmark(app: AppHandle) -> Result<(), String> {
    let capture = active_slot().lock().map_err(|_| "État benchmark verrouillé")?.take();
    if let Some(mut capture) = capture {
        #[cfg(target_os = "windows")]
        if let Err(error) = stop_presentmon_process(&mut capture) {
            if capture.helper_exit_code.is_none() {
                *active_slot().lock().map_err(|_| "État benchmark verrouillé")? = Some(capture);
                return Err(error);
            }
            fps_log!("stop.cancel", "Le wrapper est terminé malgré l'avertissement: {error}");
        }
        capture.hardware_sampler.stop_and_join();
        let _ = fs::remove_file(capture.csv_path);
        let _ = fs::remove_file(capture.hardware_csv_path);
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
        let exit_code = match slot.as_mut() {
            Some(capture) => {
                poll_helper_messages(capture);
                if capture.helper_exit_code.is_none()
                    && capture.helper_disconnected_since.is_some_and(|since| since.elapsed() >= Duration::from_secs(5))
                {
                    capture.helper_exit_code = Some(-1);
                    capture.helper_error.get_or_insert_with(|| {
                        "Le Helper FPS a perdu sa connexion avant de confirmer l'arrêt de PresentMon.".to_string()
                    });
                }
                capture.helper_exit_code
            }
            None => None,
        };
        let Some(exit_code) = exit_code else { return Ok(()); };
        let mut capture = slot.take().expect("exit code checked above");
        drop(slot);

        let success = exit_code == 0;
        fps_log!(
            "finalize",
            "Helper PresentMon terminé: capture={} code={} success={} game={:?} pid={} phase={}",
            capture.active.id, exit_code, success,
            capture.active.game_name, capture.active.process_id, capture.active.phase
        );
        log_capture_file_state(&capture.csv_path, &capture.diagnostics_path, "finalize_if_finished après sortie du helper");
        log_diagnostics_file(&capture.diagnostics_path, "finalize_if_finished");

        // Overlay-only data is intentionally ephemeral, including on helper errors.
        if capture.active.phase == "overlay" {
            discard_temporary_overlay_capture(capture);
            return Ok(());
        }

        if !success {
            let mut details = fs::read(&capture.diagnostics_path)
                .map(|bytes| decode_presentmon_output(&bytes))
                .unwrap_or_default();
            if details.trim().is_empty() {
                details = capture.helper_error.clone().unwrap_or_default();
            }
            fps_log!("finalize", "PresentMon code non nul={exit_code}, diagnostic={details:?}");
            if capture.active.phase == "session" {
                let partial = if capture.csv_path.exists() {
                    match build_record(&capture.active, &capture.csv_path, &capture.hardware_csv_path, &mut capture.hardware_sampler) {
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
        let result = build_record(&capture.active, &capture.csv_path, &capture.hardware_csv_path, &mut capture.hardware_sampler);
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
            if let Err(error) = stop_presentmon_process(&mut capture) {
                fps_log!("stop.shutdown", "Arrêt PresentMon avec avertissement: {error}");
                if capture.helper_exit_code.is_none() {
                    fps_log!("stop.shutdown", "Le worker élevé peut s'arrêter seul lorsque le jeu se ferme.");
                    return;
                }
            }
            if capture.active.phase == "session" {
                if let Ok(record) = build_record(&capture.active, &capture.csv_path, &capture.hardware_csv_path, &mut capture.hardware_sampler) {
                    let _ = append_record(app, record);
                }
                let mut config = read_config(app);
                config.recording.armed = false;
                let _ = write_config(app, &config);
            }
            let _ = fs::remove_file(capture.diagnostics_path);
            if capture.active.phase != "session" {
                let _ = fs::remove_file(capture.csv_path);
                capture.hardware_sampler.stop_and_join();
                let _ = fs::remove_file(capture.hardware_csv_path);
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    { let _ = app; }
}

#[tauri::command]
pub fn get_fps_benchmark_status(app: AppHandle) -> Result<Option<FpsBenchmarkActive>, String> {
    finalize_if_finished(&app)?;
    let mut slot = active_slot().lock().map_err(|_| "État benchmark verrouillé")?;
    let active = match slot.as_mut() {
        Some(capture) => {
            #[cfg(target_os = "windows")]
            {
                refresh_live_metrics(capture);
                capture.active.live_hardware_telemetry = fs::read_to_string(&capture.hardware_csv_path)
                    .ok()
                    .and_then(|csv| parse_hardware_telemetry_summary(&csv));
            }
            Some(capture.active.clone())
        }
        None => None,
    };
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
    write_history(&app, &history)?;
    if let Ok(path) = raw_csv_path_for_record(&app, &record_id) {
        let _ = fs::remove_file(path);
    }
    if let Ok(path) = raw_hardware_csv_path_for_record(&app, &record_id) {
        let _ = fs::remove_file(path);
    }
    Ok(())
}



#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NumericColumnStatistics {
    pub name: String,
    pub count: usize,
    pub min: f64,
    pub median: f64,
    pub mean: f64,
    pub p95: f64,
    pub max: f64,
}

fn percentile(sorted: &[f64], fraction: f64) -> Option<f64> {
    if sorted.is_empty() {
        return None;
    }
    let position = fraction.clamp(0.0, 1.0) * (sorted.len() - 1) as f64;
    let lower = position.floor() as usize;
    let upper = position.ceil() as usize;
    if lower == upper {
        Some(sorted[lower])
    } else {
        let weight = position - lower as f64;
        Some(sorted[lower] + (sorted[upper] - sorted[lower]) * weight)
    }
}

fn statistic_from_values(name: String, mut values: Vec<f64>) -> Option<NumericColumnStatistics> {
    values.retain(|value| value.is_finite());
    if values.is_empty() {
        return None;
    }
    values.sort_by(f64::total_cmp);
    let count = values.len();
    let mean = values.iter().sum::<f64>() / count as f64;
    Some(NumericColumnStatistics {
        name,
        count,
        min: values[0],
        median: percentile(&values, 0.5)?,
        mean,
        p95: percentile(&values, 0.95)?,
        max: values[count - 1],
    })
}

fn numeric_column_statistics(csv: &str) -> Result<Vec<NumericColumnStatistics>, String> {
    let mut lines = csv.lines().filter(|line| !line.trim().is_empty());
    let header = lines.next().ok_or("Le CSV PresentMon est vide.")?
        .trim_start_matches('\u{feff}');
    let columns = parse_csv_line(header);
    if columns.is_empty() {
        return Err("Le CSV PresentMon ne contient pas d'en-tête exploitable.".to_string());
    }

    let ignored = [
        "processid", "threadid", "syncinterval", "presentflags",
        "frameid", "appframeid", "pclframeid", "presentid",
        "vidpnsourceid", "layerindex", "swapchainaddress",
        "allowstearing", "hybridpresent",
    ];
    let mut values_by_column = vec![Vec::<f64>::new(); columns.len()];
    for line in lines {
        let fields = parse_csv_line(line);
        for (index, column_values) in values_by_column.iter_mut().enumerate() {
            if ignored.iter().any(|name| columns[index].eq_ignore_ascii_case(name)) {
                continue;
            }
            let Some(raw) = fields.get(index) else { continue; };
            let Ok(value) = raw.parse::<f64>() else { continue; };
            if value.is_finite() {
                column_values.push(value);
            }
        }
    }

    let time_in_ms = columns.iter()
        .position(|column| column.eq_ignore_ascii_case("TimeInMs"))
        .and_then(|index| values_by_column.get(index))
        .cloned()
        .unwrap_or_default();
    let mut statistics = Vec::new();
    for (name, values) in columns.into_iter().zip(values_by_column) {
        if ignored.iter().any(|ignored_name| name.eq_ignore_ascii_case(ignored_name)) {
            continue;
        }
        if let Some(statistic) = statistic_from_values(name, values) {
            statistics.push(statistic);
        }
    }

    // PresentMon's TimeInMs is a monotonic timestamp; FrameView-style elapsed
    // TimeInSeconds is more useful for understanding the capture timeline.
    if let Some(first_timestamp) = time_in_ms.first().copied() {
        let elapsed_seconds = time_in_ms.iter()
            .map(|timestamp| (timestamp - first_timestamp) / 1000.0)
            .collect::<Vec<_>>();
        if let Some(statistic) = statistic_from_values("TimeInSeconds".to_string(), elapsed_seconds) {
            statistics.push(statistic);
        }
    }
    Ok(statistics)
}

fn numeric_column_values(csv: &str, requested_name: &str) -> Vec<f64> {
    let mut lines = csv.lines().filter(|line| !line.trim().is_empty());
    let Some(header) = lines.next() else { return Vec::new(); };
    let columns = parse_csv_line(header.trim_start_matches('\u{feff}'));
    let Some(index) = columns.iter().position(|name| name.eq_ignore_ascii_case(requested_name)) else {
        return Vec::new();
    };
    lines.filter_map(|line| {
        let fields = parse_csv_line(line);
        fields.get(index)?.parse::<f64>().ok()
    }).filter(|value| value.is_finite() && *value > 0.0 && *value <= 10_000.0).collect()
}

fn find_numeric_stat<'a>(
    statistics: &'a [NumericColumnStatistics],
    names: &[&str],
) -> Option<&'a NumericColumnStatistics> {
    names.iter().find_map(|name| statistics.iter()
        .find(|statistic| statistic.name.eq_ignore_ascii_case(name)))
}

fn csv_escape(value: &str) -> String {
    if value.contains(',') || value.contains('"') || value.contains('\n') || value.contains('\r') {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

fn append_csv_row(output: &mut String, values: &[String]) {
    output.push_str(&values.iter().map(|value| csv_escape(value)).collect::<Vec<_>>().join(","));
    output.push('\n');
}

fn report_number(value: Option<f64>) -> String {
    value.filter(|value| value.is_finite())
        .map(|value| format!("{value:.6}"))
        .unwrap_or_else(|| "NaN".to_string())
}

fn report_text(value: Option<&str>) -> String {
    value.map(str::trim).filter(|value| !value.is_empty())
        .map(str::to_string).unwrap_or_else(|| "NaN".to_string())
}

fn export_timestamp(timestamp_ms: u64) -> String {
    chrono::DateTime::<chrono::Utc>::from_timestamp_millis(timestamp_ms as i64)
        .map(|timestamp| timestamp.format("%Y-%m-%dT%H%M%S").to_string())
        .unwrap_or_else(|| timestamp_ms.to_string())
}

fn most_common_csv_value(csv: &str, requested_name: &str) -> Option<String> {
    let mut lines = csv.lines().filter(|line| !line.trim().is_empty());
    let header = lines.next()?.trim_start_matches('\u{feff}');
    let columns = parse_csv_line(header);
    let index = columns.iter().position(|name| name.eq_ignore_ascii_case(requested_name))?;
    let mut counts = HashMap::<String, usize>::new();
    for line in lines {
        let fields = parse_csv_line(line);
        let Some(value) = fields.get(index).map(|value| value.trim()).filter(|value| !value.is_empty()) else {
            continue;
        };
        *counts.entry(value.to_string()).or_default() += 1;
    }
    counts.into_iter().max_by_key(|(_, count)| *count).map(|(value, _)| value)
}

fn append_hardware_stat_row(
    output: &mut String,
    name: &str,
    stats: Option<&FpsHardwareMetricStats>,
    unit: &str,
) {
    if let Some(stats) = stats {
        append_csv_row(output, &[
            name.to_string(),
            stats.sample_count.to_string(),
            report_number(Some(stats.min)),
            report_number(Some(stats.average)),
            report_number(Some(stats.max)),
            unit.to_string(),
        ]);
    }
}

fn build_fps_report_csv(
    record: &FpsBenchmarkRecord,
    raw_csv: Option<&str>,
    hardware_csv: Option<&str>,
    frames_file_name: &str,
) -> Result<String, String> {
    let statistics = raw_csv.map(numeric_column_statistics).transpose()?.unwrap_or_default();
    let hardware = hardware_csv.and_then(parse_hardware_telemetry_summary)
        .or_else(|| record.hardware_telemetry.clone());
    let between_presents = raw_csv.map(|csv| numeric_column_values(csv, "MsBetweenPresents")).unwrap_or_default();
    let present_metrics = calculate_metrics(&between_presents).ok();
    let pclatency = find_numeric_stat(&statistics, &["MsPCLatency", "PCLatency"]);
    let render_latency = find_numeric_stat(&statistics, &["MsRenderPresentLatency"]);
    let cpu_busy = find_numeric_stat(&statistics, &["MsCPUBusy", "CPUBusy"]);
    let cpu_wait = find_numeric_stat(&statistics, &["MsCPUWait"]);
    let between_app_start = find_numeric_stat(&statistics, &["MsBetweenAppStart"]);
    let simulation_start = find_numeric_stat(&statistics, &["MsBetweenSimulationStart"]);
    let gpu_latency = find_numeric_stat(&statistics, &["MsGPULatency"]);
    let gpu_time = find_numeric_stat(&statistics, &["MsGPUTime"]);
    let gpu_busy = find_numeric_stat(&statistics, &["MsGPUBusy", "GPUBusy"]);
    let gpu_wait = find_numeric_stat(&statistics, &["MsGPUWait"]);
    let video_busy = find_numeric_stat(&statistics, &["VideoBusy", "MsVideoBusy"]);
    let click_to_photon = find_numeric_stat(&statistics, &["MsClickToPhotonLatency"]);
    let input_to_photon = find_numeric_stat(&statistics, &["MsAllInputToPhotonLatency"]);
    let instrumented_latency = find_numeric_stat(&statistics, &["InstrumentedLatency", "MsInstrumentedLatency"]);
    let gpu0_util = find_numeric_stat(&statistics, &["GPU0 Util%", "GPU0Utilization", "GPUUtilization", "GPU Util %"]);
    let gpu0_temp = find_numeric_stat(&statistics, &["GPU0 Temp (C)", "GPU0Temperature", "GPUTemperature"]);
    let gpu0_clock = find_numeric_stat(&statistics, &["GPU0Clk(MHz)", "GPU0ClockMHz", "GPUClockMHz"]);
    let gpu0_mem_clock = find_numeric_stat(&statistics, &["GPU0MemClk(MHz)", "GPU0MemoryClockMHz"]);
    let gpu1_util = find_numeric_stat(&statistics, &["GPU1 Util%", "GPU1Utilization"]);
    let gpu1_temp = find_numeric_stat(&statistics, &["GPU1 Temp (C)", "GPU1Temperature"]);
    let gpu1_clock = find_numeric_stat(&statistics, &["GPU1Clk(MHz)", "GPU1ClockMHz"]);
    let gpu1_mem_clock = find_numeric_stat(&statistics, &["GPU1MemClk(MHz)", "GPU1MemoryClockMHz"]);
    let pcat_power = find_numeric_stat(&statistics, &["PCAT Power (Watts)", "PCATPower", "PCATPowerWatts"]);
    let perf_per_watt = find_numeric_stat(&statistics, &["Perf/Watt (F/J) (PCAT)", "PerfPerWatt"]);
    let gpu_nv_power = find_numeric_stat(&statistics, &["GPU NV Power (Watts) (API)", "GPUPower", "GPU0Power"]);
    let cpu_util = find_numeric_stat(&statistics, &["CPU Util %", "CPUUtilization", "CPUUtilizationPercent"]);
    let cpu_temp = find_numeric_stat(&statistics, &["CPU Temp (C)", "CPUTemperature"]);
    let cpu_package_power = find_numeric_stat(&statistics, &["CPU Package Power(Watts)", "CPUPackagePower"]);
    let e_core_power = find_numeric_stat(&statistics, &["E-Core Power(Watts)", "ECorePower"]);
    let p_core_power = find_numeric_stat(&statistics, &["P-Core Power(Watts)", "PCorePower"]);
    let cpu_clock = find_numeric_stat(&statistics, &["CPUClk(MHz)", "CPUClockMHz"]);
    let e_core_clock = find_numeric_stat(&statistics, &["E-Core Clk(MHz)", "ECoreClockMHz"]);
    let p_core_clock = find_numeric_stat(&statistics, &["P-Core Clk(MHz)", "PCoreClockMHz"]);
    let current_battery = find_numeric_stat(&statistics, &["Current Battery Capacity(Wh)", "CurrentBatteryCapacityWh"]);
    let total_battery = find_numeric_stat(&statistics, &["Total Battery Capacity(Wh)", "TotalBatteryCapacityWh"]);
    let battery_drain = find_numeric_stat(&statistics, &["Battery Drain Rate(W)", "BatteryDrainRate"]);
    let battery_charge = find_numeric_stat(&statistics, &["Battery Charge Rate(W)", "BatteryChargeRate"]);
    let system = &record.system_info;
    let gpu0 = system.gpus.first();
    let gpu1 = system.gpus.get(1);
    let ram = system.total_ram_bytes.map(|bytes| format!("{:.1} GB", bytes as f64 / 1_073_741_824.0));
    let os = match (&system.os_name, &system.os_version, &system.os_build) {
        (Some(name), Some(version), Some(build)) => Some(format!("{name} {version} (build {build})")),
        (Some(name), Some(version), None) => Some(format!("{name} {version}")),
        (Some(name), None, Some(build)) => Some(format!("{name} (build {build})")),
        (Some(name), None, None) => Some(name.clone()),
        _ => None,
    };
    let runtime = raw_csv.and_then(|csv| most_common_csv_value(csv, "PresentRuntime"));

    let mut output = String::new();
    append_csv_row(&mut output, &["Summary row".to_string()]);
    let summary = vec![
        ("TimeStamp", export_timestamp(record.created_at_ms)),
        ("Application", record.process_name.clone()),
        ("Log Name", frames_file_name.to_string()),
        ("GPU0", report_text(gpu0.and_then(|gpu| gpu.name.as_deref()))),
        ("GPU1", report_text(gpu1.and_then(|gpu| gpu.name.as_deref()))),
        ("CPU", report_text(system.cpu_name.as_deref())),
        ("Avg CPU usage (%)", report_number(hardware.as_ref().and_then(|value| value.cpu_usage_percent.as_ref()).map(|value| value.average))),
        ("Avg CPU frequency (MHz)", report_number(hardware.as_ref().and_then(|value| value.cpu_frequency_mhz.as_ref()).map(|value| value.average))),
        ("Avg CPU temperature (C)", report_number(hardware.as_ref().and_then(|value| value.cpu_temperature_celsius.as_ref()).map(|value| value.average))),
        ("Avg RAM used (GB)", report_number(hardware.as_ref().and_then(|value| value.ram_used_bytes.as_ref()).map(|value| value.average / 1_073_741_824.0))),
        ("Resolution", report_text(system.resolution.as_deref())),
        ("Runtime", report_text(runtime.as_deref())),
        ("Avg FPS", report_number(Some(record.average_fps))),
        ("1% Low", report_number(Some(record.one_percent_low_fps))),
        ("AvgPCLatency (ms)", report_number(pclatency.map(|value| value.mean))),
        ("Min FPS", report_number(record.min_fps)),
        ("Max FPS", report_number(record.max_fps)),
        ("0.1% Low FPS", report_number(record.one_tenth_percent_low_fps)),
        ("Time (sec)", record.duration_secs.to_string()),
        ("MinPCLatency (ms)", report_number(pclatency.map(|value| value.min))),
        ("MaxPCLatency (ms)", report_number(pclatency.map(|value| value.max))),
        ("RenderPresentLatency (ms)", report_number(render_latency.map(|value| value.mean))),
        ("All Input To Photon Latency (ms)", report_number(input_to_photon.map(|value| value.mean))),
        ("Click To Photon Latency (ms)", report_number(click_to_photon.map(|value| value.mean))),
        ("Instrumented Latency (ms)", report_number(instrumented_latency.map(|value| value.mean))),
        ("Min Present FPS", report_number(present_metrics.map(|value| value.min_fps))),
        ("Max Present FPS", report_number(present_metrics.map(|value| value.max_fps))),
        ("1% Low Present FPS", report_number(present_metrics.map(|value| value.one_percent_low_fps))),
        ("0.1% Low Present FPS", report_number(present_metrics.and_then(|value| value.one_tenth_percent_low_fps))),
        ("GPU0 Base Driver", report_text(gpu0.and_then(|gpu| gpu.driver_version.as_deref()))),
        ("GPU1 Base Driver", report_text(gpu1.and_then(|gpu| gpu.driver_version.as_deref()))),
        ("GPU0Clk(MHz)", report_number(gpu0_clock.map(|value| value.mean))),
        ("GPU0MemClk(MHz)", report_number(gpu0_mem_clock.map(|value| value.mean))),
        ("GPU0 Util%", report_number(gpu0_util.map(|value| value.mean))),
        ("GPU0 Temp (C)", report_number(gpu0_temp.map(|value| value.mean))),
        ("GPU1Clk(MHz)", report_number(gpu1_clock.map(|value| value.mean))),
        ("GPU1MemClk(MHz)", report_number(gpu1_mem_clock.map(|value| value.mean))),
        ("GPU1 Util%", report_number(gpu1_util.map(|value| value.mean))),
        ("GPU1 Temp (C)", report_number(gpu1_temp.map(|value| value.mean))),
        ("Perf/Watt (F/J) (PCAT)", report_number(perf_per_watt.map(|value| value.mean))),
        ("PCAT Power (Watts)", report_number(pcat_power.map(|value| value.mean))),
        ("GPU NV Power (Watts) (API)", report_number(gpu_nv_power.map(|value| value.mean))),
        ("CPUClk(MHz)", report_number(cpu_clock.map(|value| value.mean))),
        ("CPU Util %", report_number(cpu_util.map(|value| value.mean))),
        ("CPU Temp (C)", report_number(cpu_temp.map(|value| value.mean))),
        ("CPU Package Power(Watts)", report_number(cpu_package_power.map(|value| value.mean))),
        ("E-Core Power(Watts)", report_number(e_core_power.map(|value| value.mean))),
        ("P-Core Power(Watts)", report_number(p_core_power.map(|value| value.mean))),
        ("E-Core Clk(MHz)", report_number(e_core_clock.map(|value| value.mean))),
        ("P-Core Clk(MHz)", report_number(p_core_clock.map(|value| value.mean))),
        ("Current Battery Capacity(Wh)", report_number(current_battery.map(|value| value.mean))),
        ("Total Battery Capacity(Wh)", report_number(total_battery.map(|value| value.mean))),
        ("Battery Percentage", system.battery_percentage.map(|value| value.to_string()).unwrap_or_else(|| "NaN".to_string())),
        ("Battery Drain Rate(W)", report_number(battery_drain.map(|value| value.mean))),
        ("Battery Charge Rate(W)", report_number(battery_charge.map(|value| value.mean))),
        ("OS", report_text(os.as_deref())),
        ("GPU Driver Package", report_text(gpu0.and_then(|gpu| gpu.driver_version.as_deref()))),
        ("System RAM", report_text(ram.as_deref())),
        ("Motherboard", report_text(system.motherboard.as_deref())),
        ("Avg CPU Busy (ms/frame)", report_number(cpu_busy.map(|value| value.mean))),
        ("Avg CPU Wait (ms/frame)", report_number(cpu_wait.map(|value| value.mean))),
        ("Avg Between App Start (ms)", report_number(between_app_start.map(|value| value.mean))),
        ("Avg Between Simulation Start (ms)", report_number(simulation_start.map(|value| value.mean))),
        ("Avg GPU Latency (ms/frame)", report_number(gpu_latency.map(|value| value.mean))),
        ("Avg GPU Time (ms/frame)", report_number(gpu_time.map(|value| value.mean))),
        ("Avg GPU Busy (ms/frame)", report_number(gpu_busy.map(|value| value.mean))),
        ("Avg GPU Wait (ms/frame)", report_number(gpu_wait.map(|value| value.mean))),
        ("Avg Video Busy (ms/frame)", report_number(video_busy.map(|value| value.mean))),
        ("Click To Photon Latency (ms)", report_number(click_to_photon.map(|value| value.mean))),
        ("All Input To Photon Latency (ms)", report_number(input_to_photon.map(|value| value.mean))),
        ("Instrumented Latency (ms)", report_number(instrumented_latency.map(|value| value.mean))),
        ("Frame count", record.sample_count.to_string()),
        ("Preset", report_text(Some(&record.preset_name))),
    ];
    for (name, value) in summary {
        append_csv_row(&mut output, &[name.to_string(), value]);
    }

    output.push('\n');
    append_csv_row(&mut output, &["Numerical stats".to_string()]);
    append_csv_row(&mut output, &[
        "Metric".to_string(), "n".to_string(), "min".to_string(),
        "median".to_string(), "mean".to_string(), "p95".to_string(), "max".to_string(),
    ]);
    for statistic in statistics {
        append_csv_row(&mut output, &[
            statistic.name,
            statistic.count.to_string(),
            report_number(Some(statistic.min)),
            report_number(Some(statistic.median)),
            report_number(Some(statistic.mean)),
            report_number(Some(statistic.p95)),
            report_number(Some(statistic.max)),
        ]);
    }

    output.push('\n');
    append_csv_row(&mut output, &["Hardware telemetry".to_string()]);
    append_csv_row(&mut output, &[
        "Metric".to_string(), "samples".to_string(), "min".to_string(),
        "average".to_string(), "max".to_string(), "unit".to_string(),
    ]);
    if let Some(hardware) = hardware.as_ref() {
        append_hardware_stat_row(&mut output, "CPU usage", hardware.cpu_usage_percent.as_ref(), "%");
        append_hardware_stat_row(&mut output, "CPU frequency", hardware.cpu_frequency_mhz.as_ref(), "MHz");
        append_hardware_stat_row(&mut output, "CPU temperature", hardware.cpu_temperature_celsius.as_ref(), "°C");
        append_hardware_stat_row(&mut output, "RAM used", hardware.ram_used_bytes.as_ref(), "bytes");
        if let Some(total) = hardware.ram_total_bytes {
            append_csv_row(&mut output, &[
                "RAM total".to_string(), String::new(), String::new(),
                report_number(Some(total as f64)), String::new(), "bytes".to_string(),
            ]);
        }
        for gpu in &hardware.gpus {
            let prefix = format!("GPU{} {}", gpu.index, gpu.name.as_deref().unwrap_or("GPU"));
            append_hardware_stat_row(&mut output, &format!("{prefix} utilization"), gpu.usage_percent.as_ref(), "%");
            append_hardware_stat_row(&mut output, &format!("{prefix} temperature"), gpu.temperature_celsius.as_ref(), "°C");
            append_hardware_stat_row(&mut output, &format!("{prefix} power"), gpu.power_watts.as_ref(), "W");
            append_hardware_stat_row(&mut output, &format!("{prefix} core clock"), gpu.core_clock_mhz.as_ref(), "MHz");
            append_hardware_stat_row(&mut output, &format!("{prefix} memory clock"), gpu.memory_clock_mhz.as_ref(), "MHz");
            append_hardware_stat_row(&mut output, &format!("{prefix} VRAM used"), gpu.memory_used_bytes.as_ref(), "bytes");
            if let Some(total) = gpu.memory_total_bytes {
                append_csv_row(&mut output, &[
                    format!("{prefix} VRAM total"), String::new(), String::new(),
                    report_number(Some(total as f64)), String::new(), "bytes".to_string(),
                ]);
            }
            append_hardware_stat_row(&mut output, &format!("{prefix} fan"), gpu.fan_percent.as_ref(), "%");
            if let Some(provider) = gpu.provider.as_deref() {
                append_csv_row(&mut output, &[
                    format!("{prefix} sensor provider"), String::new(), String::new(),
                    provider.to_string(), String::new(), String::new(),
                ]);
            }
        }
        append_csv_row(&mut output, &[
            "Hardware samples".to_string(), hardware.sample_count.to_string(),
            String::new(), String::new(), String::new(), "samples".to_string(),
        ]);
        append_csv_row(&mut output, &[
            "Hardware providers".to_string(), String::new(), String::new(),
            if hardware.providers.is_empty() { "CPU/system only".to_string() } else { hardware.providers.join("; ") },
            String::new(), String::new(),
        ]);
    } else {
        append_csv_row(&mut output, &[
            "No hardware telemetry captured".to_string(), String::new(),
            String::new(), String::new(), String::new(), String::new(),
        ]);
    }

    Ok(output)
}

#[tauri::command]
pub fn export_fps_benchmark_csv(
    app: AppHandle,
    record_id: String,
    output_path: String,
) -> Result<String, String> {
    let history = read_history(&app)?;
    let record = history.records.iter()
        .find(|record| record.id == record_id)
        .ok_or("Mesure FPS introuvable.")?;
    let output_path = PathBuf::from(output_path.trim().trim_matches('"'));
    if output_path.extension().is_none_or(|extension| !extension.to_string_lossy().eq_ignore_ascii_case("csv")) {
        return Err("Choisis un fichier de destination avec l'extension .csv.".to_string());
    }
    let parent = output_path.parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent).map_err(|error| format!("Création du dossier d'export impossible : {error}"))?;
    let stem = output_path.file_stem().and_then(|value| value.to_str())
        .filter(|value| !value.is_empty()).ok_or("Nom de fichier d'export invalide.")?;
    let frames_file_name = format!("{stem}_frames.csv");
    let frames_path = parent.join(&frames_file_name);
    let raw_path = raw_csv_path_for_record(&app, &record.id)?;
    let raw_csv = if raw_path.is_file() {
        Some(fs::read_to_string(&raw_path)
            .map_err(|error| format!("Lecture des données brutes impossible : {error}"))?)
    } else {
        None
    };
    let hardware_path = raw_hardware_csv_path_for_record(&app, &record.id)?;
    let hardware_csv = if hardware_path.is_file() {
        Some(fs::read_to_string(&hardware_path)
            .map_err(|error| format!("Lecture de la télémétrie matérielle impossible : {error}"))?)
    } else {
        None
    };
    let hardware_file_name = format!("{stem}_hardware.csv");
    let hardware_export_path = parent.join(&hardware_file_name);
    let report = build_fps_report_csv(record, raw_csv.as_deref(), hardware_csv.as_deref(), &frames_file_name)?;
    fs::write(&output_path, report)
        .map_err(|error| format!("Écriture du rapport CSV impossible : {error}"))?;
    if hardware_csv.is_some() {
        fs::copy(&hardware_path, &hardware_export_path)
            .map_err(|error| format!("Copie de la télémétrie matérielle impossible : {error}"))?;
    }
    if raw_csv.is_some() {
        fs::copy(&raw_path, &frames_path)
            .map_err(|error| format!("Copie du CSV frame par frame impossible : {error}"))?;
        let mut paths = format!(
            "Rapport : {}\nDonnées frame par frame : {}",
            output_path.display(),
            frames_path.display()
        );
        if hardware_csv.is_some() {
            paths.push_str(&format!("\nTélémétrie matérielle : {}", hardware_export_path.display()));
        }
        Ok(paths)
    } else {
        let mut message = format!(
            "Rapport exporté : {}. Cette ancienne session ne possède pas de CSV brut PresentMon archivé ; le bloc Numerical stats est donc vide.",
            output_path.display()
        );
        if hardware_csv.is_some() {
            message.push_str(&format!("\nTélémétrie matérielle : {}", hardware_export_path.display()));
        }
        Ok(message)
    }
}


#[derive(Debug, Clone, Copy)]
struct FrameRateMetrics {
    average_fps: f64,
    one_percent_low_fps: f64,
    one_tenth_percent_low_fps: Option<f64>,
    min_fps: f64,
    max_fps: f64,
    p99_frame_time_ms: f64,
    average_frame_time_ms: f64,
}

fn calculate_metrics(frame_times: &[f64]) -> Result<FrameRateMetrics, String> {
    if frame_times.is_empty() || frame_times.iter().any(|value| !value.is_finite() || *value <= 0.0) {
        return Err("Échantillon de frametimes vide ou invalide.".to_string());
    }

    let average_frame_time_ms = frame_times.iter().sum::<f64>() / frame_times.len() as f64;
    let average_fps = 1000.0 / average_frame_time_ms;
    let min_frame_time_ms = frame_times.iter().copied().fold(f64::INFINITY, f64::min);
    let max_frame_time_ms = frame_times.iter().copied().fold(0.0_f64, f64::max);
    let min_fps = 1000.0 / max_frame_time_ms;
    let max_fps = 1000.0 / min_frame_time_ms;

    // Low-percentile FPS averages the slowest frame intervals, matching the
    // established 1% low definition while adding the more selective 0.1% low.
    let mut slowest = frame_times.to_vec();
    slowest.sort_by(|left, right| right.total_cmp(left));
    let low_average = |fraction: f64| {
        let count = ((slowest.len() as f64 * fraction).ceil() as usize).max(1);
        slowest.iter().take(count).sum::<f64>() / count as f64
    };
    let one_percent_low_fps = 1000.0 / low_average(0.01);
    // Fewer than 1,000 frames cannot provide a meaningful 0.1% sample:
    // the percentile would collapse to a single frame.
    let one_tenth_percent_low_fps = (slowest.len() >= 1_000)
        .then(|| 1000.0 / low_average(0.001));

    let mut ascending = frame_times.to_vec();
    ascending.sort_by(|left, right| left.total_cmp(right));
    let p99_index = ((ascending.len() as f64 * 0.99).ceil() as usize)
        .saturating_sub(1).min(ascending.len() - 1);

    Ok(FrameRateMetrics {
        average_fps,
        one_percent_low_fps,
        one_tenth_percent_low_fps,
        min_fps,
        max_fps,
        p99_frame_time_ms: ascending[p99_index],
        average_frame_time_ms,
    })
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

fn downsample_telemetry_points(points: Vec<FpsTelemetryPoint>, max: usize) -> Vec<FpsTelemetryPoint> {
    if points.len() <= max { return points; }
    let step = points.len() as f64 / max as f64;
    (0..max).filter_map(|index| {
        let start = (index as f64 * step).floor() as usize;
        let end = (((index + 1) as f64 * step).floor() as usize).max(start + 1).min(points.len());
        let slice = &points[start..end];
        if slice.is_empty() { return None; }
        Some(FpsTelemetryPoint {
            elapsed_ms: slice.iter().map(|point| point.elapsed_ms).sum::<f64>() / slice.len() as f64,
            value: slice.iter().map(|point| point.value).sum::<f64>() / slice.len() as f64,
        })
    }).collect()
}

fn parse_presentmon_series(csv: &str, max_points: usize) -> Vec<FpsTelemetrySeries> {
    let mut lines = csv.lines().filter(|line| !line.trim().is_empty());
    let Some(header) = lines.next() else { return Vec::new(); };
    let columns = parse_csv_line(header.trim_start_matches('\u{feff}'));
    let Some(time_index) = columns.iter().position(|name| name.eq_ignore_ascii_case("TimeInMs")) else {
        return Vec::new();
    };
    let ignored = ["processid", "threadid", "syncinterval", "presentflags", "frameid",
        "appframeid", "pclframeid", "presentid", "vidpnsourceid", "layerindex",
        "swapchainaddress", "allowstearing", "hybridpresent"];
    let mut values = vec![Vec::<FpsTelemetryPoint>::new(); columns.len()];
    let mut first_time = None::<f64>;
    for line in lines {
        let fields = parse_csv_line(line);
        let Some(timestamp) = fields.get(time_index).and_then(|value| value.parse::<f64>().ok())
            .filter(|value| value.is_finite()) else { continue; };
        let origin = *first_time.get_or_insert(timestamp);
        for (index, name) in columns.iter().enumerate() {
            if index == time_index || ignored.iter().any(|ignored| name.eq_ignore_ascii_case(ignored)) { continue; }
            let Some(value) = fields.get(index).and_then(|raw| raw.parse::<f64>().ok())
                .filter(|value| value.is_finite()) else { continue; };
            values[index].push(FpsTelemetryPoint { elapsed_ms: (timestamp - origin).max(0.0), value });
        }
    }
    columns.into_iter().zip(values).filter_map(|(name, points)| {
        if points.len() < 2 { return None; }
        Some(FpsTelemetrySeries { name, points: downsample_telemetry_points(points, max_points) })
    }).collect()
}

fn parse_hardware_series(csv: &str, max_points: usize) -> Vec<FpsTelemetrySeries> {
    let mut lines = csv.lines().filter(|line| !line.trim().is_empty());
    let Some(header) = lines.next() else { return Vec::new(); };
    let columns = parse_csv_line(header.trim_start_matches('\u{feff}'));
    let Some(time_index) = columns.iter().position(|name| name.eq_ignore_ascii_case("timestamp_ms")) else {
        return Vec::new();
    };
    let mut rows = Vec::<(f64, Vec<String>)>::new();
    let mut origin = None::<f64>;
    for line in lines {
        let fields = parse_csv_line(line);
        let Some(timestamp) = fields.get(time_index).and_then(|raw| raw.parse::<f64>().ok())
            .filter(|value| value.is_finite()) else { continue; };
        let first = *origin.get_or_insert(timestamp);
        rows.push(((timestamp - first).max(0.0), fields));
    }
    let mut series = Vec::new();
    for (index, name) in columns.iter().enumerate() {
        if index == time_index || ["gpu_index", "gpu_name", "gpu_provider"].iter().any(|key| name.eq_ignore_ascii_case(key)) { continue; }
        let points = rows.iter().filter_map(|(elapsed, fields)| {
            fields.get(index).and_then(|raw| raw.parse::<f64>().ok())
                .filter(|value| value.is_finite())
                .map(|value| FpsTelemetryPoint { elapsed_ms: *elapsed, value })
        }).collect::<Vec<_>>();
        if points.len() >= 2 {
            series.push(FpsTelemetrySeries { name: name.clone(), points: downsample_telemetry_points(points, max_points) });
        }
    }
    series
}

fn build_record(
    active: &FpsBenchmarkActive,
    csv_path: &Path,
    hardware_csv_path: &Path,
    hardware_sampler: &mut crate::fps_hardware::HardwareSamplerHandle,
) -> Result<FpsBenchmarkRecord, String> {
    hardware_sampler.stop_and_join();
    // Prefer the complete CSV summary, but retain the last summary already
    // exposed by the live status command if the final CSV cannot be parsed.
    // The sampler is stopped and joined before reading, so the file is flushed.
    let hardware_telemetry = fs::read_to_string(hardware_csv_path)
        .ok()
        .and_then(|csv| parse_hardware_telemetry_summary(&csv))
        .or_else(|| active.live_hardware_telemetry.clone());
    fps_log!(
        "record.build",
        "Télémétrie matérielle finalisée: capture={} samples={} gpus={} source={}",
        active.id,
        hardware_telemetry.as_ref().map_or(0, |summary| summary.sample_count),
        hardware_telemetry.as_ref().map_or(0, |summary| summary.gpus.len()),
        if hardware_telemetry.is_some() { "CSV ou dernier état live" } else { "indisponible" }
    );
    fps_log!(
        "record.build",
        "Début build_record id={} game={:?} game_id={} phase={} target_pid={} csv={}",
        active.id, active.game_name, active.game_id, active.phase, active.process_id, csv_path.display()
    );
    let csv = read_presentmon_csv_with_retry(csv_path)?;
    fps_log!("record.build", "CSV chargé: {} octets", csv.len());
    let presentmon_metrics = numeric_column_statistics(&csv).unwrap_or_default();
    let mut telemetry_series = parse_presentmon_series(&csv, MAX_CHART_SAMPLES);
    if let Ok(hardware_csv) = fs::read_to_string(hardware_csv_path) {
        telemetry_series.extend(parse_hardware_series(&hardware_csv, MAX_CHART_SAMPLES));
    }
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
    let metrics = calculate_metrics(&frame_times).map_err(|error| {
        fps_log!("record.build", "ERREUR calcul metrics: {error}");
        error
    })?;
    fps_log!(
        "record.build",
        "Metrics OK avg_fps={:.2} min_fps={:.2} max_fps={:.2} 1%low={:.2} 0.1%low={:?} p99_ms={:.3} avg_frame_ms={:.3}",
        metrics.average_fps,
        metrics.min_fps,
        metrics.max_fps,
        metrics.one_percent_low_fps,
        metrics.one_tenth_percent_low_fps,
        metrics.p99_frame_time_ms,
        metrics.average_frame_time_ms
    );
    let (frame_times_ms, frame_time_bucket_durations_ms) =
        downsample_frame_times(&frame_times, MAX_CHART_SAMPLES);
    Ok(FpsBenchmarkRecord {
        id: active.id.clone(),
        comparison_id: active.comparison_id.clone(),
        game_id: active.game_id.clone(),
        game_name: active.game_name.clone(),
        preset_name: active.preset_name.clone(),
        phase: active.phase.clone(),
        created_at_ms: now_ms(),
        duration_secs: measured_duration_secs.round() as u32,
        warmup_secs: active.warmup_secs,
        process_id: active.process_id,
        process_name: active.process_name.clone(),
        system_info: active.system_info.clone(),
        hardware_telemetry,
        presentmon_metrics,
        telemetry_series,
        sample_count: frame_times.len(),
        average_fps: metrics.average_fps,
        one_percent_low_fps: metrics.one_percent_low_fps,
        one_tenth_percent_low_fps: metrics.one_tenth_percent_low_fps,
        min_fps: Some(metrics.min_fps),
        max_fps: Some(metrics.max_fps),
        p99_frame_time_ms: metrics.p99_frame_time_ms,
        average_frame_time_ms: metrics.average_frame_time_ms,
        frame_time_source: source,
        frame_times_ms,
        frame_time_bucket_durations_ms,
    })
}

fn downsample_frame_times(values: &[f64], max: usize) -> (Vec<f64>, Vec<f64>) {
    if values.len() <= max {
        return (values.to_vec(), values.to_vec());
    }
    let step = values.len() as f64 / max as f64;
    let mut averages = Vec::with_capacity(max);
    let mut bucket_durations = Vec::with_capacity(max);
    for index in 0..max {
        let start = (index as f64 * step).floor() as usize;
        let end = (((index + 1) as f64 * step).floor() as usize)
            .max(start + 1)
            .min(values.len());
        let duration = values[start..end].iter().sum::<f64>();
        averages.push(duration / (end - start) as f64);
        bucket_durations.push(duration);
    }
    (averages, bucket_durations)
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
    let display_index = find_column("MsBetweenDisplayChange");
    let present_index = find_column("MsBetweenPresents").or_else(|| find_column("FrameTime"));
    if display_index.is_none() && present_index.is_none() {
        return Err("PresentMon n'a pas fourni de colonne de temps entre les frames.".to_string());
    }

    let swap_index = find_column("SwapChainAddress");
    let mut display_by_swapchain: HashMap<String, Vec<f64>> = HashMap::new();
    let mut present_by_swapchain: HashMap<String, Vec<f64>> = HashMap::new();
    let mut all_display = Vec::new();
    let mut all_present = Vec::new();

    for line in lines {
        let fields = parse_csv_line(line);
        let key = swap_index.and_then(|index| fields.get(index)).cloned().unwrap_or_default();

        let read_frame_time = |index: usize, all: &mut Vec<f64>, by_swapchain: &mut HashMap<String, Vec<f64>>| {
            let Some(raw) = fields.get(index) else { return; };
            let Ok(value) = raw.parse::<f64>() else { return; };
            if !value.is_finite() || value <= 0.0 || value > 10_000.0 { return; }
            all.push(value);
            by_swapchain.entry(key.clone()).or_default().push(value);
        };

        if let Some(index) = display_index {
            read_frame_time(index, &mut all_display, &mut display_by_swapchain);
        }
        if let Some(index) = present_index {
            read_frame_time(index, &mut all_present, &mut present_by_swapchain);
        }
    }

    let select_swapchain = |by_swapchain: HashMap<String, Vec<f64>>, all: Vec<f64>| {
        by_swapchain.into_values().max_by_key(Vec::len).unwrap_or(all)
    };
    let display_frames = select_swapchain(display_by_swapchain, all_display);
    let present_frames = select_swapchain(present_by_swapchain, all_present);

    // Prefer actual displayed-frame intervals. If the game produced presents
    // but PresentMon marked all of them as dropped/undisplayed, fall back to
    // application present intervals rather than returning an empty capture.
    let (selected, source) = if display_frames.len() >= 30 {
        (display_frames, "display")
    } else if present_frames.len() >= 30 {
        (present_frames, "present")
    } else if !display_frames.is_empty() {
        (display_frames, "display")
    } else if !present_frames.is_empty() {
        (present_frames, "present")
    } else {
        return Err("Aucune durée de frame exploitable n'a été enregistrée.".to_string());
    };

    Ok((selected, source.to_string()))
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn live_current_fps_uses_the_most_recent_valid_frame_interval() {
        assert_eq!(live_current_fps(&[16.0, 20.0, 10.0]), Some(100.0));
        assert_eq!(live_current_fps(&[]), None);
        assert_eq!(live_current_fps(&[0.0]), None);
    }

    #[test]
    fn presentmon_v2_csv_uses_the_frame_time_column() {
        let csv = "SwapChainAddress,FrameTime\n0x1,16.0\n0x1,20.0\n0x1,10.0\n";
        let (values, source) = parse_presentmon_csv(csv).unwrap();
        assert_eq!(source, "present");
        assert_eq!(values, vec![16.0, 20.0, 10.0]);
    }

    #[test]
    fn numerical_csv_stats_skip_missing_and_non_finite_values() {
        let csv = "Application,TimeInMs,MsBetweenPresents,ProcessID,SyncInterval,AllowsTearing\nGame.exe,100,16,100,1,0\nGame.exe,101,NA,100,1,0\nGame.exe,102,20,100,1,0\n";
        let statistics = numeric_column_statistics(csv).unwrap();
        let time = statistics.iter().find(|value| value.name == "TimeInSeconds").unwrap();
        assert_eq!(time.count, 3);
        assert_eq!(time.min, 0.0);
        assert_eq!(time.median, 0.001);
        assert_eq!(time.max, 0.002);
        let presents = statistics.iter().find(|value| value.name == "MsBetweenPresents").unwrap();
        assert_eq!(presents.count, 2);
        assert_eq!(presents.mean, 18.0);
        assert!(!statistics.iter().any(|value| value.name == "ProcessID"));
        assert!(!statistics.iter().any(|value| value.name == "SyncInterval"));
        assert!(!statistics.iter().any(|value| value.name == "AllowsTearing"));
    }

    #[test]
    fn hardware_telemetry_deduplicates_system_samples_and_groups_gpus() {
        let csv = concat!(
            "timestamp_ms,cpu_usage_percent,cpu_frequency_mhz,cpu_temperature_celsius,ram_used_bytes,ram_total_bytes,gpu_index,gpu_name,gpu_provider,gpu_usage_percent,gpu_temperature_celsius,gpu_power_watts,gpu_core_clock_mhz,gpu_memory_clock_mhz,gpu_memory_used_bytes,gpu_memory_total_bytes,gpu_fan_percent\n",
            "1000,20,3000,65,400,1000,0,\"GeForce, RTX\",NVIDIA NVML,50,60,100,1800,7000,500,1000,40\n",
            "1000,20,3000,65,400,1000,1,Secondary,NVIDIA NVML,10,40,20,600,3000,100,500,30\n",
            "2000,60,4000,75,600,1000,0,\"GeForce, RTX\",NVIDIA NVML,70,70,120,1900,7000,600,1000,45\n",
        );
        let summary = parse_hardware_telemetry_summary(csv).unwrap();

        assert_eq!(summary.sample_count, 2);
        let cpu = summary.cpu_usage_percent.unwrap();
        assert_eq!(cpu.sample_count, 2);
        assert_eq!(cpu.average, 40.0);
        let cpu_temperature = summary.cpu_temperature_celsius.unwrap();
        assert_eq!(cpu_temperature.average, 70.0);
        let ram = summary.ram_used_bytes.unwrap();
        assert_eq!(ram.average, 500.0);
        assert_eq!(summary.gpus.len(), 2);
        assert_eq!(summary.gpus[0].name.as_deref(), Some("GeForce, RTX"));
        assert_eq!(summary.gpus[0].usage_percent.as_ref().unwrap().average, 60.0);
        assert_eq!(summary.gpus[1].usage_percent.as_ref().unwrap().sample_count, 1);
    }

    #[test]
    fn report_csv_escapes_values_with_commas_and_quotes() {
        assert_eq!(csv_escape("Adapter, Inc."), "\"Adapter, Inc.\"");
        assert_eq!(csv_escape("A \"quoted\" value"), "\"A \"\"quoted\"\" value\"");
    }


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
    fn downsample_preserves_each_bucket_duration_and_total_elapsed_time() {
        let values = (1..=1_800).map(|value| value as f64).collect::<Vec<_>>();
        let (averages, durations) = downsample_frame_times(&values, 900);

        assert_eq!(averages.len(), 900);
        assert_eq!(durations.len(), 900);
        assert!((durations.iter().sum::<f64>() - values.iter().sum::<f64>()).abs() < 0.001);
        for (average, duration) in averages.iter().zip(durations.iter()) {
            assert!((*average > 0.0) && (*duration > 0.0));
            assert!(*duration >= *average);
        }
    }

    #[test]
    fn metrics_calculate_average_and_slowest_one_percent() {
        let mut frame_times = vec![10.0; 990];
        frame_times.extend(vec![20.0; 10]);
        let metrics = calculate_metrics(&frame_times).unwrap();
        assert!((metrics.average_fps - (1000.0 / 10.1)).abs() < 0.001);
        assert!((metrics.one_percent_low_fps - 50.0).abs() < 0.001);
        assert!((metrics.one_tenth_percent_low_fps.unwrap() - 50.0).abs() < 0.001);
        assert!((metrics.min_fps - 50.0).abs() < 0.001);
        assert!((metrics.max_fps - 100.0).abs() < 0.001);
        assert!((metrics.p99_frame_time_ms - 10.0).abs() < 0.001);
        assert!((metrics.average_frame_time_ms - 10.1).abs() < 0.001);
    }

    #[test]
    fn metrics_calculate_min_max_and_point_one_percent_low() {
        let mut frame_times = vec![10.0; 9_990];
        frame_times.extend(vec![20.0; 10]);
        let metrics = calculate_metrics(&frame_times).unwrap();

        assert!((metrics.average_fps - (1000.0 / 10.01)).abs() < 0.001);
        assert!((metrics.one_percent_low_fps - (1000.0 / 11.0)).abs() < 0.001);
        assert!((metrics.one_tenth_percent_low_fps.unwrap() - 50.0).abs() < 0.001);
        assert!((metrics.min_fps - 50.0).abs() < 0.001);
        assert!((metrics.max_fps - 100.0).abs() < 0.001);
    }

    #[test]
    fn metrics_hide_point_one_percent_low_for_short_samples() {
        let metrics = calculate_metrics(&vec![16.0; 999]).unwrap();
        assert!(metrics.one_tenth_percent_low_fps.is_none());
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

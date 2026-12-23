//! Low-overhead, one-second hardware telemetry sampling for FPS captures.
//!
//! CPU and system memory are collected through sysinfo. NVIDIA GPU sensors are
//! read through NVML and AMD GPU sensors through the AMD ADLX runtime when the
//! corresponding driver exposes it. Unsupported sensors remain blank.

use std::fs::OpenOptions;
use std::io::{BufWriter, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use sysinfo::{Components, System};

const SAMPLE_INTERVAL: Duration = Duration::from_secs(1);

#[cfg(target_os = "windows")]
use nvml_wrapper::enum_wrappers::device::{Clock, TemperatureSensor};
#[cfg(target_os = "windows")]
use nvml_wrapper::Nvml;
#[cfg(target_os = "windows")]
use adlx_lite::helper::AdlxHelper;

pub struct HardwareSamplerHandle {
    stop: Arc<AtomicBool>,
    worker: Option<JoinHandle<()>>,
}

impl HardwareSamplerHandle {
    pub fn stop_and_join(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

impl Drop for HardwareSamplerHandle {
    fn drop(&mut self) {
        self.stop_and_join();
    }
}

pub fn start_hardware_sampler(path: PathBuf) -> HardwareSamplerHandle {
    let stop = Arc::new(AtomicBool::new(false));
    let thread_stop = Arc::clone(&stop);
    let worker = thread::Builder::new()
        .name("kami-fps-hardware-telemetry".to_string())
        .spawn(move || run_sampler(path, thread_stop))
        .map_err(|error| eprintln!("[KAMI-FPS][hardware] Impossible de démarrer l'échantillonneur: {error}"))
        .ok();
    HardwareSamplerHandle { stop, worker }
}

fn run_sampler(path: PathBuf, stop: Arc<AtomicBool>) {
    let file = match OpenOptions::new().create(true).truncate(true).write(true).open(&path) {
        Ok(file) => file,
        Err(error) => {
            eprintln!("[KAMI-FPS][hardware] Création de {} impossible: {error}", path.display());
            return;
        }
    };
    let mut writer = BufWriter::new(file);
    if writeln!(
        writer,
        "timestamp_ms,cpu_usage_percent,cpu_frequency_mhz,cpu_temperature_celsius,ram_used_bytes,ram_total_bytes,gpu_index,gpu_name,gpu_provider,gpu_usage_percent,gpu_temperature_celsius,gpu_power_watts,gpu_core_clock_mhz,gpu_memory_clock_mhz,gpu_memory_used_bytes,gpu_memory_total_bytes,gpu_fan_percent"
    ).is_err() {
        return;
    }
    let _ = writer.flush();

    let mut system = System::new_all();
    let mut components = Components::new_with_refreshed_list();
    system.refresh_cpu_usage();
    system.refresh_cpu_frequency();
    system.refresh_memory();

    #[cfg(target_os = "windows")]
    let nvml = Nvml::init().ok();
    // ADLX is installed with supported AMD display drivers. Keep one helper
    // alive for the sampler lifetime instead of reinitializing it per sample.
    #[cfg(target_os = "windows")]
    let adlx = AdlxHelper::new().ok();

    while !stop.load(Ordering::Relaxed) {
        thread::sleep(SAMPLE_INTERVAL);
        if stop.load(Ordering::Relaxed) {
            break;
        }

        system.refresh_cpu_usage();
        system.refresh_cpu_frequency();
        system.refresh_memory();
        components.refresh(false);

        let cpu_usage = {
            let cpus = system.cpus();
            if cpus.is_empty() {
                None
            } else {
                let average = cpus.iter().map(|cpu| cpu.cpu_usage() as f64).sum::<f64>() / cpus.len() as f64;
                Some(average.clamp(0.0, 100.0))
            }
        };
        let cpu_frequency = {
            let cpus = system.cpus();
            if cpus.is_empty() {
                None
            } else {
                let average = cpus.iter().map(|cpu| cpu.frequency() as f64).sum::<f64>() / cpus.len() as f64;
                (average > 0.0).then_some(average)
            }
        };
        let cpu_temperature = components.iter()
            .filter(|component| {
                let label = component.label().to_ascii_lowercase();
                label.contains("cpu")
                    || label.contains("package")
                    || label.contains("processor")
                    || label.contains("tctl")
                    || label.contains("tdie")
                    || label.contains("coretemp")
            })
            .filter_map(|component| component.temperature().map(|value| value as f64))
            .filter(|value| value.is_finite())
            .max_by(f64::total_cmp);
        let ram_used = system.used_memory();
        let ram_total = system.total_memory();
        let timestamp_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;

        #[cfg(target_os = "windows")]
        let gpus = {
            let mut detected = nvml.as_ref().map(read_nvidia_gpus).unwrap_or_default();
            let amd_index_offset = detected.len() as u32;
            if let Some(helper) = adlx.as_ref() {
                detected.extend(read_amd_gpus(helper, amd_index_offset));
            }

            // Last-resort Windows fallback: query the OS GPU Engine and GPU
            // Adapter Memory performance counters only when vendor APIs did
            // not return any adapter. The provider is written into the CSV so
            // the UI/history explicitly identifies fallback measurements.
            // Some drivers initialize NVML/ADLX and enumerate the adapter but
            // expose no usable utilization or VRAM counters. In that case the
            // Windows fallback must still run instead of accepting an empty card.
            let needs_windows_fallback = detected.is_empty()
                || detected.iter().all(|gpu| gpu.usage_percent.is_none() && gpu.memory_used_bytes.is_none());
            if needs_windows_fallback {
                let reason = match (nvml.is_some(), adlx.is_some()) {
                    (false, false) => "NVML et ADLX non initialisés",
                    (false, true) => "NVML sans capteurs exploitables",
                    (true, false) => "ADLX sans capteurs exploitables",
                    (true, true) => "NVML et ADLX sans compteurs charge/VRAM",
                };
                eprintln!("[KAMI-FPS][hardware] Aucun compteur charge/VRAM exploitable via NVML/ADLX ({reason}); tentative du fallback Windows Performance Counters.");
                let fallback = read_windows_gpu_counters(reason);
                let fallback_has_metrics = fallback.iter().any(|gpu| gpu.usage_percent.is_some() || gpu.memory_used_bytes.is_some());
                if detected.is_empty() || !fallback_has_metrics {
                    if detected.is_empty() { fallback } else { detected.into_iter().chain(fallback).collect() }
                } else {
                    for fallback_gpu in fallback {
                        if let Some(existing) = detected.iter_mut().find(|gpu| gpu.index == fallback_gpu.index) {
                            existing.usage_percent = existing.usage_percent.or(fallback_gpu.usage_percent);
                            existing.memory_used_bytes = existing.memory_used_bytes.or(fallback_gpu.memory_used_bytes);
                            existing.provider = format!("{} + Windows fallback", existing.provider);
                        } else {
                            detected.push(fallback_gpu);
                        }
                    }
                    detected
                }
            } else {
                detected
            }
        };
        #[cfg(not(target_os = "windows"))]
        let gpus: Vec<GpuSample> = Vec::new();

        if gpus.is_empty() {
            let _ = writeln!(
                writer,
                "{timestamp_ms},{},{},{},{ram_used},{ram_total},,,,,,,,,,,",
                optional_number(cpu_usage),
                optional_number(cpu_frequency),
                optional_number(cpu_temperature),
            );
        } else {
            for gpu in gpus {
                let _ = writeln!(
                    writer,
                    "{timestamp_ms},{},{},{},{ram_used},{ram_total},{},{},{},{},{},{},{},{},{},{},{}",
                    optional_number(cpu_usage),
                    optional_number(cpu_frequency),
                    optional_number(cpu_temperature),
                    gpu.index,
                    csv_escape(&gpu.name),
                    gpu.provider.as_str(),
                    optional_number(gpu.usage_percent),
                    optional_number(gpu.temperature_celsius),
                    optional_number(gpu.power_watts),
                    optional_number(gpu.core_clock_mhz),
                    optional_number(gpu.memory_clock_mhz),
                    optional_integer(gpu.memory_used_bytes),
                    optional_integer(gpu.memory_total_bytes),
                    optional_number(gpu.fan_percent),
                );
            }
        }
        let _ = writer.flush();
    }
}

#[derive(Default)]
struct GpuSample {
    index: u32,
    name: String,
    provider: String,
    usage_percent: Option<f64>,
    temperature_celsius: Option<f64>,
    power_watts: Option<f64>,
    core_clock_mhz: Option<f64>,
    memory_clock_mhz: Option<f64>,
    memory_used_bytes: Option<u64>,
    memory_total_bytes: Option<u64>,
    fan_percent: Option<f64>,
}

#[cfg(target_os = "windows")]
fn read_nvidia_gpus(nvml: &Nvml) -> Vec<GpuSample> {
    let Ok(count) = nvml.device_count() else {
        return Vec::new();
    };
    (0..count)
        .filter_map(|index| {
            let device = nvml.device_by_index(index).ok()?;
            let utilization = device.utilization_rates().ok();
            let memory = device.memory_info().ok();
            Some(GpuSample {
                index,
                name: device.name().unwrap_or_else(|_| format!("NVIDIA GPU {index}")),
                provider: "NVIDIA NVML".to_string(),
                usage_percent: utilization.map(|value| value.gpu as f64),
                temperature_celsius: device.temperature(TemperatureSensor::Gpu).ok().map(|value| value as f64),
                power_watts: device.power_usage().ok().map(|value| value as f64 / 1000.0),
                core_clock_mhz: device.clock_info(Clock::Graphics).ok().map(|value| value as f64),
                memory_clock_mhz: device.clock_info(Clock::Memory).ok().map(|value| value as f64),
                memory_used_bytes: memory.as_ref().map(|value| value.used),
                memory_total_bytes: memory.as_ref().map(|value| value.total),
                fan_percent: device.fan_speed(0).ok().map(|value| value as f64),
            })
        })
        .collect()
}


/// Read AMD GPU telemetry through the ADLX runtime shipped with AMD display
/// drivers. Every optional metric is queried only when the driver reports it
/// as supported; unsupported values stay empty in the CSV.
#[cfg(target_os = "windows")]
fn read_amd_gpus(helper: &AdlxHelper, index_offset: u32) -> Vec<GpuSample> {
    let system = helper.system();
    let Ok(gpus) = system.gpus() else {
        return Vec::new();
    };
    let Ok(performance) = system.performance_monitoring_services() else {
        return Vec::new();
    };

    let mut samples = Vec::new();
    for position in 0..gpus.size() {
        let Ok(gpu) = gpus.at(position) else { continue; };
        // ADLX exposes VendorId as a string (not a numeric PCI ID).
        // AMD drivers commonly report "Advanced Micro Devices, Inc.".
        let is_amd = gpu.vendor_id().ok().is_some_and(|vendor| {
            let vendor = vendor.to_ascii_lowercase();
            vendor.contains("amd") || vendor.contains("advanced micro devices")
        });
        if !is_amd {
            continue;
        }
        let Ok(metrics) = performance.current_gpu_metrics(&gpu) else { continue; };
        let support = performance.supported_gpu_metrics(&gpu).ok();

        let usage_supported = support.as_ref().and_then(|s| s.is_supported_gpu_usage().ok()).unwrap_or(false);
        let core_clock_supported = support.as_ref().and_then(|s| s.is_supported_gpu_clock_speed().ok()).unwrap_or(false);
        let memory_clock_supported = support.as_ref().and_then(|s| s.is_supported_gpu_vram_clock_speed().ok()).unwrap_or(false);
        let temperature_supported = support.as_ref().and_then(|s| s.is_supported_gpu_temperature().ok()).unwrap_or(false);
        let board_power_supported = support.as_ref().and_then(|s| s.is_supported_gpu_total_board_power().ok()).unwrap_or(false);
        let power_supported = support.as_ref().and_then(|s| s.is_supported_gpu_power().ok()).unwrap_or(false);
        let vram_supported = support.as_ref().and_then(|s| s.is_supported_gpu_vram().ok()).unwrap_or(false);
        let usage_percent = usage_supported.then(|| metrics.usage().ok()).flatten();
        let core_clock_mhz = core_clock_supported.then(|| metrics.clock_speed().ok().map(|value| value as f64)).flatten();
        let memory_clock_mhz = memory_clock_supported.then(|| metrics.vram_clock_speed().ok().map(|value| value as f64)).flatten();
        let temperature_celsius = temperature_supported.then(|| metrics.temperature().ok()).flatten();
        let power_watts = if board_power_supported {
            metrics.total_board_power().ok()
        } else if power_supported {
            metrics.power().ok()
        } else {
            None
        };
        // ADLX reports VRAM use in MB. Store bytes to keep the CSV schema
        // consistent with the NVIDIA NVML provider.
        let memory_used_bytes = vram_supported
            .then(|| metrics.vram().ok().filter(|value| *value >= 0).map(|value| value as u64 * 1024 * 1024))
            .flatten();

        samples.push(GpuSample {
            index: index_offset + position as u32,
            name: gpu.name().map(str::to_string).unwrap_or_else(|_| format!("AMD GPU {}", position)),
            provider: "AMD ADLX".to_string(),
            usage_percent,
            temperature_celsius,
            power_watts,
            core_clock_mhz,
            memory_clock_mhz,
            memory_used_bytes,
            // ADLX's metrics interface exposes VRAM use, but the total VRAM
            // capacity is intentionally left blank until its units are verified.
            memory_total_bytes: None,
            // ADLX fan speed is reported in RPM, not percent; don't mislabel it.
            fan_percent: None,
        });
    }
    samples
}


/// Last-resort GPU telemetry using Windows' built-in performance counters.
/// This fallback is deliberately limited to utilization and dedicated memory:
/// Windows does not expose reliable generic temperature/power/clock/fan values.
#[cfg(target_os = "windows")]
fn read_windows_gpu_counters(reason: &str) -> Vec<GpuSample> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;


    let unavailable = |detail: &str| vec![GpuSample {
        index: 0,
        name: "GPU (Windows — capteurs indisponibles)".to_string(),
        provider: format!("Fallback Windows indisponible — {reason}: {detail}"),
        usage_percent: None,
        temperature_celsius: None,
        power_watts: None,
        core_clock_mhz: None,
        memory_clock_mhz: None,
        memory_used_bytes: None,
        memory_total_bytes: None,
        fan_percent: None,
    }];

    // Get-Counter exposes the same GPU Engine and GPU Adapter Memory counters
    // used by Windows Task Manager. Query wildcard instances and aggregate
    // engine utilization / dedicated-memory segments by adapter LUID.
    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$Error.Clear()
$items = @{}
$usage = Get-Counter -Counter '\GPU Engine(*)\Utilization Percentage' -ErrorAction SilentlyContinue
if ($usage) {
  foreach ($sample in $usage.CounterSamples) {
    $path = [string]$sample.Path
    if ($path -match 'luid_(0x)?([0-9a-fA-F]+)_(0x)?([0-9a-fA-F]+)_phys_(\d+)') {
      $key = "$($Matches[2])_$($Matches[4])_$($Matches[5])"
      if (-not $items.ContainsKey($key)) { $items[$key] = @{ Luid="$($Matches[2])_$($Matches[4])"; Phys=[int]$Matches[5]; Usage=0.0; Memory=0.0; MemoryTotal=0.0; HasUsage=$false; HasMemory=$false; HasMemoryTotal=$false } }
      if ($sample.CookedValue -ge 0) {
        $items[$key].Usage += [double]$sample.CookedValue
        $items[$key].HasUsage = $true
      }
    }
  }
}
# Prefer the localized-independent WMI performance class. DedicatedUsage
# is already expressed in bytes and its instance Name contains the adapter LUID.
$memoryRows = Get-CimInstance -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory -ErrorAction SilentlyContinue
if ($memoryRows) {
  foreach ($sample in $memoryRows) {
    $path = [string]$sample.Name
    if ($path -match 'luid_(0x)?([0-9a-fA-F]+)_(0x)?([0-9a-fA-F]+)_phys_(\d+)') {
      $key = "$($Matches[2])_$($Matches[4])_$($Matches[5])"
      if (-not $items.ContainsKey($key)) { $items[$key] = @{ Luid="$($Matches[2])_$($Matches[4])"; Phys=[int]$Matches[5]; Usage=0.0; Memory=0.0; MemoryTotal=0.0; HasUsage=$false; HasMemory=$false; HasMemoryTotal=$false } }
      $dedicated = $sample.DedicatedUsage
      if ($null -ne $dedicated -and [double]$dedicated -ge 0) {
        $items[$key].Memory += [double]$dedicated
        $items[$key].HasMemory = $true
      }
      $dedicatedLimit = $sample.DedicatedLimit
      if ($null -ne $dedicatedLimit -and [double]$dedicatedLimit -gt 0) {
        $items[$key].MemoryTotal = [double]$dedicatedLimit
        $items[$key].HasMemoryTotal = $true
      }
    }
  }
}

# If the WMI class is not exposed by this Windows build/driver, fall back to
# the classic performance counter as a secondary source.
if (-not ($items.Values | Where-Object { $_.HasMemory })) {
  $memory = Get-Counter -Counter '\GPU Adapter Memory(*)\Dedicated Usage' -ErrorAction SilentlyContinue
  if ($memory) {
    foreach ($sample in $memory.CounterSamples) {
      $path = [string]$sample.Path
      if ($path -match 'luid_(0x)?([0-9a-fA-F]+)_(0x)?([0-9a-fA-F]+)_phys_(\d+)') {
        $key = "$($Matches[2])_$($Matches[4])_$($Matches[5])"
        if (-not $items.ContainsKey($key)) { $items[$key] = @{ Luid="$($Matches[2])_$($Matches[4])"; Phys=[int]$Matches[5]; Usage=0.0; Memory=0.0; MemoryTotal=0.0; HasUsage=$false; HasMemory=$false; HasMemoryTotal=$false } }
        if ($sample.CookedValue -ge 0) {
          $items[$key].Memory += [double]$sample.CookedValue
          $items[$key].HasMemory = $true
        }
      }
    }
  }
}
$result = @($items.Values | ForEach-Object {
  [PSCustomObject]@{
    name = "GPU $($_.Phys) (Windows)"
    luid = $_.Luid
    physical_index = $_.Phys
    usage_percent = if ($_.HasUsage) { [Math]::Min(100.0, $_.Usage) } else { $null }
    memory_used_bytes = if ($_.HasMemory) { [UInt64][Math]::Max(0, $_.Memory) } else { $null }
    memory_total_bytes = if ($_.HasMemoryTotal) { [UInt64][Math]::Max(0, $_.MemoryTotal) } else { $null }
  }
})
ConvertTo-Json -InputObject $result -Compress -Depth 3
"#;

    let output = Command::new("powershell.exe")
        .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .output();

    let Ok(output) = output else {
        eprintln!("[KAMI-FPS][hardware] Fallback Windows impossible à lancer: {output:?}");
        return unavailable("impossible de lancer PowerShell");
    };
    if !output.status.success() {
        eprintln!(
            "[KAMI-FPS][hardware] Fallback Windows en erreur (code {:?}): {}",
            output.status.code(),
            String::from_utf8_lossy(&output.stderr).trim()
        );
        return unavailable("PowerShell a retourné une erreur");
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let parsed: serde_json::Value = match serde_json::from_str(stdout.trim()) {
        Ok(value) => value,
        Err(error) => {
            eprintln!("[KAMI-FPS][hardware] Réponse fallback Windows illisible: {error}; sortie={}", stdout.trim());
            return unavailable("réponse PowerShell illisible");
        }
    };
    let rows = parsed.as_array().cloned().or_else(|| {
        (!parsed.is_null()).then_some(vec![parsed])
    }).unwrap_or_default();

    let samples = rows.into_iter().filter_map(|row| {
        let usage_percent = row.get("usage_percent").and_then(serde_json::Value::as_f64);
        let memory_used_bytes = row.get("memory_used_bytes").and_then(serde_json::Value::as_u64);
        let memory_total_bytes = row.get("memory_total_bytes").and_then(serde_json::Value::as_u64);
        let physical_index = row.get("physical_index").and_then(serde_json::Value::as_u64).unwrap_or(0) as u32;
        Some(GpuSample {
            index: physical_index,
            name: row.get("name").and_then(serde_json::Value::as_str).unwrap_or("GPU (Windows)").to_string(),
            provider: format!("Windows Performance Counters — fallback ({reason})"),
            usage_percent,
            temperature_celsius: None,
            power_watts: None,
            core_clock_mhz: None,
            memory_clock_mhz: None,
            memory_used_bytes,
            memory_total_bytes,
            fan_percent: None,
        })
    }).collect::<Vec<_>>();

    if samples.is_empty() {
        eprintln!("[KAMI-FPS][hardware] Fallback Windows tenté ({reason}), mais aucun compteur GPU exploitable n'est exposé par ce système/pilote.");
        return unavailable("aucun compteur GPU exposé par Windows ou le pilote");
    } else {
        let memory_count = samples.iter().filter(|gpu| gpu.memory_used_bytes.is_some()).count();
        eprintln!("[KAMI-FPS][hardware] Fallback Windows actif ({reason}): {} adaptateur(s), VRAM dédiée disponible pour {memory_count}.", samples.len());
    }
    samples
}

fn optional_number(value: Option<f64>) -> String {
    value.filter(|value| value.is_finite())
        .map(|value| format!("{value:.3}"))
        .unwrap_or_default()
}

fn optional_integer(value: Option<u64>) -> String {
    value.map(|value| value.to_string()).unwrap_or_default()
}

fn csv_escape(value: &str) -> String {
    if value.contains(',') || value.contains('"') || value.contains('\n') || value.contains('\r') {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

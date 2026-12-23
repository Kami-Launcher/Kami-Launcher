//! Low-overhead, one-second hardware telemetry sampling for FPS captures.
//!
//! CPU and system memory are collected through sysinfo. NVIDIA GPU sensors are
//! read through NVML when the NVIDIA driver exposes nvml.dll. Unsupported
//! sensors remain blank rather than being estimated.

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
        let gpus = nvml.as_ref().map(read_nvidia_gpus).unwrap_or_default();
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
                    "NVIDIA NVML",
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

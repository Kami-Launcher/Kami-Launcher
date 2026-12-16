//! Journal of everything that touches Epic Games (games found, launches, EGData errors), to understand a failure afterwards.
//! Windows: %LOCALAPPDATA%\KamiLauncher\logs\Epic.log. API keys are never written here.
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;

const MAX_BYTES: u64 = 512 * 1024;
static WRITING: Mutex<()> = Mutex::new(());
static LAST_SCAN: Mutex<String> = Mutex::new(String::new());

fn folder() -> PathBuf {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("KamiLauncher")
        .join("logs")
}

pub fn log(message: &str) {
    let _guard = WRITING.lock();
    let dir = folder();
    if fs::create_dir_all(&dir).is_err() {
        return;
    }
    let path = dir.join("Epic.log");
    // One previous file is kept, so the journal never grows without limit.
    if fs::metadata(&path).map(|meta| meta.len() > MAX_BYTES).unwrap_or(false) {
        let _ = fs::rename(&path, dir.join("Epic.old.log"));
    }
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(file, "[{}] {message}", chrono::Local::now().format("%Y-%m-%d %H:%M:%S"));
    }
}

/// The library is scanned every few seconds: its result is only written when it changes.
pub fn log_scan(summary: String) {
    if let Ok(mut last) = LAST_SCAN.lock() {
        if *last == summary {
            return;
        }
        last.clone_from(&summary);
    }
    log(&summary);
}

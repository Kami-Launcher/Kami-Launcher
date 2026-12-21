//! Native Windows Replay capture.
//!
//! Video: Desktop Duplication (`ddagrab`), then Windows.Graphics.Capture
//! (`gfxcapture`, FFmpeg 8.1+), then GDI, encoded by the GPU when possible.
//! Audio: WASAPI only (loopback + microphone), mixed onto one clock and sent to
//! FFmpeg as a single 4-channel stream, written out as separate tracks
//! `[mix, system, microphone]`, the same layout as macOS.

use std::io::Write;
use std::process::ChildStdin;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use wasapi::{Device, DeviceEnumerator, Direction, SampleType, StreamMode, WaveFormat};

use crate::audio_timeline::{interleave, Track, SAMPLE_RATE};

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Runs `work` on a fresh thread with COM initialised (callers may be STA).
fn with_com<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    thread::spawn(move || {
        if wasapi::initialize_mta().is_err() {
            return None;
        }
        let result = work();
        unsafe { wasapi::deinitialize() };
        Some(result)
    })
    .join()
    .ok()
    .flatten()
}

fn devices(direction: Direction) -> Vec<(String, Device)> {
    let Ok(enumerator) = DeviceEnumerator::new() else { return Vec::new() };
    let Ok(collection) = enumerator.get_device_collection(direction) else { return Vec::new() };
    let count = collection.get_nbr_devices().unwrap_or(0);
    (0..count)
        .filter_map(|index| collection.get_device_at_index(index).ok())
        .filter_map(|device| Some((device.get_friendlyname().ok()?, device)))
        .collect()
}

/// Exact name first, then prefix: settings saved by the old DirectShow code may
/// hold names truncated by Windows.
fn find_device(direction: Direction, wanted: &str) -> Option<Device> {
    let wanted = wanted.trim().to_lowercase();
    let mut all = devices(direction);
    let index = all
        .iter()
        .position(|(name, _)| name.to_lowercase() == wanted)
        .or_else(|| {
            all.iter().position(|(name, _)| {
                let name = name.to_lowercase();
                name.starts_with(&wanted) || (name.len() >= 20 && wanted.starts_with(&name))
            })
        })?;
    Some(all.swap_remove(index).1)
}

fn device_names(direction: Direction) -> Vec<String> {
    with_com(move || {
        let mut names: Vec<String> = devices(direction).into_iter().map(|(name, _)| name).collect();
        names.dedup();
        names
    })
    .unwrap_or_default()
}

pub fn list_microphones() -> Vec<String> {
    device_names(Direction::Capture)
}

pub fn list_outputs() -> Vec<String> {
    device_names(Direction::Render)
}

#[derive(Clone)]
pub enum Source {
    /// Loopback of the default output, following headset/speaker switches.
    DefaultOutput,
    /// Loopback of a named output (or a legacy virtual capture device).
    Output(String),
    Microphone(String),
}

fn open_device(source: &Source) -> Result<Device, String> {
    let default_output = || {
        DeviceEnumerator::new()
            .and_then(|e| e.get_default_device(Direction::Render))
            .map_err(|e| format!("aucune sortie audio : {e:?}"))
    };
    match source {
        Source::DefaultOutput => default_output(),
        Source::Output(name) => find_device(Direction::Render, name)
            .or_else(|| find_device(Direction::Capture, name))
            .map_or_else(default_output, Ok),
        Source::Microphone(name) => find_device(Direction::Capture, name)
            .ok_or_else(|| format!("microphone « {name} » introuvable")),
    }
}

/// One capture session. Returns `Ok` when asked to stop or when the default
/// output changed, `Err` when the device failed.
fn capture_once(
    source: &Source,
    stop: &AtomicBool,
    healthy: &dyn Fn(),
    sink: &mut dyn FnMut(&[f32]),
) -> Result<(), String> {
    let device = open_device(source)?;
    let device_id = device.get_id().ok();
    let mut client = device.get_iaudioclient().map_err(|e| format!("{e:?}"))?;
    let format = WaveFormat::new(32, 32, SampleType::Float, SAMPLE_RATE, 2, None);
    // 200 ms of device buffer survives CPU spikes while a game is running.
    let mode = StreamMode::PollingShared { autoconvert: true, buffer_duration_hns: 2_000_000 };
    client
        .initialize_client(&format, Direction::Capture, mode, None)
        .map_err(|e| format!("ouverture refusée (vérifiez la confidentialité Windows) : {e:?}"))?;
    let capture = client.get_audiocaptureclient().map_err(|e| format!("{e:?}"))?;
    client.start_stream().map_err(|e| format!("{e:?}"))?;
    healthy();

    let block = format.get_blockalign() as usize;
    let mut bytes = Vec::new();
    let mut samples = Vec::new();
    let mut checked = Instant::now();
    while !stop.load(Ordering::Acquire) {
        // Checked even while audio is playing, to follow a headset switch.
        if matches!(source, Source::DefaultOutput) && checked.elapsed() > Duration::from_secs(2) {
            checked = Instant::now();
            if open_device(source).ok().and_then(|d| d.get_id().ok()) != device_id {
                break;
            }
        }
        let frames = capture.get_next_packet_size().map_err(|e| format!("{e:?}"))?.unwrap_or(0);
        if frames > 0 {
            bytes.resize(frames as usize * block, 0);
            let (read, info) = capture.read_from_device(&mut bytes).map_err(|e| format!("{e:?}"))?;
            samples.clear();
            samples.extend(bytes[..read as usize * block].chunks_exact(4).map(|c| {
                if info.flags.silent { 0.0 } else { f32::from_le_bytes([c[0], c[1], c[2], c[3]]) }
            }));
            sink(&samples);
            continue;
        }
        thread::sleep(Duration::from_millis(5));
    }
    let _ = client.stop_stream();
    Ok(())
}

/// Captures until stopped, reopening the device after unplugs or format changes.
fn spawn_source(
    source: Source,
    stop: Arc<AtomicBool>,
    error: Arc<Mutex<Option<String>>>,
    mut sink: impl FnMut(&[f32]) + Send + 'static,
) -> JoinHandle<()> {
    thread::spawn(move || {
        if wasapi::initialize_mta().is_err() {
            *lock(&error) = Some("initialisation COM impossible".into());
            return;
        }
        while !stop.load(Ordering::Acquire) {
            let healthy = || *lock(&error) = None;
            if let Err(message) = capture_once(&source, &stop, &healthy, &mut sink) {
                *lock(&error) = Some(message);
                thread::sleep(Duration::from_millis(700));
            }
        }
        unsafe { wasapi::deinitialize() };
    })
}

/// Live audio for one FFmpeg process. Dropping it stops every thread; kill
/// FFmpeg first so a blocked pipe write returns.
pub struct AudioSession {
    stop: Arc<AtomicBool>,
    threads: Vec<JoinHandle<()>>,
    system_error: Arc<Mutex<Option<String>>>,
    mic_error: Arc<Mutex<Option<String>>>,
}

impl AudioSession {
    pub fn start(mut pipe: ChildStdin, system: Option<Source>, microphone: Option<Source>) -> Self {
        let stop = Arc::new(AtomicBool::new(false));
        let system_error = Arc::new(Mutex::new(None));
        let mic_error = Arc::new(Mutex::new(None));
        let system_track = Arc::new(Mutex::new(Track::default()));
        let mic_track = Arc::new(Mutex::new(Track::default()));
        let mut threads = Vec::new();

        for (source, track, error) in [
            (system, &system_track, &system_error),
            (microphone, &mic_track, &mic_error),
        ] {
            if let Some(source) = source {
                let track = Arc::clone(track);
                threads.push(spawn_source(source, stop.clone(), error.clone(), move |samples| {
                    lock(&track).push(samples)
                }));
            }
        }

        let writer_stop = stop.clone();
        threads.push(thread::spawn(move || {
            // Larger than the pipe buffer: returns once FFmpeg really reads, so
            // time zero of the audio matches the start of the FFmpeg session.
            let prologue = SAMPLE_RATE / 100;
            if pipe.write_all(&vec![0u8; prologue * 16]).is_err() {
                return;
            }
            lock(&system_track).reset();
            lock(&mic_track).reset();
            let start = Instant::now();
            let mut written = prologue;
            let mut out = Vec::new();
            while !writer_stop.load(Ordering::Acquire) {
                thread::sleep(Duration::from_millis(10));
                let due = prologue
                    + (start.elapsed().as_micros() as usize).saturating_mul(SAMPLE_RATE / 1000) / 1000;
                let frames = due.saturating_sub(written).min(SAMPLE_RATE);
                out.clear();
                interleave(&mut lock(&system_track), &mut lock(&mic_track), frames, &mut out);
                if pipe.write_all(&out).is_err() {
                    break;
                }
                written += frames;
            }
        }));

        Self { stop, threads, system_error, mic_error }
    }

    /// Current device problem, if any. Video keeps recording meanwhile.
    pub fn warning(&self) -> Option<String> {
        if let Some(error) = lock(&self.mic_error).as_ref() {
            return Some(format!("Microphone : {error}"));
        }
        lock(&self.system_error).as_ref().map(|error| format!("Son du PC : {error}"))
    }
}

impl Drop for AudioSession {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        for handle in self.threads.drain(..) {
            let _ = handle.join();
        }
    }
}

struct MicTest {
    stop: Arc<AtomicBool>,
    thread: JoinHandle<()>,
    level: Arc<AtomicU32>,
}

static MIC_TEST: Mutex<Option<MicTest>> = Mutex::new(None);

pub fn start_microphone_test(name: &str) -> Result<(), String> {
    stop_microphone_test();
    let stop = Arc::new(AtomicBool::new(false));
    let error = Arc::new(Mutex::new(None));
    let level = Arc::new(AtomicU32::new(0));
    let received = Arc::new(AtomicBool::new(false));
    let (sink_level, sink_received) = (level.clone(), received.clone());
    let source = Source::Microphone(name.to_string());
    let handle = spawn_source(source, stop.clone(), error.clone(), move |samples| {
        if samples.is_empty() {
            return;
        }
        let power = samples.iter().map(|v| v * v).sum::<f32>() / samples.len() as f32;
        sink_level.store(power.sqrt().clamp(0.0, 1.0).to_bits(), Ordering::Release);
        sink_received.store(true, Ordering::Release);
    });
    let started = Instant::now();
    while !received.load(Ordering::Acquire) {
        let failure = lock(&error).clone();
        if failure.is_some() || started.elapsed() > Duration::from_secs(5) {
            stop.store(true, Ordering::Release);
            let _ = handle.join();
            return Err(failure.unwrap_or_else(|| {
                "Le microphone n'a fourni aucun signal. Vérifiez les autorisations Windows.".into()
            }));
        }
        thread::sleep(Duration::from_millis(20));
    }
    *lock(&MIC_TEST) = Some(MicTest { stop, thread: handle, level });
    Ok(())
}

pub fn microphone_test_level() -> Option<f32> {
    lock(&MIC_TEST).as_ref().map(|test| f32::from_bits(test.level.load(Ordering::Acquire)))
}

pub fn stop_microphone_test() {
    let test = lock(&MIC_TEST).take();
    if let Some(test) = test {
        test.stop.store(true, Ordering::Release);
        let _ = test.thread.join();
    }
}

/// FFmpeg input for the mixed pipe fed by [`AudioSession`].
pub fn audio_input_args() -> Vec<String> {
    ["-thread_queue_size", "1024", "-probesize", "32", "-analyzeduration", "0",
     "-f", "f32le", "-ar", "48000", "-ac", "4", "-i", "pipe:0"]
        .map(String::from)
        .to_vec()
}

/// Filter chain and `-map`/codec arguments turning input `index` into tracks.
pub fn audio_output_args(index: usize, system: bool, mic: bool, denoise: bool) -> (String, Vec<String>) {
    let sys_pan = "pan=stereo|c0=c0|c1=c1";
    let clean = if denoise { ",highpass=f=80,afftdn=nf=-25" } else { "" };
    let mic_pan = format!("pan=stereo|c0=c2|c1=c3{clean}");
    let (chain, tracks): (String, Vec<(&str, &str)>) = match (system, mic) {
        (true, true) => (
            format!(
                "[{index}:a]asplit=2[in_sys][in_mic];\
                 [in_sys]{sys_pan},asplit=2[sys_mix][sys];\
                 [in_mic]{mic_pan},asplit=2[mic_mix][mic];\
                 [sys_mix][mic_mix]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.95:level=false[mix]"
            ),
            vec![("mix", "Son + microphone"), ("sys", "Son de l'ordinateur"), ("mic", "Microphone")],
        ),
        (true, false) => (format!("[{index}:a]{sys_pan}[sys]"), vec![("sys", "Son de l'ordinateur")]),
        _ => (format!("[{index}:a]{mic_pan}[mic]"), vec![("mic", "Microphone")]),
    };
    let mut args = Vec::new();
    for (position, (label, title)) in tracks.iter().enumerate() {
        args.extend(["-map".to_string(), format!("[{label}]")]);
        for key in ["title", "handler_name"] {
            args.extend([format!("-metadata:s:a:{position}"), format!("{key}={title}")]);
        }
    }
    args.extend(["-c:a", "aac", "-b:a", "160k", "-disposition:a:0", "default"].map(String::from));
    (chain, args)
}

pub struct VideoCandidate {
    pub label: String,
    /// `-init_hw_device` and, for GDI, the video input.
    pub input: Vec<String>,
    /// Filter chain ending in `[vout]`.
    pub chain: String,
    pub encoder: Vec<String>,
}

/// Every video pipeline worth trying, cheapest first. `encoders` holds
/// `(label, family, args)`; `scale` is only set when downscaling is needed.
pub fn video_candidates(
    fps: u32,
    cursor: bool,
    scale: Option<&str>,
    cq: &str,
    encoders: &[(&'static str, &'static str, Vec<String>)],
) -> Vec<VideoCandidate> {
    let cursor = u8::from(cursor);
    let sources = [
        ("DDA", format!("ddagrab=output_idx=0:framerate={fps}:draw_mouse={cursor}")),
        // Not a constant-rate source, hence the fps filter.
        ("WGC", format!("gfxcapture=monitor_idx=0:max_framerate={fps}:capture_cursor={cursor},fps={fps}")),
    ];
    let d3d = || vec!["-init_hw_device".to_string(), "d3d11va".to_string()];
    let mut out = Vec::new();
    let mut add = |label: String, input: Vec<String>, chain: String, family: &str, args: &[String]| {
        let mut encoder = args.to_vec();
        if family == "amf" {
            encoder.extend(["-rc", "cqp", "-qp_i", cq, "-qp_p", cq].map(String::from));
        }
        out.push(VideoCandidate { label, input, chain: format!("{chain},setpts=PTS-STARTPTS[vout]"), encoder });
    };
    if scale.is_none() {
        for (name, source) in &sources {
            for (label, family, args) in encoders {
                let chain = match *family {
                    "nvenc" | "amf" => source.clone(),
                    "qsv" => format!("{source},hwmap=derive_device=qsv,format=qsv"),
                    _ => continue,
                };
                add(format!("{name}+{label} zero-copy"), d3d(), chain, family, args);
            }
        }
    }
    let scale = scale.map(|s| format!("{s},")).unwrap_or_default();
    for (name, source) in &sources {
        for (label, family, args) in encoders {
            let pix = if *family == "qsv" { "nv12" } else { "yuv420p" };
            let chain = format!("{source},hwdownload,format=bgra,{scale}format={pix}");
            add(format!("{name}+{label}"), d3d(), chain, family, args);
        }
    }
    for (label, family, args) in encoders {
        let pix = if *family == "qsv" { "nv12" } else { "yuv420p" };
        let input = ["-f", "gdigrab", "-thread_queue_size", "256", "-framerate", &fps.to_string(),
                     "-draw_mouse", &cursor.to_string(), "-i", "desktop"]
            .map(String::from)
            .to_vec();
        add(format!("GDI+{label}"), input, format!("[0:v]{scale}format={pix}"), family, args);
    }
    out
}

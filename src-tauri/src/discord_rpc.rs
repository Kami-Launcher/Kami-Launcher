use serde_json::json;
#[cfg(target_os = "windows")]
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
#[cfg(unix)]
use std::os::unix::net::UnixStream;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(target_os = "windows")]
type IpcStream = File;
#[cfg(unix)]
type IpcStream = UnixStream;

use crate::models::{DiscordRpcStatus, GameDiscordRpcProfile};

/// GitHub-hosted artwork placeholders. Add the PNG files at these paths to activate them.
pub fn launcher_image_url(theme: &str) -> &'static str {
    if theme.eq_ignore_ascii_case("light") {
        "https://raw.githubusercontent.com/LeNomade75/Kami-Launcher/feature/discord-rpc-egdata-optimizations/assets/discord-rpc/launcher-light.png"
    } else {
        "https://raw.githubusercontent.com/LeNomade75/Kami-Launcher/feature/discord-rpc-egdata-optimizations/assets/discord-rpc/launcher-dark.png"
    }
}

pub fn small_image_url(theme: &str) -> &'static str {
    if theme.eq_ignore_ascii_case("light") {
        "https://raw.githubusercontent.com/LeNomade75/Kami-Launcher/feature/discord-rpc-egdata-optimizations/assets/discord-rpc/small-light.png"
    } else {
        "https://raw.githubusercontent.com/LeNomade75/Kami-Launcher/feature/discord-rpc-egdata-optimizations/assets/discord-rpc/small-dark.png"
    }
}

/// Application ID Discord conservé pour l'intégration Kami Launcher sur le portail développeur Discord.
pub const DEFAULT_DISCORD_CLIENT_ID: &str = "1582047517388968051";
pub const DISCORD_INVITE_URL: &str = "https://discord.gg/tMqwcEmC9W";
pub const GAME_LAUNCHER_WEBSITE_URL: &str = "https://github.com/LeNomade75/game-launcher";

#[derive(Clone, Debug, PartialEq, Eq)]
struct DiscordRpcAssets {
    launcher_image_url: String,
    shortcut_image_url: String,
    game_art_url: Option<String>,
    use_game_art: bool,
}

struct DiscordRpcState {
    pipe: Option<IpcStream>,
    connected_client_id: String,
    last_game: Option<String>,
    last_profile: Option<GameDiscordRpcProfile>,
    last_assets: Option<DiscordRpcAssets>,
    session_start_unix: Option<u64>,
    connected: bool,
    status: String,
    seq: u64,
}

impl Default for DiscordRpcState {
    fn default() -> Self {
        Self {
            pipe: None,
            connected_client_id: String::new(),
            last_game: None,
            last_profile: None,
            last_assets: None,
            session_start_unix: None,
            connected: false,
            status: "Désactivé".to_string(),
            seq: 1,
        }
    }
}

static RPC_STATE: OnceLock<Mutex<DiscordRpcState>> = OnceLock::new();

fn state_mutex() -> &'static Mutex<DiscordRpcState> {
    RPC_STATE.get_or_init(|| Mutex::new(DiscordRpcState::default()))
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn encode_ipc_frame(opcode: u32, payload: &str) -> Vec<u8> {
    let bytes = payload.as_bytes();
    let len = bytes.len() as u32;
    let mut frame = Vec::with_capacity(8 + bytes.len());
    frame.extend_from_slice(&opcode.to_le_bytes());
    frame.extend_from_slice(&len.to_le_bytes());
    frame.extend_from_slice(bytes);
    frame
}

fn read_ipc_frame(file: &mut IpcStream) -> Option<(u32, String)> {
    let mut header = [0u8; 8];
    file.read_exact(&mut header).ok()?;
    let opcode = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if len == 0 || len > 512 * 1024 {
        return None;
    }
    let mut body = vec![0u8; len];
    file.read_exact(&mut body).ok()?;
    Some((opcode, String::from_utf8_lossy(&body).to_string()))
}

#[cfg(target_os = "windows")]
fn try_connect_pipe(client_id: &str) -> Result<IpcStream, String> {
    for idx in 0..=9 {
        let pipe_path = format!(r"\\.\pipe\discord-ipc-{idx}");
        let Ok(mut file) = OpenOptions::new().read(true).write(true).open(&pipe_path) else {
            continue;
        };

        let handshake = json!({
            "v": 1,
            "client_id": client_id,
        })
        .to_string();
        let frame = encode_ipc_frame(0, &handshake);
        if file.write_all(&frame).is_err() || file.flush().is_err() {
            continue;
        }
        if let Some((op, _body)) = read_ipc_frame(&mut file) {
            if op == 1 {
                return Ok(file);
            }
        }
    }
    Err("Discord non détecté en cours d'exécution".to_string())
}

#[cfg(unix)]
fn try_connect_pipe(client_id: &str) -> Result<IpcStream, String> {
    let base_dirs: Vec<String> = [
        std::env::var("XDG_RUNTIME_DIR").ok(),
        std::env::var("TMPDIR").ok(),
        Some("/tmp".to_string()),
    ]
    .into_iter()
    .flatten()
    .collect();

    for dir in base_dirs {
        let clean_dir = dir.trim_end_matches('/');
        for idx in 0..=9 {
            let sock_path = format!("{clean_dir}/discord-ipc-{idx}");
            let Ok(mut stream) = UnixStream::connect(&sock_path) else {
                continue;
            };
            let handshake = json!({
                "v": 1,
                "client_id": client_id,
            })
            .to_string();
            let frame = encode_ipc_frame(0, &handshake);
            if stream.write_all(&frame).is_err() || stream.flush().is_err() {
                continue;
            }
            if let Some((op, _body)) = read_ipc_frame(&mut stream) {
                if op == 1 {
                    return Ok(stream);
                }
            }
        }
    }
    Err("Discord non détecté en cours d'exécution".to_string())
}

pub fn build_activity_json(active_game: Option<&str>, start_unix: Option<u64>, clear: bool) -> serde_json::Value {
    build_activity_json_with_profile(active_game, start_unix, clear, None)
}

pub fn build_activity_json_with_profile(active_game: Option<&str>, start_unix: Option<u64>, clear: bool, profile: Option<&GameDiscordRpcProfile>) -> serde_json::Value {
    build_activity_json_with_assets(active_game, start_unix, clear, profile, "", "", None, false)
}

// SteamGridDB publishes PNG renditions of icon ICO files at a predictable CDN path.
// Use that native PNG URL so Discord can fetch it directly, without an image proxy.
fn discord_compatible_image_url(url: &str) -> String {
    let trimmed = url.trim();
    let Ok(mut parsed) = reqwest::Url::parse(trimmed) else {
        eprintln!("[Discord RPC][image] URL invalide, conservée telle quelle");
        return trimmed.to_string();
    };

    let host = parsed.host_str().unwrap_or_default();
    let path = parsed.path();
    let is_steamgriddb_icon = host.ends_with("steamgriddb.com")
        && path.starts_with("/icon/")
        && path.to_ascii_lowercase().ends_with(".ico");

    if !is_steamgriddb_icon {
        eprintln!(
            "[Discord RPC][image] URL conservée sans conversion: host={} path={}",
            host, path
        );
        return trimmed.to_string();
    }

    let png_path = format!("{}/32/256x256.png", path[..path.len() - 4].trim_end_matches('/'));
    parsed.set_path(&png_path);
    let converted = parsed.to_string();
    eprintln!(
        "[Discord RPC][image] ICO SteamGridDB remplacé par PNG CDN: source={} png={}",
        trimmed, converted
    );
    converted
}
/// Builds the built-in presence with optional launcher artwork, transparent shortcut artwork and selected game art.
fn build_activity_json_with_assets(
    active_game: Option<&str>,
    start_unix: Option<u64>,
    clear: bool,
    profile: Option<&GameDiscordRpcProfile>,
    launcher_image_url: &str,
    shortcut_image_url: &str,
    game_art_url: Option<&str>,
    use_game_art: bool,
) -> serde_json::Value {
    if clear {
        return serde_json::Value::Null;
    }
    let is_public_image = |url: &str| url.trim().starts_with("https://");
    let ts = start_unix.unwrap_or_else(now_unix);
    let buttons = json!([
        { "label": "Join the Discord", "url": DISCORD_INVITE_URL },
        { "label": "Kami Launcher on GitHub", "url": GAME_LAUNCHER_WEBSITE_URL }
    ]);

    let mut activity = match active_game {
        Some(game_name) => {
            let custom = profile;
            let details = custom.map(|p| p.details.trim()).filter(|s| !s.is_empty()).map(str::to_string).unwrap_or_else(|| format!("Joue à {game_name}"));
            let state = custom.map(|p| p.state.trim()).filter(|s| !s.is_empty()).map(str::to_string).unwrap_or_else(|| "Session en cours".to_string());
            let selected_art = if use_game_art { game_art_url.filter(|url| is_public_image(url)) } else { None };
            let configured_large = selected_art
                .or_else(|| if is_public_image(launcher_image_url) { Some(launcher_image_url.trim()) } else { None });
            let large_url = custom.map(|p| p.large_image_url.trim()).filter(|s| is_public_image(s)).or(configured_large);
            // The secondary logo is only used alongside automatically selected game artwork.
            // A custom per-game profile can still provide its own small image independently.
            let configured_small = if selected_art.is_some() && is_public_image(shortcut_image_url) {
                Some(shortcut_image_url.trim())
            } else {
                None
            };
            let small_url = custom
                .map(|p| p.small_image_url.trim())
                .filter(|s| is_public_image(s))
                .or(configured_small);
            let mut assets = serde_json::Map::new();
            eprintln!(
                "[Discord RPC][image] sélection artwork: jeu={} source={} source_host={}",
                game_name,
                large_url.unwrap_or("<logo Discord>"),
                large_url.and_then(|url| reqwest::Url::parse(url).ok()).and_then(|url| url.host_str().map(str::to_string)).unwrap_or_else(|| "<aucun>".to_string())
            );
            let discord_large_url = large_url.map(discord_compatible_image_url);
            eprintln!(
                "[Discord RPC][image] artwork envoyé à Discord: {}",
                discord_large_url.as_deref().unwrap_or("logo")
            );
            assets.insert("large_image".into(), json!(discord_large_url.as_deref().unwrap_or("logo")));
            let custom_large_text = custom.map(|p| p.large_text.trim()).filter(|s| !s.is_empty());
            let large_text = custom_large_text.unwrap_or_else(|| if selected_art.is_some() { game_name } else { "Kami Launcher" });
            assets.insert("large_text".into(), json!(large_text));
            if let Some(small_url) = small_url {
                assets.insert("small_image".into(), json!(small_url));
                let small_text = custom
                    .map(|p| p.small_text.trim())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Kami Launcher");
                assets.insert("small_text".into(), json!(small_text));
            }
            let mut activity = json!({"details":details,"state":state,"assets":assets});
            if custom.map(|p| p.show_elapsed_time).unwrap_or(true) { activity["timestamps"] = json!({"start":ts}); }
            activity
        },
        None => {
            let large_url = if is_public_image(launcher_image_url) { launcher_image_url.trim() } else { "logo" };
            json!({
                "details": "Dans Kami Launcher",
                "state": "Navigation dans la bibliothèque",
                "timestamps": { "start": ts },
                "assets": {
                    "large_image": large_url,
                    "large_text": "Kami Launcher"
                }
            })
        },
    };
    activity["buttons"] = buttons;
    activity
}

fn send_activity_payload(
    pipe: &mut IpcStream,
    seq: u64,
    active_game: Option<&str>,
    start_unix: Option<u64>,
    clear: bool,
    profile: Option<&GameDiscordRpcProfile>,
    launcher_image_url: &str,
    shortcut_image_url: &str,
    game_art_url: Option<&str>,
    use_game_art: bool,
) -> Result<(), String> {
    let pid = std::process::id();
    let activity = build_activity_json_with_assets(
        active_game, start_unix, clear, profile,
        launcher_image_url, shortcut_image_url, game_art_url, use_game_art,
    );
    eprintln!(
        "[Discord RPC][ipc] SET_ACTIVITY game={} clear={} use_game_art={} artwork_present={} artwork_host={} profile={} large_image_field={} small_image_field={}",
        active_game.unwrap_or("<idle>"),
        clear,
        use_game_art,
        game_art_url.is_some(),
        game_art_url
            .and_then(|url| reqwest::Url::parse(url).ok())
            .and_then(|url| url.host_str().map(str::to_string))
            .unwrap_or_else(|| "<none>".to_string()),
        profile.is_some(),
        activity.pointer("/assets/large_image").and_then(serde_json::Value::as_str).is_some(),
        activity.pointer("/assets/small_image").and_then(serde_json::Value::as_str).is_some(),
    );

    let cmd = json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": activity,
        },
        "nonce": format!("sl-{seq}")
    })
    .to_string();

    eprintln!(
        "[Discord RPC][ipc] payload envoyé seq={} game={} activité={}",
        seq,
        active_game.unwrap_or("<idle>"),
        activity
    );
    let frame = encode_ipc_frame(1, &cmd);
    pipe.write_all(&frame)
        .and_then(|_| pipe.flush())
        .map_err(|e| {
            eprintln!("[Discord RPC][ipc] échec écriture seq={}: {}", seq, e);
            format!("Écriture IPC Discord échouée: {e}")
        })?;

    let Some((opcode, body)) = read_ipc_frame(pipe) else {
        eprintln!("[Discord RPC][ipc] aucune réponse IPC pour SET_ACTIVITY seq={seq}");
        return Err(format!("Aucune réponse IPC Discord pour SET_ACTIVITY seq={seq}"));
    };

    let v: serde_json::Value = serde_json::from_str(&body)
        .map_err(|e| format!("Réponse IPC Discord invalide pour seq={seq}: {e}"))?;
    let response_cmd = v.get("cmd").and_then(serde_json::Value::as_str);
    let response_evt = v.get("evt").and_then(serde_json::Value::as_str);
    let response_nonce = v.get("nonce").and_then(serde_json::Value::as_str);
    eprintln!(
        "[Discord RPC][ipc] réponse complète seq={} opcode={} cmd={:?} evt={:?} nonce={:?} data={}",
        seq,
        opcode,
        response_cmd.unwrap_or("<absent>"),
        v.get("evt").map(|value| value.to_string()).unwrap_or_else(|| "<absent>".to_string()),
        v.get("nonce").map(|value| value.to_string()).unwrap_or_else(|| "<absent>".to_string()),
        v.get("data").map(|value| value.to_string()).unwrap_or_else(|| "<absent>".to_string()),
    );

    if response_evt == Some("ERROR") {
        let msg = v
            .get("data")
            .and_then(|d| d.get("message"))
            .and_then(serde_json::Value::as_str)
            .unwrap_or("Erreur IPC Discord");
        eprintln!("[Discord RPC][ipc] Discord ERROR seq={seq}: {msg}");
        return Err(format!("Discord: {msg}"));
    }

    let expected_nonce = format!("sl-{seq}");
    if opcode != 1 || response_cmd != Some("SET_ACTIVITY") || response_nonce != Some(expected_nonce.as_str()) {
        return Err(format!(
            "Réponse IPC Discord inattendue pour seq={seq}: opcode={opcode}, cmd={}, nonce={}",
            response_cmd.unwrap_or("<absent>"),
            response_nonce.unwrap_or("<absent>")
        ));
    }
    Ok(())
}

pub fn sync_discord_presence(enabled: bool, client_id: &str, active_game: Option<&str>) {
    sync_discord_presence_with_profile(enabled, client_id, active_game, None);
}

pub fn sync_discord_presence_with_profile(enabled: bool, client_id: &str, active_game: Option<&str>, profile: Option<&GameDiscordRpcProfile>) {
    sync_discord_presence_with_assets(enabled, client_id, active_game, profile, "", "", None, false);
}

pub fn sync_discord_presence_with_assets(
    enabled: bool,
    client_id: &str,
    active_game: Option<&str>,
    profile: Option<&GameDiscordRpcProfile>,
    launcher_image_url: &str,
    shortcut_image_url: &str,
    game_art_url: Option<&str>,
    use_game_art: bool,
) {
    if !enabled {
        disconnect_discord_rpc();
        let mut guard = state_mutex().lock().unwrap_or_else(|e| e.into_inner());
        guard.status = "Désactivé".to_string();
        return;
    }

    let supplied_id = profile.map(|p| p.application_id.trim()).filter(|id| !id.is_empty()).unwrap_or(client_id.trim());
    let clean_id = if supplied_id.is_empty() {
        DEFAULT_DISCORD_CLIENT_ID.trim()
    } else {
        supplied_id
    };
    let mut guard = state_mutex().lock().unwrap_or_else(|e| e.into_inner());

    if clean_id.len() < 15 || !clean_id.chars().all(|c| c.is_ascii_digit()) {
        guard.pipe = None;
        guard.connected_client_id.clear();
        guard.connected = false;
        guard.status = "Application ID Discord requis".to_string();
        return;
    }

    let next_game_opt = active_game
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string());

    let client_changed = guard.connected_client_id != clean_id;
    let effective_profile = profile.cloned();
    let effective_assets = DiscordRpcAssets {
        launcher_image_url: launcher_image_url.trim().to_string(),
        shortcut_image_url: shortcut_image_url.trim().to_string(),
        game_art_url: game_art_url.map(|url| url.trim().to_string()),
        use_game_art,
    };
    let profile_changed = guard.last_profile != effective_profile;
    let game_changed = guard.last_game != next_game_opt;
    let assets_changed = guard.last_assets.as_ref() != Some(&effective_assets);
    let activity_changed = game_changed || profile_changed || assets_changed;
    let needs_connect = client_changed || guard.pipe.is_none();

    if activity_changed || needs_connect {
        eprintln!(
            "[Discord RPC][sync] publish game={} client_changed={} needs_connect={} game_changed={} profile_changed={} assets_changed={} use_game_art={} artwork_present={}",
            next_game_opt.as_deref().unwrap_or("<idle>"),
            client_changed,
            needs_connect,
            game_changed,
            profile_changed,
            assets_changed,
            use_game_art,
            game_art_url.is_some(),
        );
    }

    if needs_connect {
        guard.pipe = None;
        match try_connect_pipe(clean_id) {
            Ok(pipe) => {
                guard.pipe = Some(pipe);
                guard.connected_client_id = clean_id.to_string();
                guard.connected = true;
            }
            Err(err) => {
                eprintln!("[Discord RPC][sync] connexion IPC échouée: {err}");
                guard.connected = false;
                guard.status = err;
                return;
            }
        }
    }

    if activity_changed || needs_connect {
        if game_changed || guard.session_start_unix.is_none() {
            guard.session_start_unix = Some(now_unix());
        }
        guard.last_game = next_game_opt.clone();
        guard.last_profile = effective_profile.clone();
        guard.last_assets = Some(effective_assets);

        let seq = guard.seq;
        guard.seq += 1;
        let start_ts = guard.session_start_unix;

        if let Some(mut pipe) = guard.pipe.take() {
            let res = send_activity_payload(
                &mut pipe,
                seq,
                next_game_opt.as_deref(),
                start_ts,
                false,
                effective_profile.as_ref(),
                launcher_image_url, shortcut_image_url, game_art_url, use_game_art,
            );
            match res {
                Ok(()) => {
                    guard.pipe = Some(pipe);
                    guard.connected = true;
                }
                Err(err) => {
                    eprintln!("[Discord RPC][sync] première publication échouée: {err}");
                    // Attempt one immediate reconnect in case Discord restarted
                    if let Ok(mut reconnected) = try_connect_pipe(clean_id) {
                        match send_activity_payload(
                            &mut reconnected,
                            seq + 1,
                            next_game_opt.as_deref(),
                            start_ts,
                            false,
                            effective_profile.as_ref(),
                            launcher_image_url, shortcut_image_url, game_art_url, use_game_art,
                        ) {
                            Ok(()) => {
                                guard.seq += 1;
                                guard.pipe = Some(reconnected);
                                guard.connected = true;
                            }
                            Err(err2) => {
                                guard.connected = false;
                                guard.status = err2;
                                return;
                            }
                        }
                    } else {
                        guard.connected = false;
                        guard.status = "Discord non détecté en cours d'exécution".to_string();
                        return;
                    }
                }
            }
        }
    }

    guard.status = match &guard.last_game {
        Some(g) => format!("Connecté · {g}"),
        None => "Connecté · Dans Kami Launcher".to_string(),
    };
}

/// Clears Kami's activity when game files contain a Discord RPC SDK marker.
pub fn suppress_for_native_rpc(game_name: &str) {
    let mut guard = state_mutex().lock().unwrap_or_else(|e| e.into_inner());
    let seq = guard.seq;
    guard.seq += 1;
    if let Some(ref mut pipe) = guard.pipe {
        let _ = send_activity_payload(pipe, seq, None, None, true, None, "", "", None, false);
    }
    guard.pipe = None;
    guard.connected = false;
    guard.pipe = None;
    guard.connected = false;
    guard.last_game = None;
    guard.last_profile = None;
    guard.last_assets = None;
    guard.session_start_unix = None;
    guard.status = format!("Composant Discord RPC détecté · RPC Kami masqué ({game_name})");
}

pub fn get_discord_rpc_status() -> DiscordRpcStatus {
    let guard = state_mutex().lock().unwrap_or_else(|e| e.into_inner());
    DiscordRpcStatus {
        connected: guard.connected,
        status: guard.status.clone(),
        active_game: guard.last_game.clone(),
    }
}

pub fn disconnect_discord_rpc() {
    let mut guard = state_mutex().lock().unwrap_or_else(|e| e.into_inner());
    let seq = guard.seq;
    guard.seq += 1;
    if let Some(ref mut pipe) = guard.pipe {
        let _ = send_activity_payload(pipe, seq, None, None, true, None, "", "", None, false);
    }
    guard.pipe = None;
    guard.connected = false;
    guard.last_game = None;
    guard.last_profile = None;
    guard.last_assets = None;
    guard.session_start_unix = None;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_steamgriddb_ico_is_rewritten_to_png_cdn_url() {
        let source = "https://cdn2.steamgriddb.com/icon/add7a048049671970976f3e18f21ade3.ico";
        let expected = "https://cdn2.steamgriddb.com/icon/add7a048049671970976f3e18f21ade3/32/256x256.png";
        assert_eq!(discord_compatible_image_url(source), expected);
    }

    #[test]
    fn test_non_steamgriddb_image_url_is_unchanged() {
        let source = "https://cdn.example.com/icon/game.ico";
        assert_eq!(discord_compatible_image_url(source), source);
    }

    #[test]
    fn test_encode_ipc_frame_format() {
        let payload = r#"{"v":1,"client_id":"123"}"#;
        let frame = encode_ipc_frame(0, payload);
        assert_eq!(&frame[0..4], &0u32.to_le_bytes());
        assert_eq!(&frame[4..8], &(payload.len() as u32).to_le_bytes());
        assert_eq!(&frame[8..], payload.as_bytes());
    }


    #[test]
    fn test_custom_game_rpc_profile_overrides_activity_and_images() {
        let profile = GameDiscordRpcProfile {
            // The selected per-game RPC mode now controls activation.
            enabled: false,
            application_id: String::new(),
            details: "Boss run".to_string(),
            state: "Phase 2".to_string(),
            large_image_url: "https://cdn.example.com/large.png".to_string(),
            large_text: "Artwork".to_string(),
            small_image_url: "https://cdn.example.com/small.png".to_string(),
            small_text: "Rank 1".to_string(),
            show_elapsed_time: false,
        };
        let activity = build_activity_json_with_profile(Some("Hades"), Some(123), false, Some(&profile));
        assert_eq!(activity["details"], "Boss run");
        assert_eq!(activity["state"], "Phase 2");
        assert_eq!(activity["assets"]["large_image"], "https://cdn.example.com/large.png");
        assert_eq!(activity["assets"]["small_image"], "https://cdn.example.com/small.png");
        assert_eq!(activity["assets"]["large_text"], "Artwork");
        assert_eq!(activity["assets"]["small_text"], "Rank 1");
        assert_eq!(activity["buttons"][0]["label"], "Join the Discord");
        assert_eq!(activity["buttons"][0]["url"], DISCORD_INVITE_URL);
        assert_eq!(activity["buttons"][1]["label"], "Kami Launcher on GitHub");
        assert_eq!(activity["buttons"][1]["url"], GAME_LAUNCHER_WEBSITE_URL);
        assert!(activity.get("timestamps").is_none());
    }

    #[test]
    fn test_kami_rpc_uses_game_cover_and_transparent_shortcut_logo() {
        let activity = build_activity_json_with_assets(
            Some("Hades"),
            Some(123),
            false,
            None,
            "https://cdn.example.com/kami.png",
            "https://cdn.example.com/kami-transparent.png",
            Some("https://cdn.example.com/hades-cover.jpg"),
            true,
        );
        assert_eq!(activity["assets"]["large_image"], "https://cdn.example.com/hades-cover.jpg");
        assert_eq!(activity["assets"]["large_text"], "Hades");
        assert_eq!(activity["assets"]["small_image"], "https://cdn.example.com/kami-transparent.png");

        let without_cover = build_activity_json_with_assets(
            Some("Hades"),
            Some(123),
            false,
            None,
            "https://cdn.example.com/kami.png",
            "https://cdn.example.com/kami-transparent.png",
            Some("https://cdn.example.com/hades-cover.jpg"),
            false,
        );
        assert_eq!(without_cover["assets"]["large_image"], "https://cdn.example.com/kami.png");
        assert_eq!(without_cover["assets"]["large_text"], "Kami Launcher");
        assert!(without_cover["assets"].get("small_image").is_none());
    }

    #[test]
    fn test_launcher_activity_payload_not_null() {
        let idle = build_activity_json(None, Some(1_700_000_000), false);
        assert_eq!(idle["details"], "Dans Kami Launcher");
        assert_eq!(idle["state"], "Navigation dans la bibliothèque");
        assert_eq!(idle["assets"]["large_image"], "logo");
        assert_eq!(idle["assets"]["large_text"], "Kami Launcher");
        assert!(idle["assets"].get("small_image").is_none());
        assert!(idle["assets"].get("small_text").is_none());
        assert_eq!(idle["timestamps"]["start"], 1_700_000_000);
        assert_eq!(idle["buttons"][0]["label"], "Join the Discord");
        assert_eq!(idle["buttons"][0]["url"], DISCORD_INVITE_URL);
        assert_eq!(idle["buttons"][1]["label"], "Kami Launcher on GitHub");
        assert_eq!(idle["buttons"][1]["url"], GAME_LAUNCHER_WEBSITE_URL);

        let playing = build_activity_json(Some("Hades"), Some(1_700_000_123), false);
        assert_eq!(playing["details"], "Joue à Hades");
        assert_eq!(playing["state"], "Session en cours");
        assert_eq!(playing["assets"]["large_text"], "Kami Launcher");
        assert_eq!(playing["buttons"][0]["label"], "Join the Discord");
        assert_eq!(playing["buttons"][1]["label"], "Kami Launcher on GitHub");
        assert!(playing["assets"].get("small_image").is_none());
        assert!(playing["assets"].get("small_text").is_none());

        let cleared = build_activity_json(None, None, true);
        assert!(cleared.is_null());
    }
}

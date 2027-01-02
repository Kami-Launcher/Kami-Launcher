use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};

// Serialise local pin changes with cache refresh writes so a concurrent Medal sync
// cannot overwrite a pin that the user just changed.
static MEDAL_CACHE_WRITE_LOCK: Mutex<()> = Mutex::new(());
use tokio::sync::Semaphore;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use url::Url;

const MEDAL_BASE: &str = "https://medal.tv";
const PAGE_SIZE: usize = 100;
const MAX_CACHED_THUMBNAILS: usize = 200;
const MAX_THUMBNAIL_BYTES: usize = 8 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MedalClip {
    pub id: String,
    pub title: String,
    pub game: String,
    pub created: i64,
    pub seconds: f64,
    pub views: u64,
    pub thumbnail: String,
    // Older cache files do not contain this field; missing means public.
    #[serde(default)]
    pub privacy: i64,
    /// User pin stored in the local Medal cache, not synced from Medal.
    #[serde(default)]
    pub pinned: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MedalClipPage {
    pub clips: Vec<MedalClip>,
    pub next_offset: Option<usize>,
}

/// A local page can have a separate cache cursor and Medal's remote pagination cursor.
/// This matters because Medal can filter entries, so the two offsets are not interchangeable.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MedalCachedClipPage {
    pub clips: Vec<MedalClip>,
    pub total_count: usize,
    pub next_cache_offset: Option<usize>,
    pub next_medal_offset: Option<usize>,
}

#[tauri::command]
pub async fn medal_open_login(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("medal-login") {
        window.show().map_err(|e| format!("Impossible d'afficher Medal : {e}"))?;
        window.set_focus().map_err(|e| format!("Impossible de focaliser Medal : {e}"))?;
        return Ok(());
    }

    // WebView2 window creation can deadlock when run on the command/UI thread.
    // Build the external login window on Tauri's blocking pool instead.
    tauri::async_runtime::spawn_blocking(move || {
        let url = Url::parse("https://medal.tv/login").map_err(|e| e.to_string())?;
        WebviewWindowBuilder::new(&app, "medal-login", WebviewUrl::External(url))
            .title("Connexion à Medal")
            .inner_size(980.0, 720.0)
            .min_inner_size(720.0, 560.0)
            .center()
            .resizable(true)
            .build()
            .map(|_| ())
            .map_err(|e| format!("Impossible d'ouvrir Medal : {e}"))
    })
    .await
    .map_err(|e| format!("Création de la fenêtre Medal interrompue : {e}"))?
}

fn decode_base64(input: &str) -> Option<Vec<u8>> {
    let mut output = Vec::with_capacity(input.len() * 3 / 4);
    let mut buffer = 0u32;
    let mut bits = 0u32;
    for byte in input.bytes() {
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' => break,
            b' ' | b'\n' | b'\r' | b'\t' => continue,
            _ => return None,
        };
        buffer = (buffer << 6) | value as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            output.push((buffer >> bits) as u8);
            buffer &= (1 << bits) - 1;
        }
    }
    Some(output)
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut output = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(value) = u8::from_str_radix(&input[index + 1..index + 3], 16) {
                output.push(value);
                index += 3;
                continue;
            }
        }
        output.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&output).into_owned()
}

fn user_id_from_auth_cookie(value: &str) -> Option<String> {
    let decoded = percent_decode(value.trim().trim_matches('"'));
    let bytes = decode_base64(&decoded)?;
    let payload: Value = serde_json::from_slice(&bytes).ok()?;
    if payload.get("registeredUser").and_then(Value::as_bool) != Some(true) {
        return None;
    }
    let user_id = match payload.get("userId")? {
        Value::String(value) => value.trim().to_owned(),
        Value::Number(value) => value.to_string(),
        _ => return None,
    };
    if user_id.is_empty() || !user_id.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    Some(user_id)
}

async fn session_from_window(window: WebviewWindow) -> Result<Option<(String, String)>, String> {
    let url = Url::parse(MEDAL_BASE).map_err(|e| e.to_string())?;
    let cookies = tauri::async_runtime::spawn_blocking(move || window.cookies_for_url(url))
        .await
        .map_err(|e| format!("Lecture de la session Medal impossible : {e}"))?
        .map_err(|e| format!("Lecture des cookies Medal impossible : {e}"))?;

    let cookie_header = cookies
        .iter()
        .map(|cookie| format!("{}={}", cookie.name(), cookie.value()))
        .collect::<Vec<_>>()
        .join("; ");
    let Some(auth_cookie) = cookies.iter().find(|cookie| cookie.name() == "medal-auth") else {
        return Ok(None);
    };
    let Some(user_id) = user_id_from_auth_cookie(auth_cookie.value()) else {
        return Ok(None);
    };
    if cookie_header.is_empty() {
        return Ok(None);
    }
    Ok(Some((cookie_header, user_id)))
}

async fn medal_session(app: &AppHandle) -> Result<(String, String), String> {
    if let Some(window) = app.get_webview_window("medal-login") {
        if let Some(session) = session_from_window(window).await? {
            return Ok(session);
        }
    }
    if let Some(window) = app.get_webview_window("main") {
        if let Some(session) = session_from_window(window).await? {
            return Ok(session);
        }
    }
    Err("Session Medal introuvable. Clique sur « Se connecter à Medal », connecte-toi, puis synchronise.".into())
}

fn medal_client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent("Mozilla/5.0 (compatible; KamiLauncher/2.0)")
        .build()
        .map_err(|e| format!("Impossible d'initialiser le client Medal : {e}"))
}

fn value_id(value: Option<&Value>) -> Option<String> {
    match value? {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

fn is_medal_cdn_url(value: &str) -> bool {
    let Ok(url) = Url::parse(value) else { return false; };
    url.scheme() == "https"
        && url.host_str().is_some_and(|host| host == "cdn.medal.tv" || host.ends_with(".cdn.medal.tv"))
}

fn value_as_bool(value: Option<&Value>) -> Option<bool> {
    match value? {
        Value::Bool(value) => Some(*value),
        Value::Number(value) => value.as_i64().map(|n| n != 0)
            .or_else(|| value.as_f64().map(|n| n != 0.0)),
        Value::String(value) => match value.trim().to_ascii_lowercase().as_str() {
            "true" | "1" => Some(true),
            "false" | "0" => Some(false),
            _ => None,
        },
        _ => None,
    }
}

fn clip_from_list_item(value: &Value, own_user_id: &str) -> Option<MedalClip> {
    // Only list clips owned by the account whose Medal session is connected.
    let poster_id = value_id(value.get("poster").and_then(|poster| poster.get("userId")))?;
    if poster_id != own_user_id {
        return None;
    }

    // Medal uses privacy=0 for public posts; other values are non-public
    // visibility modes (for example unlisted/private links and Medal Cloud).
    let privacy = value.get("privacy").and_then(Value::as_i64)?;
    let id = value.get("contentId")?.as_str()?.trim().to_owned();
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return None;
    }

    // The request is authenticated. Do not discard an owner's private clip
    // merely because it requires login or is not publicly shareable.
    if value_as_bool(value.get("hasAccess")) == Some(false)
        || value_as_bool(value.get("processed")) == Some(false)
    {
        return None;
    }
    if privacy == 0
        && (value_as_bool(value.get("requireLogin")) == Some(true)
            || value.get("state").and_then(|s| s.get("isShareable")).and_then(Value::as_bool) == Some(false))
    {
        return None;
    }

    let title = value.get("contentTitle").and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty()).unwrap_or("Clip Medal").to_owned();
    let game = value.get("category").and_then(|v| v.get("categoryName"))
        .and_then(Value::as_str).filter(|s| !s.trim().is_empty()).unwrap_or("Autre").to_owned();
    let created = value.get("created").and_then(Value::as_i64)
        .or_else(|| value.get("contentUploadedAt").and_then(Value::as_i64)).unwrap_or(0);
    let seconds = value.get("videoLengthSeconds").and_then(Value::as_f64).unwrap_or(0.0);
    let views = value.get("views").and_then(Value::as_u64).unwrap_or(0);
    let thumbnail = ["thumbnail480p", "thumbnailUrl", "thumbnail360p"]
        .iter()
        .filter_map(|key| value.get(*key).and_then(Value::as_str))
        .find(|url| is_medal_cdn_url(url)).unwrap_or("").to_owned();

    Some(MedalClip { id, title, game, created, seconds, views, thumbnail, privacy, pinned: false })
}

#[tauri::command]
pub async fn medal_list_clips(app: AppHandle, offset: usize) -> Result<MedalClipPage, String> {
    if offset > 1_000_000 {
        return Err("Position de pagination Medal invalide.".into());
    }

    let (cookie_header, user_id) = medal_session(&app).await?;
    let client = medal_client()?;
    let offset_string = offset.to_string();
    let response = client.get(format!("{MEDAL_BASE}/api/content"))
        .header(reqwest::header::ACCEPT, "application/json")
        .header(reqwest::header::COOKIE, &cookie_header)
        .query(&[
            ("userId", user_id.as_str()),
            ("limit", "100"),
            ("offset", offset_string.as_str()),
            ("sortDirection", "DESC"),
        ])
        .send().await
        .map_err(|e| format!("Impossible de récupérer les clips Medal : {e}"))?;

    let status = response.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err("Medal a refusé la session. Rouvre la connexion Medal et réessaie.".into());
    }
    if !status.is_success() {
        return Err(format!("Medal a répondu HTTP {status} pendant la synchronisation."));
    }
    let value = response.json::<Value>().await
        .map_err(|e| format!("Liste Medal illisible : {e}"))?;
    let Some(items) = value.as_array() else {
        return Err("Medal a renvoyé un format de liste inattendu.".into());
    };

    let received = items.len();
    let next_offset = if received == PAGE_SIZE {
        Some(offset.saturating_add(received))
    } else {
        None
    };

    let mut page_clips = Vec::with_capacity(received);
    let mut page_ids = HashSet::with_capacity(received);
    for item in items {
        if let Some(clip) = clip_from_list_item(item, &user_id) {
            if page_ids.insert(clip.id.clone()) {
                page_clips.push(clip);
            }
        }
    }

    let directory = medal_cache_directory(&app)?;
    // A damaged local cache must not prevent a successful Medal page from loading.
    let mut all_clips = tauri::async_runtime::spawn_blocking({
        let directory = directory.clone();
        move || read_medal_cached_clip_list(&directory).unwrap_or_default()
    })
    .await
    .map_err(|error| format!("Lecture du cache Medal interrompue : {error}"))?;
    let cache_len_before_page = all_clips.len();
    let cached_offset = read_medal_next_offset(&directory, all_clips.len())
        .unwrap_or(Some(all_clips.len()));
    let mut known_ids: HashSet<String> = all_clips.iter().map(|clip| clip.id.clone()).collect();
    for clip in &page_clips {
        if known_ids.insert(clip.id.clone()) {
            all_clips.push(clip.clone());
        }
    }

    // Refreshing the first page must not move an already-advanced cursor backwards.
    // This lets a library cached up to 5,000+ items resume from where it stopped.
    let saved_offset = match (offset, cached_offset) {
        (0, Some(previous)) if previous > 0 => Some(previous),
        (0, None) => None,
        _ => next_offset,
    };

    // Cache the accumulated metadata and thumbnails, but never block clip display on cache errors.
    // Advance the persisted cursor only after the cache is safely written.
    if persist_medal_cache(&app, all_clips, cache_len_before_page).await.is_ok() {
        let _ = write_medal_next_offset(&directory, saved_offset);
    }

    Ok(MedalClipPage {
        clips: page_clips,
        next_offset,
    })
}

fn merge_recent_medal_clips(existing: &mut Vec<MedalClip>, incoming: Vec<MedalClip>) {
    let positions: HashMap<String, usize> = existing
        .iter()
        .enumerate()
        .map(|(index, clip)| (clip.id.clone(), index))
        .collect();
    let mut seen_incoming = HashSet::with_capacity(incoming.len());
    let mut recent_clips = Vec::with_capacity(incoming.len());

    for clip in incoming {
        if !seen_incoming.insert(clip.id.clone()) {
            continue;
        }
        if let Some(index) = positions.get(&clip.id).copied() {
            let current = &mut existing[index];
            let cached_thumbnail = if !current.thumbnail.starts_with("http://")
                && !current.thumbnail.starts_with("https://")
                && !current.thumbnail.is_empty()
                && Path::new(&current.thumbnail).is_file()
            {
                Some(current.thumbnail.clone())
            } else {
                None
            };
            let pinned = current.pinned;
            *current = clip;
            current.pinned = pinned;
            if let Some(path) = cached_thumbnail {
                current.thumbnail = path;
            }
            recent_clips.push(current.clone());
        } else {
            recent_clips.push(clip);
        }
    }

    // Put every rescanned clip (new or already cached) back in Medal's newest-first order.
    let recent_ids: HashSet<String> = recent_clips.iter().map(|clip| clip.id.clone()).collect();
    let mut merged = recent_clips;
    merged.extend(existing.drain(..).filter(|clip| !recent_ids.contains(&clip.id)));
    *existing = merged;
}

#[tauri::command]
pub async fn medal_sync_recent_clips(app: AppHandle, pages: u32) -> Result<MedalClipPage, String> {
    let page_count = pages.clamp(1, 20) as usize;
    let (cookie_header, user_id) = medal_session(&app).await?;
    let client = medal_client()?;
    let mut recent_clips = Vec::with_capacity(page_count * PAGE_SIZE);
    let mut seen_ids = HashSet::with_capacity(page_count * PAGE_SIZE);
    let mut scanned_next_offset = Some(0usize);

    for page_index in 0..page_count {
        let offset = page_index * PAGE_SIZE;
        let offset_string = offset.to_string();
        let response = client.get(format!("{MEDAL_BASE}/api/content"))
            .header(reqwest::header::ACCEPT, "application/json")
            .header(reqwest::header::COOKIE, &cookie_header)
            .query(&[
                ("userId", user_id.as_str()),
                ("limit", "100"),
                ("offset", offset_string.as_str()),
                ("sortDirection", "DESC"),
            ])
            .send().await
            .map_err(|error| format!("Impossible de récupérer les nouveaux clips Medal : {error}"))?;

        let status = response.status();
        if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
            return Err("Medal a refusé la session. Rouvre la connexion Medal et réessaie.".into());
        }
        if !status.is_success() {
            return Err(format!("Medal a répondu HTTP {status} pendant la synchronisation."));
        }
        let value = response.json::<Value>().await
            .map_err(|error| format!("Liste Medal illisible : {error}"))?;
        let Some(items) = value.as_array() else {
            return Err("Medal a renvoyé un format de liste inattendu.".into());
        };

        let received = items.len();
        scanned_next_offset = if received == PAGE_SIZE {
            Some(offset.saturating_add(received))
        } else {
            None
        };
        for item in items {
            if let Some(clip) = clip_from_list_item(item, &user_id) {
                if seen_ids.insert(clip.id.clone()) {
                    recent_clips.push(clip);
                }
            }
        }

        if received < PAGE_SIZE {
            break;
        }
        if page_index + 1 < page_count {
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
    }

    let directory = medal_cache_directory(&app)?;
    let mut all_clips = tauri::async_runtime::spawn_blocking({
        let directory = directory.clone();
        move || read_medal_cached_clip_list(&directory).unwrap_or_default()
    })
    .await
    .map_err(|error| format!("Lecture du cache Medal interrompue : {error}"))?;
    // Move the history cursor past the pages now cached, but never move it backwards
    // when the user has already loaded a deeper part (or the entire library).
    let saved_offset = read_medal_next_offset(&directory, all_clips.len())
        .unwrap_or(Some(all_clips.len()));
    let next_offset = match (saved_offset, scanned_next_offset) {
        (None, _) => None,
        (Some(previous), Some(scanned)) => Some(previous.max(scanned)),
        (Some(0), None) => None,
        (Some(previous), None) => Some(previous),
    };

    merge_recent_medal_clips(&mut all_clips, recent_clips.clone());
    persist_medal_cache(&app, all_clips, 0).await?;
    write_medal_next_offset(&directory, next_offset)?;

    Ok(MedalClipPage {
        clips: recent_clips,
        next_offset,
    })
}

fn read_medal_cached_clip_list(directory: &Path) -> Result<Vec<MedalClip>, String> {
    let cache_file = directory.join("clips.json");
    match std::fs::read(cache_file) {
        Ok(contents) => serde_json::from_slice(&contents)
            .map_err(|error| format!("Cache Medal illisible : {error}")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(format!("Lecture du cache Medal impossible : {error}")),
    }
}

fn medal_cached_page_path(directory: &Path, offset: usize) -> PathBuf {
    directory.join("pages").join(format!("{offset}.json"))
}

fn write_medal_cached_count(directory: &Path, count: usize) -> Result<(), String> {
    std::fs::write(directory.join("clip-count.txt"), count.to_string())
        .map_err(|error| format!("Écriture du nombre de clips Medal impossible : {error}"))
}

fn read_medal_cached_count(directory: &Path) -> Result<usize, String> {
    let count_file = directory.join("clip-count.txt");
    match std::fs::read_to_string(&count_file) {
        Ok(value) => value.trim().parse::<usize>()
            .map_err(|error| format!("Nombre de clips Medal invalide : {error}")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            // Migrate older caches that predate the count manifest.
            let count = read_medal_cached_clip_list(directory)?.len();
            write_medal_cached_count(directory, count)?;
            Ok(count)
        }
        Err(error) => Err(format!("Lecture du nombre de clips Medal impossible : {error}")),
    }
}

fn invalidate_medal_cached_pages_from(directory: &Path, offset: usize) {
    let pages_directory = directory.join("pages");
    let first_invalid_offset = (offset / PAGE_SIZE) * PAGE_SIZE;
    let Ok(entries) = std::fs::read_dir(pages_directory) else { return; };
    for entry in entries.flatten() {
        let path = entry.path();
        let page_offset = path.file_stem().and_then(|value| value.to_str())
            .and_then(|value| value.parse::<usize>().ok());
        if page_offset.is_some_and(|value| value >= first_invalid_offset) {
            let _ = std::fs::remove_file(path);
        }
    }
}

fn write_medal_cached_page(directory: &Path, offset: usize, clips: &[MedalClip]) -> Result<(), String> {
    let pages_directory = directory.join("pages");
    std::fs::create_dir_all(&pages_directory)
        .map_err(|error| format!("Création des pages de cache Medal impossible : {error}"))?;
    let path = medal_cached_page_path(directory, offset);
    let temporary_path = path.with_extension("json.tmp");
    let serialized = serde_json::to_vec(clips)
        .map_err(|error| format!("Sérialisation d'une page Medal impossible : {error}"))?;
    std::fs::write(&temporary_path, serialized)
        .map_err(|error| format!("Écriture d'une page Medal impossible : {error}"))?;
    // Windows does not replace an existing destination with rename().
    if path.exists() {
        std::fs::remove_file(&path)
            .map_err(|error| format!("Remplacement d'une page Medal impossible : {error}"))?;
    }
    std::fs::rename(&temporary_path, &path)
        .map_err(|error| format!("Validation d'une page Medal impossible : {error}"))?;
    Ok(())
}

fn read_medal_cached_clip_slice(directory: &Path, offset: usize) -> Result<Vec<MedalClip>, String> {
    let page_path = medal_cached_page_path(directory, offset);
    if let Ok(contents) = std::fs::read(&page_path) {
        if let Ok(clips) = serde_json::from_slice::<Vec<MedalClip>>(&contents) {
            return Ok(clips);
        }
        let _ = std::fs::remove_file(&page_path);
    }

    // Migrate or rebuild only the requested page. The startup warmup command
    // prepares all pages before the user opens Captures.
    let all_clips = read_medal_cached_clip_list(directory)?;
    write_medal_cached_count(directory, all_clips.len())?;
    let clips: Vec<MedalClip> = all_clips.iter().skip(offset).take(PAGE_SIZE).cloned().collect();
    if !clips.is_empty() {
        write_medal_cached_page(directory, offset, &clips)?;
    }
    Ok(clips)
}

fn read_medal_next_offset(directory: &Path, cached_count: usize) -> Result<Option<usize>, String> {
    let cursor_file = directory.join("next-offset.txt");
    match std::fs::read_to_string(cursor_file) {
        Ok(value) if value.trim() == "done" => Ok(None),
        Ok(value) => Ok(value.trim().parse::<usize>().ok().or(Some(cached_count))),
        // Migrate old caches by resuming at the number of saved clips.
        // This may re-read a few entries filtered out by the old sync, but never skips clips.
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Some(cached_count)),
        Err(error) => Err(format!("Lecture du curseur Medal impossible : {error}")),
    }
}

fn write_medal_next_offset(directory: &Path, next_offset: Option<usize>) -> Result<(), String> {
    let cursor_file = directory.join("next-offset.txt");
    let value = next_offset.map(|offset| offset.to_string()).unwrap_or_else(|| "done".into());
    std::fs::write(cursor_file, value)
        .map_err(|error| format!("Écriture du curseur Medal impossible : {error}"))
}

fn medal_cache_directory(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map(|directory| directory.join("medal"))
        .map_err(|error| format!("Dossier cache Medal indisponible : {error}"))
}

fn existing_cached_thumbnail(directory: &Path, clip_id: &str) -> Option<PathBuf> {
    for extension in ["jpg", "png", "webp"] {
        let path = directory.join(format!("{clip_id}.{extension}"));
        if path.is_file() {
            return Some(path);
        }
    }
    None
}

fn thumbnail_extension(content_type: &str) -> Option<&'static str> {
    match content_type.split(';').next()?.trim().to_ascii_lowercase().as_str() {
        "image/jpeg" | "image/jpg" => Some("jpg"),
        "image/png" => Some("png"),
        "image/webp" => Some("webp"),
        _ => None,
    }
}

async fn download_medal_thumbnail(
    client: Client,
    directory: PathBuf,
    clip_id: String,
    thumbnail_url: String,
) -> Option<String> {
    let response = client.get(&thumbnail_url).send().await.ok()?;
    if !response.status().is_success() || !is_medal_cdn_url(response.url().as_str()) {
        return None;
    }
    if response
        .content_length()
        .is_some_and(|length| length > MAX_THUMBNAIL_BYTES as u64)
    {
        return None;
    }

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)?
        .to_str()
        .ok()?;
    let extension = thumbnail_extension(content_type)?;
    let bytes = response.bytes().await.ok()?;
    if bytes.is_empty() || bytes.len() > MAX_THUMBNAIL_BYTES {
        return None;
    }

    let path = directory.join(format!("{clip_id}.{extension}"));
    if path.is_file() {
        return Some(path.to_string_lossy().into_owned());
    }

    let temporary_path = directory.join(format!("{clip_id}.{extension}.tmp"));
    if std::fs::write(&temporary_path, &bytes).is_err() {
        return None;
    }
    if std::fs::rename(&temporary_path, &path).is_err() {
        let _ = std::fs::remove_file(&temporary_path);
        return if path.is_file() {
            Some(path.to_string_lossy().into_owned())
        } else {
            None
        };
    }

    Some(path.to_string_lossy().into_owned())
}

async fn persist_medal_cache(app: &AppHandle, mut clips: Vec<MedalClip>, mut invalidate_from_offset: usize) -> Result<(), String> {
    let directory = medal_cache_directory(app)?;
    std::fs::create_dir_all(&directory)
        .map_err(|error| format!("Création du cache Medal impossible : {error}"))?;

    let thumbnail_client = Client::builder()
        .timeout(Duration::from_secs(10))
        .user_agent("Mozilla/5.0 (compatible; KamiLauncher/2.0)")
        .build()
        .map_err(|error| format!("Client du cache Medal indisponible : {error}"))?;

    let mut downloads = tokio::task::JoinSet::new();
    let download_limit = Arc::new(Semaphore::new(8));
    for index in 0..clips.len().min(MAX_CACHED_THUMBNAILS) {
        let clip_id = clips[index].id.clone();
        let thumbnail_url = clips[index].thumbnail.clone();

        if let Some(path) = existing_cached_thumbnail(&directory, &clip_id) {
            clips[index].thumbnail = path.to_string_lossy().into_owned();
            continue;
        }
        if !is_medal_cdn_url(&thumbnail_url) {
            continue;
        }

        let client = thumbnail_client.clone();
        let cache_directory = directory.clone();
        let semaphore = Arc::clone(&download_limit);
        downloads.spawn(async move {
            let _permit = semaphore.acquire_owned().await.ok()?;
            download_medal_thumbnail(client, cache_directory, clip_id, thumbnail_url)
                .await
                .map(|path| (index, path))
        });
    }

    while let Some(result) = downloads.join_next().await {
        if let Ok(Some((index, path))) = result {
            clips[index].thumbnail = path;
        }
    }

    // The full cache merge, sorting and disk writes can be CPU/IO intensive
    // for libraries with thousands of clips. Run that part outside Tauri's
    // async executor as well.
    tauri::async_runtime::spawn_blocking(move || {
        // Keep only thumbnails belonging to the most recent cached clips.
        let cached_ids: HashSet<String> = clips
            .iter()
            .take(MAX_CACHED_THUMBNAILS)
            .filter(|clip| Path::new(&clip.thumbnail).starts_with(&directory))
            .map(|clip| clip.id.clone())
            .collect();
        if let Ok(entries) = std::fs::read_dir(&directory) {
            for entry in entries.flatten() {
                let path = entry.path();
                let is_thumbnail = path
                    .extension()
                    .and_then(|extension| extension.to_str())
                    .is_some_and(|extension| ["jpg", "png", "webp"].contains(&extension));
                let clip_id = path.file_stem().and_then(|stem| stem.to_str()).unwrap_or("");
                if is_thumbnail && !cached_ids.contains(clip_id) {
                    let _ = std::fs::remove_file(path);
                }
            }
        }

        // Merge against the latest on-disk list while holding the write lock.
        let _write_guard = MEDAL_CACHE_WRITE_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        if let Ok(previous_clips) = read_medal_cached_clip_list(&directory) {
            let mut positions: HashMap<String, usize> = clips.iter()
                .enumerate()
                .map(|(index, clip)| (clip.id.clone(), index))
                .collect();

            for previous in previous_clips {
                if let Some(index) = positions.get(&previous.id).copied() {
                    let current = &mut clips[index];
                    current.pinned = previous.pinned;
                    let current_has_local_thumbnail = !current.thumbnail.starts_with("http://")
                        && !current.thumbnail.starts_with("https://")
                        && !current.thumbnail.is_empty()
                        && Path::new(&current.thumbnail).is_file();
                    let previous_has_local_thumbnail = !previous.thumbnail.starts_with("http://")
                        && !previous.thumbnail.starts_with("https://")
                        && !previous.thumbnail.is_empty()
                        && Path::new(&previous.thumbnail).is_file();
                    if previous_has_local_thumbnail && !current_has_local_thumbnail {
                        current.thumbnail = previous.thumbnail;
                    }
                } else {
                    positions.insert(previous.id.clone(), clips.len());
                    clips.push(previous);
                    invalidate_from_offset = 0;
                }
            }
        }
        clips.sort_by(|left, right| right.created.cmp(&left.created));

        let cache_file = directory.join("clips.json");
        let serialized = serde_json::to_vec(&clips)
            .map_err(|error| format!("Sérialisation du cache Medal impossible : {error}"))?;
        std::fs::write(cache_file, serialized)
            .map_err(|error| format!("Écriture du cache Medal impossible : {error}"))?;
        write_medal_cached_count(&directory, clips.len())?;

        let first_invalid_offset = (invalidate_from_offset / PAGE_SIZE) * PAGE_SIZE;
        for page_offset in (0..first_invalid_offset.min(MAX_CACHED_THUMBNAILS)).step_by(PAGE_SIZE) {
            let page_path = medal_cached_page_path(&directory, page_offset);
            if !page_path.is_file() || page_offset >= clips.len() {
                continue;
            }
            let page_end = (page_offset + PAGE_SIZE).min(clips.len());
            if write_medal_cached_page(&directory, page_offset, &clips[page_offset..page_end]).is_err() {
                let _ = std::fs::remove_file(page_path);
            }
        }
        invalidate_medal_cached_pages_from(&directory, invalidate_from_offset);
        let rebuild_from = first_invalid_offset.min(clips.len());
        for (page_index, page) in clips[rebuild_from..].chunks(PAGE_SIZE).enumerate() {
            let page_offset = rebuild_from + page_index * PAGE_SIZE;
            if write_medal_cached_page(&directory, page_offset, page).is_err() {
                let _ = std::fs::remove_file(medal_cached_page_path(&directory, page_offset));
            }
        }

        Ok(())
    })
    .await
    .map_err(|error| format!("Enregistrement asynchrone du cache Medal interrompu : {error}"))?
}

#[tauri::command]
pub async fn medal_toggle_pin(app: AppHandle, clip_id: String) -> Result<bool, String> {
    if clip_id.is_empty() || !clip_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("Identifiant de clip Medal invalide.".into());
    }

    tauri::async_runtime::spawn_blocking(move || {
        let directory = medal_cache_directory(&app)?;
        std::fs::create_dir_all(&directory)
            .map_err(|error| format!("Création du cache Medal impossible : {error}"))?;
        let _write_guard = MEDAL_CACHE_WRITE_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let mut clips = read_medal_cached_clip_list(&directory)?;
        let clip_index = clips.iter().position(|clip| clip.id == clip_id)
            .ok_or_else(|| "Ce clip Medal n'est pas présent dans le cache local. Synchronise d'abord tes clips.".to_string())?;
        clips[clip_index].pinned = !clips[clip_index].pinned;
        let pinned = clips[clip_index].pinned;

        let serialized = serde_json::to_vec(&clips)
            .map_err(|error| format!("Sérialisation du cache Medal impossible : {error}"))?;
        let cache_file = directory.join("clips.json");
        std::fs::write(cache_file, serialized)
            .map_err(|error| format!("Écriture du cache Medal impossible : {error}"))?;
        let page_offset = (clip_index / PAGE_SIZE) * PAGE_SIZE;
        let page_path = medal_cached_page_path(&directory, page_offset);
        if page_path.is_file() {
            let page_end = (page_offset + PAGE_SIZE).min(clips.len());
            if write_medal_cached_page(&directory, page_offset, &clips[page_offset..page_end]).is_err() {
                let _ = std::fs::remove_file(page_path);
            }
        }

        Ok(pinned)
    })
    .await
    .map_err(|error| format!("Mise à jour asynchrone de l'épingle Medal interrompue : {error}"))?
}

#[tauri::command]
pub async fn medal_cached_clips_page(app: AppHandle, offset: usize) -> Result<MedalCachedClipPage, String> {
    if offset > 1_000_000 || offset % PAGE_SIZE != 0 {
        return Err("Position de pagination Medal invalide.".into());
    }

    // Cache migration, JSON decoding and file validation are disk/CPU work.
    // Keep them off Tauri's async executor so opening "All" never stalls it.
    tauri::async_runtime::spawn_blocking(move || {
        let directory = medal_cache_directory(&app)?;
        std::fs::create_dir_all(&directory)
            .map_err(|error| format!("Création du cache Medal impossible : {error}"))?;
        let _read_guard = MEDAL_CACHE_WRITE_LOCK.lock().unwrap_or_else(|error| error.into_inner());

        let mut clips = read_medal_cached_clip_slice(&directory, offset)?;
        for clip in &mut clips {
            if !clip.thumbnail.starts_with("https://") && !Path::new(&clip.thumbnail).is_file() {
                clip.thumbnail.clear();
            }
        }

        let total_count = read_medal_cached_count(&directory)?;
        let next_cache_offset = if clips.len() == PAGE_SIZE {
            offset.checked_add(PAGE_SIZE).filter(|next_offset| *next_offset < total_count)
        } else {
            None
        };
        let next_medal_offset = read_medal_next_offset(&directory, offset.saturating_add(clips.len()))?;

        Ok(MedalCachedClipPage {
            clips,
            total_count,
            next_cache_offset,
            next_medal_offset,
        })
    })
    .await
    .map_err(|error| format!("Lecture asynchrone du cache Medal interrompue : {error}"))?
}

#[tauri::command]
pub async fn medal_prepare_cache_pages(app: AppHandle) -> Result<(), String> {
    // Migrate the full legacy cache only on a worker thread. This is intentionally
    // fire-and-forget from the frontend and must never block the application UI.
    tauri::async_runtime::spawn_blocking(move || {
        let directory = medal_cache_directory(&app)?;
        if !directory.join("clips.json").is_file() {
            return Ok(());
        }

        let _read_guard = MEDAL_CACHE_WRITE_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let clips = read_medal_cached_clip_list(&directory)?;
        write_medal_cached_count(&directory, clips.len())?;
        for (page_index, page) in clips.chunks(PAGE_SIZE).enumerate() {
            write_medal_cached_page(&directory, page_index * PAGE_SIZE, page)?;
        }
        Ok(())
    })
    .await
    .map_err(|error| format!("Préparation asynchrone du cache Medal interrompue : {error}"))?
}

#[tauri::command]
pub async fn medal_cached_clips(app: AppHandle) -> Result<MedalClipPage, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let directory = medal_cache_directory(&app)?;
        let _read_guard = MEDAL_CACHE_WRITE_LOCK.lock().unwrap_or_else(|error| error.into_inner());
        let mut clips = read_medal_cached_clip_list(&directory)?;
        write_medal_cached_count(&directory, clips.len())?;
        let next_offset = read_medal_next_offset(&directory, clips.len())?;
        for clip in &mut clips {
            if !clip.thumbnail.starts_with("https://") && !Path::new(&clip.thumbnail).is_file() {
                clip.thumbnail.clear();
            }
        }
        Ok(MedalClipPage { clips, next_offset })
    })
    .await
    .map_err(|error| format!("Lecture asynchrone du cache Medal interrompue : {error}"))?
}

fn playable_video_url(value: &Value) -> Option<String> {
    ["contentUrl1080p", "contentUrl720p", "contentUrl480p", "contentUrl"]
        .iter()
        .filter_map(|key| value.get(*key).and_then(Value::as_str))
        .find(|candidate| {
            let Ok(url) = Url::parse(candidate) else { return false; };
            url.scheme() == "https"
                && url.host_str().is_some_and(|host| host == "cdn.medal.tv" || host.ends_with(".cdn.medal.tv"))
                && !url.path().contains("privacy-protected-guest")
        })
        .map(str::to_owned)
}

async fn medal_social_video_url(client: &Client, clip_id: &str, cookie_header: &str) -> Option<String> {
    // Medal may provide a redirect endpoint instead of a direct MP4 field.
    let response = client
        .get(format!("{MEDAL_BASE}/api/content/{clip_id}/socialVideoUrl"))
        .header(reqwest::header::COOKIE, cookie_header)
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }

    let final_url = response.url();
    if final_url.scheme() == "https"
        && is_medal_cdn_url(final_url.as_str())
        && !final_url.path().contains("privacy-protected-guest")
    {
        Some(final_url.to_string())
    } else {
        None
    }
}

#[tauri::command]
pub async fn medal_clip_stream(app: AppHandle, clip_id: String) -> Result<String, String> {
    if clip_id.is_empty() || !clip_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("Identifiant de clip Medal invalide.".into());
    }

    // Use the signed-in Medal session for private/unlisted clips. The owner
    // check below prevents a caller from using this command on another account's clip.
    let (cookie_header, own_user_id) = medal_session(&app).await?;
    let client = medal_client()?;
    let url = format!("{MEDAL_BASE}/api/content/{clip_id}");
    let response = client.get(&url)
        .header(reqwest::header::ACCEPT, "application/json")
        .header(reqwest::header::COOKIE, &cookie_header)
        .send().await.map_err(|e| format!("Connexion à Medal impossible : {e}"))?;
    if !response.status().is_success() {
        return Err(format!("Medal a répondu HTTP {} pour ce clip.", response.status()));
    }
    let details = response.json::<Value>().await
        .map_err(|e| format!("Détails du clip Medal illisibles : {e}"))?;

    let poster_id = value_id(details.get("poster").and_then(|poster| poster.get("userId")));
    if poster_id.as_deref() != Some(own_user_id.as_str()) {
        return Err("Ce clip n'appartient pas au compte Medal actuellement connecté.".into());
    }
    if value_as_bool(details.get("hasAccess")) == Some(false)
        || value_as_bool(details.get("processed")) == Some(false)
    {
        return Err("Medal n'autorise pas la lecture de ce clip avec cette session.".into());
    }

    if let Some(video_url) = playable_video_url(&details) {
        return Ok(video_url);
    }

    medal_social_video_url(&client, &clip_id, &cookie_header)
        .await
        .ok_or_else(|| "Medal n'a pas fourni de flux vidéo accessible pour ce clip.".into())
}


#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn stored_clip(id: &str, title: &str) -> MedalClip {
        MedalClip {
            id: id.to_string(),
            title: title.to_string(),
            game: "Test".to_string(),
            created: 1,
            seconds: 10.0,
            views: 0,
            thumbnail: String::new(),
            privacy: 0,
            pinned: false,
        }
    }

    #[test]
    fn legacy_medal_cache_is_split_into_reusable_100_clip_pages() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let directory = std::env::temp_dir().join(format!(
            "kami-medal-cache-{}-{nonce}",
            std::process::id()
        ));
        std::fs::create_dir_all(&directory).unwrap();

        let clips: Vec<MedalClip> = (0..205)
            .map(|index| stored_clip(&format!("clip-{index}"), &format!("Clip {index}")))
            .collect();
        std::fs::write(directory.join("clips.json"), serde_json::to_vec(&clips).unwrap()).unwrap();

        let first = read_medal_cached_clip_slice(&directory, 0).unwrap();
        let second = read_medal_cached_clip_slice(&directory, 100).unwrap();
        let third = read_medal_cached_clip_slice(&directory, 200).unwrap();

        assert_eq!(first.len(), 100);
        assert_eq!(second.first().map(|clip| clip.id.as_str()), Some("clip-100"));
        assert_eq!(second.len(), 100);
        assert_eq!(third.first().map(|clip| clip.id.as_str()), Some("clip-200"));
        assert_eq!(third.len(), 5);
        assert_eq!(read_medal_cached_count(&directory).unwrap(), 205);
        assert!(medal_cached_page_path(&directory, 0).is_file());
        assert!(medal_cached_page_path(&directory, 100).is_file());
        assert!(medal_cached_page_path(&directory, 200).is_file());

        invalidate_medal_cached_pages_from(&directory, 150);
        assert!(medal_cached_page_path(&directory, 0).is_file());
        assert!(!medal_cached_page_path(&directory, 100).exists());
        assert!(!medal_cached_page_path(&directory, 200).exists());

        let _ = std::fs::remove_dir_all(directory);
    }

    fn sample_clip(owner_id: &str, privacy: i64, has_access: bool) -> Value {
        json!({
            "contentId": "clip_123",
            "poster": { "userId": owner_id },
            "privacy": privacy,
            "hasAccess": has_access,
            "requireLogin": privacy != 0,
            "processed": true,
            "state": { "isShareable": privacy == 0 },
            "contentTitle": "Test clip",
            "videoLengthSeconds": 12.5
        })
    }

    #[test]
    fn includes_private_clips_owned_by_the_connected_account() {
        let clip = clip_from_list_item(&sample_clip("42", 1, true), "42").unwrap();
        assert_eq!(clip.id, "clip_123");
        assert_eq!(clip.privacy, 1);
    }

    #[test]
    fn excludes_private_clips_owned_by_another_account() {
        assert!(clip_from_list_item(&sample_clip("99", 1, true), "42").is_none());
    }

    #[test]
    fn excludes_private_clips_without_access() {
        assert!(clip_from_list_item(&sample_clip("42", 1, false), "42").is_none());
    }

    #[test]
    fn still_includes_public_clips() {
        let clip = clip_from_list_item(&sample_clip("42", 0, true), "42").unwrap();
        assert_eq!(clip.privacy, 0);
    }

    #[test]
    fn recent_sync_moves_existing_clips_to_medal_order_and_prepends_new_ones() {
        let mut cached = vec![
            stored_clip("older", "Older"),
            stored_clip("already-cached", "Stale title"),
        ];

        merge_recent_medal_clips(
            &mut cached,
            vec![
                stored_clip("newest", "Newest"),
                stored_clip("already-cached", "Updated title"),
            ],
        );

        assert_eq!(cached.iter().map(|clip| clip.id.as_str()).collect::<Vec<_>>(), vec![
            "newest",
            "already-cached",
            "older",
        ]);
        assert_eq!(cached[1].title, "Updated title");
    }

    #[test]
    fn recent_sync_preserves_local_medal_pins() {
        let mut cached = vec![stored_clip("keep-pinned", "Old title")];
        cached[0].pinned = true;

        merge_recent_medal_clips(
            &mut cached,
            vec![stored_clip("keep-pinned", "Updated title")],
        );

        assert!(cached[0].pinned);
        assert_eq!(cached[0].title, "Updated title");
    }
}

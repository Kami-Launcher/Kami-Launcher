use keyring::{Entry, Error as KeyringError};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Manager};

const KEYRING_SERVICE: &str = "com.gamelauncher.egdata";
const API_KEY_ACCOUNT: &str = "api-key";
const API_BASE: &str = "https://api.egdata.app/v1";

/// Persistent EGData + Epic discovery trace. Never write API credentials to disk.
fn egdata_log(message: impl AsRef<str>) {
    use std::io::Write;
    let base = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    let dir = base.join("KamiLauncher").join("logs");
    if fs::create_dir_all(&dir).is_ok() {
        if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(dir.join("EGData.log")) {
            let stamp = chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f");
            let _ = writeln!(file, "[{stamp}] {}", message.as_ref());
        }
        if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(dir.join("EpicCombined.log")) {
            let stamp = chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f");
            let _ = writeln!(file, "[{stamp}] [EGDATA] {}", message.as_ref());
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EgdataStatus { pub configured: bool, pub cached_games: usize }

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct CachedEpicIdentity {
    artifact_id: String,
    namespace: String,
    item_id: String,
    offer_id: Option<String>,
    installed_size_bytes: u64,
    hero_url: String,
    logo_url: String,
    cover_url: String,
    icon_url: String,
    artwork_checked: bool,
    updated_at: u64,
}

fn key_entry() -> Result<Entry, String> {
    egdata_log("keyring: opening EGData credential entry");
    Entry::new(KEYRING_SERVICE, API_KEY_ACCOUNT)
        .map_err(|error| format!("Coffre sécurisé indisponible : {error}"))
}

fn read_api_key() -> Result<Option<String>, String> {
    match key_entry()?.get_password() {
        Ok(value) if !value.trim().is_empty() => Ok(Some(value)),
        Ok(_) | Err(KeyringError::NoEntry) => Ok(None),
        Err(error) => Err(format!("Lecture du coffre sécurisé impossible : {error}")),
    }
}

#[tauri::command]
pub fn get_egdata_status(app: AppHandle) -> Result<EgdataStatus, String> {
    egdata_log("settings: get_egdata_status invoked");
    let configured = match read_api_key() {
        Ok(value) => value.is_some(),
        Err(error) => { egdata_log(format!("settings: keychain status error: {error}")); return Err(error); }
    };
    let cached_games = match load_cache(&app) {
        Ok(cache) => cache.len(),
        Err(error) => { egdata_log(format!("settings: cache status error: {error}")); return Err(error); }
    };
    egdata_log(format!("settings: configured={configured} cached_games={cached_games}"));
    Ok(EgdataStatus { configured, cached_games })
}

#[tauri::command]
pub fn set_egdata_api_key(api_key: String) -> Result<EgdataStatus, String> {
    let value = api_key.trim();
    if value.is_empty() {
        match key_entry()?.delete_credential() {
            Ok(()) | Err(KeyringError::NoEntry) => {}
            Err(error) => return Err(format!("Suppression de la clé impossible : {error}")),
        }
        egdata_log("settings: API credential deleted");
        return Ok(EgdataStatus { configured: false, cached_games: 0 });
    }
    if value.len() > 512 || value.chars().any(char::is_control) {
        return Err("Clé API EGData invalide.".to_string());
    }
    key_entry()?.set_password(value)
        .map_err(|error| format!("Enregistrement dans le coffre sécurisé impossible : {error}"))?;
    egdata_log("settings: API credential saved to OS keychain (value redacted)");
    Ok(EgdataStatus { configured: true, cached_games: 0 })
}

fn cache_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir()
        .map_err(|error| format!("Dossier de configuration indisponible : {error}"))?;
    Ok(dir.join("egdata_epic_identity_cache.json"))
}

fn load_cache(app: &AppHandle) -> Result<HashMap<String, CachedEpicIdentity>, String> {
    let path = cache_path(app)?;
    egdata_log(format!("cache read: {}", path.display()));
    let Ok(raw) = fs::read_to_string(&path) else { egdata_log("cache read: file absent or inaccessible; treating as empty"); return Ok(HashMap::new()); };
    let parsed: HashMap<String, CachedEpicIdentity> = serde_json::from_str(&raw)
        .map_err(|error| format!("Cache EGData invalide : {error}"))?;
    egdata_log(format!("cache: loaded {} entries", parsed.len()));
    Ok(parsed)
}

fn save_cache(app: &AppHandle, cache: &HashMap<String, CachedEpicIdentity>) -> Result<(), String> {
    let path = cache_path(app)?;
    egdata_log(format!("cache write: {} entries -> {}", cache.len(), path.display()));
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("Création du cache EGData impossible : {error}"))?;
    }
    let raw = serde_json::to_vec_pretty(cache).map_err(|error| error.to_string())?;
    fs::write(path, raw).map_err(|error| format!("Écriture du cache EGData impossible : {error}"))
}

fn string_field<'a>(value: &'a Value, names: &[&str]) -> Option<&'a str> {
    names.iter().find_map(|name| value.get(*name).and_then(Value::as_str))
}

fn extract_asset_identity(raw: Value, artifact_id: &str) -> Option<CachedEpicIdentity> {
    let data = raw.get("data").unwrap_or(&raw);
    let asset = data.get("asset").unwrap_or(data);
    let namespace = string_field(asset, &["namespace", "namespaceId", "catalogNamespace"])?;
    let item_id = string_field(asset, &["itemId", "item_id", "catalogItemId"])?;
    if namespace.trim().is_empty() || item_id.trim().is_empty() { return None; }
    Some(CachedEpicIdentity {
        artifact_id: artifact_id.to_ascii_lowercase(),
        namespace: namespace.trim().to_string(),
        item_id: item_id.trim().to_string(),
        offer_id: string_field(asset, &["offerId", "offer_id"]).map(str::to_string),
        installed_size_bytes: asset.get("installedSizeBytes").or_else(|| asset.get("installed_size_bytes")).and_then(Value::as_u64).unwrap_or(0),
        hero_url: String::new(),
        logo_url: String::new(),
        cover_url: String::new(),
        icon_url: String::new(),
        artwork_checked: false,
        updated_at: chrono::Utc::now().timestamp().max(0) as u64,
    })
}

async fn resolve_artifact(client: &Client, api_key: &str, artifact_id: &str) -> Result<Option<CachedEpicIdentity>, String> {
    let url = format!("{API_BASE}/assets/{}", url::form_urlencoded::byte_serialize(artifact_id.as_bytes()).collect::<String>());
    egdata_log(format!("api: GET {url} (credential redacted)"));
    let response = client.get(url).header("X-API-Key", api_key).send().await
        .map_err(|error| { egdata_log(format!("api transport error artifact={artifact_id}: {error}")); format!("Connexion EGData impossible : {error}") })?;
    egdata_log(format!("api: artifact={artifact_id} HTTP {}", response.status()));
    if response.status() == reqwest::StatusCode::NOT_FOUND { egdata_log(format!("api: artifact={artifact_id} not found")); return Ok(None); }
    let status = response.status();
    if !status.is_success() {
        let detail = response.text().await.unwrap_or_default().chars().take(500).collect::<String>();
        egdata_log(format!("api error artifact={artifact_id} HTTP {status}; body={detail:?}"));
        return Err(format!("EGData a refusé la résolution (HTTP {status}). {detail}"));
    }
    let raw: Value = response.json().await.map_err(|error| { egdata_log(format!("api JSON error artifact={artifact_id}: {error}")); format!("Réponse EGData invalide : {error}") })?;
    let identity = extract_asset_identity(raw.clone(), artifact_id);
    match &identity {
        Some(found) => egdata_log(format!("api parsed: artifact={artifact_id} namespace={} item={} offer={:?}", found.namespace, found.item_id, found.offer_id)),
        None => egdata_log(format!("api parse miss artifact={artifact_id}; response={}", raw.to_string().chars().take(1200).collect::<String>())),
    }
    Ok(identity)
}

fn key_images_from_item(raw: &Value) -> Vec<(String, String)> {
    let mut candidates = vec![raw];
    if let Some(data) = raw.get("data") { candidates.push(data); }
    if let Some(item) = raw.get("item") { candidates.push(item); }
    if let Some(data) = raw.get("data").and_then(|value| value.get("item")) { candidates.push(data); }

    for candidate in candidates {
        let images = candidate.get("keyImages").or_else(|| candidate.get("key_images"));
        if let Some(images) = images.and_then(Value::as_array) {
            return images.iter().filter_map(|image| {
                let kind = string_field(image, &["type", "kind"])?;
                let url = string_field(image, &["url"])?;
                (!kind.trim().is_empty() && !url.trim().is_empty())
                    .then(|| (kind.trim().to_string(), url.trim().to_string()))
            }).collect();
        }
    }
    Vec::new()
}

fn pick_egdata_image(images: &[(String, String)], priorities: &[&str]) -> String {
    priorities.iter().find_map(|priority| {
        images.iter().find(|(kind, url)| {
            kind.eq_ignore_ascii_case(priority) && !url.trim().is_empty()
        }).map(|(_, url)| url.clone())
    }).unwrap_or_default()
}

async fn egdata_get_json(client: &Client, api_key: &str, path: &str) -> Option<Value> {
    let url = format!("{API_BASE}{path}");
    egdata_log(format!("catalog: GET {url}"));
    let response = match client.get(&url).header("X-API-Key", api_key).send().await {
        Ok(response) => response,
        Err(error) => {
            egdata_log(format!("catalog: request failed path={path}: {error}"));
            return None;
        }
    };
    if !response.status().is_success() {
        egdata_log(format!("catalog: HTTP {} path={path}", response.status()));
        return None;
    }
    match response.json::<Value>().await {
        Ok(value) => Some(value),
        Err(error) => {
            egdata_log(format!("catalog: JSON parse failed path={path}: {error}"));
            None
        }
    }
}

fn collect_key_images(raw: &Value) -> Vec<(String, String)> {
    let mut images = key_images_from_item(raw);
    if let Some(data) = raw.get("data") {
        images.extend(key_images_from_item(data));
    }
    images
}

fn installed_size_from_assets(raw: &Value) -> u64 {
    let values = raw.as_array()
        .or_else(|| raw.get("data").and_then(Value::as_array))
        .or_else(|| raw.get("assets").and_then(Value::as_array))
        .or_else(|| raw.get("data").and_then(|v| v.get("assets")).and_then(Value::as_array));
    values.map(|assets| assets.iter().filter_map(|asset| {
        asset.get("installedSizeBytes")
            .or_else(|| asset.get("installed_size_bytes"))
            .and_then(Value::as_u64)
    }).fold(0u64, u64::saturating_add)).unwrap_or(0)
}

async fn fetch_item_artwork(
    client: &Client,
    api_key: &str,
    item_id: &str,
) -> (String, String, String, String, u64) {
    let encoded = url::form_urlencoded::byte_serialize(item_id.as_bytes()).collect::<String>();
    // Keep endpoint paths alive for the futures borrowed by tokio::join!.
    let item_path = format!("/items/{encoded}");
    let offer_path = format!("/items/{encoded}/offer");
    let assets_path = format!("/items/{encoded}/assets");
    let (item, offer, assets) = tokio::join!(
        egdata_get_json(client, api_key, &item_path),
        egdata_get_json(client, api_key, &offer_path),
        egdata_get_json(client, api_key, &assets_path)
    );

    let mut images = item.as_ref().map(collect_key_images).unwrap_or_default();
    if let Some(offer) = offer.as_ref() {
        images.extend(collect_key_images(offer));
    }
    // Some EGData item responses expose the related offer as an embedded object.
    if let Some(embedded_offer) = item.as_ref().and_then(|v| v.get("offer")) {
        images.extend(collect_key_images(embedded_offer));
    }
    let installed_size = assets.as_ref().map(installed_size_from_assets).unwrap_or(0);
    egdata_log(format!("artwork: item={item_id} keyImages={} assets_installed_size={installed_size}", images.len()));
    if images.is_empty() {
        egdata_log(format!("artwork: no keyImages returned for item={item_id}; item endpoint success={} offer endpoint success={}", item.is_some(), offer.is_some()));
    }
    let hero = pick_egdata_image(&images, &["DieselGameBoxWide", "OfferImageWide", "DieselStoreFrontWide", "TakeoverWide", "Featured", "DieselGameBox"]);
    let logo = pick_egdata_image(&images, &["DieselGameBoxLogo", "DieselGameBoxLogo2x"]);
    let cover = pick_egdata_image(&images, &["DieselGameBoxTall", "OfferImageTall", "DieselGameBox", "Featured"]);
    let icon = pick_egdata_image(&images, &["AndroidIcon", "Featured", "DieselGameBoxTall", "DieselGameBox"]);
    (hero, logo, cover, icon, installed_size)
}

/// Resolves ArtifactIds once and stores namespace/item IDs locally. A miss or
/// network failure never prevents the game from remaining launchable by ArtifactId.
pub async fn enrich_epic_games(app: &AppHandle, games: &mut [crate::models::Game]) {
    let epic_count = games.iter().filter(|game| game.source == "epic").count();
    egdata_log(format!("discovery started: games={} epic_games={epic_count}", games.len()));
    let api_key = match read_api_key() {
        Ok(Some(key)) => { egdata_log("API key present in OS keychain"); key },
        Ok(None) => { egdata_log("No API key configured; EGData skipped"); return; },
        Err(error) => { egdata_log(format!("Keychain read failed: {error}")); return; },
    };
    let mut cache = match load_cache(app) { Ok(cache) => cache, Err(error) => { egdata_log(format!("discovery: cache load failed: {error}")); HashMap::new() } };
    let client = match Client::builder().timeout(Duration::from_secs(12))
        .user_agent(concat!("KamiLauncher/", env!("CARGO_PKG_VERSION"))).build() {
        Ok(client) => client,
        Err(error) => { egdata_log(format!("HTTP client initialization failed: {error}")); return; },
    };

    let mut resolved_count = 0usize;
    let mut miss_count = 0usize;
    let mut skipped_count = 0usize;
    for game in games.iter_mut().filter(|game| game.source == "epic") {
        egdata_log(format!("examining game name={:?} game_id={:?} appid={:?}", game.name, game.id, game.appid));
        let Some(artifact_id) = game.appid.as_deref()
            .filter(|id| id.len() == 32 && id.bytes().all(|byte| byte.is_ascii_hexdigit()))
            .map(str::to_ascii_lowercase) else { skipped_count += 1; egdata_log(format!("SKIP {}: appid is not a 32-char ArtifactId", game.name)); continue; };

        let identity = if let Some(found) = cache.get(&artifact_id) {
            egdata_log(format!("cache HIT game={} artifact={artifact_id}", game.name));
            Some(found.clone())
        } else {
            egdata_log(format!("cache MISS game={} artifact={artifact_id}; requesting API", game.name));
            match resolve_artifact(&client, &api_key, &artifact_id).await {
                Ok(Some(found)) => {
                    cache.insert(artifact_id.clone(), found.clone());
                    Some(found)
                }
                Ok(None) => { miss_count += 1; egdata_log(format!("NOT FOUND game={} artifact={artifact_id}", game.name)); None },
                Err(error) => { egdata_log(format!("LOOKUP ERROR game={} artifact={artifact_id}: {error}", game.name)); None }
            }
        };
        if let Some(mut identity) = identity {
            // A previous lookup may have completed without finding artwork. Do not
            // permanently cache an empty result: retry on each library refresh so
            // newly supported EGData endpoints / catalog data can populate it.
            let has_any_artwork = !identity.hero_url.is_empty()
                || !identity.logo_url.is_empty()
                || !identity.cover_url.is_empty()
                || !identity.icon_url.is_empty();
            if !identity.artwork_checked || !has_any_artwork {
                egdata_log(format!(
                    "artwork refresh: game={} item={} checked={} has_any_artwork={}",
                    game.name, identity.item_id, identity.artwork_checked, has_any_artwork
                ));
                let (hero, logo, cover, icon, assets_installed_size) = fetch_item_artwork(&client, &api_key, &identity.item_id).await;
                if identity.installed_size_bytes == 0 && assets_installed_size > 0 {
                    identity.installed_size_bytes = assets_installed_size;
                }
                identity.artwork_checked = true;
                if !hero.is_empty() { identity.hero_url = hero; }
                if !logo.is_empty() { identity.logo_url = logo; }
                if !cover.is_empty() { identity.cover_url = cover; }
                if !icon.is_empty() { identity.icon_url = icon; }
                cache.insert(artifact_id.clone(), identity.clone());
            }
            if game.size_on_disk == 0 && identity.installed_size_bytes > 0 {
                game.size_on_disk = identity.installed_size_bytes;
                egdata_log(format!("size: game={} using EGData installedSizeBytes={}", game.name, game.size_on_disk));
            }
            if !identity.hero_url.is_empty() { game.hero_url = identity.hero_url.clone(); }
            if !identity.logo_url.is_empty() { game.logo_url = identity.logo_url.clone(); }
            if !identity.cover_url.is_empty() { game.cover_url = identity.cover_url.clone(); }
            if !identity.icon_url.is_empty() { game.icon_url = identity.icon_url.clone(); }
            // Prefer SteamGridDB for transparent logos, then fall back to IGDB.
            if game.logo_url.trim().is_empty() {
                let artwork_settings = crate::storage::load_settings(app);
                if !artwork_settings.steamgriddb_api_key.trim().is_empty() {
                    if let Ok(matches) = crate::steamgriddb::search_steamgriddb_games(game.name.clone(), artwork_settings.steamgriddb_api_key.clone()).await {
                        let wanted = game.name.trim().to_lowercase();
                        if let Some(found) = matches.into_iter().find(|entry| entry.name.trim().to_lowercase() == wanted) {
                            if let Some(logo) = found.logo_url.filter(|url| !url.trim().is_empty()) { game.logo_url = logo; }
                        }
                    }
                }
                if game.logo_url.trim().is_empty() {
                    if let Ok(matches) = crate::igdb::search_igdb_games(game.name.clone()).await {
                        let wanted = game.name.trim().to_lowercase();
                        if let Some(found) = matches.into_iter().find(|entry| entry.name.trim().to_lowercase() == wanted) {
                            if let Some(logo) = found.logo_url.filter(|url| !url.trim().is_empty()) { game.logo_url = logo; }
                        }
                    }
                }
            }
            let launch_id = format!("{}:{}:{}", identity.namespace, identity.item_id, artifact_id);
            egdata_log(format!("RESOLVED game={} launch_id={} artwork(hero={}, logo={}, cover={}, icon={})", game.name, launch_id, !identity.hero_url.is_empty(), !identity.logo_url.is_empty(), !identity.cover_url.is_empty(), !identity.icon_url.is_empty()));
            game.appid = Some(launch_id);
            resolved_count += 1;
        } else {
            egdata_log(format!("UNRESOLVED game={} artifact={artifact_id}; preserving ArtifactId", game.name));
        }
    }
    egdata_log(format!("discovery finished: resolved={resolved_count} not_found={miss_count} skipped={skipped_count} cache_entries={}", cache.len()));
    if let Err(error) = save_cache(app, &cache) { egdata_log(format!("cache save FAILED: {error}")); }
}



#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpicBackgroundOption {
    pub url: String,
    pub source: String,
    pub kind: String,
}

async fn fetch_item_backgrounds(client: &Client, api_key: &str, item_id: &str) -> Vec<EpicBackgroundOption> {
    let encoded = url::form_urlencoded::byte_serialize(item_id.as_bytes()).collect::<String>();
    let item_path = format!("/items/{encoded}");
    let offer_path = format!("/items/{encoded}/offer");
    let (item, offer) = tokio::join!(
        egdata_get_json(client, api_key, &item_path),
        egdata_get_json(client, api_key, &offer_path)
    );
    let mut images = item.as_ref().map(collect_key_images).unwrap_or_default();
    if let Some(value) = offer.as_ref() { images.extend(collect_key_images(value)); }
    if let Some(value) = item.as_ref().and_then(|v| v.get("offer")) {
        images.extend(collect_key_images(value));
    }
    const WIDE_TYPES: &[&str] = &[
        "DieselGameBoxWide", "OfferImageWide", "DieselStoreFrontWide",
        "TakeoverWide", "Featured", "DieselGameBox",
    ];
    let mut seen = std::collections::HashSet::new();
    images.into_iter().filter_map(|(kind, url)| {
        let is_background = WIDE_TYPES.iter().any(|candidate| kind.eq_ignore_ascii_case(candidate));
        let valid_url = url.starts_with("https://") || url.starts_with("http://");
        (is_background && valid_url && seen.insert(url.clone())).then_some(EpicBackgroundOption {
            url, source: "EGData".to_string(), kind,
        })
    }).collect()
}

#[tauri::command]
pub async fn get_epic_game_backgrounds(app: AppHandle, artifact_id: String) -> Result<Vec<EpicBackgroundOption>, String> {
    let artifact_id = artifact_id.trim().to_ascii_lowercase();
    if artifact_id.len() != 32 || !artifact_id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("ArtifactId Epic invalide.".to_string());
    }
    let api_key = read_api_key()?.ok_or_else(|| "Clé API EGData non configurée.".to_string())?;
    let mut cache = load_cache(&app)?;
    let identity = match cache.get(&artifact_id).cloned() {
        Some(found) => found,
        None => {
            let client = Client::builder().timeout(Duration::from_secs(12))
                .user_agent(concat!("KamiLauncher/", env!("CARGO_PKG_VERSION"))).build()
                .map_err(|error| error.to_string())?;
            resolve_artifact(&client, &api_key, &artifact_id).await?
                .ok_or_else(|| "Jeu introuvable dans EGData.".to_string())?
        }
    };
    let client = Client::builder().timeout(Duration::from_secs(12))
        .user_agent(concat!("KamiLauncher/", env!("CARGO_PKG_VERSION"))).build()
        .map_err(|error| error.to_string())?;
    let backgrounds = fetch_item_backgrounds(&client, &api_key, &identity.item_id).await;
    egdata_log(format!("background gallery: artifact={artifact_id} results={}", backgrounds.len()));
    cache.insert(artifact_id, identity);
    let _ = save_cache(&app, &cache);
    Ok(backgrounds)
}


#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpicGameMetadata {
    pub details: crate::models::GameDetails,
    pub logo_url: String,
    pub metadata_source: String,
}

fn find_json_string<'a>(value: &'a Value, keys: &[&str]) -> Option<&'a str> {
    if let Some(object) = value.as_object() {
        for key in keys {
            if let Some(found) = object.get(*key).and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
                return Some(found);
            }
        }
        for child in object.values() {
            if let Some(found) = find_json_string(child, keys) { return Some(found); }
        }
    } else if let Some(array) = value.as_array() {
        for child in array {
            if let Some(found) = find_json_string(child, keys) { return Some(found); }
        }
    }
    None
}

fn find_json_names(value: &Value, keys: &[&str]) -> Vec<String> {
    fn walk(value: &Value, keys: &[&str], out: &mut Vec<String>) {
        if let Some(object) = value.as_object() {
            for key in keys {
                if let Some(array) = object.get(*key).and_then(Value::as_array) {
                    for item in array {
                        let name = item.as_str().or_else(|| item.get("name").and_then(Value::as_str));
                        if let Some(name) = name.filter(|s| !s.trim().is_empty()) { out.push(name.trim().to_string()); }
                    }
                }
            }
            for child in object.values() { walk(child, keys, out); }
        } else if let Some(array) = value.as_array() {
            for child in array { walk(child, keys, out); }
        }
    }
    let mut out = Vec::new();
    walk(value, keys, &mut out);
    out.sort();
    out.dedup();
    out
}

fn metadata_from_egdata(item: &Value, offer: Option<&Value>, appid: &str) -> Option<crate::models::GameDetails> {
    let combined = offer.map(|offer| serde_json::json!({"item": item, "offer": offer})).unwrap_or_else(|| item.clone());
    let title = find_json_string(&combined, &["title", "name", "displayName"]);
    let description = find_json_string(&combined, &["description", "longDescription", "shortDescription"]).unwrap_or_default();
    let developers = find_json_names(&combined, &["developers", "developer"]);
    let publishers = find_json_names(&combined, &["publishers", "publisher"]);
    let genres = find_json_names(&combined, &["genres", "genre"]);
    let release_date = find_json_string(&combined, &["releaseDate", "release_date", "effectiveDate"]).unwrap_or_default();
    let has_data = title.is_some() || !description.is_empty() || !developers.is_empty()
        || !publishers.is_empty() || !genres.is_empty() || !release_date.is_empty();
    has_data.then(|| crate::models::GameDetails {
        appid: appid.to_string(),
        short_description: description.to_string(),
        developers, publishers, release_date: release_date.to_string(),
        genres, metacritic_score: None, screenshots: Vec::new(),
        header_image: String::new(),
    })
}

#[tauri::command]
pub async fn get_epic_game_metadata(app: AppHandle, artifact_id: String, game_name: String) -> Result<EpicGameMetadata, String> {
    let artifact_id = artifact_id.trim().to_ascii_lowercase();
    if artifact_id.len() != 32 || !artifact_id.bytes().all(|byte| byte.is_ascii_hexdigit()) { return Err("ArtifactId Epic invalide.".to_string()); }
    let api_key = read_api_key().ok().flatten();
    let mut identity = load_cache(&app).ok().and_then(|cache| cache.get(&artifact_id).cloned());
    if identity.is_none() {
        if let Some(key) = api_key.as_deref() {
            let client = Client::builder().timeout(Duration::from_secs(12)).build().map_err(|error| error.to_string())?;
            identity = resolve_artifact(&client, key, &artifact_id).await.ok().flatten();
        }
    }
    let mut details: Option<crate::models::GameDetails> = None;
    if let (Some(key), Some(identity)) = (api_key.as_deref(), identity.as_ref()) {
        let client = Client::builder().timeout(Duration::from_secs(12)).user_agent(concat!("KamiLauncher/", env!("CARGO_PKG_VERSION"))).build().map_err(|error| error.to_string())?;
        let encoded = url::form_urlencoded::byte_serialize(identity.item_id.as_bytes()).collect::<String>();
        let item_path = format!("/items/{encoded}"); let offer_path = format!("/items/{encoded}/offer");
        let (item, offer) = tokio::join!(egdata_get_json(&client, key, &item_path), egdata_get_json(&client, key, &offer_path));
        details = item.as_ref().and_then(|value| metadata_from_egdata(value, offer.as_ref(), &identity.item_id));
    }
    let mut metadata_source = if details.is_some() { "EGData".to_string() } else { String::new() };
    let needs_igdb = details.as_ref().map(|v| v.short_description.is_empty() || v.developers.is_empty() || v.publishers.is_empty() || v.genres.is_empty() || v.release_date.is_empty()).unwrap_or(true);
    if needs_igdb {
        if let Ok(matches) = crate::igdb::search_igdb_games(game_name.clone()).await {
            let wanted = game_name.trim().to_lowercase();
            if let Some(found) = matches.into_iter().find(|entry| entry.name.trim().to_lowercase() == wanted) {
                let igdb = crate::models::GameDetails {
                    appid: artifact_id.clone(), short_description: found.summary.unwrap_or_default(), developers: found.developers, publishers: found.publishers,
                    release_date: found.first_release_date.map(|stamp| chrono::DateTime::from_timestamp(stamp as i64, 0).map(|date| date.format("%d/%m/%Y").to_string()).unwrap_or_default()).unwrap_or_default(),
                    genres: found.genres, metacritic_score: None, screenshots: found.artwork_urls, header_image: found.cover_url.unwrap_or_default(),
                };
                if let Some(current) = details.as_mut() {
                    if current.short_description.is_empty() { current.short_description = igdb.short_description; }
                    if current.developers.is_empty() { current.developers = igdb.developers; }
                    if current.publishers.is_empty() { current.publishers = igdb.publishers; }
                    if current.release_date.is_empty() { current.release_date = igdb.release_date; }
                    if current.genres.is_empty() { current.genres = igdb.genres; }
                    if current.screenshots.is_empty() { current.screenshots = igdb.screenshots; }
                    if current.header_image.is_empty() { current.header_image = igdb.header_image; }
                    metadata_source = "EGData + IGDB fallback".to_string();
                } else { details = Some(igdb); metadata_source = "IGDB".to_string(); }
            }
        }
    }
    let settings = crate::storage::load_settings(&app); let mut logo_url = String::new();
    if !settings.steamgriddb_api_key.trim().is_empty() {
        if let Ok(matches) = crate::steamgriddb::search_steamgriddb_games(game_name.clone(), settings.steamgriddb_api_key).await {
            let wanted = game_name.trim().to_lowercase();
            if let Some(found) = matches.into_iter().find(|entry| entry.name.trim().to_lowercase() == wanted) { logo_url = found.logo_url.unwrap_or_default(); }
        }
    }
    if logo_url.is_empty() {
        if let Ok(matches) = crate::igdb::search_igdb_games(game_name.clone()).await {
            let wanted = game_name.trim().to_lowercase();
            if let Some(found) = matches.into_iter().find(|entry| entry.name.trim().to_lowercase() == wanted) { logo_url = found.logo_url.unwrap_or_default(); }
        }
    }
    let details = details.ok_or_else(|| "EGData et IGDB n'ont fourni aucune métadonnée pour ce jeu.".to_string())?;
    egdata_log(format!("metadata: game={game_name:?} source={metadata_source} steamgriddb_logo={}", !logo_url.is_empty()));
    Ok(EpicGameMetadata { details, logo_url, metadata_source })
}
/// Force-refresh one Epic game's EGData artwork, bypassing the normal artwork cache guard.
#[tauri::command]
pub async fn refresh_epic_game_artwork(app: AppHandle, artifact_id: String) -> Result<(), String> {
    let artifact_id = artifact_id.trim().to_ascii_lowercase();
    if artifact_id.len() != 32 || !artifact_id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err("ArtifactId Epic invalide.".to_string());
    }
    egdata_log(format!("manual artwork refresh requested: artifact={artifact_id}"));
    let api_key = read_api_key()?.ok_or_else(|| "Configurez votre clé API EGData dans les paramètres.".to_string())?;
    let mut cache = load_cache(&app)?;
    let mut identity = match cache.get(&artifact_id).cloned() {
        Some(identity) => identity,
        None => {
            egdata_log(format!("manual refresh: cache miss artifact={artifact_id}; resolving identity"));
            let client = Client::builder().timeout(Duration::from_secs(12))
                .user_agent(concat!("KamiLauncher/", env!("CARGO_PKG_VERSION"))).build()
                .map_err(|error| error.to_string())?;
            resolve_artifact(&client, &api_key, &artifact_id).await?
                .ok_or_else(|| format!("Jeu Epic introuvable dans EGData ({artifact_id})."))?
        }
    };
    if identity.item_id.trim().is_empty() {
        return Err("EGData n'a pas fourni d'identifiant d'article pour ce jeu.".to_string());
    }
    let client = Client::builder().timeout(Duration::from_secs(12))
        .user_agent(concat!("KamiLauncher/", env!("CARGO_PKG_VERSION"))).build()
        .map_err(|error| error.to_string())?;
    let (hero, logo, cover, icon, installed_size) =
        fetch_item_artwork(&client, &api_key, &identity.item_id).await;
    if !hero.is_empty() { identity.hero_url = hero; }
    if !logo.is_empty() { identity.logo_url = logo; }
    if !cover.is_empty() { identity.cover_url = cover; }
    if !icon.is_empty() { identity.icon_url = icon; }
    if identity.installed_size_bytes == 0 && installed_size > 0 {
        identity.installed_size_bytes = installed_size;
    }
    identity.artwork_checked = true;
    identity.updated_at = chrono::Utc::now().timestamp().max(0) as u64;
    egdata_log(format!(
        "manual refresh finished: artifact={artifact_id} hero={} logo={} cover={} icon={} size={}",
        !identity.hero_url.is_empty(), !identity.logo_url.is_empty(),
        !identity.cover_url.is_empty(), !identity.icon_url.is_empty(),
        identity.installed_size_bytes
    ));
    cache.insert(artifact_id, identity);
    save_cache(&app, &cache)?;
    Ok(())
}

/// Rebuilds the launcher-compatible namespace:item:ArtifactId ID from the cache.
pub fn cached_launch_id(app: &AppHandle, artifact_id: &str, app_name: &str) -> Option<String> {
    egdata_log(format!("launch cache lookup: game={app_name:?} artifact={artifact_id:?}"));
    let cache = match load_cache(app) { Ok(cache) => cache, Err(error) => { egdata_log(format!("launch cache read error: {error}")); return None; } };
    let identity = match cache.get(&artifact_id.to_ascii_lowercase()) { Some(identity) => identity, None => { egdata_log(format!("launch cache MISS artifact={artifact_id}")); return None; } };
    let launch_id = format!("{}:{}:{}", identity.namespace, identity.item_id, artifact_id);
    egdata_log(format!("launch cache HIT => {launch_id}"));
    Some(launch_id)
}

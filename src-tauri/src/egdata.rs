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
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EgdataStatus { pub configured: bool, pub cached_games: usize }

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct CachedEpicIdentity {
    artifact_id: String,
    namespace: String,
    item_id: String,
    offer_id: Option<String>,
    updated_at: u64,
}

fn key_entry() -> Result<Entry, String> {\n    egdata_log("keyring: opening EGData credential entry");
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
    Ok(EgdataStatus {
        configured: read_api_key()?.is_some(),
        cached_games: load_cache(&app)?.len(),
    })
}

#[tauri::command]
pub fn set_egdata_api_key(api_key: String) -> Result<EgdataStatus, String> {
    let value = api_key.trim();
    if value.is_empty() {
        match key_entry()?.delete_credential() {
            Ok(()) | Err(KeyringError::NoEntry) => {}
            Err(error) => return Err(format!("Suppression de la clé impossible : {error}")),
        }
        egdata_log("settings: API credential deleted");\n        return Ok(EgdataStatus { configured: false, cached_games: 0 });
    }
    if value.len() > 512 || value.chars().any(char::is_control) {
        return Err("Clé API EGData invalide.".to_string());
    }
    key_entry()?.set_password(value)
        .map_err(|error| format!("Enregistrement dans le coffre sécurisé impossible : {error}"))?;
    egdata_log("settings: API credential saved to OS keychain (value redacted)");\n    Ok(EgdataStatus { configured: true, cached_games: 0 })
}

fn cache_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir()
        .map_err(|error| format!("Dossier de configuration indisponible : {error}"))?;
    Ok(dir.join("egdata_epic_identity_cache.json"))
}

fn load_cache(app: &AppHandle) -> Result<HashMap<String, CachedEpicIdentity>, String> {
    let path = cache_path(app)?;
    let Ok(raw) = fs::read_to_string(path) else { return Ok(HashMap::new()); };
    let parsed = serde_json::from_str(&raw).map_err(|error| format!("Cache EGData invalide : {error}"))?;\n    egdata_log(format!("cache: loaded {} entries", parsed.len()));\n    Ok(parsed)
}

fn save_cache(app: &AppHandle, cache: &HashMap<String, CachedEpicIdentity>) -> Result<(), String> {
    let path = cache_path(app)?;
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
        updated_at: chrono::Utc::now().timestamp().max(0) as u64,
    })
}

async fn resolve_artifact(client: &Client, api_key: &str, artifact_id: &str) -> Result<Option<CachedEpicIdentity>, String> {
    let url = format!("{API_BASE}/assets/{}", url::form_urlencoded::byte_serialize(artifact_id.as_bytes()).collect::<String>());
    let response = client.get(url).header("X-API-Key", api_key).send().await
        .map_err(|error| format!("Connexion EGData impossible : {error}"))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND { return Ok(None); }
    let status = response.status();
    if !status.is_success() {
        let detail = response.text().await.unwrap_or_default().chars().take(240).collect::<String>();
        return Err(format!("EGData a refusé la résolution (HTTP {status}). {detail}"));
    }
    let raw: Value = response.json().await.map_err(|error| format!("Réponse EGData invalide : {error}"))?;
    Ok(extract_asset_identity(raw, artifact_id))
}

/// Resolves ArtifactIds once and stores namespace/item IDs locally. A miss or
/// network failure never prevents the game from remaining launchable by ArtifactId.
pub async fn enrich_epic_games(app: &AppHandle, games: &mut [crate::models::Game]) {
    let api_key = match read_api_key() {
        Ok(Some(key)) => key,
        _ => return,
    };
    let mut cache = match load_cache(app) { Ok(cache) => cache, Err(error) => { egdata_log(format!("discovery: cache load failed: {error}")); HashMap::new() } };
    let client = match Client::builder().timeout(Duration::from_secs(12))
        .user_agent(concat!("KamiLauncher/", env!("CARGO_PKG_VERSION"))).build() {
        Ok(client) => client,
        Err(_) => return,
    };

    let mut resolved_count = 0usize;\n    let mut miss_count = 0usize;\n    for game in games.iter_mut().filter(|game| game.source == "epic") {\n        egdata_log(format!("discovery: examining game name={:?} game_id={:?} appid={:?}", game.name, game.id, game.appid));
        let Some(artifact_id) = game.appid.as_deref()
            .filter(|id| id.len() == 32 && id.bytes().all(|byte| byte.is_ascii_hexdigit()))
            .map(str::to_ascii_lowercase) else { continue; };

        let identity = if let Some(found) = cache.get(&artifact_id) {
            Some(found.clone())
        } else {
            match resolve_artifact(&client, &api_key, &artifact_id).await {
                Ok(Some(found)) => {
                    cache.insert(artifact_id.clone(), found.clone());
                    Some(found)
                }
                Ok(None) => None,
                Err(error) => {
                    eprintln!("EGData Epic identity lookup failed for {}: {}", game.name, error);
                    None
                }
            }
        };
        if let Some(identity) = identity {
            game.appid = Some(format!("{}:{}:{}", identity.namespace, identity.item_id, artifact_id));
        }
    }
    egdata_log(format!("discovery: enrichment finished; resolved={resolved_count} not_found={miss_count} cache_entries={}", cache.len()));\n    if let Err(error) = save_cache(app, &cache) { egdata_log(format!("cache save FAILED: {error}")); }
}


/// Rebuilds the launcher-compatible namespace:item:ArtifactId ID from the cache.
pub fn cached_launch_id(app: &AppHandle, artifact_id: &str, _app_name: &str) -> Option<String> {
    let cache = load_cache(app).ok()?;
    let identity = cache.get(&artifact_id.to_ascii_lowercase())?;
    Some(format!("{}:{}:{}", identity.namespace, identity.item_id, artifact_id))
}

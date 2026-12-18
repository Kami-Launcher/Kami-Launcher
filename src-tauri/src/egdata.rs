//! EGData (egdata.app): public catalogue of the Epic Games Store. Gives the ids needed to start a game, its official name,
//! description and pictures. Results are stored on disk; the user's API key lives in the system keychain.
use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

use crate::epic_local::epic_launch_id;
use crate::epic_log::log;
use crate::models::{Game, GameDetails};

const API_URL: &str = "https://api.egdata.app/v1";
const CACHE_FILE: &str = "egdata_epic_cache.json";
const NOT_CONFIGURED: &str = "EGData n'est pas configuré. Ajoutez votre clé d'API dans Paramètres > Jeux locaux.";
/// A game EGData could not describe is asked again after this delay.
const RETRY_AFTER: Duration = Duration::from_secs(60 * 60);
/// Remember confirmed catalogue misses across application restarts.
const NEGATIVE_CACHE_FOR: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EgdataStatus {
    pub configured: bool,
}

/// One picture. `category`: hero, cover, logo or icon.
#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct EgdataImage {
    pub url: String,
    pub kind: String,
    pub category: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

/// Raised when the way answers are read changes: what was stored before is asked again.
const RECORD_VERSION: u32 = 3;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Record {
    version: u32,
    namespace: String,
    item_id: String,
    /// Complete launch id of the game sold in the store, when the installed files carry the id of an internal build.
    published: String,
    title: String,
    description: String,
    developer: String,
    publisher: String,
    release_date: String,
    installed_size_bytes: u64,
    images: Vec<EgdataImage>,
    /// Text shown on the game page, completed with IGDB; filled the first time the page is opened.
    details: Option<GameDetails>,
    /// Unix timestamp until which a confirmed catalogue miss should not be requested again.
    negative_cache_until_unix: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpicMetadata {
    pub title: String,
    pub details: GameDetails,
    pub images: Vec<EgdataImage>,
}

// ---- API key ----

// Cache the EGData credential after its first Keychain read.
static API_KEY_CACHE: OnceLock<Mutex<Option<Option<String>>>> = OnceLock::new();

fn api_key_cache() -> &'static Mutex<Option<Option<String>>> {
    API_KEY_CACHE.get_or_init(|| Mutex::new(None))
}

fn read_key() -> Result<Option<String>, String> {
    let mut cache = api_key_cache()
        .lock()
        .map_err(|_| "Cache EGData indisponible.".to_string())?;
    if let Some(value) = cache.as_ref() {
        return Ok(value.clone());
    }

    let entry = keyring::Entry::new("com.gamelauncher.egdata", "api-key")
        .map_err(|error| format!("Coffre sécurisé indisponible : {error}"))?;
    let value = match entry.get_password() {
        Ok(value) if !value.trim().is_empty() => Some(value),
        Ok(_) | Err(keyring::Error::NoEntry) => None,
        Err(error) => return Err(format!("Lecture du coffre sécurisé impossible : {error}")),
    };
    *cache = Some(value.clone());
    Ok(value)
}

fn update_cached_key(value: Option<String>) -> Result<(), String> {
    *api_key_cache()
        .lock()
        .map_err(|_| "Cache EGData indisponible.".to_string())? = Some(value);
    Ok(())
}

#[tauri::command]
pub fn get_egdata_status() -> Result<EgdataStatus, String> {
    Ok(EgdataStatus { configured: read_key()?.is_some() })
}

#[tauri::command]
pub async fn set_egdata_key(key: String) -> Result<EgdataStatus, String> {
    let key = key.trim().to_string();
    if key.is_empty() || key.len() > 512 || key.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("La clé d'API EGData est invalide.".to_string());
    }
    // Checked before saving, so a typo never replaces a working key.
    get_json(&http_client()?, &key, "/items?limit=1").await?;
    keyring::Entry::new("com.gamelauncher.egdata", "api-key")
        .map_err(|error| format!("Coffre sécurisé indisponible : {error}"))?
        .set_password(&key)
        .map_err(|error| format!("Enregistrement dans le coffre sécurisé impossible : {error}"))?;
    update_cached_key(Some(key.clone()))?;
    if let Ok(mut tried) = TRIED.lock() {
        *tried = None;
    }
    Ok(EgdataStatus { configured: true })
}

#[tauri::command]
pub fn clear_egdata_key() -> Result<EgdataStatus, String> {
    let entry = keyring::Entry::new("com.gamelauncher.egdata", "api-key")
        .map_err(|error| format!("Coffre sécurisé indisponible : {error}"))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => {
            update_cached_key(None)?;
            Ok(EgdataStatus { configured: false })
        }
        Err(error) => Err(format!("Suppression du coffre sécurisé impossible : {error}")),
    }
}

// ---- Disk cache, keyed by the Epic app name ----

static CACHE_LOCK: Mutex<()> = Mutex::new(());

fn cache_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join(CACHE_FILE))
}

fn read_cache(app: &AppHandle) -> HashMap<String, Record> {
    cache_path(app)
        .and_then(|path| fs::read(path).ok())
        .and_then(|raw| serde_json::from_slice(&raw).ok())
        .unwrap_or_default()
}

fn store(app: &AppHandle, app_name: &str, record: &Record) {
    let _guard = CACHE_LOCK.lock();
    let mut cache = read_cache(app);
    cache.insert(app_name.to_ascii_lowercase(), record.clone());
    let Some(path) = cache_path(app) else {
        return;
    };
    if let Some(dir) = path.parent() {
        let _ = fs::create_dir_all(dir);
    }
    // Written aside then renamed: a crash never leaves a half-written cache.
    let aside = path.with_extension("tmp");
    let saved = serde_json::to_vec(&cache)
        .map_err(|error| error.to_string())
        .and_then(|raw| fs::write(&aside, raw).and_then(|_| fs::rename(&aside, &path)).map_err(|error| error.to_string()));
    if let Err(error) = saved {
        log(&format!("EGData : enregistrement local impossible : {error}"));
    }
}

// ---- Launch ids ----

/// (namespace, item id, app name) of an Epic launch id; the first two are empty when only the app name is known.
fn split_launch_id(launch_id: &str) -> (&str, &str, &str) {
    let mut parts = launch_id.trim().splitn(3, ':');
    match (parts.next(), parts.next(), parts.next()) {
        (Some(namespace), Some(item), Some(app)) => (namespace, item, app),
        _ => ("", "", launch_id.trim()),
    }
}

/// "namespace:item:ArtifactId" when EGData already identified the game, otherwise the id unchanged. Never asks the network.
/// Not on Linux, where Heroic expects the bare id.
pub fn cached_launch_id(app: &AppHandle, launch_id: &str) -> String {
    if cfg!(target_os = "linux") || launch_id.contains(':') {
        return launch_id.to_string();
    }
    match read_cache(app).get(&launch_id.to_ascii_lowercase()) {
        Some(known) if !known.published.is_empty() => known.published.clone(),
        Some(known) if !known.namespace.is_empty() && !known.item_id.is_empty() => {
            epic_launch_id(&known.namespace, &known.item_id, launch_id)
        }
        // Negative cache entries contain no launch identifiers and must never affect game launch.
        _ => launch_id.to_string(),
    }
}

// ---- Requests ----

fn http_client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(concat!("KamiLauncher/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|error| format!("Client HTTP indisponible : {error}"))
}

/// Calls one endpoint; `None` when EGData has nothing for it.
async fn get_json(client: &Client, key: &str, path: &str) -> Result<Option<Value>, String> {
    let response = client
        .get(format!("{API_URL}{path}"))
        .header("X-API-Key", key)
        .send()
        .await
        .map_err(|error| format!("Connexion à EGData impossible : {error}"))?;
    match response.status() {
        StatusCode::NOT_FOUND | StatusCode::NO_CONTENT => Ok(None),
        StatusCode::UNAUTHORIZED => Err("EGData a refusé la clé d'API. Vérifiez-la dans Paramètres > Jeux locaux.".to_string()),
        StatusCode::FORBIDDEN => Err("Cette clé EGData n'a pas accès au catalogue. Vérifiez ses autorisations sur devs.egdata.app.".to_string()),
        StatusCode::TOO_MANY_REQUESTS => Err("Trop de demandes à EGData. Réessayez dans une minute.".to_string()),
        status if !status.is_success() => Err(format!("EGData a répondu une erreur (HTTP {status}).")),
        _ => response
            .json::<Value>()
            .await
            .map(|value| Some(unwrap_data(value)))
            .map_err(|error| format!("Réponse EGData invalide : {error}")),
    }
}

/// v1 answers are wrapped in {"data": …, "meta": …}.
fn unwrap_data(mut value: Value) -> Value {
    match value.get_mut("data") {
        Some(data) => data.take(),
        None => value,
    }
}

fn text(value: &Value, names: &[&str]) -> String {
    names
        .iter()
        .filter_map(|name| value.get(*name).and_then(Value::as_str))
        .map(str::trim)
        .find(|found| !found.is_empty())
        .unwrap_or_default()
        .to_string()
}

fn category(kind: &str, width: Option<u32>, height: Option<u32>) -> &'static str {
    let kind = kind.to_ascii_lowercase();
    if kind.contains("logo") {
        return "logo";
    }
    if kind.contains("icon") {
        return "icon";
    }
    if kind.contains("tall") {
        return "cover";
    }
    if kind.contains("wide") || kind == "dieselgamebox" || kind == "featured" || kind.contains("screenshot") {
        return "hero";
    }
    match (width, height) {
        (Some(w), Some(h)) if w * 10 < h * 9 => "cover",
        (Some(w), Some(h)) if w * 10 < h * 12 => "icon",
        _ => "hero",
    }
}

fn images_of(value: &Value) -> Vec<EgdataImage> {
    let Some(list) = value.get("keyImages").or_else(|| value.get("key_images")).and_then(Value::as_array) else {
        return Vec::new();
    };
    let size = |image: &Value, name: &str| image.get(name).and_then(Value::as_u64).filter(|n| *n > 0 && *n < 100_000).map(|n| n as u32);
    list.iter()
        .filter_map(|image| {
            let (url, kind) = (text(image, &["url"]), text(image, &["type"]));
            if !url.starts_with("https://") || kind.to_ascii_lowercase().contains("video") {
                return None;
            }
            let (width, height) = (size(image, "width"), size(image, "height"));
            Some(EgdataImage { category: category(&kind, width, height).to_string(), url, kind, width, height })
        })
        .collect()
}

fn installed_size(assets: &Value, app_name: &str) -> u64 {
    assets
        .as_array()
        .into_iter()
        .flatten()
        .find(|asset| text(asset, &["artifactId"]).eq_ignore_ascii_case(app_name))
        .and_then(|asset| asset.get("installedSizeBytes").and_then(Value::as_u64))
        .unwrap_or(0)
}

/// Where a catalogue entry gives its title, best first.
const TITLE_FIELDS: &[&str] = &["title", "productName", "displayName", "shortName"];

/// True when a catalogue title is the game installed in a folder ("Arknights: Endfield" for "Arknights Endfieldgowo U").
fn same_game(title: &str, folder_name: &str) -> bool {
    let (title, folder) = (squash(title), squash(folder_name));
    title.len().min(folder.len()) >= 4 && (title.starts_with(&folder) || folder.starts_with(&title))
}

/// Only what is sold in the store has an offer type; the other entries can be internal builds with meaningless names.
fn is_offer(value: &Value) -> bool {
    !text(value, &["offerType"]).is_empty()
}

/// `sources`: the game's item, its offer, and the base game of its namespace (Null when missing).
fn build_record(namespace: String, item_id: String, folder_name: &str, sources: [&Value; 3]) -> Record {
    let [item, offer, base] = sources;
    let title_of = |value: &Value| text(value, TITLE_FIELDS);
    let trusted: Vec<&Value> = [item, offer, base].into_iter().filter(|value| same_game(&title_of(value), folder_name)).collect();
    let trusted = if trusted.is_empty() { [offer, base].into_iter().filter(|value| is_offer(value)).collect() } else { trusted };
    let first = |values: &[&Value], names: &[&str]| values.iter().map(|value| text(value, names)).find(|found| !found.is_empty()).unwrap_or_default();
    // Store pages are better described than items.
    let pages: Vec<&Value> = trusted.iter().rev().copied().collect();
    let seller = pages.iter().filter_map(|value| value.get("seller")).map(|seller| text(seller, &["name"])).find(|name| !name.is_empty());
    let mut seen = HashSet::new();
    let mut images: Vec<EgdataImage> = sources.iter().flat_map(|value| images_of(value)).collect();
    images.retain(|image| seen.insert(image.url.clone()));
    Record {
        version: RECORD_VERSION,
        namespace,
        item_id,
        // Left empty when no name can be trusted: the game then keeps the name of its folder.
        title: first(&trusted, TITLE_FIELDS),
        description: first(&pages, &["description"]),
        developer: first(&pages, &["developerDisplayName", "developer"]),
        publisher: Some(first(&pages, &["publisherDisplayName"])).filter(|name| !name.is_empty()).or(seller).unwrap_or_default(),
        release_date: first(&pages, &["releaseDate"]),
        images,
        ..Record::default()
    }
}

fn encode(part: &str) -> String {
    url::form_urlencoded::byte_serialize(part.as_bytes()).collect()
}

fn list(value: &Value) -> &[Value] {
    value.as_array().or_else(|| value.get("elements").and_then(Value::as_array)).map(Vec::as_slice).unwrap_or_default()
}

/// (app id, item id) of the only Windows build that can be the game: the one with its exact name or, when `sold` (builds of the
/// store's base game), the only one there is. Nothing when several could be it.
fn choose_build(assets: &[Value], installed_app: &str, folder_name: &str, sold: bool) -> Option<(String, String)> {
    let builds: Vec<(&Value, (String, String))> = assets
        .iter()
        .filter(|asset| text(asset, &["platform"]).to_ascii_lowercase().starts_with("win"))
        .map(|asset| (asset, (text(asset, &["artifactId"]), text(asset, &["itemId"]))))
        .filter(|(_, (app, item))| !app.is_empty() && !item.is_empty() && !app.eq_ignore_ascii_case(installed_app))
        .collect();
    let only = |found: HashSet<(String, String)>| if found.len() == 1 { found.into_iter().next() } else { None };
    let named = only(builds.iter().filter(|(asset, _)| squash(&text(asset, &["title"])) == squash(folder_name)).map(|(_, ids)| ids.clone()).collect());
    named.or_else(|| only(builds.into_iter().map(|(_, ids)| ids).collect()).filter(|_| sold))
}

/// Looks for the build sold in the store: first among the items of the base game, then among all builds of its namespace.
async fn find_published(client: &Client, key: &str, namespace: &str, installed_app: &str, folder_name: &str, base_game: &Value) -> Option<(String, String)> {
    let base_id = text(base_game, &["id"]);
    let mut sold = Vec::new();
    if !base_id.is_empty() {
        let items = if is_offer(base_game) {
            let answer = get_json(client, key, &format!("/offers/{}/items", encode(&base_id))).await;
            log(&format!("EGData, contenu de l'offre {base_id} : {}", brief(&answer)));
            answer.ok().flatten().map(|answer| list(&answer).iter().map(|item| text(item, &["id"])).collect()).unwrap_or_default()
        } else {
            vec![base_id]
        };
        for item in items.iter().filter(|item| !item.is_empty()).take(4) {
            let answer = get_json(client, key, &format!("/items/{}/assets", encode(item))).await;
            log(&format!("EGData, builds de {item} : {}", brief(&answer)));
            sold.extend(answer.ok().flatten().iter().flat_map(|answer| list(answer).to_vec()));
        }
    }
    if let Some(found) = choose_build(&sold, installed_app, folder_name, true) {
        return Some(found);
    }
    let answer = get_json(client, key, &format!("/sandboxes/{}/assets", encode(namespace))).await;
    log(&format!("EGData, builds de {namespace} : {}", brief(&answer)));
    choose_build(list(&answer.ok().flatten()?), installed_app, folder_name, false)
}

/// Start of an answer, for the journal.
fn brief(answer: &Result<Option<Value>, String>) -> String {
    match answer {
        Ok(Some(value)) => value.to_string().chars().take(1500).collect(),
        Ok(None) => "rien".to_string(),
        Err(error) => error.clone(),
    }
}

fn unix_now() -> u64 {
    chrono::Utc::now().timestamp().max(0) as u64
}

async fn fetch_record(client: &Client, key: &str, launch_id: &str, folder_name: &str) -> Result<Option<Record>, String> {
    let (namespace, item_id, app_name) = split_launch_id(launch_id);
    let (mut namespace, mut item_id, mut size) = (namespace.to_string(), item_id.to_string(), 0);
    if item_id.is_empty() {
        let Some(asset) = get_json(client, key, &format!("/assets/{}", encode(app_name))).await? else {
            return Ok(None);
        };
        // The asset may come alone or under "asset".
        let asset = asset.get("asset").unwrap_or(&asset);
        namespace = text(asset, &["namespace", "namespaceId", "catalogNamespace"]);
        item_id = text(asset, &["itemId", "item_id", "catalogItemId"]);
        size = asset.get("installedSizeBytes").and_then(Value::as_u64).unwrap_or(0);
        if namespace.is_empty() || item_id.is_empty() {
            return Ok(None);
        }
    }
    let base = format!("/items/{}", encode(&item_id));
    // Ask for the item first. Direct matches often already include artwork and description,
    // so the separate offer/assets endpoints are unnecessary for those games.
    let item = get_json(client, key, &base).await?.unwrap_or(Value::Null);
    let item_matches = same_game(&text(&item, TITLE_FIELDS), folder_name);
    let item_has_artwork = !images_of(&item).is_empty();
    let embedded_offer = item.get("offer").filter(|value| !value.is_null()).cloned();
    let need_offer = embedded_offer.is_none()
        && (!item_matches || !item_has_artwork || text(&item, &["description"]).is_empty());
    let need_assets = size == 0 && !item_matches;
    let offer_path = format!("{base}/offer");
    let assets_path = format!("{base}/assets");
    let (offer, assets) = tokio::join!(
        async {
            if need_offer {
                get_json(client, key, &offer_path).await
            } else {
                Ok(embedded_offer)
            }
        },
        async {
            if need_assets {
                get_json(client, key, &assets_path).await
            } else {
                Ok(None)
            }
        }
    );
    let offer = offer.ok().flatten().or_else(|| item.get("offer").cloned()).unwrap_or(Value::Null);
    if size == 0 {
        size = assets.ok().flatten().map(|list| installed_size(&list, app_name)).unwrap_or(0);
    }
    // Some games are installed from an internal build: the base game of their namespace leads to the real store page.
    let mut store_page = Value::Null;
    let mut published = String::new();
    if ![&item, &offer].iter().any(|value| same_game(&text(value, TITLE_FIELDS), folder_name)) {
        store_page = match get_json(client, key, &format!("/sandboxes/{}/base-game", encode(&namespace))).await {
            Ok(found) => found.unwrap_or(Value::Null),
            Err(error) => {
                log(&format!("EGData, jeu de base de {namespace} : {error}"));
                Value::Null
            }
        };
        // The id of an internal build starts nothing: the launcher needs the one of the game sold in the store.
        if let Some((app, item)) = find_published(client, key, &namespace, app_name, folder_name, &store_page).await {
            published = epic_launch_id(&namespace, &item, &app);
        }
        log(&format!("EGData, {folder_name} : build interne, identifiant publié = {published:?}"));
    }
    log(&format!(
        "EGData, {folder_name} : fiche = {:?}, offre = {:?}, jeu de base = {:?}",
        text(&item, &["title"]),
        text(&offer, &["title"]),
        text(&store_page, &["title"])
    ));
    let mut record = build_record(namespace, item_id, folder_name, [&item, &offer, &store_page]);
    record.installed_size_bytes = size;
    record.published = published;
    Ok(Some(record))
}

// ---- Library ----

fn pick(images: &[EgdataImage], kinds: &[&str], fallback: &str) -> Option<String> {
    kinds
        .iter()
        .find_map(|kind| images.iter().find(|image| image.kind.eq_ignore_ascii_case(kind)))
        .or_else(|| images.iter().find(|image| image.category == fallback))
        .map(|image| image.url.clone())
}

fn apply_record(game: &mut Game, record: &Record) {
    if !record.title.is_empty() {
        game.name.clone_from(&record.title);
    }
    let images = &record.images;
    let art = [
        (&mut game.hero_url, pick(images, &["DieselGameBoxWide", "OfferImageWide", "DieselStoreFrontWide", "TakeoverWide", "DieselGameBox"], "hero")),
        (&mut game.cover_url, pick(images, &["DieselGameBoxTall", "OfferImageTall", "DieselStoreFrontTall"], "cover")),
        (&mut game.logo_url, pick(images, &["DieselGameBoxLogo", "ProductLogo"], "logo")),
        (&mut game.icon_url, pick(images, &["AndroidIcon", "DieselGameBoxTall", "OfferImageTall"], "icon")),
    ];
    for (slot, found) in art {
        if let Some(url) = found {
            *slot = url;
        }
    }
    if let Some(cover_url) = pick(images, &["DieselGameBoxTall", "OfferImageTall", "DieselStoreFrontTall"], "cover") {
        game.cover_source_url = Some(cover_url);
    }
    if game.size_on_disk == 0 {
        game.size_on_disk = record.installed_size_bytes;
    }
    if !cfg!(target_os = "linux") {
        if let Some(id) = game.appid.as_mut().filter(|id| !id.contains(':')) {
            *id = epic_launch_id(&record.namespace, &record.item_id, id);
        }
    }
}

static TRIED: Mutex<Option<HashMap<String, Instant>>> = Mutex::new(None);
static FETCHING: AtomicBool = AtomicBool::new(false);

/// Applies what is already known, then looks up the other games in the background: the library never waits for the network.
/// The interface is told with "epic-metadata-updated" when something new was found.
pub fn enrich_games(app: &AppHandle, games: &mut [Game]) {
    let cache = read_cache(app);
    let mut missing = Vec::new();
    let now = unix_now();
    for game in games.iter_mut().filter(|game| game.source == "epic") {
        let Some(launch_id) = game.appid.clone() else {
            continue;
        };
        let cache_key = split_launch_id(&launch_id).2.to_ascii_lowercase();
        match cache.get(&cache_key) {
            Some(record) if record.version == RECORD_VERSION && record.negative_cache_until_unix > now => {
                // A confirmed miss is persisted; don't spend quota checking it on every launch.
            }
            Some(record) if record.version == RECORD_VERSION && record.negative_cache_until_unix == 0 => {
                apply_record(game, record);
            }
            _ => missing.push((launch_id, game.name.clone())),
        }
    }
    if let Ok(tried) = TRIED.lock() {
        missing.retain(|(id, _)| tried.as_ref().and_then(|map| map.get(id)).map_or(true, |at| at.elapsed() > RETRY_AFTER));
    }
    // Spread first-time lookups over successive library refreshes rather than exhausting the
    // account quota in one burst when a user has a large Epic library.
    missing.truncate(3);
    if missing.is_empty() || FETCHING.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let processed = fetch_missing(&app, missing).await;
        // Release the guard before asking the frontend for the next library pass.
        FETCHING.store(false, Ordering::SeqCst);
        if processed {
            let _ = app.emit("epic-metadata-updated", ());
        }
    });
}

async fn fetch_missing(app: &AppHandle, missing: Vec<(String, String)>) -> bool {
    let Ok(Some(key)) = read_key() else {
        return false;
    };
    let Ok(client) = http_client() else {
        return false;
    };
    let mut changed = false;
    for (launch_id, folder_name) in missing {
        if let Ok(mut tried) = TRIED.lock() {
            tried.get_or_insert_with(HashMap::new).insert(launch_id.clone(), Instant::now());
        }
        match fetch_record(&client, &key, &launch_id, &folder_name).await {
            Ok(Some(record)) => {
                log(&format!("EGData : {launch_id} = {} ({}:{})", record.title, record.namespace, record.item_id));
                store(app, split_launch_id(&launch_id).2, &record);
                changed = true;
            }
            Ok(None) => {
                log(&format!("EGData ne connaît pas {launch_id}"));
                let negative = Record {
                    version: RECORD_VERSION,
                    negative_cache_until_unix: unix_now() + NEGATIVE_CACHE_FOR.as_secs(),
                    ..Record::default()
                };
                store(app, split_launch_id(&launch_id).2, &negative);
                // Trigger another pass so the next batch of uncached games can be processed.
                changed = true;
            }
            Err(error) => log(&format!("EGData, {launch_id} : {error}")),
        }
    }
    changed
}

// ---- Game page ----

fn squash(name: &str) -> String {
    name.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

fn french_date(iso: &str) -> String {
    chrono::NaiveDate::parse_from_str(iso.get(..10).unwrap_or_default(), "%Y-%m-%d")
        .map(|date| date.format("%d/%m/%Y").to_string())
        .unwrap_or_default()
}

/// IGDB describes games better; EGData fills whatever IGDB does not have.
fn build_details(launch_id: &str, record: &Record, igdb: Option<crate::igdb::IgdbGame>) -> GameDetails {
    let one = |name: &str| if name.is_empty() { Vec::new() } else { vec![name.to_string()] };
    let mut details = GameDetails {
        appid: launch_id.to_string(),
        short_description: record.description.clone(),
        developers: one(&record.developer),
        publishers: one(&record.publisher),
        release_date: french_date(&record.release_date),
        genres: Vec::new(),
        metacritic_score: None,
        screenshots: Vec::new(),
        header_image: String::new(),
    };
    if let Some(game) = igdb {
        if let Some(summary) = game.summary.filter(|summary| !summary.trim().is_empty()) {
            details.short_description = summary;
        }
        if !game.developers.is_empty() {
            details.developers = game.developers;
        }
        if !game.publishers.is_empty() {
            details.publishers = game.publishers;
        }
        if let Some(date) = game.first_release_date.and_then(|stamp| chrono::DateTime::from_timestamp(stamp as i64, 0)) {
            details.release_date = date.format("%d/%m/%Y").to_string();
        }
        details.genres = game.genres;
    }
    details
}

/// Name the library scan gives to a game, before any catalogue renames it.
async fn folder_name(app_name: &str) -> Option<String> {
    let games = tauri::async_runtime::spawn_blocking(crate::epic_local::scan_epic_games).await.ok()?;
    games
        .into_iter()
        .find(|game| game.appid.as_deref().is_some_and(|id| split_launch_id(id).2.eq_ignore_ascii_case(app_name)))
        .map(|game| game.name)
}

/// Official name, description and pictures of an Epic game. `force` asks EGData and IGDB again instead of using what is stored.
#[tauri::command]
pub async fn get_epic_metadata(app: AppHandle, launch_id: String, game_name: String, force: bool) -> Result<EpicMetadata, String> {
    let app_name = split_launch_id(&launch_id).2.to_string();
    if app_name.is_empty() {
        return Err("Identifiant Epic manquant.".to_string());
    }
    let stored = read_cache(&app).remove(&app_name.to_ascii_lowercase()).filter(|record| record.version == RECORD_VERSION);
    let mut record = stored.clone();
    if force || record.is_none() {
        match read_key()? {
            Some(key) => match fetch_record(&http_client()?, &key, &launch_id, &folder_name(&app_name).await.unwrap_or_else(|| game_name.clone())).await {
                Ok(Some(fresh)) => record = Some(fresh),
                Ok(None) if force && stored.is_none() => return Err("EGData ne connaît pas ce jeu.".to_string()),
                Ok(None) => {}
                Err(error) => {
                    log(&format!("EGData, {launch_id} : {error}"));
                    return Err(error);
                }
            },
            None if force => return Err(NOT_CONFIGURED.to_string()),
            None => {}
        }
    }
    let known = record.is_some();
    let mut record = record.unwrap_or_default();
    let title = if record.title.is_empty() { game_name.trim().to_string() } else { record.title.clone() };

    let details = match record.details.take().filter(|_| !force) {
        Some(details) => details,
        None => {
            let found = crate::igdb::search_igdb_games(title.clone()).await;
            let reached = found.is_ok();
            let igdb = found.unwrap_or_default().into_iter().find(|game| squash(&game.name) == squash(&title));
            let details = build_details(&launch_id, &record, igdb);
            // Not stored when IGDB could not be reached, so it is tried again next time.
            if reached {
                record.details = Some(details.clone());
            }
            details
        }
    };
    if known {
        if record.details.is_none() && !force {
            record.details = stored.and_then(|old| old.details);
        }
        store(&app, &app_name, &record);
    }
    Ok(EpicMetadata { title, details, images: record.images })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn record() -> Record {
        let item = json!({"id":"item","title":"Fall Guys","keyImages":[
            {"type":"DieselGameBox","url":"https://cdn/wide.jpg","width":2560,"height":1440},
            {"type":"DieselGameBoxTall","url":"https://cdn/tall.jpg","width":1200,"height":1600},
            {"type":"DieselGameBoxLogo","url":"https://cdn/logo.png"},
            {"type":"heroCarouselVideo","url":"https://cdn/film.mp4"},
            {"type":"Thumbnail","url":"http://cdn/insecure.jpg"}]});
        let offer = json!({"title":"Fall Guys (offre)","offerType":"BASE_GAME","description":"Course","developerDisplayName":"Mediatonic","seller":{"name":"Epic"},
            "releaseDate":"2022-06-21T00:00:00.000Z","keyImages":[
            {"type":"DieselGameBoxTall","url":"https://cdn/tall.jpg"},
            {"type":"OfferImageWide","url":"https://cdn/offer.jpg"}]});
        build_record("ns".into(), "item".into(), "Fall Guys", [&item, &offer, &Value::Null])
    }

    #[test]
    fn item_and_offer_are_merged_without_duplicates() {
        let found = record();
        assert_eq!((found.title.as_str(), found.developer.as_str(), found.publisher.as_str()), ("Fall Guys", "Mediatonic", "Epic"));
        let categories: Vec<_> = found.images.iter().map(|image| image.category.as_str()).collect();
        assert_eq!(categories, ["hero", "cover", "logo", "hero"]);
    }

    #[test]
    fn missing_answers_give_an_empty_record() {
        let found = build_record("ns".into(), "item".into(), "Fall Guys", [&Value::Null; 3]);
        assert!(found.title.is_empty() && found.images.is_empty());
    }

    #[test]
    fn internal_names_are_never_shown() {
        let staging = json!({"title":"pici Staging A","description":"pici Staging A"});
        let page = json!({"title":"Fall Guys","description":"Course","offerType":"BASE_GAME"});
        let found = build_record("ns".into(), "item".into(), "Fall Guys", [&staging, &Value::Null, &page]);
        assert_eq!((found.title.as_str(), found.description.as_str()), ("Fall Guys", "Course"));
        // No store page: the folder's name is kept.
        for base in [&Value::Null, &staging] {
            let found = build_record("ns".into(), "item".into(), "Fall Guys", [&staging, &Value::Null, base]);
            assert!(found.title.is_empty() && found.description.is_empty());
        }
        // A folder named after a code name still gets the store's name.
        let found = build_record("ns".into(), "item".into(), "Sugar", [&staging, &Value::Null, &page]);
        assert_eq!(found.title, "Fall Guys");
        assert!(same_game("Arknights: Endfield", "Arknights Endfieldgowo U"));
        assert!(!same_game("", "Fall Guys"));
    }

    #[test]
    fn published_build_is_only_used_when_it_is_surely_the_game() {
        let build = |app: &str, platform: &str, title: &str| json!({"artifactId":app,"itemId":"item","platform":platform,"title":title});
        let real = Some(("real".to_string(), "item".to_string()));
        let mut all = vec![build("staging", "Windows", "pici Staging A"), build("phone", "Android", "Fall Guys"), build("real", "Windows", "Fall Guys")];
        assert_eq!(choose_build(&all, "staging", "Fall Guys", false), real);
        // In the store's base game, a single Windows build is enough even without a title.
        let sold = [build("real", "Windows", ""), build("phone", "iOS", ""), build("STAGING", "Windows", "")];
        assert_eq!(choose_build(&sold, "staging", "Fall Guys", true), real);
        assert_eq!(choose_build(&sold, "staging", "Fall Guys", false), None);
        all.push(build("other", "Windows", "Fall Guys"));
        assert_eq!(choose_build(&all, "staging", "Fall Guys", true), None);
        assert_eq!(choose_build(&[], "staging", "Fall Guys", true), None);
        assert_eq!(list(&json!({"elements":[1, 2]})).len(), 2);
    }

    #[test]
    fn unknown_image_types_are_sorted_by_shape() {
        assert_eq!(category("CodeRedemption_340x440", Some(340), Some(440)), "cover");
        assert_eq!(category("Thumbnail", Some(512), Some(512)), "icon");
        assert_eq!(category("Custom", Some(1920), Some(1080)), "hero");
    }

    #[test]
    fn launch_ids_and_envelopes_are_read() {
        assert_eq!(split_launch_id("ns:item:App"), ("ns", "item", "App"));
        assert_eq!(split_launch_id("App"), ("", "", "App"));
        assert_eq!(unwrap_data(json!({"data":{"id":"a"},"meta":{}})), json!({"id":"a"}));
        assert_eq!(unwrap_data(json!({"id":"a"})), json!({"id":"a"}));
        assert_eq!(installed_size(&json!([{"artifactId":"Other","installedSizeBytes":1},{"artifactId":"app","installedSizeBytes":9}]), "App"), 9);
    }

    #[test]
    fn egdata_fills_what_igdb_lacks() {
        let details = build_details("ns:item:App", &record(), None);
        assert_eq!(details.short_description, "Course");
        assert_eq!(details.release_date, "21/06/2022");
        assert_eq!(french_date("é"), "");
    }
}

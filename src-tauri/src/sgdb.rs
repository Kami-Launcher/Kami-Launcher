//! SteamGridDB gallery: pictures made by the community for a game (covers, wallpapers, logos, icons).
//! The user's API key lives in the system keychain, like the IGDB credentials.
use keyring::{Entry, Error as KeyringError};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

const KEYRING_SERVICE: &str = "com.gamelauncher.steamgriddb";
const KEY_ACCOUNT: &str = "api-key";
static API_KEY_CACHE: OnceLock<Mutex<Option<Option<String>>>> = OnceLock::new();
const API_URL: &str = "https://www.steamgriddb.com/api/v2";
const MAX_IMAGES: usize = 60;
const NOT_CONFIGURED: &str = "SteamGridDB n'est pas configuré. Ajoutez votre clé d'API dans Paramètres > Jeux locaux.";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SgdbStatus {
    pub configured: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SgdbGame {
    pub id: u64,
    pub name: String,
    pub release_year: Option<i32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SgdbImage {
    pub url: String,
    pub thumb_url: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub style: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ApiList<T> {
    #[serde(default = "Vec::new")]
    data: Vec<T>,
}

#[derive(Debug, Deserialize)]
struct ApiGame {
    id: u64,
    name: String,
    release_date: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct ApiImage {
    url: String,
    thumb: Option<String>,
    width: Option<u32>,
    height: Option<u32>,
    style: Option<String>,
}

fn entry() -> Result<Entry, String> {
    Entry::new(KEYRING_SERVICE, KEY_ACCOUNT).map_err(|error| format!("Coffre sécurisé indisponible : {error}"))
}

fn api_key_cache() -> &'static Mutex<Option<Option<String>>> {
    API_KEY_CACHE.get_or_init(|| Mutex::new(None))
}

fn read_key() -> Result<Option<String>, String> {
    let mut cache = api_key_cache().lock().map_err(|_| "Cache SteamGridDB indisponible.".to_string())?;
    if let Some(value) = cache.as_ref() {
        return Ok(value.clone());
    }
    let value = match entry()?.get_password() {
        Ok(value) if !value.trim().is_empty() => Some(value),
        Ok(_) | Err(KeyringError::NoEntry) => None,
        Err(error) => return Err(format!("Lecture du coffre sécurisé impossible : {error}")),
    };
    *cache = Some(value.clone());
    Ok(value)
}

fn update_cached_key(value: Option<String>) -> Result<(), String> {
    *api_key_cache().lock().map_err(|_| "Cache SteamGridDB indisponible.".to_string())? = Some(value);
    Ok(())
}

fn http_client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent(concat!("GameLauncher/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|error| format!("Client HTTP indisponible : {error}"))
}

/// Calls one SteamGridDB endpoint and returns its `data` list.
async fn fetch_list<T: for<'de> Deserialize<'de>>(key: &str, path: &str, query: &[(&str, String)]) -> Result<Vec<T>, String> {
    eprintln!(
        "[SteamGridDB][http] GET {} query_keys={:?}",
        path,
        query.iter().map(|(key, _)| *key).collect::<Vec<_>>(),
    );
    let response = http_client()?
        .get(format!("{API_URL}{path}"))
        .bearer_auth(key)
        .query(query)
        .send()
        .await
        .map_err(|error| format!("Connexion à SteamGridDB impossible : {error}"))?;
    let status = response.status();
    eprintln!("[SteamGridDB][http] status={} endpoint={}", status, path);
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        eprintln!("[SteamGridDB][http] authentification refusée (clé masquée).");
        return Err("SteamGridDB a refusé la clé d'API. Vérifiez-la dans Paramètres > Jeux locaux.".to_string());
    }
    if !status.is_success() {
        eprintln!("[SteamGridDB][http] réponse HTTP inattendue: {} endpoint={}", status, path);
        return Err(format!("SteamGridDB a répondu une erreur (HTTP {status})."));
    }
    let list: ApiList<T> = response
        .json()
        .await
        .map_err(|error| {
            eprintln!("[SteamGridDB][http] JSON invalide endpoint={}: {}", path, error);
            format!("Réponse SteamGridDB invalide : {error}")
        })?;
    eprintln!("[SteamGridDB][http] endpoint={} résultat_count={}", path, list.data.len());
    Ok(list.data)
}

fn year_of(timestamp: Option<i64>) -> Option<i32> {
    timestamp.map(|seconds| 1970 + (seconds / 31_556_952) as i32)
}

fn map_game(game: ApiGame) -> SgdbGame {
    SgdbGame { id: game.id, name: game.name, release_year: year_of(game.release_date) }
}

fn map_image(image: ApiImage) -> SgdbImage {
    SgdbImage {
        thumb_url: image.thumb.filter(|thumb| !thumb.is_empty()).unwrap_or_else(|| image.url.clone()),
        url: image.url,
        width: image.width,
        height: image.height,
        style: image.style,
    }
}

/// Path segment of the endpoint for a kind of picture, plus the sizes wanted for covers (portrait posters only).
fn endpoint_for(kind: &str) -> Option<(&'static str, Option<&'static str>)> {
    match kind {
        "cover" => Some(("grids", Some("600x900,342x482,660x930"))),
        "hero" => Some(("heroes", None)),
        "logo" => Some(("logos", None)),
        "icon" => Some(("icons", None)),
        _ => None,
    }
}

#[tauri::command]
pub fn get_sgdb_status() -> Result<SgdbStatus, String> {
    Ok(SgdbStatus { configured: read_key()?.is_some() })
}

#[tauri::command]
pub async fn set_sgdb_key(key: String) -> Result<SgdbStatus, String> {
    let key = key.trim().to_string();
    if key.is_empty() || key.len() > 200 || key.chars().any(|character| character.is_whitespace() || character.is_control()) {
        return Err("La clé d'API SteamGridDB est invalide.".to_string());
    }
    // Checked before saving, so a typo never replaces a working key.
    fetch_list::<ApiGame>(&key, "/search/autocomplete/portal", &[]).await?;
    entry()?
        .set_password(&key)
        .map_err(|error| format!("Enregistrement dans le coffre sécurisé impossible : {error}"))?;
    update_cached_key(Some(key.clone()))?;
    Ok(SgdbStatus { configured: true })
}

#[tauri::command]
pub fn clear_sgdb_key() -> Result<SgdbStatus, String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => {
            update_cached_key(None)?;
            Ok(SgdbStatus { configured: false })
        }
        Err(error) => Err(format!("Suppression du coffre sécurisé impossible : {error}")),
    }
}

#[tauri::command]
pub async fn search_sgdb_games(query: String) -> Result<Vec<SgdbGame>, String> {
    let query = query.trim().replace(['/', '\\', '?', '#'], " ");
    if query.is_empty() || query.len() > 120 {
        return Err("Nom de jeu invalide pour la recherche SteamGridDB.".to_string());
    }
    let key = read_key()?.ok_or_else(|| NOT_CONFIGURED.to_string())?;
    eprintln!("[SteamGridDB][search] recherche lancée query_len={}", query.len());
    // The term is a path segment: the HTTP client percent-encodes it through `Url::path_segments_mut`.
    let mut url = reqwest::Url::parse(API_URL).map_err(|error| error.to_string())?;
    url.path_segments_mut()
        .map_err(|_| "Adresse SteamGridDB invalide.".to_string())?
        .extend(["search", "autocomplete", query.as_str()]);
    let path = url.path().trim_start_matches("/api/v2").to_string();
    let games: Vec<ApiGame> = fetch_list(&key, &path, &[]).await?;
    eprintln!("[SteamGridDB][search] correspondances={}", games.len());
    Ok(games.into_iter().take(8).map(map_game).collect())
}

#[tauri::command]
pub async fn get_sgdb_images(game_id: u64, kind: String) -> Result<Vec<SgdbImage>, String> {
    let (endpoint, dimensions) = endpoint_for(&kind).ok_or_else(|| "Type d'image inconnu.".to_string())?;
    let key = read_key()?.ok_or_else(|| NOT_CONFIGURED.to_string())?;
    let path = format!("/{endpoint}/game/{game_id}");
    eprintln!("[SteamGridDB][images] demande game_id={} kind={} endpoint={}", game_id, kind, path);
    let mut images: Vec<ApiImage> = match dimensions {
        Some(sizes) => fetch_list(&key, &path, &[("dimensions", sizes.to_string())]).await?,
        None => fetch_list(&key, &path, &[]).await?,
    };
    // A game with no portrait poster still shows whatever covers it has.
    if images.is_empty() && dimensions.is_some() {
        eprintln!("[SteamGridDB][images] aucune image avec dimensions, nouvel essai sans filtre");
        images = fetch_list(&key, &path, &[]).await?;
    }
    eprintln!("[SteamGridDB][images] game_id={} kind={} images_count={}", game_id, kind, images.len());
    Ok(images.into_iter().take(MAX_IMAGES).map(map_image).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_game_and_image_lists() {
        let games: ApiList<ApiGame> = serde_json::from_str(r#"{"success":true,"data":[{"id":5254264,"name":"Hades","types":["steam"],"verified":true,"release_date":1600000000}]}"#).unwrap();
        let game = map_game(games.data.into_iter().next().unwrap());
        assert_eq!((game.id, game.name.as_str(), game.release_year), (5254264, "Hades", Some(2020)));

        let images: ApiList<ApiImage> = serde_json::from_str(r#"{"success":true,"page":0,"total":1,"limit":50,"data":[{"id":1,"score":0,"style":"alternate","width":600,"height":900,"nsfw":false,"humor":false,"notes":null,"mime":"image/png","language":"en","url":"https://cdn2.steamgriddb.com/grid/a.png","thumb":"https://cdn2.steamgriddb.com/thumb/a.jpg","lock":false,"epilepsy":false,"upvotes":0,"downvotes":0,"author":{"name":"x","steam64":"1","avatar":"y"}}]}"#).unwrap();
        let image = map_image(images.data.into_iter().next().unwrap());
        assert_eq!(image.url, "https://cdn2.steamgriddb.com/grid/a.png");
        assert_eq!(image.thumb_url, "https://cdn2.steamgriddb.com/thumb/a.jpg");
        assert_eq!((image.width, image.height), (Some(600), Some(900)));
    }

    #[test]
    fn empty_or_missing_data_is_an_empty_list() {
        let list: ApiList<ApiImage> = serde_json::from_str(r#"{"success":true}"#).unwrap();
        assert!(list.data.is_empty());
    }

    #[test]
    fn game_name_is_a_single_encoded_path_segment() {
        let mut url = reqwest::Url::parse(API_URL).unwrap();
        url.path_segments_mut().unwrap().extend(["search", "autocomplete", "Hades II: Night & Day"]);
        assert_eq!(url.path(), "/api/v2/search/autocomplete/Hades%20II:%20Night%20&%20Day");
        assert_eq!(url.path().trim_start_matches("/api/v2"), "/search/autocomplete/Hades%20II:%20Night%20&%20Day");
    }

    #[test]
    fn percent_sign_is_encoded() {
        let mut url = reqwest::Url::parse(API_URL).unwrap();
        url.path_segments_mut().unwrap().extend(["search", "autocomplete", "100% Orange Juice"]);
        assert_eq!(url.path(), "/api/v2/search/autocomplete/100%25%20Orange%20Juice");
    }

    #[test]
    fn kinds_map_to_endpoints() {
        assert_eq!(endpoint_for("cover").map(|(path, _)| path), Some("grids"));
        assert!(endpoint_for("hero").unwrap().1.is_none());
        assert!(endpoint_for("nope").is_none());
    }
}

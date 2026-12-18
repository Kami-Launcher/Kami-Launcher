use reqwest::Client;
use std::collections::HashMap;
use serde::{Deserialize, Serialize};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::sync::Mutex as AsyncMutex;

const CLIENT_ID_ACCOUNT: &str = "twitch-client-id";
const CLIENT_SECRET_ACCOUNT: &str = "twitch-client-secret";
const IGDB_LEGACY: &[(&str, &str)] = &[
    ("com.gamelauncher.igdb", CLIENT_ID_ACCOUNT),
    ("com.gamelauncher.igdb", CLIENT_SECRET_ACCOUNT),
];
const TOKEN_URL: &str = "https://id.twitch.tv/oauth2/token";
const GAMES_URL: &str = "https://api.igdb.com/v4/games";
const LOGOS_URL: &str = "https://api.igdb.com/v4/logos";
const MAX_RESULTS: usize = 12;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IgdbStatus {
    pub configured: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IgdbGame {
    pub id: u64,
    pub name: String,
    pub slug: Option<String>,
    pub summary: Option<String>,
    pub first_release_date: Option<u64>,
    pub cover_url: Option<String>,
    pub logo_url: Option<String>,
    pub artwork_urls: Vec<String>,
    pub genres: Vec<String>,
    pub platforms: Vec<String>,
    pub developers: Vec<String>,
    pub publishers: Vec<String>,
    pub url: Option<String>,
    /// Every picture IGDB has for the game (artworks by type, covers, logos, screenshots, localized covers).
    #[serde(default)]
    pub images: Vec<IgdbImageEntry>,
}

/// One picture of the gallery. `kind`: artwork, key_art, key_art_logo, concept_art, logo_color, logo_white,
/// logo_black, cover, alternative_cover, square_cover, historical_cover, localized_cover, icon, screenshot, other.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IgdbImageEntry {
    pub kind: String,
    pub label: Option<String>,
    pub url: String,
    pub thumb_url: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

#[derive(Debug, Deserialize)]
struct TwitchTokenResponse {
    access_token: String,
    expires_in: u64,
}

#[derive(Debug, Deserialize)]
struct IgdbImage {
    image_id: Option<String>,
    /// IGDB artwork type (2 = key art without logo, 3 = key art with logo, 5/6/7 = logos, 10 = old cover…).
    #[serde(default)]
    artwork_type: Option<u32>,
    #[serde(default)]
    width: Option<u32>,
    #[serde(default)]
    height: Option<u32>,
}

#[derive(Debug, Deserialize)]
struct IgdbApiLocalization {
    cover: Option<IgdbImage>,
    region: Option<IgdbNamedItem>,
}

#[derive(Debug, Deserialize)]
struct IgdbApiLogo {
    game: u64,
    url: Option<String>,
    alpha_channel: Option<bool>,
    width: Option<u32>,
    height: Option<u32>,
}

fn normalized_igdb_logo_url(raw_url: &str) -> Option<String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return None;
    }
    let https_url = if let Some(path) = trimmed.strip_prefix("//") {
        format!("https://{path}")
    } else if let Some(path) = trimmed.strip_prefix("http://") {
        format!("https://{path}")
    } else {
        trimmed.to_string()
    };
    if !https_url.starts_with("https://images.igdb.com/") {
        return None;
    }
    // IGDB returns the small thumbnail URL; request its dedicated logo size
    // while preserving the original extension (including transparent PNGs).
    Some(https_url.replacen("/t_thumb/", "/t_logo_med/", 1))
}

#[derive(Debug, Deserialize)]
struct IgdbNamedItem {
    name: String,
}

#[derive(Debug, Deserialize)]
struct IgdbCompany {
    name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct IgdbInvolvedCompany {
    developer: Option<bool>,
    publisher: Option<bool>,
    company: Option<IgdbCompany>,
}

#[derive(Debug, Deserialize)]
struct IgdbApiGame {
    id: u64,
    name: String,
    slug: Option<String>,
    summary: Option<String>,
    first_release_date: Option<u64>,
    cover: Option<IgdbImage>,
    artworks: Option<Vec<IgdbImage>>,
    screenshots: Option<Vec<IgdbImage>>,
    game_localizations: Option<Vec<IgdbApiLocalization>>,
    genres: Option<Vec<IgdbNamedItem>>,
    platforms: Option<Vec<IgdbNamedItem>>,
    involved_companies: Option<Vec<IgdbInvolvedCompany>>,
}

#[derive(Clone)]
struct CachedToken {
    value: String,
    expires_at: u64,
}

static TOKEN_CACHE: OnceLock<AsyncMutex<Option<CachedToken>>> = OnceLock::new();

fn token_cache() -> &'static AsyncMutex<Option<CachedToken>> {
    TOKEN_CACHE.get_or_init(|| AsyncMutex::new(None))
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0)
}

static CREDENTIAL_CACHE: OnceLock<Mutex<Option<(String, String)>>> = OnceLock::new();

fn credential_cache() -> &'static Mutex<Option<(String, String)>> {
    CREDENTIAL_CACHE.get_or_init(|| Mutex::new(None))
}

fn read_credential(account: &str) -> Result<Option<String>, String> {
    let slot = match account {
        CLIENT_ID_ACCOUNT => 0,
        CLIENT_SECRET_ACCOUNT => 1,
        _ => return Err("Identifiant de coffre IGDB inconnu.".to_string()),
    };
    let mut cache = credential_cache()
        .lock()
        .map_err(|_| "Cache IGDB indisponible.".to_string())?;
    if let Some((client_id, client_secret)) = cache.as_ref() {
        let value = if slot == 0 { client_id } else { client_secret };
        return Ok((!value.trim().is_empty()).then(|| value.clone()));
    }

    // Both Twitch values are read from the same centralized Keychain item.
    let client_id = crate::secure_store::get("igdb.client_id", IGDB_LEGACY)?.unwrap_or_default();
    let client_secret = crate::secure_store::get("igdb.client_secret", IGDB_LEGACY)?.unwrap_or_default();
    *cache = Some((client_id.clone(), client_secret.clone()));
    let value = if slot == 0 { client_id } else { client_secret };
    Ok((!value.trim().is_empty()).then_some(value))
}

fn update_credential_cache(client_id: &str, client_secret: &str) -> Result<(), String> {
    *credential_cache()
        .lock()
        .map_err(|_| "Cache IGDB indisponible.".to_string())? =
        Some((client_id.to_string(), client_secret.to_string()));
    Ok(())
}

fn save_credential(account: &str, value: &str) -> Result<(), String> {
    let key = match account {
        CLIENT_ID_ACCOUNT => "igdb.client_id",
        CLIENT_SECRET_ACCOUNT => "igdb.client_secret",
        _ => return Err("Identifiant de coffre IGDB inconnu.".to_string()),
    };
    crate::secure_store::set(key, value, IGDB_LEGACY)
}

fn delete_credential(account: &str) -> Result<(), String> {
    let key = match account {
        CLIENT_ID_ACCOUNT => "igdb.client_id",
        CLIENT_SECRET_ACCOUNT => "igdb.client_secret",
        _ => return Err("Identifiant de coffre IGDB inconnu.".to_string()),
    };
    crate::secure_store::delete(key, IGDB_LEGACY)
}

fn credentials() -> Result<(String, String), String> {
    let client_id = read_credential(CLIENT_ID_ACCOUNT)?
        .ok_or_else(|| "IGDB n'est pas configuré. Ajoutez votre Twitch Client ID et Client Secret dans Paramètres > Jeux locaux.".to_string())?;
    let client_secret = read_credential(CLIENT_SECRET_ACCOUNT)?
        .ok_or_else(|| "IGDB n'est pas configuré. Ajoutez votre Twitch Client ID et Client Secret dans Paramètres > Jeux locaux.".to_string())?;
    Ok((client_id, client_secret))
}

fn http_client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent(concat!("GameLauncher/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|error| format!("Client HTTP indisponible : {error}"))
}

async fn request_access_token(client_id: &str, client_secret: &str) -> Result<CachedToken, String> {
    let response = http_client()?
        .post(TOKEN_URL)
        .query(&[
            ("client_id", client_id),
            ("client_secret", client_secret),
            ("grant_type", "client_credentials"),
        ])
        .send()
        .await
        .map_err(|error| format!("Connexion à Twitch impossible : {error}"))?;

    let status = response.status();
    if !status.is_success() {
        let detail = response.text().await.unwrap_or_default();
        let detail = detail.chars().take(240).collect::<String>();
        return Err(format!("Authentification Twitch refusée (HTTP {status}). {detail}"));
    }

    let token: TwitchTokenResponse = response
        .json()
        .await
        .map_err(|error| format!("Réponse OAuth Twitch invalide : {error}"))?;

    Ok(CachedToken {
        value: token.access_token,
        expires_at: now_unix().saturating_add(token.expires_in),
    })
}

fn restore_credential(account: &str, previous: Option<&str>) -> Result<(), String> {
    match previous {
        Some(value) => save_credential(account, value),
        None => delete_credential(account),
    }
}

async fn access_token() -> Result<(String, String), String> {
    let (client_id, client_secret) = credentials()?;
    {
        let cache = token_cache().lock().await;
        if let Some(cached) = cache.as_ref() {
            if cached.expires_at > now_unix().saturating_add(60) {
                return Ok((client_id, cached.value.clone()));
            }
        }
    }

    let token = request_access_token(&client_id, &client_secret).await?;
    let value = token.value.clone();
    *token_cache().lock().await = Some(token);
    Ok((client_id, value))
}

fn image_url(image_id: &str, size: &str) -> String {
    image_url_ext(image_id, size, "jpg")
}

fn image_url_ext(image_id: &str, size: &str, ext: &str) -> String {
    format!("https://images.igdb.com/igdb/image/upload/t_{size}/{image_id}.{ext}")
}

/// Order in which an artwork is used as a wallpaper (lower = better); None = not a wallpaper
/// (logos, old covers, icons, infographics are never used as a background).
fn artwork_rank(kind: Option<u32>) -> Option<u8> {
    match kind {
        Some(2) => Some(0),
        None | Some(1) => Some(1),
        Some(3) => Some(2),
        Some(4) => Some(3),
        _ => None,
    }
}

fn unique_names(items: Option<Vec<IgdbNamedItem>>) -> Vec<String> {
    let mut names = items
        .unwrap_or_default()
        .into_iter()
        .map(|item| item.name.trim().to_string())
        .filter(|name| !name.is_empty())
        .collect::<Vec<_>>();
    names.sort();
    names.dedup();
    names
}

fn artwork_kind(kind: Option<u32>) -> &'static str {
    match kind {
        None | Some(1) => "artwork",
        Some(2) => "key_art",
        Some(3) => "key_art_logo",
        Some(4) => "concept_art",
        Some(5) => "logo_white",
        Some(6) => "logo_black",
        Some(7) => "logo_color",
        Some(9) => "alternative_cover",
        Some(10) => "historical_cover",
        Some(11) => "square_cover",
        Some(12) | Some(14) => "icon",
        Some(13) => "historical_logo",
        Some(15) => "historical_artwork",
        _ => "other",
    }
}

fn build_gallery(game: &IgdbApiGame) -> Vec<IgdbImageEntry> {
    let mut images = Vec::new();
    if let Some(cover) = game.cover.as_ref() {
        if let Some(id) = cover.image_id.as_deref() {
            images.push(IgdbImageEntry {
                kind: "cover".to_string(),
                label: None,
                url: image_url(id, "1080p"),
                thumb_url: image_url(id, "cover_big"),
                width: cover.width,
                height: cover.height,
            });
        }
    }
    for artwork in game.artworks.iter().flatten() {
        let Some(id) = artwork.image_id.as_deref() else {
            continue;
        };
        let kind = artwork_kind(artwork.artwork_type);
        let is_logo = kind.starts_with("logo_") || kind == "historical_logo";
        let ext = if is_logo { "png" } else { "jpg" };
        images.push(IgdbImageEntry {
            kind: kind.to_string(),
            label: None,
            url: image_url_ext(id, "1080p", ext),
            thumb_url: image_url_ext(id, if is_logo { "logo_med" } else { "720p" }, ext),
            width: artwork.width,
            height: artwork.height,
        });
    }
    for screenshot in game.screenshots.iter().flatten() {
        if let Some(id) = screenshot.image_id.as_deref() {
            images.push(IgdbImageEntry {
                kind: "screenshot".to_string(),
                label: None,
                url: image_url(id, "1080p"),
                thumb_url: image_url(id, "720p"),
                width: screenshot.width,
                height: screenshot.height,
            });
        }
    }
    for localization in game.game_localizations.iter().flatten() {
        let Some(id) = localization.cover.as_ref().and_then(|cover| cover.image_id.as_deref()) else {
            continue;
        };
        images.push(IgdbImageEntry {
            kind: "localized_cover".to_string(),
            label: localization.region.as_ref().map(|region| region.name.clone()),
            url: image_url(id, "1080p"),
            thumb_url: image_url(id, "cover_big"),
            width: None,
            height: None,
        });
    }
    images
}

fn map_game(game: IgdbApiGame, logo_url: Option<String>) -> IgdbGame {
    let images = build_gallery(&game);
    let cover_url = game.cover
        .and_then(|cover| cover.image_id)
        .map(|image_id| image_url(&image_id, "1080p"));

    let mut ranked: Vec<(u8, String)> = Vec::new();
    let mut color_logo: Option<String> = None;
    let mut white_logo: Option<String> = None;
    for artwork in game.artworks.unwrap_or_default() {
        let Some(image_id) = artwork.image_id else {
            continue;
        };
        match artwork.artwork_type {
            Some(7) => {
                color_logo.get_or_insert_with(|| image_url_ext(&image_id, "720p", "png"));
            }
            Some(5) => {
                white_logo.get_or_insert_with(|| image_url_ext(&image_id, "720p", "png"));
            }
            other => {
                if let Some(rank) = artwork_rank(other) {
                    ranked.push((rank, image_url(&image_id, "1080p")));
                }
            }
        }
    }
    ranked.sort_by_key(|(rank, _)| *rank);
    let mut artwork_urls = ranked.into_iter().map(|(_, url)| url).collect::<Vec<_>>();
    // The artwork logos (large, transparent PNG) beat the small thumbnail of the /logos endpoint.
    let logo_url = color_logo.or(white_logo).or(logo_url);

    if artwork_urls.is_empty() {
        artwork_urls = game.screenshots
            .unwrap_or_default()
            .into_iter()
            .filter_map(|screenshot| screenshot.image_id)
            .map(|image_id| image_url(&image_id, "screenshot_huge"))
            .collect();
    }
    artwork_urls.dedup();
    let mut developers = Vec::new();
    let mut publishers = Vec::new();
    for involved in game.involved_companies.unwrap_or_default() {
        let Some(name) = involved.company.and_then(|company| company.name) else {
            continue;
        };
        if involved.developer.unwrap_or(false) {
            developers.push(name.clone());
        }
        if involved.publisher.unwrap_or(false) {
            publishers.push(name);
        }
    }
    developers.sort();
    developers.dedup();
    publishers.sort();
    publishers.dedup();

    let url = game.slug.as_ref().map(|slug| format!("https://www.igdb.com/games/{slug}"));
    IgdbGame {
        id: game.id,
        name: game.name,
        slug: game.slug,
        summary: game.summary,
        first_release_date: game.first_release_date,
        cover_url,
        logo_url,
        artwork_urls,
        genres: unique_names(game.genres),
        platforms: unique_names(game.platforms),
        developers,
        publishers,
        url,
        images,
    }
}

#[tauri::command]
pub fn get_igdb_status() -> Result<IgdbStatus, String> {
    let client_id = read_credential(CLIENT_ID_ACCOUNT)?;
    let client_secret = read_credential(CLIENT_SECRET_ACCOUNT)?;
    Ok(IgdbStatus {
        configured: client_id.is_some() && client_secret.is_some(),
    })
}

/// Returns the Twitch Client Secret from memory when cached, reading Keychain only when necessary.
#[tauri::command]
pub fn get_igdb_client_secret() -> Result<Option<String>, String> {
    read_credential(CLIENT_SECRET_ACCOUNT)
}

#[tauri::command]
pub async fn set_igdb_credentials(client_id: String, client_secret: String) -> Result<IgdbStatus, String> {
    let client_id = client_id.trim().to_string();
    let client_secret = client_secret.trim().to_string();
    if client_id.is_empty() || client_secret.is_empty() {
        return Err("Le Client ID et le Client Secret Twitch sont requis.".to_string());
    }
    if client_id.len() > 200 || client_secret.len() > 500 {
        return Err("Les identifiants Twitch sont trop longs.".to_string());
    }

    // Validate the new pair first. Existing valid credentials remain untouched
    // when the user enters a typo or Twitch temporarily rejects the request.
    let validated_token = request_access_token(&client_id, &client_secret).await?;
    let previous_client_id = read_credential(CLIENT_ID_ACCOUNT)?;
    let previous_client_secret = read_credential(CLIENT_SECRET_ACCOUNT)?;

    if let Err(error) = save_credential(CLIENT_ID_ACCOUNT, &client_id) {
        return Err(error);
    }
    if let Err(error) = save_credential(CLIENT_SECRET_ACCOUNT, &client_secret) {
        let restore_id = restore_credential(CLIENT_ID_ACCOUNT, previous_client_id.as_deref());
        let restore_secret = restore_credential(CLIENT_SECRET_ACCOUNT, previous_client_secret.as_deref());
        if restore_id.is_err() || restore_secret.is_err() {
            return Err(format!(
                "{error} Les anciens identifiants n'ont pas pu être entièrement restaurés."
            ));
        }
        return Err(error);
    }

    update_credential_cache(&client_id, &client_secret)?;
    *token_cache().lock().await = Some(validated_token);
    Ok(IgdbStatus { configured: true })
}

#[tauri::command]
pub async fn clear_igdb_credentials() -> Result<IgdbStatus, String> {
    delete_credential(CLIENT_ID_ACCOUNT)?;
    delete_credential(CLIENT_SECRET_ACCOUNT)?;
    update_credential_cache("", "")?;
    *token_cache().lock().await = None;
    Ok(IgdbStatus { configured: false })
}

#[tauri::command]
pub async fn test_igdb_connection() -> Result<String, String> {
    let _ = access_token().await?;
    Ok("Connexion IGDB réussie.".to_string())
}

#[tauri::command]
pub async fn search_igdb_games(query: String) -> Result<Vec<IgdbGame>, String> {
    let query = query
        .chars()
        .filter(|character| !character.is_control() && *character != '"' && *character != '\\' && *character != ';')
        .collect::<String>()
        .trim()
        .to_string();
    if query.is_empty() {
        return Err("Saisissez le nom d'un jeu à rechercher.".to_string());
    }
    if query.len() > 120 {
        return Err("La recherche est limitée à 120 caractères.".to_string());
    }

    let (client_id, token) = access_token().await?;
    let body = format!(
        "search \"{}\"; fields id,name,slug,summary,first_release_date,cover.image_id,cover.width,cover.height,artworks.image_id,artworks.artwork_type,artworks.width,artworks.height,screenshots.image_id,screenshots.width,screenshots.height,game_localizations.cover.image_id,game_localizations.region.name,genres.name,platforms.name,involved_companies.company.name,involved_companies.developer,involved_companies.publisher; limit {};",
        query,
        MAX_RESULTS
    );

    let response = http_client()?
        .post(GAMES_URL)
        .header("Client-ID", &client_id)
        .bearer_auth(&token)
        .header("Accept", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|error| format!("Recherche IGDB impossible : {error}"))?;

    let status = response.status();
    if !status.is_success() {
        let detail = response.text().await.unwrap_or_default();
        let detail = detail.chars().take(240).collect::<String>();
        return Err(format!("IGDB a refusé la recherche (HTTP {status}). {detail}"));
    }

    let games: Vec<IgdbApiGame> = response
        .json()
        .await
        .map_err(|error| format!("Réponse IGDB invalide : {error}"))?;

    // Game logos live on IGDB's dedicated /logos endpoint rather than the
    // games record. Fetch all matching IDs in one request to avoid N+1 calls.
    let logo_urls_by_game = if games.is_empty() {
        HashMap::new()
    } else {
        let game_ids = games.iter().map(|game| game.id.to_string()).collect::<Vec<_>>().join(",");
        let logo_body = format!(
            "fields game,url,alpha_channel,width,height; where game = ({game_ids}); limit 200;"
        );
        let mut selected = HashMap::<u64, (bool, u32, u32, String)>::new();
        if let Ok(client) = http_client() {
            if let Ok(response) = client
                .post(LOGOS_URL)
                .header("Client-ID", &client_id)
                .bearer_auth(&token)
                .header("Accept", "application/json")
                .body(logo_body)
                .send()
                .await
            {
                if response.status().is_success() {
                    if let Ok(logos) = response.json::<Vec<IgdbApiLogo>>().await {
                        for logo in logos {
                            let Some(url) = logo.url.as_deref().and_then(normalized_igdb_logo_url) else {
                                continue;
                            };
                            let candidate = (
                                logo.alpha_channel.unwrap_or(false),
                                logo.width.unwrap_or(0),
                                logo.height.unwrap_or(0),
                                url,
                            );
                            let replace = selected.get(&logo.game)
                                .map(|current| {
                                    (candidate.0, candidate.1, candidate.2)
                                        > (current.0, current.1, current.2)
                                })
                                .unwrap_or(true);
                            if replace {
                                selected.insert(logo.game, candidate);
                            }
                        }
                    }
                }
            }
        }
        selected.into_iter().map(|(game_id, (_, _, _, url))| (game_id, url)).collect()
    };

    Ok(games
        .into_iter()
        .map(|game| {
            let logo_url = logo_urls_by_game.get(&game.id).cloned();
            map_game(game, logo_url)
        })
        .collect())
}

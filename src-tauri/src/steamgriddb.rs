use reqwest::Client;
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamGridDbGame {
    pub id: u64,
    pub name: String,
    pub cover_url: Option<String>,
    pub logo_url: Option<String>,
    pub hero_url: Option<String>,
    pub icon_url: Option<String>,
    pub source: String,
}

fn first_image(value: &Value) -> Option<String> {
    value.get("data")?.as_array()?.iter()
        .filter_map(|item| item.get("url").and_then(Value::as_str))
        .find(|url| url.starts_with("https://") || url.starts_with("http://"))
        .map(str::to_string)
}

async fn fetch_art(client: &Client, key: &str, endpoint: &str, id: u64) -> Option<String> {
    let url = format!("https://www.steamgriddb.com/api/v2/{endpoint}/game/{id}");
    let response = client.get(url).bearer_auth(key).send().await.ok()?;
    if !response.status().is_success() { return None; }
    first_image(&response.json::<Value>().await.ok()?)
}

#[tauri::command]
pub async fn search_steamgriddb_games(query: String, api_key: String) -> Result<Vec<SteamGridDbGame>, String> {
    let query = query.trim();
    let key = api_key.trim();
    if query.is_empty() { return Err("Saisissez le nom d'un jeu à rechercher.".to_string()); }
    if query.len() > 120 { return Err("La recherche est limitée à 120 caractères.".to_string()); }
    if key.is_empty() { return Err("Ajoutez votre clé API SteamGridDB dans les paramètres.".to_string()); }
    let client = Client::builder().timeout(Duration::from_secs(12)).build()
        .map_err(|e| format!("Client HTTP indisponible : {e}"))?;
    let response = client.get(format!("https://www.steamgriddb.com/api/v2/search/autocomplete/{}", url::form_urlencoded::byte_serialize(query.as_bytes()).collect::<String>()))
        .bearer_auth(key).send().await.map_err(|e| format!("Recherche SteamGridDB impossible : {e}"))?;
    let status = response.status();
    if !status.is_success() {
        let detail = response.text().await.unwrap_or_default().chars().take(180).collect::<String>();
        return Err(format!("SteamGridDB a refusé la recherche (HTTP {status}). {detail}"));
    }
    let payload: Value = response.json().await.map_err(|e| format!("Réponse SteamGridDB invalide : {e}"))?;
    let games = payload.get("data").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut results = Vec::new();
    for game in games.into_iter().take(8) {
        let Some(id) = game.get("id").and_then(Value::as_u64) else { continue; };
        let Some(name) = game.get("name").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()) else { continue; };
        let (cover_url, hero_url, logo_url, icon_url) = tokio::join!(
            fetch_art(&client, key, "grids", id),
            fetch_art(&client, key, "heroes", id),
            fetch_art(&client, key, "logos", id),
            fetch_art(&client, key, "icons", id),
        );
        results.push(SteamGridDbGame {
            id, name: name.to_string(), cover_url, logo_url, hero_url, icon_url,
            source: "SteamGridDB".to_string(),
        });
    }
    Ok(results)
}

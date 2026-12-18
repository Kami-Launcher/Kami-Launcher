//! Centralized storage for all application secrets in one system Keychain item.
use keyring::{Entry, Error as KeyringError};
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

const SERVICE: &str = "com.gamelauncher.kami";
const ACCOUNT: &str = "credentials-v1";

static STORE: OnceLock<Mutex<Option<HashMap<String, String>>>> = OnceLock::new();

fn cache() -> &'static Mutex<Option<HashMap<String, String>>> {
    STORE.get_or_init(|| Mutex::new(None))
}

fn entry() -> Result<Entry, String> {
    Entry::new(SERVICE, ACCOUNT)
        .map_err(|error| format!("Coffre sécurisé indisponible : {error}"))
}

fn load(legacy: &[(&str, &str)]) -> Result<HashMap<String, String>, String> {
    let mut guard = cache().lock().map_err(|_| "Cache du coffre sécurisé indisponible.".to_string())?;
    if let Some(values) = guard.as_ref() {
        return Ok(values.clone());
    }

    let values = match entry()?.get_password() {
        Ok(raw) => serde_json::from_str::<HashMap<String, String>>(&raw)
            .map_err(|error| format!("Contenu du coffre sécurisé invalide : {error}"))?,
        Err(KeyringError::NoEntry) => {
            // One-time migration from the previous per-service Keychain entries.
            // Legacy entries are intentionally retained: deleting them could trigger
            // additional macOS authorization dialogs during the migration.
            let mut migrated = HashMap::new();
            for (key, service, account) in legacy.iter().map(|(service, account)| {
                let key = match (*service, *account) {
                    ("com.gamelauncher.egdata", "api-key") => "egdata.api_key",
                    ("com.gamelauncher.steamgriddb", "api-key") => "steamgriddb.api_key",
                    ("com.gamelauncher.igdb", "twitch-client-id") => "igdb.client_id",
                    ("com.gamelauncher.igdb", "twitch-client-secret") => "igdb.client_secret",
                    _ => "supabase.refresh_token",
                };
                (key, service, account)
            }) {
                match Entry::new(service, account)
                    .map_err(|error| format!("Accès à une ancienne entrée du trousseau impossible : {error}"))?
                    .get_password()
                {
                    Ok(value) if !value.is_empty() => { migrated.insert(key.to_string(), value); }
                    Ok(_) | Err(KeyringError::NoEntry) => {}
                    Err(error) => return Err(format!("Migration du trousseau impossible : {error}")),
                }
            }
            if !migrated.is_empty() {
                let raw = serde_json::to_string(&migrated)
                    .map_err(|error| format!("Préparation du coffre sécurisé impossible : {error}"))?;
                entry()?.set_password(&raw)
                    .map_err(|error| format!("Migration vers l'entrée unique du trousseau impossible : {error}"))?;
            }
            migrated
        }
        Err(error) => return Err(format!("Lecture du coffre sécurisé impossible : {error}")),
    };
    *guard = Some(values.clone());
    Ok(values)
}

pub fn get(key: &str, legacy: &[(&str, &str)]) -> Result<Option<String>, String> {
    Ok(load(legacy)?.remove(key))
}

pub fn set(key: &str, value: &str, legacy: &[(&str, &str)]) -> Result<(), String> {
    let mut values = load(legacy)?;
    values.insert(key.to_string(), value.to_string());
    let raw = serde_json::to_string(&values)
        .map_err(|error| format!("Préparation du coffre sécurisé impossible : {error}"))?;
    entry()?.set_password(&raw)
        .map_err(|error| format!("Enregistrement dans le coffre sécurisé impossible : {error}"))?;
    *cache().lock().map_err(|_| "Cache du coffre sécurisé indisponible.".to_string())? = Some(values);
    Ok(())
}

pub fn delete(key: &str, legacy: &[(&str, &str)]) -> Result<(), String> {
    let mut values = load(legacy)?;
    values.remove(key);
    let raw = serde_json::to_string(&values)
        .map_err(|error| format!("Préparation du coffre sécurisé impossible : {error}"))?;
    entry()?.set_password(&raw)
        .map_err(|error| format!("Mise à jour du coffre sécurisé impossible : {error}"))?;
    *cache().lock().map_err(|_| "Cache du coffre sécurisé indisponible.".to_string())? = Some(values);
    Ok(())
}

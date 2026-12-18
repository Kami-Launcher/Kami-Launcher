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

fn key_for_legacy(service: &str, account: &str) -> &'static str {
    match (service, account) {
        ("com.gamelauncher.egdata", "api-key") => "egdata.api_key",
        ("com.gamelauncher.steamgriddb", "api-key") => "steamgriddb.api_key",
        ("com.gamelauncher.igdb", "twitch-client-id") => "igdb.client_id",
        ("com.gamelauncher.igdb", "twitch-client-secret") => "igdb.client_secret",
        _ => "supabase.refresh_token",
    }
}

fn read_legacy(values: &mut HashMap<String, String>, legacy: &[(&str, &str)]) -> Result<bool, String> {
    let mut changed = false;
    for (service, account) in legacy {
        let key = key_for_legacy(service, account);
        if values.contains_key(key) {
            continue;
        }
        match Entry::new(service, account)
            .map_err(|error| format!("Accès à une ancienne entrée du trousseau impossible : {error}"))?
            .get_password()
        {
            Ok(value) if !value.is_empty() => {
                values.insert(key.to_string(), value);
                changed = true;
            }
            Ok(_) | Err(KeyringError::NoEntry) => {
                // Empty values are tombstones: they prevent deleted legacy entries
                // from being imported again on a later read.
                values.insert(key.to_string(), String::new());
                changed = true;
            }
            Err(error) => return Err(format!("Migration du trousseau impossible : {error}")),
        }
    }
    Ok(changed)
}

fn persist(values: &HashMap<String, String>) -> Result<(), String> {
    let raw = serde_json::to_string(values)
        .map_err(|error| format!("Préparation du coffre sécurisé impossible : {error}"))?;
    entry()?.set_password(&raw)
        .map_err(|error| format!("Enregistrement dans le coffre sécurisé impossible : {error}"))
}

fn load(legacy: &[(&str, &str)]) -> Result<HashMap<String, String>, String> {
    let mut guard = cache().lock().map_err(|_| "Cache du coffre sécurisé indisponible.".to_string())?;
    if let Some(cached) = guard.as_ref() {
        let mut values = cached.clone();
        if read_legacy(&mut values, legacy)? {
            // A service first accessed later can still be migrated into the shared item.
            persist(&values)?;
            *guard = Some(values.clone());
        }
        return Ok(values);
    }

    let mut values = match entry()?.get_password() {
        Ok(raw) => serde_json::from_str::<HashMap<String, String>>(&raw)
            .map_err(|error| format!("Contenu du coffre sécurisé invalide : {error}"))?,
        Err(KeyringError::NoEntry) => HashMap::new(),
        Err(error) => return Err(format!("Lecture du coffre sécurisé impossible : {error}")),
    };

    // Migrate every known legacy service on first access, plus dynamic account-specific
    // entries (such as the Supabase project URL) supplied by the caller.
    let known = [
        ("com.gamelauncher.egdata", "api-key"),
        ("com.gamelauncher.steamgriddb", "api-key"),
        ("com.gamelauncher.igdb", "twitch-client-id"),
        ("com.gamelauncher.igdb", "twitch-client-secret"),
    ];
    let mut all = known.to_vec();
    for item in legacy {
        if !all.contains(item) { all.push(*item); }
    }
    let migrated = read_legacy(&mut values, &all)?;
    if migrated { persist(&values)?; }
    *guard = Some(values.clone());
    Ok(values)
}

pub fn get(key: &str, legacy: &[(&str, &str)]) -> Result<Option<String>, String> {
    Ok(load(legacy)?.remove(key).filter(|value| !value.is_empty()))
}

pub fn set(key: &str, value: &str, legacy: &[(&str, &str)]) -> Result<(), String> {
    let mut values = load(legacy)?;
    values.insert(key.to_string(), value.to_string());
    persist(&values)?;
    *cache().lock().map_err(|_| "Cache du coffre sécurisé indisponible.".to_string())? = Some(values);
    Ok(())
}

pub fn delete(key: &str, legacy: &[(&str, &str)]) -> Result<(), String> {
    let mut values = load(legacy)?;
    // Keep an empty tombstone so a still-present legacy item cannot resurrect it.\n    values.insert(key.to_string(), String::new());
    persist(&values)?;
    *cache().lock().map_err(|_| "Cache du coffre sécurisé indisponible.".to_string())? = Some(values);
    Ok(())
}

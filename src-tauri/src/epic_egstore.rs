//! Games installed by the newer Epic launcher. It no longer writes the old install list (Manifests/*.item), but each game
//! folder keeps a hidden ".egstore" folder holding a "<id>.manifest" (binary or JSON) and sometimes a "<id>.mancpn" companion.
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

use crate::epic_local::{epic_launch_id, EpicCatalogEntry};
use crate::models::Game;

/// Only the first part of a manifest describes the game; the rest lists its files.
const META_BYTES: u64 = 64 * 1024;

#[derive(Debug, Clone, Default, PartialEq)]
struct Install {
    app_name: String,
    launch_exe: String,
    namespace: String,
    item_id: String,
}

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
struct JsonManifest {
    #[serde(rename = "AppNameString", alias = "AppName")]
    app_name: String,
    #[serde(rename = "LaunchExeString", alias = "LaunchExecutable")]
    launch_exe: String,
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "PascalCase", default)]
struct Companion {
    app_name: String,
    catalog_item_id: String,
    catalog_namespace: String,
}

fn read_u32(data: &[u8], pos: &mut usize) -> Option<u32> {
    let end = pos.checked_add(4)?;
    let value = u32::from_le_bytes(data.get(*pos..end)?.try_into().ok()?);
    *pos = end;
    Some(value)
}

/// Epic's "FString": i32 length (negative for UTF-16), terminating NUL included.
fn read_fstring(data: &[u8], pos: &mut usize) -> Option<String> {
    let length = read_u32(data, pos)? as i32;
    let wide = length < 0;
    let bytes = (length.unsigned_abs() as usize).checked_mul(if wide { 2 } else { 1 })?;
    let end = pos.checked_add(bytes)?;
    let raw = data.get(*pos..end)?;
    *pos = end;
    let text = if wide {
        let units: Vec<u16> = raw.chunks_exact(2).map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect();
        String::from_utf16_lossy(&units)
    } else {
        String::from_utf8_lossy(raw).into_owned()
    };
    Some(text.trim_end_matches('\0').trim().to_string())
}

/// Header: magic, header size, sizes, SHA-1, "stored as" flags (1 = zlib, 2 = encrypted), version. The body starts with the game's description.
fn parse_binary_manifest(raw: &[u8]) -> Option<Install> {
    const MAGIC: u32 = 0x44BE_C00C;
    let mut pos = 0;
    if raw.len() < 41 || read_u32(raw, &mut pos)? != MAGIC {
        return None;
    }
    let payload = raw.get(read_u32(raw, &mut pos)? as usize..)?;
    let stored_as = raw[36];
    if stored_as & 2 != 0 {
        return None;
    }
    let mut body = Vec::new();
    if stored_as & 1 != 0 {
        flate2::read::ZlibDecoder::new(payload).take(META_BYTES).read_to_end(&mut body).ok()?;
    } else {
        payload.take(META_BYTES).read_to_end(&mut body).ok()?;
    }
    // data_size u32, data_version u8, feature_level u32, is_file_data u8, app_id u32
    let mut pos = 14;
    let app_name = read_fstring(&body, &mut pos)?;
    let _build_version = read_fstring(&body, &mut pos)?;
    let launch_exe = read_fstring(&body, &mut pos)?;
    Some(Install { app_name, launch_exe, ..Install::default() })
}

fn parse_manifest(raw: &[u8]) -> Option<Install> {
    let install = if raw.first() == Some(&b'{') {
        let json: JsonManifest = serde_json::from_slice(raw).ok()?;
        Install { app_name: json.app_name.trim().to_string(), launch_exe: json.launch_exe.trim().to_string(), ..Install::default() }
    } else {
        parse_binary_manifest(raw)?
    };
    (!install.app_name.is_empty()).then_some(install)
}

/// The companion file gives the two ids missing from the manifest to build a complete launch link.
fn read_companion(manifest: &Path, install: &mut Install) {
    let Some(found) = fs::read(manifest.with_extension("mancpn"))
        .ok()
        .and_then(|raw| serde_json::from_slice::<Companion>(&raw).ok())
    else {
        return;
    };
    if found.app_name.trim().is_empty() || found.app_name.trim().eq_ignore_ascii_case(&install.app_name) {
        install.namespace = found.catalog_namespace.trim().to_string();
        install.item_id = found.catalog_item_id.trim().to_string();
    }
}

fn declared_exe(dir: &Path, launch_exe: &str) -> Option<PathBuf> {
    if launch_exe.is_empty() {
        return None;
    }
    Some(dir.join(launch_exe.replace(['/', '\\'], std::path::MAIN_SEPARATOR_STR))).filter(|path| path.is_file())
}

type Fingerprint = Vec<(PathBuf, u64, Option<SystemTime>)>;

/// Describes the game installed in `dir`. Running games are checked every few seconds, so a manifest is read again only when it changes.
fn read_install(dir: &Path) -> Option<Install> {
    static CACHE: OnceLock<Mutex<HashMap<PathBuf, (Fingerprint, Option<Install>)>>> = OnceLock::new();
    let mut files: Fingerprint = fs::read_dir(dir.join(".egstore"))
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| matches!(path.extension().and_then(|ext| ext.to_str()), Some("manifest" | "mancpn")))
        .map(|path| {
            let meta = fs::metadata(&path).ok();
            let (size, modified) = (meta.as_ref().map(|m| m.len()).unwrap_or(0), meta.and_then(|m| m.modified().ok()));
            (path, size, modified)
        })
        .collect();
    files.sort();

    let cache = CACHE.get_or_init(Default::default);
    if let Ok(known) = cache.lock() {
        if let Some((fingerprint, install)) = known.get(dir) {
            if *fingerprint == files {
                return install.clone();
            }
        }
    }

    // A folder can hold several manifests (add-ons): the game's own is the one whose program is really there.
    let mut best: Option<(bool, Install)> = None;
    for (path, ..) in files.iter().filter(|(path, ..)| path.extension().is_some_and(|ext| ext == "manifest")) {
        let Some(mut install) = fs::read(path).ok().and_then(|raw| parse_manifest(&raw)) else {
            crate::epic_log::log(&format!("Manifeste illisible : {}", path.display()));
            continue;
        };
        read_companion(path, &mut install);
        let playable = declared_exe(dir, &install.launch_exe).is_some();
        if best.as_ref().map_or(true, |(best_playable, _)| playable && !best_playable) {
            best = Some((playable, install));
        }
    }
    let install = best.map(|(_, install)| install);
    if let Ok(mut known) = cache.lock() {
        known.insert(dir.to_path_buf(), (files, install.clone()));
    }
    install
}

/// "FallGuys" -> "Fall Guys", "Some_Game2Demo" -> "Some Game2 Demo": folder names rarely have spaces.
fn prettify_folder_name(folder: &str) -> String {
    let chars: Vec<char> = folder.chars().collect();
    let mut out = String::new();
    for (index, ch) in chars.iter().copied().enumerate() {
        let previous = index.checked_sub(1).map(|i| chars[i]);
        let starts_word = ch.is_ascii_uppercase()
            && previous.is_some_and(|p| {
                p.is_ascii_lowercase()
                    || p.is_ascii_digit()
                    || (p.is_ascii_uppercase() && chars.get(index + 1).is_some_and(|next| next.is_ascii_lowercase()))
            });
        if starts_word {
            out.push(' ');
        }
        out.push(if ch == '_' { ' ' } else { ch });
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Program to watch when the manifest names none: skips helpers (crash handlers, installers, bootstrappers) and
/// prefers the one named like the game, then the biggest one.
fn pick_exe(dir: &Path, folder: &str) -> Option<PathBuf> {
    const SKIP: [&str; 8] = ["crashpad", "crashhandler", "unins", "setup", "eosbootstrapper", "crashreport", "redist", "vc_"];
    let squash = |text: &str| text.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_ascii_lowercase();
    let key = squash(folder);
    fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("exe")))
        .filter_map(|path| {
            let stem = path.file_stem()?.to_string_lossy().to_ascii_lowercase();
            if SKIP.iter().any(|bad| stem.contains(bad)) {
                return None;
            }
            let clean = squash(&stem);
            let name_match = !clean.is_empty() && (key.contains(&clean) || clean.contains(&key));
            let size = fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
            Some((name_match, size, path))
        })
        .max_by_key(|(name_match, size, _)| (*name_match, *size))
        .map(|(_, _, path)| path)
}

/// Folders where Epic installs games: the user's folder, Program Files, and the same places on every other drive.
pub fn install_roots() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = ["USERPROFILE", "ProgramFiles", "ProgramFiles(x86)"]
        .iter()
        .filter_map(std::env::var_os)
        .map(|base| PathBuf::from(base).join("Epic Games"))
        .collect();
    for letter in 'C'..='Z' {
        roots.push(PathBuf::from(format!("{letter}:\\Epic Games")));
        roots.push(PathBuf::from(format!("{letter}:\\Program Files\\Epic Games")));
    }
    let mut seen = HashSet::new();
    roots.retain(|root| seen.insert(dir_key(&root.to_string_lossy())));
    roots
}

fn dir_key(dir: &str) -> String {
    dir.replace('/', "\\").trim_end_matches('\\').to_ascii_lowercase()
}

/// Adds the games found under `roots` that the regular scan has not already listed (same folder or same id).
pub fn add_installed_games(roots: &[PathBuf], games: &mut Vec<Game>, catalog: &HashMap<String, EpicCatalogEntry>) {
    let mut known_dirs: HashSet<String> = games.iter().filter_map(|game| game.install_dir.as_deref()).map(dir_key).collect();
    let mut known_ids: HashSet<String> = games.iter().map(|game| game.id.to_ascii_lowercase()).collect();
    for root in roots {
        let Ok(entries) = fs::read_dir(root) else {
            continue;
        };
        for entry in entries.flatten() {
            let dir = entry.path();
            let install_dir = dir.to_string_lossy().to_string();
            if known_dirs.contains(&dir_key(&install_dir)) {
                continue;
            }
            let Some(install) = read_install(&dir) else {
                continue;
            };
            // Same id as always, so favourites, playtime, pictures and launch links stay attached to the game.
            let id = format!("epic_{}", install.app_name);
            if install.namespace.eq_ignore_ascii_case("ue") || !known_ids.insert(id.to_ascii_lowercase()) {
                continue;
            }
            known_dirs.insert(dir_key(&install_dir));
            let folder = entry.file_name().to_string_lossy().to_string();
            let art = catalog
                .get(&install.item_id.to_ascii_lowercase())
                .or_else(|| catalog.get(&format!("app:{}", install.app_name.to_ascii_lowercase())))
                .cloned()
                .unwrap_or_default();
            games.push(Game {
                id,
                appid: Some(epic_launch_id(&install.namespace, &install.item_id, &install.app_name)),
                name: prettify_folder_name(&folder),
                source: "epic".to_string(),
                size_on_disk: crate::launchers_local::dir_size_cached(&dir),
                last_played: 0,
                playtime_minutes: 0,
                playtime_2weeks_minutes: 0,
                exe_path: declared_exe(&dir, &install.launch_exe)
                    .or_else(|| pick_exe(&dir, &folder))
                    .map(|path| path.to_string_lossy().to_string()),
                install_dir: Some(install_dir),
                hero_url: art.hero_url,
                logo_url: art.logo_url,
                cover_url: art.cover_url,
                icon_url: art.icon_url,
                is_favorite: false,
                tag: "Epic".to_string(),
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    const HEX: &str = "d25bbf6a6d60464a8bafc1f1bf4ef0fd";

    fn fstring(text: &str) -> Vec<u8> {
        let mut out = ((text.len() + 1) as i32).to_le_bytes().to_vec();
        out.extend_from_slice(text.as_bytes());
        out.push(0);
        out
    }

    fn binary(app: &[u8], exe: &str, flags: u8) -> Vec<u8> {
        let mut body = vec![0u8; 14];
        body.extend_from_slice(app);
        body.extend(fstring("1.0"));
        body.extend(fstring(exe));
        body.extend(vec![7u8; 200_000]);
        let payload = if flags & 1 != 0 {
            let mut encoder = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::fast());
            encoder.write_all(&body).unwrap();
            encoder.finish().unwrap()
        } else {
            body
        };
        let mut raw = 0x44BE_C00Cu32.to_le_bytes().to_vec();
        raw.extend(41u32.to_le_bytes());
        raw.extend([0u8; 28]);
        raw.push(flags);
        raw.extend(18u32.to_le_bytes());
        raw.extend(payload);
        raw
    }

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("kami-egstore-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn install(root: &Path, folder: &str, file: &str, manifest: &[u8]) -> PathBuf {
        let dir = root.join(folder);
        fs::create_dir_all(dir.join(".egstore")).unwrap();
        fs::write(dir.join(".egstore").join(format!("{file}.manifest")), manifest).unwrap();
        dir
    }

    #[test]
    fn reads_binary_and_json_manifests() {
        for flags in [0, 1] {
            let found = parse_manifest(&binary(&fstring(HEX), "Bin/Game.exe", flags)).unwrap();
            assert_eq!((found.app_name.as_str(), found.launch_exe.as_str()), (HEX, "Bin/Game.exe"));
        }
        let mut wide = (-4i32).to_le_bytes().to_vec();
        wide.extend("Été\0".encode_utf16().flat_map(u16::to_le_bytes));
        assert_eq!(parse_manifest(&binary(&wide, "", 1)).unwrap().app_name, "Été");
        let json = format!(r#"{{"AppID":"000000000000","AppNameString":"{HEX}","LaunchExeString":"HorizonChase.exe"}}"#);
        assert_eq!(parse_manifest(json.as_bytes()).unwrap().app_name, HEX);
    }

    #[test]
    fn rejects_encrypted_truncated_and_foreign_files() {
        assert!(parse_manifest(&binary(&fstring(HEX), "a.exe", 2)).is_none());
        assert!(parse_manifest(&binary(&fstring(HEX), "a.exe", 0)[..60]).is_none());
        assert!(parse_manifest(b"hello").is_none());
        assert!(parse_manifest(&binary(&i32::MIN.to_le_bytes(), "a.exe", 0)).is_none());
    }

    #[test]
    fn finds_games_in_every_root_without_duplicates_and_keeps_their_ids() {
        let root = temp("roots");
        let (user, program_files) = (root.join("user"), root.join("pf"));
        install(&user, "FallGuys", "a", &binary(&fstring(HEX), "", 1));
        install(&program_files, "ArknightsEndfield", "b", &binary(&fstring("OtherApp"), "", 1));
        install(&program_files, "FallGuysCopy", "c", &binary(&fstring(HEX), "", 1));
        fs::create_dir_all(program_files.join("Launcher")).unwrap();
        let mut games = Vec::new();
        add_installed_games(&[user.clone(), program_files.clone(), root.join("missing")], &mut games, &HashMap::new());
        let mut found: Vec<_> = games.iter().map(|g| (g.id.clone(), g.name.clone())).collect();
        found.sort();
        assert_eq!(found, vec![("epic_OtherApp".into(), "Arknights Endfield".into()), (format!("epic_{HEX}"), "Fall Guys".into())]);
        add_installed_games(&[user, program_files], &mut games, &HashMap::new());
        assert_eq!(games.len(), 2);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn companion_file_completes_the_launch_id_and_changes_are_noticed() {
        let root = temp("companion");
        let dir = install(&root, "Game", "a", &binary(&fstring("App"), "", 1));
        let scan = || {
            let mut games = Vec::new();
            add_installed_games(&[root.clone()], &mut games, &HashMap::new());
            games[0].appid.clone().unwrap()
        };
        assert_eq!(scan(), "App");
        fs::write(dir.join(".egstore/a.mancpn"), r#"{"FormatVersion":0,"AppName":"App","CatalogItemId":"item","CatalogNamespace":"ns"}"#).unwrap();
        assert_eq!(scan(), "ns:item:App");
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn the_game_wins_over_its_add_ons() {
        let root = temp("addon");
        let dir = install(&root, "Game", "a", &binary(&fstring("AddOn"), "", 1));
        install(&root, "Game", "b", &binary(&fstring("Main"), "bin/Game.exe", 1));
        fs::create_dir_all(dir.join("bin")).unwrap();
        fs::write(dir.join("bin/Game.exe"), b"x").unwrap();
        let mut games = Vec::new();
        add_installed_games(&[root.clone()], &mut games, &HashMap::new());
        assert_eq!((games.len(), games[0].id.as_str()), (1, "epic_Main"));
        assert!(games[0].exe_path.as_deref().unwrap().ends_with("Game.exe"));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn looks_in_program_files_on_every_drive() {
        let roots = install_roots();
        for expected in ["C:\\Program Files\\Epic Games", "D:\\Epic Games"] {
            assert!(roots.contains(&PathBuf::from(expected)), "{expected}");
        }
    }

    #[test]
    fn folder_names_become_readable() {
        assert_eq!(prettify_folder_name("FallGuys"), "Fall Guys");
        assert_eq!(prettify_folder_name("Horizon_ChaseTurbo"), "Horizon Chase Turbo");
        assert_eq!(prettify_folder_name("GTAVEnhanced"), "GTAV Enhanced");
        assert_eq!(prettify_folder_name("Assassin's Creed"), "Assassin's Creed");
    }
}

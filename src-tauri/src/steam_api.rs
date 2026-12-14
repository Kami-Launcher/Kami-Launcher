use std::collections::{HashMap, HashSet};

use crate::models::{
    GameAchievementsSummary, GameDetails, SteamAchievementItem, SteamProfile, SteamSocialData,
};
use crate::steam_local::{
    detect_active_steam_account, detect_steam_path, local_avatar_path, read_local_friends,
};

fn extract_xml_tag(xml: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = xml.find(&open)? + open.len();
    let rest = &xml[start..];
    let end = rest.find(&close)?;
    let inner = rest[..end].trim();

    let clean = if let Some(stripped) = inner
        .strip_prefix("<![CDATA[")
        .and_then(|s| s.strip_suffix("]]>"))
    {
        stripped.trim()
    } else {
        inner
    };

    if clean.is_empty() {
        None
    } else {
        Some(
            clean
                .replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'"),
        )
    }
}

async fn fetch_public_profile_xml(client: &reqwest::Client, steam_id: &str) -> Option<SteamProfile> {
    let url = format!("https://steamcommunity.com/profiles/{steam_id}/?xml=1");
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let xml = resp.text().await.ok()?;

    // Private or non-existent profile may omit <steamID>
    let persona_name = extract_xml_tag(&xml, "steamID")?;
    let avatar_url = extract_xml_tag(&xml, "avatarFull").unwrap_or_default();
    let online_state = extract_xml_tag(&xml, "onlineState")
        .unwrap_or_default()
        .to_ascii_lowercase();

    let game_extra_info = extract_xml_tag(&xml, "inGameInfo")
        .and_then(|block| extract_xml_tag(&block, "gameName"));

    let persona_state = match online_state.as_str() {
        "in-game" => 1,
        "online" => 1,
        _ => {
            if game_extra_info.is_some() {
                1
            } else {
                0
            }
        }
    };

    Some(SteamProfile {
        steam_id: steam_id.to_string(),
        persona_name,
        avatar_url,
        persona_state,
        game_extra_info,
        game_id: None,
    })
}

fn parse_friend_list_response(payload: &serde_json::Value) -> Option<Vec<String>> {
    let friends = payload
        .get("friendslist")
        .and_then(|value| value.get("friends"))
        .and_then(|value| value.as_array())?;

    let mut seen = HashSet::new();
    let ids: Vec<String> = friends
        .iter()
        .filter_map(|friend| friend.get("steamid").and_then(|value| value.as_str()))
        .map(str::trim)
        .filter(|steam_id| {
            !steam_id.is_empty()
                && steam_id.bytes().all(|byte| byte.is_ascii_digit())
                && seen.insert((*steam_id).to_string())
        })
        .map(str::to_string)
        .collect();

    (!ids.is_empty()).then_some(ids)
}

async fn fetch_friend_list(
    client: &reqwest::Client,
    api_key: &str,
    steam_id: &str,
) -> Option<Vec<String>> {
    if api_key.trim().is_empty() || steam_id.trim().is_empty() {
        return None;
    }

    let response = client
        .get("https://api.steampowered.com/ISteamUser/GetFriendList/v1/")
        .query(&[
            ("key", api_key),
            ("steamid", steam_id),
            ("relationship", "friend"),
        ])
        .send()
        .await
        .ok()?;

    if !response.status().is_success() {
        return None;
    }

    let payload = response.json::<serde_json::Value>().await.ok()?;
    parse_friend_list_response(&payload)
}

async fn fetch_player_summaries(
    client: &reqwest::Client,
    api_key: &str,
    steam_ids: &[String],
) -> Option<HashMap<String, SteamProfile>> {
    if api_key.trim().is_empty() || steam_ids.is_empty() {
        return None;
    }

    let mut profiles = HashMap::new();
    for batch in steam_ids.chunks(100) {
        let ids = batch.join(",");
        let response = client
            .get("https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/")
            .query(&[("key", api_key), ("steamids", ids.as_str())])
            .send()
            .await
            .ok()?;
        if !response.status().is_success() {
            return None;
        }
        let payload = response.json::<serde_json::Value>().await.ok()?;
        let players = payload
            .get("response")
            .and_then(|value| value.get("players"))
            .and_then(|value| value.as_array())?;

        for player in players {
            let Some(steam_id) = player.get("steamid").and_then(|value| value.as_str()) else {
                continue;
            };
            let persona_name = player
                .get("personaname")
                .and_then(|value| value.as_str())
                .unwrap_or(steam_id)
                .to_string();
            let avatar_url = player
                .get("avatarfull")
                .and_then(|value| value.as_str())
                .or_else(|| player.get("avatarmedium").and_then(|value| value.as_str()))
                .unwrap_or_default()
                .to_string();
            let persona_state = player
                .get("personastate")
                .and_then(|value| value.as_u64())
                .unwrap_or(0) as u32;
            let game_extra_info = player
                .get("gameextrainfo")
                .and_then(|value| value.as_str())
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string);
            let game_id = player.get("gameid").and_then(|value| {
                value.as_str().map(str::to_string).or_else(|| {
                    value.as_u64().map(|number| number.to_string())
                })
            });
            profiles.insert(steam_id.to_string(), SteamProfile {
                steam_id: steam_id.to_string(),
                persona_name,
                avatar_url,
                persona_state,
                game_extra_info,
                game_id,
            });
        }
    }

    if profiles.is_empty() { None } else { Some(profiles) }
}

pub async fn fetch_auto_steam_social(api_key: Option<String>) -> Option<SteamSocialData> {
    let steam_path = detect_steam_path()?;
    let account = detect_active_steam_account()?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .user_agent("SteamLauncher/1.0")
        .build()
        .ok()?;

    let local_user_avatar = local_avatar_path(&steam_path, &account.steam_id).unwrap_or_default();
    let local_friends = read_local_friends(&steam_path, account.account_id);
    let local_friends_by_id: HashMap<String, _> = local_friends
        .iter()
        .cloned()
        .map(|friend| (friend.steam_id.clone(), friend))
        .collect();

    // Prefer Steam's Web API for the friend list when a key is configured. This
    // avoids depending exclusively on localconfig.vdf, whose contents can change
    // when the Steam client updates. Keep the local file as a privacy/network fallback.
    let api_friend_ids = if let Some(key) = api_key.as_deref() {
        fetch_friend_list(&client, key, &account.steam_id).await
    } else {
        None
    };
    let total_friends = api_friend_ids
        .as_ref()
        .map(Vec::len)
        .unwrap_or(local_friends.len());

    let friend_ids = api_friend_ids.unwrap_or_else(|| {
        local_friends
            .iter()
            .map(|friend| friend.steam_id.clone())
            .collect()
    });
    let selected_friends: Vec<_> = friend_ids
        .into_iter()
        .take(24)
        .map(|steam_id| {
            local_friends_by_id
                .get(&steam_id)
                .cloned()
                .unwrap_or_else(|| crate::steam_local::LocalSteamFriend {
                    steam_id,
                    persona_name: String::new(),
                    avatar_hash: String::new(),
                })
        })
        .collect();

    let mut requested_ids = vec![account.steam_id.clone()];
    requested_ids.extend(selected_friends.iter().map(|friend| friend.steam_id.clone()));
    requested_ids.sort();
    requested_ids.dedup();

    // An absent or rejected API key transparently falls back to the existing public-profile path.
    let api_profiles = if let Some(key) = api_key.as_deref() {
        fetch_player_summaries(&client, key, &requested_ids).await
    } else {
        None
    };

    let profile = if let Some(mut profile) = api_profiles
        .as_ref()
        .and_then(|profiles| profiles.get(&account.steam_id))
        .cloned()
    {
        if profile.avatar_url.is_empty() {
            profile.avatar_url = local_user_avatar.clone();
        }
        profile
    } else {
        match fetch_public_profile_xml(&client, &account.steam_id).await {
            Some(mut profile) => {
                if profile.avatar_url.is_empty() {
                    profile.avatar_url = local_user_avatar.clone();
                }
                profile
            }
            None => SteamProfile {
                steam_id: account.steam_id.clone(),
                persona_name: account.persona_name.clone(),
                avatar_url: local_user_avatar,
                persona_state: 1,
                game_extra_info: None,
                game_id: None,
            },
        }
    };

    let mut all_friends = Vec::new();
    for friend in selected_friends {
        let fallback_name = if friend.persona_name.trim().is_empty() {
            friend.steam_id.clone()
        } else {
            friend.persona_name.clone()
        };
        let fallback_avatar = if !friend.avatar_hash.is_empty()
            && friend.avatar_hash != "0000000000000000000000000000000000000000"
        {
            format!("https://avatars.steamstatic.com/{}_full.jpg", friend.avatar_hash)
        } else {
            local_avatar_path(&steam_path, &friend.steam_id).unwrap_or_default()
        };

        let mut resolved = api_profiles
            .as_ref()
            .and_then(|profiles| profiles.get(&friend.steam_id))
            .cloned();

        if resolved.is_none() {
            resolved = fetch_public_profile_xml(&client, &friend.steam_id).await;
        }

        let mut resolved = resolved.unwrap_or_else(|| SteamProfile {
            steam_id: friend.steam_id.clone(),
            persona_name: fallback_name.clone(),
            avatar_url: fallback_avatar.clone(),
            persona_state: 0,
            game_extra_info: None,
            game_id: None,
        });
        if resolved.avatar_url.is_empty() {
            resolved.avatar_url = fallback_avatar;
        }
        // Keep the locally stored friend name when available and Steam returns an empty name.
        if resolved.persona_name.trim().is_empty() {
            resolved.persona_name = fallback_name;
        }
        all_friends.push(resolved);
    }

    all_friends.sort_by(|a, b| {
        let a_ingame = a.game_extra_info.is_some();
        let b_ingame = b.game_extra_info.is_some();
        b_ingame
            .cmp(&a_ingame)
            .then_with(|| (b.persona_state > 0).cmp(&(a.persona_state > 0)))
            .then_with(|| a.persona_name.to_ascii_lowercase().cmp(&b.persona_name.to_ascii_lowercase()))
    });

    let online_friends: Vec<SteamProfile> = all_friends
        .iter()
        .filter(|friend| friend.persona_state > 0 || friend.game_extra_info.is_some())
        .cloned()
        .collect();
    let friends = if !online_friends.is_empty() {
        online_friends
    } else {
        all_friends.iter().take(8).cloned().collect()
    };

    Some(SteamSocialData { profile, friends, all_friends, total_friends })
}
/// Resolve names for Steam app IDs that are not in the locally installed library.
/// Steam Store appdetails accepts a comma-separated list and returns entries keyed by app ID.
pub async fn fetch_steam_app_names(appids: &[String]) -> HashMap<String, String> {
    let mut names = HashMap::new();
    if appids.is_empty() {
        return names;
    }
    let Ok(client) = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .user_agent("SteamLauncher/1.0")
        .build()
    else {
        return names;
    };

    // Keep requests small and avoid hammering the public Store endpoint.
    for batch in appids.chunks(20) {
        let ids = batch.join(",");
        let url = format!("https://store.steampowered.com/api/appdetails?appids={ids}&l=french");
        let Ok(response) = client.get(url).send().await else {
            continue;
        };
        if !response.status().is_success() {
            continue;
        }
        let Ok(json) = response.json::<serde_json::Value>().await else {
            continue;
        };
        for id in batch {
            let Some(entry) = json.get(id) else { continue };
            if !entry.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
                continue;
            }
            let Some(name) = entry
                .get("data")
                .and_then(|v| v.get("name"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            names.insert(id.clone(), decode_html_entities(name));
        }
    }

    // Some Steam Store responses omit one item from a multi-AppID request.
    // Retry only those misses individually so historical/cloud-only IDs still resolve.
    let unresolved: Vec<String> = appids.iter()
        .filter(|appid| !names.contains_key(*appid))
        .cloned()
        .collect();
    for appid in unresolved {
        let url = format!(
            "https://store.steampowered.com/api/appdetails/?appids={appid}&l=french"
        );
        let Ok(response) = client.get(url).send().await else {
            continue;
        };
        if !response.status().is_success() {
            continue;
        }
        let Ok(json) = response.json::<serde_json::Value>().await else {
            continue;
        };
        let Some(name) = json.get(&appid)
            .filter(|entry| entry.get("success").and_then(|v| v.as_bool()).unwrap_or(false))
            .and_then(|entry| entry.get("data"))
            .and_then(|data| data.get("name"))
            .and_then(|value| value.as_str())
            .map(str::trim)
            .filter(|name| !name.is_empty())
        else {
            continue;
        };
        names.insert(appid, decode_html_entities(name));
    }

    names
}

pub async fn fetch_hd_backdrop(appid: &str) -> Option<String> {
    let url = format!(
        "https://store.steampowered.com/api/appdetails?appids={}&filters=screenshots,background",
        appid.trim()
    );

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .ok()?;

    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }

    let json: serde_json::Value = resp.json().await.ok()?;
    let entry = json.get(appid.trim())?;
    if !entry.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
        return None;
    }

    let data = entry.get("data")?;
    if let Some(screenshots) = data.get("screenshots").and_then(|v| v.as_array()) {
        for shot in screenshots {
            if let Some(full) = shot.get("path_full").and_then(|v| v.as_str()) {
                let clean = full.trim();
                if !clean.is_empty() {
                    return Some(clean.to_string());
                }
            }
        }
    }

    data.get("background_raw")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn decode_html_entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&apos;", "'")
}

async fn fetch_store_appdetails_entry(
    client: &reqwest::Client,
    id: &str,
    with_french: bool,
) -> Option<serde_json::Value> {
    let url = if with_french {
        format!("https://store.steampowered.com/api/appdetails?appids={id}&l=french")
    } else {
        format!("https://store.steampowered.com/api/appdetails?appids={id}")
    };
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let json: serde_json::Value = resp.json().await.ok()?;
    let entry = json.get(id)?;
    if !entry.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
        return None;
    }
    entry.get("data").cloned()
}

pub async fn fetch_game_details(appid: &str) -> Option<GameDetails> {
    let id = appid.trim();
    if id.is_empty() {
        return None;
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .user_agent("SteamLauncher/1.0")
        .build()
        .ok()?;

    let data = match fetch_store_appdetails_entry(&client, id, true).await {
        Some(d) => d,
        None => fetch_store_appdetails_entry(&client, id, false).await?,
    };

    let short_description = data
        .get("short_description")
        .and_then(|v| v.as_str())
        .map(|s| decode_html_entities(s.trim()))
        .unwrap_or_default();

    let developers = data
        .get("developers")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let publishers = data
        .get("publishers")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let release_date = data
        .get("release_date")
        .and_then(|v| v.get("date"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .unwrap_or_default();

    let genres = data
        .get("genres")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.get("description").and_then(|d| d.as_str()))
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();

    let metacritic_score = data
        .get("metacritic")
        .and_then(|v| v.get("score"))
        .and_then(|v| v.as_u64())
        .map(|n| n as u32);

    let screenshots = data
        .get("screenshots")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.get("path_full").and_then(|p| p.as_str()))
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .take(8)
                .collect()
        })
        .unwrap_or_default();

    let header_image = data
        .get("header_image")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .unwrap_or_default();

    Some(GameDetails {
        appid: id.to_string(),
        short_description,
        developers,
        publishers,
        release_date,
        genres,
        metacritic_score,
        screenshots,
        header_image,
    })
}

pub fn parse_steam_achievements_xml(appid: &str, xml: &str) -> Option<GameAchievementsSummary> {
    let mut achievements = Vec::new();
    let mut rest = xml;

    while let Some(start_idx) = rest.find("<achievement") {
        let after_open = &rest[start_idx..];
        let Some(tag_end) = after_open.find('>') else {
            break;
        };
        let open_tag = &after_open[..tag_end];
        let unlocked = open_tag.contains("closed=\"1\"");

        let body_and_tail = &after_open[tag_end + 1..];
        let Some(close_idx) = body_and_tail.find("</achievement>") else {
            break;
        };
        let block = &body_and_tail[..close_idx];

        let api_name = extract_xml_tag(block, "apiname").unwrap_or_default();
        let name = extract_xml_tag(block, "name").unwrap_or_else(|| api_name.clone());
        let description = extract_xml_tag(block, "description").unwrap_or_default();
        let icon_closed = extract_xml_tag(block, "iconClosed");
        let icon_open = extract_xml_tag(block, "iconOpen");
        let icon_url = if unlocked {
            icon_closed.or(icon_open).unwrap_or_default()
        } else {
            icon_open.or(icon_closed).unwrap_or_default()
        };
        let unlock_time = extract_xml_tag(block, "unlockTimestamp")
            .and_then(|s| s.trim().parse::<u64>().ok())
            .filter(|&t| t > 0);

        if !name.is_empty() {
            achievements.push(SteamAchievementItem {
                api_name,
                name,
                description,
                icon_url,
                unlocked,
                unlock_time,
            });
        }

        rest = &body_and_tail[close_idx + "</achievement>".len()..];
    }

    if achievements.is_empty() {
        return None;
    }

    achievements.sort_by(|a, b| {
        b.unlocked
            .cmp(&a.unlocked)
            .then_with(|| b.unlock_time.unwrap_or(0).cmp(&a.unlock_time.unwrap_or(0)))
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    let total = achievements.len();
    let unlocked = achievements.iter().filter(|a| a.unlocked).count();
    let percent = ((unlocked * 100) / total) as u32;

    Some(GameAchievementsSummary {
        appid: appid.to_string(),
        total,
        unlocked,
        percent,
        achievements,
        source: "steamcommunity".to_string(),
    })
}

async fn fetch_achievements_web_api(
    client: &reqwest::Client,
    steam_id: &str,
    appid: &str,
    api_key: &str,
) -> Option<GameAchievementsSummary> {
    let player_url = format!(
        "https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/?key={api_key}&steamid={steam_id}&appid={appid}&l=french"
    );
    let schema_url = format!(
        "https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/?key={api_key}&appid={appid}&l=french"
    );

    let p_resp = client.get(&player_url).send().await;
    let s_resp = client.get(&schema_url).send().await;
    let p_json: serde_json::Value = p_resp.ok()?.json().await.ok()?;
    let player_list = p_json
        .get("playerstats")
        .and_then(|ps| ps.get("achievements"))
        .and_then(|a| a.as_array())?;

    let mut schema_map = std::collections::HashMap::<String, serde_json::Value>::new();
    if let Ok(sr) = s_resp {
        if let Ok(s_json) = sr.json::<serde_json::Value>().await {
            if let Some(arr) = s_json
                .get("game")
                .and_then(|g| g.get("availableGameStats"))
                .and_then(|ags| ags.get("achievements"))
                .and_then(|a| a.as_array())
            {
                for item in arr {
                    if let Some(name) = item.get("name").and_then(|v| v.as_str()) {
                        schema_map.insert(name.to_string(), item.clone());
                    }
                }
            }
        }
    }

    let mut achievements = Vec::new();
    for entry in player_list {
        let api_name = entry
            .get("apiname")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if api_name.is_empty() {
            continue;
        }
        let unlocked = entry.get("achieved").and_then(|v| v.as_u64()).unwrap_or(0) == 1;
        let unlock_time = entry
            .get("unlocktime")
            .and_then(|v| v.as_u64())
            .filter(|&t| t > 0);
        let schema = schema_map.get(&api_name);
        let name = schema
            .and_then(|s| s.get("displayName"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(&api_name)
            .to_string();
        let description = schema
            .and_then(|s| s.get("description"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .unwrap_or("")
            .to_string();
        let icon_url = if unlocked {
            schema.and_then(|s| s.get("icon")).and_then(|v| v.as_str())
        } else {
            schema
                .and_then(|s| s.get("icongray"))
                .and_then(|v| v.as_str())
                .or_else(|| schema.and_then(|s| s.get("icon")).and_then(|v| v.as_str()))
        }
        .unwrap_or("")
        .to_string();

        achievements.push(SteamAchievementItem {
            api_name,
            name,
            description,
            icon_url,
            unlocked,
            unlock_time,
        });
    }

    if achievements.is_empty() {
        return None;
    }

    achievements.sort_by(|a, b| {
        b.unlocked
            .cmp(&a.unlocked)
            .then_with(|| b.unlock_time.unwrap_or(0).cmp(&a.unlock_time.unwrap_or(0)))
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    let total = achievements.len();
    let unlocked = achievements.iter().filter(|a| a.unlocked).count();
    let percent = ((unlocked * 100) / total) as u32;

    Some(GameAchievementsSummary {
        appid: appid.to_string(),
        total,
        unlocked,
        percent,
        achievements,
        source: "steam_api".to_string(),
    })
}

pub async fn fetch_game_achievements(appid: &str, api_key: &str) -> Option<GameAchievementsSummary> {
    let id = appid.trim();
    if id.is_empty() {
        return None;
    }
    let account = detect_active_steam_account()?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .user_agent("SteamLauncher/1.0")
        .build()
        .ok()?;

    for url in [
        format!(
            "https://steamcommunity.com/profiles/{}/stats/appid/{id}/achievements/?xml=1&l=french",
            account.steam_id
        ),
        format!(
            "https://steamcommunity.com/profiles/{}/stats/appid/{id}/achievements/?xml=1",
            account.steam_id
        ),
    ] {
        if let Ok(resp) = client.get(&url).send().await {
            if resp.status().is_success() {
                if let Ok(xml) = resp.text().await {
                    if let Some(parsed) = parse_steam_achievements_xml(id, &xml) {
                        return Some(parsed);
                    }
                }
            }
        }
    }

    let clean_key = api_key.trim();
    if !clean_key.is_empty() {
        return fetch_achievements_web_api(&client, &account.steam_id, id, clean_key).await;
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_friend_list_response_deduplicates_valid_steam_ids() {
        let payload = serde_json::json!({
            "friendslist": {
                "friends": [
                    { "steamid": "76561198000000001", "relationship": "friend" },
                    { "steamid": "76561198000000002", "relationship": "friend" },
                    { "steamid": "76561198000000001", "relationship": "friend" },
                    { "steamid": "not-a-steam-id", "relationship": "friend" }
                ]
            }
        });

        let ids = parse_friend_list_response(&payload).expect("friend list");
        assert_eq!(
            ids,
            vec![
                "76561198000000001".to_string(),
                "76561198000000002".to_string()
            ]
        );
    }

    #[test]
    fn test_parse_friend_list_response_handles_private_or_missing_list() {
        assert!(parse_friend_list_response(&serde_json::json!({})).is_none());
        assert!(
            parse_friend_list_response(&serde_json::json!({
                "friendslist": { "friends": [] }
            }))
            .is_none()
        );
    }

    #[test]
    fn test_extract_xml_tag_cdata_and_plain() {
        let xml = r#"
<profile>
  <steamID><![CDATA[White Pegasus & Co]]></steamID>
  <onlineState>in-game</onlineState>
  <inGameInfo>
    <gameName><![CDATA[Counter-Strike 2]]></gameName>
  </inGameInfo>
</profile>
"#;
        assert_eq!(
            extract_xml_tag(xml, "steamID").as_deref(),
            Some("White Pegasus & Co")
        );
        assert_eq!(extract_xml_tag(xml, "onlineState").as_deref(), Some("in-game"));
        let ingame = extract_xml_tag(xml, "inGameInfo").unwrap();
        assert_eq!(
            extract_xml_tag(&ingame, "gameName").as_deref(),
            Some("Counter-Strike 2")
        );
    }

    #[test]
    fn test_parse_steam_achievements_xml() {
        let xml = r#"
<playerstats>
  <achievements>
    <achievement closed="0">
      <iconClosed>https://cdn.test/open1.jpg</iconClosed>
      <iconOpen>https://cdn.test/gray1.jpg</iconOpen>
      <name><![CDATA[Locked One]]></name>
      <apiname>ACH_LOCKED</apiname>
      <description><![CDATA[Do something hard]]></description>
    </achievement>
    <achievement closed="1">
      <iconClosed>https://cdn.test/win2.jpg</iconClosed>
      <iconOpen>https://cdn.test/gray2.jpg</iconOpen>
      <name><![CDATA[First Blood]]></name>
      <apiname>ACH_FIRST</apiname>
      <description><![CDATA[Win your first round]]></description>
      <unlockTimestamp>1730000000</unlockTimestamp>
    </achievement>
  </achievements>
</playerstats>
"#;
        let summary = parse_steam_achievements_xml("730", xml).expect("achievements summary");
        assert_eq!(summary.total, 2);
        assert_eq!(summary.unlocked, 1);
        assert_eq!(summary.percent, 50);
        assert_eq!(summary.achievements[0].name, "First Blood");
        assert!(summary.achievements[0].unlocked);
        assert_eq!(summary.achievements[0].unlock_time, Some(1730000000));
        assert_eq!(summary.achievements[1].icon_url, "https://cdn.test/gray1.jpg");
    }
}

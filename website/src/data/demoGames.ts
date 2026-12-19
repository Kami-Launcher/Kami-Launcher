import type { Game } from "../../../src/types";

const gb = 1024 * 1024 * 1024;

/** Fixed showcase data. Nothing is read from the visitor's computer. */
export const DEMO_GAMES: Game[] = [
  { id: "demo-elden-ring", appid: "1245620", name: "ELDEN RING", source: "steam", size_on_disk: 60 * gb, last_played: 1797555600, playtime_minutes: 12840, playtime_2weeks_minutes: 310, exe_path: null, install_dir: "/demo/elden-ring", hero_url: "", logo_url: "", cover_url: "", icon_url: "", is_favorite: true, tag: "Action RPG" },
  { id: "demo-cyberpunk", appid: "1091500", name: "Cyberpunk 2077", source: "steam", size_on_disk: 82 * gb, last_played: 1797469200, playtime_minutes: 9640, playtime_2weeks_minutes: 520, exe_path: null, install_dir: "/demo/cyberpunk", hero_url: "", logo_url: "", cover_url: "", icon_url: "", is_favorite: true, tag: "RPG" },
  { id: "demo-bg3", appid: "1086940", name: "Baldur's Gate 3", source: "steam", size_on_disk: 124 * gb, last_played: 1797382800, playtime_minutes: 14320, playtime_2weeks_minutes: 185, exe_path: null, install_dir: "/demo/bg3", hero_url: "", logo_url: "", cover_url: "", icon_url: "", is_favorite: false, tag: "CRPG" },
  { id: "demo-hades", appid: "1145360", name: "Hades", source: "steam", size_on_disk: 15 * gb, last_played: 1797296400, playtime_minutes: 4860, playtime_2weeks_minutes: 90, exe_path: null, install_dir: "/demo/hades", hero_url: "", logo_url: "", cover_url: "", icon_url: "", is_favorite: true, tag: "Roguelike" },
  { id: "demo-hollow-knight", appid: "367520", name: "Hollow Knight", source: "steam", size_on_disk: 9 * gb, last_played: 1797206400, playtime_minutes: 3720, playtime_2weeks_minutes: 0, exe_path: null, install_dir: "/demo/hollow-knight", hero_url: "", logo_url: "", cover_url: "", icon_url: "", is_favorite: false, tag: "Metroidvania" },
  { id: "demo-stardew", appid: "413150", name: "Stardew Valley", source: "steam", size_on_disk: 1.2 * gb, last_played: 1797116400, playtime_minutes: 5210, playtime_2weeks_minutes: 240, exe_path: null, install_dir: "/demo/stardew", hero_url: "", logo_url: "", cover_url: "", icon_url: "", is_favorite: true, tag: "Simulation" },
  { id: "demo-sekiro", appid: "814380", name: "Sekiro: Shadows Die Twice", source: "steam", size_on_disk: 25 * gb, last_played: 1797022800, playtime_minutes: 2890, playtime_2weeks_minutes: 0, exe_path: null, install_dir: "/demo/sekiro", hero_url: "", logo_url: "", cover_url: "", icon_url: "", is_favorite: false, tag: "Action" },
  { id: "demo-no-mans-sky", appid: "275850", name: "No Man's Sky", source: "steam", size_on_disk: 18 * gb, last_played: 1796936400, playtime_minutes: 6170, playtime_2weeks_minutes: 110, exe_path: null, install_dir: "/demo/no-mans-sky", hero_url: "", logo_url: "", cover_url: "", icon_url: "", is_favorite: false, tag: "Exploration" },
];

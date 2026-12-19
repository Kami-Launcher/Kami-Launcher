import type { Game } from "../../../src/types";

const gb = 1024 * 1024 * 1024;
const steamAsset = (appid: string, file: string) =>
  `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appid}/${file}`;


interface DemoGameSeed {
  id: string;
  appid?: string | null;
  name: string;
  source: Game["source"];
  sizeGb: number;
  daysAgo: number;
  playtimeMinutes: number;
  recentMinutes: number;
  tag: string;
  artSteamAppId?: string;
  favorite?: boolean;
  installDir: string;
}

function makeDemoGame(seed: DemoGameSeed): Game {
  const artworkId = seed.artSteamAppId;
  return {
    id: seed.id,
    appid: seed.appid ?? null,
    name: seed.name,
    source: seed.source,
    size_on_disk: seed.sizeGb * gb,
    last_played: Math.floor(Date.now() / 1000) - seed.daysAgo * 86_400,
    playtime_minutes: seed.playtimeMinutes,
    playtime_2weeks_minutes: seed.recentMinutes,
    exe_path: null,
    install_dir: seed.installDir,
    hero_url: artworkId ? steamAsset(artworkId, "library_hero.jpg") : "",
    logo_url: artworkId ? steamAsset(artworkId, "logo.png") : "",
    cover_url: artworkId ? steamAsset(artworkId, "library_600x900.jpg") : "",
    icon_url: artworkId ? steamAsset(artworkId, "capsule_184x69.jpg") : "",
    is_favorite: seed.favorite ?? false,
    tag: seed.tag,
  };
}

const EXTRA_DEMO_GAMES: Game[] = [
  makeDemoGame({ id: "demo-cs2", appid: "730", name: "Counter-Strike 2", source: "steam", sizeGb: 42, daysAgo: 1, playtimeMinutes: 8420, recentMinutes: 690, tag: "FPS", artSteamAppId: "730", favorite: true, installDir: "/demo/steam/counter-strike-2" }),
  makeDemoGame({ id: "demo-helldivers2", appid: "553850", name: "HELLDIVERS 2", source: "steam", sizeGb: 76, daysAgo: 4, playtimeMinutes: 1260, recentMinutes: 185, tag: "Coop / Action", artSteamAppId: "553850", installDir: "/demo/steam/helldivers-2" }),
  makeDemoGame({ id: "demo-balatro", appid: "2379780", name: "Balatro", source: "steam", sizeGb: 0.5, daysAgo: 2, playtimeMinutes: 2180, recentMinutes: 260, tag: "Deckbuilder", artSteamAppId: "2379780", favorite: true, installDir: "/demo/steam/balatro" }),

  makeDemoGame({ id: "demo-fortnite", name: "Fortnite", source: "epic", sizeGb: 58, daysAgo: 1, playtimeMinutes: 6420, recentMinutes: 480, tag: "Battle Royale", installDir: "/demo/epic/fortnite", favorite: true }),
  makeDemoGame({ id: "demo-rocket-league", name: "Rocket League", source: "epic", sizeGb: 24, daysAgo: 5, playtimeMinutes: 3910, recentMinutes: 95, tag: "Sport / Arcade", artSteamAppId: "252950", installDir: "/demo/epic/rocket-league" }),
  makeDemoGame({ id: "demo-sifu", name: "Sifu", source: "epic", sizeGb: 22, daysAgo: 8, playtimeMinutes: 840, recentMinutes: 0, tag: "Beat 'em up", artSteamAppId: "2138710", installDir: "/demo/epic/sifu" }),
  makeDemoGame({ id: "demo-control-epic", name: "Control Ultimate Edition", source: "epic", sizeGb: 43, daysAgo: 12, playtimeMinutes: 1160, recentMinutes: 0, tag: "Action / Paranormal", artSteamAppId: "870780", installDir: "/demo/epic/control" }),
  makeDemoGame({ id: "demo-fall-guys", name: "Fall Guys", source: "epic", sizeGb: 8, daysAgo: 3, playtimeMinutes: 720, recentMinutes: 130, tag: "Party Game", artSteamAppId: "1097150", installDir: "/demo/epic/fall-guys" }),

  makeDemoGame({ id: "demo-witcher3-gog", name: "The Witcher 3: Wild Hunt", source: "gog", sizeGb: 61, daysAgo: 7, playtimeMinutes: 9340, recentMinutes: 90, tag: "Action RPG", artSteamAppId: "292030", installDir: "/demo/gog/witcher-3", favorite: true }),
  makeDemoGame({ id: "demo-disco-elysium", name: "Disco Elysium", source: "gog", sizeGb: 18, daysAgo: 16, playtimeMinutes: 1480, recentMinutes: 0, tag: "Narrative RPG", artSteamAppId: "632470", installDir: "/demo/gog/disco-elysium" }),
  makeDemoGame({ id: "demo-divinity2-gog", name: "Divinity: Original Sin 2", source: "gog", sizeGb: 55, daysAgo: 22, playtimeMinutes: 4280, recentMinutes: 0, tag: "CRPG", artSteamAppId: "435150", installDir: "/demo/gog/divinity-original-sin-2" }),

  makeDemoGame({ id: "demo-league", name: "League of Legends", source: "riot", sizeGb: 28, daysAgo: 1, playtimeMinutes: 7180, recentMinutes: 540, tag: "MOBA", installDir: "/demo/riot/league-of-legends", favorite: true }),
  makeDemoGame({ id: "demo-valorant", name: "VALORANT", source: "riot", sizeGb: 46, daysAgo: 2, playtimeMinutes: 3860, recentMinutes: 225, tag: "Tactical FPS", installDir: "/demo/riot/valorant" }),

  makeDemoGame({ id: "demo-diablo4", name: "Diablo IV", source: "battlenet", sizeGb: 91, daysAgo: 3, playtimeMinutes: 2180, recentMinutes: 170, tag: "Action RPG", artSteamAppId: "2344520", installDir: "/demo/battlenet/diablo-iv" }),
  makeDemoGame({ id: "demo-overwatch2", name: "Overwatch 2", source: "battlenet", sizeGb: 48, daysAgo: 1, playtimeMinutes: 5820, recentMinutes: 360, tag: "Hero Shooter", artSteamAppId: "2357570", installDir: "/demo/battlenet/overwatch-2" }),

  makeDemoGame({ id: "demo-ac-valhalla", name: "Assassin's Creed Valhalla", source: "ubisoft", sizeGb: 94, daysAgo: 14, playtimeMinutes: 3160, recentMinutes: 0, tag: "Open World", artSteamAppId: "2208920", installDir: "/demo/ubisoft/ac-valhalla" }),
  makeDemoGame({ id: "demo-farcry6", name: "Far Cry 6", source: "ubisoft", sizeGb: 78, daysAgo: 10, playtimeMinutes: 1680, recentMinutes: 0, tag: "FPS / Open World", artSteamAppId: "2369390", installDir: "/demo/ubisoft/far-cry-6" }),
  makeDemoGame({ id: "demo-watchdogs2", name: "Watch Dogs 2", source: "ubisoft", sizeGb: 38, daysAgo: 25, playtimeMinutes: 1940, recentMinutes: 0, tag: "Action / Hacking", artSteamAppId: "447040", installDir: "/demo/ubisoft/watch-dogs-2" }),

  makeDemoGame({ id: "demo-sims4", name: "The Sims 4", source: "ea", sizeGb: 52, daysAgo: 2, playtimeMinutes: 6230, recentMinutes: 310, tag: "Life Simulation", artSteamAppId: "1222670", installDir: "/demo/ea/the-sims-4" }),
  makeDemoGame({ id: "demo-it-takes-two", name: "It Takes Two", source: "ea", sizeGb: 48, daysAgo: 18, playtimeMinutes: 960, recentMinutes: 0, tag: "Coop Adventure", artSteamAppId: "1426210", installDir: "/demo/ea/it-takes-two" }),

  makeDemoGame({ id: "demo-gta5", name: "Grand Theft Auto V", source: "rockstar", sizeGb: 112, daysAgo: 4, playtimeMinutes: 10560, recentMinutes: 245, tag: "Open World", artSteamAppId: "271590", installDir: "/demo/rockstar/gta-v", favorite: true }),
  makeDemoGame({ id: "demo-rdr2", name: "Red Dead Redemption 2", source: "rockstar", sizeGb: 120, daysAgo: 9, playtimeMinutes: 7980, recentMinutes: 65, tag: "Action Adventure", artSteamAppId: "1174180", installDir: "/demo/rockstar/red-dead-redemption-2" }),

  makeDemoGame({ id: "demo-forza5", name: "Forza Horizon 5", source: "xbox", sizeGb: 108, daysAgo: 2, playtimeMinutes: 4320, recentMinutes: 190, tag: "Racing", artSteamAppId: "1551360", installDir: "/demo/xbox/forza-horizon-5" }),
  makeDemoGame({ id: "demo-sea-of-thieves", name: "Sea of Thieves", source: "xbox", sizeGb: 95, daysAgo: 6, playtimeMinutes: 2710, recentMinutes: 110, tag: "Adventure / Coop", artSteamAppId: "1172620", installDir: "/demo/xbox/sea-of-thieves" }),

  makeDemoGame({ id: "demo-prism-better-mc", appid: "prism-better-mc", name: "Better MC [FORGE]", source: "prism", sizeGb: 38, daysAgo: 1, playtimeMinutes: 3280, recentMinutes: 390, tag: "Prism · Instance 1", installDir: "/demo/PrismLauncher/instances/Better-MC-Forge", favorite: true }),
  makeDemoGame({ id: "demo-prism-cobblemon", appid: "prism-cobblemon", name: "Cobblemon Official Modpack", source: "prism", sizeGb: 24, daysAgo: 3, playtimeMinutes: 1840, recentMinutes: 240, tag: "Prism · Instance 2", installDir: "/demo/PrismLauncher/instances/Cobblemon-Fabric" }),

  makeDemoGame({ id: "demo-multimc-atm9", name: "All the Mods 9", source: "multimc", sizeGb: 34, daysAgo: 11, playtimeMinutes: 1060, recentMinutes: 0, tag: "MultiMC Instance", installDir: "/demo/MultiMC/instances/All-the-Mods-9" }),
  makeDemoGame({ id: "demo-atlauncher-skyfactory", name: "SkyFactory 4", source: "atlauncher", sizeGb: 8, daysAgo: 19, playtimeMinutes: 1180, recentMinutes: 0, tag: "ATLauncher Instance", installDir: "/demo/ATLauncher/instances/SkyFactory-4" }),
  makeDemoGame({ id: "demo-curseforge-rlcraft", name: "RLCraft", source: "curseforge", sizeGb: 12, daysAgo: 13, playtimeMinutes: 1540, recentMinutes: 0, tag: "CurseForge Modpack", installDir: "/demo/CurseForge/Minecraft/Instances/RLCraft" }),
  makeDemoGame({ id: "demo-modrinth-optimized", name: "Fabulously Optimized", source: "modrinth", sizeGb: 3, daysAgo: 5, playtimeMinutes: 720, recentMinutes: 85, tag: "Modrinth Modpack", installDir: "/demo/ModrinthApp/profiles/Fabulously-Optimized" }),
  makeDemoGame({ id: "demo-playnite-ori", name: "Ori and the Will of the Wisps", source: "playnite", sizeGb: 20, daysAgo: 20, playtimeMinutes: 920, recentMinutes: 0, tag: "Metroidvania", artSteamAppId: "1057090", installDir: "/demo/Playnite/Library/Ori" }),
  makeDemoGame({ id: "demo-roblox", name: "Roblox", source: "roblox", sizeGb: 1.5, daysAgo: 1, playtimeMinutes: 3640, recentMinutes: 420, tag: "Sandbox", installDir: "/demo/roblox" }),
];

/** Browser preview catalogue. The UI is real; only the local machine data is simulated. */
export const DEMO_GAMES: Game[] = [
  {
    id: "demo-elden-ring",
    appid: "1245620",
    name: "ELDEN RING",
    source: "steam",
    size_on_disk: 60 * gb,
    last_played: 1797555600,
    playtime_minutes: 12840,
    playtime_2weeks_minutes: 310,
    exe_path: null,
    install_dir: "/demo/elden-ring",
    hero_url: steamAsset("1245620", "library_hero.jpg"),
    logo_url: steamAsset("1245620", "logo.png"),
    cover_url: steamAsset("1245620", "library_600x900.jpg"),
    icon_url: steamAsset("1245620", "capsule_184x69.jpg"),
    is_favorite: true,
    tag: "Action RPG",
  },
  {
    id: "demo-cyberpunk",
    appid: "1091500",
    name: "Cyberpunk 2077",
    source: "steam",
    size_on_disk: 82 * gb,
    last_played: 1797469200,
    playtime_minutes: 9640,
    playtime_2weeks_minutes: 520,
    exe_path: null,
    install_dir: "/demo/cyberpunk",
    hero_url: steamAsset("1091500", "library_hero.jpg"),
    logo_url: steamAsset("1091500", "logo.png"),
    cover_url: steamAsset("1091500", "library_600x900.jpg"),
    icon_url: steamAsset("1091500", "capsule_184x69.jpg"),
    is_favorite: true,
    tag: "RPG",
  },
  {
    id: "demo-bg3",
    appid: "1086940",
    name: "Baldur's Gate 3",
    source: "steam",
    size_on_disk: 124 * gb,
    last_played: 1797382800,
    playtime_minutes: 14320,
    playtime_2weeks_minutes: 185,
    exe_path: null,
    install_dir: "/demo/bg3",
    hero_url: steamAsset("1086940", "library_hero.jpg"),
    logo_url: steamAsset("1086940", "logo.png"),
    cover_url: steamAsset("1086940", "library_600x900.jpg"),
    icon_url: steamAsset("1086940", "capsule_184x69.jpg"),
    is_favorite: false,
    tag: "CRPG",
  },
  {
    id: "demo-hades",
    appid: "1145360",
    name: "Hades",
    source: "steam",
    size_on_disk: 15 * gb,
    last_played: 1797296400,
    playtime_minutes: 4860,
    playtime_2weeks_minutes: 90,
    exe_path: null,
    install_dir: "/demo/hades",
    hero_url: steamAsset("1145360", "library_hero.jpg"),
    logo_url: steamAsset("1145360", "logo.png"),
    cover_url: steamAsset("1145360", "library_600x900.jpg"),
    icon_url: steamAsset("1145360", "capsule_184x69.jpg"),
    is_favorite: true,
    tag: "Roguelike",
  },
  {
    id: "demo-hollow-knight",
    appid: "367520",
    name: "Hollow Knight",
    source: "steam",
    size_on_disk: 9 * gb,
    last_played: 1797206400,
    playtime_minutes: 3720,
    playtime_2weeks_minutes: 0,
    exe_path: null,
    install_dir: "/demo/hollow-knight",
    hero_url: steamAsset("367520", "library_hero.jpg"),
    logo_url: steamAsset("367520", "logo.png"),
    cover_url: steamAsset("367520", "library_600x900.jpg"),
    icon_url: steamAsset("367520", "capsule_184x69.jpg"),
    is_favorite: false,
    tag: "Metroidvania",
  },
  {
    id: "demo-stardew",
    appid: "413150",
    name: "Stardew Valley",
    source: "steam",
    size_on_disk: 1.2 * gb,
    last_played: 1797116400,
    playtime_minutes: 5210,
    playtime_2weeks_minutes: 240,
    exe_path: null,
    install_dir: "/demo/stardew",
    hero_url: steamAsset("413150", "library_hero.jpg"),
    logo_url: steamAsset("413150", "logo.png"),
    cover_url: steamAsset("413150", "library_600x900.jpg"),
    icon_url: steamAsset("413150", "capsule_184x69.jpg"),
    is_favorite: true,
    tag: "Simulation",
  },
  {
    id: "demo-sekiro",
    appid: "814380",
    name: "Sekiro: Shadows Die Twice",
    source: "steam",
    size_on_disk: 25 * gb,
    last_played: 1797022800,
    playtime_minutes: 2890,
    playtime_2weeks_minutes: 0,
    exe_path: null,
    install_dir: "/demo/sekiro",
    hero_url: steamAsset("814380", "library_hero.jpg"),
    logo_url: steamAsset("814380", "logo.png"),
    cover_url: steamAsset("814380", "library_600x900.jpg"),
    icon_url: steamAsset("814380", "capsule_184x69.jpg"),
    is_favorite: false,
    tag: "Action",
  },
  {
    id: "demo-no-mans-sky",
    appid: "275850",
    name: "No Man's Sky",
    source: "steam",
    size_on_disk: 18 * gb,
    last_played: 1796936400,
    playtime_minutes: 6170,
    playtime_2weeks_minutes: 110,
    exe_path: null,
    install_dir: "/demo/no-mans-sky",
    hero_url: steamAsset("275850", "library_hero.jpg"),
    logo_url: steamAsset("275850", "logo.png"),
    cover_url: steamAsset("275850", "library_600x900.jpg"),
    icon_url: steamAsset("275850", "capsule_184x69.jpg"),
    is_favorite: false,
    tag: "Exploration",
  },,
  ...EXTRA_DEMO_GAMES
];

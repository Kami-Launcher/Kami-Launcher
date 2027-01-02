import type { Game } from "../types";

const isPublicHttpsUrl = (value?: string | null): value is string =>
  Boolean(value && /^https:\/\/\S+$/i.test(value.trim()));

const steamAppId = (game: Game): string | null =>
  game.source === "steam" && game.appid && /^\d+$/.test(game.appid)
    ? game.appid
    : null;

/** Public image Discord can fetch for the game's large cover artwork. */
export function getDiscordRpcCoverUrl(game: Game, customCover?: string | null): string | undefined {
  if (isPublicHttpsUrl(customCover)) return customCover.trim();
  if (isPublicHttpsUrl(game.cover_source_url)) return game.cover_source_url.trim();
  if (isPublicHttpsUrl(game.cover_url)) return game.cover_url.trim();

  const appId = steamAppId(game);
  return appId
    ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`
    : undefined;
}

/** Public image Discord can fetch for the game's Steam/provider icon. */
export function getDiscordRpcIconUrl(game: Game, customIcon?: string | null): string | undefined {
  // A local custom icon intentionally has no Discord URL; don't leak the original Steam icon.
  if (customIcon?.trim()) {
    return isPublicHttpsUrl(customIcon) ? customIcon.trim() : undefined;
  }
  if (isPublicHttpsUrl(game.icon_url)) return game.icon_url.trim();

  const appId = steamAppId(game);
  return appId
    ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`
    : undefined;
}

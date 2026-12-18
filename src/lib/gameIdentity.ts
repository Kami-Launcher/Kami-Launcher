import type { Game, IgdbGameMetadata } from "../types";

/**
 * Name and artwork given to games the launchers cannot describe (e.g. Epic games found only by their folder, which are
 * named after that folder). Matched on IGDB, automatically when the match is obvious, or chosen by hand in Settings.
 */
export type GameIdentity = {
  /** Set once a match was found or picked; absent when only an automatic attempt failed. */
  igdbId?: number;
  name?: string;
  cover?: string;
  hero?: string;
  logo?: string;
  /** Automatic attempt that found nothing: not retried for a week. */
  failedAt?: number;
  /** Chosen by hand: never replaced by an automatic match. */
  manual?: boolean;
  /** False when the game already had its own name and artwork when it was matched: its name is then left alone. */
  renamed?: boolean;
  /** Version of the artwork rules used when the images were stored (see IDENTITY_VERSION). */
  v?: number;
};

/** Raised when the way images are picked changes, so identities stored earlier get their images refreshed. */
export const IDENTITY_VERSION = 3;

/** True for a stored match whose images come from older rules (small cover, wrong artwork as background…). */
export const needsArtRefresh = (identity: GameIdentity | undefined) => !!identity?.igdbId && identity.v !== IDENTITY_VERSION;

export const GAME_IDENTITY_KEY = "game-launcher.game-identity.v1";
export const DEFAULT_IDENTITIES: Record<string, GameIdentity> = {};
const RETRY_AFTER_MS = 7 * 24 * 3600 * 1000;

/** Launchers whose games are found by folder/manifest and may lack a proper name or artwork. */
export const IDENTITY_SOURCES = ["epic", "riot", "gog", "ea", "battlenet"];
export const isIdentitySource = (game: Game) => IDENTITY_SOURCES.includes(game.source);

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The user's own pictures (set on the game page): they always win over what IGDB gave for a game. */
export type CustomArt = { cover: Record<string, string>; logo: Record<string, string>; hero: Record<string, string> };

export function applyGameIdentities(games: Game[], identities: Record<string, GameIdentity>, custom: CustomArt): Game[] {
  if (!identities || Object.keys(identities).length === 0) return games;
  return games.map((game) => {
    const identity = identities[game.id];
    if (!identity || !identity.igdbId) return game;
    // Cover and wallpaper: matched by hand, IGDB wins over the launcher's; matched automatically, it only fills what is missing.
    const merge = (own: string, igdb: string | undefined, custom: string | undefined, igdbFirst = identity.manual) => {
      if (custom?.trim()) return own;
      return igdbFirst ? igdb || own : own || igdb || "";
    };
    const coverUrl = merge(game.cover_url, identity.cover, custom.cover[game.id]);
    return {
      ...game,
      name: identity.manual || identity.renamed !== false ? identity.name || game.name : game.name,
      cover_url: coverUrl,
      cover_source_url: /^https:\/\/\S+$/i.test(coverUrl.trim()) ? coverUrl.trim() : null,
      hero_url: merge(game.hero_url, identity.hero, custom.hero[game.id]),
      // The launcher's own logo is poor: a matched game always shows its IGDB logo (unless the user chose one).
      logo_url: merge(game.logo_url, identity.logo, custom.logo[game.id], true),
    };
  });
}

/** A game of those launchers is looked up on IGDB once (or again a week after a miss), whatever art it already has. */
export function needsAutoIdentity(game: Game, identities: Record<string, GameIdentity>, now = Date.now()): boolean {
  if (!isIdentitySource(game)) return false;
  const known = identities[game.id];
  if (!known) return true;
  if (known.igdbId || known.manual) return false;
  return !known.failedAt || now - known.failedAt > RETRY_AFTER_MS;
}

/** Search words for a game named after its folder: the whole name, then the name with its last word dropped, and so on. */
export function identityQueries(folderName: string): string[] {
  const words = folderName.trim().split(/\s+/).filter(Boolean);
  const queries: string[] = [];
  for (let count = words.length; count >= 1 && queries.length < 3; count -= 1) {
    queries.push(words.slice(0, count).join(" "));
  }
  return queries;
}

/**
 * Cautious match: the IGDB name must be the folder name itself or its beginning covering most of it
 * ("Arknights: Endfield" for "ArknightsEndfieldgowoU"). The longest such name wins; nothing is returned when unsure.
 */
export function pickIgdbMatch(folderName: string, results: IgdbGameMetadata[]): IgdbGameMetadata | null {
  const folder = squash(folderName);
  if (folder.length < 4) return null;
  let best: IgdbGameMetadata | null = null;
  let bestLength = 0;
  for (const result of results) {
    const candidate = squash(result.name);
    if (candidate.length < 4 || !folder.startsWith(candidate)) continue;
    if (candidate.length < folder.length * 0.7) continue;
    if (candidate.length > bestLength) {
      best = result;
      bestLength = candidate.length;
    }
  }
  return best;
}

export function identityFromIgdb(game: IgdbGameMetadata, manual: boolean): GameIdentity {
  return {
    igdbId: game.id,
    name: game.name,
    cover: game.coverUrl ?? undefined,
    hero: game.artworkUrls?.[0] ?? undefined,
    logo: game.logoUrl ?? undefined,
    manual,
    v: IDENTITY_VERSION,
  };
}

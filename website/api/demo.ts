declare const process: { env: Record<string, string | undefined> };

type ApiRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  socket?: { remoteAddress?: string };
};
type ApiResponse = {
  statusCode?: number;
  setHeader(name: string, value: string): void;
  status(code: number): ApiResponse;
  json(payload: unknown): void;
  end(): void;
};
type JsonRecord = Record<string, any>;

class ApiFailure extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const API_TIMEOUT_MS = 12_000;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 30;
const requestBuckets = new Map<string, { count: number; resetAt: number }>();
let twitchTokenCache: { clientId: string; token: string; expiresAt: number } | null = null;

function header(req: ApiRequest, name: string): string {
  const value = req.headers?.[name.toLowerCase()] ?? req.headers?.[name];
  return Array.isArray(value) ? String(value[0] ?? "") : String(value ?? "");
}

function json(res: ApiResponse, status: number, payload: unknown) {
  res.status(status);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.json(payload);
}

function sameOrigin(req: ApiRequest): boolean {
  const origin = header(req, "origin");
  if (!origin) return true;
  const host = header(req, "x-forwarded-host").split(",")[0].trim() || header(req, "host");
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

function allowRequest(req: ApiRequest): boolean {
  const forwarded = header(req, "x-forwarded-for").split(",")[0].trim();
  const ip = forwarded || header(req, "x-real-ip") || req.socket?.remoteAddress || "unknown";
  const now = Date.now();
  const bucket = requestBuckets.get(ip);
  if (!bucket || bucket.resetAt <= now) {
    requestBuckets.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
  } else {
    bucket.count += 1;
    if (bucket.count > RATE_LIMIT) return false;
  }
  if (requestBuckets.size > 2_000) {
    for (const [key, value] of requestBuckets) {
      if (value.resetAt <= now) requestBuckets.delete(key);
    }
  }
  return true;
}

function credentials() {
  const clientId = process.env.IGDB_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.IGDB_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) {
    throw new ApiFailure(503, "IGDB n’est pas encore configuré sur le serveur de démonstration.");
  }
  return { clientId, clientSecret };
}

function requireSgdbKey(): string {
  const key = process.env.STEAMGRIDDB_API_KEY?.trim() ?? "";
  if (!key) {
    throw new ApiFailure(503, "SteamGridDB n’est pas encore configuré sur le serveur de démonstration.");
  }
  return key;
}

async function twitchAccessToken(clientId: string, clientSecret: string): Promise<string> {
  const now = Date.now();
  if (twitchTokenCache && twitchTokenCache.clientId === clientId && twitchTokenCache.expiresAt > now + 60_000) {
    return twitchTokenCache.token;
  }

  let response: Response;
  try {
    response = await fetch("https://id.twitch.tv/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "client_credentials",
      }),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch {
    throw new ApiFailure(502, "Le service d’authentification IGDB est momentanément indisponible.");
  }

  if (!response.ok) {
    throw new ApiFailure(response.status === 429 ? 429 : 502, "L’authentification IGDB a échoué. Vérifiez les identifiants configurés sur Vercel.");
  }

  const tokenData = await response.json().catch(() => null) as JsonRecord | null;
  const token = typeof tokenData?.access_token === "string" ? tokenData.access_token : "";
  const expiresIn = Number(tokenData?.expires_in ?? 0);
  if (!token || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new ApiFailure(502, "La réponse d’authentification IGDB est invalide.");
  }

  twitchTokenCache = {
    clientId,
    token,
    expiresAt: now + expiresIn * 1_000,
  };
  return token;
}

function igdbImageUrl(imageId: unknown, size: string, extension = "jpg"): string | null {
  if (typeof imageId !== "string" || !/^[a-zA-Z0-9_-]+$/.test(imageId)) return null;
  return "https://images.igdb.com/igdb/image/upload/t_" + size + "/" + imageId + "." + extension;
}

function artworkKind(type: unknown): string {
  const kinds: Record<number, string> = {
    1: "artwork",
    2: "key_art",
    3: "key_art_logo",
    4: "concept_art",
    5: "logo_white",
    6: "logo_black",
    7: "logo_color",
    9: "alternative_cover",
    10: "historical_cover",
    11: "square_cover",
    12: "icon",
    13: "historical_logo",
    14: "icon",
    15: "historical_artwork",
  };
  return kinds[Number(type)] ?? "other";
}

function uniqueNames(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  return [...new Set(values
    .map((item) => typeof item?.name === "string" ? item.name.trim() : "")
    .filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function mapIgdbGame(game: JsonRecord) {
  const cover = game.cover && typeof game.cover === "object" ? game.cover : null;
  const artworks = Array.isArray(game.artworks) ? game.artworks : [];
  const screenshots = Array.isArray(game.screenshots) ? game.screenshots : [];
  const localizations = Array.isArray(game.game_localizations) ? game.game_localizations : [];

  const coverUrl = igdbImageUrl(cover?.image_id, "1080p");
  const images: JsonRecord[] = [];
  if (coverUrl) {
    const thumbUrl = igdbImageUrl(cover?.image_id, "cover_big") ?? coverUrl;
    images.push({
      kind: "cover",
      label: null,
      url: coverUrl,
      thumbUrl,
      width: cover?.width ?? null,
      height: cover?.height ?? null,
    });
  }

  let colorLogo: string | null = null;
  let whiteLogo: string | null = null;
  const rankedArtworks: Array<{ rank: number; url: string }> = [];
  for (const artwork of artworks) {
    const type = Number(artwork?.artwork_type ?? 1);
    const kind = artworkKind(type);
    const isLogo = kind.startsWith("logo_") || kind === "historical_logo";
    const url = igdbImageUrl(artwork?.image_id, "1080p", isLogo ? "png" : "jpg");
    const thumbUrl = igdbImageUrl(artwork?.image_id, isLogo ? "logo_med" : "720p", isLogo ? "png" : "jpg");
    if (!url) continue;

    if (kind === "logo_color") colorLogo ??= igdbImageUrl(artwork?.image_id, "720p", "png");
    if (kind === "logo_white") whiteLogo ??= igdbImageUrl(artwork?.image_id, "720p", "png");
    const rank = type === 2 ? 0 : type === 1 ? 1 : type === 3 ? 2 : type === 4 ? 3 : 99;
    if (rank < 99) rankedArtworks.push({ rank, url });

    images.push({
      kind,
      label: null,
      url,
      thumbUrl: thumbUrl ?? url,
      width: artwork?.width ?? null,
      height: artwork?.height ?? null,
    });
  }

  for (const screenshot of screenshots) {
    const url = igdbImageUrl(screenshot?.image_id, "1080p");
    if (!url) continue;
    images.push({
      kind: "screenshot",
      label: null,
      url,
      thumbUrl: igdbImageUrl(screenshot?.image_id, "720p") ?? url,
      width: screenshot?.width ?? null,
      height: screenshot?.height ?? null,
    });
  }

  for (const localization of localizations) {
    const imageId = localization?.cover?.image_id;
    const url = igdbImageUrl(imageId, "1080p");
    if (!url) continue;
    images.push({
      kind: "localized_cover",
      label: typeof localization?.region?.name === "string" ? localization.region.name : null,
      url,
      thumbUrl: igdbImageUrl(imageId, "cover_big") ?? url,
      width: null,
      height: null,
    });
  }

  rankedArtworks.sort((a, b) => a.rank - b.rank);
  let artworkUrls = rankedArtworks.map((item) => item.url);
  if (artworkUrls.length === 0) {
    artworkUrls = screenshots
      .map((item) => igdbImageUrl(item?.image_id, "screenshot_huge"))
      .filter((url): url is string => Boolean(url));
  }
  artworkUrls = [...new Set(artworkUrls)];

  const companies = Array.isArray(game.involved_companies) ? game.involved_companies : [];
  const developers = [...new Set(companies
    .filter((item) => item?.developer === true)
    .map((item) => typeof item?.company?.name === "string" ? item.company.name.trim() : "")
    .filter(Boolean))].sort();
  const publishers = [...new Set(companies
    .filter((item) => item?.publisher === true)
    .map((item) => typeof item?.company?.name === "string" ? item.company.name.trim() : "")
    .filter(Boolean))].sort();

  const slug = typeof game.slug === "string" ? game.slug : null;
  const firstReleaseDate = Number.isFinite(Number(game.first_release_date))
    ? Number(game.first_release_date)
    : null;

  return {
    id: Number(game.id),
    name: String(game.name ?? ""),
    slug,
    summary: typeof game.summary === "string" ? game.summary : null,
    firstReleaseDate,
    coverUrl,
    logoUrl: colorLogo ?? whiteLogo,
    artworkUrls,
    genres: uniqueNames(game.genres),
    platforms: uniqueNames(game.platforms),
    developers,
    publishers,
    url: slug ? "https://www.igdb.com/games/" + encodeURIComponent(slug) : null,
    images: images.slice(0, 100),
  };
}

async function searchIgdbGames(query: string) {
  const { clientId, clientSecret } = credentials();
  const token = await twitchAccessToken(clientId, clientSecret);
  const escaped = query.trim().replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const body = [
    'search "' + escaped + '";',
    "fields id,name,slug,summary,first_release_date,cover.image_id,cover.width,cover.height,artworks.image_id,artworks.artwork_type,artworks.width,artworks.height,screenshots.image_id,screenshots.width,screenshots.height,genres.name,platforms.name,involved_companies.company.name,involved_companies.developer,involved_companies.publisher,game_localizations.cover.image_id,game_localizations.region.name;",
    "limit 8;",
  ].join("\n");

  let response: Response;
  try {
    response = await fetch("https://api.igdb.com/v4/games", {
      method: "POST",
      headers: {
        "Client-ID": clientId,
        Authorization: "Bearer " + token,
        "Content-Type": "text/plain; charset=utf-8",
      },
      body,
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch {
    throw new ApiFailure(502, "IGDB est momentanément inaccessible. Réessayez dans quelques instants.");
  }

  if (!response.ok) {
    throw new ApiFailure(response.status === 429 ? 429 : 502, "La recherche IGDB a échoué. Vérifiez les accès configurés sur Vercel.");
  }
  const games = await response.json().catch(() => null);
  if (!Array.isArray(games)) throw new ApiFailure(502, "IGDB a renvoyé une réponse invalide.");
  return games.slice(0, 8).map(mapIgdbGame);
}

async function steamGridDbRequest(path: string, key: string, query?: Record<string, string>) {
  const url = new URL("https://www.steamgriddb.com/api/v2" + path);
  if (query) {
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        Authorization: "Bearer " + key,
        Accept: "application/json",
        "User-Agent": "KamiLauncher-Demo/1.0",
      },
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch {
    throw new ApiFailure(502, "SteamGridDB est momentanément inaccessible. Réessayez dans quelques instants.");
  }

  if (response.status === 401 || response.status === 403) {
    throw new ApiFailure(502, "SteamGridDB a refusé la clé configurée sur le serveur.");
  }
  if (!response.ok) {
    throw new ApiFailure(response.status === 429 ? 429 : 502, "La requête SteamGridDB a échoué.");
  }

  const payload = await response.json().catch(() => null) as JsonRecord | null;
  if (!payload || !Array.isArray(payload.data)) {
    throw new ApiFailure(502, "SteamGridDB a renvoyé une réponse invalide.");
  }
  return payload.data as JsonRecord[];
}

async function searchSteamGridDb(query: string) {
  const key = requireSgdbKey();
  const games = await steamGridDbRequest("/search/autocomplete/" + encodeURIComponent(query), key);
  return games.slice(0, 8).map((game) => {
    const releaseDate = Number(game.release_date);
    const releaseYear = Number.isFinite(releaseDate) && releaseDate > 0
      ? new Date(releaseDate * 1_000).getUTCFullYear()
      : null;
    return {
      id: Number(game.id),
      name: String(game.name ?? ""),
      releaseYear,
    };
  });
}

async function steamGridDbImages(gameId: number, kind: string) {
  const key = requireSgdbKey();
  const imageKinds: Record<string, { endpoint: string; dimensions?: string }> = {
    cover: { endpoint: "grids", dimensions: "600x900,342x482,660x930" },
    hero: { endpoint: "heroes" },
    logo: { endpoint: "logos" },
    icon: { endpoint: "icons" },
  };
  const selected = imageKinds[kind];
  if (!selected) throw new ApiFailure(400, "Type d’image SteamGridDB invalide.");

  const path = "/" + selected.endpoint + "/game/" + gameId;
  let images = await steamGridDbRequest(path, key, selected.dimensions ? { dimensions: selected.dimensions } : undefined);
  if (images.length === 0 && selected.dimensions) {
    images = await steamGridDbRequest(path, key);
  }
  return images.slice(0, 60).map((image) => ({
    url: String(image.url ?? ""),
    thumbUrl: typeof image.thumb === "string" && image.thumb ? image.thumb : String(image.url ?? ""),
    width: Number.isFinite(Number(image.width)) ? Number(image.width) : null,
    height: Number.isFinite(Number(image.height)) ? Number(image.height) : null,
    style: typeof image.style === "string" ? image.style : null,
  })).filter((image) => image.url.startsWith("https://"));
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader("Vary", "Origin");
  res.setHeader("Referrer-Policy", "same-origin");

  if (!sameOrigin(req)) {
    json(res, 403, { ok: false, error: "Origine de requête refusée." });
    return;
  }

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  if (req.method === "GET") {
    json(res, 200, {
      ok: true,
      services: {
        igdb: {
          configured: Boolean(process.env.IGDB_CLIENT_ID?.trim() && process.env.IGDB_CLIENT_SECRET?.trim()),
        },
        steamGridDb: {
          configured: Boolean(process.env.STEAMGRIDDB_API_KEY?.trim()),
        },
      },
    });
    return;
  }

  if (req.method !== "POST") {
    json(res, 405, { ok: false, error: "Méthode non autorisée." });
    return;
  }

  if (!allowRequest(req)) {
    res.setHeader("Retry-After", "60");
    json(res, 429, { ok: false, error: "Trop de requêtes. Réessayez dans une minute." });
    return;
  }

  let body: JsonRecord = {};
  if (typeof req.body === "string") {
    try {
      body = JSON.parse(req.body);
    } catch {
      json(res, 400, { ok: false, error: "Corps JSON invalide." });
      return;
    }
  } else if (req.body && typeof req.body === "object" && !Array.isArray(req.body)) {
    body = req.body as JsonRecord;
  }

  const action = typeof body.action === "string" ? body.action : "";
  try {
    let data: unknown;
    if (action === "igdb-search") {
      const query = typeof body.query === "string" ? body.query.trim() : "";
      if (!query || query.length > 120) throw new ApiFailure(400, "Saisissez un nom de jeu de 1 à 120 caractères.");
      data = await searchIgdbGames(query);
    } else if (action === "steamgriddb-search") {
      const query = typeof body.query === "string" ? body.query.trim().replace(/[\/\\?#]/g, " ") : "";
      if (!query || query.length > 120) throw new ApiFailure(400, "Saisissez un nom de jeu de 1 à 120 caractères.");
      data = await searchSteamGridDb(query);
    } else if (action === "steamgriddb-images") {
      const gameId = Number(body.gameId);
      if (!Number.isSafeInteger(gameId) || gameId <= 0) throw new ApiFailure(400, "Identifiant de jeu invalide.");
      const kind = typeof body.kind === "string" ? body.kind : "";
      data = await steamGridDbImages(gameId, kind);
    } else if (action === "igdb-test") {
      const { clientId, clientSecret } = credentials();
      await twitchAccessToken(clientId, clientSecret);
      data = { message: "Connexion IGDB réussie côté serveur." };
    } else {
      throw new ApiFailure(404, "Action API inconnue.");
    }
    json(res, 200, { ok: true, data });
  } catch (error) {
    if (error instanceof ApiFailure) {
      json(res, error.status, { ok: false, error: error.message });
      return;
    }
    json(res, 500, { ok: false, error: "Une erreur serveur est survenue pendant l’appel API." });
  }
}

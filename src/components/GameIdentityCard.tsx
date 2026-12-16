import { useState } from "react";
import { Search } from "lucide-react";
import type { Game, IgdbGameMetadata } from "../types";
import { api } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { useLocalPref } from "../lib/localPref";
import { IgdbGallery } from "./IgdbGallery";
import { DEFAULT_IDENTITIES, GAME_IDENTITY_KEY, identityFromIgdb, isIdentitySource, type GameIdentity } from "../lib/gameIdentity";

/** Lets the user pick the right IGDB entry (name + artwork) for Epic games the launcher could not describe. */
export function GameIdentityCard({ games }: { games: Game[] }) {
  const { pick } = useI18n();
  const [identities, setIdentities] = useLocalPref<Record<string, GameIdentity>>(GAME_IDENTITY_KEY, DEFAULT_IDENTITIES);
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<IgdbGameMetadata[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [galleryId, setGalleryId] = useState<string | null>(null);
  const epic = games.filter(isIdentitySource);
  if (epic.length === 0) return null;

  const startSearch = (game: Game) => {
    setOpenId(game.id);
    setQuery(game.name);
    setResults([]);
    setNotice(null);
  };

  const search = async () => {
    const text = query.trim();
    if (!text) return;
    setBusy(true);
    setNotice(null);
    try {
      const status = await api.getIgdbStatus();
      if (!status.configured) {
        setNotice(pick("Configure d'abord tes identifiants IGDB plus haut.", "Set up your IGDB credentials above first."));
        setResults([]);
        return;
      }
      const found = await api.searchIgdbGames(text);
      setResults(found);
      if (found.length === 0) setNotice(pick("Aucun résultat. Essaie un autre nom.", "No results. Try another name."));
    } catch (error) {
      setNotice(String(error));
    } finally {
      setBusy(false);
    }
  };

  const choose = (game: Game, result: IgdbGameMetadata) => {
    setIdentities({ ...identities, [game.id]: identityFromIgdb(result, true) });
    setOpenId(null);
  };

  const remove = (game: Game) => {
    const next = { ...identities };
    // Kept as "manual" so the automatic lookup does not put a match back by itself.
    next[game.id] = { manual: true };
    setIdentities(next);
  };

  return (
    <section className="rounded-3xl border border-white/[0.09] bg-white/[0.05] p-5 flex flex-col gap-4">
      <div>
        <div className="text-sm font-semibold text-white">{pick("Nom et images des jeux détectés (IGDB)", "Detected games: names and artwork (IGDB)")}</div>
        <p className="mt-1 text-xs leading-5 text-white/55">
          {pick(
            "Kami essaie de reconnaître seul chaque jeu sur IGDB quand la correspondance est évidente. Sinon, ou en cas d'erreur, associe-le ici à la main.",
            "Kami tries to recognise each game on IGDB by itself when the match is obvious. Otherwise, or if it is wrong, match it here by hand."
          )}
        </p>
      </div>
      <div className="flex flex-col gap-3">
        {epic.map((game) => {
          const identity = identities[game.id];
          const linked = !!identity?.igdbId;
          return (
            <div key={game.id} className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-3">
                {game.cover_url ? <img src={game.cover_url} alt="" className="h-12 w-9 rounded-md object-cover" /> : <div className="flex h-12 w-9 items-center justify-center rounded-md bg-white/10 text-sm text-white/60">{game.name.slice(0, 1)}</div>}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-white">{game.name}</div>
                  <div className="text-[11px] text-white/45">
                    {linked ? pick(identity?.manual ? "Associé à IGDB (à la main)" : "Reconnu sur IGDB", identity?.manual ? "Matched on IGDB (by hand)" : "Recognised on IGDB") : pick("Pas d'association IGDB", "Not matched on IGDB")}
                  </div>
                </div>
                <button type="button" onClick={() => (openId === game.id ? setOpenId(null) : startSearch(game))} className="h-9 rounded-full bg-white/10 px-4 text-xs text-white">
                  {pick("Associer à IGDB", "Match on IGDB")}
                </button>
                {linked && (
                  <button type="button" onClick={() => setGalleryId(galleryId === game.id ? null : game.id)} className="h-9 rounded-full bg-white/10 px-4 text-xs text-white">
                    {pick("Choisir les images", "Choose images")}
                  </button>
                )}
                {linked && (
                  <button type="button" onClick={() => remove(game)} className="h-9 rounded-full bg-white/[0.06] px-4 text-xs text-white/70">
                    {pick("Retirer", "Remove")}
                  </button>
                )}
              </div>
              {galleryId === game.id && identity?.igdbId && (
                <IgdbGallery igdbId={identity.igdbId} name={identity.name || game.name} identity={identity} onChange={(next) => setIdentities({ ...identities, [game.id]: next })} />
              )}
              {openId === game.id && (
                <div className="flex flex-col gap-2 rounded-2xl bg-black/20 p-3">
                  <div className="flex items-center gap-2">
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") void search(); }}
                      className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-black/20 px-3 text-sm text-white"
                      aria-label={pick("Nom du jeu", "Game name")}
                    />
                    <button type="button" onClick={() => void search()} disabled={busy} className="flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-4 text-xs text-white disabled:opacity-50">
                      <Search className="h-3.5 w-3.5" />{pick("Chercher", "Search")}
                    </button>
                  </div>
                  {notice && <div className="text-xs text-white/60">{notice}</div>}
                  <div className="flex flex-col gap-1.5">
                    {results.slice(0, 8).map((result) => (
                      <button key={result.id} type="button" onClick={() => choose(game, result)} className="flex items-center gap-3 rounded-xl bg-white/[0.05] p-2 text-left hover:bg-white/[0.1]">
                        {result.coverUrl ? <img src={result.coverUrl} alt="" className="h-12 w-9 rounded-md object-cover" /> : <div className="h-12 w-9 rounded-md bg-white/10" />}
                        <div className="min-w-0">
                          <div className="truncate text-sm text-white">{result.name}</div>
                          <div className="truncate text-[11px] text-white/45">
                            {[result.firstReleaseDate ? new Date(result.firstReleaseDate * 1000).getFullYear() : null, result.developers?.[0]].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { SgdbGame, SgdbImage } from "../types";
import { api } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { SearchNameLink } from "./SearchNameLink";
import type { PickerKind } from "./IgdbPicker";
import { SGDB_KEY_PAGE } from "./SgdbKeyCard";
import { SteamGridButton, type SteamGridTab } from "./SteamGridButton";

const TABS: Record<PickerKind, SteamGridTab> = { cover: "grids", hero: "heroes", logo: "logos", icon: "icons" };
const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The SteamGridDB gallery for one kind of picture (wallpaper, cover, logo, icon). It finds the game by its name,
 * shows the community pictures of that kind and calls `onPick` with the chosen address.
 */
export function SgdbPicker({
  gameId,
  gameName,
  kind,
  onPick,
  onClose,
  customized,
  onRename,
}: {
  gameId: string;
  gameName: string;
  kind: PickerKind;
  onPick: (url: string) => void | Promise<void>;
  onClose: () => void;
  /** True when the name searched is not the game's own name. */
  customized: boolean;
  onRename: (name: string | null) => void;
}) {
  const { pick } = useI18n();
  const [state, setState] = useState<"loading" | "unconfigured" | "error" | "empty" | "ready">("loading");
  const [error, setError] = useState("");
  const [candidates, setCandidates] = useState<SgdbGame[]>([]);
  const [game, setGame] = useState<SgdbGame | null>(null);
  const [images, setImages] = useState<SgdbImage[] | null>(null);  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);

  const copyImageUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      setCopyError(null);
    } catch (reason) {
      setCopyError(String(reason));
      setCopiedUrl(null);
    }
  };

  useEffect(() => {
    let active = true;
    setState("loading");
    setGame(null);
    void (async () => {
      try {
        const status = await api.getSgdbStatus();
        if (!active) return;
        if (!status.configured) {
          setState("unconfigured");
          return;
        }
        const results = await api.searchSgdbGames(gameName);
        if (!active) return;
        setCandidates(results);
        if (results.length === 0) {
          setState("empty");
          return;
        }
        setGame(results.find((result) => squash(result.name) === squash(gameName)) ?? (results.length === 1 ? results[0] : null));
        setState("ready");
      } catch (reason) {
        if (!active) return;
        setError(String(reason));
        setState("error");
      }
    })();
    return () => {
      active = false;
    };
  }, [gameName]);

  useEffect(() => {
    let active = true;
    setImages(null);
    if (!game) return;
    api.getSgdbImages(game.id, kind)
      .then((list) => { if (active) setImages(list); })
      .catch((reason) => { if (active) { setError(String(reason)); setState("error"); } });
    return () => {
      active = false;
    };
  }, [game, kind]);

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-black/25 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-white">{pick("Galerie SteamGridDB", "SteamGridDB gallery")}{game ? ` · ${game.name}` : ""}</div>
        <div className="flex items-center gap-2">
          <SteamGridButton gameId={gameId} gameName={gameName} tab={TABS[kind]} />
          <button type="button" onClick={onClose} className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-white hover:bg-white/15">
            {pick("Fermer", "Close")}
          </button>
        </div>
      </div>
      {state === "loading" && <div className="text-xs text-white/50">{pick("Chargement…", "Loading…")}</div>}
      {state === "unconfigured" && (
        <div className="flex flex-col gap-2 text-xs leading-5 text-amber-200">
          <div>{pick("SteamGridDB n'est pas configuré. Il faut une clé d'API gratuite, à coller dans Réglages > Jeux locaux, carte SteamGridDB.", "SteamGridDB is not set up. It needs a free API key, to paste in Settings > Local games, SteamGridDB card.")}</div>
          <button type="button" onClick={() => void openUrl(SGDB_KEY_PAGE)} className="w-fit rounded-full bg-white/10 px-3 py-1.5 text-[11px] text-white hover:bg-white/15">
            {pick("Obtenir ma clé d'API", "Get my API key")}
          </button>
        </div>
      )}
      {state === "error" && (
        <div className="text-xs leading-5 text-amber-200">
          {pick("Impossible d'obtenir les images de SteamGridDB. Vérifie ta clé d'API dans Réglages > Jeux locaux.", "Could not get the pictures from SteamGridDB. Check your API key in Settings > Local games.")}
          <div className="mt-1 break-words text-[10px] text-white/40">{error}</div>
        </div>
      )}
      {state === "empty" && <div className="text-xs text-white/50">{pick("SteamGridDB ne connaît pas ce jeu sous ce nom.", "SteamGridDB does not know this game under this name.")}</div>}
      {state === "ready" && !game && (
        <div className="flex flex-col gap-2">
          <div className="text-xs text-white/55">{pick("Quel jeu SteamGridDB est le bon ?", "Which SteamGridDB game is it?")}</div>
          <div className="flex flex-wrap gap-1.5">
            {candidates.map((candidate) => (
              <button key={candidate.id} type="button" onClick={() => setGame(candidate)} className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-white hover:bg-white/15">
                {candidate.name}{candidate.releaseYear ? ` (${candidate.releaseYear})` : ""}
              </button>
            ))}
          </div>
        </div>
      )}
      {state === "ready" && game && images === null && <div className="text-xs text-white/50">{pick("Chargement des images…", "Loading pictures…")}</div>}
      {state === "ready" && game && images !== null && images.length === 0 && (
        <div className="text-xs text-white/50">{pick("SteamGridDB n'a aucune image de ce type pour ce jeu.", "SteamGridDB has no picture of this type for this game.")}</div>
      )}
      {state === "ready" && game && images !== null && images.length > 0 && (
        <div className={`grid gap-2 ${kind === "cover" ? "grid-cols-3 sm:grid-cols-5" : kind === "icon" ? "grid-cols-4 sm:grid-cols-6" : "grid-cols-2 sm:grid-cols-3"}`}>
          {images.map((image) => (
            <div key={image.url} className="flex min-w-0 flex-col gap-1 rounded-xl border border-white/10 p-1.5">
              <button
                type="button"
                onClick={() => void onPick(image.url)}
                title={image.url}
                className="flex min-w-0 flex-col gap-1 text-left"
              >
                <div className={`flex w-full items-center justify-center overflow-hidden rounded-lg bg-zinc-800 ${kind === "cover" ? "aspect-[2/3]" : kind === "icon" ? "aspect-square" : kind === "logo" ? "aspect-[2/1]" : "aspect-video"}`}>
                  <img src={image.thumbUrl} alt="" loading="lazy" className={`h-full w-full ${kind === "cover" ? "object-cover" : "object-contain"} ${kind === "logo" ? "p-2" : ""}`} />
                </div>
                <span className="truncate text-[10px] text-white/55">
                  {image.width && image.height ? `${image.width}×${image.height}` : pick("Dimensions inconnues", "Unknown dimensions")}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void copyImageUrl(image.url)}
                className="w-full truncate rounded-md bg-white/[0.07] px-2 py-1 text-[10px] text-white/70 transition hover:bg-white/[0.14] hover:text-white"
                title={image.url}
              >
                {copiedUrl === image.url ? pick("URL copiée !", "URL copied!") : pick("Copier le lien", "Copy URL")}
              </button>
            </div>
          ))}
        </div>
      )}
      {copyError && <div className="break-words text-[10px] text-amber-200">{pick("Impossible de copier le lien :", "Could not copy URL:")} {copyError}</div>}
      <SearchNameLink searchName={gameName} customized={customized} onChange={onRename} />
    </div>
  );
}

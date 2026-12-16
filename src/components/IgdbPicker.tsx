import { useEffect, useState } from "react";
import type { IgdbGameMetadata, IgdbImageEntry } from "../types";
import { api } from "../lib/tauri";
import { useI18n, tr } from "../lib/i18n";
import { SearchNameLink } from "./SearchNameLink";

export type PickerKind = "hero" | "cover" | "logo" | "icon";

const KINDS: Record<PickerKind, string[]> = {
  hero: ["key_art", "artwork", "key_art_logo", "concept_art", "screenshot", "historical_artwork"],
  cover: ["cover", "alternative_cover", "square_cover", "localized_cover", "historical_cover"],
  logo: ["logo_color", "logo_white", "logo_black", "historical_logo"],
  icon: ["icon", "square_cover", "cover"],
};

const KIND_LABELS: Record<string, [string, string]> = {
  key_art: ["Key art sans logo", "Key art (no logo)"],
  key_art_logo: ["Key art avec logo", "Key art (with logo)"],
  artwork: ["Artwork", "Artwork"],
  concept_art: ["Concept art", "Concept art"],
  screenshot: ["Capture", "Screenshot"],
  historical_artwork: ["Ancien artwork", "Old artwork"],
  cover: ["Jaquette", "Cover"],
  alternative_cover: ["Jaquette alternative", "Alternative cover"],
  square_cover: ["Jaquette carrée", "Square cover"],
  localized_cover: ["Jaquette localisée", "Localized cover"],
  historical_cover: ["Ancienne jaquette", "Old cover"],
  logo_color: ["Logo couleur", "Logo (colour)"],
  logo_white: ["Logo blanc", "Logo (white)"],
  logo_black: ["Logo noir", "Logo (black)"],
  historical_logo: ["Ancien logo", "Old logo"],
  icon: ["Icône", "Icon"],
};

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The IGDB gallery for one kind of picture (wallpaper, cover, logo, icon). It finds the game on IGDB by its name
 * (or by the id already matched), shows the pictures of that kind and calls `onPick` with the chosen address.
 */
export function IgdbPicker({
  gameName,
  knownIgdbId,
  kind,
  onPick,
  onClose,
  customized,
  onRename,
}: {
  gameName: string;
  knownIgdbId?: number | null;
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
  const [candidates, setCandidates] = useState<IgdbGameMetadata[]>([]);
  const [game, setGame] = useState<IgdbGameMetadata | null>(null);

  useEffect(() => {
    let active = true;
    setState("loading");
    setGame(null);
    void (async () => {
      try {
        const status = await api.getIgdbStatus();
        if (!active) return;
        if (!status.configured) {
          setState("unconfigured");
          return;
        }
        const results = await api.searchIgdbGames(gameName);
        if (!active) return;
        setCandidates(results);
        if (results.length === 0) {
          setState("empty");
          return;
        }
        const exact = results.find((result) => result.id === knownIgdbId) ?? results.find((result) => squash(result.name) === squash(gameName));
        setGame(exact ?? null);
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
  }, [gameName, knownIgdbId]);

  const shown: IgdbImageEntry[] = (game?.images ?? [])
    .filter((image) => KINDS[kind].includes(image.kind))
    .sort((a, b) => KINDS[kind].indexOf(a.kind) - KINDS[kind].indexOf(b.kind));
  const credentialsHint = pick(
    "Renseigne (ou mets à jour) ton Client ID et ton Client Secret Twitch dans Réglages > Jeux locaux, carte IGDB.",
    "Enter (or update) your Twitch Client ID and Client Secret in Settings > Local games, IGDB card."
  );

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-black/25 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-white">{pick("Galerie IGDB", "IGDB gallery")}{game ? ` · ${game.name}` : ""}</div>
        <button type="button" onClick={onClose} className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-white hover:bg-white/15">
          {pick("Fermer", "Close")}
        </button>
      </div>
      {state === "loading" && <div className="text-xs text-white/50">{pick("Chargement…", "Loading…")}</div>}
      {state === "unconfigured" && (
        <div className="text-xs leading-5 text-amber-200">{pick("IGDB n'est pas configuré. ", "IGDB is not set up. ")}{credentialsHint}</div>
      )}
      {state === "error" && (
        <div className="text-xs leading-5 text-amber-200">
          {pick("Impossible de joindre IGDB. ", "Could not reach IGDB. ")}{credentialsHint}
          <div className="mt-1 break-words text-[10px] text-white/40">{error}</div>
        </div>
      )}
      {state === "empty" && <div className="text-xs text-white/50">{pick("IGDB ne connaît pas ce jeu sous ce nom.", "IGDB does not know this game under this name.")}</div>}
      {state === "ready" && !game && (
        <div className="flex flex-col gap-2">
          <div className="text-xs text-white/55">{pick("Quel jeu IGDB est le bon ?", "Which IGDB game is it?")}</div>
          <div className="flex flex-wrap gap-1.5">
            {candidates.slice(0, 8).map((candidate) => (
              <button key={candidate.id} type="button" onClick={() => setGame(candidate)} className="rounded-full bg-white/10 px-3 py-1.5 text-xs text-white hover:bg-white/15">
                {candidate.name}{candidate.firstReleaseDate ? ` (${new Date(candidate.firstReleaseDate * 1000).getFullYear()})` : ""}
              </button>
            ))}
          </div>
        </div>
      )}
      {state === "ready" && game && shown.length === 0 && (
        <div className="text-xs text-white/50">{pick("IGDB n'a aucune image de ce type pour ce jeu.", "IGDB has no image of this type for this game.")}</div>
      )}
      {state === "ready" && game && shown.length > 0 && (
        <div className={`grid gap-2 ${kind === "cover" ? "grid-cols-3 sm:grid-cols-5" : kind === "icon" ? "grid-cols-4 sm:grid-cols-6" : "grid-cols-2 sm:grid-cols-3"}`}>
          {shown.map((image) => {
            const label = image.label ? `${tr(KIND_LABELS[image.kind]?.[0] ?? image.kind)} · ${image.label}` : tr(KIND_LABELS[image.kind]?.[0] ?? image.kind);
            return (
              <button key={image.url} type="button" onClick={() => void onPick(image.url)} title={label} className="flex flex-col gap-1 rounded-xl border border-white/10 p-1.5 text-left transition hover:border-white/40">
                <div className={`flex w-full items-center justify-center overflow-hidden rounded-lg bg-zinc-800 ${kind === "cover" ? "aspect-[3/4]" : kind === "icon" ? "aspect-square" : kind === "logo" ? "aspect-[2/1]" : "aspect-video"}`}>
                  <img src={image.thumbUrl} alt="" loading="lazy" className={`h-full w-full object-contain ${kind === "logo" ? "p-2" : ""}`} />
                </div>
                <span className="truncate text-[10px] text-white/55">{label}{image.width && image.height ? ` · ${image.width}×${image.height}` : ""}</span>
              </button>
            );
          })}
        </div>
      )}
      <SearchNameLink searchName={gameName} customized={customized} onChange={onRename} />
    </div>
  );
}

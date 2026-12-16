import { useEffect, useState } from "react";
import type { IgdbImageEntry } from "../types";
import { api } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { IDENTITY_VERSION, type GameIdentity } from "../lib/gameIdentity";

type Tab = "hero" | "cover" | "logo";

const KINDS: Record<Tab, string[]> = {
  hero: ["key_art", "artwork", "key_art_logo", "concept_art", "screenshot", "historical_artwork"],
  cover: ["cover", "alternative_cover", "square_cover", "localized_cover", "historical_cover"],
  logo: ["logo_color", "logo_white", "logo_black", "historical_logo"],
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
};

/** Every picture IGDB has for a matched game: click one to use it as background, cover or logo. */
export function IgdbGallery({ igdbId, name, identity, onChange }: { igdbId: number; name: string; identity: GameIdentity; onChange: (next: GameIdentity) => void }) {
  const { pick } = useI18n();
  const [tab, setTab] = useState<Tab>("hero");
  const [images, setImages] = useState<IgdbImageEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setImages(null);
    setError(null);
    void api
      .searchIgdbGames(name)
      .then((results) => {
        if (!active) return;
        const game = results.find((result) => result.id === igdbId);
        setImages(game?.images ?? []);
        if (!game) setError(pick("Ce jeu n'est pas ressorti de la recherche IGDB.", "This game did not come back from the IGDB search."));
      })
      .catch((reason) => {
        if (active) setError(String(reason));
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [igdbId, name]);

  const shown = (images ?? []).filter((image) => KINDS[tab].includes(image.kind)).sort((a, b) => KINDS[tab].indexOf(a.kind) - KINDS[tab].indexOf(b.kind));
  const current = tab === "hero" ? identity.hero : tab === "cover" ? identity.cover : identity.logo;
  const choose = (image: IgdbImageEntry) => onChange({ ...identity, [tab]: image.url, manual: true, v: IDENTITY_VERSION });
  const tabs: [Tab, string][] = [
    ["hero", pick("Fonds d'écran", "Wallpapers")],
    ["cover", pick("Jaquettes", "Covers")],
    ["logo", pick("Logos", "Logos")],
  ];

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-black/20 p-3">
      <div className="flex flex-wrap gap-1.5">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" onClick={() => setTab(id)} className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${tab === id ? "bg-white text-zinc-950" : "bg-white/10 text-white/75 hover:bg-white/15"}`}>
            {label}
          </button>
        ))}
      </div>
      {images === null && !error && <div className="text-xs text-white/50">{pick("Chargement des images…", "Loading images…")}</div>}
      {error && <div className="text-xs text-amber-300">{error}</div>}
      {images !== null && shown.length === 0 && !error && <div className="text-xs text-white/50">{pick("IGDB n'a aucune image de ce type pour ce jeu.", "IGDB has no image of this type for this game.")}</div>}
      <div className={`grid gap-2 ${tab === "cover" ? "grid-cols-3 sm:grid-cols-5" : tab === "logo" ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2 sm:grid-cols-3"}`}>
        {shown.map((image) => {
          const label = image.label ? `${KIND_LABELS[image.kind]?.[0] ?? image.kind} · ${image.label}` : KIND_LABELS[image.kind]?.[0] ?? image.kind;
          const selected = current === image.url;
          return (
            <button key={image.url} type="button" onClick={() => choose(image)} title={label} className={`flex flex-col gap-1 rounded-xl border p-1.5 text-left transition ${selected ? "border-white/80 bg-white/10" : "border-white/10 hover:border-white/30"}`}>
              <div className={`flex w-full items-center justify-center overflow-hidden rounded-lg bg-zinc-800 ${tab === "cover" ? "aspect-[3/4]" : tab === "logo" ? "aspect-[2/1]" : "aspect-video"}`}>
                <img src={image.thumbUrl} alt="" loading="lazy" className={`h-full w-full ${tab === "logo" ? "object-contain p-2" : "object-cover"}`} />
              </div>
              <span className="truncate text-[10px] text-white/55">{label}{image.width && image.height ? ` · ${image.width}×${image.height}` : ""}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

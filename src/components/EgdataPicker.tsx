import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { EgdataImage } from "../types";
import { api } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { EGDATA_KEY_PAGE } from "./EgdataKeyCard";
import type { PickerKind } from "./IgdbPicker";

/** Few games have a real icon: their posters, cropped to a circle, are offered too. */
const CATEGORIES: Record<PickerKind, EgdataImage["category"][]> = { hero: ["hero"], cover: ["cover"], logo: ["logo"], icon: ["icon", "cover"] };

/**
 * The EGData gallery (official Epic Games Store pictures) for one kind of picture. The game is found by its Epic id,
 * so there is no name to search. Calls `onPick` with the chosen address.
 */
export function EgdataPicker({
  launchId,
  gameName,
  kind,
  version,
  onPick,
  onClose,
}: {
  launchId: string;
  gameName: string;
  kind: PickerKind;
  /** Changes when the stored information was updated: the pictures are read again. */
  version: number;
  onPick: (url: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const { pick } = useI18n();
  const [state, setState] = useState<"loading" | "unconfigured" | "error" | "ready">("loading");
  const [error, setError] = useState("");
  const [images, setImages] = useState<EgdataImage[]>([]);

  useEffect(() => {
    let active = true;
    setState("loading");
    void (async () => {
      try {
        const found = (await api.getEpicMetadata(launchId, gameName)).images;
        const configured = found.length > 0 || (await api.getEgdataStatus()).configured;
        if (!active) return;
        setImages(found);
        setState(configured ? "ready" : "unconfigured");
      } catch (reason) {
        if (!active) return;
        setError(String(reason));
        setState("error");
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchId, version]);

  const shown = images
    .filter((image) => CATEGORIES[kind].includes(image.category))
    .sort((a, b) => CATEGORIES[kind].indexOf(a.category) - CATEGORIES[kind].indexOf(b.category));

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-black/25 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-white">{pick("Galerie EGData", "EGData gallery")} · {gameName}</div>
        <button type="button" onClick={onClose} className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-white hover:bg-white/15">
          {pick("Fermer", "Close")}
        </button>
      </div>
      {state === "loading" && <div className="text-xs text-white/50">{pick("Chargement…", "Loading…")}</div>}
      {state === "unconfigured" && (
        <div className="flex flex-col gap-2 text-xs leading-5 text-amber-200">
          <div>{pick("EGData n'est pas configuré. Il faut une clé d'API gratuite, à coller dans Réglages > Jeux locaux, carte EGData.", "EGData is not set up. It needs a free API key, to paste in Settings > Local games, EGData card.")}</div>
          <button type="button" onClick={() => void openUrl(EGDATA_KEY_PAGE)} className="w-fit rounded-full bg-white/10 px-3 py-1.5 text-[11px] text-white hover:bg-white/15">
            {pick("Obtenir ma clé d'API", "Get my API key")}
          </button>
        </div>
      )}
      {state === "error" && (
        <div className="text-xs leading-5 text-amber-200">
          {pick("Impossible d'obtenir les images d'EGData.", "Could not get the pictures from EGData.")}
          <div className="mt-1 break-words text-[10px] text-white/40">{error}</div>
        </div>
      )}
      {state === "ready" && shown.length === 0 && (
        <div className="text-xs text-white/50">{pick("EGData n'a aucune image de ce type pour ce jeu.", "EGData has no picture of this type for this game.")}</div>
      )}
      {state === "ready" && shown.length > 0 && (
        <div className={`grid gap-2 ${kind === "cover" ? "grid-cols-3 sm:grid-cols-5" : kind === "icon" ? "grid-cols-4 sm:grid-cols-6" : "grid-cols-2 sm:grid-cols-3"}`}>
          {shown.map((image) => {
            const size = image.width && image.height ? `${image.width}×${image.height}` : "";
            return (
              <button key={image.url} type="button" onClick={() => void onPick(image.url)} title={size || undefined} className="flex flex-col gap-1 rounded-xl border border-white/10 p-1.5 text-left transition hover:border-white/40">
                <div className={`flex w-full items-center justify-center overflow-hidden rounded-lg bg-zinc-800 ${kind === "cover" ? "aspect-[3/4]" : kind === "icon" ? "aspect-square" : kind === "logo" ? "aspect-[2/1]" : "aspect-video"}`}>
                  <img src={image.url} alt="" loading="lazy" className={`h-full w-full ${kind === "icon" ? "object-cover" : "object-contain"} ${kind === "logo" ? "p-2" : ""}`} />
                </div>
                {size && <span className="truncate text-[10px] text-white/55">{size}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

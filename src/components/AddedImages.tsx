import { useState } from "react";
import { Check, ChevronDown, X } from "lucide-react";
import { resolveImageSrc } from "../lib/tauri";
import { useI18n } from "../lib/i18n";

export type AddedImagesShape = "hero" | "cover" | "logo" | "icon";

const TILE: Record<AddedImagesShape, string> = {
  hero: "aspect-video w-32",
  cover: "aspect-[2/3] w-20",
  logo: "aspect-[2/1] w-32",
  icon: "aspect-square w-16 rounded-full",
};

/** Foldable list of the pictures the user added himself (local file, link, gallery). Each one can be removed with the cross. */
export function AddedImages({
  items,
  shape,
  isSelected,
  onSelect,
  onRemove,
}: {
  items: string[];
  shape: AddedImagesShape;
  isSelected: (url: string) => boolean;
  onSelect: (url: string) => void;
  onRemove: (url: string) => void;
}) {
  const { pick } = useI18n();
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white/80 transition hover:bg-white/[0.12] hover:text-white"
      >
        <span>{pick(`Mes ajouts (${items.length})`, `My additions (${items.length})`)}</span>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="gl-unfold flex flex-wrap gap-3">
          {items.map((url) => {
            const selected = isSelected(url);
            return (
              <div key={url} className={`group relative overflow-hidden rounded-lg bg-zinc-900 ${TILE[shape]} ${selected ? "ring-2 ring-white" : ""}`}>
                <button type="button" onClick={() => onSelect(url)} className="block h-full w-full">
                  <img
                    src={resolveImageSrc(url)}
                    alt=""
                    loading="lazy"
                    className={`h-full w-full ${shape === "logo" ? "object-contain p-1.5" : shape === "cover" ? "object-contain" : "object-cover"}`}
                  />
                </button>
                {selected && (
                  <span className="pointer-events-none absolute bottom-1 left-1 flex h-5 w-5 items-center justify-center rounded-full bg-white text-zinc-950 shadow">
                    <Check className="h-3 w-3" />
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onRemove(url)}
                  title={pick("Supprimer cette image", "Remove this image")}
                  aria-label={pick("Supprimer cette image", "Remove this image")}
                  className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition hover:bg-rose-500 group-hover:opacity-100 focus:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

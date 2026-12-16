import { useRef } from "react";
import { RotateCcw } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { DEFAULT_CROP, cropStyle, isDefaultCrop, type HeroCrop } from "../lib/heroCrop";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Small editor to slide and zoom a wallpaper: drag the picture, use the slider to zoom. */
export function HeroCropper({
  src,
  crop,
  onChange,
  onClose,
}: {
  src: string;
  crop: HeroCrop;
  onChange: (crop: HeroCrop) => void;
  onClose: () => void;
}) {
  const { pick } = useI18n();
  const frameRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ px: number; py: number; crop: HeroCrop } | null>(null);

  const move = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    const frame = frameRef.current;
    if (!drag || !frame) return;
    const rect = frame.getBoundingClientRect();
    // Dragging the picture to the right shows what is on its left, so the kept point moves the other way.
    onChange({
      ...drag.crop,
      x: clamp(drag.crop.x - ((event.clientX - drag.px) / rect.width) * 100 / drag.crop.zoom, 0, 100),
      y: clamp(drag.crop.y - ((event.clientY - drag.py) / rect.height) * 100 / drag.crop.zoom, 0, 100),
    });
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-black/25 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-white">{pick("Recadrer le fond d'écran", "Frame the wallpaper")}</div>
        <button type="button" onClick={onClose} className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-white hover:bg-white/15">
          {pick("Fermer", "Close")}
        </button>
      </div>
      <div
        ref={frameRef}
        onPointerDown={(event) => {
          // The page behind switches game when it is dragged sideways: this drag is only for the picture.
          event.stopPropagation();
          event.currentTarget.setPointerCapture(event.pointerId);
          dragRef.current = { px: event.clientX, py: event.clientY, crop };
        }}
        onPointerMove={move}
        onPointerUp={() => { dragRef.current = null; }}
        onPointerCancel={() => { dragRef.current = null; }}
        className="relative aspect-video w-full max-w-xl cursor-grab select-none overflow-hidden rounded-xl bg-zinc-900 active:cursor-grabbing"
      >
        <img
          src={src}
          alt=""
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
          style={{ ...cropStyle(crop), transform: `scale(${crop.zoom})` }}
        />
      </div>
      <div className="flex max-w-xl flex-wrap items-center gap-3">
        <span className="text-[11px] text-white/55">{pick("Zoom", "Zoom")}</span>
        <input
          type="range"
          min={1}
          max={3}
          step={0.01}
          value={crop.zoom}
          onChange={(event) => onChange({ ...crop, zoom: Number(event.target.value) })}
          className="min-w-[8rem] flex-1 accent-white"
        />
        <button
          type="button"
          disabled={isDefaultCrop(crop)}
          onClick={() => onChange(DEFAULT_CROP)}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white/75 transition hover:bg-white/[0.12] hover:text-white disabled:opacity-40"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{pick("Recentrer", "Reset")}</span>
        </button>
      </div>
      <p className="text-[10px] leading-relaxed text-white/35">
        {pick(
          "Glisse l'image pour la décaler. Selon la forme de ta fenêtre, le fond peut montrer un peu plus ou un peu moins de chaque côté.",
          "Drag the picture to move it. Depending on your window's shape, the wallpaper may show a bit more or less on each side."
        )}
      </p>
    </div>
  );
}

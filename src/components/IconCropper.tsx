import { useRef } from "react";
import { RotateCcw } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { ICON_IMG_CLASS, ICON_ZOOM_MAX, ICON_ZOOM_MIN, iconImgStyle, useIconStyle } from "../lib/iconStyle";

/** Frames a game's round icon like the wallpaper editor: drag the picture to slide it, use the slider to zoom. */
export function IconCropper({ gameId, src, onClose }: { gameId: string; src: string; onClose: () => void }) {
  const { pick } = useI18n();
  const style = useIconStyle();
  const frameRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const zoom = style.zoom(gameId);
  const x = style.x(gameId);
  const y = style.y(gameId);

  const move = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    const frame = frameRef.current;
    if (!drag || !frame) return;
    const rect = frame.getBoundingClientRect();
    // Dragging the picture to the right shows what is on its left, so the kept point moves the other way.
    style.setPos(
      gameId,
      drag.x - ((event.clientX - drag.px) / rect.width) * 100 / zoom,
      drag.y - ((event.clientY - drag.py) / rect.height) * 100 / zoom,
    );
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-black/25 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-white">{pick("Recadrer l'icône", "Frame the icon", "Recortar el icono", "Symbol zuschneiden", "Kadruj ikonę")}</div>
        <button type="button" onClick={onClose} className="rounded-full bg-white/10 px-3 py-1 text-[11px] text-white hover:bg-white/15">
          {pick("Fermer", "Close", "Cerrar", "Schließen", "Zamknij")}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <div
          ref={frameRef}
          onPointerDown={(event) => {
            event.stopPropagation();
            event.currentTarget.setPointerCapture(event.pointerId);
            dragRef.current = { px: event.clientX, py: event.clientY, x, y };
          }}
          onPointerMove={move}
          onPointerUp={() => { dragRef.current = null; }}
          onPointerCancel={() => { dragRef.current = null; }}
          className="relative h-44 w-44 shrink-0 cursor-grab touch-none select-none overflow-hidden rounded-full bg-white/[0.06] active:cursor-grabbing"
          style={style.bg(gameId) ? { backgroundColor: style.bg(gameId) } : undefined}
        >
          <img src={src} alt="" draggable={false} className={`absolute inset-0 ${ICON_IMG_CLASS}`} style={iconImgStyle(zoom, x, y)} />
        </div>
        <div className="flex min-w-[10rem] flex-1 flex-col gap-3">
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-white/55">{pick("Zoom", "Zoom", "Zoom", "Zoom", "Powiększenie")}</span>
            <input
              type="range"
              min={ICON_ZOOM_MIN}
              max={ICON_ZOOM_MAX}
              step={0.01}
              value={zoom}
              onChange={(event) => style.setZoom(gameId, Number(event.target.value))}
              className="min-w-[6rem] flex-1 accent-white"
            />
            <span className="w-10 text-right text-[11px] tabular-nums text-white/50">{Math.round(zoom * 100)}%</span>
          </div>
          <button
            type="button"
            onClick={() => style.resetFrame(gameId)}
            disabled={zoom === 1 && x === 50 && y === 50}
            className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-white/75 transition hover:bg-white/[0.12] hover:text-white disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{pick("Recentrer", "Reset", "Recentrar", "Zurücksetzen", "Wyśrodkuj")}</span>
          </button>
          <p className="text-[10px] leading-relaxed text-white/35">
            {pick("Glisse l'image pour la décaler, utilise le curseur pour zoomer ou dézoomer.", "Drag the picture to move it, use the slider to zoom in or out.", "Arrastra la imagen para moverla y usa el control para acercar o alejar.", "Ziehe das Bild zum Verschieben, mit dem Regler zoomst du.", "Przeciągnij obraz, aby go przesunąć, suwakiem zmieniasz powiększenie.")}
          </p>
        </div>
      </div>
    </div>
  );
}

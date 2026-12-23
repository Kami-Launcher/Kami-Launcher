import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { GripHorizontal, MoveDiagonal2 } from "lucide-react";
import { api } from "../lib/tauri";

const MIN_SCALE = 0.5;
const MAX_SCALE = 2;

function clampScale(value: number) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
}

export function FpsOverlayDragHandle() {
  const latestPositionRef = useRef<{ x: number; y: number } | null>(null);
  const moveQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const currentWindow = getCurrentWindow();
    let disposed = false;
    let unlistenMoved: (() => void) | null = null;
    let saveTimer: number | null = null;

    const persistPosition = () => {
      const latest = latestPositionRef.current;
      if (!latest) return;
      moveQueueRef.current = moveQueueRef.current
        .catch(() => undefined)
        .then(() => api.moveFpsStatsOverlayFromDragHandle(latest.x, latest.y))
        .then(() => api.saveFpsStatsOverlayPosition())
        .catch(() => undefined);
    };

    void currentWindow.onMoved(({ payload }) => {
      latestPositionRef.current = { x: payload.x, y: payload.y };
      const { x, y } = latestPositionRef.current;
      moveQueueRef.current = moveQueueRef.current
        .catch(() => undefined)
        .then(() => api.moveFpsStatsOverlayFromDragHandle(x, y));
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(persistPosition, 500);
    }).then((unlisten) => {
      if (disposed) unlisten();
      else unlistenMoved = unlisten;
    }).catch(() => undefined);

    const finishDrag = () => {
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = null;
      persistPosition();
    };

    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);
    window.addEventListener("blur", finishDrag);

    return () => {
      disposed = true;
      unlistenMoved?.();
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointercancel", finishDrag);
      window.removeEventListener("blur", finishDrag);
    };
  }, []);

  const startDragging = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    void getCurrentWindow().startDragging().catch(() => undefined);
  };

  return (
    <div className="flex h-full w-full items-center justify-center bg-transparent p-0.5">
      <button
        type="button"
        aria-label="Déplacer l’overlay FPS"
        title="Maintenir et déplacer l’overlay"
        onPointerDown={startDragging}
        className="flex h-full w-full cursor-move items-center justify-center rounded-md border border-white/20 bg-zinc-950/85 text-white/85 shadow-lg backdrop-blur-md transition hover:border-white/40 hover:bg-zinc-900/95 active:cursor-grabbing"
      >
        <GripHorizontal className="h-4 w-4" strokeWidth={2.2} />
      </button>
    </div>
  );
}

type ResizeSession = {
  overlayX: number;
  overlayY: number;
  baseWidth: number;
  baseHeight: number;
  handleWidth: number;
  handleHeight: number;
  scale: number;
};

export function FpsOverlayResizeHandle() {
  const sessionRef = useRef<ResizeSession | null>(null);
  const scaleSaveQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const currentWindow = getCurrentWindow();
    let disposed = false;
    let unlistenMoved: (() => void) | null = null;
    let saveTimer: number | null = null;

    const persistScale = () => {
      const session = sessionRef.current;
      if (!session) return;
      const scale = session.scale;
      scaleSaveQueueRef.current = scaleSaveQueueRef.current
        .catch(() => undefined)
        .then(() => api.saveFpsOverlayScale(scale))
        .catch(() => undefined);
    };

    void currentWindow.onMoved(({ payload }) => {
      const session = sessionRef.current;
      if (!session) return;

      const targetWidth = payload.x + session.handleWidth - session.overlayX;
      const targetHeight = payload.y + session.handleHeight - session.overlayY;
      if (targetWidth <= 0 || targetHeight <= 0 || session.baseWidth <= 0 || session.baseHeight <= 0) return;

      // A single factor is applied to both axes: the corner grip scales the
      // complete overlay proportionally instead of stretching one dimension.
      const scaleX = targetWidth / session.baseWidth;
      const scaleY = targetHeight / session.baseHeight;
      const nextScale = clampScale(Math.sqrt(scaleX * scaleY));
      if (Math.abs(nextScale - session.scale) < 0.008) return;

      session.scale = nextScale;
      scaleSaveQueueRef.current = scaleSaveQueueRef.current
        .catch(() => undefined)
        .then(() => api.previewFpsOverlayScale(nextScale));
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(persistScale, 600);
    }).then((unlisten) => {
      if (disposed) unlisten();
      else unlistenMoved = unlisten;
    }).catch(() => undefined);

    const finishResize = () => {
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = null;
      const session = sessionRef.current;
      if (!session) return;
      sessionRef.current = null;
      const scale = session.scale;
      scaleSaveQueueRef.current = scaleSaveQueueRef.current
        .catch(() => undefined)
        .then(() => api.saveFpsOverlayScale(scale))
        .catch(() => undefined);
    };

    window.addEventListener("pointerup", finishResize);
    window.addEventListener("pointercancel", finishResize);
    window.addEventListener("blur", finishResize);

    return () => {
      disposed = true;
      unlistenMoved?.();
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("pointercancel", finishResize);
      window.removeEventListener("blur", finishResize);
    };
  }, []);

  const startResizing = async (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();

    try {
      // Start the native drag immediately from the pointer gesture while the
      // overlay's geometry is fetched in parallel.
      const dragPromise = getCurrentWindow().startDragging();
      const geometry = await api.getFpsStatsOverlayGeometry();
      sessionRef.current = {
        overlayX: geometry.overlay_x,
        overlayY: geometry.overlay_y,
        baseWidth: geometry.base_width_px,
        baseHeight: geometry.base_height_px,
        handleWidth: geometry.resize_handle_width_px,
        handleHeight: geometry.resize_handle_height_px,
        scale: clampScale(geometry.scale),
      };
      await dragPromise;
    } catch {
      sessionRef.current = null;
    }
  };

  return (
    <div className="flex h-full w-full items-center justify-center bg-transparent p-0.5">
      <button
        type="button"
        aria-label="Redimensionner l’overlay FPS"
        title="Maintenir et glisser en diagonale pour changer l’échelle"
        onPointerDown={(event) => void startResizing(event)}
        className="flex h-full w-full cursor-nwse-resize items-center justify-center rounded-tl-md border border-white/20 bg-zinc-950/85 text-white/80 shadow-lg backdrop-blur-md transition hover:border-white/40 hover:bg-zinc-900/95 active:cursor-nwse-resize"
      >
        <MoveDiagonal2 className="h-3.5 w-3.5" strokeWidth={2.2} />
      </button>
    </div>
  );
}

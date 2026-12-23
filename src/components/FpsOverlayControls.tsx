import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { GripHorizontal, MoveDiagonal } from "lucide-react";
import { api } from "../lib/tauri";
import { activeAppearanceProfileId, restoreAppearanceProfile } from "../lib/appearanceProfile";

const MIN_SCALE = 0.5;
const MAX_SCALE = 2;

function clampScale(value: number) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
}

function useOverlayControlTheme() {
  useEffect(() => {
    restoreAppearanceProfile();
    let currentThemeId = activeAppearanceProfileId();

    const refreshTheme = () => {
      currentThemeId = activeAppearanceProfileId();
      restoreAppearanceProfile();
    };
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === "game-launcher.appearance-active.v1" ||
        event.key === "game-launcher.appearance-profiles.v1"
      ) {
        refreshTheme();
      }
    };

    window.addEventListener("storage", onStorage);
    const interval = window.setInterval(() => {
      const nextThemeId = activeAppearanceProfileId();
      if (nextThemeId !== currentThemeId) refreshTheme();
    }, 1000);

    return () => {
      window.removeEventListener("storage", onStorage);
      window.clearInterval(interval);
    };
  }, []);
}

export function FpsOverlayDragHandle() {
  useOverlayControlTheme();
  const latestPositionRef = useRef<{ x: number; y: number } | null>(null);
  const dragStartedRef = useRef(false);
  const moveQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const currentWindow = getCurrentWindow();
    let disposed = false;
    let unlistenMoved: (() => void) | null = null;
    let moveFrame = 0;
    let pendingPosition: { x: number; y: number } | null = null;
    let dragActive = false;

    const enqueuePosition = (position: { x: number; y: number }) => {
      moveQueueRef.current = moveQueueRef.current
        .catch(() => undefined)
        .then(() => api.moveFpsStatsOverlayFromDragHandle(position.x, position.y));
    };

    const flushPendingPosition = () => {
      if (moveFrame) {
        window.cancelAnimationFrame(moveFrame);
        moveFrame = 0;
      }
      const position = pendingPosition;
      pendingPosition = null;
      if (position) enqueuePosition(position);
    };

    const persistPosition = () => {
      if (!dragActive && !dragStartedRef.current) return;
      dragActive = false;
      dragStartedRef.current = false;
      flushPendingPosition();
      // Persist only after the last native move has reached the main overlay.
      moveQueueRef.current = moveQueueRef.current
        .catch(() => undefined)
        .then(() => api.saveFpsStatsOverlayPosition())
        .catch(() => undefined);
    };

    void currentWindow.onMoved(({ payload }) => {
      dragActive = true;
      latestPositionRef.current = { x: payload.x, y: payload.y };
      pendingPosition = latestPositionRef.current;

      // Native move notifications can arrive faster than the UI thread can
      // update the overlay. Coalesce them to one position update per frame.
      if (!moveFrame) {
        moveFrame = window.requestAnimationFrame(() => {
          moveFrame = 0;
          flushPendingPosition();
        });
      }
    }).then((unlisten) => {
      if (disposed) unlisten();
      else unlistenMoved = unlisten;
    }).catch(() => undefined);

    window.addEventListener("pointerup", persistPosition);
    window.addEventListener("pointercancel", persistPosition);
    window.addEventListener("blur", persistPosition);

    return () => {
      disposed = true;
      unlistenMoved?.();
      if (moveFrame) window.cancelAnimationFrame(moveFrame);
      window.removeEventListener("pointerup", persistPosition);
      window.removeEventListener("pointercancel", persistPosition);
      window.removeEventListener("blur", persistPosition);
    };
  }, []);

  const startDragging = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    // Mark the handle as gesture-owned before native movement starts, so
    // background z-order maintenance cannot interrupt the drag on game focus.
    dragStartedRef.current = true;
    void api.beginFpsStatsOverlayDrag().catch(() => undefined);
    void getCurrentWindow().startDragging().catch(() => {
      dragStartedRef.current = false;
      void api.saveFpsStatsOverlayPosition().catch(() => undefined);
    });
  };

  return (
    <div className="flex h-full w-full items-center justify-center bg-transparent p-0.5">
      <button
        type="button"
        aria-label="Déplacer l’overlay FPS"
        title="Maintenir et déplacer l’overlay"
        onPointerDown={startDragging}
        className="flex h-5 w-5 cursor-move items-center justify-center rounded-full border backdrop-blur-md transition duration-150 hover:scale-105 hover:brightness-125 active:scale-95 active:cursor-grabbing"
        style={{
          backgroundColor: "color-mix(in srgb, var(--gl-glass-solid, #080b12) 86%, transparent)",
          borderColor: "color-mix(in srgb, var(--gl-accent, #ffffff) 38%, var(--gl-border, rgba(255,255,255,0.12)))",
          color: "var(--gl-text-primary, #ffffff)",
          boxShadow: "0 2px 8px color-mix(in srgb, var(--gl-accent, #ffffff) 18%, transparent)",
        }}
      >
        <GripHorizontal className="h-3 w-3" strokeWidth={2.4} />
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
  useOverlayControlTheme();
  const sessionRef = useRef<ResizeSession | null>(null);
  const pendingPositionRef = useRef<{ x: number; y: number } | null>(null);
  const applyPositionRef = useRef<(position: { x: number; y: number }) => void>(() => undefined);
  const resizeStartingRef = useRef(false);
  const scaleSaveQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const currentWindow = getCurrentWindow();
    let disposed = false;
    let unlistenMoved: (() => void) | null = null;

    applyPositionRef.current = (position) => {
      const session = sessionRef.current;
      if (!session) {
        // Only buffer native movement after the user has grabbed the corner.
        // Programmatic corner alignment while the overlay moves must be ignored.
        if (resizeStartingRef.current) pendingPositionRef.current = position;
        return;
      }

      const targetWidth = position.x + session.handleWidth - session.overlayX;
      const targetHeight = position.y + session.handleHeight - session.overlayY;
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
    };

    void currentWindow.onMoved(({ payload }) => {
      applyPositionRef.current({ x: payload.x, y: payload.y });
    }).then((unlisten) => {
      if (disposed) unlisten();
      else unlistenMoved = unlisten;
    }).catch(() => undefined);

    const finishResize = () => {
      const session = sessionRef.current;
      if (!session) return;
      sessionRef.current = null;
      resizeStartingRef.current = false;
      pendingPositionRef.current = null;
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
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("pointercancel", finishResize);
      window.removeEventListener("blur", finishResize);
    };
  }, []);

  const startResizing = async (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();

    try {
      // Ignore stale position notifications from automatic corner alignment.
      resizeStartingRef.current = true;
      pendingPositionRef.current = null;

      // Start the native drag inside the original pointer gesture. Buffer only
      // early user movement until the initial overlay geometry is available.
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
      resizeStartingRef.current = false;
      const pendingPosition = pendingPositionRef.current;
      pendingPositionRef.current = null;
      if (pendingPosition) applyPositionRef.current(pendingPosition);
      await dragPromise;
    } catch {
      sessionRef.current = null;
      resizeStartingRef.current = false;
      pendingPositionRef.current = null;
    }
  };

  return (
    <div className="flex h-full w-full items-center justify-center bg-transparent p-0.5">
      <button
        type="button"
        aria-label="Redimensionner l’overlay FPS"
        title="Maintenir et glisser en diagonale pour changer l’échelle"
        onPointerDown={(event) => void startResizing(event)}
        className="flex h-[18px] w-[18px] cursor-nwse-resize items-center justify-center rounded-full border backdrop-blur-md transition duration-150 hover:scale-105 hover:brightness-125 active:scale-95"
        style={{
          backgroundColor: "color-mix(in srgb, var(--gl-glass-solid, #080b12) 86%, transparent)",
          borderColor: "color-mix(in srgb, var(--gl-accent, #ffffff) 38%, var(--gl-border, rgba(255,255,255,0.12)))",
          color: "var(--gl-text-primary, #ffffff)",
          boxShadow: "0 2px 8px color-mix(in srgb, var(--gl-accent, #ffffff) 18%, transparent)",
        }}
      >
        <MoveDiagonal className="h-2.5 w-2.5" strokeWidth={2.4} />
      </button>
    </div>
  );
}

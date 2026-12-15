import { useEffect, useState } from "react";
import { useI18n } from "../lib/i18n";
import type { Game } from "../types";

interface GameContextMenuProps {
  scope: "library" | "activity";
  hiddenIds: string[];
  statsExcludedIds: string[];
  onSetGameVisibility: (game: { id: string; name: string }, hideLibrary: boolean, hideStats: boolean) => void;
  games: Game[];
  favoriteIds: string[];
  trayPinnedIds: string[];
  onToggleTrayPin: (game: Game) => void;
  onCustomizeRpc: (game: Game) => void;
}

/** Right-click menu for any element carrying data-game-id. */
export function GameContextMenu({ scope, hiddenIds, statsExcludedIds, onSetGameVisibility, games, favoriteIds, trayPinnedIds, onToggleTrayPin, onCustomizeRpc }: GameContextMenuProps) {
  const { pick } = useI18n();
  const [menu, setMenu] = useState<{ id: string; name: string; x: number; y: number } | null>(null);

  useEffect(() => {
    const open = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement | SVGElement>("[data-game-id]") : null;
      const id = target?.getAttribute("data-game-id");
      if (!target || !id) return;
      event.preventDefault();
      setMenu({
        id,
        name: target.getAttribute("data-game-name") || id,
        x: Math.max(8, Math.min(event.clientX, window.innerWidth - 250)),
        y: Math.max(8, Math.min(event.clientY, window.innerHeight - 200)),
      });
    };
    document.addEventListener("contextmenu", open);
    return () => document.removeEventListener("contextmenu", open);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      close();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  if (!menu) return null;

  const hiddenInLibrary = hiddenIds.includes(menu.id);
  const hiddenInActivity = statsExcludedIds.includes(menu.id);
  const apply = (hideLibrary: boolean, hideStats: boolean) => {
    onSetGameVisibility(menu, hideLibrary, hideStats);
    setMenu(null);
  };
  const game = scope === "library" ? games.find((item) => item.id === menu.id) : undefined;
  const itemClass = "w-full rounded-lg px-3 py-2 text-left text-xs text-white hover:bg-[#2a2a2e]";

  return (
    <>
      <div className="fixed inset-0 z-[90]" onPointerDown={() => setMenu(null)} onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setMenu(null); }} />
      <div role="menu" className="fixed z-[91] w-60 rounded-xl border border-white/10 bg-[#141416] p-1.5 shadow-2xl" style={{ left: menu.x, top: menu.y }}>
        <div className="truncate px-3 py-2 text-xs font-semibold text-white/55">{menu.name}</div>
        {game && favoriteIds.includes(game.id) && (
          <button type="button" role="menuitem" onClick={() => { onToggleTrayPin(game); setMenu(null); }} className={itemClass}>
            {trayPinnedIds.includes(game.id) ? "Désépingler du menu tray" : "Épingler au menu tray"}
          </button>
        )}
        {game && (
          <button type="button" role="menuitem" onClick={() => { onCustomizeRpc(game); setMenu(null); }} className={itemClass}>
            ✧ Personnaliser Discord RPC
          </button>
        )}

        {/* Show again: only what is actually hidden is offered */}
        {hiddenInLibrary && (
          <button type="button" role="menuitem" onClick={() => apply(false, hiddenInActivity)} className={itemClass}>
            {pick("Réafficher dans la bibliothèque", "Show in library")}
          </button>
        )}
        {hiddenInActivity && (
          <button type="button" role="menuitem" onClick={() => apply(hiddenInLibrary, false)} className={itemClass}>
            {pick("Réafficher dans l'activité", "Show in activity")}
          </button>
        )}
        {hiddenInLibrary && hiddenInActivity && (
          <button type="button" role="menuitem" onClick={() => apply(false, false)} className={itemClass}>
            {pick("Réafficher partout", "Show everywhere")}
          </button>
        )}

        {/* Hide: only what is not hidden yet */}
        {!(hiddenInLibrary && hiddenInActivity) && (
          <button type="button" role="menuitem" onClick={() => apply(true, true)} className={itemClass}>
            {pick("Masquer partout", "Hide everywhere")}
          </button>
        )}
        {!hiddenInLibrary && (
          <button type="button" role="menuitem" onClick={() => apply(true, hiddenInActivity)} className={itemClass}>
            {pick("Masquer dans la bibliothèque", "Hide from library")}
          </button>
        )}
        {!hiddenInActivity && (
          <button type="button" role="menuitem" onClick={() => apply(hiddenInLibrary, true)} className={itemClass}>
            {pick("Masquer dans l'activité", "Hide from activity")}
          </button>
        )}
      </div>
    </>
  );
}

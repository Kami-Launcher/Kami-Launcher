import { useEffect, useState } from "react";
import { useI18n, tr } from "../lib/i18n";
import type { Game } from "../types";
import { VignetteEditor } from "./VignetteEditor";
import { resolveVignette, setGameVignette, useVignetteStore } from "../lib/vignette";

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
  discordRpcEnabled: boolean;
  onNavigateDiscordRpc: () => void;
  onRefreshEpicMetadata: (game: Game) => void;
  /** Game whose wallpaper is on screen right now (home page); the vignette can only be changed for it. */
  vignetteGameId?: string | null;
}

/** Right-click menu for any element carrying data-game-id. */
export function GameContextMenu({ scope, hiddenIds, statsExcludedIds, onSetGameVisibility, games, favoriteIds, trayPinnedIds, onToggleTrayPin, onCustomizeRpc, discordRpcEnabled, onNavigateDiscordRpc, onRefreshEpicMetadata, vignetteGameId = null }: GameContextMenuProps) {
  const { pick } = useI18n();
  const vignetteStore = useVignetteStore();
  const [vignetteFor, setVignetteFor] = useState<{ id: string; name: string } | null>(null);
  const [menu, setMenu] = useState<{ id: string; name: string; x: number; y: number } | null>(null);
  const [rpcUnavailableOpen, setRpcUnavailableOpen] = useState(false);
  const [rpcContextActionHidden, setRpcContextActionHidden] = useState(false);

  useEffect(() => {
    if (discordRpcEnabled) setRpcContextActionHidden(false);
  }, [discordRpcEnabled]);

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
    if (!vignetteFor) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      setVignetteFor(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [vignetteFor]);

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

  if (vignetteFor) {
    const own = vignetteStore.games[vignetteFor.id];
    const current = resolveVignette(vignetteStore, vignetteFor.id);
    return (
      <>
        <div className="fixed inset-0 z-[90]" onPointerDown={() => setVignetteFor(null)} />
        <div role="dialog" aria-label="Vignette" className="fixed left-1/2 top-1/2 z-[91] w-80 -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-white/15 gl-menu-glass p-4 shadow-2xl backdrop-blur-2xl">
          <div className="truncate text-xs font-semibold text-white">{pick("Vignette de", "Vignette for")} {vignetteFor.name}</div>
          <div className="mt-1 text-[11px] text-white/50">
            {own ? pick("Réglage propre à ce jeu.", "Custom setting for this game.") : pick("Suit le réglage général.", "Follows the global setting.")}
          </div>
          <div className="mt-3">
            <VignetteEditor value={current} onChange={(next) => setGameVignette(vignetteFor.id, next)} />
          </div>
          <div className="mt-4 flex justify-end gap-2">
            {own && (
              <button type="button" onClick={() => setGameVignette(vignetteFor.id, null)} className="rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25">
                {pick("Par défaut", "Default")}
              </button>
            )}
            <button type="button" autoFocus onClick={() => setVignetteFor(null)} className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-200">
              {pick("Fermer", "Close")}
            </button>
          </div>
        </div>
      </>
    );
  }

  if (!menu) return null;

  const hiddenInLibrary = hiddenIds.includes(menu.id);
  const hiddenInActivity = statsExcludedIds.includes(menu.id);
  const apply = (hideLibrary: boolean, hideStats: boolean) => {
    onSetGameVisibility(menu, hideLibrary, hideStats);
    setMenu(null);
  };
  const game = scope === "library" ? games.find((item) => item.id === menu.id) : undefined;
  const itemClass = "mb-1.5 w-full rounded-xl px-3 py-2.5 text-left text-xs text-white transition-colors hover:bg-white/15";

  return (
    <>
      <div className="fixed inset-0 z-[90]" onPointerDown={() => setMenu(null)} onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); setMenu(null); }} />
      <div role="menu" className="fixed z-[91] w-60 rounded-xl border border-white/15 gl-menu-glass p-1.5 shadow-2xl backdrop-blur-2xl" style={{ left: menu.x, top: menu.y }}>
        <div className="truncate px-3 py-2 text-xs font-semibold text-white/55">{menu.name}</div>
        {game && favoriteIds.includes(game.id) && (
          <button type="button" role="menuitem" onClick={() => { onToggleTrayPin(game); setMenu(null); }} className={itemClass}>
            {trayPinnedIds.includes(game.id) ? tr("Désépingler du menu tray") : tr("Épingler au menu tray")}
          </button>
        )}
        {game && !rpcContextActionHidden && (
          <button
            type="button"
            role="menuitem"
            aria-disabled={!discordRpcEnabled}
            onClick={() => {
              if (!discordRpcEnabled) {
                setRpcUnavailableOpen(true);
                return;
              }
              onCustomizeRpc(game);
              setMenu(null);
            }}
            className={`${itemClass} ${discordRpcEnabled ? "" : "cursor-pointer opacity-40"}`}
          >
            ✧ Personnaliser Discord RPC
          </button>
        )}
        {game?.source === "epic" && game.appid && (
          <button type="button" role="menuitem" onClick={() => { onRefreshEpicMetadata(game); setMenu(null); }} className={itemClass}>
            {pick("Actualiser les métadonnées", "Refresh metadata")}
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
        {vignetteGameId === menu.id && !hiddenInLibrary && (
          <button type="button" role="menuitem" onClick={() => { setVignetteFor({ id: menu.id, name: menu.name }); setMenu(null); }} className={itemClass}>
            {pick("Vignette du fond…", "Background vignette…")}
          </button>
        )}
      </div>
      {rpcUnavailableOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) { setRpcUnavailableOpen(false); setMenu(null); } }}>
          <section role="dialog" aria-modal="true" aria-labelledby="rpc-unavailable-title" className="w-full max-w-md rounded-2xl border border-white/15 bg-[#171717] p-5 shadow-2xl">
            <h2 id="rpc-unavailable-title" className="text-sm font-semibold text-white">{pick("Discord RPC indisponible", "Discord RPC unavailable")}</h2>
            <p className="mt-2 text-xs leading-relaxed text-white/55">
              {pick(
                "La personnalisation Discord RPC nécessite que Discord Rich Presence soit activé. Activez l’intégration dans Paramètres → Système pour utiliser cette fonction.",
                "Discord RPC customization requires Discord Rich Presence to be enabled. Turn on the integration in Settings → System to use this feature."
              )}
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => { setRpcUnavailableOpen(false); setMenu(null); }} className="rounded-full border border-white/15 px-3.5 py-2 text-[11px] font-semibold text-white/75 hover:bg-white/10">
                {pick("Compris", "Got it")}
              </button>
              <button type="button" onClick={() => { setRpcContextActionHidden(true); setRpcUnavailableOpen(false); setMenu(null); }} className="rounded-full border border-white/15 px-3.5 py-2 text-[11px] font-semibold text-white/75 hover:bg-white/10">
                {pick("Compris, cacher la fonction", "Got it, hide this option")}
              </button>
              <button type="button" onClick={() => { setRpcUnavailableOpen(false); setMenu(null); onNavigateDiscordRpc(); }} className="rounded-full bg-white px-3.5 py-2 text-[11px] font-semibold text-zinc-950 hover:bg-zinc-200">
                {pick("Aller au switch Discord RPC", "Go to Discord RPC switch")}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

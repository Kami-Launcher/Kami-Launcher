import { Fragment, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Gamepad2, GripHorizontal, GripVertical, LayoutGrid } from "lucide-react";
import type { Game } from "../types";
import { fallbackArt } from "../lib/fallbackArt";
import { resolveImageSrc } from "../lib/tauri";
import { isTop, isVertical, type Zone } from "../lib/dockLayout";
import { useDockDrag } from "./DockDragLayer";
import { DockItemSlot } from "./DockZones";
import { DockMenu, MenuChoices, menuItemClass, useDockMenu } from "./DockMenu";
import { useI18n, tr } from "../lib/i18n";
import { useLocalPref } from "../lib/localPref";
import { useIconStyle } from "../lib/iconStyle";
import { RoundIconImage } from "./RoundIconImage";
import { DockSelectionIndicator } from "./DockSelectionIndicator";
import { DEFAULT_DOCK_ARROWS, DOCK_ARROWS_KEY, type DockArrows } from "../lib/dockArrows";

function GameDockIcon({
  game,
  isSelected,
  onClick,
  zone,
}: {
  game: Game;
  isSelected: boolean;
  onClick: () => void;
  zone: Zone;
}) {
  const [imgIdx, setImgIdx] = useState(0);
  const iconStyle = useIconStyle();

  const candidates = useMemo(() => {
    const raw: string[] = [];
    if (game.icon_url) raw.push(resolveImageSrc(game.icon_url));
    if (game.cover_url) raw.push(resolveImageSrc(game.cover_url));
    if (game.hero_url) raw.push(resolveImageSrc(game.hero_url));
    if (game.source === "steam" && game.appid) {
      raw.push(
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${game.appid}/capsule_231x87.jpg`
      );
      raw.push(
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${game.appid}/library_600x900.jpg`
      );
    }
    raw.push(fallbackArt(game));
    return Array.from(new Set(raw.filter(Boolean)));
  }, [game.id, game.name, game.icon_url, game.cover_url, game.hero_url, game.source, game.appid]);

  useEffect(() => {
    setImgIdx(0);
  }, [game.id, candidates]);

  const activeSrc = imgIdx < candidates.length ? candidates[imgIdx] : "";

  return (
    <div data-game-id={game.id} data-game-name={game.name} className="relative group/dockitem shrink-0">
      {isSelected && (
        <motion.span
          layoutId="game-dock-selection"
          initial={false}
          transition={{ type: "spring", stiffness: 460, damping: 34 }}
          aria-hidden="true"
          className="absolute -inset-[3px] rounded-full border-2 border-white shadow-[0_0_8px_rgba(255,255,255,0.2)] pointer-events-none"
        />
      )}
      <button
        type="button"
        onClick={onClick}
        aria-label={game.name}
        aria-pressed={isSelected}
        title={isVertical(zone) ? game.name : undefined}
        className={`relative w-9 h-9 rounded-full transform-gpu will-change-transform [backface-visibility:hidden] transition-[opacity,transform] duration-200 flex items-center justify-center ${
          isSelected ? "gl-nav-selected text-zinc-950" : "text-white/60 hover:text-white hover:bg-white/10"
        }`}
      >
        {isSelected && <DockSelectionIndicator layoutId="game-dock-pill" />}
        <div
          className="relative z-10 w-7 h-7 rounded-full overflow-hidden flex items-center justify-center"
          style={{ backgroundColor: iconStyle.bg(game.id) || "transparent" }}
        >
          {activeSrc ? (
            <RoundIconImage
              src={activeSrc}
              alt={game.name}
              zoom={iconStyle.zoom(game.id)}
              dx={iconStyle.dx(game.id)}
              dy={iconStyle.dy(game.id)}
              onError={() => setImgIdx((prev) => prev + 1)}
            />
          ) : (
            <Gamepad2 className="w-4 h-4 text-white/90" strokeWidth={1.75} />
          )}
        </div>
      </button>
      <div className={`pointer-events-none opacity-0 group-hover/dockitem:opacity-100 transition-opacity duration-150 absolute ${isTop(zone) ? "top-11" : "bottom-11"} left-1/2 -translate-x-1/2 gl-nav-glass z-50 whitespace-nowrap px-2.5 py-1 rounded-lg border border-white/10 text-[11px] font-medium text-white shadow-2xl`}>
        {game.name}
      </div>
    </div>
  );
}

export function HeroQuickDock({
  games,
  selectedGameId,
  listCount,
  onListCountChange,
  onSelectGame,
  onOpenLibrary,
  item = "quick",
  hidePref = "game-launcher.home-dock",
}: {
  games: Game[];
  selectedGameId: string | null;
  listCount: number;
  onListCountChange: (count: number) => void;
  onSelectGame: (game: Game) => void;
  onOpenLibrary: () => void;
  /** "quick": the home page dock (fixed place, arrows). "quick2": the dock of the other pages (movable). */
  item?: "quick" | "quick2";
  /** Preference switched off by "Hide this dock" (home page or other pages). */
  hidePref?: string;
}) {
  const isHome = item === "quick";
  const [arrowMode] = useLocalPref<DockArrows>(DOCK_ARROWS_KEY, DEFAULT_DOCK_ARROWS);
  // Home dock only: arrows either stuck inside the dock ("attached") or apart on each side.
  const attached = isHome && arrowMode === "attached";
  const showArrows = isHome && !attached;
  const drag = useDockDrag(item);
  const { pick } = useI18n();
  const menu = useDockMenu();
  const [, setHomeDock] = useLocalPref<boolean>(hidePref, true);
  const selectRelative = (delta: number) => {
    const index = games.findIndex((game) => game.id === selectedGameId);
    const current = index >= 0 ? index : 0;
    onSelectGame(games[(current + delta + games.length) % games.length]);
  };

  // Centred on the same vertical axes as the logo and the left menu (left-5, 44 px wide) and the friends column (right-5).
  const arrowClass =
    "gl-nav-dock fixed bottom-5 z-30 w-11 h-11 rounded-full flex items-center justify-center bg-black border border-white/10 shadow-[0_12px_36px_rgba(0,0,0,0.7)] text-white/65 hover:text-white active:scale-95 disabled:opacity-30 transition";

  return (
    <>
    {showArrows && <button type="button" onClick={() => selectRelative(-1)} disabled={games.length < 2} aria-label={tr("Jeu précédent")} title={tr("Jeu précédent")} className={`${arrowClass} gl-unfold left-5`}>
      <ChevronLeft className="w-[18px] h-[18px]" strokeWidth={2} />
    </button>}
    {showArrows && <button type="button" onClick={() => selectRelative(1)} disabled={games.length < 2} aria-label={tr("Jeu suivant")} title={tr("Jeu suivant")} className={`${arrowClass} gl-unfold right-5`}>
      <ChevronRight className="w-[18px] h-[18px]" strokeWidth={2} />
    </button>}
    {!isHome && drag.layer}
    <DockMenu pos={menu.pos} onClose={menu.close} title={pick("Dock rapide", "Quick dock")}>
      <MenuChoices
        label={pick("Nombre d'icônes", "Number of icons")}
        value={listCount}
        options={[6, 8, 10, 12, 16].map((n) => ({ value: n, label: String(n) }))}
        onChange={onListCountChange}
      />
      <button type="button" role="menuitem" onClick={() => { setHomeDock(false); menu.close(); }} className={menuItemClass}>
        {pick("Masquer ce dock (réactivable dans les réglages)", "Hide this dock (can be re-enabled in settings)")}
      </button>
    </DockMenu>
    <DockItemSlot item={item} fade={isHome}>
      {(zone) => {
        const vertical = isVertical(zone);
        return (
          <motion.nav
            key={zone}
            aria-label={tr("Jeux rapides")}
            onContextMenu={menu.onContextMenu}
            initial={false}
            
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className={`gl-nav-dock max-w-full max-h-full flex items-center gap-2 rounded-full bg-black/95 border border-white/10 shadow-[0_12px_36px_rgba(0,0,0,0.7)] backdrop-blur-xl ${vertical ? "w-11 flex-col py-2" : "h-11 px-2.5"}`}
          >
            {!isHome && <button
              type="button"
              onPointerDown={drag.start}
              aria-label={tr("Déplacer le dock")}
              title={tr("Déplacer le dock (glisse vers une zone)")}
              className="shrink-0 cursor-grab active:cursor-grabbing text-white/15 hover:text-white/60 touch-none"
            >
              {vertical ? <GripHorizontal className="w-4 h-4" /> : <GripVertical className="w-4 h-4" />}
            </button>}
            {attached && (
              <button type="button" onClick={() => selectRelative(-1)} disabled={games.length < 2} aria-label={tr("Jeu précédent")} title={tr("Jeu précédent")} className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 active:scale-95 disabled:opacity-30 transition">
                <ChevronLeft className="w-4 h-4" strokeWidth={2} />
              </button>
            )}
            <div className={`flex items-center gap-1.5 no-scrollbar p-1.5 -m-1.5 ${vertical ? "flex-col overflow-y-auto min-h-0" : "overflow-x-auto"}`}>
              {games.map((game, index) => (
                <Fragment key={game.id}>
                  {index > 0 && games[index - 1].is_favorite && !game.is_favorite && (
                    <div
                      aria-hidden="true"
                      className={vertical
                        ? "w-5 h-px bg-white/25 my-1 shrink-0 rounded-full"
                        : "h-5 w-px bg-white/25 mx-1 shrink-0 rounded-full"}
                    />
                  )}
                  <GameDockIcon game={game} isSelected={game.id === selectedGameId} onClick={() => onSelectGame(game)} zone={zone} />
                </Fragment>
              ))}
            </div>
            <div className={vertical ? "w-5 border-t border-white/10 my-0.5 shrink-0" : "h-5 border-l border-white/10 mx-0.5 shrink-0"} />
            <button
              type="button"
              onClick={onOpenLibrary}
              title={tr("Voir toute la bibliothèque")}
              aria-label={tr("Bibliothèque complète")}
              className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition"
            >
              <LayoutGrid className="w-4 h-4" strokeWidth={1.75} />
            </button>
            {attached && (
              <button type="button" onClick={() => selectRelative(1)} disabled={games.length < 2} aria-label={tr("Jeu suivant")} title={tr("Jeu suivant")} className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 active:scale-95 disabled:opacity-30 transition">
                <ChevronRight className="w-4 h-4" strokeWidth={2} />
              </button>
            )}
          </motion.nav>
        );
      }}
    </DockItemSlot>
    </>
  );
}

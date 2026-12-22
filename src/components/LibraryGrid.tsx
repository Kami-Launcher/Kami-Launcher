import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Check, Download, Folder, FolderMinus, FolderPlus, Gamepad2, LayoutGrid, List, Pencil, Play, Plus, Search, Square, Star, Trash2, X } from "lucide-react";
import type { Game, GameCollection, GameSource, LibrarySortMode } from "../types";
import { formatPlaytime, formatSize } from "../lib/format";
import { PLATFORM_LABELS, PLATFORM_ORDER } from "../lib/platforms";
import { fallbackArt } from "../lib/fallbackArt";
import { OVERLAY_FADE, useLeavingGuard } from "../lib/overlayMotion";
import { useI18n, tr } from "../lib/i18n";

type FilterKind = "all" | "favorites" | "hidden" | GameSource;

interface LibraryGridProps {
  games: Game[];
  uninstalledGames?: Game[];
  showUninstalled?: boolean;
  loadingUninstalled?: boolean;
  onToggleShowUninstalled?: () => void;
  runningGameIds: Set<string>;
  initialFilter?: FilterKind;
  defaultSort?: LibrarySortMode;
  hasFriendsDock: boolean;
  onSelectGame: (game: Game) => void;
  onPlayGame: (game: Game) => void;
  onStopGame: (game: Game) => void;
  onToggleFavorite: (game: Game) => void;
  favoriteOrder?: string[];
  onReorderFavorites?: (favoriteIds: string[]) => void;
  customCollections?: GameCollection[];
  onUpdateCustomCollections?: (collections: GameCollection[]) => void;
  hiddenGameIds?: string[];
  showHiddenSection?: boolean;
  onOpenSettings: () => void;
  onClose: () => void;
  embedded?: boolean;
  showAddGameButton?: boolean;
  resolveImageSrc?: (url: string | null | undefined) => string;
  onDebug?: (scope: string, message: string) => void;
}

const CALM: [number, number, number, number] = [0.16, 1, 0.3, 1];

type LibraryDragSession = {
  pointerId: number;
  sourceId: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  grabX: number;
  grabY: number;
  width: number;
  height: number;
  sourceImage: string;
  active: boolean;
  originalOrder: string[];
  previewOrder: string[];
  validDrop: boolean;
  hoveredId: string | null;
  afterTarget: boolean;
};

function moveGameBeforeOrAfter(ids: string[], sourceId: string, targetId: string, afterTarget: boolean) {
  const sourceIndex = ids.indexOf(sourceId);
  if (sourceIndex < 0 || !ids.includes(targetId)) return null;
  const next = [...ids];
  next.splice(sourceIndex, 1);
  const targetIndex = next.indexOf(targetId);
  if (targetIndex < 0) return null;
  next.splice(targetIndex + (afterTarget ? 1 : 0), 0, sourceId);
  return next;
}

function sameGameOrder(left: string[], right: string[]) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function LibraryCard({
  game,
  isRunning,
  onSelect,
  onPlay,
  onStop,
  onToggleFavorite,
  onRemoveFromCollection,
  resolveImageSrc,
}: {
  game: Game;
  isRunning: boolean;
  onSelect: () => void;
  onPlay: () => void;
  onStop: () => void;
  onToggleFavorite: () => void;
  onRemoveFromCollection?: () => void;
  resolveImageSrc: (url: string | null | undefined) => string;
}) {
  const { pick } = useI18n();
  const [imgIdx, setImgIdx] = useState(0);

  const candidates = useMemo(() => {
    const raw: string[] = [];
    if (game.cover_url) raw.push(resolveImageSrc(game.cover_url));
    if (game.icon_url) raw.push(resolveImageSrc(game.icon_url));
    if (game.hero_url) raw.push(resolveImageSrc(game.hero_url));
    if (game.source === "steam" && game.appid) {
      raw.push(
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${game.appid}/library_600x900.jpg`
      );
      raw.push(
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${game.appid}/header.jpg`
      );
    }
    raw.push(fallbackArt(game));
    return Array.from(new Set(raw.filter(Boolean)));
  }, [game.id, game.name, game.cover_url, game.icon_url, game.hero_url, game.source, game.appid]);

  useEffect(() => {
    setImgIdx(0);
  }, [game.id, candidates]);

  const src = imgIdx < candidates.length ? candidates[imgIdx] : "";
  const isUninstalledSteam = game.source === "steam" && !game.install_dir;

  return (
    <div
      data-pad-library-card
      tabIndex={0}
      aria-label={game.name}
      data-game-id={game.id}
      data-game-name={game.name}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect();
        }
      }}
      className={`group cursor-pointer flex flex-col ${isUninstalledSteam ? "opacity-75 hover:opacity-100" : ""}`}
      // Offscreen cards skip layout and paint until scrolled near
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto 300px" }}
    >
      <div data-library-poster className="relative aspect-[2/3] rounded-xl overflow-hidden bg-white/[0.04] transition-transform duration-200 group-hover:scale-[1.03]">
        {src ? (
          <img
            src={src}
            alt={game.name}
            draggable={false}
            onError={() => setImgIdx((prev) => prev + 1)}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-zinc-900/80">
            <Gamepad2 className="w-7 h-7 text-white/25 mb-2" />
            <span className="text-xs font-medium text-white/60 line-clamp-2">
              {game.name}
            </span>
          </div>
        )}

        {/* Subtle hover vignette */}
        <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
        {isUninstalledSteam && (
          <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/80 border border-white/15 text-[10px] font-semibold text-amber-300">
            {pick("Non installé", "Not installed", "No instalado", "Nicht installiert")}
          </span>
        )}

        {/* Favorite toggle */}
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite();
          }}
          title={game.is_favorite ? tr("Retirer des favoris") : tr("Ajouter aux favoris")}
          className={`absolute top-2.5 right-2.5 w-7 h-7 rounded-full flex items-center justify-center transition-opacity duration-200 ${
            game.is_favorite
              ? "bg-black/60 text-amber-400 opacity-100"
              : "bg-black/50 text-white/75 hover:text-white opacity-0 group-hover:opacity-100"
          }`}
        >
          <Star
            className={`w-3.5 h-3.5 ${game.is_favorite ? "fill-amber-400" : ""}`}
          />
        </button>

        {onRemoveFromCollection && (
          <button type="button" onClick={(event) => { event.stopPropagation(); onRemoveFromCollection(); }} title={pick("Retirer de cette collection", "Remove from this collection")} className="absolute bottom-2.5 left-2.5 w-8 h-8 rounded-full bg-black/70 text-white/75 hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            <FolderMinus className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Minimal Play / Stop action */}
        {isRunning ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onStop();
            }}
            title={`Arrêter ${game.name}`}
            className="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow-lg transition-all duration-200 hover:bg-zinc-100 hover:scale-105"
          >
            <Square className="w-3 h-3 fill-current rounded-[2px]" strokeWidth={2} />
          </button>
        ) : (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
            title={isUninstalledSteam ? `Installer ${game.name} via Steam` : `Lancer ${game.name}`}
            className="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow-lg opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 hover:scale-105"
          >
            {isUninstalledSteam ? <Download className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
          </button>
        )}
      </div>

      <span className="mt-2 text-xs font-medium text-white/80 group-hover:text-white truncate transition-colors">
        {game.name}
      </span>
    </div>
  );
}

export function LibraryGrid({
  games,
  uninstalledGames = [],
  showUninstalled = false,
  loadingUninstalled = false,
  onToggleShowUninstalled,
  runningGameIds,
  initialFilter = "all",
  defaultSort = "recent",
  hasFriendsDock,
  onSelectGame,
  onPlayGame,
  onStopGame,
  onToggleFavorite,
  favoriteOrder = [],
  onReorderFavorites,
  customCollections = [],
  onUpdateCustomCollections,
  hiddenGameIds = [],
  showHiddenSection = false,
  onOpenSettings,
  onClose,
  embedded = false,
  showAddGameButton = true,
  resolveImageSrc = (url) => url ?? "",
  onDebug,
}: LibraryGridProps) {
  const leavingGuard = useLeavingGuard();
  const [libraryDrag, setLibraryDrag] = useState<LibraryDragSession | null>(null);
  const libraryDragRef = useRef<LibraryDragSession | null>(null);
  const libraryGridRef = useRef<HTMLDivElement | null>(null);
  const visibleGameIdsRef = useRef<Set<string>>(new Set());
  const suppressNextClickRef = useRef(false);
  const commitLibraryOrderRef = useRef<(ids: string[]) => void>(() => {});
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [showCreateCollection, setShowCreateCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");
  const [showAddGames, setShowAddGames] = useState(false);
  const [renamingCollection, setRenamingCollection] = useState(false);
  const [renameCollectionName, setRenameCollectionName] = useState("");
  useEffect(() => {
    onDebug?.("mount", "LibraryGrid mounted");
    return () => onDebug?.("mount", "LibraryGrid unmounted");
  }, [onDebug]);
  const { pick } = useI18n();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKind>(initialFilter);
  const [sort, setSort] = useState<LibrarySortMode | "custom">(initialFilter === "favorites" ? "custom" : defaultSort);
  const [displayMode, setDisplayMode] = useState<"grid" | "list">(() => {
    if (embedded) return "grid";
    try {
      return (localStorage.getItem("game_launcher_library_view") ?? localStorage.getItem("kuro_library_view")) === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  });

  const handleSetDisplayMode = (next: "grid" | "list") => {
    setDisplayMode(next);
    if (!embedded) {
      try {
      localStorage.setItem("game_launcher_library_view", next);
    } catch {
      // Ignore storage error
      }
    }
  };

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  useEffect(() => {
    setSort((current) => current === "custom" ? current : defaultSort);
  }, [defaultSort]);

  const selectedCollection = customCollections.find((collection) => collection.id === selectedCollectionId) ?? null;

  useEffect(() => {
    if (selectedCollectionId && !selectedCollection) {
      setSelectedCollectionId(null);
      setSort(defaultSort);
      setShowAddGames(false);
      setRenamingCollection(false);
    }
  }, [selectedCollectionId, selectedCollection, defaultSort]);

  const combinedGames = useMemo(() => {
    if (!showUninstalled || uninstalledGames.length === 0) return games;
    const seen = new Set(games.map((game) => game.id));
    return [...games, ...uninstalledGames.filter((game) => !seen.has(game.id))];
  }, [games, uninstalledGames, showUninstalled]);

  const filteredGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = combinedGames.filter((g) => {
      const isHidden = hiddenGameIds.includes(g.id);
      if (filter === "hidden" ? !isHidden : isHidden) return false;
      if (filter === "favorites" && !g.is_favorite) return false;
      if (filter !== "all" && filter !== "favorites" && filter !== "hidden" && g.source !== filter) {
        return false;
      }
      if (selectedCollection && !selectedCollection.game_ids.includes(g.id)) return false;
      if (q && !g.name.toLowerCase().includes(q)) return false;
      return true;
    });

    list.sort((a, b) => {
      if (selectedCollection && sort === "custom") {
        const ai = selectedCollection.game_ids.indexOf(a.id);
        const bi = selectedCollection.game_ids.indexOf(b.id);
        return ai - bi;
      }
      if (filter === "favorites" && !q && sort === "custom") {
        const ai = favoriteOrder.indexOf(a.id);
        const bi = favoriteOrder.indexOf(b.id);
        return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi);
      }
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "playtime") {
        return b.playtime_minutes - a.playtime_minutes || a.name.localeCompare(b.name);
      }
      if (sort === "size") {
        return b.size_on_disk - a.size_on_disk || a.name.localeCompare(b.name);
      }
      return b.last_played - a.last_played || a.name.localeCompare(b.name);
    });
    return list;
  }, [combinedGames, search, filter, sort, hiddenGameIds, favoriteOrder, selectedCollection]);

  const filters = useMemo<{ id: FilterKind; label: string }[]>(() => {
    const present = new Set<GameSource>(games.map((g) => g.source));
    const platformFilters = PLATFORM_ORDER.filter((src) => present.has(src)).map(
      (src) => ({
        id: src as FilterKind,
        label:
          src === "local"
            ? pick("Locaux", "Local", "Locales", "Lokal")
            : PLATFORM_LABELS[src],
      })
    );
    return [
      { id: "all", label: pick("Tous", "All", "Todos", "Alle") },
      { id: "favorites", label: pick("Favoris", "Favorites", "Favoritos", "Favoriten") },
      ...platformFilters,
      ...(showHiddenSection ? [{ id: "hidden" as FilterKind, label: pick("Masqués", "Hidden", "Ocultos", "Versteckt") }] : []),
    ];
  }, [games, pick, showHiddenSection]);
  // If the section is switched off while open, fall back to the full list.
  useEffect(() => {
    if (!showHiddenSection && filter === "hidden") setFilter("all");
  }, [showHiddenSection, filter]);
  const filterIdx = filters.findIndex((f) => f.id === filter);

  const sorts: { id: LibrarySortMode | "custom"; label: string }[] = [
    { id: "recent", label: pick("Dernière utilisation", "Last used", "Último uso", "Zuletzt genutzt") },
    { id: "playtime", label: pick("Temps de jeu", "Playtime", "Tiempo de juego", "Spielzeit") },
    { id: "name", label: "A–Z" },
    { id: "size", label: pick("Taille", "Size", "Tamaño", "Größe") },
    ...((selectedCollection || filter === "favorites") ? [{ id: "custom" as const, label: pick("Ordre perso", "Manual order") }] : []),
  ];

  const canReorderManually = !search.trim() && sort === "custom" && (selectedCollection
    ? Boolean(onUpdateCustomCollections)
    : filter === "favorites" && Boolean(onReorderFavorites));

  visibleGameIdsRef.current = new Set(filteredGames.map((game) => game.id));

  const commitLibraryOrder = (ids: string[]) => {
    if (selectedCollection && onUpdateCustomCollections) {
      onUpdateCustomCollections(customCollections.map((collection) =>
        collection.id === selectedCollection.id ? { ...collection, game_ids: ids } : collection
      ));
    } else if (filter === "favorites" && onReorderFavorites) {
      onReorderFavorites(ids);
    }
  };
  commitLibraryOrderRef.current = commitLibraryOrder;

  const startManualDrag = (event: ReactPointerEvent<HTMLDivElement>, game: Game) => {
    if (!canReorderManually || event.button !== 0 || event.ctrlKey) return;
    const eventTarget = event.target instanceof Element ? event.target : null;
    if (eventTarget?.closest("button, a, input, textarea, select, [data-no-library-drag]")) return;

    const poster = event.currentTarget.querySelector<HTMLElement>("[data-library-poster]");
    const bounds = (poster ?? event.currentTarget).getBoundingClientRect();
    const image = poster?.querySelector("img") as HTMLImageElement | null;
    const sourceImage = image?.currentSrc || image?.src
      || resolveImageSrc(game.cover_url || game.icon_url || game.hero_url)
      || fallbackArt(game);
    const initialOrder = selectedCollection ? [...selectedCollection.game_ids] : [...favoriteOrder];
    for (const visibleGame of filteredGames) {
      if (!initialOrder.includes(visibleGame.id)) initialOrder.push(visibleGame.id);
    }

    const session: LibraryDragSession = {
      pointerId: event.pointerId,
      sourceId: game.id,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      grabX: Math.max(0, Math.min(bounds.width, event.clientX - bounds.left)),
      grabY: Math.max(0, Math.min(bounds.height, event.clientY - bounds.top)),
      width: Math.max(36, bounds.width),
      height: Math.max(48, bounds.height),
      sourceImage,
      active: false,
      originalOrder: initialOrder,
      previewOrder: initialOrder,
      validDrop: false,
      hoveredId: null,
      afterTarget: false,
    };
    libraryDragRef.current = session;
    setLibraryDrag(session);
  };

  const evaluateLibraryDrop = useCallback((session: LibraryDragSession, x: number, y: number): LibraryDragSession => {
    const root = libraryGridRef.current;
    const hit = document.elementFromPoint(x, y);
    if (!root || !hit || !root.contains(hit)) {
      return { ...session, x, y, validDrop: false, hoveredId: null };
    }

    const endSlot = hit.closest<HTMLElement>("[data-library-reorder-end]");
    if (endSlot && root.contains(endSlot)) {
      const visibleOrder = session.previewOrder.filter((id) => visibleGameIdsRef.current.has(id));
      const lastTarget = [...visibleOrder].reverse().find((id) => id !== session.sourceId);
      if (!lastTarget) {
        return { ...session, x, y, validDrop: true, hoveredId: null, afterTarget: true };
      }
      const nextOrder = moveGameBeforeOrAfter(session.previewOrder, session.sourceId, lastTarget, true);
      return {
        ...session,
        x,
        y,
        previewOrder: nextOrder ?? session.previewOrder,
        validDrop: true,
        hoveredId: lastTarget,
        afterTarget: true,
      };
    }

    const target = hit.closest<HTMLElement>("[data-library-reorder-id]");
    if (!target || !root.contains(target)) {
      return { ...session, x, y, validDrop: false, hoveredId: null };
    }

    const targetId = target.dataset.libraryReorderId;
    if (!targetId) return { ...session, x, y, validDrop: false, hoveredId: null };
    if (targetId === session.sourceId) {
      return { ...session, x, y, validDrop: true, hoveredId: targetId };
    }

    const rect = target.getBoundingClientRect();
    const deltaY = y - (rect.top + rect.height / 2);
    const afterTarget = displayMode === "grid"
      ? (Math.abs(deltaY) <= rect.height * 0.18 ? x > rect.left + rect.width / 2 : deltaY > 0)
      : deltaY > 0;
    const nextOrder = moveGameBeforeOrAfter(session.previewOrder, session.sourceId, targetId, afterTarget);
    return {
      ...session,
      x,
      y,
      previewOrder: nextOrder ?? session.previewOrder,
      validDrop: true,
      hoveredId: targetId,
      afterTarget,
    };
  }, [displayMode]);

  const trackingLibraryPointer = libraryDrag !== null;
  useEffect(() => {
    if (!trackingLibraryPointer) return;

    const move = (event: PointerEvent) => {
      const current = libraryDragRef.current;
      if (!current || event.pointerId !== current.pointerId) return;
      const distance = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
      if (!current.active && distance < 6) return;

      const activeSession = current.active ? current : { ...current, active: true };
      const next = evaluateLibraryDrop(activeSession, event.clientX, event.clientY);
      libraryDragRef.current = next;
      setLibraryDrag(next);
      event.preventDefault();
    };

    const finish = (event: PointerEvent) => {
      const current = libraryDragRef.current;
      if (!current || event.pointerId !== current.pointerId) return;
      const finalSession = current.active
        ? evaluateLibraryDrop(current, event.clientX, event.clientY)
        : current;

      libraryDragRef.current = null;
      setLibraryDrag(null);
      if (finalSession.active && finalSession.validDrop && !sameGameOrder(finalSession.previewOrder, finalSession.originalOrder)) {
        commitLibraryOrderRef.current(finalSession.previewOrder);
      }
      if (finalSession.active) {
        suppressNextClickRef.current = true;
        window.setTimeout(() => { suppressNextClickRef.current = false; }, 0);
      }
    };

    const cancel = (event?: Event) => {
      const current = libraryDragRef.current;
      if (event && "pointerId" in event && current && (event as PointerEvent).pointerId !== current.pointerId) return;
      libraryDragRef.current = null;
      setLibraryDrag(null);
    };

    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      cancel();
    };

    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", key, true);
    };
  }, [trackingLibraryPointer, evaluateLibraryDrop]);

  const swallowLibraryClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!suppressNextClickRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    suppressNextClickRef.current = false;
  };

  const visibleGamesDuringDrag = libraryDrag?.active
    ? (() => {
        const byId = new Map<string, Game>(filteredGames.map((game): [string, Game] => [game.id, game]));
        const ordered = libraryDrag.previewOrder.flatMap((id) => {
          const game = byId.get(id);
          return game ? [game] : [];
        });
        const orderedIds = new Set(ordered.map((game) => game.id));
        return [...ordered, ...filteredGames.filter((game) => !orderedIds.has(game.id))];
      })()
    : filteredGames;

  const addGameToCollection = (gameId: string) => {
    if (!selectedCollection || !onUpdateCustomCollections || selectedCollection.game_ids.includes(gameId)) return;
    onUpdateCustomCollections(customCollections.map((collection) => collection.id === selectedCollection.id ? { ...collection, game_ids: [...collection.game_ids, gameId] } : collection));
  };

  const removeGameFromCollection = (gameId: string) => {
    if (!selectedCollection || !onUpdateCustomCollections) return;
    onUpdateCustomCollections(customCollections.map((collection) => collection.id === selectedCollection.id ? { ...collection, game_ids: collection.game_ids.filter((id) => id !== gameId) } : collection));
  };

  const createCollection = () => {
    const name = newCollectionName.trim();
    if (!name || !onUpdateCustomCollections) return;
    const id = `collection-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    onUpdateCustomCollections([...customCollections, { id, name: name.slice(0, 64), game_ids: [] }]);
    setNewCollectionName("");
    setShowCreateCollection(false);
    setSelectedCollectionId(id);
    setSort("custom");
    setFilter("all");
  };

  const renameCollection = () => {
    const name = renameCollectionName.trim();
    if (!selectedCollection || !name || !onUpdateCustomCollections) return;
    onUpdateCustomCollections(customCollections.map((collection) => collection.id === selectedCollection.id ? { ...collection, name: name.slice(0, 64) } : collection));
    setRenamingCollection(false);
  };

  const deleteCollection = () => {
    if (!selectedCollection || !onUpdateCustomCollections) return;
    const confirmed = window.confirm(pick(
      `Supprimer la collection « ${selectedCollection.name} » ? Les jeux ne seront pas supprimés.`,
      `Delete “${selectedCollection.name}”? The games themselves will not be deleted.`
    ));
    if (!confirmed) return;
    onUpdateCustomCollections(customCollections.filter((collection) => collection.id !== selectedCollection.id));
    setSelectedCollectionId(null);
    setShowAddGames(false);
    setRenamingCollection(false);
    setSort(filter === "favorites" ? "custom" : defaultSort);
  };

  return (
    <motion.section
      variants={OVERLAY_FADE}
      initial="hidden"
      animate="shown"
      exit="leave"
      style={leavingGuard.style}
      aria-hidden={leavingGuard["aria-hidden"]}
      className={embedded
        ? "relative z-0 flex h-full min-h-[520px] w-full flex-col overflow-hidden rounded-[24px] border border-white/10 bg-[#08090d]/90 p-4 sm:p-6"
        : `fixed inset-0 z-20 flex flex-col bg-black/82 pl-28 pt-[74px] pb-8 overflow-hidden ${hasFriendsDock ? "pr-28" : "pr-10"}`}
    >
      <div className="max-w-7xl mx-auto w-full flex flex-col flex-1 min-h-0">
        {/* Clean single-line header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-white/10">
          <div className="flex flex-wrap items-center gap-5">
            <h2 className="text-lg font-semibold text-white tracking-tight">
              {pick("Bibliothèque", "Library", "Biblioteca", "Bibliothek")}{" "}
              <span className="text-xs font-mono text-white/40 ml-1">
                {filteredGames.length}
              </span>
            </h2>

            <div className="relative inline-grid auto-cols-fr grid-flow-col rounded-full bg-white/[0.06] gl-track p-[3px]">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-[3px] left-[3px]"
                style={{ width: `calc((100% - 6px) / ${filters.length})` }}
              >
                <motion.span
                  className="block h-full rounded-full bg-white shadow-sm"
                  initial={false}
                  animate={{ x: `${filterIdx * 100}%` }}
                  transition={{ duration: 0.35, ease: CALM }}
                />
              </span>
              {filters.map((f) => {
                const active = filter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    data-pad-library-filter
                    aria-pressed={active}
                    data-pad-default={f.id === "all" ? "true" : undefined}
                    onClick={() => {
                      setFilter(f.id);
                      if (f.id === "favorites") setSort("custom");
                      else if (sort === "custom" && !selectedCollectionId) setSort(defaultSort);
                    }}
                    className={`relative z-[1] h-7 px-3.5 rounded-full text-xs font-semibold transition-colors ${
                      active ? "text-zinc-950" : "text-white/60 hover:text-white"
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={pick("Rechercher...", "Search...", "Buscar...", "Suchen...")}
                className="pl-9 pr-3.5 h-8 w-44 rounded-full bg-white/[0.06] text-xs text-white placeholder:text-white/35 focus:outline-none focus:bg-white/[0.11] transition-colors"
              />
            </div>

            {onToggleShowUninstalled && (
              <button
                type="button"
                onClick={onToggleShowUninstalled}
                title={pick("Afficher les jeux Steam non installés", "Show uninstalled Steam games")}
                className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-full text-xs font-medium transition ${
                  showUninstalled
                    ? "bg-white text-zinc-950 font-semibold"
                    : "bg-white/[0.06] text-white/70 hover:text-white hover:bg-white/[0.12]"
                }`}
              >
                <Download className={`w-3.5 h-3.5 ${loadingUninstalled ? "animate-bounce" : ""}`} />
                <span>{loadingUninstalled ? pick("Chargement...", "Loading...") : pick("Non installés", "Uninstalled")}</span>
              </button>
            )}

            <div className="inline-flex rounded-full bg-white/[0.06] gl-track p-0.5 gap-0.5">
              {sorts.map((s) => {
                const on = sort === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSort(s.id)}
                    className={`px-3 h-7 rounded-full text-xs font-medium transition ${
                      on
                        ? "bg-white text-zinc-950 font-semibold"
                        : "text-white/60 hover:text-white"
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>

            <div className="inline-flex rounded-full bg-white/[0.06] gl-track p-0.5 gap-0.5">
              <button
                type="button"
                onClick={() => handleSetDisplayMode("grid")}
                title={pick("Vue grille", "Grid view", "Vista de cuadrícula", "Rasteransicht")}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition ${
                  displayMode === "grid"
                    ? "bg-white text-zinc-950"
                    : "text-white/60 hover:text-white"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleSetDisplayMode("list")}
                title={pick("Vue liste", "List view", "Vista de lista", "Listenansicht")}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition ${
                  displayMode === "list"
                    ? "bg-white text-zinc-950"
                    : "text-white/60 hover:text-white"
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>

            {showAddGameButton && (
            <button
              onClick={onOpenSettings}
              title={pick("Ajouter un exécutable (.exe)", "Add executable (.exe)", "Añadir ejecutable (.exe)", "Programm hinzufügen (.exe)")}
              className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>.exe</span>
            </button>
            )}

            {!embedded && (
            <button
              onClick={onClose}
              title={pick("Fermer (Échap)", "Close (Esc)", "Cerrar (Esc)", "Schließen (Esc)")}
              className="w-8 h-8 rounded-full flex items-center justify-center text-white/55 hover:text-white hover:bg-white/10 transition"
            >
              <X className="w-4 h-4" />
            </button>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="mr-1 inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/40"><Folder className="h-3.5 w-3.5" /> {pick("Collections", "Collections")}</span>
            <button type="button" onClick={() => { setSelectedCollectionId(null); setShowAddGames(false); setRenamingCollection(false); setSort(filter === "favorites" ? "custom" : defaultSort); }} className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition ${!selectedCollection ? "bg-white text-zinc-950" : "bg-white/[0.06] text-white/65 hover:bg-white/[0.12] hover:text-white"}`}>{pick("Toutes", "All games")}</button>
            {customCollections.map((collection) => {
              const active = selectedCollectionId === collection.id;
              return <button key={collection.id} type="button" onClick={() => {
                if (active) { setSelectedCollectionId(null); setSort(filter === "favorites" ? "custom" : defaultSort); }
                else { setSelectedCollectionId(collection.id); setSort("custom"); setShowAddGames(false); }
                setRenamingCollection(false);
              }} aria-pressed={active} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium transition ${active ? "bg-white text-zinc-950" : "bg-white/[0.06] text-white/65 hover:bg-white/[0.12] hover:text-white"}`}>
                <Folder className="h-3 w-3" /> {collection.name}<span className={active ? "text-zinc-500" : "text-white/35"}>{collection.game_ids.length}</span>
              </button>;
            })}
            <button type="button" onClick={() => { setShowCreateCollection((value) => !value); setRenamingCollection(false); }} className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-white/15 px-3 py-1.5 text-[11px] font-medium text-white/55 transition hover:border-white/30 hover:text-white"><Plus className="h-3 w-3" /> {pick("Nouvelle collection", "New collection")}</button>
          </div>
          {selectedCollection && <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setShowAddGames((value) => !value)} className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3 py-1.5 text-[11px] font-medium text-white/75 hover:bg-white/[0.14] hover:text-white"><FolderPlus className="h-3 w-3" /> {pick("Ajouter des jeux", "Add games")}</button>
            <button type="button" onClick={() => { setRenameCollectionName(selectedCollection.name); setRenamingCollection(true); setShowCreateCollection(false); }} title={pick("Renommer", "Rename")} className="flex h-7 w-7 items-center justify-center rounded-full text-white/45 hover:bg-white/10 hover:text-white"><Pencil className="h-3 w-3" /></button>
            <button type="button" onClick={deleteCollection} title={pick("Supprimer la collection", "Delete collection")} className="flex h-7 w-7 items-center justify-center rounded-full text-white/45 hover:bg-red-500/15 hover:text-red-200"><Trash2 className="h-3 w-3" /></button>
          </div>}
        </div>

        {showCreateCollection && <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] p-3">
          <input autoFocus value={newCollectionName} onChange={(event) => setNewCollectionName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") createCollection(); }} maxLength={64} placeholder={pick("Nom de la collection", "Collection name")} className="h-8 min-w-[180px] flex-1 rounded-lg border border-white/10 bg-black/25 px-3 text-xs text-white outline-none focus:border-white/30" />
          <button type="button" disabled={!newCollectionName.trim()} onClick={createCollection} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-zinc-950 disabled:opacity-40"><Check className="h-3.5 w-3.5" /> {pick("Créer", "Create")}</button>
          <button type="button" onClick={() => { setShowCreateCollection(false); setNewCollectionName(""); }} className="h-8 rounded-full px-3 text-xs text-white/55 hover:text-white">{pick("Annuler", "Cancel")}</button>
        </div>}

        {renamingCollection && selectedCollection && <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] p-3">
          <input autoFocus value={renameCollectionName} onChange={(event) => setRenameCollectionName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") renameCollection(); }} maxLength={64} aria-label={pick("Nouveau nom", "New name")} className="h-8 min-w-[180px] flex-1 rounded-lg border border-white/10 bg-black/25 px-3 text-xs text-white outline-none focus:border-white/30" />
          <button type="button" disabled={!renameCollectionName.trim()} onClick={renameCollection} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3.5 text-xs font-semibold text-zinc-950 disabled:opacity-40"><Check className="h-3.5 w-3.5" /> {pick("Enregistrer", "Save")}</button>
          <button type="button" onClick={() => setRenamingCollection(false)} className="h-8 rounded-full px-3 text-xs text-white/55 hover:text-white">{pick("Annuler", "Cancel")}</button>
        </div>}

        {showAddGames && selectedCollection && <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.035] p-3">
          <div className="mb-2 flex items-center justify-between gap-3"><span className="text-xs font-semibold text-white/80">{pick("Ajouter des jeux à", "Add games to")} {selectedCollection.name}</span><button type="button" onClick={() => setShowAddGames(false)} className="text-[11px] text-white/45 hover:text-white">{pick("Fermer", "Close")}</button></div>
          <div className="gl-scroll-fade flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
            {combinedGames.filter((game) => !selectedCollection.game_ids.includes(game.id) && (!search.trim() || game.name.toLowerCase().includes(search.trim().toLowerCase()))).slice(0, 80).map((game) => <button key={game.id} type="button" onClick={() => addGameToCollection(game.id)} className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1.5 text-[11px] text-white/70 transition hover:bg-white/[0.13] hover:text-white"><Plus className="h-3 w-3" /> {game.name}</button>)}
          </div>
        </div>}

        {/* Poster grid or Steam-style List */}
        <div className="gl-scroll-fade flex-1 overflow-y-auto no-scrollbar pt-6 pr-1">
          {filteredGames.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center">
              <p className="text-sm text-white/45">
                {pick("Aucun jeu trouvé", "No games found", "No se encontraron juegos", "Keine Spiele gefunden")}
              </p>
            </div>
          ) : displayMode === "grid" ? (
            <div ref={libraryGridRef} className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-5 pb-4">
              {visibleGamesDuringDrag.map((game) => {
                const isProjected = libraryDrag?.active && libraryDrag.sourceId === game.id;
                const isHovered = libraryDrag?.active && libraryDrag.hoveredId === game.id;
                return (
                <motion.div
                  key={game.id}
                  layout
                  transition={{ layout: { duration: 0.18, ease: CALM } }}
                  data-library-reorder-id={game.id}
                  draggable={false}
                  onPointerDown={(event) => startManualDrag(event, game)}
                  onClickCapture={swallowLibraryClick}
                  onDragStart={(event) => event.preventDefault()}
                  className={`relative min-w-0 select-none ${canReorderManually ? "cursor-grab active:cursor-grabbing touch-none" : ""} ${isProjected ? "z-10 scale-[0.985] opacity-65" : ""}`}
                >
                  <LibraryCard
                    game={game}
                    isRunning={runningGameIds.has(game.id)}
                    onSelect={() => {
                      onSelectGame(game);
                      onClose();
                    }}
                    onPlay={() => onPlayGame(game)}
                    onStop={() => onStopGame(game)}
                    onToggleFavorite={() => onToggleFavorite(game)}
                    onRemoveFromCollection={selectedCollection ? () => removeGameFromCollection(game.id) : undefined}
                    resolveImageSrc={resolveImageSrc}
                  />
                  {libraryDrag?.active && (
                    <div aria-hidden="true" className={`pointer-events-none absolute inset-0 z-20 rounded-xl border border-dashed ${isProjected ? "border-white/90 bg-white/[0.12] shadow-[0_0_34px_rgba(255,255,255,0.22)]" : isHovered ? "border-white/75 bg-white/[0.075]" : "border-white/25 bg-black/[0.04]"}`}>
                      <span className="absolute left-1.5 top-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-white/75">{pick("Avant", "Before")}</span>
                      <span className="absolute bottom-1.5 right-1.5 rounded bg-black/65 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-white/75">{pick("Après", "After")}</span>
                      <span className="absolute left-0 right-0 top-1/2 border-t border-dashed border-white/30" />
                      <span className="absolute bottom-0 top-0 left-1/2 border-l border-dashed border-white/30" />
                    </div>
                  )}
                  {isProjected && <span className="pointer-events-none absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/50 bg-black/75 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-wider text-white shadow-xl">{pick("Position prévue", "Drop preview")}</span>}
                </motion.div>
              );
              })}
              {libraryDrag?.active && <motion.div layout data-library-reorder-end className="flex aspect-[2/3] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-white/45 bg-white/[0.035] text-white/55">
                <Plus className="h-6 w-6" />
                <span className="text-center text-[10px] font-semibold uppercase tracking-wider">{pick("Fin de grille", "End of grid")}</span>
              </motion.div>}
            </div>
          ) : (
            <div ref={libraryGridRef} className="flex flex-col gap-1 pb-6">
              {visibleGamesDuringDrag.map((game) => {
                const running = runningGameIds.has(game.id);
                const isUninstalledSteam = game.source === "steam" && !game.install_dir;
                const iconSrc = resolveImageSrc(game.cover_url || game.icon_url || game.hero_url) || fallbackArt(game);
                return (
                  <div
                    key={game.id}
                    data-library-reorder-id={game.id}
                    draggable={false}
                    onPointerDown={(event) => startManualDrag(event, game)}
                    onClickCapture={swallowLibraryClick}
                    onDragStart={(event) => event.preventDefault()}
                    data-pad-library-card
                    data-game-id={game.id}
                    data-game-name={game.name}
                    tabIndex={0}
                    aria-label={game.name}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onSelectGame(game);
                        onClose();
                      }
                    }}
                    style={{ contentVisibility: "auto", containIntrinsicSize: "auto 56px" }}
                    onClick={() => {
                      onSelectGame(game);
                      onClose();
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (running) onStopGame(game);
                      else onPlayGame(game);
                    }}
                    className={`group relative flex items-center gap-4 px-3 py-2 rounded-xl hover:px-4 hover:py-3 hover:bg-white/[0.08] cursor-pointer select-none transition-all duration-150 ${canReorderManually ? "cursor-grab active:cursor-grabbing touch-none" : ""} ${libraryDrag?.active && libraryDrag.sourceId === game.id ? "z-10 scale-[0.99] opacity-65" : ""}`}
                  >
                    <div data-library-poster className="w-9 h-9 group-hover:w-14 group-hover:h-14 rounded-lg bg-zinc-900 overflow-hidden shrink-0 flex items-center justify-center transition-all duration-150">
                      <img
                        src={iconSrc}
                        alt=""
                        draggable={false}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    </div>

                    <div className="flex-1 min-w-0 flex items-center gap-3">
                      <span className="text-sm font-medium text-white/85 group-hover:text-base group-hover:font-semibold group-hover:text-white truncate transition-all duration-150">
                        {game.name}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white/[0.07] text-[10px] font-semibold uppercase text-white/60 group-hover:text-white/85 shrink-0">
                        {PLATFORM_LABELS[game.source]}
                      </span>
                      {isUninstalledSteam && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-400/10 text-[10px] font-semibold text-amber-300 shrink-0">
                          {pick("Non installé", "Not installed")}
                        </span>
                      )}
                    </div>

                    <span className="hidden sm:inline text-xs font-mono text-white/45 group-hover:text-white/75 tabular-nums w-20 text-right shrink-0">
                      {game.size_on_disk > 0 ? formatSize(game.size_on_disk) : "—"}
                    </span>

                    <span className="text-xs font-mono text-white/60 group-hover:text-white tabular-nums w-20 text-right shrink-0">
                      {game.playtime_minutes > 0 ? formatPlaytime(game.playtime_minutes) : "—"}
                    </span>

                    <div className="flex items-center justify-end gap-1.5 shrink-0">
                      {selectedCollection && <button type="button" onClick={(event) => { event.stopPropagation(); removeGameFromCollection(game.id); }} title={pick("Retirer de cette collection", "Remove from this collection")} className="flex h-8 w-8 items-center justify-center rounded-full text-white/40 hover:bg-white/10 hover:text-white"><FolderMinus className="h-3.5 w-3.5" /></button>}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(game);
                        }}
                        title={game.is_favorite ? tr("Retirer des favoris") : tr("Ajouter aux favoris")}
                        className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
                          game.is_favorite
                            ? "text-amber-400"
                            : "text-white/35 opacity-0 group-hover:opacity-100 hover:text-white"
                        }`}
                      >
                        <Star className={`w-3.5 h-3.5 ${game.is_favorite ? "fill-amber-400" : ""}`} />
                      </button>
                      <button
                        type="button"
                        title={isUninstalledSteam ? pick("Installer via Steam", "Install via Steam") : undefined}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (running) onStopGame(game);
                          else onPlayGame(game);
                        }}
                        className={`h-8 px-3.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 transition-all duration-150 ${
                          running
                            ? "bg-white/20 text-white hover:bg-white/30"
                            : "bg-white text-zinc-950 opacity-0 group-hover:opacity-100 hover:bg-zinc-100"
                        }`}
                      >
                        {running ? (
                          <>
                            <Square className="w-2.5 h-2.5 fill-current" />
                            <span>{pick("Stop", "Stop", "Detener", "Stop")}</span>
                          </>
                        ) : (
                          <>
                            {isUninstalledSteam ? <Download className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5 fill-current" />}
                            <span>{isUninstalledSteam ? pick("Installer", "Install") : pick("Jouer", "Play", "Jugar", "Spielen")}</span>
                          </>
                        )}
                      </button>
                    </div>
                    {libraryDrag?.active && (
                      <div aria-hidden="true" className={`pointer-events-none absolute inset-0 z-20 rounded-xl border border-dashed ${libraryDrag.sourceId === game.id ? "border-white/90 bg-white/[0.12] shadow-[0_0_28px_rgba(255,255,255,0.2)]" : libraryDrag.hoveredId === game.id ? "border-white/75 bg-white/[0.07]" : "border-white/25 bg-black/[0.035]"}`}>
                        <span className="absolute left-3 top-1 rounded bg-black/65 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-white/75">{pick("Avant", "Before")}</span>
                        <span className="absolute bottom-1 right-3 rounded bg-black/65 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-white/75">{pick("Après", "After")}</span>
                        <span className="absolute left-0 right-0 top-1/2 border-t border-dashed border-white/30" />
                      </div>
                    )}
                  </div>
                );
              })}
              {libraryDrag?.active && <div data-library-reorder-end className="flex h-16 items-center justify-center rounded-xl border-2 border-dashed border-white/45 bg-white/[0.035] text-[10px] font-semibold uppercase tracking-wider text-white/55">{pick("Déposer après le dernier jeu", "Drop after the last game")}</div>}
            </div>
          )}
        </div>
      </div>
      {libraryDrag?.active && createPortal(
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[120] -rotate-2 overflow-hidden rounded-lg border-2 border-dashed border-white/85 bg-black/75 shadow-[0_18px_55px_rgba(0,0,0,0.75)] opacity-80"
          style={{
            left: libraryDrag.x - libraryDrag.grabX,
            top: libraryDrag.y - libraryDrag.grabY,
            width: Math.min(112, libraryDrag.width),
            height: Math.min(168, libraryDrag.height),
          }}
        >
          <img src={libraryDrag.sourceImage} alt="" draggable={false} className="h-full w-full object-cover" />
          <span className="absolute inset-x-0 bottom-0 bg-black/75 px-1.5 py-1 text-center text-[9px] font-semibold text-white">{pick("Déplacement", "Moving")}</span>
        </div>,
        document.body
      )}
    </motion.section>
  );
}

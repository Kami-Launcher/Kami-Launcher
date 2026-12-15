import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { AnimatePresence, motion } from "framer-motion";
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  Image as ImageIcon,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Minus,
  Play,
  RefreshCw,
  RotateCcw,
  GripVertical,
  Search,
  User,
  X,
} from "lucide-react";
import type {
  Game,
  ProfileAccentRing,
  ProfileCustomization,
  ProfileStatusMode,
  SteamProfile,
} from "../types";
import { personaStateLabel, resolveImageSrc } from "../lib/tauri";
import { PLATFORM_LABELS } from "../lib/platforms";
import { fallbackArt } from "../lib/fallbackArt";
import { useDockDrag } from "./DockDragLayer";
import { DockItemSlot } from "./DockZones";
import { getActiveLanguage, pickText, useI18n } from "../lib/i18n";

interface TopBarProps {
  quickGames: Game[];
  allGames: Game[];
  selectedGameId: string | null;
  profile: SteamProfile | null;
  profileCustom?: ProfileCustomization;
  socialLoading: boolean;
  showGameAndProfile?: boolean;
  showFavorites?: boolean;
  showProfile?: boolean;
  heroScrolled?: boolean;
  onSelectGame: (game: Game) => void;
  onPlayGame: (game: Game) => void;
  onOpenLibrary: () => void;
  onRefreshSocial: () => void;
  onUpdateProfileCustom: (next: ProfileCustomization) => Promise<void>;
}

type PickFn = (fr: string, en: string, es?: string, de?: string) => string;

const DEFAULT_PROFILE_CUSTOM: ProfileCustomization = {
  display_name: "",
  avatar_path: "",
  banner_path: "",
  status_mode: "auto",
  status_text: "",
  accent_ring: "none",
};

const RING_CLASSES: Record<ProfileAccentRing, string> = {
  none: "",
  white: "ring-2 ring-white/90",
  emerald: "ring-2 ring-emerald-400",
  sky: "ring-2 ring-sky-400",
  amber: "ring-2 ring-amber-400",
  violet: "ring-2 ring-violet-400",
};

const RING_SWATCHES: { id: ProfileAccentRing; label: string; bg: string }[] = [
  { id: "none", label: "Aucun", bg: "bg-zinc-800 border border-white/20" },
  { id: "white", label: "Blanc", bg: "bg-white" },
  { id: "emerald", label: "Vert", bg: "bg-emerald-400" },
  { id: "sky", label: "Bleu", bg: "bg-sky-400" },
  { id: "amber", label: "Ambre", bg: "bg-amber-400" },
  { id: "violet", label: "Violet", bg: "bg-violet-400" },
];

const STATUS_MODES: { id: ProfileStatusMode; label: string; dot: string }[] = [
  { id: "auto", label: "Auto", dot: "bg-zinc-400" },
  { id: "online", label: "En ligne", dot: "bg-emerald-400" },
  { id: "busy", label: "Occupé", dot: "bg-rose-400" },
  { id: "away", label: "Absent", dot: "bg-amber-400" },
  { id: "offline", label: "Hors ligne", dot: "bg-zinc-500" },
];

function ringLabel(id: ProfileAccentRing, pick: PickFn): string {
  switch (id) {
    case "white":
      return pick("Blanc", "White", "Blanco", "Weiß");
    case "emerald":
      return pick("Vert", "Green", "Verde", "Grün");
    case "sky":
      return pick("Bleu", "Blue", "Azul", "Blau");
    case "amber":
      return pick("Ambre", "Amber", "Ámbar", "Bernstein");
    case "violet":
      return pick("Violet", "Violet", "Violeta", "Violett");
    default:
      return pick("Aucun", "None", "Ninguno", "Keiner");
  }
}

function modeLabel(id: ProfileStatusMode, pick: PickFn): string {
  switch (id) {
    case "online":
      return pick("En ligne", "Online", "En línea", "Online");
    case "busy":
      return pick("Occupé", "Busy", "Ocupado", "Beschäftigt");
    case "away":
      return pick("Absent", "Away", "Ausente", "Abwesend");
    case "offline":
      return pick("Hors ligne", "Offline", "Desconectado", "Offline");
    default:
      return "Auto";
  }
}

function resolveStatusDisplay(
  profile: SteamProfile | null,
  custom: ProfileCustomization
): { dotClass: string; text: string } {
  const lang = getActiveLanguage();
  const pk: PickFn = (fr, en, es, de) => pickText(lang, fr, en, es, de);
  const manualText = custom.status_text.trim();
  if (custom.status_mode !== "auto") {
    switch (custom.status_mode) {
      case "online":
        return { dotClass: "bg-emerald-400", text: manualText || modeLabel("online", pk) };
      case "busy":
        return { dotClass: "bg-rose-400", text: manualText || modeLabel("busy", pk) };
      case "away":
        return { dotClass: "bg-amber-400", text: manualText || modeLabel("away", pk) };
      case "offline":
        return { dotClass: "bg-zinc-500", text: manualText || modeLabel("offline", pk) };
    }
  }

  const isInGame = Boolean(profile?.game_extra_info);
  const isOnline = (profile?.persona_state ?? 0) > 0;
  const dotClass = isInGame
    ? "bg-emerald-400"
    : isOnline
      ? "bg-sky-400"
      : "bg-zinc-500";
  const text =
    manualText ||
    (profile
      ? personaStateLabel(profile.persona_state, profile.game_extra_info)
      : pk("Détection...", "Detecting...", "Detectando...", "Erkennung..."));
  return { dotClass, text };
}

function GameDockIcon({
  game,
  isSelected,
  onClick,
}: {
  game: Game;
  isSelected: boolean;
  onClick: () => void;
}) {
  const [imgIdx, setImgIdx] = useState(0);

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
    <div data-game-id={game.id} data-game-name={game.name} className="relative group/dockitem">
      <button
        type="button"
        onClick={onClick}
        aria-label={game.name}
        className={`relative w-7 h-7 rounded-full overflow-hidden transition-opacity duration-150 flex items-center justify-center bg-zinc-900 ${
          isSelected
            ? "ring-2 ring-white/85 opacity-100"
            : "opacity-70 hover:opacity-100"
        }`}
      >
        {activeSrc ? (
          <img
            src={activeSrc}
            alt={game.name}
            decoding="async"
            onError={() => setImgIdx((prev) => prev + 1)}
            className="w-full h-full object-cover"
          />
        ) : (
          <Gamepad2 className="w-4 h-4 text-white/60" strokeWidth={1.75} />
        )}
      </button>

      {/* Stylized hover tooltip */}
      <div className="pointer-events-none opacity-0 group-hover/dockitem:opacity-100 transition-opacity duration-150 absolute top-11 left-1/2 -translate-x-1/2 z-50 whitespace-nowrap px-2.5 py-1 rounded-lg bg-black border border-white/10 text-[11px] font-medium text-white shadow-2xl">
        {game.name}
      </div>
    </div>
  );
}

export function TopBar({
  quickGames,
  allGames,
  selectedGameId,
  profile,
  profileCustom,
  socialLoading,
  showGameAndProfile = true,
  showFavorites = true,
  showProfile = true,
  heroScrolled = false,
  onSelectGame,
  onPlayGame,
  onOpenLibrary,
  onRefreshSocial,
  onUpdateProfileCustom,
}: TopBarProps) {
  const { pick } = useI18n();
  const [profileOpen, setProfileOpen] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [draft, setDraft] = useState<ProfileCustomization>(
    profileCustom ?? DEFAULT_PROFILE_CUSTOM
  );
  const profileContainerRef = useRef<HTMLDivElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [dockPortalContainer, setDockPortalContainer] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setDockPortalContainer(document.getElementById("game-launcher-app-shell"));
  }, []);
  // The saved dock position is normalized to the actual launcher shell, not the window screen.
  const [quickDockPosition, setQuickDockPosition] = useState<{ x: number; y: number } | null>(() => {
    try {
      const saved = localStorage.getItem("game_launcher_secondary_dock_position");
      if (!saved) return null;
      const parsed = JSON.parse(saved) as { x?: number; y?: number; viewportWidth?: number; viewportHeight?: number };
      if (typeof parsed.x !== "number" || typeof parsed.y !== "number") return null;
      if (typeof parsed.viewportWidth === "number" && parsed.viewportWidth > 0 && typeof parsed.viewportHeight === "number" && parsed.viewportHeight > 0) {
        return { x: parsed.x / parsed.viewportWidth, y: parsed.y / parsed.viewportHeight };
      }
      if (parsed.x >= 0 && parsed.x <= 1 && parsed.y >= 0 && parsed.y <= 1) {
        return { x: parsed.x, y: parsed.y };
      }
      return { x: parsed.x / Math.max(1, window.innerWidth), y: parsed.y / Math.max(1, window.innerHeight) };
    } catch { return null; }
  });
  const quickDockElementRef = useRef<HTMLDivElement>(null);
  const quickDockDragTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quickDockPointerStart = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const quickDockDragging = useRef(false);
  const quickDockDragReady = useRef(false);
  const suppressQuickDockClick = useRef(false);
  const handleQuickDockPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !dockPortalContainer) return;
    const dockElement = event.currentTarget;
    const rect = dockElement.getBoundingClientRect();
    const containerRect = dockPortalContainer.getBoundingClientRect();
    quickDockPointerStart.current = {
      x: event.clientX - containerRect.left,
      y: event.clientY - containerRect.top,
      left: rect.left - containerRect.left,
      top: rect.top - containerRect.top,
    };
    // Do not capture on pointer-down: it retargets clicks from child buttons to the dock.
    // Arm dragging after a hold, then capture only once the pointer actually moves.
    quickDockDragReady.current = false;
    quickDockDragTimer.current = setTimeout(() => {
      quickDockDragReady.current = true;
    }, 500);
  };
  const handleQuickDockPointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const start = quickDockPointerStart.current;
    if (!start || !dockPortalContainer) return;
    const containerRect = dockPortalContainer.getBoundingClientRect();
    const pointerX = event.clientX - containerRect.left;
    const pointerY = event.clientY - containerRect.top;

    if (!quickDockDragging.current) {
      if (!quickDockDragReady.current) return;
      // A hold alone is still a click; require a small real movement to start dragging.
      if (Math.hypot(pointerX - start.x, pointerY - start.y) < 4) return;
      quickDockDragging.current = true;
      suppressQuickDockClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const width = Math.max(1, containerRect.width);
    const height = Math.max(1, containerRect.height);
    const maxLeft = Math.max(0, width - rect.width);
    const maxTop = Math.max(0, height - rect.height);
    const left = Math.max(0, Math.min(maxLeft, start.left + pointerX - start.x));
    const top = Math.max(0, Math.min(maxTop, start.top + pointerY - start.y));
    setQuickDockPosition({ x: left / width, y: top / height });
  };
  const handleQuickDockPointerUp = () => {
    if (quickDockDragTimer.current) clearTimeout(quickDockDragTimer.current);
    quickDockDragTimer.current = null;
    quickDockDragReady.current = false;
    quickDockPointerStart.current = null;
    quickDockDragging.current = false;
    setQuickDockPosition((position) => {
      if (position) {
        try { localStorage.setItem("game_launcher_secondary_dock_position", JSON.stringify(position)); } catch {}
      }
      return position;
    });
    window.setTimeout(() => { suppressQuickDockClick.current = false; }, 0);
  };
  useEffect(() => {
    if (!dockPortalContainer) return;
    const clampDockToShell = () => {
      if (quickDockDragging.current) return;
      const shellRect = dockPortalContainer.getBoundingClientRect();
      const dockRect = quickDockElementRef.current?.getBoundingClientRect();
      if (!dockRect || shellRect.width <= 0 || shellRect.height <= 0) return;
      const maxX = Math.max(0, shellRect.width - dockRect.width) / shellRect.width;
      const maxY = Math.max(0, shellRect.height - dockRect.height) / shellRect.height;
      setQuickDockPosition((position) => {
        if (!position) return position;
        const next = { x: Math.max(0, Math.min(maxX, position.x)), y: Math.max(0, Math.min(maxY, position.y)) };
        if (Math.abs(next.x - position.x) < 0.0001 && Math.abs(next.y - position.y) < 0.0001) return position;
        try { localStorage.setItem("game_launcher_secondary_dock_position", JSON.stringify(next)); } catch {}
        return next;
      });
    };
    clampDockToShell();
    const observer = new ResizeObserver(clampDockToShell);
    observer.observe(dockPortalContainer);
    window.addEventListener("resize", clampDockToShell);
    return () => { observer.disconnect(); window.removeEventListener("resize", clampDockToShell); };
  }, [dockPortalContainer]);
  useEffect(() => {
    const resetDockPosition = () => {
      try { localStorage.removeItem("game_launcher_secondary_dock_position"); } catch {}
      setQuickDockPosition(null);
    };
    window.addEventListener("game-launcher:reset-secondary-dock-position", resetDockPosition);
    return () => window.removeEventListener("game-launcher:reset-secondary-dock-position", resetDockPosition);
  }, []);
  // Keep the secondary dock clear of the whole top bar (search, profile, window buttons).
  // A margin is used so the position saved by the user is left untouched.
  const headerRef = useRef<HTMLElement>(null);
  const searchDrag = useDockDrag("search");
  // Publish the width of the top-right group so the top zones stop before it.
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const publish = () => document.documentElement.style.setProperty("--gl-header-w", `${Math.round(header.getBoundingClientRect().width)}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    let frame = 0;
    const avoidTopBar = () => {
      const dock = quickDockElementRef.current;
      const header = headerRef.current;
      if (!dock || !header || !dockPortalContainer) return;
      const shell = dockPortalContainer.getBoundingClientRect();
      const box = header.getBoundingClientRect();
      const left = shell.left + dock.offsetLeft - (parseFloat(dock.style.marginLeft) || 0);
      const top = shell.top + dock.offsetTop - (parseFloat(dock.style.marginTop) || 0);
      const overlaps = top < box.bottom + 8 && top + dock.offsetHeight > box.top - 8
        && left + dock.offsetWidth > box.left - 12;
      let shiftX = overlaps ? left + dock.offsetWidth - (box.left - 12) : 0;
      let shiftY = 0;
      // Not enough room between the logo and the top bar: go underneath instead.
      if (overlaps && left - shiftX < shell.left + 170) {
        shiftX = 0;
        shiftY = box.bottom + 8 - top;
      }
      dock.style.marginLeft = `${-shiftX}px`;
      dock.style.marginTop = `${shiftY}px`;
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(avoidTopBar);
    };
    schedule();
    const observer = new ResizeObserver(schedule);
    if (dockPortalContainer) observer.observe(dockPortalContainer);
    if (quickDockElementRef.current) observer.observe(quickDockElementRef.current);
    if (headerRef.current) observer.observe(headerRef.current);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
    };
  });

  const activeCustom = profileCustom ?? DEFAULT_PROFILE_CUSTOM;

  useEffect(() => {
    setDraft(activeCustom);
  }, [
    activeCustom.display_name,
    activeCustom.avatar_path,
    activeCustom.banner_path,
    activeCustom.status_mode,
    activeCustom.status_text,
    activeCustom.accent_ring,
  ]);

  useEffect(() => {
    if (!profileOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        profileContainerRef.current &&
        !profileContainerRef.current.contains(e.target as Node)
      ) {
        setProfileOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setProfileOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [profileOpen]);

  useEffect(() => {
    if (!showGameAndProfile) {
      setProfileOpen(false);
      setSearchOpen(false);
    }
  }, [showGameAndProfile]);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onGlobalKey);
    return () => window.removeEventListener("keydown", onGlobalKey);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setSearchOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [searchOpen]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allGames.slice(0, 8);
    return allGames
      .filter(
        (g) =>
          g.name.toLowerCase().includes(q) ||
          PLATFORM_LABELS[g.source].toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [allGames, searchQuery]);

  const effectiveAvatar = resolveImageSrc(
    activeCustom.avatar_path || profile?.avatar_url
  );
  const effectiveName =
    activeCustom.display_name.trim() || profile?.persona_name || "Steam";
  const effectiveRingClass =
    RING_CLASSES[activeCustom.accent_ring] ?? RING_CLASSES.none;
  const effectiveStatus = resolveStatusDisplay(profile, activeCustom);

  const draftAvatar = resolveImageSrc(draft.avatar_path || profile?.avatar_url);
  const draftBanner = resolveImageSrc(draft.banner_path);
  const draftName = draft.display_name.trim() || profile?.persona_name || "Steam";
  const draftRingClass = RING_CLASSES[draft.accent_ring] ?? RING_CLASSES.none;
  const draftStatus = resolveStatusDisplay(profile, draft);

  const handleBrowseImage = async (target: "avatar_path" | "banner_path") => {
    const selected = await open({
      multiple: false,
      title:
        target === "avatar_path"
          ? "Choisir un avatar personnalisé"
          : "Choisir une bannière de profil",
      filters: [
        { name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] },
      ],
    });
    if (typeof selected === "string" && selected) {
      setDraft((prev) => ({ ...prev, [target]: selected }));
    }
  };

  const handleSaveProfile = async () => {
    setSavingProfile(true);
    try {
      await onUpdateProfileCustom(draft);
      setProfileOpen(false);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleResetProfile = async () => {
    setSavingProfile(true);
    try {
      setDraft(DEFAULT_PROFILE_CUSTOM);
      await onUpdateProfileCustom(DEFAULT_PROFILE_CUSTOM);
      setProfileOpen(false);
    } finally {
      setSavingProfile(false);
    }
  };

  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const currentWindow = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    void currentWindow.isFullscreen().then(setIsFullscreen).catch(() => undefined);
    void currentWindow.onResized(() => {
      void currentWindow.isFullscreen().then(setIsFullscreen).catch(() => undefined);
    }).then((dispose) => { unlisten = dispose; });
    return () => unlisten?.();
  }, []);

  const toggleFullscreen = async () => {
    const currentWindow = getCurrentWindow();
    try {
      const next = !(await currentWindow.isFullscreen());
      await currentWindow.setFullscreen(next);
      setIsFullscreen(next);
    } catch (error) {
      console.error("Could not toggle fullscreen:", error);
    }
  };

  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.key === "F11") {
        event.preventDefault();
        void toggleFullscreen();
      } else if (event.key === "Escape" && isFullscreen) {
        event.preventDefault();
        void getCurrentWindow().setFullscreen(false).then(() => setIsFullscreen(false));
      }
    };
    window.addEventListener("keydown", onWindowKeyDown);
    return () => window.removeEventListener("keydown", onWindowKeyDown);
  }, [isFullscreen]);

  const handleMinimize = () => {
    void getCurrentWindow().minimize();
  };

  const handleClose = () => {
    void getCurrentWindow().close();
  };

  return (
    <>
      {/* Transparent Frameless Window Drag Strip */}
      <div
        data-tauri-drag-region
        className="fixed top-0 inset-x-0 h-14 z-30 select-none"
      />

      {/* Home search: a movable element placed in one of the top zones */}
        {showGameAndProfile && (
          <>
            {searchDrag.layer}
            <DockItemSlot item="search">
              {(zone) => (
          <div ref={searchContainerRef} className="pointer-events-auto relative">
            <div
              className={`gl-nav-dock h-11 flex items-center gap-2 px-3.5 rounded-full bg-black border border-white/10 focus-within:border-white/30 shadow-[0_10px_30px_rgba(0,0,0,0.65)] transition-all duration-200 ${
                heroScrolled || searchOpen || searchQuery ? "w-64" : "w-48"
              }`}
            >
              <button
                type="button"
                onPointerDown={searchDrag.start}
                aria-label="Déplacer la recherche"
                title="Déplacer la recherche (glisse vers une zone du haut)"
                className="cursor-grab active:cursor-grabbing text-white/30 hover:text-white/80 touch-none shrink-0"
              >
                <GripVertical className="w-3.5 h-3.5" />
              </button>
              <Search className="w-3.5 h-3.5 text-white/45 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSearchOpen(false);
                    searchInputRef.current?.blur();
                  } else if (e.key === "Enter" && searchResults.length > 0) {
                    onSelectGame(searchResults[0]);
                    setSearchOpen(false);
                  }
                }}
                placeholder={pick(
                  `Rechercher (${allGames.length})...`,
                  `Search (${allGames.length})...`,
                  `Buscar (${allGames.length})...`,
                  `Suchen (${allGames.length})...`
                )}
                className="w-full bg-transparent text-xs text-white placeholder:text-white/40 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="text-white/45 hover:text-white shrink-0"
                  aria-label="Clear"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {searchOpen && (
              <div className={`absolute top-[52px] ${zone === "top-left" ? "left-0" : zone === "top-center" ? "left-1/2 -translate-x-1/2" : "right-0"} w-80 max-h-96 overflow-y-auto rounded-2xl bg-black border border-white/15 shadow-[0_24px_64px_rgba(0,0,0,0.88)] p-1.5 z-50`}>
                <div className="px-2.5 py-1.5 flex items-center justify-between text-[10px] uppercase tracking-wider text-white/40">
                  <span>
                    {searchQuery.trim()
                      ? pick(`${searchResults.length} résultat(s)`, `${searchResults.length} match(es)`)
                      : pick("Tous tes jeux", "All your games")}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchOpen(false);
                      onOpenLibrary();
                    }}
                    className="text-white/65 hover:text-white underline"
                  >
                    {pick("Bibliothèque →", "Library →")}
                  </button>
                </div>
                {searchResults.length === 0 ? (
                  <div className="px-3 py-5 text-center text-xs text-white/45">
                    {pick("Aucun jeu trouvé", "No games found")}
                  </div>
                ) : (
                  <div className="flex flex-col gap-0.5">
                    {searchResults.map((game) => {
                      const thumb =
                        resolveImageSrc(game.icon_url || game.cover_url || game.hero_url) ||
                        fallbackArt(game);
                      return (
                        <div
                          key={game.id}
                          data-game-id={game.id}
                          data-game-name={game.name}
                          className="group flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-white/[0.08] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectGame(game);
                              setSearchOpen(false);
                            }}
                            className="flex-1 min-w-0 flex items-center gap-2.5 text-left"
                          >
                            <div className="w-7 h-7 rounded-lg bg-zinc-900 overflow-hidden shrink-0">
                              <img src={thumb} alt="" className="w-full h-full object-cover" />
                            </div>
                            <span className="text-xs font-medium text-white truncate flex-1">
                              {game.name}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9px] font-semibold uppercase text-white/70 shrink-0">
                              {PLATFORM_LABELS[game.source]}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onPlayGame(game);
                              setSearchOpen(false);
                            }}
                            title={pick("Lancer", "Play")}
                            className="opacity-0 group-hover:opacity-100 w-7 h-7 rounded-full bg-white text-zinc-950 flex items-center justify-center hover:bg-zinc-200 transition shrink-0"
                          >
                            <Play className="w-3 h-3 fill-current ml-0.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
              )}
            </DockItemSlot>
          </>
        )}

      {/* Aligned Top-Right Pills + Home Search + Discreet Window Controls */}
      <header ref={headerRef} className="fixed top-4 right-5 z-40 flex items-center gap-2.5 pointer-events-none">



        {showGameAndProfile && showProfile && (
          <div ref={profileContainerRef} className="pointer-events-auto relative">
            <div
              role="button"
              tabIndex={0}
              onClick={() => setProfileOpen((v) => !v)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setProfileOpen((v) => !v);
                }
              }}
              title={pick("Personnaliser le profil", "Customize profile", "Personalizar perfil", "Profil anpassen")}
              className="gl-nav-dock h-11 flex items-center gap-2.5 pl-2.5 pr-4 rounded-full bg-black border-0 shadow-[0_10px_30px_rgba(0,0,0,0.65)] cursor-pointer hover:bg-zinc-950 transition-colors"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRefreshSocial();
                }}
                title={pick("Actualiser le statut Steam", "Refresh Steam status", "Actualizar estado de Steam", "Steam-Status aktualisieren")}
                className="w-6 h-6 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${socialLoading ? "animate-spin" : ""}`}
                />
              </button>

              <div className="flex items-center gap-2.5 text-left">
                <div className="relative w-7 h-7 rounded-full overflow-visible shrink-0">
                  <div
                    className={`w-7 h-7 rounded-full overflow-hidden bg-zinc-800 ${effectiveRingClass}`}
                  >
                    {effectiveAvatar ? (
                      <img
                        src={effectiveAvatar}
                        alt={effectiveName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-white/65">
                        <User className="w-3.5 h-3.5" />
                      </div>
                    )}
                  </div>
                  {(profile || activeCustom.status_mode !== "auto") && (
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-black ${effectiveStatus.dotClass}`}
                    />
                  )}
                </div>

                <div className="flex flex-col leading-tight">
                  <span className="text-xs font-semibold text-white max-w-[130px] truncate">
                    {effectiveName}
                  </span>
                  <span className="text-[10px] text-white/65 flex items-center gap-1 max-w-[140px] truncate">
                    <span
                      className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${effectiveStatus.dotClass}`}
                    />
                    <span className="truncate">{effectiveStatus.text}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Profile Customization Popover */}
            <AnimatePresence>
              {profileOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute right-0 top-[52px] z-50 w-[320px] rounded-2xl bg-black border border-white/10 shadow-[0_24px_64px_rgba(0,0,0,0.88)] overflow-hidden"
                >
                  {/* Live Banner Preview Header */}
                  <div className="relative h-16 bg-zinc-900 overflow-hidden">
                    {draftBanner ? (
                      <img
                        src={draftBanner}
                        alt="Bannière de profil"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-zinc-900 via-zinc-950 to-black" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />

                    <div className="absolute top-2 right-2 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleBrowseImage("banner_path")}
                        title={pick("Changer la bannière", "Change banner", "Cambiar banner", "Banner ändern")}
                        className="w-7 h-7 rounded-full bg-black/70 hover:bg-black text-white/80 hover:text-white flex items-center justify-center transition"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                      </button>
                      {draft.banner_path && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, banner_path: "" }))
                          }
                          title={pick("Retirer la bannière", "Remove banner", "Quitar banner", "Banner entfernen")}
                          className="w-7 h-7 rounded-full bg-black/70 hover:bg-black text-white/80 hover:text-white flex items-center justify-center transition"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Avatar & Identity Preview */}
                  <div className="px-4 pb-4 -mt-7 relative flex flex-col gap-3.5">
                    <div className="flex items-end gap-3">
                      <button
                        type="button"
                        onClick={() => void handleBrowseImage("avatar_path")}
                        title={pick("Choisir un avatar local", "Choose a local avatar", "Elegir avatar local", "Lokalen Avatar wählen")}
                        className="relative group/av w-14 h-14 rounded-full shrink-0 focus:outline-none"
                      >
                        <div
                          className={`w-14 h-14 rounded-full overflow-hidden bg-zinc-900 border-2 border-black ${draftRingClass}`}
                        >
                          {draftAvatar ? (
                            <img
                              src={draftAvatar}
                              alt={draftName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-white/60">
                              <User className="w-6 h-6" />
                            </div>
                          )}
                        </div>
                        <span className="absolute inset-0 rounded-full bg-black/60 opacity-0 group-hover/av:opacity-100 transition-opacity flex items-center justify-center text-white">
                          <Camera className="w-4 h-4" />
                        </span>
                        <span
                          className={`absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-black ${draftStatus.dotClass}`}
                        />
                      </button>

                      <div className="min-w-0 flex-1 pb-0.5">
                        <div className="text-sm font-semibold text-white truncate">
                          {draftName}
                        </div>
                        <div className="text-[11px] text-white/55 truncate">
                          {draftStatus.text}
                        </div>
                      </div>

                      {draft.avatar_path && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({ ...prev, avatar_path: "" }))
                          }
                          title={pick("Revenir à l'avatar Steam", "Back to Steam avatar", "Volver al avatar de Steam", "Zurück zum Steam-Avatar")}
                          className="mb-1 text-[10px] text-white/50 hover:text-white transition"
                        >
                          {pick("Avatar défaut", "Default avatar", "Avatar por defecto", "Standard-Avatar")}
                        </button>
                      )}
                    </div>

                    {/* Display Name Input */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-medium uppercase tracking-wider text-white/45">
                        {pick("Pseudo affiché", "Display name", "Nombre visible", "Anzeigename")}
                      </label>
                      <input
                        type="text"
                        value={draft.display_name}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            display_name: e.target.value,
                          }))
                        }
                        placeholder={profile?.persona_name ?? pick("Pseudo Steam", "Steam name", "Nombre de Steam", "Steam-Name")}
                        maxLength={32}
                        className="w-full h-8 px-3 rounded-lg bg-white/[0.06] border border-white/10 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-white/30 transition"
                      />
                    </div>

                    {/* Custom Status Text */}
                    <div className="flex flex-col gap-1">
                      <label className="text-[10px] font-medium uppercase tracking-wider text-white/45">
                        {pick("Statut personnalisé", "Custom status", "Estado personalizado", "Eigener Status")}
                      </label>
                      <input
                        type="text"
                        value={draft.status_text}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            status_text: e.target.value,
                          }))
                        }
                        placeholder={pick("Automatique (Steam / Jeu actif)", "Automatic (Steam / Active game)", "Automático (Steam / Juego activo)", "Automatisch (Steam / Aktives Spiel)")}
                        maxLength={48}
                        className="w-full h-8 px-3 rounded-lg bg-white/[0.06] border border-white/10 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-white/30 transition"
                      />
                    </div>

                    {/* Presence Mode Selector */}
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[10px] font-medium uppercase tracking-wider text-white/45">
                        {pick("Présence", "Presence", "Presencia", "Präsenz")}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {STATUS_MODES.map((m) => {
                          const active = draft.status_mode === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  status_mode: m.id,
                                }))
                              }
                              className={`inline-flex items-center gap-1.5 px-2.5 h-6 rounded-full text-[11px] font-medium transition ${
                                active
                                  ? "bg-white text-zinc-950 font-semibold"
                                  : "bg-white/[0.06] text-white/65 hover:text-white hover:bg-white/[0.12]"
                              }`}
                            >
                              {m.id !== "auto" && (
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${m.dot}`}
                                />
                              )}
                              <span>{modeLabel(m.id, pick)}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Accent Ring Selector */}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[10px] font-medium uppercase tracking-wider text-white/45">
                        {pick("Contour d'avatar", "Avatar ring", "Borde de avatar", "Avatar-Rahmen")}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {RING_SWATCHES.map((sw) => {
                          const active = draft.accent_ring === sw.id;
                          return (
                            <button
                              key={sw.id}
                              type="button"
                              onClick={() =>
                                setDraft((prev) => ({
                                  ...prev,
                                  accent_ring: sw.id,
                                }))
                              }
                              title={ringLabel(sw.id, pick)}
                              aria-label={ringLabel(sw.id, pick)}
                              className={`w-5 h-5 rounded-full ${sw.bg} transition-transform ${
                                active
                                  ? "ring-2 ring-white ring-offset-2 ring-offset-black scale-110"
                                  : "opacity-75 hover:opacity-100"
                              }`}
                            />
                          );
                        })}
                      </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                      <button
                        type="button"
                        disabled={savingProfile}
                        onClick={() => void handleResetProfile()}
                        className="inline-flex items-center gap-1.5 px-3 h-8 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-medium text-white/75 hover:text-white transition disabled:opacity-50"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{pick("Réinitialiser", "Reset", "Restablecer", "Zurücksetzen")}</span>
                      </button>

                      <button
                        type="button"
                        disabled={savingProfile}
                        onClick={() => void handleSaveProfile()}
                        className="inline-flex items-center gap-1.5 px-4 h-8 rounded-full bg-white hover:bg-zinc-100 text-[11px] font-semibold text-zinc-950 transition disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          {savingProfile
                            ? pick("Enregistrement...", "Saving...", "Guardando...", "Speichern...")
                            : pick("Enregistrer", "Save", "Guardar", "Speichern")}
                        </span>
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Discreet Frameless Window Controls */}
        <div className="pointer-events-auto gl-nav-dock h-11 flex items-center gap-0.5 px-1.5 rounded-full bg-black border-0 shadow-[0_10px_30px_rgba(0,0,0,0.65)]">
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            title={isFullscreen ? pick("Quitter le plein écran", "Exit fullscreen", "Salir de pantalla completa", "Vollbild verlassen") : pick("Plein écran", "Fullscreen", "Pantalla completa", "Vollbild")}
            aria-label={isFullscreen ? pick("Quitter le plein écran", "Exit fullscreen") : pick("Passer en plein écran", "Enter fullscreen")}
            className="w-8 h-8 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.85} /> : <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.85} />}
          </button>
          <button
            type="button"
            onClick={handleMinimize}
            title={pick("Minimiser", "Minimize", "Minimizar", "Minimieren")}
            aria-label={pick("Minimiser la fenêtre", "Minimize window", "Minimizar ventana", "Fenster minimieren")}
            className="w-8 h-8 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition"
          >
            <Minus className="w-3.5 h-3.5" strokeWidth={1.85} />
          </button>
          <button
            type="button"
            onClick={handleClose}
            title={pick("Fermer", "Close", "Cerrar", "Schließen")}
            aria-label={pick("Fermer la fenêtre", "Close window", "Cerrar ventana", "Fenster schließen")}
            className="w-8 h-8 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/15 transition"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.85} />
          </button>
        </div>
      </header>

        {dockPortalContainer && createPortal(
          <>
            <AnimatePresence initial={false}>
          {!showGameAndProfile && showFavorites && quickGames.length > 0 && (
            <motion.div
              key="topbar-quick-dock"
              initial={{ opacity: 0, y: -10, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              onPointerDown={handleQuickDockPointerDown}
              onPointerMove={handleQuickDockPointerMove}
              onPointerUp={handleQuickDockPointerUp}
              onPointerCancel={handleQuickDockPointerUp}
              onClickCapture={(event) => { if (suppressQuickDockClick.current) { event.preventDefault(); event.stopPropagation(); } }}
              title={pick("Maintenir 0,5 seconde puis déplacer le dock", "Hold for 0.5 seconds, then drag the dock")}
              style={quickDockPosition
                ? { position: "absolute", left: `${quickDockPosition.x * 100}%`, top: `${quickDockPosition.y * 100}%`, right: "auto" }
                : { position: "absolute", top: "1rem", right: "10rem", left: "auto" }}
              ref={quickDockElementRef}
              className="pointer-events-auto gl-nav-dock z-40 h-11 flex items-center gap-2 px-2.5 rounded-full bg-black border-0 shadow-[0_10px_30px_rgba(0,0,0,0.65)] cursor-grab active:cursor-grabbing select-none touch-none"
            >
            <button
              type="button"
              onClick={() => {
                const index = quickGames.findIndex((game) => game.id === selectedGameId);
                const current = index >= 0 ? index : 0;
                onSelectGame(quickGames[(current - 1 + quickGames.length) % quickGames.length]);
              }}
              disabled={quickGames.length < 2}
              aria-label={pick("Jeu précédent", "Previous game", "Juego anterior", "Vorheriges Spiel")}
              className="w-7 h-7 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 disabled:opacity-30 transition"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <div className="flex items-center gap-1.5">
              {quickGames.map((game) => (
                <GameDockIcon
                  key={game.id}
                  game={game}
                  isSelected={game.id === selectedGameId}
                  onClick={() => onSelectGame(game)}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                const index = quickGames.findIndex((game) => game.id === selectedGameId);
                const current = index >= 0 ? index : 0;
                onSelectGame(quickGames[(current + 1) % quickGames.length]);
              }}
              disabled={quickGames.length < 2}
              aria-label={pick("Jeu suivant", "Next game", "Siguiente juego", "Nächstes Spiel")}
              className="w-7 h-7 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 disabled:opacity-30 transition"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <div className="h-5 border-l border-white/10 mx-0.5" />
            <button
              type="button"
              onClick={onOpenLibrary}
              title={pick("Voir toute la bibliothèque", "View full library", "Ver toda la biblioteca", "Gesamte Bibliothek anzeigen")}
              aria-label={pick("Bibliothèque complète", "Full library", "Biblioteca completa", "Gesamte Bibliothek")}
              className="w-8 h-8 rounded-full flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition"
            >
              <LayoutGrid className="w-4 h-4" strokeWidth={1.75} />
            </button>
            </motion.div>
          )}
        </AnimatePresence>
          </>,
          dockPortalContainer
        )}

    </>
  );
}

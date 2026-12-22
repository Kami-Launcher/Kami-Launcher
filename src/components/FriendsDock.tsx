import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Gamepad2, GripHorizontal, GripVertical, Search, Star, User, Users, X } from "lucide-react";
import type { SteamProfile } from "../types";
import { personaStateLabel, resolveImageSrc } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { isTop, isVertical, setFriendsCount, useDockLayout, type Zone } from "../lib/dockLayout";
import { useDockDrag } from "./DockDragLayer";
import { DockItemSlot } from "./DockZones";
import { DockMenu, MenuCheck, MenuChoices, menuItemClass, useDockMenu } from "./DockMenu";
import { useLocalPref } from "../lib/localPref";

interface FriendsDockProps {
  friends: SteamProfile[];
  allFriends: SteamProfile[];
  /** Switches the friends dock off (same setting as in the settings page). */
  onHide?: () => void;
}

function FriendAvatar({
  friend,
  onClick,
  zone,
  favorite,
  onToggleFavorite,
}: {
  friend: SteamProfile;
  onClick: (friend: SteamProfile) => void;
  zone: Zone;
  favorite: boolean;
  onToggleFavorite: (friend: SteamProfile) => void;
}) {
  const { pick } = useI18n();
  const menu = useDockMenu();
  const [failed, setFailed] = useState(false);
  const [tip, setTip] = useState<DOMRect | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const src = resolveImageSrc(friend.avatar_url);
  // The list scrolled under a still pointer: the old tooltip would stay stuck (and the avatar now under the
  // pointer would not show its own), so hide it while scrolling and show it again for whichever avatar is hovered once it stops.
  useEffect(() => {
    const hide = () => setTip(null);
    const recheck = () => {
      const el = buttonRef.current;
      setTip(el && el.matches(":hover") ? el.getBoundingClientRect() : null);
    };
    window.addEventListener("game-launcher:friends-scroll", hide);
    window.addEventListener("game-launcher:friends-scroll-end", recheck);
    return () => {
      window.removeEventListener("game-launcher:friends-scroll", hide);
      window.removeEventListener("game-launcher:friends-scroll-end", recheck);
    };
  }, []);
  const inGame = Boolean(friend.game_extra_info);
  const isOnline = friend.persona_state > 0;
  const dotClass = inGame
    ? "bg-emerald-400"
    : isOnline
      ? "bg-sky-400"
      : "bg-zinc-500";

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={() => onClick(friend)}
      onContextMenu={menu.onContextMenu}
      onMouseEnter={(event) => setTip(event.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => setTip(null)}
      aria-label={`Steam: ${friend.persona_name}`}
      className="group relative rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
    >
      <div className="w-8 h-8 rounded-full overflow-hidden bg-zinc-800 group-hover:scale-110 transition-transform">
        {src && !failed ? (
          <img
            src={src}
            alt={friend.persona_name}
            onError={() => setFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-white/60 text-xs font-semibold">
            {friend.persona_name.slice(0, 2).toUpperCase() || (
              <User className="w-4 h-4" />
            )}
          </div>
        )}
      </div>
      <span
        className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-black ${dotClass}`}
      />
      {favorite && <Star className="absolute -left-0.5 -top-0.5 h-3.5 w-3.5 fill-amber-300 text-amber-300 drop-shadow" />}
      <DockMenu pos={menu.pos} onClose={menu.close} title={friend.persona_name}>
        <button type="button" role="menuitem" onClick={() => { onToggleFavorite(friend); menu.close(); }} className={menuItemClass}>
          {favorite ? pick("Retirer des favoris", "Remove from favourites") : pick("Ajouter aux favoris", "Add to favourites")}
        </button>
        <button type="button" role="menuitem" onClick={() => { onClick(friend); menu.close(); }} className={menuItemClass}>
          {pick("Voir le profil Steam", "View Steam profile")}
        </button>
      </DockMenu>
      {tip &&
        createPortal(
          <span
            className="gl-nav-glass pointer-events-none fixed z-[96] whitespace-nowrap px-3 py-2 rounded-xl shadow-2xl text-left"
            style={{
              ...(isTop(zone)
                ? { top: tip.bottom + 10, left: tip.left + tip.width / 2, transform: "translateX(-50%)" }
                : zone === "right"
                  ? { top: tip.top + tip.height / 2, right: window.innerWidth - tip.left + 10, transform: "translateY(-50%)" }
                  : { top: tip.top + tip.height / 2, left: tip.right + 10, transform: "translateY(-50%)" }),
            }}
          >
            <span className="block text-xs font-semibold text-white">{friend.persona_name}</span>
            <span className="flex items-center gap-1.5 text-[11px] text-white/70 mt-0.5">
              <span className={`w-1.5 h-1.5 rounded-full ${dotClass}`} />
              {personaStateLabel(friend.persona_state, friend.game_extra_info)}
            </span>
          </span>,
          document.body
        )}
    </button>
  );
}

export function FriendsDock({ friends, allFriends, onHide }: FriendsDockProps) {
  const { pick } = useI18n();
  const layout = useDockLayout();
  const zone = layout.zones.friends;
  const vertical = isVertical(zone);
  const drag = useDockDrag("friends");
  const listRef = useRef<HTMLDivElement>(null);
  const scrollEndTimer = useRef(0);
  const [fade, setFade] = useState({ top: false, bottom: false });
  const [listOpen, setListOpen] = useState(false);
  const [favoriteIds, setFavoriteIds] = useLocalPref<string[]>("game-launcher.friend-favorites", []);
  const [onlyOnline, setOnlyOnline] = useLocalPref<boolean>("game-launcher.friends-online-only", false);
  const [profileMode, setProfileMode] = useLocalPref<"window" | "steam">("game-launcher.friend-profile-mode", "window");
  const dockMenu = useDockMenu();
  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const toggleFavorite = (friend: SteamProfile) =>
    setFavoriteIds(favoriteSet.has(friend.steam_id) ? favoriteIds.filter((id) => id !== friend.steam_id) : [...favoriteIds, friend.steam_id]);
  const [search, setSearch] = useState("");
  const completeFriends = allFriends.length > 0 ? allFriends : friends;
  const sortedFriends = useMemo(
    () =>
      [...completeFriends].sort((a, b) => {
        const aOnline = a.persona_state > 0 || a.game_extra_info ? 1 : 0;
        const bOnline = b.persona_state > 0 || b.game_extra_info ? 1 : 0;
        return bOnline - aOnline || a.persona_name.localeCompare(b.persona_name);
      }),
    [completeFriends]
  );
  const filteredFriends = sortedFriends.filter((friend) =>
    friend.persona_name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  );
  const favoriteFriends = filteredFriends.filter((friend) => favoriteSet.has(friend.steam_id));
  const others = filteredFriends.filter((friend) => !favoriteSet.has(friend.steam_id));
  const inGameFriends = others.filter((friend) => Boolean(friend.game_extra_info));
  const onlineFriends = others.filter(
    (friend) => !friend.game_extra_info && friend.persona_state > 0
  );
  const offlineFriends = others.filter(
    (friend) => friend.persona_state <= 0 && !friend.game_extra_info
  );

  const readRememberedSize = () => {
    try {
      const saved = localStorage.getItem("steam-profile-window-size");
      if (saved) {
        const parsed = JSON.parse(saved) as { width?: number; height?: number };
        if (
          Number.isFinite(parsed.width) &&
          Number.isFinite(parsed.height) &&
          (parsed.width ?? 0) >= 800 &&
          (parsed.height ?? 0) >= 450
        ) {
          return {
            width: Math.round(parsed.width!),
            height: Math.round(parsed.height!),
          };
        }
      }
    } catch {
      // Use the 16:9 default when saved dimensions are unavailable.
    }
    return { width: 1120, height: 630 };
  };

  const openSteamProfile = async (friend: SteamProfile) => {
    if (!/^\d+$/.test(friend.steam_id)) return;
    if (profileMode === "steam") {
      // Opens the profile in the Steam application itself; falls back to the in-launcher window if that fails.
      try {
        await openUrl(`steam://url/SteamIDPage/${friend.steam_id}`);
        return;
      } catch (error) {
        console.warn("Unable to open the Steam app, using the launcher window instead:", error);
      }
    }
    const label = `steam-profile-${friend.steam_id}`;
    const rememberedSize = readRememberedSize();

    try {
      const existing = await WebviewWindow.getByLabel(label);
      if (existing) {
        await existing.unmaximize();
        await existing.setSize(new LogicalSize(rememberedSize.width, rememberedSize.height));
        await existing.center();
        await existing.setFocus();
        return;
      }

      const profileWindow = new WebviewWindow(label, {
        url: `https://steamcommunity.com/profiles/${friend.steam_id}`,
        title: `${friend.persona_name} — Steam`,
        width: rememberedSize.width,
        height: rememberedSize.height,
        minWidth: 800,
        minHeight: 450,
        center: true,
        resizable: true,
        maximized: false,
        focus: true,
        decorations: true,
      });

      const persistWindowSize = async () => {
        try {
          const [physicalSize, scaleFactor] = await Promise.all([
            profileWindow.innerSize(),
            profileWindow.scaleFactor(),
          ]);
          const width = Math.round(physicalSize.width / scaleFactor);
          const height = Math.round(physicalSize.height / scaleFactor);
          if (width >= 800 && height >= 450) {
            localStorage.setItem(
              "steam-profile-window-size",
              JSON.stringify({ width, height })
            );
          }
        } catch (error) {
          console.warn("Unable to remember Steam profile window size:", error);
        }
      };

      // Persist dimensions while resizing. Do not subscribe to close-requested:
      // the native title-bar close action must remain fully handled by Tauri.
      void profileWindow.onResized(() => {
        void persistWindowSize();
      });
    } catch (error) {
      console.error("Unable to open Steam profile window:", error);
    }
  };

  const onlineCount = completeFriends.filter((friend) => friend.persona_state > 0 || Boolean(friend.game_extra_info)).length;
  // Only online friends get an avatar; the full list stays behind the friends icon.
  const isOnline = (f: SteamProfile) => f.persona_state > 0 || Boolean(f.game_extra_info);
  const byName = (a: SteamProfile, b: SteamProfile) => a.persona_name.localeCompare(b.persona_name);
  const favoritesShown = completeFriends.filter((f) => favoriteSet.has(f.steam_id) && (!onlyOnline || isOnline(f))).sort((a, b) => Number(isOnline(b)) - Number(isOnline(a)) || byName(a, b));
  const onlineOthers = completeFriends.filter((f) => !favoriteSet.has(f.steam_id) && isOnline(f)).sort((a, b) => Number(Boolean(b.game_extra_info)) - Number(Boolean(a.game_extra_info)) || byName(a, b));
  const offlineOthers = onlyOnline ? [] : completeFriends.filter((f) => !favoriteSet.has(f.steam_id) && !isOnline(f)).sort(byName);
  // Never more than 10 in the column: favourites first, then online friends, then (unless "online only") offline ones.
  const visibleFriends = [...favoritesShown, ...onlineOthers, ...offlineOthers].slice(0, 10);
  const maxListSize = Math.min(layout.friendsCount, layout.caps.friends ?? 99) * 42 + 8;
  const updateFade = () => {
    const el = listRef.current;
    if (!el) return;
    const start = (vertical ? el.scrollTop : el.scrollLeft) > 2;
    const end = vertical
      ? el.scrollTop + el.clientHeight < el.scrollHeight - 2
      : el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setFade((prev) => (prev.top === start && prev.bottom === end ? prev : { top: start, bottom: end }));
  };
  useEffect(updateFade, [visibleFriends.length, layout.friendsCount, layout.caps.friends, zone]);

  if (completeFriends.length === 0) return null;

  return (
    <>
      {drag.layer}
      <DockMenu pos={dockMenu.pos} onClose={dockMenu.close} title={pick("Amis Steam", "Steam friends")}>
        <MenuChoices
          label={pick("Amis affichés sans défiler (10 maximum)", "Friends shown without scrolling (10 max)")}
          value={layout.friendsCount}
          options={[3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ value: n, label: String(n) }))}
          onChange={setFriendsCount}
        />
        <MenuCheck
          label={pick("Afficher les amis seulement en ligne", "Show friends only when online")}
          checked={onlyOnline}
          onChange={setOnlyOnline}
        />
        <MenuChoices
          label={pick("Un clic sur un ami ouvre son profil…", "Clicking a friend opens their profile…")}
          value={profileMode}
          options={[
            { value: "window" as const, label: pick("Dans le launcher", "In the launcher") },
            { value: "steam" as const, label: pick("Dans Steam", "In Steam") },
          ]}
          onChange={setProfileMode}
        />
        {onHide && (
          <button type="button" role="menuitem" onClick={() => { onHide(); dockMenu.close(); }} className={menuItemClass}>
            {pick("Masquer la liste d'amis (réactivable dans les réglages)", "Hide the friends list (can be re-enabled in settings)")}
          </button>
        )}
        <div className="px-3 py-2 text-[11px] leading-snug text-white/45">
          {pick("Clic droit sur un ami : l'ajouter aux favoris (ils passent en premier).", "Right-click a friend to favourite them (they come first).")}
        </div>
      </DockMenu>
      <DockItemSlot item="friends">
        {() => (
      <aside
        aria-label={pick("Amis Steam", "Steam Friends", "Amigos de Steam", "Steam-Freunde")}
        onContextMenu={dockMenu.onContextMenu}
        className={`gl-nav-dock flex items-center gap-3 rounded-full bg-black border-0 shadow-[0_12px_36px_rgba(0,0,0,0.65)] transition-opacity duration-200 ${vertical ? "flex-col px-1.5 py-3 max-h-full w-11" : "flex-row px-3 py-1.5 max-w-full min-w-0 h-11"}`}
      >
        <button
          type="button"
          onPointerDown={drag.start}
          aria-label={pick("Déplacer la liste d'amis", "Move the friends list")}
          title={pick("Déplacer (glisse vers une zone)", "Move (drag to a zone)")}
          className={`cursor-grab active:cursor-grabbing text-white/15 hover:text-white/60 touch-none ${vertical ? "-mb-1" : "-mr-1"}`}
        >
          {vertical ? <GripHorizontal className="w-4 h-4" /> : <GripVertical className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => setListOpen(true)}
          title={`${completeFriends.length} ${pick("amis", "friends", "amigos", "Freunde")}`}
          className={`${vertical ? "w-8 flex-col gap-0.5" : "w-10 gap-1.5"} h-7 flex items-center justify-center text-white/85 hover:text-white`}
          aria-label={pick("Ouvrir la liste complète des amis", "Open the full friends list", "Abrir la lista completa de amigos", "Vollständige Freundesliste öffnen")}
        >
          <Users className="w-[18px] h-[18px]" />
          <span className="text-[10px] tabular-nums">{completeFriends.length}</span>
        </button>

        {visibleFriends.length > 0 && <div className={`flex items-center gap-2.5 min-w-0 ${vertical ? "flex-col" : "flex-row"}`}>
          <div
            ref={listRef}
            onScroll={() => {
              updateFade();
              window.dispatchEvent(new Event("game-launcher:friends-scroll"));
              window.clearTimeout(scrollEndTimer.current);
              scrollEndTimer.current = window.setTimeout(() => window.dispatchEvent(new Event("game-launcher:friends-scroll-end")), 100);
            }}
            onWheel={(event) => {
              // A mouse wheel only scrolls vertically: in the horizontal list it scrolls sideways instead.
              if (vertical) return;
              const el = event.currentTarget;
              const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
              if (delta === 0) return;
              el.scrollLeft += delta;
              updateFade();
            }}
            data-friends-scroll
            className={`flex items-center gap-2.5 no-scrollbar ${vertical ? "flex-col overflow-y-auto px-1 py-1" : "flex-row overflow-x-auto px-1 py-0"}`}
            style={{
              ...(vertical ? { maxHeight: maxListSize } : { maxWidth: maxListSize }),
              WebkitMaskImage: `linear-gradient(to ${vertical ? "bottom" : "right"}, ${fade.top ? "transparent 0, #000 22px" : "#000 0"}, ${fade.bottom ? "#000 calc(100% - 22px), transparent 100%" : "#000 100%"})`,
              maskImage: `linear-gradient(to ${vertical ? "bottom" : "right"}, ${fade.top ? "transparent 0, #000 22px" : "#000 0"}, ${fade.bottom ? "#000 calc(100% - 22px), transparent 100%" : "#000 100%"})`,
            }}
          >
            {visibleFriends.map((friend) => (
              <FriendAvatar key={friend.steam_id} friend={friend} zone={zone} favorite={favoriteSet.has(friend.steam_id)} onToggleFavorite={toggleFavorite} onClick={(selected) => void openSteamProfile(selected)} />
            ))}
          </div>
          {completeFriends.length > visibleFriends.length && (
            <button
              type="button"
              onClick={() => setListOpen(true)}
              className="text-[11px] font-semibold text-white/60 hover:text-white pt-0.5"
              aria-label={pick("Afficher tous les amis", "Show all friends", "Mostrar todos los amigos", "Alle Freunde anzeigen")}
            >
              +{completeFriends.length - visibleFriends.length}
            </button>
          )}
        </div>}
      </aside>
        )}
      </DockItemSlot>

      {listOpen && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-sm p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setListOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={pick("Liste complète des amis Steam", "Full Steam friends list", "Lista completa de amigos de Steam", "Vollständige Steam-Freundesliste")}
            className="gl-nav-glass w-full max-w-xl max-h-[85vh] rounded-2xl border border-white/10 shadow-2xl flex flex-col overflow-hidden"
          >
            <header className="flex items-center justify-between gap-4 px-5 py-4 border-b border-white/10">
              <div>
                <h2 className="text-base font-semibold text-white">{pick("Amis Steam", "Steam friends", "Amigos de Steam", "Steam-Freunde")}</h2>
                <p className="text-xs text-white/50 mt-1">
                  {onlineCount} {pick("en ligne", "online", "en línea", "online")} · {completeFriends.length} {pick("au total", "total", "en total", "insgesamt")}
                </p>
              </div>
              <button type="button" onClick={() => setListOpen(false)} className="p-2 rounded-lg text-white/60 hover:text-white hover:bg-white/10" aria-label={pick("Fermer", "Close", "Cerrar", "Schließen")}>
                <X className="w-4 h-4" />
              </button>
            </header>
            <div className="px-5 py-3 border-b border-white/10">
              <div className="flex items-center gap-2 rounded-xl bg-white/[0.06] px-3 py-2">
                <Search className="w-4 h-4 text-white/40" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={pick("Rechercher un ami…", "Search friends…", "Buscar amigos…", "Freunde suchen…")}
                  className="w-full bg-transparent outline-none text-sm text-white placeholder:text-white/35"
                />
              </div>
            </div>
            <div className="overflow-y-auto p-3">
              {filteredFriends.length === 0 ? (
                <p className="text-sm text-white/45 text-center py-10">{pick("Aucun ami trouvé.", "No friends found.", "No se encontraron amigos.", "Keine Freunde gefunden.")}</p>
              ) : (
                <div className="space-y-1">
                  {[
                    ...(favoriteFriends.length > 0 ? [{ title: pick("Favoris", "Favourites", "Favoritos", "Favoriten"), people: favoriteFriends, online: true }] : []),
                    { title: pick("En jeu", "In game", "En juego", "Im Spiel"), people: inGameFriends, online: true },
                    { title: pick("En ligne", "Online", "En línea", "Online"), people: onlineFriends, online: true },
                    { title: pick("Hors ligne", "Offline", "Desconectados", "Offline"), people: offlineFriends, online: false },
                  ].map((group) => (
                    <section key={group.title}>
                      <div className="flex items-center justify-between px-3 py-2 border-b border-white/10">
                        <h3 className="text-sm font-semibold text-white/75">{group.title} <span className="text-white/35 font-normal">({group.people.length})</span></h3>
                      </div>
                      {group.people.length === 0 ? (
                        <p className="px-3 py-4 text-xs text-white/35">{group.title === pick("En jeu", "In game", "En juego", "Im Spiel") ? pick("Personne ne joue actuellement.", "Nobody is playing right now.", "Nadie está jugando.", "Niemand spielt gerade.") : group.online ? pick("Aucun ami en ligne.", "No friends online.", "Nadie en línea.", "Keine Freunde online.") : pick("Aucun ami hors ligne.", "No friends offline.", "Nadie desconectado.", "Keine Freunde offline.")}</p>
                      ) : (
                        group.people.map((friend) => {
                          const inGame = Boolean(friend.game_extra_info);
                          const online = friend.persona_state > 0;
                          const dot = inGame ? "bg-emerald-400" : online ? "bg-sky-400" : "bg-zinc-500";
                          const avatar = resolveImageSrc(friend.avatar_url);
                          return (
                            <div key={friend.steam_id} className="mb-1.5 flex items-center gap-1 rounded-2xl border border-white/[0.07] bg-white/[0.035] pr-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.035)] backdrop-blur-md transition-colors hover:border-white/[0.12] hover:bg-white/[0.075]">
                            <button type="button" onClick={() => void openSteamProfile(friend)} className="min-w-0 flex-1 flex items-center gap-3 rounded-xl px-3 py-2.5 text-left">
                              <div className="relative w-10 h-10 shrink-0 rounded-full overflow-hidden bg-zinc-800">
                                {avatar ? <img src={avatar} alt="" className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-xs text-white/60">{friend.persona_name.slice(0, 2).toUpperCase()}</div>}
                                <span className={"absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-[#111] " + dot} />
                              </div>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium text-white">{friend.persona_name}</span>
                                <span className={`flex min-w-0 items-center gap-1.5 truncate text-xs mt-0.5 ${inGame ? "text-emerald-400" : "text-white/45"}`}>
                                  {inGame && <Gamepad2 className="w-3.5 h-3.5 shrink-0" />}
                                  <span className="truncate">{personaStateLabel(friend.persona_state, friend.game_extra_info)}</span>
                                </span>
                              </span>
                              <span className="text-xs text-white/35">{pick("Voir le profil", "View profile", "Ver perfil", "Profil ansehen")}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleFavorite(friend)}
                              aria-label={favoriteSet.has(friend.steam_id) ? pick("Retirer des favoris", "Remove from favourites") : pick("Ajouter aux favoris", "Add to favourites")}
                              aria-pressed={favoriteSet.has(friend.steam_id)}
                              title={favoriteSet.has(friend.steam_id) ? pick("Retirer des favoris", "Remove from favourites") : pick("Ajouter aux favoris", "Add to favourites")}
                              className="shrink-0 rounded-full p-1.5 text-white/35 hover:text-amber-300"
                            >
                              <Star className={`h-4 w-4 ${favoriteSet.has(friend.steam_id) ? "fill-amber-300 text-amber-300" : ""}`} />
                            </button>
                            </div>
                          );
                        })
                      )}
                    </section>
                  ))}
                </div>
              )}

            </div>
          </section>
        </div>
      )}
    </>
  );
}

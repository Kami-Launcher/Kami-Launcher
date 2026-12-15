import { useMemo, useState } from "react";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { Gamepad2, Search, User, Users, X } from "lucide-react";
import type { SteamProfile } from "../types";
import { personaStateLabel, resolveImageSrc } from "../lib/tauri";
import { useI18n } from "../lib/i18n";

interface FriendsDockProps {
  friends: SteamProfile[];
  allFriends: SteamProfile[];
}

function FriendAvatar({
  friend,
  onClick,
}: {
  friend: SteamProfile;
  onClick: (friend: SteamProfile) => void;
}) {
  const [failed, setFailed] = useState(false);
  const src = resolveImageSrc(friend.avatar_url);
  const inGame = Boolean(friend.game_extra_info);
  const isOnline = friend.persona_state > 0;
  const dotClass = inGame
    ? "bg-emerald-400"
    : isOnline
      ? "bg-sky-400"
      : "bg-zinc-500";

  return (
    <button
      type="button"
      onClick={() => onClick(friend)}
      aria-label={`Steam: ${friend.persona_name}`}
      className="group relative rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
    >
      <div className="w-10 h-10 rounded-full overflow-hidden bg-zinc-800 group-hover:scale-110 transition-transform">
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
      <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute right-14 top-1/2 -translate-y-1/2 z-50 whitespace-nowrap px-3 py-2 rounded-xl bg-black/90 backdrop-blur-xl shadow-2xl text-left">
        <span className="block text-xs font-semibold text-white">{friend.persona_name}</span>
        <span className="flex items-center gap-1.5 text-[11px] text-white/70 mt-0.5">
          <span className={`w-1.5 h-1.5 rounded-full ${dotClass}`} />
          {personaStateLabel(friend.persona_state, friend.game_extra_info)}
        </span>
      </span>
    </button>
  );
}

export function FriendsDock({ friends, allFriends }: FriendsDockProps) {
  const { pick } = useI18n();
  const [listOpen, setListOpen] = useState(false);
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
  const inGameFriends = filteredFriends.filter((friend) => Boolean(friend.game_extra_info));
  const onlineFriends = filteredFriends.filter(
    (friend) => !friend.game_extra_info && friend.persona_state > 0
  );
  const offlineFriends = filteredFriends.filter(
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

  if (completeFriends.length === 0) return null;

  const onlineCount = completeFriends.filter((friend) => friend.persona_state > 0 || Boolean(friend.game_extra_info)).length;
  // Only online friends get an avatar; the full list stays behind the friends icon.
  const visibleFriends = friends.filter((friend) => friend.persona_state > 0 || Boolean(friend.game_extra_info)).slice(0, 7);

  return (
    <>
      <aside
        aria-label={pick("Amis Steam", "Steam Friends", "Amigos de Steam", "Steam-Freunde")}
        className="gl-nav-dock fixed right-5 top-1/2 -translate-y-1/2 z-30 flex flex-col items-center gap-3 px-2.5 py-3.5 rounded-full bg-black border-0 shadow-[0_12px_36px_rgba(0,0,0,0.65)]"
      >
        <button
          type="button"
          onClick={() => setListOpen(true)}
          title={`${completeFriends.length} ${pick("amis", "friends", "amigos", "Freunde")}`}
          className="w-10 h-7 flex items-center justify-center gap-1.5 text-white/85 hover:text-white"
          aria-label={pick("Ouvrir la liste complète des amis", "Open the full friends list", "Abrir la lista completa de amigos", "Vollständige Freundesliste öffnen")}
        >
          <Users className="w-[18px] h-[18px]" />
          <span className="text-[10px] tabular-nums">{completeFriends.length}</span>
        </button>

        {visibleFriends.length > 0 && <div className="flex flex-col items-center gap-2.5">
          {visibleFriends.map((friend) => (
            <FriendAvatar key={friend.steam_id} friend={friend} onClick={(selected) => void openSteamProfile(selected)} />
          ))}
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
            className="w-full max-w-xl max-h-[85vh] rounded-2xl border border-white/10 bg-[#111] shadow-2xl flex flex-col overflow-hidden"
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
                            <button key={friend.steam_id} type="button" onClick={() => void openSteamProfile(friend)} className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-white/[0.07] transition-colors">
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

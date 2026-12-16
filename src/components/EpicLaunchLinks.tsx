import { useState } from "react";
import { Check, Plus, X } from "lucide-react";
import type { Game } from "../types";
import { useI18n } from "../lib/i18n";

const EPIC_LINK = "com.epicgames.launcher://";

/**
 * Per-game full launch link for Epic games: newer Epic launchers only start a game from its complete link.
 * Only needed when a game does not start by itself, so the card lists the games that already have a link and
 * a button adds another one from a short list.
 */
export function EpicLaunchLinks({ games, links, onSave }: {
  games: Game[];
  links: Record<string, string> | undefined;
  onSave: (gameId: string, link: string) => Promise<void> | void;
}) {
  const { pick } = useI18n();
  const epic = games.filter((g) => g.source === "epic");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<string[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [query, setQuery] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  if (epic.length === 0) return null;

  const hasLink = (id: string) => (links?.[id] ?? "") !== "";
  // Games that have a link first, then the ones being added (in the order they were picked).
  const shown = [
    ...epic.filter((g) => hasLink(g.id)),
    ...added.map((id) => epic.find((g) => g.id === id)).filter((g): g is Game => !!g && !hasLink(g.id)),
  ];
  const available = epic.filter((g) => !shown.some((s) => s.id === g.id));
  const matches = available.filter((g) => g.name.toLowerCase().includes(query.trim().toLowerCase()));
  const forget = (id: string) => {
    setAdded((a) => a.filter((x) => x !== id));
    setDrafts((d) => { const next = { ...d }; delete next[id]; return next; });
  };

  return (
    <section className="rounded-3xl border border-white/[0.09] bg-white/[0.05] p-5 flex flex-col gap-4">
      <div>
        <div className="text-sm font-semibold text-white">{pick("Lien de lancement des jeux Epic", "Epic game launch links")}</div>
        <p className="mt-1 text-xs leading-5 text-white/55">
          {pick(
            "Si un jeu Epic ouvre seulement le launcher sans démarrer : dans le launcher Epic, crée un raccourci du jeu sur le Bureau, ouvre ses Propriétés > Document Web et colle ici la ligne « URL » (elle commence par com.epicgames.launcher://).",
            "If an Epic game only opens the launcher: create the game's desktop shortcut in the Epic launcher, open its Properties > Web Document and paste the \"URL\" line here (it starts with com.epicgames.launcher://)."
          )}
        </p>
      </div>
      {shown.length > 0 && (
        <div className="flex flex-col gap-2.5">
          {shown.map((game) => {
            const current = links?.[game.id] ?? "";
            const value = drafts[game.id] ?? current;
            const valid = value.trim() === "" || value.trim().startsWith(EPIC_LINK);
            const dirty = value.trim() !== current;
            return (
              <div key={game.id} className="flex flex-wrap items-center gap-2.5">
                <div className="w-44 shrink-0 truncate text-sm text-white">{game.name}</div>
                <input
                  value={value}
                  onChange={(e) => setDrafts((d) => ({ ...d, [game.id]: e.target.value }))}
                  placeholder="com.epicgames.launcher://apps/…?action=launch"
                  spellCheck={false}
                  autoFocus={!hasLink(game.id)}
                  className={`h-9 min-w-0 flex-1 rounded-lg border bg-black/20 px-3 text-xs text-white ${valid ? "border-white/10" : "border-red-400/60"}`}
                />
                <button
                  type="button"
                  disabled={!dirty || !valid}
                  onClick={async () => {
                    await onSave(game.id, value.trim());
                    // An emptied link means the game no longer needs one: it leaves the list.
                    forget(game.id);
                    setSaved(game.id);
                    window.setTimeout(() => setSaved((s) => (s === game.id ? null : s)), 1800);
                  }}
                  className="flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-4 text-xs text-white disabled:opacity-40"
                >
                  {saved === game.id ? <Check className="h-3.5 w-3.5" /> : null}
                  {saved === game.id ? pick("Enregistré", "Saved") : pick("Enregistrer", "Save")}
                </button>
                {!hasLink(game.id) && (
                  <button
                    type="button"
                    onClick={() => forget(game.id)}
                    aria-label={pick("Retirer", "Remove")}
                    title={pick("Retirer", "Remove")}
                    className="flex h-9 w-9 items-center justify-center rounded-full text-white/50 hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {available.length > 0 && (
        choosing ? (
          <div className="flex flex-col gap-2 rounded-2xl bg-black/20 p-3">
            <div className="flex items-center gap-2">
              {available.length > 6 ? (
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={pick("Rechercher un jeu Epic…", "Search an Epic game…")}
                  spellCheck={false}
                  className="h-9 min-w-0 flex-1 rounded-full border border-white/10 bg-white/[0.06] px-4 text-xs text-white placeholder:text-white/35"
                />
              ) : (
                <div className="flex-1 px-1 text-xs text-white/55">{pick("Choisir un jeu Epic", "Choose an Epic game")}</div>
              )}
              <button
                type="button"
                onClick={() => { setChoosing(false); setQuery(""); }}
                aria-label={pick("Fermer", "Close")}
                title={pick("Fermer", "Close")}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/50 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="no-scrollbar flex max-h-56 flex-col gap-1 overflow-y-auto">
              {matches.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => { setAdded((a) => [...a, g.id]); setChoosing(false); setQuery(""); }}
                  className="truncate rounded-xl px-3 py-2 text-left text-sm text-white/85 transition-colors hover:bg-white/10 hover:text-white"
                >
                  {g.name}
                </button>
              ))}
              {matches.length === 0 && <div className="px-3 py-2 text-xs text-white/45">{pick("Aucun jeu trouvé", "No game found")}</div>}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setChoosing(true)}
            className="flex h-9 w-fit items-center gap-1.5 rounded-full bg-white/10 px-4 text-xs text-white hover:bg-white/15"
          >
            <Plus className="h-3.5 w-3.5" />
            {pick("Ajouter un jeu Epic", "Add an Epic game")}
          </button>
        )
      )}
    </section>
  );
}

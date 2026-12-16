import { useState } from "react";
import { Check } from "lucide-react";
import type { Game } from "../types";
import { useI18n } from "../lib/i18n";

const EPIC_LINK = "com.epicgames.launcher://";

/** Per-game full launch link for Epic games: newer Epic launchers only start a game from its complete link. */
export function EpicLaunchLinks({ games, links, onSave }: {
  games: Game[];
  links: Record<string, string> | undefined;
  onSave: (gameId: string, link: string) => Promise<void> | void;
}) {
  const { pick } = useI18n();
  const epic = games.filter((g) => g.source === "epic");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<string | null>(null);
  if (epic.length === 0) return null;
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
      <div className="flex flex-col gap-2.5">
        {epic.map((game) => {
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
                className={`h-9 min-w-0 flex-1 rounded-lg border bg-black/20 px-3 text-xs text-white ${valid ? "border-white/10" : "border-red-400/60"}`}
              />
              <button
                type="button"
                disabled={!dirty || !valid}
                onClick={async () => {
                  await onSave(game.id, value.trim());
                  setDrafts((d) => { const next = { ...d }; delete next[game.id]; return next; });
                  setSaved(game.id);
                  window.setTimeout(() => setSaved((s) => (s === game.id ? null : s)), 1800);
                }}
                className="flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-4 text-xs text-white disabled:opacity-40"
              >
                {saved === game.id ? <Check className="h-3.5 w-3.5" /> : null}
                {saved === game.id ? pick("Enregistré", "Saved") : pick("Enregistrer", "Save")}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

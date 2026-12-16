import { useState } from "react";
import { useI18n } from "../lib/i18n";

/**
 * "Can't find your game?" link at the bottom of a gallery: the game can be searched under another name
 * (e.g. "Minecraft" for a launcher entry called "26.1"). The game's own name is never changed.
 */
export function SearchNameLink({
  searchName,
  customized,
  onChange,
}: {
  searchName: string;
  customized: boolean;
  onChange: (name: string | null) => void;
}) {
  const { pick } = useI18n();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(searchName);

  const submit = () => {
    const name = value.trim();
    if (!name) return;
    onChange(name);
    setEditing(false);
  };

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/45">
        <button
          type="button"
          onClick={() => { setValue(searchName); setEditing(true); }}
          className="underline decoration-white/20 underline-offset-4 transition hover:text-white"
        >
          {pick("Tu ne trouves pas ton jeu ? Chercher sous un autre nom", "Can't find your game? Search under another name")}
        </button>
        {customized && (
          <>
            <span className="text-white/60">{pick(`Recherche : « ${searchName} »`, `Searching: “${searchName}”`)}</span>
            <button type="button" onClick={() => onChange(null)} className="underline decoration-white/20 underline-offset-4 transition hover:text-white">
              {pick("Revenir au nom du jeu", "Back to the game's name")}
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        autoFocus
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); submit(); }
          if (event.key === "Escape") { event.stopPropagation(); setEditing(false); }
        }}
        placeholder={pick("Ex. : Minecraft", "E.g. Minecraft")}
        className="h-8 min-w-[10rem] flex-1 rounded-lg border border-white/10 bg-black/30 px-3 text-xs text-white outline-none focus:border-white/30"
      />
      <button type="button" disabled={!value.trim()} onClick={submit} className="rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-zinc-950 hover:bg-zinc-200 disabled:opacity-40">
        {pick("Chercher", "Search")}
      </button>
      <button type="button" onClick={() => setEditing(false)} className="rounded-full bg-white/10 px-3.5 py-1.5 text-xs text-white hover:bg-white/15">
        {pick("Annuler", "Cancel")}
      </button>
    </div>
  );
}
